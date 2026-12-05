// Identifies Thai vowel and tone marks that a PDF stores without a usable character.
//
// Many PDF makers (Canva, Excel/Word with Tahoma, some printers) keep raised or shifted
// copies of Thai marks (่ ้ ๊ ๋ ์ ั ิ ี ึ ื ็ ํ ุ ู) as separate glyphs and label them with
// nothing, or with a stray letter such as "." "Y" or "=". Text copied from such a PDF
// reads "เมื.อ" instead of "เมื่อ". We draw each suspicious glyph, normalise it to a
// small bitmap, and compare its shape with the same marks drawn from a complete Thai
// font hosted on this site. A glyph is only named when one mark clearly wins; an
// unclear glyph is left alone, because a wrong tone mark is worse than a missing one.
const BELOW = new Set([0x0E38, 0x0E39, 0x0E3A]);
const MARKS = [0x0E31, 0x0E34, 0x0E35, 0x0E36, 0x0E37, 0x0E47, 0x0E48, 0x0E49, 0x0E4A, 0x0E4B, 0x0E4C, 0x0E4D, 0x0E38, 0x0E39];
const N = 24;

let refPromise = null;
const appBase = () => { const a = document.querySelector('script[src*="app.js"]'); return a ? new URL('.', a.src).href : '/'; };

function bitmapOf(glyph) {
  try {
    const b = glyph.bbox; const w = b.maxX - b.minX, h = b.maxY - b.minY;
    if (!(w > 0 && h > 0) || !glyph.path.commands.length) return null;
    const cv = document.createElement('canvas'); cv.width = N; cv.height = N;
    const g = cv.getContext('2d', { willReadFrequently: true });
    const k = (N - 4) / Math.max(w, h);
    // fit the longer side, keep proportions, flip y (font units go up)
    g.setTransform(k, 0, 0, -k, (N - w * k) / 2 - b.minX * k, (N + h * k) / 2 + b.minY * k);
    g.fill(new Path2D(glyph.path.toSVG()));
    const d = g.getImageData(0, 0, N, N).data;
    const bits = new Uint8Array(N * N);
    for (let i = 0; i < N * N; i++) bits[i] = d[i * 4 + 3] > 100 ? 1 : 0;
    return { bits, aspect: w / h };
  } catch (_) { return null; }
}

// reference shapes, drawn once from the hosted TH Sarabun New (regular)
export function referenceMarks() {
  if (!refPromise) {
    refPromise = (async () => {
      try {
        const res = await fetch(`${appBase()}fonts/THSarabunNew.ttf`);
        if (!res.ok) return [];
        const fk = window.fontkit.create(new Uint8Array(await res.arrayBuffer()));
        return MARKS.map((cp) => ({ cp, below: BELOW.has(cp), bm: bitmapOf(fk.glyphForCodePoint(cp)) })).filter((r) => r.bm);
      } catch (_) { return []; }
    })();
  }
  return refPromise;
}

const score = (a, b) => {
  let inter = 0, uni = 0;
  for (let i = 0; i < a.bits.length; i++) { const x = a.bits[i], y = b.bits[i]; if (x && y) inter++; if (x || y) uni++; }
  const iou = uni ? inter / uni : 0;
  return iou - 0.35 * Math.abs(Math.log(a.aspect / b.aspect));
};

// glyph (fontkit) -> Thai mark code point, or 0 when not sure.
// upem: the font's units per em. A mark that sits below the baseline can only be a
// below-mark (ุ ู), one above it only an above-mark.
export function identifyMark(glyph, refs, upem = 1000) {
  if (!refs || !refs.length) return 0;
  const bm = bitmapOf(glyph);
  if (!bm) return 0;
  let below;
  try { below = glyph.bbox.maxY < 0.12 * upem; } catch (_) { return 0; }
  const pool = refs.filter((r) => r.below === below);
  // a mark must also have roughly the reference's proportions (a thin stroke is never a round dot)
  const ranked = pool.filter((r) => Math.abs(Math.log(bm.aspect / r.bm.aspect)) < Math.log(1.6)).map((r) => ({ cp: r.cp, s: score(bm, r.bm) })).sort((x, y) => y.s - x.s);
  if (!ranked.length) return 0;
  const best = ranked[0], second = ranked[1];
  // the four upper vowels ิ ี ึ ื differ only by small strokes: they need a clearer win
  const close = new Set([0x0E34, 0x0E35, 0x0E36, 0x0E37]);
  const small = new Set([0x0E48, 0x0E4D, 0x0E47, 0x0E31]); // short strokes and dots
  const margin = second && ((close.has(best.cp) && close.has(second.cp)) || (small.has(best.cp) && small.has(second.cp))) ? 0.2 : 0.14;
  if (best.s >= 0.55 && (!second || best.s - second.s >= margin)) return best.cp;
  return 0;
}

// for tests
if (typeof window !== 'undefined') window.__upmMarks = { referenceMarks, identifyMark };
