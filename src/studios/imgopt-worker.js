/* Image optimiser worker. Shrinks one picture as far as possible while a measured similarity
   (SSIM on brightness, colour and transparency) stays above the chosen level.
   In:  { id, buf, type, format: 'same'|'webp'|'avif'|'jpeg'|'png', level, widths: [0 = original], maxPx }
   Out: { id, step } while working, then { id, ok, outs: [{ buf, type, w, h, q, score }], w0, h0 } | { id, error }
   Encoders: MozJPEG, libwebp, libavif and OxiPNG (Squoosh builds, Apache-2.0), hosted on this site. */
const V = new URL('/assets/vendor/squoosh/', self.location.origin).href;
const mods = {};
const once = (k, f) => mods[k] || (mods[k] = f().catch((e) => { delete mods[k]; throw e; }));
const em = (name) => once(name, async () => (await import(/* @vite-ignore */ `${V}${name}.js`)).default({ noInitialRun: true, locateFile: (f) => V + f }));
// (libwebp's SIMD build is left out on purpose: in Safari's engine it writes visibly damaged pictures)

const JPEG = { baseline: false, arithmetic: false, progressive: true, optimize_coding: true, smoothing: 0, color_space: 3, quant_table: 3, trellis_multipass: false, trellis_opt_zero: false, trellis_opt_table: false, trellis_loops: 1, auto_subsample: false, chroma_subsample: 2, separate_chroma_quality: false, chroma_quality: 75 };
const WEBP = { target_size: 0, target_PSNR: 0, method: 4, sns_strength: 50, filter_strength: 60, filter_sharpness: 0, filter_type: 1, partitions: 0, segments: 4, pass: 1, show_compressed: 0, preprocessing: 0, autofilter: 0, partition_limit: 0, alpha_compression: 1, alpha_filtering: 1, alpha_quality: 100, lossless: 0, exact: 0, image_hint: 0, emulate_jpeg_size: 0, thread_level: 0, low_memory: 0, near_lossless: 100, use_delta_palette: 0, use_sharp_yuv: 1 };
const AVIF = { qualityAlpha: -1, denoiseLevel: 0, tileColsLog2: 0, tileRowsLog2: 0, speed: 7, subsample: 1, chromaDeltaQ: false, sharpness: 0, tune: 0, enableSharpYUV: true, bitDepth: 8, lossless: false };
const bytes = (r) => { if (!r) throw new Error('encode'); return new Uint8Array(r); };
const ENC = {
  'image/jpeg': async (d, q, full) => bytes((await em('mozjpeg_enc')).encode(d.data, d.width, d.height, { ...JPEG, quality: q, chroma_subsample: full ? 1 : 2 })),
  'image/webp': async (d, q) => bytes((await em('webp_enc')).encode(d.data, d.width, d.height, q > 100 ? { ...WEBP, quality: 75, lossless: 1 } : { ...WEBP, quality: q })),
  'image/avif': async (d, q, full) => bytes((await em('avif_enc')).encode(new Uint8Array(d.data.buffer), d.width, d.height, { ...AVIF, quality: q, subsample: full ? 3 : 1 })),
};
const oxi = () => once('oxi', async () => { const m = await import(/* @vite-ignore */ `${V}squoosh_oxipng.js`); await m.default(`${V}squoosh_oxipng_bg.wasm`); return m; });
const png = async (d) => bytes((await oxi()).optimise_raw(d.data, d.width, d.height, d.width * d.height > 3e6 ? 1 : 2, false, true));

// ---------------------------------------------------------------- pixels
const canvas = (w, h) => { const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; return [c, x]; };
// iPhones before iOS 16.4 cannot draw inside a worker: there the page draws and sends the pixels back
const LOCAL = typeof OffscreenCanvas !== 'undefined'; const asked = new Map(); let askId = 0;
const ask = (m) => new Promise((res, rej) => { asked.set(++askId, [res, rej]); self.postMessage({ ask: askId, ...m }); });
async function decode(buf, type) {
  if (LOCAL) return createImageBitmap(new Blob([buf], { type }), { imageOrientation: 'from-image', premultiplyAlpha: 'premultiply' });
  const blob = new Blob([buf], { type }), s = await ask({ blob }); return { width: s.w, height: s.h, blob, close() {} };
}
async function pixels(src, w, h) { // halving first keeps thin lines smooth when a picture gets much smaller
  if (!LOCAL) { const r = await ask({ blob: src.blob, w, h }); return new ImageData(new Uint8ClampedArray(r.px), w, h); }
  let s = src, sw = src.width, sh = src.height;
  while (sw >= w * 2 && sh >= h * 2) { const a = Math.max(w, sw >> 1), b = Math.max(h, sh >> 1), [c, x] = canvas(a, b); x.drawImage(s, 0, 0, a, b); s = c; sw = a; sh = b; }
  const [, x] = canvas(w, h); x.drawImage(s, 0, 0, w, h); return x.getImageData(0, 0, w, h);
}
const hasAlpha = (d) => { for (let i = 3; i < d.data.length; i += 4) if (d.data[i] < 255) return true; return false; };
const onWhite = (d) => { const o = new ImageData(new Uint8ClampedArray(d.data), d.width, d.height), p = o.data; for (let i = 0; i < p.length; i += 4) { const a = p[i + 3]; if (a < 255) { const k = 255 - a; p[i] = (p[i] * a + 255 * k) / 255; p[i + 1] = (p[i + 1] * a + 255 * k) / 255; p[i + 2] = (p[i + 2] * a + 255 * k) / 255; p[i + 3] = 255; } } return o; };

// ---------------------------------------------------------------- how alike are two pictures?
function planes(d) {
  const { width: w, height: h, data: p } = d, n = w * h, Y = new Float32Array(n), W2 = w >> 1 || 1, H2 = h >> 1 || 1, B = new Float32Array(W2 * H2), R = new Float32Array(W2 * H2); let A = null;
  for (let i = 0, k = 0; i < n; i++, k += 4) {
    const a = p[k + 3] / 255, g = 128 * (1 - a), r = p[k] * a + g, gg = p[k + 1] * a + g, b = p[k + 2] * a + g; const y = 0.299 * r + 0.587 * gg + 0.114 * b; Y[i] = y;
    if (a < 1) { A = A || new Float32Array(n).fill(255); A[i] = a * 255; }
    const x = (i % w) >> 1, yy = ((i / w) | 0) >> 1; if (x < W2 && yy < H2) { const j = yy * W2 + x; B[j] += (b - y) * 0.141; R[j] += (r - y) * 0.178; }
  }
  return { w, h, Y, B, R, W2, H2, A };
}
function ssim(a, b, w, h) { // 8x8 windows every 4 pixels; half mean, half the worst tenth, so one bad corner counts
  const v = [], C1 = 6.5, C2 = 58.5, N = Math.min(8, w, h), S = N < 8 ? N : 4;
  for (let y = 0; y + N <= h; y += S) for (let x = 0; x + N <= w; x += S) {
    let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
    for (let j = 0; j < N; j++) { let i = (y + j) * w + x; for (const e = i + N; i < e; i++) { const p = a[i], q = b[i]; sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q; } }
    const n = N * N, ma = sa / n, mb = sb / n, va = aa / n - ma * ma, vb = bb / n - mb * mb, co = ab / n - ma * mb;
    v.push(((2 * ma * mb + C1) * (2 * co + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2)));
  }
  v.sort((p, q) => p - q); const t = Math.max(1, v.length / 10 | 0); let m = 0, lo = 0; v.forEach((s, i) => { m += s; if (i < t) lo += s; });
  return 0.5 * m / v.length + 0.5 * lo / t;
}
function score(P, d) {
  const Q = planes(d); let s = Math.min(ssim(P.Y, Q.Y, P.w, P.h), ssim(P.B, Q.B, P.W2, P.H2), ssim(P.R, Q.R, P.W2, P.H2));
  if (P.A || Q.A) { const full = () => new Float32Array(P.w * P.h).fill(255); s = Math.min(s, ssim(P.A || full(), Q.A || full(), P.w, P.h)); }
  return s;
}
async function back(buf, type, w, h) { const b = await decode(buf, type); try { return await pixels(b, w, h); } finally { b.close(); } }

// the most detailed tiles stand for the whole picture while settings are tried
function sample(d) {
  const { width: w, height: h, data: p } = d; if (w * h <= 5e5) return d;
  const T = 256, cols = Math.floor(w / T), rows = Math.floor(h / T); if (cols * rows < 9 || cols < 2 || rows < 2) return d;
  const all = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { let e = 0; for (let y = 2; y < T; y += 5) for (let x = 2; x < T; x += 5) { const i = ((r * T + y) * w + c * T + x) * 4; e += Math.abs(p[i] - p[i - 4]) + Math.abs(p[i + 1] - p[i + 1 - w * 4]) + Math.abs(p[i + 3] - p[i - 1]); } all.push([e, r, c]); }
  all.sort((a, b) => b[0] - a[0]); const L = all.length, pick = [0, 1, 2, 0.12, 0.25, 0.4, 0.55, 0.7, 0.9].map((k) => all[k < 1 && k > 0 ? Math.max(3, Math.floor(k * L)) : k] || all[L - 1]);
  const o = new ImageData(T * 3, T * 3);
  pick.forEach(([, r, c], i) => { const ox = (i % 3) * T, oy = ((i / 3) | 0) * T; for (let y = 0; y < T; y++) { const s = ((r * T + y) * w + c * T) * 4; o.data.set(p.subarray(s, s + T * 4), ((oy + y) * T * 3 + ox) * 4); } });
  return o;
}

// scores miss faint blocks in smooth skies and shadows, so each level also has a lowest quality
const FLOOR = { best: { 'image/jpeg': 86, 'image/webp': 86, 'image/avif': 70 }, same: { 'image/jpeg': 75, 'image/webp': 78, 'image/avif': 57 }, small: { 'image/jpeg': 55, 'image/webp': 58, 'image/avif': 42 } };
async function lossy(d, type, goal, level) {
  if (type === 'image/jpeg') d = onWhite(d);
  const s = sample(d), P = planes(s), full = s === d ? P : planes(d), enc = ENC[type]; let best = null;
  const tryAt = async (img, pl, q, f) => { const b = await enc(img, q, f); return { b, s: score(pl, await back(b, type, img.width, img.height)) }; };
  const range = [FLOOR[level][type], type === 'image/avif' ? 92 : 95];
  // coloured text and lines need full colour detail; photos usually do not
  const hunt = async (f) => { let lo = range[0], hi = range[1], hit = null; while (lo <= hi) { const q = (lo + hi) >> 1, r = await tryAt(s, P, q, f); if (r.s >= goal) { hit = { q, n: r.b.length }; hi = q - 1; } else lo = q + 1; if (hit && hi - lo < 2) break; } return hit; };
  let half = await hunt(false), whole = type === 'image/webp' ? null : (!half || half.q > (range[1] - 15)) ? await hunt(true) : null;
  let f = !!whole && (!half || whole.n < half.n), q = (f ? whole : half)?.q ?? range[1]; if (!half && !whole) f = type !== 'image/webp';
  for (let i = 0; i < 4; i++) { const r = await tryAt(d, full, q, f); best = { b: r.b, q, score: r.s }; if (r.s >= goal - 0.002 || q >= range[1]) break; q = Math.min(range[1], q + 4); }
  return best;
}

// ---------------------------------------------------------------- PNG: at most 256 well-chosen colours
function palette(d, max) {
  const p = d.data, H = new Map();
  for (let i = 0; i < p.length; i += 4) { const a = p[i + 3], k = a ? (p[i] >> 3) | ((p[i + 1] >> 2) << 5) | ((p[i + 2] >> 3) << 11) | ((a >> 3) << 16) : -1; let e = H.get(k); if (!e) H.set(k, e = [0, 0, 0, 0, 0]); const m = a / 255; e[0] += p[i] * m; e[1] += p[i + 1] * m; e[2] += p[i + 2] * m; e[3] += a; e[4]++; }
  const pts = [...H.values()].map((e) => [e[0] / e[4], e[1] / e[4], e[2] / e[4], e[3] / e[4], e[4]]), W = [0.6, 1, 0.45, 1];
  const box = (l) => { let n = 0; const m = [0, 0, 0, 0], v = [0, 0, 0, 0]; for (const e of l) { n += e[4]; for (let c = 0; c < 4; c++) m[c] += e[c] * e[4]; } for (let c = 0; c < 4; c++) m[c] /= n; for (const e of l) for (let c = 0; c < 4; c++) v[c] += (e[c] - m[c]) ** 2 * e[4] * W[c]; const ax = v.indexOf(Math.max(...v)); return { l, m, ax, v: v[ax] }; };
  let bs = [box(pts)];
  while (bs.length < max) { let k = -1, m = 0; bs.forEach((b, i) => { if (b.v > m && b.l.length > 1) { m = b.v; k = i; } }); if (k < 0) break; const b = bs[k], c = b.m[b.ax], x = b.l.filter((e) => e[b.ax] <= c), y = b.l.filter((e) => e[b.ax] > c); if (!x.length || !y.length) { b.v = 0; continue; } bs.splice(k, 1, box(x), box(y)); }
  let C = bs.map((b) => b.m);
  for (let r = 0; r < 3 && pts.length * C.length < 3e7; r++) { const s = C.map(() => [0, 0, 0, 0, 0]); for (const e of pts) { let bi = 0, bd = 1e9; for (let i = 0; i < C.length; i++) { const c = C[i], q = W[0] * (e[0] - c[0]) ** 2 + (e[1] - c[1]) ** 2 + W[2] * (e[2] - c[2]) ** 2 + (e[3] - c[3]) ** 2; if (q < bd) { bd = q; bi = i; } } const t = s[bi]; for (let c = 0; c < 4; c++) t[c] += e[c] * e[4]; t[4] += e[4]; } C = C.map((c, i) => (s[i][4] ? s[i].slice(0, 4).map((v) => v / s[i][4]) : c)); }
  return C.map((c) => { const a = c[3] < 2 ? 0 : c[3] > 252 ? 255 : Math.round(c[3]); return a ? [Math.min(255, c[0] * 255 / c[3]), Math.min(255, c[1] * 255 / c[3]), Math.min(255, c[2] * 255 / c[3]), a].map(Math.round) : [0, 0, 0, 0]; });
}
function remap(d, pal, amount) { // nearest colour, the rest of the difference is spread to the neighbours
  const { width: w, height: h, data: p } = d, o = new ImageData(w, h), out = o.data, M = pal.map((c) => [c[0] * c[3] / 255, c[1] * c[3] / 255, c[2] * c[3] / 255, c[3]]), n = M.length, cache = new Int16Array(1 << 22).fill(-1);
  let cur = new Float32Array((w + 2) * 4), nxt = new Float32Array((w + 2) * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, a0 = p[i + 3], e = (x + 1) * 4;
      if (!a0) continue;
      const m = a0 / 255; const v = [p[i] * m + cur[e], p[i + 1] * m + cur[e + 1], p[i + 2] * m + cur[e + 2], a0 + (a0 === 255 ? 0 : cur[e + 3])].map((t) => (t < 0 ? 0 : t > 255 ? 255 : t));
      const key = (v[0] >> 2) | ((v[1] >> 2) << 6) | ((v[2] >> 2) << 12) | ((v[3] >> 4) << 18); let k = cache[key];
      if (k < 0) { let bd = 1e9; for (let j = 0; j < n; j++) { const c = M[j], q = 0.6 * (v[0] - c[0]) ** 2 + (v[1] - c[1]) ** 2 + 0.45 * (v[2] - c[2]) ** 2 + (v[3] - c[3]) ** 2; if (q < bd) { bd = q; k = j; } } cache[key] = k; }
      const c = pal[k], z = M[k]; out[i] = c[0]; out[i + 1] = c[1]; out[i + 2] = c[2]; out[i + 3] = c[3];
      if (amount) for (let t = 0; t < 4; t++) { let r = (v[t] - z[t]) * amount; if (r > 24) r = 24; else if (r < -24) r = -24; cur[e + 4 + t] += r * 0.4375; nxt[e - 4 + t] += r * 0.1875; nxt[e + t] += r * 0.3125; nxt[e + 4 + t] += r * 0.0625; }
    }
    [cur, nxt] = [nxt, cur]; nxt.fill(0);
  }
  return o;
}
async function smallPng(d, goal) {
  const s = sample(d), P = planes(s); let pick = null;
  const colours = new Set(); for (let i = 0; i < d.data.length && colours.size <= 256; i += 4) colours.add(d.data[i + 3] ? (d.data[i] | (d.data[i + 1] << 8) | (d.data[i + 2] << 16)) + d.data[i + 3] * 16777216 : 0);
  if (colours.size > 256) { let least = Infinity; for (const n of [64, 128, 256]) { const pal = palette(d, n); for (const a of [0, 0.8]) { const t = remap(s, pal, a); if (score(P, t) >= goal) { const z = (await png(t)).length; if (z < least) { least = z; pick = [pal, a]; } } } if (pick && n > 64) break; } }
  if (pick) { const r = remap(d, ...pick), full = s === d ? P : planes(d); return { b: await png(r), q: pick[0].length, score: score(full, r) }; }
  return { b: await png(d), q: 0, score: 1 }; // exact copy, packed better
}

const GOAL = { best: 0.985, same: 0.965, small: 0.93 };
self.onmessage = async ({ data: m }) => {
  if (m.reply) { const a = asked.get(m.reply); asked.delete(m.reply); if (m.error) a[1](new Error(m.error)); else a[0](m); return; }
  try {
    const goal = GOAL[m.level] || GOAL.same; let bmp;
    try { bmp = await decode(m.buf, m.type); } catch (_) { throw new Error('read'); }
    const w0 = bmp.width, h0 = bmp.height, cap = Math.min(1, Math.sqrt((m.maxPx || 5e7) / (w0 * h0))), outs = [], seen = new Set();
    for (const want of m.widths) {
      const w = Math.max(1, Math.min(want || w0, Math.floor(w0 * cap))), h = Math.max(1, Math.round(h0 * w / w0)); if (seen.has(w)) continue; seen.add(w);
      const d = await pixels(bmp, w, h), alpha = hasAlpha(d); let type = m.format === 'same' ? m.type : `image/${m.format}`; if (!ENC[type] && type !== 'image/png') type = alpha ? 'image/png' : 'image/jpeg';
      let r = type === 'image/png' ? await smallPng(d, { small: 0.84, same: 0.94 }[m.level] || goal) : await lossy(d, type, goal, GOAL[m.level] ? m.level : 'same');
      if (type === 'image/webp') { // drawings and screenshots are often smaller and exact as lossless WebP
        const few = new Set(); for (let i = 0; i < d.data.length && few.size < 4000; i += 4 * 7) few.add(d.data[i] | (d.data[i + 1] << 8) | (d.data[i + 2] << 16)); if (few.size < 4000 || r.score < goal - 0.002) { const b = await ENC[type](d, 101); if (b.length < r.b.length || (r.score < goal - 0.002 && b.length < r.b.length * 1.5)) r = { b, q: 101, score: 1 }; }
      }
      if (r.score < 0.8) throw new Error('encode'); // never hand over a damaged picture
      const buf = r.b.buffer.byteLength === r.b.length ? r.b.buffer : r.b.slice().buffer; outs.push({ buf, type, w, h, q: r.q, score: r.score });
      self.postMessage({ id: m.id, step: outs.length });
    }
    bmp.close(); self.postMessage({ id: m.id, ok: true, outs, w0, h0 }, outs.map((o) => o.buf));
  } catch (e) { self.postMessage({ id: m.id, error: (e && e.message) || String(e) }); }
};
