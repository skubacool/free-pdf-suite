// Seamless text edits: take the old words out of the page's own drawing
// instructions instead of re-drawing the page as a picture.
//
// We walk the page content stream with a text-state tracker, work out where every
// text-showing instruction (Tj, TJ, ', ") starts and ends on the page using the
// font's own widths, and pick the ones that sit on the edited line. Each picked
// instruction is replaced by an empty TJ that advances the pen by exactly the same
// distance, so any text that follows on the same line stays where it was. The new
// words are then written on the same, still-vector page. Everything else on the page
// (other text, images, lines, links, form fields) is left byte-for-byte as it was.
//
// When this cannot be done safely (rotated page, text inside a form object, a font
// without width data, invisible OCR text over a scan, one instruction that also holds
// text you did not edit) we report it and the caller falls back to the image method.
import { parseContent } from './rmwatermark.js';

const mul = (A, B) => [A[0] * B[0] + A[1] * B[2], A[0] * B[1] + A[1] * B[3], A[2] * B[0] + A[3] * B[2], A[2] * B[1] + A[3] * B[3], A[4] * B[0] + A[5] * B[2] + B[4], A[4] * B[1] + A[5] * B[3] + B[5]];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const ID = [1, 0, 0, 1, 0, 0];
const num = (a, i) => (typeof a[i] === 'number' ? a[i] : 0);
const toStr = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return s; };

// raw (...) string with escapes, or <hex>, -> array of byte values
export function strBytes(v) {
  if (!v) return [];
  if (v.hex !== undefined) {
    let h = v.hex.replace(/[^0-9a-fA-F]/g, '');
    if (h.length % 2) h += '0';
    const out = []; for (let i = 0; i < h.length; i += 2) out.push(parseInt(h.substr(i, 2), 16)); return out;
  }
  if (v.str === undefined) return [];
  const s = v.str; const out = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== '\\') { out.push(s.charCodeAt(i) & 255); continue; }
    const n = s[i + 1];
    if (n === undefined) break;
    if (/[0-7]/.test(n)) { let o = ''; let j = i + 1; while (j < s.length && o.length < 3 && /[0-7]/.test(s[j])) o += s[j++]; out.push(parseInt(o, 8) & 255); i = j - 1; continue; }
    i++;
    if (n === 'n') out.push(10); else if (n === 'r') out.push(13); else if (n === 't') out.push(9); else if (n === 'b') out.push(8); else if (n === 'f') out.push(12);
    else if (n === '\r') { if (s[i + 1] === '\n') i++; } else if (n === '\n') { /* line continuation */ } else out.push(n.charCodeAt(0) & 255);
  }
  return out;
}

function fontInfoFactory(PL, ctx, resDict, stdFont) {
  const { PDFName, PDFDict, PDFArray, PDFNumber } = PL;
  const cache = new Map();
  let fonts = null;
  try { fonts = resDict ? resDict.lookupMaybe(PDFName.of('Font'), PDFDict) : null; } catch (_) { fonts = null; }
  const n = (o) => (o && o.asNumber ? o.asNumber() : (ctx.lookup(o) && ctx.lookup(o).asNumber ? ctx.lookup(o).asNumber() : 0));
  return (name) => {
    if (cache.has(name)) return cache.get(name);
    let info = null;
    try {
      const fd = fonts && fonts.lookupMaybe(PDFName.of(name), PDFDict);
      if (fd) {
        const sub = String(fd.get(PDFName.of('Subtype')) || '');
        if (sub === '/Type0') {
          const enc = String(fd.get(PDFName.of('Encoding')) || '');
          const dfa = fd.lookupMaybe(PDFName.of('DescendantFonts'), PDFArray);
          const desc = dfa && dfa.lookupMaybe(0, PDFDict);
          if (enc === '/Identity-H' && desc) {
            const dwo = desc.lookupMaybe(PDFName.of('DW'), PDFNumber); const DW = dwo ? dwo.asNumber() : 1000;
            const map = new Map();
            const W = desc.lookupMaybe(PDFName.of('W'), PDFArray);
            if (W) {
              const a = W.asArray(); let i = 0;
              while (i < a.length) {
                const first = n(a[i]); const nx = ctx.lookup(a[i + 1]) || a[i + 1];
                if (nx instanceof PDFArray) { nx.asArray().forEach((w, k) => map.set(first + k, n(w))); i += 2; }
                else { const last = n(a[i + 1]); const w = n(a[i + 2]); for (let c = first; c <= last && c - first < 70000; c++) map.set(c, w); i += 3; }
              }
            }
            info = { bytes: 2, width: (c) => (map.has(c) ? map.get(c) : DW) };
          }
        } else if (sub === '/TrueType' || sub === '/Type1' || sub === '/MMType1') {
          const W = fd.lookupMaybe(PDFName.of('Widths'), PDFArray);
          if (W) {
            const fc = fd.lookupMaybe(PDFName.of('FirstChar'), PDFNumber); const first = fc ? fc.asNumber() : 0;
            const ws = W.asArray().map(n);
            const desc = fd.lookupMaybe(PDFName.of('FontDescriptor'), PDFDict);
            const mw = desc && desc.lookupMaybe(PDFName.of('MissingWidth'), PDFNumber); const miss = mw ? mw.asNumber() : 0;
            info = { bytes: 1, width: (c) => (c >= first && c - first < ws.length ? ws[c - first] : miss) };
          } else if (stdFont) {
            // one of the 14 standard fonts (Helvetica, Times, Courier ...): widths come from the standard metrics
            const base = String(fd.get(PDFName.of('BaseFont')) || '').replace(/^\/([A-Z]{6}\+)?/, '');
            const sf = stdFont(base);
            if (sf) {
              const diffs = new Map();
              const enc = fd.lookup(PDFName.of('Encoding'));
              if (enc instanceof PDFDict) {
                const d = enc.lookupMaybe(PDFName.of('Differences'), PDFArray);
                if (d) { let code = 0; d.asArray().forEach((v) => { const o = ctx.lookup(v) || v; if (o.asNumber) code = o.asNumber(); else { diffs.set(code, String(o).replace(/^\//, '')); code++; } }); }
              }
              const glyphW = (name) => { try { return sf.embedder.font.getWidthOfGlyph(name); } catch (_) { return undefined; } };
              info = {
                bytes: 1,
                width: (c) => {
                  if (diffs.has(c)) { const w = glyphW(diffs.get(c)); if (w !== undefined) return w; }
                  try { return sf.widthOfTextAtSize(String.fromCharCode(c < 128 || c > 159 ? c : 32), 1000); } catch (_) { return 500; }
                },
              };
            }
          }
        }
      }
    } catch (_) { info = null; }
    cache.set(name, info);
    return info;
  };
}

const cmyk2rgb = (c, m, y, k) => [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];

// Walk the page (and any form objects it draws, up to 3 deep) and list every
// text-showing instruction with its position, width, the stream it lives in
// (owner: null = the page itself, else {ref, stream, text}) and, when
// `decode(fontRef, code)` is given, the text it draws.
export function scanShows(PL, pdfDoc, page, contentText, stdFont, decode) {
  const { PDFName, PDFDict, PDFArray, PDFRef } = PL;
  const ctx = pdfDoc.context;
  const shows = [];
  const walk = (text, res, owner, ctm0, fill0, depth) => {
    const fontInfo = fontInfoFactory(PL, ctx, res, stdFont);
    let fontsDict = null; let xoDict = null;
    try { fontsDict = res ? res.lookupMaybe(PDFName.of('Font'), PDFDict) : null; } catch (_) { /* none */ }
    try { xoDict = res ? res.lookupMaybe(PDFName.of('XObject'), PDFDict) : null; } catch (_) { /* none */ }
    const fontRefOf = (name) => { try { const r = fontsDict && fontsDict.get(PDFName.of(name)); return r instanceof PDFRef ? r : null; } catch (_) { return null; } };
    const ops = parseContent(text);
    let ctm = ctm0; const stack = [];
    let fill = fill0;
    let tm = ID, tlm = ID, fs = 0, font = null, Tc = 0, Tw = 0, Th = 1, TL = 0, Tr = 0;
    const show = (op, items, pre) => {
      const info = font ? fontInfo(font) : null;
      const fref = decode && font ? fontRefOf(font) : null;
      const startM = mul(tm, ctm);
      let adv = 0; let codes = 0; const ok = !!info; let str = '';
      if (info) {
        for (const it of items) {
          if (typeof it === 'number') { adv -= (it / 1000) * fs * Th; continue; }
          const b = strBytes(it);
          for (let i = 0; i + info.bytes - 1 < b.length; i += info.bytes) {
            const code = info.bytes === 2 ? (b[i] << 8) | b[i + 1] : b[i];
            adv += ((info.width(code) / 1000) * fs + Tc + (info.bytes === 1 && code === 32 ? Tw : 0)) * Th;
            codes++;
            if (decode) str += decode(fref, code) || '';
          }
        }
      }
      const [sx, sy] = apply(startM, 0, 0);
      const [ex, ey] = apply(startM, adv, 0);
      const scaleY = Math.hypot(startM[2], startM[3]);
      shows.push({ op, pre, ok, adv, codes, text: str, owner, sx, sy, ex, ey, size: Math.abs(fs) * scaleY, horiz: Math.abs(startM[1]) < 1e-3 * Math.abs(startM[0]) && startM[0] > 0 && Math.abs(startM[2]) < 1e-3 * Math.abs(startM[3]), fs, Th, Tr, color: fill.slice() });
      tm = mul([1, 0, 0, 1, adv, 0], tm);
    };
    for (const op of ops) {
      const a = op.args;
      switch (op.op) {
        case 'q': stack.push([ctm, fill]); break;
        case 'Q': if (stack.length) { const s = stack.pop(); ctm = s[0]; fill = s[1]; } break;
        case 'cm': ctm = mul([num(a, 0), num(a, 1), num(a, 2), num(a, 3), num(a, 4), num(a, 5)], ctm); break;
        case 'g': fill = [num(a, 0), num(a, 0), num(a, 0)]; break;
        case 'rg': fill = [num(a, 0), num(a, 1), num(a, 2)]; break;
        case 'k': fill = cmyk2rgb(num(a, 0), num(a, 1), num(a, 2), num(a, 3)); break;
        case 'sc': case 'scn': {
          const v = a.filter((x) => typeof x === 'number');
          if (v.length === 1) fill = [v[0], v[0], v[0]]; else if (v.length === 3) fill = v.slice(); else if (v.length === 4) fill = cmyk2rgb(v[0], v[1], v[2], v[3]);
          break;
        }
        case 'BT': tm = tlm = ID; break;
        case 'Tf': font = a[0] && a[0].name; fs = num(a, 1); break;
        case 'Tc': Tc = num(a, 0); break;
        case 'Tw': Tw = num(a, 0); break;
        case 'Tz': Th = num(a, 0) / 100; break;
        case 'TL': TL = num(a, 0); break;
        case 'Tr': Tr = num(a, 0); break;
        case 'Tm': tm = tlm = [num(a, 0), num(a, 1), num(a, 2), num(a, 3), num(a, 4), num(a, 5)]; break;
        case 'Td': tlm = mul([1, 0, 0, 1, num(a, 0), num(a, 1)], tlm); tm = tlm; break;
        case 'TD': TL = -num(a, 1); tlm = mul([1, 0, 0, 1, num(a, 0), num(a, 1)], tlm); tm = tlm; break;
        case 'T*': tlm = mul([1, 0, 0, 1, 0, -TL], tlm); tm = tlm; break;
        case 'Tj': show(op, [a[0]], ''); break;
        case '\'': tlm = mul([1, 0, 0, 1, 0, -TL], tlm); tm = tlm; show(op, [a[0]], 'T* '); break;
        case '"': Tw = num(a, 0); Tc = num(a, 1); tlm = mul([1, 0, 0, 1, 0, -TL], tlm); tm = tlm; show(op, [a[2]], `${num(a, 0)} Tw ${num(a, 1)} Tc T* `); break;
        case 'TJ': show(op, (a[0] && a[0].arr) || [], ''); break;
        case 'Do': {
          if (depth >= 3 || !xoDict) break;
          try {
            const ref = xoDict.get(PDFName.of(a[0] && a[0].name));
            const xo = ref instanceof PDFRef ? ctx.lookup(ref) : null;
            if (!xo || !xo.dict || String(xo.dict.get(PDFName.of('Subtype'))) !== '/Form') break;
            const mt = xo.dict.lookupMaybe(PDFName.of('Matrix'), PDFArray);
            const m = mt ? mt.asArray().map((v) => (v.asNumber ? v.asNumber() : 0)) : ID;
            const fres = xo.dict.lookupMaybe(PDFName.of('Resources'), PDFDict) || res;
            const ftext = streamText(PL, xo);
            walk(ftext, fres, { ref, stream: xo, text: ftext }, mul(m, ctm), fill, depth + 1);
          } catch (_) { /* unreadable form: its text is simply not editable this way */ }
          break;
        }
        default: break;
      }
    }
  };
  walk(contentText, page.node.Resources(), null, ID, [0, 0, 0], 0);
  return shows;
}

const streamText = (PL, s) => { try { return toStr(PL.decodePDFRawStream(s).decode()); } catch (_) { return toStr(s.getContents ? s.getContents() : new Uint8Array()); } };

// how many places draw each form object (a form used by several pages must not be edited for one)
const formUse = (PL, pdfDoc) => {
  const { PDFName, PDFDict, PDFRef } = PL;
  const count = new Map();
  for (const [, obj] of pdfDoc.context.enumerateIndirectObjects()) {
    const d = obj instanceof PDFDict ? obj : obj && obj.dict;
    if (!d) continue;
    let res = null;
    try { res = d.lookupMaybe(PDFName.of('Resources'), PDFDict); } catch (_) { res = null; }
    let xo = null;
    try { xo = res && res.lookupMaybe(PDFName.of('XObject'), PDFDict); } catch (_) { xo = null; }
    if (!xo) continue;
    xo.entries().forEach(([, v]) => { if (v instanceof PDFRef) count.set(v.tag, (count.get(v.tag) || 0) + 1); });
  }
  return count;
};

// targets: [{ id, x0, x1, y (PDF baseline, from bottom), size, text }]
// Returns { ok, reason, content (new page stream text), forms: [{ref, stream, content}], colors: {id: [r,g,b]} }
export function planVectorErase(PL, pdfDoc, page, targets, contentText, stdFont) {
  const shows = scanShows(PL, pdfDoc, page, contentText, stdFont);

  // which instructions sit on an edited line?
  const hits = new Map(); // show -> true
  const perTarget = new Map(targets.map((t) => [t.id, { codes: 0, color: null }]));
  for (const sh of shows) {
    if (!sh.horiz) continue;
    const lo = Math.min(sh.sx, sh.ex), hi = Math.max(sh.sx, sh.ex);
    const on = targets.filter((t) => Math.abs(sh.sy - t.y) <= Math.max(1, t.size * 0.3) && hi > t.x0 - 0.5 && lo < t.x1 + 0.5 && sh.size > t.size * 0.55 && sh.size < t.size * 1.8);
    if (!on.length) continue;
    if (!sh.ok) return { ok: false, reason: 'font without width data' };
    if (sh.Tr === 3 || sh.Tr === 7) return { ok: false, reason: 'invisible text over a picture' };
    // the instruction must not also carry words outside the edited line(s)
    const span = hi - lo;
    if (span > 1) {
      const iv = on.map((t) => [t.x0 - t.size * 0.4, t.x1 + t.size * 0.4]).sort((p, q) => p[0] - q[0]);
      let covered = 0, cur = null;
      for (const [p, q] of iv) { if (!cur || p > cur[1]) { if (cur) covered += Math.max(0, Math.min(cur[1], hi) - Math.max(cur[0], lo)); cur = [p, q]; } else cur[1] = Math.max(cur[1], q); }
      if (cur) covered += Math.max(0, Math.min(cur[1], hi) - Math.max(cur[0], lo));
      if (covered < span * 0.9) return { ok: false, reason: 'shared instruction' };
    }
    hits.set(sh, true);
    on.forEach((t) => { const p = perTarget.get(t.id); p.codes += sh.codes; if (!p.color) p.color = sh.color; });
  }
  for (const t of targets) {
    const p = perTarget.get(t.id);
    const chars = t.text.replace(/\s/g, '').length;
    if (!p.codes) return { ok: false, reason: 'line not found in page instructions' };
    if (chars && (p.codes < chars * 0.45 || p.codes > chars * 2.6)) return { ok: false, reason: 'character count mismatch' };
  }
  // group by the stream each instruction lives in
  const groups = new Map();
  for (const sh of hits.keys()) { const key = sh.owner ? sh.owner.ref.tag : 'page'; if (!groups.has(key)) groups.set(key, { owner: sh.owner, list: [] }); groups.get(key).list.push(sh); }
  if ([...groups.values()].some((g) => g.owner)) {
    const use = formUse(PL, pdfDoc);
    for (const g of groups.values()) if (g.owner && (use.get(g.owner.ref.tag) || 0) > 1) return { ok: false, reason: 'form object shared with other pages' };
  }
  // rewrite: each hit becomes a same-width pen advance
  const rewrite = (text, list) => {
    let out = text;
    for (const sh of list.sort((p, q) => q.op.s - p.op.s)) {
      const k = sh.fs * sh.Th;
      const n = k ? -(sh.adv * 1000) / k : 0;
      out = out.slice(0, sh.op.s) + `${sh.pre}[${Number.isFinite(n) ? n.toFixed(3) : 0}] TJ` + out.slice(sh.op.e);
    }
    return out;
  };
  let content = contentText; const forms = [];
  for (const g of groups.values()) {
    if (!g.owner) content = rewrite(contentText, g.list);
    else forms.push({ ref: g.owner.ref, stream: g.owner.stream, content: rewrite(g.owner.text, g.list) });
  }
  const colors = {};
  perTarget.forEach((p, id) => { colors[id] = p.color || [0, 0, 0]; });
  return { ok: true, content, forms, colors, removed: hits.size };
}

// replace a form object's drawing instructions, keeping its other settings (BBox, Matrix, Resources ...)
export function setFormContent(PL, pdfDoc, ref, oldStream, text) {
  const { PDFName } = PL;
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 255;
  const ns = pdfDoc.context.flateStream(bytes);
  oldStream.dict.entries().forEach(([k, v]) => { const n = k.asString(); if (n !== '/Length' && n !== '/Filter' && n !== '/DecodeParms') ns.dict.set(k, v); });
  ns.dict.set(PDFName.of('Filter'), PDFName.of('FlateDecode'));
  pdfDoc.context.assign(ref, ns);
}

// read a page's content as one latin1 string
export function pageContentText(PL, pdfDoc, page) {
  const { PDFArray, decodePDFRawStream } = PL;
  const ctx = pdfDoc.context;
  const c = page.node.Contents();
  let parts = [];
  if (c instanceof PDFArray) parts = c.asArray().map((r) => ctx.lookup(r)).filter(Boolean);
  else if (c) parts = [c];
  return parts.map((p) => { try { return toStr(decodePDFRawStream(p).decode()); } catch (_) { return toStr(p.getContents ? p.getContents() : new Uint8Array()); } }).join('\n');
}

// replace a page's content with `text` (wrapped in q..Q so anything drawn after starts clean)
export function setPageContent(PL, pdfDoc, page, text) {
  const body = `q\n${text}\nQ\n`;
  const bytes = new Uint8Array(body.length);
  for (let i = 0; i < body.length; i++) bytes[i] = body.charCodeAt(i) & 255;
  const ref = pdfDoc.context.register(pdfDoc.context.flateStream(bytes));
  page.node.set(PL.PDFName.of('Contents'), ref);
}

// the 14 standard PDF fonts, for measuring only (kept in a throwaway document)
const STD = { helvetica: 'Helvetica', 'helvetica-bold': 'HelveticaBold', 'helvetica-oblique': 'HelveticaOblique', 'helvetica-boldoblique': 'HelveticaBoldOblique',
  'times-roman': 'TimesRoman', 'times-bold': 'TimesRomanBold', 'times-italic': 'TimesRomanItalic', 'times-bolditalic': 'TimesRomanBoldItalic',
  courier: 'Courier', 'courier-bold': 'CourierBold', 'courier-oblique': 'CourierOblique', 'courier-boldoblique': 'CourierBoldOblique',
  arial: 'Helvetica', arialmt: 'Helvetica', 'arial-boldmt': 'HelveticaBold', 'arial,bold': 'HelveticaBold', timesnewroman: 'TimesRoman', timesnewromanpsmt: 'TimesRoman', 'timesnewromanps-boldmt': 'TimesRomanBold', couriernew: 'Courier' };
export async function makeStdFonts(PL) {
  const doc = await PL.PDFDocument.create();
  const cache = new Map();
  return (base) => {
    const k = STD[String(base).toLowerCase()];
    if (!k || !PL.StandardFonts[k]) return null;
    if (!cache.has(k)) { try { cache.set(k, doc.embedStandardFont(PL.StandardFonts[k])); } catch (_) { cache.set(k, null); } }
    return cache.get(k);
  };
}
