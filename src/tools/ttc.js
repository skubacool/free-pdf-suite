// Windows ships Angsana, Browallia, Cordia ... as TrueType Collections (.ttc): one file that
// holds several fonts sharing tables. PDF writers need a single font, so this copies one
// member out into a standalone .ttf (its table directory plus the tables it points to).
export function isCollection(bytes) {
  return bytes.length > 12 && bytes[0] === 0x74 && bytes[1] === 0x74 && bytes[2] === 0x63 && bytes[3] === 0x66; // 'ttcf'
}

export function extractFromCollection(bytes, index) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numFonts = dv.getUint32(8);
  if (index < 0 || index >= numFonts) throw new Error('No such font in the collection');
  const off = dv.getUint32(12 + index * 4);
  const numTables = dv.getUint16(off + 4);
  const recs = [];
  for (let i = 0; i < numTables; i++) {
    const r = off + 12 + i * 16;
    recs.push({ tag: dv.getUint32(r), sum: dv.getUint32(r + 4), offset: dv.getUint32(r + 8), length: dv.getUint32(r + 12) });
  }
  const pad = (n) => (n + 3) & ~3;
  let size = 12 + numTables * 16;
  recs.forEach((t) => { size += pad(t.length); });
  const out = new Uint8Array(size);
  const ov = new DataView(out.buffer);
  out.set(bytes.subarray(off, off + 12), 0); // sfnt version, numTables, search fields
  let pos = 12 + numTables * 16;
  recs.forEach((t, i) => {
    const r = 12 + i * 16;
    ov.setUint32(r, t.tag); ov.setUint32(r + 4, t.sum); ov.setUint32(r + 8, pos); ov.setUint32(r + 12, t.length);
    out.set(bytes.subarray(t.offset, t.offset + t.length), pos);
    pos += pad(t.length);
  });
  return out;
}

// bytes of one installed font (from window.queryLocalFonts), as a standalone font file
export async function localFontBytes(fd) {
  let bytes = new Uint8Array(await (await fd.blob()).arrayBuffer());
  if (isCollection(bytes)) {
    const col = window.fontkit.create(bytes);
    const idx = (col.fonts || []).findIndex((f) => f.postscriptName === fd.postscriptName);
    bytes = extractFromCollection(bytes, idx < 0 ? 0 : idx);
  }
  return bytes;
}
