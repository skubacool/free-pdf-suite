// pdf-lib writes glyphs side by side and ignores the font's own mark positions, so Thai marks that
// must move (the ่ of ปี่, the ์ of ธิ์) were drawn a little off. This adds those positions to every
// drawText call: the glyphs stay the same, only text rise and small sideways moves are added.
const MARK = /[\u0E31\u0E33\u0E34-\u0E3A\u0E47-\u0E4E]/;
const num = (n) => String(Math.round(n * 1000) / 1000);

/** items: [{ hex, dx, dy }] with dx/dy in thousandths of the text size. Returns the inside of a
 *  hex string that continues as normal operators: "aa> Tj 1.2 Ts <bb> Tj 0 Ts <cc". */
export function withPositions(items, size) {
  const runs = [];
  for (const it of items) {
    const l = runs[runs.length - 1], dx = Math.round(it.dx || 0), dy = Math.round(it.dy || 0);
    if (l && l.dx === dx && l.dy === dy && !dx) l.hex += it.hex; else runs.push({ hex: it.hex, dx, dy });
  }
  let s = '', rise = 0;
  runs.forEach((r, i) => {
    if (i) s += '> Tj ';
    else if (r.dx || r.dy) s += '> Tj ';
    const back = i ? runs[i - 1].dx : 0, move = back - r.dx; // TJ moves left for a positive number
    if (move) s += `[${move}] TJ `;
    if (r.dy !== rise) { s += `${num(r.dy / 1000 * size)} Ts `; rise = r.dy; }
    s += (i || r.dx || r.dy ? '<' : '') + r.hex;
  });
  const last = runs[runs.length - 1];
  if (last && (last.dx || rise)) s += `> Tj ${last.dx ? `[${last.dx}] TJ ` : ''}${rise ? '0 Ts ' : ''}<`;
  return s;
}

export function installThaiMarks(L) {
  if (!L || !L.PDFPage || L.PDFPage.prototype.__upmThai) return;
  const draw = L.PDFPage.prototype.drawText;
  L.PDFPage.prototype.drawText = function drawThai(text, options = {}) {
    const font = options.font || this.font, emb = font && font.embedder;
    if (!MARK.test(String(text)) || !emb || !emb.font || !emb.font.layout) return draw.call(this, text, options);
    const size = options.size || this.fontSize || 24, own = Object.prototype.hasOwnProperty.call(font, 'encodeText'), was = font.encodeText;
    font.encodeText = function encode(line) {
      line = String(line).replace(/([\u0E48-\u0E4B])\u0E33/g, '\u0E4D$1\u0E32'); // น้ำ: the circle goes under the tone mark
      const out = was.call(font, line);
      try {
        if (!MARK.test(line)) return out;
        const run = emb.font.layout(line, emb.fontFeatures), k = 1000 / emb.font.unitsPerEm, hex = out.asString();
        if (hex.length !== run.glyphs.length * 4 || !run.positions.some((p) => p.xOffset || p.yOffset)) return out;
        return L.PDFHexString.of(withPositions(run.positions.map((p, i) => ({ hex: hex.substr(i * 4, 4), dx: (p.xOffset || 0) * k, dy: (p.yOffset || 0) * k })), size));
      } catch (_) { return out; } // the plain text is still right, only less finely placed
    };
    try { return draw.call(this, text, options); } finally { if (own) font.encodeText = was; else delete font.encodeText; }
  };
  L.PDFPage.prototype.__upmThai = true;
}
