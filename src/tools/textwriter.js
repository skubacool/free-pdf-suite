// Writes one edited line of text onto an output page as REAL PDF text (vector,
// selectable), in the best available copy of the original typeface:
//   1. a full font file the user supplied for this font, or
//   2. the font embedded in the PDF itself (exact glyphs for every character the
//      document already uses), and
//   3. for any character the embedded subset lacks, the closest matching font,
//      chosen by comparing glyph widths with the original and scaled to match.
// Used by Edit PDF Text for both the downloaded file and the live preview.
import { EmbFont, copyFontInto } from './embeddedfont.js';
import { parseFontName, googleFontBytes } from './fontmatch.js';

const THAI = /[฀-๿]/;
const THAI_CANDIDATES = ['Sarabun', 'Noto Sans Thai', 'Prompt', 'Kanit', 'IBM Plex Sans Thai', 'Anuphan', 'Niramit', 'K2D', 'Krub'];
const THAI_FAMILIES = new Set([...THAI_CANDIDATES, 'Noto Serif Thai', 'Mitr', 'Athiti', 'Pridi', 'Trirong']);
const LATIN_CANDIDATES = ['Arimo', 'Tinos', 'Noto Sans', 'Inter', 'Roboto', 'Open Sans'];
// the 14 fonts every PDF reader has built in: text in one of these that is not embedded
// is rewritten in the very same font (Arial is drawn as Helvetica by readers anyway)
const STD14 = {
  helvetica: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'],
  arial: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'],
  times: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'],
  'times new roman': ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'],
  courier: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'],
  'courier new': ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'],
};
const stdFor = (rawName, bold) => {
  if (!rawName) return null;
  const p = parseFontName(rawName);
  const fam = p.family.toLowerCase().replace(/\s*(roman|mt|ps)$/, '').trim();
  const set = STD14[fam]; if (!set) return null;
  return set[(bold ? 1 : 0) + (p.italic ? 2 : 0)];
};
const WINANSI = /^[\x20-\x7E -ÿ€‘’“”–—•…]$/;
async function stdFont(ctx, name) {
  ctx.std = ctx.std || new Map();
  if (!ctx.std.has(name)) ctx.std.set(name, await ctx.out.embedFont(window.PDFLib.StandardFonts[name]));
  return ctx.std.get(name);
}
const NAMED = { arial: 'Arimo', arialmt: 'Arimo', helvetica: 'Arimo', 'times new roman': 'Tinos', times: 'Tinos', 'courier new': 'Cousine', courier: 'Cousine', calibri: 'Noto Sans', cambria: 'Caladea', verdana: 'Noto Sans', tahoma: 'Noto Sans' };
const GENERIC = { sans: { latin: 'Arimo', thai: 'Noto Sans Thai' }, serif: { latin: 'Tinos', thai: 'Noto Serif Thai' }, mono: { latin: 'Cousine', thai: 'Noto Sans Thai' } };

const bytesCache = new Map();
async function bytesFor(family, bold) {
  const key = `${family}|${bold ? 700 : 400}`;
  if (!bytesCache.has(key)) bytesCache.set(key, googleFontBytes(family, bold ? 700 : 400, false));
  return bytesCache.get(key);
}

const fkCache = new Map();
async function fkFor(family, bold) {
  const key = `${family}|${bold ? 700 : 400}`;
  if (!fkCache.has(key)) {
    fkCache.set(key, (async () => {
      const bytes = await bytesFor(family, bold);
      return bytes ? window.fontkit.create(new Uint8Array(bytes)) : null;
    })());
  }
  return fkCache.get(key);
}

// ---- per-output-document context ---------------------------------------
export function makeContext(out) {
  out.registerFontkit(window.fontkit);
  return { out, copied: new Map(), subs: new Map(), pick: new Map() };
}

async function helvetica(ctx) {
  if (!ctx.helv) ctx.helv = await ctx.out.embedFont(window.PDFLib.StandardFonts.Helvetica);
  return ctx.helv;
}

// A Thai font swaps in alternate glyphs (a lowered or narrower tone mark: uni0E48.narrow) that no
// character maps to. pdf-lib's text map lists only glyphs a character maps to, so for those the
// map held nothing and copying or searching the edited text returned e.g. "ทีˠ" for "ที่".
// While text is laid out, add every glyph it used to the map with the characters it came from.
const isPUA = (cp) => cp >= 0xE000 && cp <= 0xF8FF;
function fixAlternateGlyphs(font) {
  try {
    const emb = font.embedder;
    if (!emb || emb.subset || !emb.glyphCache || !emb.font.layout) return font; // a subset font's map is built from the glyphs actually used, which is already right
    const encode = emb.encodeText.bind(emb);
    let list = null, byId = null;
    emb.encodeText = (text) => {
      try {
        const run = emb.font.layout(text, emb.fontFeatures).glyphs; // lay out first: the glyphs then keep the characters they came from
        if (!list) { list = emb.glyphCache.access(); byId = new Map(list.map((g) => [g.id, g])); }
        for (const g of run) {
          const src = (g.codePoints || []).filter((cp) => cp != null);
          if (!src.length) continue;
          // a private-use code is not the letter it draws: fonts that name their glyphs (TH Krub ...)
          // are read correctly by the PDF viewer already, so those are left alone
          if (byId.has(g.id) || src.some(isPUA)) continue;
          byId.set(g.id, g); list.push(g); list.sort((x, y) => x.id - y.id);
        }
      } catch (_) { /* keep the default map */ }
      return encode(text);
    };
  } catch (_) { /* a font whose glyph list cannot be read keeps the default map */ }
  return font;
}

async function subFont(ctx, family, bold) {
  const key = `${family}|${bold}`;
  if (ctx.subs.has(key)) return ctx.subs.get(key);
  const bytes = await bytesFor(family, bold);
  if (!bytes) { ctx.subs.set(key, null); return null; }
  const fk = window.fontkit.create(new Uint8Array(bytes));
  // pdf-lib's subsetter renders some Latin fonts blank, so Latin fonts are embedded whole; Thai fonts subset fine
  const thaiFont = THAI_FAMILIES.has(family);
  const font = fixAlternateGlyphs(await ctx.out.embedFont(bytes, { subset: thaiFont }));
  const o = { font, fk, family };
  ctx.subs.set(key, o);
  return o;
}
async function userFont(ctx, bytes, key) {
  if (ctx.subs.has(key)) return ctx.subs.get(key);
  const fk = window.fontkit.create(new Uint8Array(bytes));
  const font = fixAlternateGlyphs(await ctx.out.embedFont(bytes, { subset: bytes.byteLength > 300000 }));
  const o = { font, fk, family: 'your font' };
  ctx.subs.set(key, o);
  return o;
}

// choose the candidate whose glyph widths best match the embedded font, and the
// size factor that lines the widths up
async function bestSub(ctx, emb, script, bold) {
  const key = `${emb.rawName}|${script}|${bold}`;
  if (ctx.pick.has(key)) return ctx.pick.get(key);
  const sample = [];
  emb.uni2codes.forEach((codes, cp) => {
    const isThai = cp >= 0x0E01 && cp <= 0x0E3A;
    const isLatin = (cp >= 0x41 && cp <= 0x7A) || (cp >= 0x30 && cp <= 0x39);
    if ((script === 'thai' && isThai) || (script === 'latin' && isLatin)) { const c = codes.find((q) => emb.hasInk(q, cp)); if (c != null) sample.push([cp, emb.widthOf(c) / 1000]); }
  });
  let best = null;
  // a Thai font's own digits and Latin letters are designed like its Thai letters, so for a
  // Thai font the Thai families (which also carry Latin and digits) are tried first
  const hasThai = [...emb.uni2codes.keys()].some((cp) => cp >= 0x0E01 && cp <= 0x0E3A);
  let list = script === 'thai' ? THAI_CANDIDATES : hasThai ? [...THAI_CANDIDATES, ...LATIN_CANDIDATES] : LATIN_CANDIDATES;
  // a font with a free metric twin (Calibri -> Carlito, Cambria -> Caladea, Arial -> Arimo ...) tries it first
  // (Carlito, the Calibri twin, is left out: pdf-lib cannot embed it)
  const twinName = NAMED[parseFontName(emb.rawName || '').family.toLowerCase()];
  const twin = script === 'latin' && twinName !== 'Noto Sans' && twinName;
  if (twin) list = [twin, ...list.filter((f) => f !== twin)];
  // fetch every candidate at once, but never wait more than a few seconds in all: on a slow
  // network the best font that has arrived wins (one at a time this could take minutes)
  const deadline = new Promise((r) => setTimeout(r, 12000, null));
  const fks = await Promise.all(list.map((family) => Promise.race([fkFor(family, bold).catch(() => null), deadline])));
  for (let li = 0; li < list.length; li++) {
    const family = list[li], fk = fks[li];
    if (!fk) continue; // measured only: nothing is embedded unless it wins
    const up = fk.unitsPerEm;
    const ratios = [], diffs = [];
    sample.slice(0, 80).forEach(([cp, w]) => {
      const g = fk.glyphForCodePoint(cp);
      if (!g || !g.id) return;
      const sw = g.advanceWidth / up;
      if (sw > 0 && w > 0) { ratios.push(w / sw); diffs.push(Math.abs(w - sw) / Math.max(w, sw)); }
    });
    if (ratios.length < 4) continue;
    ratios.sort((a, b) => a - b);
    const med = ratios[ratios.length >> 1];
    const score = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    if (!best || score < best.score) best = { family, scale: Math.min(1.2, Math.max(0.8, med)), score };
  }
  const family = best ? best.family : script === 'thai' ? 'Noto Sans Thai' : 'Arimo';
  const res = { sf: await subFont(ctx, family, bold), scale: best ? best.scale : 1, score: best ? best.score : 1 };
  ctx.pick.set(key, res);
  return res;
}

// font to use for characters the original does not cover / when there is no embedded font
async function substitute(ctx, emb, rawName, family, script, bold) {
  if (family && family !== 'orig') return { sf: await subFont(ctx, GENERIC[family][script], bold), scale: 1 };
  if (emb) return bestSub(ctx, emb, script, bold);
  const p = parseFontName(rawName);
  const named = NAMED[p.family.toLowerCase()];
  if (named && script === 'latin') return { sf: await subFont(ctx, named, bold), scale: 1 };
  if (script === 'thai') return { sf: await subFont(ctx, p.family.replace(/\s+/g, ' ') === 'Sarabun' ? 'Sarabun' : 'Sarabun', bold), scale: 1 };
  return { sf: await subFont(ctx, named || 'Noto Sans', bold), scale: 1 };
}

// Chinese, Japanese, Korean, Arabic, Hebrew and Hindi: the Thai and Latin stand-ins below have none of these
// letters, so they go to the site's shared font chooser.
const OTHER = /[\u0590-\u097F\u1100-\u11FF\u2E80-\u9FFF\uA960-\uA97F\uAC00-\uD7FF\uF900-\uFDFF\uFE30-\uFE4F\uFE70-\uFEFF\uFF00-\uFFEF]/;
const RIGHT_TO_LEFT = /^[^\p{L}]*[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/u;
const scriptOf = (ch) => (THAI.test(ch) ? 'thai' : OTHER.test(ch) ? 'other' : 'latin');

// ---- the writer ---------------------------------------------------------
// opts: { text, size, base (top-left y of the baseline), x0, x1 (original box), align,
//         color:[r,g,b] 0..1, emb, rawName, userBytes, family, bold, forceSub, pageH }
// planLine measures and decides fonts; emitLine writes it. Both return the plan.
export async function planLine(ctx, opts) {
  const { text, size, emb } = opts;
  const bold = !!opts.bold;
  const orig = !opts.family || opts.family === 'orig';
  const runs = [];
  const missing = [];
  const dropped = [];
  let usedFont = '';
  let fromFile = false;
  const chunkByScript = (str) => {
    const chunks = [];
    // a space goes with the letters beside it, not into a font of its own
    for (const ch of str) { const l = chunks[chunks.length - 1]; const k = ch === ' ' ? (l && l.k !== 'other' ? l.k : THAI.test(text) ? 'thai' : 'latin') : scriptOf(ch); if (l && l.k === k) l.s += ch; else chunks.push({ k, s: ch }); }
    return chunks;
  };
  const addSub = async (str) => {
    // a right-to-left line is kept whole, so that its numbers and words come out in the right order
    for (const ck of RIGHT_TO_LEFT.test(str) ? [{ k: 'other', s: str }] : chunkByScript(str)) {
      if (ck.k === 'other') {
        const font = await window.appHelpers.getUnicodeFont(ctx.out, ck.s);
        runs.push({ kind: 'sub', text: ck.s, sf: { font, family: 'Noto Sans' }, scale: 1, width: font.widthOfTextAtSize(ck.s, size) });
        continue;
      }
      let { sf, scale } = await substitute(ctx, emb, opts.rawName, opts.family, ck.k, bold);
      if (!sf && ck.k === 'latin') { // offline: the built-in Helvetica still draws every English letter and digit
        const hv = await helvetica(ctx);
        const t = ck.s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^ -~¡-ÿ]/g, '?');
        // line the built-in font up with the original's glyph widths so sizes still look consistent
        let hs = 1;
        if (emb) {
          const ratios = [];
          emb.uni2codes.forEach((codes, cp) => {
            if (!((cp >= 0x41 && cp <= 0x5A) || (cp >= 0x61 && cp <= 0x7A) || (cp >= 0x30 && cp <= 0x39))) return;
            const c = codes.find((q) => emb.hasInk(q, cp));
            const hw = hv.widthOfTextAtSize(String.fromCodePoint(cp), 1);
            if (c != null && hw > 0) ratios.push(emb.widthOf(c) / 1000 / hw);
          });
          ratios.sort((a, b) => a - b);
          if (ratios.length >= 4) hs = Math.min(1.2, Math.max(0.8, ratios[ratios.length >> 1]));
        }
        runs.push({ kind: 'sub', text: t, sf: { font: hv, family: 'Helvetica' }, scale: hs, width: hv.widthOfTextAtSize(t, size * hs) });
        dropped.push('(offline: used Helvetica)');
        continue;
      }
      if (!sf) { for (const ch of ck.s) dropped.push(ch); continue; } // no matching font could be loaded
      const t = ck.k === 'thai' ? ck.s.replace(/([\u0E48-\u0E4B]?)\u0E33/g, '\u0E4D$1\u0E32') : ck.s; // SARA AM as NIKHAHIT + SARA AA extracts cleanly
      runs.push({ kind: 'sub', text: t, sf, scale, width: sf.font.widthOfTextAtSize(t, size * scale) });
    }
  };

  // the full copy of the same font (one the user added, or hosted on the site) can draw any letter
  const fullRun = async (str) => {
    const uf = await userFont(ctx, opts.userBytes, `user|${opts.userKey || opts.rawName}`);
    const t = /[฀-๿]/.test(str) ? str.replace(/([\u0E48-\u0E4B]?)\u0E33/g, '\u0E4D$1\u0E32') : str;
    const g = [...t].filter((ch) => { try { return uf.fk.glyphForCodePoint(ch.codePointAt(0)).id; } catch (_) { return false; } }).length;
    if (g < [...t].length) return false; // that file lacks some of these letters too
    const tr = opts.tracking || 0; // letter spacing in points (lines matched to a slide picture)
    runs.push({ kind: 'sub', text: t, sf: uf, scale: 1, tracking: tr, width: uf.font.widthOfTextAtSize(t, size) + tr * [...t].length });
    return true;
  };
  const std = orig && !emb ? stdFor(opts.rawName, bold) : null;
  if (emb && orig && !opts.forceSub) {
    // 1) the PDF's own font for every letter it has; 2) the full font file for the rest;
    // 3) the closest matching font only for what is still missing
    const parts = [];
    // a letter and the marks on it stay together: a mark written in another font than its letter sits wrong
    for (const ch of text.match(/[^][\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]*\u0E33?/gu) || []) {
      const has = [...ch].every((c) => { const cp = c.codePointAt(0); return emb.has(cp) || (cp === 0x0E33 && emb.has(0x0E4D) && emb.has(0x0E32)); });
      const last = parts[parts.length - 1];
      if (last && last.has === has) last.s += ch; else parts.push({ has, s: ch });
    }
    for (const part of parts) {
      if (part.has) {
        const c = emb.compose(part.s, size);
        runs.push({ kind: 'emb', hex: c.hex, width: c.width });
        c.missing.forEach((m) => missing.push(m));
      } else if (opts.userBytes && await fullRun(part.s)) {
        fromFile = true;
      } else {
        for (const ch of part.s) if (!emb.has(ch.codePointAt(0))) missing.push(ch);
        await addSub(part.s);
      }
    }
    usedFont = emb.name;
  } else if (opts.userBytes && orig && !opts.forceSub) {
    if (!(await fullRun(text))) await addSub(text);
    usedFont = opts.userLabel || 'your font file';
    fromFile = true;
  } else if (opts.refFont && orig && !opts.forceSub) {
    // a font the PDF names but does not include (Arial, Tahoma ... from the reader's own
    // system): write with that very font object, so readers draw it like the rest of the page
    const rf = opts.refFont;
    const parts = [];
    for (const ch of text) { const code = rf.codeOf(ch); const ok = code != null; const l = parts[parts.length - 1]; if (l && l.ok === ok) l.s += ch; else parts.push({ ok, s: ch }); }
    for (const part of parts) {
      if (part.ok) {
        const codes = [...part.s].map((ch) => rf.codeOf(ch));
        runs.push({ kind: 'ref', ref: rf.ref, hex: codes.map((c) => c.toString(16).padStart(2, '0')).join(''), width: codes.reduce((a, c) => a + rf.width(c), 0) / 1000 * size });
      } else await addSub(part.s);
    }
    usedFont = rf.name || 'the document font';
  } else if (std) {
    // the same built-in font the original used; letters it cannot draw (Thai) use the closest match
    const f = await stdFont(ctx, std);
    const parts = [];
    for (const ch of text) { const ok = WINANSI.test(ch); const l = parts[parts.length - 1]; if (l && l.ok === ok) l.s += ch; else parts.push({ ok, s: ch }); }
    for (const part of parts) {
      if (part.ok) runs.push({ kind: 'sub', text: part.s, sf: { font: f, family: std }, scale: 1, width: f.widthOfTextAtSize(part.s, size) });
      else await addSub(part.s);
    }
    usedFont = std.replace(/([a-z])([A-Z])/g, '$1-$2');
  } else {
    await addSub(text);
    usedFont = runs[0] && runs[0].sf ? runs[0].sf.family : '';
  }
  const total = runs.reduce((a, r) => a + r.width, 0);
  let x = opts.align === 'right' ? opts.x1 - total : opts.align === 'center' ? (opts.x0 + opts.x1) / 2 - total / 2 : opts.x0;
  if (x < 0 && opts.x0 >= 0) x = opts.x0; // a longer line never runs off the left edge of the page
  return { runs, width: total, x, missing: [...new Set(missing)], dropped: [...new Set(dropped)], usedFont, fromFile, opts, emb };
}

export function emitLine(ctx, outPage, plan) {
  const { PDFHexString, beginText, endText, setFontAndSize, moveText, showText, pushGraphicsState, popGraphicsState, setFillingRgbColor, rgb } = window.PDFLib;
  const { opts, emb } = plan;
  const y = opts.pageH - opts.base;
  const [cr, cg, cb] = opts.color || [0, 0, 0];
  let pen = plan.x;
  for (const r of plan.runs) {
    if (r.kind === 'emb' || r.kind === 'ref') {
      let ref = r.kind === 'ref' ? r.ref : ctx.copied.get(emb);
      if (!ref) { ref = copyFontInto(ctx.out, emb); ctx.copied.set(emb, ref); }
      const tag = outPage.node.newFontDictionary(`UPMF${ctx.copied.size + (r.kind === 'ref' ? 100 : 0)}`, ref);
      outPage.pushOperators(
        pushGraphicsState(), setFillingRgbColor(cr, cg, cb), beginText(), setFontAndSize(tag, opts.size), moveText(pen, y),
        showText(PDFHexString.of(r.hex)), endText(), popGraphicsState(),
      );
    } else {
      if (r.tracking) outPage.pushOperators(pushGraphicsState(), window.PDFLib.setCharacterSpacing(r.tracking));
      outPage.drawText(r.text, { x: pen, y, size: opts.size * r.scale, font: r.sf.font, color: rgb(cr, cg, cb) });
      if (r.tracking) outPage.pushOperators(popGraphicsState());
    }
    pen += r.width;
  }
}
