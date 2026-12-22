// Video engine shared by Video Studio, the subtitle maker, the recorder and animation export.
// Decodes and encodes on this device through WebCodecs (Mediabunny). A long result is written to
// the browser's private disk space instead of memory.
import { loadScript, VENDOR, T, aborted, wrapText } from './appkit.js';

let ready, aac, mp3;
export const media = () => ready || (ready = (async () => { await loadScript(`${VENDOR}mediabunny.js`); return window.Mediabunny; })().catch((e) => { ready = null; throw e; }));
export async function needAac() {
  const M = await media();
  if (!aac) aac = (async () => { if (!(await M.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000 }))) { await loadScript(`${VENDOR}mediabunny-aac.js`); window.MediabunnyAacEncoder.registerAacEncoder(); } })().catch((e) => { aac = null; throw e; });
  await aac;
}
export async function needMp3() {
  await media();
  if (!mp3) mp3 = (async () => { await loadScript(`${VENDOR}mediabunny-mp3.js`); window.MediabunnyMp3Encoder.registerMp3Encoder(); })().catch((e) => { mp3 = null; throw e; });
  await mp3;
}

export async function openMedia(file) {
  const M = await media();
  const input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
  const bad = () => new Error(T(`"${file.name}" is not a video or sound file this browser can read.`, `เบราว์เซอร์นี้อ่านไฟล์ "${file.name}" ไม่ได้`));
  let v, a, dur;
  try { v = await input.getPrimaryVideoTrack(); a = await input.getPrimaryAudioTrack(); dur = await input.computeDuration(); } catch (_) { throw bad(); }
  if (!v && !a) throw bad();
  if (v && !(await v.canDecode())) throw new Error(T(`"${file.name}" uses a video format this browser cannot decode. On an iPhone choose Settings > Camera > Formats > Most Compatible, or try Chrome or Edge.`, `วิดีโอ "${file.name}" ใช้รูปแบบที่เบราว์เซอร์นี้เปิดไม่ได้ ถ้าถ่ายจาก iPhone ให้ตั้งค่า กล้อง > รูปแบบ > เข้ากันได้มากที่สุด หรือลองใช้ Chrome หรือ Edge`));
  if (a && !(await a.canDecode())) a = null;
  return { file, input, v, a, dur, w: v ? await v.getDisplayWidth() : 0, h: v ? await v.getDisplayHeight() : 0 };
}

/** Where the finished file is written: private disk space if possible, else memory. */
export async function makeTarget(M, ext) {
  try {
    const root = await navigator.storage.getDirectory();
    const old = []; // results from earlier days are cleaned up here
    for await (const [n, e] of root.entries()) if (n.startsWith('render-') && e.kind === 'file' && Date.now() - (+n.split('-')[1] || 0) > 864e5) old.push(n);
    for (const n of old) await root.removeEntry(n).catch(() => {});
    const fh = await root.getFileHandle(`render-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`, { create: true });
    const w = await fh.createWritable();
    return { target: new M.StreamTarget(w, { chunked: true }), file: async (name, type) => new File([await fh.getFile()], name, { type }) };
  } catch (_) {
    const target = new M.BufferTarget();
    return { target, file: async (name, type) => new File([target.buffer], name, { type }) };
  }
}

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
export async function pickFormat(M, w, h, bitrate, fps) {
  const o = { width: w, height: h, bitrate, frameRate: fps };
  if (await M.canEncodeVideo('avc', o)) { await needAac(); return { vc: 'avc', ac: 'aac', format: new M.Mp4OutputFormat({ fastStart: false }), ext: 'mp4', type: 'video/mp4' }; }
  const vc = await M.getFirstEncodableVideoCodec(['vp9', 'vp8', 'av1'], o);
  if (!vc) throw new Error(T('This browser cannot create video. Please use a recent Chrome or Edge.', 'เบราว์เซอร์นี้สร้างวิดีโอไม่ได้ กรุณาใช้ Chrome หรือ Edge รุ่นล่าสุด'));
  return { vc, ac: 'opus', format: new M.WebMOutputFormat(), ext: 'webm', type: 'video/webm' };
}
export const defaultBitrate = (w, h, fps, q = 1) => Math.round(Math.max(6e5, w * h * fps * 0.085 * q));

/** Encode frames drawn by draw(ctx, t). Used for animations without clips. */
export async function encodeCanvas({ w, h, fps, dur, draw, name, signal, onprogress }) {
  const M = await media(); w = even(w); h = even(h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d');
  const bitrate = defaultBitrate(w, h, fps, 1.4), F = await pickFormat(M, w, h, bitrate, fps), tg = await makeTarget(M, F.ext);
  const out = new M.Output({ format: F.format, target: tg.target }), src = new M.CanvasSource(c, { codec: F.vc, bitrate });
  out.addVideoTrack(src, { frameRate: fps }); await out.start();
  try {
    const n = Math.max(1, Math.round(dur * fps));
    for (let i = 0; i < n; i++) { aborted(signal); await draw(ctx, i / fps); await src.add(i / fps, 1 / fps); if (i % 5 === 0) { if (onprogress) onprogress(i / n); await new Promise((r) => setTimeout(r)); } }
    await out.finalize();
  } catch (e) { await out.cancel().catch(() => {}); throw e; }
  return tg.file(`${name}.${F.ext}`, F.type);
}

// ---- timeline ----
export const clipLen = (c) => Math.max(0.05, c.out - c.in);
export const totalLen = (p) => p.clips.reduce((n, c) => n + clipLen(c), 0);
export function clipAt(p, t) {
  let a = 0;
  for (let i = 0; i < p.clips.length; i++) {
    const L = clipLen(p.clips[i]);
    if (t < a + L - 1e-6 || i === p.clips.length - 1) return { i, c: p.clips[i], start: a, local: Math.min(Math.max(0, t - a), L) };
    a += L;
  }
  return null;
}

const FADE = 0.5;
function drawFit(ctx, img, iw, ih, W, H, fit, zoom = 1) {
  const s = (fit === 'cover' ? Math.max(W / iw, H / ih) : Math.min(W / iw, H / ih)) * zoom, w = iw * s, h = ih * s;
  ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
}
/** Paint one finished frame: picture, dip to black, titles, logo and subtitles. */
export function paint(ctx, p, t, img, iw, ih) {
  const W = p.w, H = p.h, k = clipAt(p, t); if (!k) return;
  ctx.globalAlpha = 1; ctx.fillStyle = p.bg || '#000'; ctx.fillRect(0, 0, W, H);
  const L = clipLen(k.c);
  if (img && iw && ih) drawFit(ctx, img, iw, ih, W, H, k.c.fit, k.c.kind === 'image' && k.c.zoom ? 1 + 0.08 * (k.local / L) : 1);
  if (k.c.fade) {
    const a = Math.max(0, 1 - k.local / FADE, 1 - (L - k.local) / FADE);
    if (a > 0) { ctx.globalAlpha = Math.min(1, a); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
  }
  for (const o of p.titles || []) if (o.text.trim() && t >= o.start && t < o.end) drawTitle(ctx, o, W, H, Math.min(1, (t - o.start) / 0.35 + 0.05, (o.end - t) / 0.35));
  if (p.logo && p.logo.img) {
    const s = Math.min(W, H) * (p.logo.size || 0.14), r = p.logo.img.naturalWidth / p.logo.img.naturalHeight || 1, w = r > 1 ? s * Math.min(r, 2.4) : s, h = w / r, m = Math.min(W, H) * 0.035;
    ctx.globalAlpha = 0.92; ctx.drawImage(p.logo.img, p.logo.pos.includes('l') ? m : W - w - m, p.logo.pos.includes('t') ? m : H - h - m, w, h); ctx.globalAlpha = 1;
  }
  const s = (p.subs || []).find((x) => t >= x.start && t < x.end);
  if (s) drawSub(ctx, s.text, W, H, p.subStyle || {});
}
function drawTitle(ctx, o, W, H, a) {
  const size = Math.min(W, H) * (o.size || 0.08);
  ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, a)); ctx.font = `${o.bold === false ? 400 : 700} ${size}px "${o.font || 'Kanit'}"`; ctx.textBaseline = 'alphabetic';
  const lines = wrapText(ctx, o.text, W * 0.84), lh = size * 1.35, bw = Math.max(...lines.map((l) => ctx.measureText(l).width)), bh = lh * lines.length, pad = size * 0.45;
  const lower = o.pos === 'lower', y0 = o.pos === 'top' ? H * 0.07 : lower ? H * 0.9 - bh : o.pos === 'bottom' ? H * 0.92 - bh : (H - bh) / 2, cx = lower ? W * 0.06 + pad : W / 2;
  if (o.box) { ctx.fillStyle = o.boxColor || '#12233F'; ctx.fillRect(lower ? W * 0.06 : (W - bw) / 2 - pad, y0 - pad * 0.6, bw + pad * 2, bh + pad * 1.2); } else { ctx.shadowColor = 'rgba(0,0,0,.65)'; ctx.shadowBlur = size * 0.18; }
  ctx.fillStyle = o.color || '#ffffff'; ctx.textAlign = lower ? 'left' : 'center';
  lines.forEach((l, i) => ctx.fillText(l, cx, y0 + lh * i + size * 1.02)); ctx.restore();
}
function drawSub(ctx, text, W, H, st) {
  const size = Math.min(W, H) * (st.size || 0.055);
  ctx.save(); ctx.font = `700 ${size}px "${st.font || 'Sarabun'}"`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const lines = wrapText(ctx, text, W * 0.88), lh = size * 1.4, y0 = H - H * 0.05 - lh * lines.length;
  lines.forEach((l, i) => {
    const y = y0 + lh * i + size * 1.05;
    if (st.box) { const w = ctx.measureText(l).width + size * 0.7; ctx.fillStyle = 'rgba(0,0,0,.68)'; ctx.fillRect((W - w) / 2, y - size * 1.05, w, lh); } else { ctx.lineJoin = 'round'; ctx.lineWidth = size * 0.2; ctx.strokeStyle = 'rgba(0,0,0,.88)'; ctx.strokeText(l, W / 2, y); }
    ctx.fillStyle = st.color || '#ffffff'; ctx.fillText(l, W / 2, y);
  });
  ctx.restore();
}

/** PCM of one stretch of a track, as a single AudioBuffer (gaps stay silent). */
export async function readPcm(track, from, to, onprogress) {
  const M = await media(), sr = await track.getSampleRate(), n = Math.max(1, Math.ceil((to - from) * sr)), ch = Math.min(2, await track.getNumberOfChannels());
  const out = new AudioBuffer({ length: n, numberOfChannels: ch, sampleRate: sr });
  for await (const { buffer, timestamp } of new M.AudioBufferSink(track).buffers(from, to)) {
    const off = Math.round((timestamp - from) * sr);
    for (let c = 0; c < ch; c++) { let d = buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1)), o = off; if (o < 0) { d = d.subarray(-o); o = 0; } if (o < n && d.length) out.getChannelData(c).set(d.subarray(0, n - o), o); }
    if (onprogress) onprogress((timestamp - from) / (to - from));
  }
  return out;
}
const SR = 48000, CHUNK = 20, PAD = 0.05;
async function mixChunk(p, a, b) {
  const lo = Math.max(0, a - PAD), oc = new OfflineAudioContext(2, Math.ceil((b - lo) * SR), SR); let any = false;
  const play = async (track, srcAt, at, len, vol, env) => { // srcAt = position in the source at timeline time `at`
    const s = Math.max(lo, at), e = Math.min(b, at + len); if (e - s < 0.001) return; any = true;
    const n = oc.createBufferSource(), g = oc.createGain(); n.buffer = await readPcm(track, srcAt + (s - at), srcAt + (e - at));
    if (env) { g.gain.setValueAtTime(vol * env(s), Math.max(0, s - lo)); for (let t = s; t < e; t += 0.1) { const u = Math.min(e, t + 0.1); g.gain.linearRampToValueAtTime(vol * env(u), u - lo); } } else g.gain.value = vol;
    n.connect(g).connect(oc.destination); n.start(s - lo);
  };
  let t0 = 0; const total = totalLen(p);
  for (const c of p.clips) {
    const L = clipLen(c), st = t0;
    if (c.m && c.m.a && c.vol > 0) await play(c.m.a, c.in, st, L, c.vol, c.fade ? (t) => Math.max(0, Math.min(1, (t - st) / FADE, (st + L - t) / FADE)) : null);
    t0 += L;
  }
  if (p.music && p.music.m && p.music.m.a) {
    const D = p.music.m.dur, talk = (t) => { const k = clipAt(p, t).c; return k.m && k.m.a && k.vol > 0; };
    const env = (t) => Math.max(0, Math.min(1, t / 0.5, (total - t) / 2)) * (p.music.duck && talk(t) ? 0.3 : 1);
    for (let at = 0; at < total && D > 0.2; at += D) await play(p.music.m.a, 0, at, Math.min(D, total - at), p.music.vol, env);
  }
  const len = Math.max(1, Math.round((b - a) * SR)), out = new AudioBuffer({ length: len, numberOfChannels: 2, sampleRate: SR });
  if (any) { const r = await oc.startRendering(), skip = Math.round((a - lo) * SR); for (let c = 0; c < 2; c++) out.getChannelData(c).set(r.getChannelData(c).subarray(skip, skip + len)); }
  return out;
}

/** Make the finished video. opts: name, targetMB, quality, signal, onprogress(p). */
export async function renderVideo(p, opts = {}) {
  const M = await media(), total = totalLen(p), fps = p.fps || 30; p = { ...p, w: even(p.w), h: even(p.h) };
  const audioBps = 128000, hasAudio = p.clips.some((c) => c.m && c.m.a && c.vol > 0) || !!(p.music && p.music.m && p.music.m.a);
  let bitrate = defaultBitrate(p.w, p.h, fps, opts.quality || 1);
  if (opts.targetMB) {
    const b = (opts.targetMB * 8e6 * 0.9) / total - (hasAudio ? audioBps : 0);
    if (b < 100000) throw new Error(T('That size is too small for this length. Choose a bigger size or trim the video.', 'ขนาดไฟล์นี้เล็กเกินไปสำหรับความยาววิดีโอ กรุณาเพิ่มขนาดหรือตัดวิดีโอให้สั้นลง'));
    bitrate = Math.min(bitrate, Math.round(b));
  }
  const F = await pickFormat(M, p.w, p.h, bitrate, fps), tg = await makeTarget(M, F.ext), out = new M.Output({ format: F.format, target: tg.target });
  const cv = document.createElement('canvas'); cv.width = p.w; cv.height = p.h; const ctx = cv.getContext('2d', { alpha: false }); ctx.imageSmoothingQuality = 'high';
  const vs = new M.CanvasSource(cv, { codec: F.vc, bitrate, keyFrameInterval: 2 }); out.addVideoTrack(vs, { frameRate: fps });
  let as = null; if (hasAudio) { as = new M.AudioBufferSource({ codec: F.ac, bitrate: audioBps }); out.addAudioTrack(as); }
  await out.start();
  const frames = Math.max(1, Math.round(total * fps)); let done = 0, stop = false;
  const one = async (t, img, iw, ih) => {
    if (stop) throw new Error('stopped'); aborted(opts.signal);
    paint(ctx, p, t, img, iw, ih); await vs.add(t, 1 / fps);
    if (++done % 6 === 0) { if (opts.onprogress) opts.onprogress(done / frames); await new Promise((r) => setTimeout(r)); }
  };
  const video = (async () => {
    let start = 0, i = 0;
    for (const c of p.clips) {
      const s = start, end = s + clipLen(c), times = [], last = c === p.clips[p.clips.length - 1];
      while (i < frames && (last || i / fps < end - 1e-6)) { times.push(i / fps); i++; }
      if (c.kind === 'image') for (const t of times) await one(t, c.img, c.img.naturalWidth, c.img.naturalHeight);
      else if (times.length) {
        const w = Math.max(2, Math.round(Math.min(c.m.w, c.m.w * Math.max(p.w / c.m.w, p.h / c.m.h)))), sink = new M.CanvasSink(c.m.v, { poolSize: 2, width: w }), first = await c.m.v.getFirstTimestamp();
        let j = 0, keep = null;
        for await (const f of sink.canvasesAtTimestamps(times.map((t) => Math.max(first, c.in + t - s)))) { if (f) keep = f.canvas; await one(times[j++], keep, keep ? keep.width : 0, keep ? keep.height : 0); }
      }
      start = end;
    }
    vs.close();
  })();
  const audio = (async () => { if (!as) return; for (let a = 0; a < total && !stop; a += CHUNK) { aborted(opts.signal); await as.add(await mixChunk(p, a, Math.min(total, a + CHUNK))); } as.close(); })();
  try { await Promise.all([video, audio]); await out.finalize(); } catch (e) { stop = true; await out.cancel().catch(() => {}); await Promise.allSettled([video, audio]); throw e; }
  return tg.file(`${opts.name || 'video'}.${F.ext}`, F.type);
}

/** Encode an AudioBuffer as mp3, m4a or wav. */
export async function encodeAudio(buffer, kind, name, onprogress) {
  const M = await media();
  const K = { mp3: ['mp3', () => new M.Mp3OutputFormat(), 'audio/mpeg'], m4a: ['aac', () => new M.Mp4OutputFormat({ fastStart: 'in-memory' }), 'audio/mp4'], wav: ['pcm-s16', () => new M.WavOutputFormat(), 'audio/wav'] }[kind];
  if (kind === 'mp3') await needMp3();
  if (kind === 'm4a') await needAac();
  const target = new M.BufferTarget(), out = new M.Output({ format: K[1](), target }), src = new M.AudioBufferSource(kind === 'wav' ? { codec: K[0] } : { codec: K[0], bitrate: 192000 });
  out.addAudioTrack(src); await out.start();
  const sr = buffer.sampleRate, step = sr * 10;
  for (let i = 0; i < buffer.length; i += step) {
    const n = Math.min(step, buffer.length - i), part = new AudioBuffer({ length: n, numberOfChannels: buffer.numberOfChannels, sampleRate: sr });
    for (let c = 0; c < buffer.numberOfChannels; c++) part.getChannelData(c).set(buffer.getChannelData(c).subarray(i, i + n));
    await src.add(part); if (onprogress) onprogress(i / buffer.length);
  }
  await out.finalize(); return new File([target.buffer], `${name}.${kind}`, { type: K[2] });
}
