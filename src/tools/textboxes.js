// Text boxes of the PDF Editor. What the editor writes is wrapped in a tag (UPMbox_<box>_<row>_<align>), because
// one typed line can need several fonts (the PDF's own copy plus one for the letters it lacks) and a reader then
// sees several unrelated pieces. With the tag, the pieces come back as one line and the rows as one box.
import { BOX_TAG, showKey } from './vectoredit.js';

const ALIGN = { l: 'left', c: 'center', r: 'right' };
let seq = 0; // several boxes can be written in the same moment
export const newBoxId = () => Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36) + (seq++).toString(36);
export const boxTag = (id, row, align) => `${BOX_TAG}${id}_${row}_${(align || 'left')[0]}`;
const readTag = (t) => { const m = /^UPMbox_([a-z0-9]+)_(\d+)_([lcr])$/.exec(t || ''); return m ? { box: m[1], row: +m[2], align: ALIGN[m[3]] } : null; };

const COPY = /^UPMF\d/; // the PDF's own font, copied by the editor
const OURS = /^UPMF\d|-\d{3,12}$/; // or a font added next to it

// shows: text instructions in drawing order -> groups, one per written row
export function boxRows(shows) {
  const vis = shows.filter((h) => h.horiz && h.codes && h.Tr !== 3 && h.Tr !== 7);
  const byTag = new Map(); const loose = [];
  for (const h of vis) {
    const t = readTag(h.mark);
    if (t) { if (!byTag.has(h.mark)) byTag.set(h.mark, { ...t, shows: [] }); byTag.get(h.mark).shows.push(h); } else if (!h.owner && OURS.test(h.font || '')) loose.push(h);
  }
  // files saved before the tags existed: pieces the editor wrote side by side are joined again
  const old = [];
  for (const h of loose.map((q, i) => [q, i]).sort((a, b) => a[0].sx - b[0].sx || a[1] - b[1]).map((q) => q[0])) {
    const g = old.find((o) => Math.abs(o.y - h.sy) < 0.2 * o.size && h.size > o.size * 0.78 && h.size < o.size * 1.28 && h.sx - o.end < 0.4 * o.size && h.sx - o.end > -1.2 * o.size && String(o.shows[0].color) === String(h.color));
    if (g) { g.shows.push(h); g.end = Math.max(g.end, h.ex); } else old.push({ y: h.sy, size: h.size, end: h.ex, shows: [h] });
  }
  return [...byTag.values(), ...old.filter((g) => g.shows.some((h) => COPY.test(h.font)))];
}

// one group -> the line it shows, with the exact place of every letter
export function rowLine(g, toX, toY, charOf) {
  const main = g.shows.find((h) => COPY.test(h.font)) || g.shows[0];
  const runs = []; let str = '', end = null;
  for (const h of g.shows) {
    const k = h.adv ? (h.ex - h.sx) / h.adv : 1;
    for (const c of h.chars || []) {
      const x = toX(h.sx + c.a0 * k), w = (c.a1 - c.a0) * k; const t = charOf(h, c);
      if (end != null && x - end > main.size * 0.12 && !/\s$/.test(str) && !/^\s/.test(t)) { runs.push({ str: ' ', x: end, w: x - end, start: str.length }); str += ' '; }
      runs.push({ str: t, x, w, start: str.length }); str += t; end = Math.max(end ?? -Infinity, x + w);
    }
  }
  const x = Math.min(...runs.map((r) => r.x));
  return { main, own: new Set(g.shows.map(showKey)), line: { str, x, w: end - x, base: toY(main.sy), size: main.size, runs } };
}

// take the pieces that now belong to a box out of the lines read by pdf.js
export function withoutBoxes(lines, rows) {
  const out = [];
  for (const l of lines) {
    const left = l.runs.filter((r) => {
      const t = r.str.replace(/\s/g, ''); if (!t) return true;
      const own = rows.find((q) => Math.abs(q.line.base - l.base) < 0.35 * q.line.size && l.size > q.line.size * 0.6 && l.size < q.line.size * 1.6 && r.x > q.line.x - 1 && r.x + r.w < q.line.x + q.line.w + 1 && [...t].filter((c) => q.line.str.includes(c)).length >= t.length * 0.6);
      if (own && !own.fontName && Math.abs(r.x - own.mainX) < 1) own.fontName = l.fontName;
      if (own) own.anyFont = own.anyFont || l.fontName;
      return !own;
    });
    if (left.length === l.runs.length) { out.push(l); continue; }
    while (left.length && !left[0].str.trim()) left.shift();
    while (left.length && !left[left.length - 1].str.trim()) left.pop();
    if (!left.length) continue;
    let str = ''; const runs = left.map((r) => { const q = { ...r, start: str.length }; str += r.str; return q; });
    const end = Math.max(...runs.map((r) => r.x + r.w));
    out.push({ ...l, runs, str, x: runs[0].x, w: end - runs[0].x });
  }
  return out;
}

// the rows of one box, handled as one: selected, dragged and edited together
export function joinRows(segs) {
  const out = [], boxes = new Map();
  for (const s of segs) { if (!s.box) { out.push(s); continue; } if (!boxes.has(s.box)) boxes.set(s.box, []); boxes.get(s.box).push(s); }
  for (const list of boxes.values()) {
    if (list.length < 2) { out.push(list[0]); continue; }
    const rows = list.slice().sort((a, b) => a.row - b.row); const a = rows[0], z = rows[rows.length - 1];
    const x = Math.min(...rows.map((q) => q.line.x)), right = Math.max(...rows.map((q) => q.line.x + q.line.w));
    const text = []; rows.forEach((q) => { text[q.row - a.row] = q.text; });
    out.push({ ...a, rows, n: z.row - a.row + 1, gap: (z.line.base - a.line.base) / (z.row - a.row), text: Array.from(text, (t) => t || '').join('\n'), own: new Set(rows.flatMap((q) => [...q.own])), hidden: rows.reduce((k, q) => k + q.hidden, 0), line: { ...a.line, x, w: right - x } });
  }
  return out;
}
