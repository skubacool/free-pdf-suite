// Audio Studio: cut, join, clean noise, level the loudness, record, export MP3/M4A/WAV.
import { T, $, h, btn, field, select, slider, toast, fail, progress, dropArea, pageDrop, sendTo, receive, onHide, baseName, safeName, fmtTime, resultCard, warnLeave } from './appkit.js';
import { openMedia, readPcm, encodeAudio } from './vengine.js';
import { denoise, loudness } from './dsp.js';

const host = $('#app');
const st = { buf: null, name: 'audio', a: 0, b: 0, undo: [], redo: [], zoom: [0, 1], dirty: false, nr: 0.7, kind: 'mp3' };
const cv = h('canvas', { class: 'a-wave', id: 'a-wave', tabindex: '0', 'aria-label': T('Sound wave. Drag to select.', 'คลื่นเสียง ลากเพื่อเลือกช่วง') }), info = h('p', { class: 'k-note', id: 'a-info' }), work = h('div', { hidden: true }), result = h('div', { hidden: true, id: 'a-result', style: { marginTop: '1rem' } });
let ac, src = null, t0 = 0, peaks = null;
const ctx = () => ac || (ac = new AudioContext());
const make = (n, like) => new AudioBuffer({ length: Math.max(1, n), numberOfChannels: like.numberOfChannels, sampleRate: like.sampleRate });
const sel = () => (st.b - st.a > 0.005 ? [st.a, st.b] : [0, st.buf.duration]);
const hasSel = () => st.b - st.a > 0.005;
const map = (fn) => { const o = make(st.buf.length, st.buf); for (let c = 0; c < o.numberOfChannels; c++) { const d = o.getChannelData(c); d.set(st.buf.getChannelData(c)); fn(d, c); } return o; };
const idx = (t) => Math.max(0, Math.min(st.buf.length, Math.round(t * st.buf.sampleRate)));

function commit(buf, a = st.a, b = st.b) { st.undo.push([st.buf, st.a, st.b]); if (st.undo.length > 15) st.undo.shift(); st.redo = []; set(buf, a, b); st.dirty = true; }
function set(buf, a = 0, b = 0) { stop(); if (buf !== st.buf) peaks = null; st.buf = buf; st.a = Math.min(a, buf.duration); st.b = Math.min(b, buf.duration); st.zoom = [Math.min(st.zoom[0], buf.duration * 0.98), Math.min(st.zoom[1], buf.duration)]; if (st.zoom[1] - st.zoom[0] < 0.05) st.zoom = [0, buf.duration]; undoB.disabled = !st.undo.length; redoB.disabled = !st.redo.length; draw(); }
const step = (from, to) => { if (!from.length) return; to.push([st.buf, st.a, st.b]); const [b, x, y] = from.pop(); set(b, x, y); };

async function open(files) {
  for (const f of files) {
    const pr = progress(T('Opening…', 'กำลังเปิด…'));
    try {
      const m = await openMedia(f); if (!m.a) throw new Error(T('That file has no sound.', 'ไฟล์นี้ไม่มีเสียง'));
      if (m.dur > 5400) throw new Error(T('Recordings up to 90 minutes can be edited here. Cut the file in Video Studio first.', 'แก้ไขได้ไม่เกิน 90 นาที กรุณาตัดไฟล์ก่อน'));
      const b = await readPcm(m.a, 0, m.dur, (x) => pr.set(x));
      if (st.buf) { commit(await join(st.buf, b)); toast(T('Added at the end', 'ต่อท้ายแล้ว')); } else { st.name = safeName(baseName(f.name)); st.zoom = [0, b.duration]; set(b); work.hidden = false; draw(); }
    } catch (e) { fail(e); } finally { pr.close(); }
  }
}
async function join(a, b) {
  const sr = a.sampleRate, ch = Math.max(a.numberOfChannels, b.numberOfChannels), len = a.length + Math.ceil(b.duration * sr), oc = new OfflineAudioContext(ch, len, sr);
  [[a, 0], [b, a.length / sr]].forEach(([x, t]) => { const s = oc.createBufferSource(); s.buffer = x; s.connect(oc.destination); s.start(t); }); return oc.startRendering();
}
// ---- drawing ----
function draw(pos) {
  const w = cv.clientWidth * devicePixelRatio, hh = cv.clientHeight * devicePixelRatio; if (!w || !st.buf) return; if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
  const g = cv.getContext('2d'), [z0, z1] = st.zoom, X = (t) => (t - z0) / (z1 - z0) * w; g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh);
  if (hasSel()) { g.fillStyle = '#E8F0FB'; g.fillRect(X(st.a), 0, X(st.b) - X(st.a), hh); }
  const key = `${z0}:${z1}:${w}`;
  if (!peaks || peaks.key !== key) { const d = st.buf.getChannelData(0), per = (z1 - z0) * st.buf.sampleRate / w, p = new Float32Array(w * 2), skip = Math.max(1, Math.floor(per / 400)); for (let x = 0; x < w; x++) { let lo = 0, hi = 0; const s = Math.floor(z0 * st.buf.sampleRate + x * per), e = Math.min(d.length, Math.max(s + 1, Math.floor(s + per))); for (let i = s; i < e; i += skip) { if (d[i] < lo) lo = d[i]; if (d[i] > hi) hi = d[i]; } p[x * 2] = lo; p[x * 2 + 1] = hi; } peaks = { key, p }; }
  g.fillStyle = '#1F5FBF'; for (let x = 0; x < w; x++) { const lo = peaks.p[x * 2], hi = peaks.p[x * 2 + 1]; g.fillRect(x, hh / 2 - hi * hh * 0.47, 1, Math.max(1, (hi - lo) * hh * 0.47)); }
  g.fillStyle = '#4F5B6B'; g.font = `${11 * devicePixelRatio}px "IBM Plex Sans Thai",sans-serif`; const stepT = [0.1, 0.5, 1, 5, 10, 30, 60, 300, 600].find((s) => (z1 - z0) / s < 12) || 1200; for (let t = Math.ceil(z0 / stepT) * stepT; t < z1; t += stepT) g.fillText(fmtTime(t, stepT < 1), X(t) + 3, hh - 5);
  const cur = pos ?? st.a; g.fillStyle = '#B42318'; g.fillRect(X(cur), 0, 1.5 * devicePixelRatio, hh);
  info.textContent = `${fmtTime(st.buf.duration)} · ${st.buf.sampleRate / 1000} kHz · ${st.buf.numberOfChannels === 2 ? T('stereo', 'สเตอริโอ') : T('mono', 'โมโน')}${hasSel() ? T(` · selected ${fmtTime(st.a)} to ${fmtTime(st.b)}`, ` · เลือก ${fmtTime(st.a)} ถึง ${fmtTime(st.b)}`) : ''}`;
}
let drag = null; const timeAt = (e) => { const r = cv.getBoundingClientRect(); return Math.max(0, Math.min(st.buf.duration, st.zoom[0] + (e.clientX - r.left) / r.width * (st.zoom[1] - st.zoom[0]))); };
cv.addEventListener('pointerdown', (e) => { stop(); drag = timeAt(e); st.a = st.b = drag; cv.setPointerCapture(e.pointerId); draw(); });
cv.addEventListener('pointermove', (e) => { if (drag == null) return; const t = timeAt(e); st.a = Math.min(drag, t); st.b = Math.max(drag, t); draw(); });
cv.addEventListener('pointerup', () => { drag = null; });
const zoom = (k) => { const c = hasSel() ? (st.a + st.b) / 2 : st.a, L = Math.max(0.05, Math.min(st.buf.duration, (st.zoom[1] - st.zoom[0]) * k)); let a = Math.max(0, c - L / 2); a = Math.min(a, st.buf.duration - L); st.zoom = [a, a + L]; draw(); };
// ---- playing ----
function stop() { if (src) { src.onended = null; try { src.stop(); } catch (_) { /* ended */ } src = null; playB.textContent = T('Play', 'เล่น'); } }
function play() {
  if (src) { stop(); draw(); return; } const c = ctx(); c.resume(); const [a, b] = hasSel() ? sel() : [st.a >= st.buf.duration - 0.05 ? 0 : st.a, st.buf.duration];
  src = c.createBufferSource(); src.buffer = st.buf; src.connect(c.destination); src.start(0, a, b - a); t0 = c.currentTime; playB.textContent = T('Stop', 'หยุด'); const me = src; src.onended = () => { if (src === me) { src = null; playB.textContent = T('Play', 'เล่น'); draw(); } };
  const tick = () => { if (src !== me) return; draw(a + c.currentTime - t0); requestAnimationFrame(tick); }; tick();
}
// ---- edits ----
const splice = (keep) => { const n = keep.reduce((s, [a, b]) => s + b - a, 0); if (n < 100) return toast(T('Nothing would be left.', 'จะไม่เหลือเสียงเลย'), true); const o = make(n, st.buf); for (let c = 0; c < o.numberOfChannels; c++) { let at = 0; for (const [a, b] of keep) { o.getChannelData(c).set(st.buf.getChannelData(c).subarray(a, b), at); at += b - a; } for (let i = 0, j = keep[0][1] - keep[0][0]; keep.length > 1 && i < 96; i++) { const d = o.getChannelData(c), k = i / 96; if (j + i < n) d[j + i] *= k; if (j - 1 - i >= 0) d[j - 1 - i] *= k; } } commit(o, keep.length > 1 ? st.a : 0, keep.length > 1 ? st.a : 0); };
const need = (fn) => () => (hasSel() ? fn() : toast(T('Drag on the wave to select a part first.', 'ลากบนคลื่นเสียงเพื่อเลือกช่วงก่อน'), true));
const ops = {
  keep: need(() => splice([[idx(st.a), idx(st.b)]])), del: need(() => splice([[0, idx(st.a)], [idx(st.b), st.buf.length]])),
  mute: need(() => commit(map((d) => d.fill(0, idx(st.a), idx(st.b))))),
  fade: (dir) => { const [a, b] = hasSel() ? sel() : dir > 0 ? [0, Math.min(2, st.buf.duration)] : [Math.max(0, st.buf.duration - 2), st.buf.duration], i0 = idx(a), i1 = idx(b); commit(map((d) => { for (let i = i0; i < i1; i++) { const k = (i - i0) / (i1 - i0); d[i] *= dir > 0 ? k : 1 - k; } })); },
  gain: (db) => { const [a, b] = sel(), i0 = idx(a), i1 = idx(b), k = 10 ** (db / 20); commit(map((d) => { for (let i = i0; i < i1; i++) d[i] = Math.max(-1, Math.min(1, d[i] * k)); })); },
};
async function busy(title, fn) { const pr = progress(title); await new Promise((r) => setTimeout(r, 30)); try { await fn(pr); } catch (e) { fail(e); } finally { pr.close(); } }
const clean = () => busy(T('Removing background noise…', 'กำลังลดเสียงรบกวน…'), async (pr) => { commit(await denoise(st.buf, { amount: st.nr, profile: hasSel() && st.b - st.a < 4 ? [st.a, st.b] : null, signal: pr.signal, onprogress: (x) => pr.set(x) })); toast(T('Noise reduced. Press Undo to compare.', 'ลดเสียงรบกวนแล้ว กดเลิกทำเพื่อเปรียบเทียบ')); });
const level = () => busy(T('Levelling…', 'กำลังปรับระดับเสียง…'), async () => {
  const l = await loudness(st.buf); if (!Number.isFinite(l)) throw new Error(T('This recording is silent.', 'ไฟล์นี้ไม่มีเสียง')); const oc = new OfflineAudioContext(st.buf.numberOfChannels, st.buf.length, st.buf.sampleRate), s = oc.createBufferSource(), g = oc.createGain(), c = oc.createDynamicsCompressor(); s.buffer = st.buf; g.gain.value = 10 ** ((-16 - l) / 20); c.threshold.value = -6; c.ratio.value = 12; c.attack.value = 0.003; c.release.value = 0.15; c.knee.value = 3; s.connect(g).connect(c).connect(oc.destination); s.start();
  const o = await oc.startRendering(), k = 10 ** ((-16 - (await loudness(o))) / 20); let peak = 0; for (let ch = 0; ch < o.numberOfChannels; ch++) for (const v of o.getChannelData(ch)) if (Math.abs(v) > peak) peak = Math.abs(v); const q = Math.min(k, 0.89 / (peak || 1)); for (let ch = 0; ch < o.numberOfChannels; ch++) { const d = o.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] *= q; }
  commit(o); toast(T(`Loudness changed from ${l.toFixed(0)} to ${(await loudness(o)).toFixed(0)} LUFS`, `ปรับความดังจาก ${l.toFixed(0)} เป็น ${(await loudness(o)).toFixed(0)} LUFS`));
});
const voice = () => busy(T('Making the voice clearer…', 'กำลังปรับเสียงพูดให้ชัด…'), async () => { const oc = new OfflineAudioContext(st.buf.numberOfChannels, st.buf.length, st.buf.sampleRate), s = oc.createBufferSource(), f = (type, freq, gain, q) => { const b = oc.createBiquadFilter(); b.type = type; b.frequency.value = freq; if (gain) b.gain.value = gain; if (q) b.Q.value = q; return b; }, c = oc.createDynamicsCompressor(); c.threshold.value = -26; c.ratio.value = 3; s.buffer = st.buf; [f('highpass', 85), f('peaking', 280, -2.5, 1), f('peaking', 3200, 3.5, 0.9), c, oc.destination].reduce((x, y) => { x.connect(y); return y; }, s); s.start(); commit(await oc.startRendering()); });

let mr = null;
async function record() {
  if (mr) { mr.stop(); return; }
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } }), chunks = []; mr = new MediaRecorder(s); mr.ondataavailable = (e) => chunks.push(e.data);
    mr.onstop = async () => { s.getTracks().forEach((t) => t.stop()); recB.textContent = T('Record voice', 'อัดเสียง'); mr = null; try { const b = await ctx().decodeAudioData(await new Blob(chunks).arrayBuffer()); if (st.buf) commit(await join(st.buf, b)); else { st.name = T('voice', 'เสียงบันทึก'); st.zoom = [0, b.duration]; set(b); work.hidden = false; draw(); st.dirty = true; } } catch (e) { fail(e); } };
    mr.start(); recB.textContent = T('■ Stop recording', '■ หยุดอัด');
  } catch (e) { mr = null; toast(T('The microphone could not be used. Allow it in the browser and try again.', 'ใช้ไมโครโฟนไม่ได้ กรุณาอนุญาตในเบราว์เซอร์แล้วลองใหม่'), true); }
}
const save = () => busy(T('Saving…', 'กำลังบันทึก…'), async (pr) => { const f = await encodeAudio(st.buf, st.kind, st.name, (x) => pr.set(x)); resultCard(result, f, h('audio', { src: URL.createObjectURL(f), controls: true, style: { width: '100%' } }), [[T('Use as music in Video Studio', 'ใช้เป็นเสียงใน Video Studio'), () => sendTo('video-studio', f)], [T('Turn into text', 'แปลงเป็นข้อความ'), () => sendTo('subtitle-maker', f)]]); st.dirty = false; });

const playB = btn(T('Play', 'เล่น'), play, 'st-primary', { id: 'a-play' }), undoB = btn(T('Undo', 'เลิกทำ'), () => step(st.undo, st.redo), 'st-sm', { id: 'a-undo', disabled: true }), redoB = btn(T('Redo', 'ทำซ้ำ'), () => step(st.redo, st.undo), 'st-sm', { disabled: true }), recB = btn(T('Record voice', 'อัดเสียง'), record, '', { id: 'a-rec' });
const S = 'st-sm';
work.append(h('div', { class: 'k-cols', style: { marginTop: '1rem' } },
  h('div', { class: 'k-stack' }, cv, info, h('div', { class: 'k-row' }, playB, undoB, redoB, h('span', { class: 'k-grow' }), btn('−', () => zoom(2), S, { 'aria-label': T('Zoom out', 'ย่อ') }), btn('+', () => zoom(0.5), S, { 'aria-label': T('Zoom in', 'ขยาย') }), btn(T('Select all', 'เลือกทั้งหมด'), () => { st.a = 0; st.b = st.buf.duration; st.zoom = [0, st.buf.duration]; draw(); }, S)),
    h('div', { class: 'k-row' }, btn(T('Keep only the selection', 'เก็บเฉพาะที่เลือก'), ops.keep, S, { id: 'a-keep' }), btn(T('Delete selection', 'ลบที่เลือก'), ops.del, S, { id: 'a-del' }), btn(T('Silence', 'ทำให้เงียบ'), ops.mute, S), btn(T('Fade in', 'ค่อย ๆ ดัง'), () => ops.fade(1), S), btn(T('Fade out', 'ค่อย ๆ เบา'), () => ops.fade(-1), S), btn(T('Louder', 'ดังขึ้น'), () => ops.gain(3), S), btn(T('Quieter', 'เบาลง'), () => ops.gain(-3), S))),
  h('div', { class: 'st-card st-edge k-stack' }, h('h2', {}, T('Clean up', 'ปรับปรุงเสียง')), slider(T('Noise reduction', 'ลดเสียงรบกวน'), 0.2, 1, 0.05, st.nr, (v) => { st.nr = v; }, (v) => `${Math.round(v * 100)}%`), btn(T('Remove background noise', 'ลดเสียงรบกวนพื้นหลัง'), clean, '', { id: 'a-clean' }), h('p', { class: 'k-note' }, T('For the best result, first select one or two seconds of noise only.', 'ให้ผลดีที่สุดเมื่อเลือกช่วงที่มีแต่เสียงรบกวน 1-2 วินาทีก่อน')), btn(T('Clearer voice', 'เสียงพูดชัดขึ้น'), voice), btn(T('Even out the loudness', 'ปรับความดังให้พอดี'), level, '', { id: 'a-level' }),
    h('h2', {}, T('Save', 'บันทึก')), field(T('File type', 'ชนิดไฟล์'), select([['mp3', 'MP3'], ['m4a', 'M4A'], ['wav', 'WAV']], 'mp3', (v) => { st.kind = v; }, { id: 'a-kind' })), btn(T('Save file', 'บันทึกไฟล์'), save, 'st-primary', { id: 'a-save' }))));
host.append(dropArea(T('Drop a recording, song or video here, or click to choose', 'ลากไฟล์เสียงหรือวิดีโอมาวางที่นี่ หรือคลิกเพื่อเลือก'), T('MP3, M4A, WAV, OGG, MP4, MOV. A second file is joined to the end.', 'MP3, M4A, WAV, OGG, MP4, MOV ไฟล์ที่สองจะต่อท้าย'), 'audio/*,video/*', true, open), h('div', { class: 'k-row', style: { marginTop: '.75rem' } }, recB), work, result);
pageDrop(open); warnLeave(() => st.dirty); addEventListener('resize', () => draw());
addEventListener('keydown', (e) => { if (!st.buf || /INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName)) return; if (e.key === ' ') { e.preventDefault(); play(); } else if (e.key === 'Delete' || e.key === 'Backspace') ops.del(); else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') step(st.undo, st.redo); });
(async () => { onHide(stop); await receive('audio-studio', (s) => open([s.file])); window.__audio = { st, draw }; host.dataset.ready = '1'; })();
