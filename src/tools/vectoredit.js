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
          let enc = String(fd.get(PDFName.of('Encoding')) || '');
          let split = null;
          if (!enc.startsWith('/')) {
            try {
              const t = toStr(PL.decodePDFRawStream(ctx.lookup(fd.get(PDFName.of('Encoding')))).decode());
              if (!/\/WMode\s+1/.test(t)) { split = cmapSplitter(t); if (split) enc = '/Identity-H'; }
            } catch (_) { /* unknown CMap: not measured */ }
          }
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
            info = { bytes: 2, split, width: (c) => (map.has(c) ? map.get(c) : DW) };
          }
        } else if (sub === '/Type3') {
          const W = fd.lookupMaybe(PDFName.of('Widths'), PDFArray);
          const fm = fd.lookupMaybe(PDFName.of('FontMatrix'), PDFArray);
          if (W) {
            const fc = fd.lookupMaybe(PDFName.of('FirstChar'), PDFNumber); const first = fc ? fc.asNumber() : 0;
            const k = fm ? n(fm.asArray()[0]) * 1000 : 1;
            const ws = W.asArray().map((v) => n(v) * k);
            info = { bytes: 1, width: (c) => (c >= first && c - first < ws.length ? ws[c - first] : 0) };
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

// Minimal reader for an embedded CMap (code space ranges and cidrange / cidchar maps), so
// fonts whose codes are 1 or 2 bytes long (or a mix) can be measured.
function cmapSplitter(text) {
  const hex = (h) => parseInt(h, 16);
  const spaces = [];
  for (const blk of text.matchAll(/begincodespacerange([\s\S]*?)endcodespacerange/g)) {
    for (const m of blk[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) spaces.push({ lo: hex(m[1]), hi: hex(m[2]), len: m[1].length / 2 });
  }
  const ranges = [];
  for (const blk of text.matchAll(/begincidrange([\s\S]*?)endcidrange/g)) {
    for (const m of blk[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(\d+)/g)) ranges.push({ lo: hex(m[1]), hi: hex(m[2]), cid: +m[3], len: m[1].length / 2 });
  }
  for (const blk of text.matchAll(/begincidchar([\s\S]*?)endcidchar/g)) {
    for (const m of blk[1].matchAll(/<([0-9a-fA-F]+)>\s*(\d+)/g)) ranges.push({ lo: hex(m[1]), hi: hex(m[1]), cid: +m[2], len: m[1].length / 2 });
  }
  if (!spaces.length) return null;
  return (b) => {
    const out = []; let i = 0;
    while (i < b.length) {
      let taken = 0;
      for (let len = 1; len <= 4 && !taken; len++) {
        if (i + len > b.length) break;
        let code = 0; for (let k = 0; k < len; k++) code = (code << 8) | b[i + k];
        if (spaces.some((sp) => sp.len === len && code >= sp.lo && code <= sp.hi)) {
          const r = ranges.find((q) => q.len === len && code >= q.lo && code <= q.hi);
          out.push({ cid: r ? r.cid + (code - r.lo) : 0, len });
          taken = len;
        }
      }
      if (!taken) { out.push({ cid: 0, len: 1 }); taken = 1; }
      i += taken;
    }
    return out;
  };
}

const cmyk2rgb = (c, m, y, k) => [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];

// Walk the page (and any form objects it draws, up to 3 deep) and list every
// text-showing instruction with its position, width, the stream it lives in
// (owner: null = the page itself, else {ref, stream, text}) and, when
// `decode(fontRef, code)` is given, the text it draws.
// disp: optional transform from PDF space to the page as displayed (pdf.js viewport at
// scale 1). With it, positions are in display coordinates, which keeps rotated pages simple.
export const BOX_TAG = 'UPMbox_';
// names one text instruction by its place, so exactly the instructions of one text box can be found again
export const showKey = (h) => `${h.sx.toFixed(2)}|${h.sy.toFixed(2)}|${h.codes}`;

export function scanShows(PL, pdfDoc, page, contentText, stdFont, decode, disp) {
  const { PDFName, PDFDict, PDFArray, PDFRef } = PL;
  const ctx = pdfDoc.context;
  const shows = [];
  const walk = (text, res, owner, ctm0, fill0, depth, alpha0 = 1) => {
    const fontInfo = fontInfoFactory(PL, ctx, res, stdFont);
    let fontsDict = null; let xoDict = null; let gsDict = null;
    try { gsDict = res ? res.lookupMaybe(PDFName.of('ExtGState'), PDFDict) : null; } catch (_) { /* none */ }
    try { fontsDict = res ? res.lookupMaybe(PDFName.of('Font'), PDFDict) : null; } catch (_) { /* none */ }
    try { xoDict = res ? res.lookupMaybe(PDFName.of('XObject'), PDFDict) : null; } catch (_) { /* none */ }
    const fontRefOf = (name) => { try { const r = fontsDict && fontsDict.get(PDFName.of(name)); return r instanceof PDFRef ? r : null; } catch (_) { return null; } };
    const ops = parseContent(text);
    let ctm = ctm0; const stack = [];
    let fill = fill0;
    let tm = ID, tlm = ID, fs = 0, font = null, Tc = 0, Tw = 0, Th = 1, TL = 0, Tr = 0;
    let alpha = alpha0; // fill opacity from /ca (PowerPoint draws some text fully transparent over a picture of it)
    const tags = [], marks = []; // text boxes written by the PDF Editor carry a tag naming their box and row
    const show = (op, items, pre) => {
      const info = font ? fontInfo(font) : null;
      const fref = font ? fontRefOf(font) : null;
      const startM = mul(tm, ctm);
      let adv = 0; let codes = 0; const ok = !!info; let str = ''; const chars = decode ? [] : null;
      const parts = []; // [{num}] or [{glyph: bytes, a0, a1}] in drawing order, for glyph-level erasing
      if (info) {
        for (const it of items) {
          if (typeof it === 'number') { adv -= (it / 1000) * fs * Th; parts.push({ num: it }); continue; }
          const b = strBytes(it);
          const steps = info.split ? info.split(b) : null;
          for (let i = 0, k = 0; steps ? k < steps.length : i + info.bytes - 1 < b.length; k++) {
            const len = steps ? steps[k].len : info.bytes;
            const code = steps ? steps[k].cid : info.bytes === 2 ? (b[i] << 8) | b[i + 1] : b[i];
            const a0 = adv;
            adv += ((info.width(code) / 1000) * fs + Tc + (info.bytes === 1 && code === 32 ? Tw : 0)) * Th;
            parts.push({ glyph: b.slice(i, i + len), a0, a1: adv });
            i += len;
            codes++;
            if (decode) { const t = decode(fref, code) || ''; str += t; chars.push({ t, code, one: info.bytes === 1, a0, a1: adv }); }
          }
        }
      }
      const posM = disp ? mul(startM, disp) : startM;
      const [sx, sy] = apply(posM, 0, 0);
      const [ex, ey] = apply(posM, adv, 0);
      const scaleY = Math.hypot(posM[2], posM[3]);
      shows.push({ font, mark: marks.length ? marks[marks.length - 1] : null, chars, op, pre, ok, adv, codes, text: str, owner, parts, startM: posM, fref, sx, sy, ex, ey, size: Math.abs(fs) * scaleY, horiz: Math.abs(posM[1]) < 1e-3 * Math.abs(posM[0]) && posM[0] > 0 && Math.abs(posM[2]) < 1e-3 * Math.abs(posM[3]), fs, Th, Tr, alpha, color: fill.slice() });
      tm = mul([1, 0, 0, 1, adv, 0], tm);
    };
    for (const op of ops) {
      const a = op.args;
      switch (op.op) {
        // text state (font, size, spacing, scaling, leading, render mode) is part of the
        // graphics state: Q restores it just like the transform and colour
        case 'q': stack.push([ctm, fill, font, fs, Tc, Tw, Th, TL, Tr, alpha]); break;
        case 'Q': if (stack.length) { const s = stack.pop(); [ctm, fill, font, fs, Tc, Tw, Th, TL, Tr, alpha] = s; } break;
        case 'cm': ctm = mul([num(a, 0), num(a, 1), num(a, 2), num(a, 3), num(a, 4), num(a, 5)], ctm); break;
        case 'g': fill = [num(a, 0), num(a, 0), num(a, 0)]; break;
        case 'rg': fill = [num(a, 0), num(a, 1), num(a, 2)]; break;
        case 'k': fill = cmyk2rgb(num(a, 0), num(a, 1), num(a, 2), num(a, 3)); break;
        case 'sc': case 'scn': {
          const v = a.filter((x) => typeof x === 'number');
          if (v.length === 1) fill = [v[0], v[0], v[0]]; else if (v.length === 3) fill = v.slice(); else if (v.length === 4) fill = cmyk2rgb(v[0], v[1], v[2], v[3]);
          break;
        }
        case 'BMC': case 'BDC': { const t = (a[0] && a[0].name) || ''; const own = t.startsWith(BOX_TAG); tags.push(own); if (own) marks.push(t); break; }
        case 'EMC': if (tags.pop()) marks.pop(); break;
        case 'BT': tm = tlm = ID; break;
        case 'Tf': font = a[0] && a[0].name; fs = num(a, 1); break;
        case 'Tc': Tc = num(a, 0); break;
        case 'Tw': Tw = num(a, 0); break;
        case 'Tz': Th = num(a, 0) / 100; break;
        case 'TL': TL = num(a, 0); break;
        case 'Tr': Tr = num(a, 0); break;
        case 'gs': {
          try {
            const g = gsDict && gsDict.lookup(PDFName.of(a[0] && a[0].name));
            const ca = g && g.lookup ? g.lookup(PDFName.of('ca')) : null;
            if (ca && ca.asNumber) alpha = ca.asNumber();
          } catch (_) { /* unreadable state: keep the opacity */ }
          break;
        }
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
            walk(ftext, fres, { ref, stream: xo, text: ftext }, mul(m, ctm), fill, depth + 1, alpha);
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
// hiddenOk: the line exists only as invisible text whose visible copy is a picture that the
// caller removes, so the invisible glyphs are what gets replaced
export function planVectorErase(PL, pdfDoc, page, targets, contentText, stdFont, disp, hiddenOk) {
  const shows = scanShows(PL, pdfDoc, page, contentText, stdFont, null, disp);

  // which instructions sit on an edited line?
  const hits = new Map(); // show -> true
  const perTarget = new Map(targets.map((t) => [t.id, { codes: 0, color: null, hidden: 0 }]));
  for (const sh of shows) {
    if (!sh.horiz) continue;
    const lo = Math.min(sh.sx, sh.ex), hi = Math.max(sh.sx, sh.ex);
    // own: the box's instructions are known, so nothing else on that height is touched (a dotted line, a neighbour)
    const mine = targets.filter((t) => t.own && t.own.has(showKey(sh)));
    const on = mine.length ? mine : targets.filter((t) => !t.own && !(t.skipBoxes && sh.mark) && Math.abs(sh.sy - t.y) <= Math.max(1, t.size * 0.3) && hi > t.x0 - 0.5 && lo < t.x1 + 0.5 && sh.size > t.size * 0.55 && sh.size < t.size * 1.8);
    if (!on.length) continue;
    if (!sh.ok) return { ok: false, reason: 'font without width data' };
    const invisible = sh.Tr === 3 || sh.Tr === 7 || sh.alpha < 0.02;
    // If the instruction also carries words outside the edited line(s), only the glyphs
    // whose middle falls on an edited line are taken out; the others stay exactly in place.
    const inside = (x) => mine.length || on.some((t) => x > t.x0 - t.size * 0.12 && x < t.x1 + t.size * 0.12);
    let partial = false; let removed = 0;
    const drop = sh.parts.map((g) => {
      if (!g.glyph) return false;
      const mid = apply(sh.startM, (g.a0 + g.a1) / 2, 0)[0];
      const d = inside(mid); if (d) removed++; else partial = true;
      return d;
    });
    if (!removed) continue;
    hits.set(sh, partial ? drop : true);
    on.forEach((t) => { const p = perTarget.get(t.id); if (invisible) p.hidden += removed; else { p.codes += removed; if (!p.color) p.color = sh.color; } });
  }
  for (const t of targets) {
    const p = perTarget.get(t.id);
    const chars = t.text.replace(/\s/g, '').length;
    if (!p.codes && p.hidden) {
      // Some reports put an invisible, searchable copy over the visible text, at slightly
      // different positions and sizes. Take the visible glyphs in the same spot too.
      for (const sh of shows) {
        if (!sh.horiz || hits.has(sh) || sh.Tr === 3 || sh.Tr === 7 || sh.alpha < 0.02 || !sh.ok) continue;
        if (Math.abs(sh.sy - t.y) > t.size * 0.8 || sh.ex < t.x0 - 1 || sh.sx > t.x1 + 1) continue;
        let removed = 0, partial = false;
        const drop = sh.parts.map((g) => {
          if (!g.glyph) return false;
          const mid = apply(sh.startM, (g.a0 + g.a1) / 2, 0)[0];
          const d = mid > t.x0 - t.size * 0.12 && mid < t.x1 + t.size * 0.12;
          if (d) removed++; else partial = true;
          return d;
        });
        if (!removed) continue;
        hits.set(sh, partial ? drop : true);
        p.codes += removed; if (!p.color) p.color = sh.color;
      }
      if (!p.codes && hiddenOk) p.codes = p.hidden;
      if (!p.codes) return { ok: false, reason: 'invisible text over a picture' };
      continue;
    }
    if (!p.codes && t.skipBoxes) return planVectorErase(PL, pdfDoc, page, targets.map((q) => ({ ...q, skipBoxes: false })), contentText, stdFont, disp, hiddenOk);
    if (!p.codes) return { ok: false, reason: 'line not found in page instructions' };
    if (t.own) continue;
    // text drawn two or three times over itself (fake bold) is normal; far more means a mismatch
    if (chars && (p.codes < chars * 0.45 || p.codes > chars * 4.5)) return { ok: false, reason: 'character count mismatch' };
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
    const hex = (bytes) => bytes.map((v) => v.toString(16).padStart(2, '0')).join('');
    for (const sh of list.sort((p, q) => q.op.s - p.op.s)) {
      const k = sh.fs * sh.Th;
      const drop = hits.get(sh);
      let body;
      if (drop === true) {
        const n = k ? -(sh.adv * 1000) / k : 0;
        body = `[${Number.isFinite(n) ? n.toFixed(3) : 0}]`;
      } else {
        const out2 = []; let buf = []; let gap = 0;
        const flushGap = () => { if (gap) { out2.push((k ? -(gap * 1000) / k : 0).toFixed(3)); gap = 0; } };
        const flushBuf = () => { if (buf.length) { out2.push(`<${hex(buf)}>`); buf = []; } };
        sh.parts.forEach((g, i) => {
          if (g.num !== undefined) { flushBuf(); flushGap(); out2.push(String(g.num)); return; }
          if (drop[i]) { flushBuf(); gap += g.a1 - g.a0; } else { flushGap(); buf.push(...g.glyph); }
        });
        flushBuf(); flushGap();
        body = `[${out2.join(' ')}]`;
      }
      out = out.slice(0, sh.op.s) + `${sh.pre}${body} TJ` + out.slice(sh.op.e);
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

// which embedded font (by object reference) draws the text at a line's position
// (font names can repeat in one PDF, so a name is not enough)
export function fontRefAt(shows, x, y, w, size) {
  let best = null, bd = 1e9;
  for (const h of shows) {
    if (!h.horiz || !h.fref || h.Tr === 3 || h.Tr === 7) continue;
    if (Math.abs(h.sy - y) > Math.max(1.5, size * 0.35)) continue;
    if (h.ex < x - 1 || h.sx > x + Math.max(2, w) + 1) continue;
    const d = Math.abs(h.sx - x) + Math.abs(h.sy - y) * 4;
    if (d < bd) { bd = d; best = h.fref; }
  }
  return best;
}
