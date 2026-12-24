// Lines to write on: "Name ..........", "______" or a drawn rule. A click near one places the text on it.
import { rangeBox } from './textlayer.js';

const LEADER = /(?:[.…_․‥]\s?){4,}/g; // dots, ellipses, underscores
const LETTERS = /[A-Za-z0-9\u0E01-\u0E2E]/g;
export const hasWords = (s) => (String(s).replace(LEADER, '').match(LETTERS) || []).length >= 2;

// the dotted or underscored part of a printed line that lies under a point (page units), or null:
// { x: where typing starts, base: baseline to write on, tpl: line whose font and size fit, label: words in front }
export function leaderAt(segs, px, py) {
  for (const s of segs) {
    if (s.box || py < s.line.base - s.size * 1.5 || py > s.line.base + s.size * 0.5) continue;
    let from = 0;
    for (const m of s.line.str.matchAll(LEADER)) {
      const b = rangeBox(s.line, m.index, m.index + m[0].trimEnd().length);
      const label = s.line.str.slice(from, m.index).trim(); from = m.index + m[0].length;
      if (!b || px < b.x - 1 || px > b.x + b.w + 1) continue;
      const near = segs.filter((q) => q !== s && Math.abs(q.line.base - s.line.base) < s.size * 0.7);
      // words already written on this line: start after the ones to the left of the click
      const done = near.filter((q) => hasWords(q.text) && q.line.x >= b.x - 2 && q.line.x < px).map((q) => q.line.x + q.line.w);
      const before = near.filter((q) => hasWords(q.text) && q.line.x + q.line.w <= b.x + 2).sort((a, c) => c.line.x - a.line.x)[0];
      const x = Math.max(b.x + s.size * 0.25, ...done.map((r) => r + s.size * 0.35));
      return { x: x < b.x + b.w - 4 ? x : px, base: s.line.base - s.size * 0.1, tpl: hasWords(s.text) ? s : before || null, label: label || (before ? before.text : '') };
    }
  }
  return null;
}

// a drawn or scanned rule just under a point, read from the page picture: a long thin dark row with clear paper above it.
// k: picture pixels per page unit. Returns { y, x0, x1 } in page units, or null.
export function ruleUnder(canvas, k, px, py, size) {
  const X0 = Math.max(0, Math.round((px - 220) * k)), X1 = Math.min(canvas.width, Math.round((px + 220) * k));
  const Y0 = Math.max(0, Math.round((py - size * 1.1) * k)), Y1 = Math.min(canvas.height, Math.round((py + size * 1.5) * k));
  const W = X1 - X0, H = Y1 - Y0; if (W < 40 || H < 6) return null;
  let d; try { d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(X0, Y0, W, H).data; } catch (_) { return null; }
  const dark = (x, y) => { const i = (y * W + x) * 4; return d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 < 170; };
  const at = Math.round(px * k) - X0, gap = Math.max(2, Math.round(3.5 * k)), up = Math.max(3, Math.round(2.5 * k));
  const reach = (y, dir) => { let last = at, miss = 0; for (let x = at; x >= 0 && x < W && miss <= gap; x += dir) if (dark(x, y)) { last = x; miss = 0; } else miss++; return last; };
  for (let y = Math.max(up, Math.round((py - size * 0.35) * k) - Y0); y < H; y++) {
    const a = reach(y, -1), b = reach(y, 1);
    if (b - a < 60 * k) continue;
    let n = 0; for (let x = a; x <= b; x++) if (dark(x, y - up)) n++;
    if (n > (b - a) * 0.06) continue; // the middle of a line of text or a filled area, not a rule
    return { y: (y + Y0) / k, x0: (a + X0) / k, x1: (b + X0) / k };
  }
  return null;
}
