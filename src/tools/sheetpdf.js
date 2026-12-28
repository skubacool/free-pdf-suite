// Helpers for Excel/CSV to PDF: read CSV text in the right encoding and lay cells out without cutting any text off.

/** Decode a CSV file: UTF-8 or UTF-16, else the older Thai (874) or Western (1252) Windows encodings Excel saves. */
export function csvText(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (_) { /* not UTF-8 */ }
  // Thai words are long runs of high bytes; accented Western letters mostly stand alone.
  let high = 0, run = 0;
  for (let i = 0; i < b.length; i++) if (b[i] >= 0xa1) { high++; if (b[i - 1] >= 0xa1 || b[i + 1] >= 0xa1) run++; }
  return new TextDecoder(run > high / 2 ? 'windows-874' : 'windows-1252').decode(b);
}

const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('th', { granularity: 'grapheme' }) : null;
const letters = (s) => (seg ? Array.from(seg.segment(s), (x) => x.segment) : Array.from(s));

/** Break one cell into lines that fit `width`, at spaces where possible. Nothing is dropped. */
export function wrapCell(value, width, measure) {
  const out = [];
  for (const para of value.split(/\r\n|\r|\n/)) {
    if (measure(para) <= width) { out.push(para); continue; }
    let line = '';
    for (const g of letters(para)) {
      if (line && measure(line + g) > width) {
        const cut = line.lastIndexOf(' ');
        if (cut > 0 && g !== ' ') { out.push(line.slice(0, cut)); line = line.slice(cut + 1); } else { out.push(line); line = ''; }
      }
      if (line || g !== ' ') line += g;
    }
    if (line) out.push(line);
  }
  return out;
}

/** Column widths that follow the contents; the type gets smaller (never below 5.5pt) when the table is too wide. */
export function fitColumns(natural, avail, size) {
  const want = natural.map((w) => Math.min(w, 260) + 6), total = want.reduce((a, b) => a + b, 0);
  if (total <= avail) return { widths: want.map((w) => w + (avail - total) / want.length), size };
  return { widths: want.map((w) => (w / total) * avail), size: Math.max(5.5, (size * avail) / total) };
}
