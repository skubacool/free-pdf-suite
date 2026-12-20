// Photo Studio pixel engine: plain JavaScript, no downloads. Adjustments are expressed as
// three 256-entry lookup tables (one per channel) plus a few per-pixel terms (saturation,
// vibrance, temperature, tint), so the same description drives the WebGL preview, the
// CPU fallback and the final export, and they give the same result.

export const BLENDS = ['source-over', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
export const BLEND_NAMES = {
  'source-over': ['Normal', 'ปกติ'], multiply: ['Multiply', 'คูณ'], screen: ['Screen', 'สกรีน'], overlay: ['Overlay', 'โอเวอร์เลย์'], darken: ['Darken', 'มืดกว่า'], lighten: ['Lighten', 'สว่างกว่า'],
  'color-dodge': ['Colour dodge', 'ดอดจ์สี'], 'color-burn': ['Colour burn', 'เบิร์นสี'], 'hard-light': ['Hard light', 'แสงแข็ง'], 'soft-light': ['Soft light', 'แสงนุ่ม'], difference: ['Difference', 'ผลต่าง'],
  exclusion: ['Exclusion', 'เอ็กซ์คลูชัน'], hue: ['Hue', 'เฉดสี'], saturation: ['Saturation', 'ความอิ่มสี'], color: ['Colour', 'สี'], luminosity: ['Luminosity', 'ความสว่าง'],
};

export const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export const ctx2d = (c, opts) => c.getContext('2d', opts || { willReadFrequently: false });
export const clone = (c) => { const n = mk(c.width, c.height); n.getContext('2d').drawImage(c, 0, 0); return n; };

export const defaultAdjust = () => ({
  exposure: 0, brightness: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
  saturation: 0, vibrance: 0, temperature: 0, tint: 0,
  levels: { black: 0, gamma: 1, white: 255 },
  curves: { rgb: [[0, 0], [255, 255]], r: [[0, 0], [255, 255]], g: [[0, 0], [255, 255]], b: [[0, 0], [255, 255]] },
});
export const isIdentity = (a) => {
  if (!a) return true;
  const d = defaultAdjust();
  for (const k of ['exposure', 'brightness', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'saturation', 'vibrance', 'temperature', 'tint']) if (a[k]) return false;
  if (a.levels.black !== 0 || a.levels.white !== 255 || Math.abs(a.levels.gamma - 1) > 1e-3) return false;
  return JSON.stringify(a.curves) === JSON.stringify(d.curves);
};

// Monotone cubic interpolation through curve points -> 256 values (Fritsch–Carlson)
export function curveTable(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0]);
  const out = new Float32Array(256);
  if (p.length < 2) { for (let i = 0; i < 256; i++) out[i] = i; return out; }
  const n = p.length, dx = [], dy = [], m = [];
  for (let i = 0; i < n - 1; i++) { dx.push(Math.max(1e-6, p[i + 1][0] - p[i][0])); dy.push((p[i + 1][1] - p[i][1]) / dx[i]); }
  m.push(dy[0]);
  for (let i = 1; i < n - 1; i++) m.push(dy[i - 1] * dy[i] <= 0 ? 0 : (dy[i - 1] + dy[i]) / 2);
  m.push(dy[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (dy[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / dy[i], b = m[i + 1] / dy[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * dy[i]; m[i + 1] = t * b * dy[i]; }
  }
  let seg = 0;
  for (let x = 0; x < 256; x++) {
    if (x <= p[0][0]) { out[x] = p[0][1]; continue; }
    if (x >= p[n - 1][0]) { out[x] = p[n - 1][1]; continue; }
    while (seg < n - 2 && x > p[seg + 1][0]) seg++;
    const h = dx[seg], t = (x - p[seg][0]) / h, t2 = t * t, t3 = t2 * t;
    out[x] = (2 * t3 - 3 * t2 + 1) * p[seg][1] + (t3 - 2 * t2 + t) * h * m[seg] + (-2 * t3 + 3 * t2) * p[seg + 1][1] + (t3 - t2) * h * m[seg + 1];
  }
  return out;
}

/** Three Uint8 tables [r,g,b] for the tonal part of an adjustment. */
export function buildLuts(a) {
  const L = a.levels, ex = Math.pow(2, a.exposure / 50); // exposure −100..100 -> ±2 stops
  const ct = (a.contrast / 100) * 0.9, br = a.brightness / 100;
  const tone = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    let v = i / 255;
    v = Math.min(1, Math.max(0, (v * 255 - L.black) / Math.max(1, L.white - L.black)));
    v = Math.pow(v, 1 / Math.max(0.05, L.gamma));
    v *= ex;
    v += br * (1 - Math.abs(v - 0.5)) * 0.6;
    v = (v - 0.5) * (1 + ct * (ct > 0 ? 2 : 1)) + 0.5;
    // shadows / highlights lift or recover tones on either side of the middle
    const sh = Math.max(0, 1 - v * 2.2), hi = Math.max(0, v * 2.2 - 1.2);
    // positive values brighten that range, negative values darken / recover it
    v += (a.shadows / 100) * 0.35 * sh + (a.highlights / 100) * 0.35 * hi;
    v += (a.whites / 100) * 0.25 * v * v + (a.blacks / 100) * 0.25 * (1 - v) * (1 - v);
    tone[i] = Math.min(255, Math.max(0, v * 255));
  }
  const crgb = curveTable(a.curves.rgb);
  return ['r', 'g', 'b'].map((ch) => {
    const cc = curveTable(a.curves[ch]); const t = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) { const x = crgb[Math.round(tone[i])]; t[i] = cc[Math.max(0, Math.min(255, Math.round(x)))]; }
    return t;
  });
}

/** The per-pixel colour terms, shared by CPU and GPU paths. */
export const colourTerms = (a) => ({
  sat: 1 + a.saturation / 100, vib: a.vibrance / 100,
  temp: a.temperature / 100 * 0.18, tint: a.tint / 100 * 0.12,
});

/** Apply an adjustment to ImageData in place (CPU path). */
export function adjustPixels(img, a, luts) {
  const [lr, lg, lb] = luts || buildLuts(a); const { sat, vib, temp, tint } = colourTerms(a);
  const p = img.data; const colour = sat !== 1 || vib || temp || tint;
  for (let i = 0; i < p.length; i += 4) {
    let r = lr[p[i]], g = lg[p[i + 1]], b = lb[p[i + 2]];
    if (colour) {
      r += temp * 255; b -= temp * 255; g -= tint * 255;
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const s = sat * (1 + vib * (1 - (mx - mn) / 255));
      r = l + (r - l) * s; g = l + (g - l) * s; b = l + (b - l) * s;
    }
    p[i] = r; p[i + 1] = g; p[i + 2] = b;
  }
  return img;
}

/** Luminance + RGB histograms of a canvas (sampled; returns 4 arrays of 256). */
export function histogram(c) {
  const s = Math.min(1, 512 / Math.max(c.width, c.height)); const t = mk(c.width * s, c.height * s);
  t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
  const d = t.getContext('2d').getImageData(0, 0, t.width, t.height).data;
  const H = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    H[0][d[i]]++; H[1][d[i + 1]]++; H[2][d[i + 2]]++; H[3][Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])]++;
  }
  return H;
}

/** Magic wand: selection mask (canvas, white = selected) of pixels similar to (x,y). */
export function magicWand(src, x, y, tol, contiguous = true) {
  const W = src.width, H = src.height; const d = src.getContext('2d').getImageData(0, 0, W, H).data;
  const out = mk(W, H); const og = out.getContext('2d'); const id = og.createImageData(W, H); const o = id.data;
  x = Math.max(0, Math.min(W - 1, Math.round(x))); y = Math.max(0, Math.min(H - 1, Math.round(y)));
  const i0 = (y * W + x) * 4; const r0 = d[i0], g0 = d[i0 + 1], b0 = d[i0 + 2], a0 = d[i0 + 3];
  const T = tol * 3;
  const near = (q) => { const i = q * 4; return Math.abs(d[i] - r0) + Math.abs(d[i + 1] - g0) + Math.abs(d[i + 2] - b0) + Math.abs(d[i + 3] - a0) <= T; };
  const mark = (q) => { const i = q * 4; o[i] = o[i + 1] = o[i + 2] = o[i + 3] = 255; };
  if (!contiguous) { for (let q = 0; q < W * H; q++) if (near(q)) mark(q); }
  else {
    const seen = new Uint8Array(W * H); const st = new Int32Array(W * H); let sp = 0; st[sp++] = y * W + x; seen[y * W + x] = 1;
    while (sp) {
      const q = st[--sp]; mark(q); const qx = q % W, qy = (q / W) | 0;
      if (qx > 0 && !seen[q - 1] && near(q - 1)) { seen[q - 1] = 1; st[sp++] = q - 1; }
      if (qx < W - 1 && !seen[q + 1] && near(q + 1)) { seen[q + 1] = 1; st[sp++] = q + 1; }
      if (qy > 0 && !seen[q - W] && near(q - W)) { seen[q - W] = 1; st[sp++] = q - W; }
      if (qy < H - 1 && !seen[q + W] && near(q + W)) { seen[q + W] = 1; st[sp++] = q + W; }
    }
  }
  og.putImageData(id, 0, 0);
  return out;
}

/** Bounding box of a mask's selected pixels, or null. */
export function maskBounds(mask) {
  const W = mask.width, H = mask.height; const d = mask.getContext('2d').getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Heal: copy src patch onto dst patch, matching the destination's average colour
 *  (low-frequency) while keeping the source's texture, with a soft round edge. */
export function healDab(layer, sx, sy, dx, dy, r, hardness = 0.4) {
  const g = layer.getContext('2d'); const size = Math.ceil(r * 2 + 2);
  const X = Math.round(dx - r - 1), Y = Math.round(dy - r - 1), SX = Math.round(sx - r - 1), SY = Math.round(sy - r - 1);
  if (X < 0 || Y < 0 || SX < 0 || SY < 0 || X + size > layer.width || Y + size > layer.height || SX + size > layer.width || SY + size > layer.height) return;
  const S = g.getImageData(SX, SY, size, size), D = g.getImageData(X, Y, size, size);
  const ring = (img) => { // average colour on the patch's rim = the surroundings
    const p = img.data; const m = [0, 0, 0]; let n = 0;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const dd = Math.hypot(x - size / 2, y - size / 2); if (dd > r * 0.8 && dd < r) { const i = (y * size + x) * 4; m[0] += p[i]; m[1] += p[i + 1]; m[2] += p[i + 2]; n++; } }
    return m.map((v) => v / Math.max(1, n));
  };
  const ms = ring(S), md = ring(D);
  const s = S.data, d = D.data;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dd = Math.hypot(x - size / 2, y - size / 2) / r; if (dd >= 1) continue;
    const w = dd < hardness ? 1 : 1 - (dd - hardness) / (1 - hardness);
    const i = (y * size + x) * 4;
    for (let c = 0; c < 3; c++) d[i + c] = d[i + c] * (1 - w) + (s[i + c] - ms[c] + md[c]) * w;
  }
  g.putImageData(D, X, Y);
}

/** Largest size that fits a pixel budget (keeps the aspect ratio). */
export function fitPixels(w, h, max) { const s = Math.min(1, Math.sqrt(max / (w * h))); return { w: Math.max(1, Math.floor(w * s)), h: Math.max(1, Math.floor(h * s)), scaled: s < 1 }; }
