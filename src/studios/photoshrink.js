// "Make smaller": shrink PNG / JPG / WebP files the way online squeezers do, on this device.
//   PNG  -> lossy palette PNG (at most 256 colours, transparency kept) via UPNG.js (MIT),
//           the same idea as palette quantisation; kept only if it really is smaller
//   JPG  -> re-encoded at the highest quality that still saves at least ~10 %, metadata dropped
//   WebP -> the same, as WebP
// Every result is compared with the original; the original wins if nothing smaller is found.
const UPNG_URL = 'https://cdn.jsdelivr.net/npm/upng-js@2.1.0/UPNG.js';
const PAKO_URL = 'https://cdn.jsdelivr.net/npm/pako@1.0.11/dist/pako.min.js';
const loadScript = (src) => new Promise((res, rej) => { if ([...document.scripts].some((s) => s.src === src)) { const t = setInterval(() => { if ((src === PAKO_URL && window.pako) || (src === UPNG_URL && window.UPNG)) { clearInterval(t); res(); } }, 50); setTimeout(() => clearInterval(t), 15000); return; } const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('The compressor could not be loaded (offline?).')); document.head.appendChild(s); });
export async function loadUpng() { if (!window.pako) await loadScript(PAKO_URL); if (!window.UPNG) await loadScript(UPNG_URL); return window.UPNG; }

const toBlob = (c, type, q) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('This picture is too large for this device.'))), type, q));
async function decode(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (_) {
    const url = URL.createObjectURL(file);
    try { return await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('This picture could not be read.')); im.src = url; }); } finally { setTimeout(() => URL.revokeObjectURL(url), 20000); }
  }
}
export function canvasOf(img, maxPx = 40e6) {
  const w0 = img.width || img.naturalWidth, h0 = img.height || img.naturalHeight; const k = Math.min(1, Math.sqrt(maxPx / (w0 * h0)));
  const c = document.createElement('canvas'); c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c;
}
// palette PNG of a canvas; colours: 256 by default (fewer = smaller, rougher)
export async function pngSmall(canvas, colours = 256) {
  const UPNG = await loadUpng();
  const { width: w, height: h } = canvas;
  const data = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const out = UPNG.encode([data.buffer], w, h, colours);
  return new Blob([out], { type: 'image/png' });
}
// highest quality that still saves enough (binary search over 0.5..0.92)
async function lossy(canvas, type, origSize) {
  let c = canvas;
  if (type === 'image/jpeg') { const n = document.createElement('canvas'); n.width = c.width; n.height = c.height; const x = n.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, n.width, n.height); x.drawImage(c, 0, 0); c = n; }
  const goal = origSize * 0.9; let lo = 0.5, hi = 0.92, best = await toBlob(c, type, hi);
  if (best.size <= goal) return best;
  for (let i = 0; i < 5; i++) { const q = (lo + hi) / 2; const b = await toBlob(c, type, q); if (b.size <= goal) { best = b; lo = q; } else hi = q; }
  if (best.size > goal) best = await toBlob(c, type, lo);
  return best;
}
/** Shrink one file. Returns { blob, name, before, after, kept } (kept = original was already smallest). */
export async function shrinkFile(file, opts = {}) {
  const type = /png$/i.test(file.type) || /\.png$/i.test(file.name) ? 'image/png' : /webp$/i.test(file.type) || /\.webp$/i.test(file.name) ? 'image/webp' : 'image/jpeg';
  const outType = opts.toWebp ? 'image/webp' : type;
  const img = await decode(file); const c = canvasOf(img); if (img.close) img.close();
  let blob;
  if (outType === 'image/png') blob = await pngSmall(c, opts.colours || 256);
  else blob = await lossy(c, outType, file.size);
  const ext = { 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' }[outType];
  const name = file.name.replace(/\.[^.]+$/, '') + '.' + ext;
  if (outType === type && blob.size >= file.size) return { blob: file, name: file.name, before: file.size, after: file.size, kept: true };
  return { blob, name, before: file.size, after: blob.size, kept: false };
}
