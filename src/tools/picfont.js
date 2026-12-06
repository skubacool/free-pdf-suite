// Which font is in a "text picture"? PowerPoint / Canva draw a line as a one-colour picture
// whose transparency mask holds the letter shapes when the real font could not be embedded
// (Montserrat, Poppins ...). The invisible copy of the text above it is labelled with a
// stand-in font (often Calibri). To rewrite such a line in the font people actually see, the
// mask is compared with the same words drawn in common free fonts (all SIL Open Font
// Licence / Apache, from Google Fonts) and the closest shape wins.
import { googleFontBytes } from './fontmatch.js';

const FAMILIES = ['Montserrat', 'Poppins', 'Inter', 'Roboto', 'Open Sans', 'Lato', 'Arimo', 'Noto Sans', 'Raleway', 'Nunito', 'Oswald', 'Kanit', 'Prompt', 'Sarabun'];
const H = 40; // comparison height in pixels

const faceCache = new Map();
function face(family, w) {
  const key = `${family}|${w}`;
  if (!faceCache.has(key)) {
    faceCache.set(key, (async () => {
      try {
        const bytes = await googleFontBytes(family, w, false);
        if (!bytes) return null;
        const fk = window.fontkit.create(new Uint8Array(bytes));
        return { family, w, bytes: new Uint8Array(bytes), fk };
      } catch (_) { return null; }
    })());
  }
  return faceCache.get(key);
}

// the picture's mask as 0/1 pixels
function maskOf(PL, pdfDoc, imgRef) {
  const { PDFName, PDFRef } = PL;
  const obj = imgRef instanceof PDFRef ? pdfDoc.context.lookup(imgRef) : imgRef;
  const sm = obj && obj.dict ? obj.dict.lookup(PDFName.of('SMask')) : null;
  if (!sm || !sm.dict) return null;
  const n = (k, d) => { const v = sm.dict.lookup(PDFName.of(k)); return v && v.asNumber ? v.asNumber() : d; };
  const w = n('Width', 0), h = n('Height', 0), bpc = n('BitsPerComponent', 8);
  if (!w || !h || w * h > 4e6) return null;
  let data;
  try { data = PL.decodePDFRawStream(sm).decode(); } catch (_) { return null; }
  const out = new Uint8Array(w * h);
  const row = Math.ceil((w * bpc) / 8);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v;
      if (bpc === 8) v = data[y * row + x] > 127;
      else if (bpc === 1) v = (data[y * row + (x >> 3)] >> (7 - (x & 7))) & 1;
      else return null;
      out[y * w + x] = v ? 1 : 0;
    }
  }
  return { w, h, px: out };
}

// crop to the ink and scale to H pixels high; returns {w, px}
function normalise(get, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (get(x, y)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const W = Math.max(1, Math.round((bw * H) / bh));
  const px = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // area sample: any ink in the source cell
      const sx0 = x0 + Math.floor((x * bw) / W), sx1 = x0 + Math.max(Math.floor(((x + 1) * bw) / W), Math.floor((x * bw) / W) + 1);
      const sy0 = y0 + Math.floor((y * bh) / H), sy1 = y0 + Math.max(Math.floor(((y + 1) * bh) / H), Math.floor((y * bh) / H) + 1);
      let ink = 0, all = 0;
      for (let yy = sy0; yy < sy1; yy++) for (let xx = sx0; xx < sx1; xx++) { all++; if (get(xx, yy)) ink++; }
      px[y * W + x] = ink * 2 >= all ? 1 : 0;
    }
  }
  return { w: W, px };
}

// the words drawn in one font, as 0/1 pixels
function drawn(fk, text, track = 0) { // track: extra letter spacing, in em
  const run = fk.layout(text);
  if (run.glyphs.some((g) => !g.id && !/\s/.test(String.fromCodePoint(...(g.codePoints || [32]))))) return null; // a letter the font lacks
  const em = 120; const s = em / fk.unitsPerEm;
  const tu = track * fk.unitsPerEm;
  let adv = 0; run.positions.forEach((p) => { adv += p.xAdvance + tu; });
  const cw = Math.ceil(adv * s) + 40, ch = Math.ceil(em * 1.6);
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000';
  let x = 0;
  run.glyphs.forEach((gl, i) => {
    const p = run.positions[i];
    g.save();
    g.translate(20 + (x + p.xOffset) * s, em * 1.15 - p.yOffset * s);
    g.scale(s, -s);
    try { g.fill(new Path2D(gl.path.toSVG())); } catch (_) { /* empty glyph */ }
    g.restore();
    x += p.xAdvance + tu;
  });
  const d = g.getImageData(0, 0, cw, ch).data;
  return normalise((xx, yy) => d[(yy * cw + xx) * 4 + 3] > 127, cw, ch);
}

// shape agreement, forgiving one pixel of drift: the share of each one's ink that lies on
// (or right next to) the other's
function score(a, b) {
  const W = Math.max(a.w, b.w);
  const at = (m, x, y) => (x >= 0 && x < m.w && y >= 0 && y < H ? m.px[y * m.w + x] : 0);
  const near = (m, x, y) => at(m, x, y) || at(m, x - 1, y) || at(m, x + 1, y) || at(m, x, y - 1) || at(m, x, y + 1);
  let pa = 0, pb = 0, ha = 0, hb = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (at(a, x, y)) { pa++; if (near(b, x, y)) ha++; else if (!at(b, x, y)) ha -= 0; }
      if (at(b, x, y)) { pb++; if (near(a, x, y)) hb++; }
    }
  }
  return pa + pb ? (ha + hb) / (pa + pb) : 0;
}

// Returns { family, w, bytes, score } for the free font that best matches the picture, or
// null when the PDF's own font matches at least as well (or nothing matches clearly).
// prefer: families already matched in this document (a deck keeps to a few fonts), which win
// near-ties between look-alikes (Montserrat / Kanit / Poppins in capitals)
export async function matchPictureFont(PL, pdfDoc, imgRef, text, bold, ownFk, prefer = []) {
  const t = String(text || '').trim();
  if (t.replace(/\s/g, '').length < 2) return null;
  const m = maskOf(PL, pdfDoc, imgRef);
  if (!m) return null;
  const target = normalise((x, y) => m.px[y * m.w + x], m.w, m.h);
  if (!target) return null;
  // PowerPoint titles often carry letter spacing: fit it so the line is as long as the picture's
  const fitted = (fk) => {
    const a = drawn(fk, t, 0); if (!a) return null;
    const b = drawn(fk, t, 0.2); if (!b) return null;
    let track = b.w === a.w ? 0 : (0.2 * (target.w - a.w)) / (b.w - a.w);
    track = Math.max(-0.05, Math.min(0.4, track));
    if (Math.abs(track) < 0.004) return { r: a, track: 0 };
    return { r: drawn(fk, t, track), track };
  };
  const tryFaces = async (list) => (await Promise.all(list.map(([f, w]) => face(f, w)))).filter(Boolean).map((fc) => {
    let sc = 0, track = 0;
    try { const f = fitted(fc.fk); if (f && f.r) { sc = score(target, f.r); track = f.track; } } catch (_) { sc = 0; }
    return { ...fc, score: sc, track };
  });
  let own = 0;
  if (ownFk) { try { const o = fitted(ownFk); if (o && o.r) own = score(target, o.r); } catch (_) { /* unreadable */ } }
  const w0 = bold ? 700 : 400;
  let found = await tryFaces(FAMILIES.map((f) => [f, w0]));
  found.sort((a, b) => b.score - a.score);
  if (!found.length) return null;
  // the two closest families in nearby weights
  const near = [];
  found.slice(0, 2).forEach((top) => [w0 - 200, w0 - 100, w0 + 100, w0 + 200, w0 + 300].filter((w) => w >= 100 && w <= 900).forEach((w) => near.push([top.family, w])));
  found = found.concat(await tryFaces(near));
  // a weight file that is missing falls back to 400/700: those are duplicates, fine
  const adj = (f) => f.score + (prefer.includes(f.family) ? 0.03 : 0);
  found.sort((a, b) => adj(b) - adj(a));
  const best = found[0];
  if (!best || best.score < 0.75 || best.score < own + 0.05) return null;
  return { family: best.family, w: best.w, bytes: best.bytes, score: best.score, own, track: best.track };
}
