// Image processing for the Document Scanner, all in plain JavaScript (no OpenCV download):
// page-edge detection, perspective correction, shadow removal, deskew, black & white.
// Every function takes and returns canvases; nothing leaves the device.

export const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export function scaled(src, maxDim) {
  const s = Math.min(1, maxDim / Math.max(src.width, src.height));
  if (s >= 1) return src;
  const c = mkCanvas(src.width * s, src.height * s); const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height); return c;
}
const lum = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

function otsu(hist, total) {
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = -1, thr = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue; const wF = total - wB; if (!wF) break;
    sumB += i * hist[i]; const mB = sumB / wB, mF = (sum - sumB) / wF; const v = wB * wF * (mB - mF) ** 2;
    if (v > best) { best = v; thr = i; }
  }
  return thr;
}

/** Four page corners [TL,TR,BR,BL] in the canvas's pixels, or null when no page stands out.
 *  A page is normally brighter than what it lies on: threshold a small copy, keep the largest
 *  bright region that does not fill the whole frame, and take its extreme corners. */
export function detectCorners(cv) {
  return detectByEdges(cv) || detectByBrightness(cv);
}

// The surface the page lies on is reached from the photo's border by stepping only between
// similar neighbouring pixels: soft shadows and wood grain change slowly, the paper edge does
// not. Whatever the fill cannot reach, and is large and central, is the page.
export function detectByEdges(cv) {
  const W = 360, H = Math.max(1, Math.round(cv.height * W / cv.width));
  const sm = mkCanvas(W, H); const sg = sm.getContext('2d'); sg.filter = 'blur(1.2px)'; sg.drawImage(cv, 0, 0, W, H); sg.filter = 'none';
  const d = sg.getImageData(0, 0, W, H).data;
  const N = W * H; const seen = new Uint8Array(N); const stack = new Int32Array(N); let sp = 0;
  // a pixel on a sharp change (the paper edge) is a wall: the fill cannot walk along the
  // soft in-between pixels of a slanted edge and leak onto the page
  const g = new Uint16Array(N);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const q = y * W + x; let v = 0;
    for (let c = 0; c < 3; c++) v += Math.abs(d[(q + 1) * 4 + c] - d[(q - 1) * 4 + c]) + Math.abs(d[(q + W) * 4 + c] - d[(q - W) * 4 + c]);
    g[q] = v;
  }
  const T = 48;
  const push = (q) => { if (!seen[q] && g[q] < T) { seen[q] = 1; stack[sp++] = q; } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (sp) {
    const q = stack[--sp]; const x = q % W, y = (q / W) | 0;
    if (x > 0) push(q - 1);
    if (x < W - 1) push(q + 1);
    if (y > 0) push(q - W);
    if (y < H - 1) push(q + W);
  }
  // largest unreached component
  const lab = new Int32Array(N).fill(-1); let best = -1, bestN = 0, id = 0;
  for (let p = 0; p < N; p++) {
    if (seen[p] || lab[p] >= 0) continue;
    let n = 0; sp = 0; stack[sp++] = p; lab[p] = id;
    while (sp) {
      const q = stack[--sp]; n++; const x = q % W, y = (q / W) | 0;
      if (x > 0 && !seen[q - 1] && lab[q - 1] < 0) { lab[q - 1] = id; stack[sp++] = q - 1; }
      if (x < W - 1 && !seen[q + 1] && lab[q + 1] < 0) { lab[q + 1] = id; stack[sp++] = q + 1; }
      if (y > 0 && !seen[q - W] && lab[q - W] < 0) { lab[q - W] = id; stack[sp++] = q - W; }
      if (y < H - 1 && !seen[q + W] && lab[q + W] < 0) { lab[q + W] = id; stack[sp++] = q + W; }
    }
    if (n > bestN) { bestN = n; best = id; } id++;
  }
  if (best < 0 || bestN < N * 0.12) return null;
  return quadFromRegion(lab, best, W, H, cv, bestN);
}

function quadFromRegion(lab, id, W, H, cv, count) {
  let tl, tr, br, bl, sMin = 1e9, sMax = -1e9, dMin = 1e9, dMax = -1e9;
  for (let p = 0; p < W * H; p++) {
    if (lab[p] !== id) continue;
    const x = p % W, y = (p / W) | 0, s = x + y, df = x - y;
    if (s < sMin) { sMin = s; tl = [x, y]; } if (s > sMax) { sMax = s; br = [x, y]; }
    if (df > dMax) { dMax = df; tr = [x, y]; } if (df < dMin) { dMin = df; bl = [x, y]; }
  }
  const q = [tl, tr, br, bl];
  const edge = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (Math.min(edge(tl, tr), edge(tr, br), edge(br, bl), edge(bl, tl)) < Math.min(W, H) * 0.2) return null;
  // a quadrilateral through these corners should cover most of the region (else it is not a page)
  const area = Math.abs((tl[0] * tr[1] - tr[0] * tl[1]) + (tr[0] * br[1] - br[0] * tr[1]) + (br[0] * bl[1] - bl[0] * br[1]) + (bl[0] * tl[1] - tl[0] * bl[1])) / 2;
  if (count < area * 0.8 || count > area * 1.2) return null;
  // two or more corners on the photo's border: the page runs out of the photo, and the
  // "edge" found is most likely a shadow line, so keep the whole photo
  const touches = q.filter(([x, y]) => x <= 2 || y <= 2 || x >= W - 3 || y >= H - 3).length;
  if (touches >= 2) return null;
  const kx = cv.width / W, ky = cv.height / H;
  // pull each corner 1% towards the middle so the desk's rim does not show along the edges
  const cx = (tl[0] + tr[0] + br[0] + bl[0]) / 4, cy = (tl[1] + tr[1] + br[1] + bl[1]) / 4;
  return q.map(([x, y]) => { const X = x + (cx - x) * 0.01, Y = y + (cy - y) * 0.01; return { x: Math.min(cv.width, Math.max(0, (X + 0.5) * kx)), y: Math.min(cv.height, Math.max(0, (Y + 0.5) * ky)) }; });
}

function detectByBrightness(cv) {
  const W = 320, H = Math.max(1, Math.round(cv.height * W / cv.width));
  const sm = mkCanvas(W, H); const sg = sm.getContext('2d'); sg.drawImage(cv, 0, 0, W, H);
  const d = sg.getImageData(0, 0, W, H).data;
  const gray = new Uint8Array(W * H); const hist = new Array(256).fill(0);
  for (let i = 0, j = 0; j < W * H; i += 4, j++) { const v = lum(d, i) | 0; gray[j] = v; hist[v]++; }
  const thr = otsu(hist, W * H);
  // largest 4-connected bright region
  const lab = new Int32Array(W * H).fill(-1); const stack = new Int32Array(W * H);
  let bestId = -1, bestN = 0, id = 0; const sizes = [];
  for (let p = 0; p < W * H; p++) {
    if (gray[p] <= thr || lab[p] >= 0) continue;
    let sp = 0, n = 0; stack[sp++] = p; lab[p] = id;
    while (sp) {
      const q = stack[--sp]; n++;
      const x = q % W, y = (q / W) | 0;
      if (x > 0 && lab[q - 1] < 0 && gray[q - 1] > thr) { lab[q - 1] = id; stack[sp++] = q - 1; }
      if (x < W - 1 && lab[q + 1] < 0 && gray[q + 1] > thr) { lab[q + 1] = id; stack[sp++] = q + 1; }
      if (y > 0 && lab[q - W] < 0 && gray[q - W] > thr) { lab[q - W] = id; stack[sp++] = q - W; }
      if (y < H - 1 && lab[q + W] < 0 && gray[q + W] > thr) { lab[q + W] = id; stack[sp++] = q + W; }
    }
    sizes.push(n); if (n > bestN) { bestN = n; bestId = id; } id++;
  }
  const frac = bestN / (W * H);
  if (bestId < 0 || frac < 0.1 || frac > 0.985) return null;
  let tl, tr, br, bl, sMin = 1e9, sMax = -1e9, dMin = 1e9, dMax = -1e9;
  for (let p = 0; p < W * H; p++) {
    if (lab[p] !== bestId) continue;
    const x = p % W, y = (p / W) | 0, s = x + y, df = x - y;
    if (s < sMin) { sMin = s; tl = [x, y]; } if (s > sMax) { sMax = s; br = [x, y]; }
    if (df > dMax) { dMax = df; tr = [x, y]; } if (df < dMin) { dMin = df; bl = [x, y]; }
  }
  const q = [tl, tr, br, bl];
  const edge = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (Math.min(edge(tl, tr), edge(tr, br), edge(br, bl), edge(bl, tl)) < Math.min(W, H) * 0.2) return null;
  // touching all four frame edges = the page fills the photo already
  const touches = q.filter(([x, y]) => x <= 2 || y <= 2 || x >= W - 3 || y >= H - 3).length;
  if (touches >= 2) return null;
  const kx = cv.width / W, ky = cv.height / H;
  // half a small pixel outwards, so the paper edge is not cut
  return q.map(([x, y]) => ({ x: Math.min(cv.width, Math.max(0, (x + 0.5) * kx)), y: Math.min(cv.height, Math.max(0, (y + 0.5) * ky)) }));
}
export const fullFrame = (cv) => [{ x: 0, y: 0 }, { x: cv.width, y: 0 }, { x: cv.width, y: cv.height }, { x: 0, y: cv.height }];
export function quadSize(q) {
  const w = Math.max(Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y), Math.hypot(q[2].x - q[3].x, q[2].y - q[3].y));
  const h = Math.max(Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y), Math.hypot(q[2].x - q[1].x, q[2].y - q[1].y));
  return { w, h };
}

/** Perspective-correct quad q (TL,TR,BR,BL) of src into an upright outW x outH canvas. */
export function warpQuad(src, q, outW, outH) {
  const sw = src.width, sh = src.height;
  const sp = src.getContext('2d').getImageData(0, 0, sw, sh).data;
  const out = mkCanvas(outW, outH); const og = out.getContext('2d');
  const od = og.createImageData(out.width, out.height); const op = od.data;
  const [x0, y0, x1, y1, x2, y2, x3, y3] = [q[0].x, q[0].y, q[1].x, q[1].y, q[2].x, q[2].y, q[3].x, q[3].y];
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  let a, b, c, d, e, f, g, h;
  if (Math.abs(sx) < 1e-9 && Math.abs(sy) < 1e-9) { a = x1 - x0; b = x3 - x0; c = x0; d = y1 - y0; e = y3 - y0; f = y0; g = 0; h = 0; }
  else {
    const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2; const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
    g = (sx * dy2 - dx2 * sy) / den; h = (dx1 * sy - sx * dy1) / den;
    a = x1 - x0 + g * x1; b = x3 - x0 + h * x3; c = x0; d = y1 - y0 + g * y1; e = y3 - y0 + h * y3; f = y0;
  }
  const OW = out.width, OH = out.height;
  for (let py = 0; py < OH; py++) {
    const v = (py + 0.5) / OH;
    for (let px = 0; px < OW; px++) {
      const u = (px + 0.5) / OW; const w = g * u + h * v + 1;
      const X = (a * u + b * v + c) / w - 0.5, Y = (d * u + e * v + f) / w - 0.5;
      const o = (py * OW + px) * 4;
      if (X < 0 || Y < 0 || X > sw - 1 || Y > sh - 1) { op[o] = op[o + 1] = op[o + 2] = op[o + 3] = 255; continue; }
      const ix = X | 0, iy = Y | 0, fx = X - ix, fy = Y - iy;
      const ix2 = Math.min(ix + 1, sw - 1), iy2 = Math.min(iy + 1, sh - 1);
      const i00 = (iy * sw + ix) * 4, i10 = (iy * sw + ix2) * 4, i01 = (iy2 * sw + ix) * 4, i11 = (iy2 * sw + ix2) * 4;
      for (let k = 0; k < 3; k++) {
        const top = sp[i00 + k] + (sp[i10 + k] - sp[i00 + k]) * fx; const bot = sp[i01 + k] + (sp[i11 + k] - sp[i01 + k]) * fx;
        op[o + k] = top + (bot - top) * fy;
      }
      op[o + 3] = 255;
    }
  }
  og.putImageData(od, 0, 0);
  return out;
}

export function rotate90(cv, deg) {
  const dd = ((deg % 360) + 360) % 360; if (!dd) return cv;
  const swap = dd === 90 || dd === 270; const out = mkCanvas(swap ? cv.height : cv.width, swap ? cv.width : cv.height);
  const g = out.getContext('2d'); g.translate(out.width / 2, out.height / 2); g.rotate(dd * Math.PI / 180); g.drawImage(cv, -cv.width / 2, -cv.height / 2);
  return out;
}
export function rotateSmall(cv, deg) {
  if (Math.abs(deg) < 0.05) return cv;
  const r = deg * Math.PI / 180; const out = mkCanvas(cv.width, cv.height); const g = out.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height);
  g.translate(out.width / 2, out.height / 2); g.rotate(r);
  // no zoom: the corners that turn into view are filled white, like the paper, and
  // nothing near the page edge is cut off
  g.imageSmoothingQuality = 'high'; g.drawImage(cv, -cv.width / 2, -cv.height / 2);
  return out;
}

/** Text skew in degrees (−8…8), from the angle at which rows of dark pixels line up best. */
export function detectSkew(cv) {
  const s = scaled(cv, 900); const W = s.width, H = s.height;
  const d = s.getContext('2d').getImageData(0, 0, W, H).data;
  const hist = new Array(256).fill(0); const gray = new Uint8Array(W * H);
  for (let i = 0, j = 0; j < W * H; i += 4, j++) { const v = lum(d, i) | 0; gray[j] = v; hist[v]++; }
  const thr = Math.min(otsu(hist, W * H), 160);
  const xs = [], ys = []; const step = Math.max(1, Math.round(Math.sqrt((W * H) / 400000)));
  for (let y = 2; y < H - 2; y += step) for (let x = 2; x < W - 2; x += step) if (gray[y * W + x] < thr) { xs.push(x - W / 2); ys.push(y - H / 2); }
  if (xs.length < 400 || xs.length > W * H * 0.5 / (step * step)) return 0;
  const score = (deg) => {
    const r = deg * Math.PI / 180, sn = Math.sin(r), cs = Math.cos(r); const bins = new Float64Array(H * 2 + 4);
    for (let i = 0; i < xs.length; i++) { const b = Math.round(-xs[i] * sn + ys[i] * cs + H); if (b >= 0 && b < bins.length) bins[b]++; }
    let sum = 0, sq = 0; for (const v of bins) { sum += v; sq += v * v; } return sq - (sum * sum) / bins.length;
  };
  let best = 0, bs = score(0);
  for (let a = -8; a <= 8; a += 0.5) { const sc = score(a); if (sc > bs) { bs = sc; best = a; } }
  for (let a = best - 0.5; a <= best + 0.5; a += 0.1) { const sc = score(a); if (sc > bs) { bs = sc; best = a; } }
  return Math.abs(best) < 0.15 ? 0 : best;
}

// box blur on a Float32 plane (in place), radius r, separable, two passes = near-gaussian
function boxBlur(p, W, H, r) {
  const tmp = new Float32Array(W * H);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < H; y++) { let acc = 0; const row = y * W; for (let x = -r; x <= r; x++) acc += p[row + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { tmp[row + x] = acc / (2 * r + 1); acc += p[row + Math.min(W - 1, x + r + 1)] - p[row + Math.max(0, x - r)]; } }
    for (let x = 0; x < W; x++) { let acc = 0; for (let y = -r; y <= r; y++) acc += tmp[Math.min(H - 1, Math.max(0, y)) * W + x]; for (let y = 0; y < H; y++) { p[y * W + x] = acc / (2 * r + 1); acc += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x]; } }
  }
}
// the paper colour behind the text: grey-scale closing (max filter) on a small copy, then blur
function background(cv) {
  const k = Math.max(1, Math.max(cv.width, cv.height) / 640);
  const W = Math.max(8, Math.round(cv.width / k)), H = Math.max(8, Math.round(cv.height / k));
  const s = mkCanvas(W, H); const g = s.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cv, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  const planes = [0, 1, 2].map((c) => { const p = new Float32Array(W * H); for (let i = 0; i < W * H; i++) p[i] = d[i * 4 + c]; return p; });
  const r = Math.max(3, Math.round(Math.min(W, H) / 90));
  for (const p of planes) {
    const m = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = 0; for (let xx = Math.max(0, x - r); xx <= Math.min(W - 1, x + r); xx++) v = Math.max(v, p[y * W + xx]); m[y * W + x] = v; }
    for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) { let v = 0; for (let yy = Math.max(0, y - r); yy <= Math.min(H - 1, y + r); yy++) v = Math.max(v, m[yy * W + x]); p[y * W + x] = v; }
    boxBlur(p, W, H, Math.max(2, Math.round(r * 1.5)));
  }
  const id = g.createImageData(W, H);
  for (let i = 0; i < W * H; i++) { id.data[i * 4] = planes[0][i]; id.data[i * 4 + 1] = planes[1][i]; id.data[i * 4 + 2] = planes[2][i]; id.data[i * 4 + 3] = 255; }
  g.putImageData(id, 0, 0);
  const big = mkCanvas(cv.width, cv.height); const bg = big.getContext('2d'); bg.imageSmoothingQuality = 'high'; bg.drawImage(s, 0, 0, big.width, big.height);
  return bg.getImageData(0, 0, big.width, big.height).data;
}

/** mode: 'clean' (colour, shadows removed), 'gray', 'bw', 'color' (unchanged). Returns a new canvas. */
export function enhance(cv, mode) {
  if (mode === 'color') return cv;
  const out = mkCanvas(cv.width, cv.height); const g = out.getContext('2d'); g.drawImage(cv, 0, 0);
  const im = g.getImageData(0, 0, out.width, out.height); const p = im.data;
  const bg = background(cv);
  const n = out.width * out.height;
  const norm = new Float32Array(n);
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    for (let k = 0; k < 3; k++) {
      // divide by the paper colour: shadows and yellow light disappear, ink stays
      const v = Math.min(1.08, p[i + k] / Math.max(24, bg[i + k]));
      p[i + k] = Math.max(0, Math.min(255, ((v - 0.1) / 0.82) * 255));
    }
    norm[j] = (0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]);
  }
  if (mode === 'gray') { for (let i = 0, j = 0; j < n; i += 4, j++) p[i] = p[i + 1] = p[i + 2] = norm[j]; }
  if (mode === 'bw') {
    const hist = new Array(256).fill(0); for (let j = 0; j < n; j++) hist[Math.max(0, Math.min(255, norm[j] | 0))]++;
    const thr = Math.max(120, Math.min(215, otsu(hist, n) + 12));
    for (let i = 0, j = 0; j < n; i += 4, j++) p[i] = p[i + 1] = p[i + 2] = norm[j] < thr ? 0 : 255;
  }
  if (mode === 'clean') {
    // a little extra saturation so stamps and signatures keep their colour after whitening
    for (let i = 0; i < p.length; i += 4) { const m = (p[i] + p[i + 1] + p[i + 2]) / 3; for (let k = 0; k < 3; k++) p[i + k] = Math.max(0, Math.min(255, m + (p[i + k] - m) * 1.15)); }
  }
  g.putImageData(im, 0, 0);
  return out;
}
