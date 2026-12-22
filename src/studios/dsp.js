// Sound clean-up in plain JavaScript: spectral noise reduction and loudness (ITU-R BS.1770).
import { aborted } from './appkit.js';

const N = 2048, HOP = 512, B = N / 2 + 1;
const rev = new Uint16Array(N), cosT = new Float32Array(N / 2), sinT = new Float32Array(N / 2), win = new Float32Array(N);
for (let i = 0, bits = Math.log2(N); i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; win[i] = Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); }
for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos((2 * Math.PI * i) / N); sinT[i] = Math.sin((2 * Math.PI * i) / N); }
function fft(re, im, inv) {
  for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1, step = N / size;
    for (let i = 0; i < N; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
      const c = cosT[k], s = inv ? sinT[k] : -sinT[k], a = i + j, b = a + half, tr = re[b] * c - im[b] * s, ti = re[b] * s + im[b] * c;
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
  if (inv) for (let i = 0; i < N; i++) { re[i] /= N; im[i] /= N; }
}

/** Learn the steady noise (from the selected part, or the quietest tenth) and turn it down. */
export async function denoise(buf, { amount = 0.7, profile = null, signal, onprogress } = {}) {
  const len = buf.length, ch = buf.numberOfChannels, sr = buf.sampleRate, out = new AudioBuffer({ length: len, numberOfChannels: ch, sampleRate: sr }), frames = Math.ceil(len / HOP) + 3;
  const floor = 10 ** (-(6 + 24 * amount) / 20), over = 1.6 + 2.2 * amount, re = new Float32Array(N), im = new Float32Array(N);
  let done = 0; const total = frames * ch * 2, rest = async () => { if (++done % 400 === 0) { aborted(signal); if (onprogress) onprogress(done / total); await new Promise((r) => setTimeout(r)); } };
  for (let c = 0; c < ch; c++) {
    const x = buf.getChannelData(c), y = out.getChannelData(c), load = (f) => { const s = f * HOP - N + HOP; for (let i = 0; i < N; i++) { const k = s + i; re[i] = k >= 0 && k < len ? x[k] * win[i] : 0; im[i] = 0; } };
    // 1. noise print
    const e = new Float32Array(frames); for (let f = 0; f < frames; f++) { let s = 0; const a = f * HOP - N + HOP; for (let i = 0; i < N; i += 2) { const v = x[a + i] || 0; s += v * v; } e[f] = a < 0 || a + N > len ? Infinity : s; }
    let pick; const live = [...e.keys()].filter((f) => e[f] < Infinity && e[f] > 1e-9);
    if (profile) { const a = profile[0] * sr, b = profile[1] * sr; pick = live.filter((f) => { const s = f * HOP - N + HOP; return s >= a && s + N <= b; }); }
    if (!pick || pick.length < 3) { live.sort((p, q) => e[p] - e[q]); pick = live.slice(0, Math.max(6, Math.floor(live.length * 0.1))); }
    const noise = new Float32Array(B); for (const f of pick) { load(f); fft(re, im); for (let k = 0; k < B; k++) noise[k] += re[k] * re[k] + im[k] * im[k]; await rest(); }
    for (let k = 0; k < B; k++) noise[k] = noise[k] / Math.max(1, pick.length);
    const ns = noise.map((_, k) => { let s = 0, n = 0; for (let j = Math.max(0, k - 2); j <= Math.min(B - 1, k + 2); j++) { s += noise[j]; n++; } return (s / n) * over; });
    // 2. turn down every band that is not clearly above it; smooth in time and pitch to avoid "musical" chirps
    const prev = new Float32Array(B).fill(1), g = new Float32Array(B), sm = new Float32Array(B);
    for (let f = 0; f < frames; f++) {
      load(f); fft(re, im);
      for (let k = 0; k < B; k++) { const p = re[k] * re[k] + im[k] * im[k]; const v = Math.max(floor, 1 - ns[k] / (p + 1e-20)); g[k] = v > prev[k] ? prev[k] * 0.35 + v * 0.65 : prev[k] * 0.82 + v * 0.18; prev[k] = g[k]; }
      for (let k = 0; k < B; k++) { let s = 0, n = 0; for (let j = Math.max(0, k - 2); j <= Math.min(B - 1, k + 2); j++) { s += g[j]; n++; } sm[k] = s / n; }
      for (let k = 0; k < B; k++) { re[k] *= sm[k]; im[k] *= sm[k]; if (k && k < N / 2) { re[N - k] *= sm[k]; im[N - k] *= sm[k]; } }
      fft(re, im, true); const s = f * HOP - N + HOP; for (let i = 0; i < N; i++) { const k = s + i; if (k >= 0 && k < len) y[k] += re[i] * win[i] * (2 * HOP / N); }
      await rest();
    }
  }
  return out;
}

/** Integrated loudness in LUFS (K-weighted, gated). */
export async function loudness(buf) {
  const sr = 48000, oc = new OfflineAudioContext(buf.numberOfChannels, Math.max(1, Math.ceil(buf.duration * sr)), sr), s = oc.createBufferSource(); s.buffer = buf;
  const a = oc.createIIRFilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585]), b = oc.createIIRFilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621]);
  s.connect(a).connect(b).connect(oc.destination); s.start(); const r = await oc.startRendering(), blk = Math.round(0.4 * sr), hop = Math.round(0.1 * sr), p = [];
  for (let i = 0; i + blk <= r.length || i === 0; i += hop) { let e = 0; const n = Math.min(blk, r.length - i); for (let c = 0; c < r.numberOfChannels; c++) { const d = r.getChannelData(c); let q = 0; for (let j = i; j < i + n; j++) q += d[j] * d[j]; e += q / n; } p.push(e); }
  const L = (x) => -0.691 + 10 * Math.log10(x), mean = (x) => x.reduce((n, v) => n + v, 0) / x.length, g1 = p.filter((x) => L(x) > -70); if (!g1.length) return -Infinity;
  const rel = L(mean(g1)) - 10, g2 = g1.filter((x) => L(x) > rel); return L(mean(g2.length ? g2 : g1));
}
