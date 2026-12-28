// Cut a large font down to the characters of one text with HarfBuzz (MIT), before it goes into a PDF.
// pdf-lib cannot trim the big Chinese and Korean fonts itself: the letters came out blank.
let wasm = null;
const URL_WASM = '/assets/vendor/npm/harfbuzzjs@1.6.4/dist/harfbuzz-subset.wasm';

export async function subsetFont(font, text) {
  wasm ||= fetch(URL_WASM).then((r) => { if (!r.ok) throw new Error('Could not download the font tool - check your connection and try again.'); return r.arrayBuffer(); }).catch((e) => { wasm = null; throw e; });
  const x = (await WebAssembly.instantiate(await wasm, {})).instance.exports;   // a fresh one each time: nothing to free
  if (x._initialize) x._initialize();
  const at = x.malloc(font.byteLength);
  new Uint8Array(x.memory.buffer).set(new Uint8Array(font), at);
  const blob = x.hb_blob_create(at, font.byteLength, 2, 0, 0), face = x.hb_face_create(blob, 0);
  const input = x.hb_subset_input_create_or_fail(), wanted = x.hb_subset_input_unicode_set(input);
  for (const ch of text) x.hb_set_add(wanted, ch.codePointAt(0));
  // Chinese, Japanese and Korean need no letter shaping, and pdf-lib gives shaped glyphs the wrong width
  // (a wide gap between Korean words): leave the two shaping tables out.
  const drop = x.hb_subset_input_set(input, 3);   // HB_SUBSET_SETS_DROP_TABLE_TAG
  for (const tag of ['GSUB', 'GPOS']) x.hb_set_add(drop, [...tag].reduce((n, c) => (n << 8) | c.charCodeAt(0), 0) >>> 0);
  const out = x.hb_face_reference_blob(x.hb_subset_or_fail(face, input));
  const p = x.hb_blob_get_data(out, 0), n = x.hb_blob_get_length(out);
  if (!n) throw new Error('The font could not be prepared.');
  return new Uint8Array(x.memory.buffer).slice(p, p + n);
}
