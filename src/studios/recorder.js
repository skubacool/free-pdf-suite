// Screen recorder: screen + camera bubble + microphone, saved straight to MP4 on this device.
import { T, $, h, btn, field, select, check, toast, fail, resultCard, sendTo, fmtTime, fmtBytes, warnLeave } from './appkit.js';
import { media, pickFormat, makeTarget, defaultBitrate } from './vengine.js';

const host = $('#app');
const o = { mode: 'screen', mic: true, sys: true, pos: 'br', size: 0.24, fps: 30, countdown: true };
let rec = null;
const cv = h('canvas', { width: 1280, height: 720, id: 'r-canvas', hidden: true }), stage = h('div', { class: 'k-stage' }, h('p', { class: 'st-muted', id: 'r-hint' }, T('Press "Start recording" and choose what to share.', 'กด "เริ่มอัด" แล้วเลือกสิ่งที่ต้องการแชร์')), cv);
const clock = h('strong', { style: { fontVariantNumeric: 'tabular-nums' } }, '0:00'), result = h('div', { hidden: true, id: 'r-result', style: { marginTop: '1rem' } });
const start = btn(T('Start recording', 'เริ่มอัด'), () => begin().catch(problem), 'st-primary', { id: 'r-start' }), pauseB = btn(T('Pause', 'หยุดชั่วคราว'), togglePause, '', { id: 'r-pause', disabled: true }), stopB = btn(T('Stop', 'หยุดอัด'), () => end().catch(fail), 'st-danger', { id: 'r-stop', disabled: true });
const settings = h('div', { class: 'st-card st-edge k-stack' });

function problem(e) {
  cleanup();
  if (e && e.name === 'NotAllowedError') toast(T('Recording was not allowed. Start again and press Share or Allow.', 'ไม่ได้รับอนุญาตให้อัด กรุณาเริ่มใหม่แล้วกด แชร์ หรือ อนุญาต'), true);
  else if (e && e.name === 'NotFoundError') toast(T('No camera or microphone was found.', 'ไม่พบกล้องหรือไมโครโฟน'), true); else fail(e);
}
// A page in the background gets no animation frames, so a small worker keeps time instead.
const ticker = (fps, fn) => { const w = new Worker(URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${1000 / fps})`], { type: 'text/javascript' }))); w.onmessage = fn; return () => w.terminate(); };
const vid = async (stream) => { const v = h('video', { playsinline: true, autoplay: true }); v.muted = true; v.srcObject = stream;
  // Until a camera or screen sends its first picture, the browser may report an empty 2 x 2 one: wait for the real size.
  const late = new Error(T('The camera or screen is not sending a picture. Close other programs that use the camera, then start again.', 'กล้องหรือหน้าจอยังไม่ส่งภาพ กรุณาปิดโปรแกรมอื่นที่ใช้กล้อง แล้วเริ่มใหม่'));
  await new Promise((ok, no) => { const t = setTimeout(() => no(late), 12000), see = () => { if (v.videoWidth > 2) { clearTimeout(t); ok(); } }; ['loadedmetadata', 'resize', 'playing'].forEach((k) => v.addEventListener(k, see)); v.play().then(see, (e) => { clearTimeout(t); no(e); }); });
  return v; };
let r0 = null; // streams being set up
function cleanup() { const r = rec || r0; if (r) { (r.streams || []).forEach((s) => s.getTracks().forEach((t) => t.stop())); if (r.stopTick) r.stopTick(); if (r.ac) r.ac.close().catch(() => {}); if (r.pip) document.exitPictureInPicture && document.pictureInPictureElement && document.exitPictureInPicture().catch(() => {}); } rec = r0 = null; start.disabled = false; pauseB.disabled = stopB.disabled = true; pauseB.textContent = T('Pause', 'หยุดชั่วคราว'); }

async function begin() {
  start.disabled = true; result.hidden = true; const r = r0 = { streams: [] }, needScreen = o.mode !== 'cam', needCam = o.mode !== 'screen';
  if (needScreen && !(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia)) throw new Error(T('This device cannot record its screen from a web page. Use a computer, or choose "Camera only".', 'อุปกรณ์นี้อัดหน้าจอจากเว็บไม่ได้ กรุณาใช้คอมพิวเตอร์ หรือเลือก "กล้องอย่างเดียว"'));
  let screen, cam;
  if (needScreen) { screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: o.fps }, audio: o.sys }); r.streams.push(screen); }
  if (needCam) { cam = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }); r.streams.push(cam); }
  if (o.mic) { try { r.streams.push(r.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })); } catch (e) { toast(T('No microphone: recording without your voice.', 'ไม่มีไมโครโฟน จะอัดโดยไม่มีเสียงพูด'), true); } }
  const main = await vid(screen || cam), face = screen && cam ? await vid(cam) : null;
  const e = (n) => Math.round(n / 2) * 2, s = Math.min(1, 1920 / Math.max(main.videoWidth, main.videoHeight)); cv.width = e(main.videoWidth * s); cv.height = e(main.videoHeight * s);
  const g = cv.getContext('2d', { alpha: false });
  const draw = () => {
    g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height); const k = Math.min(cv.width / main.videoWidth, cv.height / main.videoHeight), w = main.videoWidth * k, hh = main.videoHeight * k; g.drawImage(main, (cv.width - w) / 2, (cv.height - hh) / 2, w, hh);
    if (face && face.videoWidth) { const d = Math.min(cv.width, cv.height) * o.size, m = d * 0.15, x = o.pos.includes('l') ? m : cv.width - d - m, y = o.pos.includes('t') ? m : cv.height - d - m, a = Math.min(face.videoWidth, face.videoHeight); g.save(); g.beginPath(); g.arc(x + d / 2, y + d / 2, d / 2, 0, 7); g.clip(); g.drawImage(face, (face.videoWidth - a) / 2, (face.videoHeight - a) / 2, a, a, x, y, d, d); g.restore(); g.lineWidth = Math.max(2, d * 0.02); g.strokeStyle = '#fff'; g.beginPath(); g.arc(x + d / 2, y + d / 2, d / 2, 0, 7); g.stroke(); }
  };
  cv.hidden = false; $('#r-hint').hidden = true;
  if (o.countdown) for (let n = 3; n > 0; n--) { draw(); g.fillStyle = 'rgba(18,35,63,.55)'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#fff'; g.font = `700 ${cv.height * 0.3}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), cv.width / 2, cv.height / 2); await new Promise((q) => setTimeout(q, 900)); }

  const M = await media(), bitrate = defaultBitrate(cv.width, cv.height, o.fps, 0.9), F = await pickFormat(M, cv.width, cv.height, bitrate, o.fps), tg = await makeTarget(M, F.ext), out = new M.Output({ format: F.format, target: tg.target });
  const vs = new M.CanvasSource(cv, { codec: F.vc, bitrate, keyFrameInterval: 2, latencyMode: 'realtime' }); out.addVideoTrack(vs, { frameRate: o.fps });
  const sounds = r.streams.filter((x) => x.getAudioTracks().length); let as = null;
  if (sounds.length) {
    r.ac = new AudioContext({ sampleRate: 48000 }); await r.ac.resume(); const dest = r.ac.createMediaStreamDestination(), quiet = r.ac.createConstantSource(), z = r.ac.createGain(); z.gain.value = 0; quiet.connect(z).connect(dest); quiet.start(); // keeps the track running through silence
    sounds.forEach((x) => r.ac.createMediaStreamSource(new MediaStream(x.getAudioTracks())).connect(dest));
    as = new M.MediaStreamAudioTrackSource(dest.stream.getAudioTracks()[0], { codec: F.ac, bitrate: 128000 }); out.addAudioTrack(as); as.errorPromise.catch(fail);
  }
  await out.start(); Object.assign(r, { out, vs, as, tg, F, t0: performance.now(), gone: 0, paused: false, lastT: -1, busy: false, frames: 0 }); rec = r; r0 = null;
  r.now = () => ((r.paused ? r.pausedAt : performance.now()) - r.t0 - r.gone) / 1000;
  r.stopTick = ticker(o.fps, async () => {
    if (r.paused || r.ending) return; const t = r.now(); clock.textContent = fmtTime(t, false);
    if (r.busy || t - r.lastT < 0.5 / o.fps) return; r.busy = true; draw();
    try { r.job = vs.add(t, 1 / o.fps); r.lastT = t; r.frames++; await r.job; } catch (x) { if (!r.ending) { fail(x); end().catch(fail); } } r.busy = false;
  });
  r.streams[0].getVideoTracks()[0].addEventListener('ended', () => end().catch(fail)); // the browser's own "Stop sharing" button
  pauseB.disabled = stopB.disabled = false;
}
function togglePause() {
  const r = rec; if (!r) return;
  if (!r.paused) { r.pausedAt = performance.now(); r.paused = true; if (r.as) r.as.pause(); } else { r.gone += performance.now() - r.pausedAt; r.paused = false; if (r.as) r.as.resume(); }
  pauseB.textContent = r.paused ? T('Continue', 'อัดต่อ') : T('Pause', 'หยุดชั่วคราว');
}
async function end() {
  const r = rec; if (!r || r.ending) return; r.ending = true; stopB.disabled = pauseB.disabled = true; r.stopTick();
  try {
    await Promise.resolve(r.job).catch(() => {}); r.streams.forEach((s) => s.getTracks().forEach((t) => t.stop())); await r.out.finalize();
    const d = new Date(), z = (n) => String(n).padStart(2, '0'), f = await r.tg.file(`${T('recording', 'อัดหน้าจอ')}-${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}.${r.F.ext}`, r.F.type);
    resultCard(result, f, h('video', { src: URL.createObjectURL(f), controls: true, playsinline: true }), [[T('Edit in Video Studio', 'ตัดต่อใน Video Studio'), () => sendTo('video-studio', f)], [T('Create subtitles', 'สร้างคำบรรยาย'), () => sendTo('subtitle-maker', f)]]);
  } finally { cleanup(); cv.hidden = true; $('#r-hint').hidden = false; }
}
function drawSettings() {
  const cam = o.mode === 'both';
  settings.replaceChildren(
    field(T('Record', 'อัดอะไร'), select([['screen', T('Screen', 'หน้าจอ')], ['both', T('Screen and camera', 'หน้าจอพร้อมกล้อง')], ['cam', T('Camera only', 'กล้องอย่างเดียว')]], o.mode, (v) => { o.mode = v; drawSettings(); }, { id: 'r-mode' })),
    check(T('My voice (microphone)', 'เสียงพูด (ไมโครโฟน)'), o.mic, (v) => { o.mic = v; }, { id: 'r-mic' }), check(T('Computer sound', 'เสียงจากคอมพิวเตอร์'), o.sys, (v) => { o.sys = v; }),
    ...(cam ? [field(T('Camera place', 'ตำแหน่งกล้อง'), select([['br', T('Bottom right', 'ขวาล่าง')], ['bl', T('Bottom left', 'ซ้ายล่าง')], ['tr', T('Top right', 'ขวาบน')], ['tl', T('Top left', 'ซ้ายบน')]], o.pos, (v) => { o.pos = v; })), field(T('Camera size', 'ขนาดกล้อง'), select([[0.18, T('Small', 'เล็ก')], [0.24, T('Medium', 'กลาง')], [0.34, T('Large', 'ใหญ่')]], o.size, (v) => { o.size = +v; }))] : []),
    check(T('Count down 3, 2, 1', 'นับถอยหลัง 3, 2, 1'), o.countdown, (v) => { o.countdown = v; }, { id: 'r-count' }),
    h('p', { class: 'k-note' }, T('To record computer sound, tick "Share audio" in the window the browser opens. Close anything private before you start.', 'ถ้าต้องการเสียงจากคอมพิวเตอร์ ให้ติ๊ก "แชร์เสียง" ในหน้าต่างที่เบราว์เซอร์เปิดขึ้น และปิดข้อมูลส่วนตัวก่อนเริ่มอัด')));
}
drawSettings();
host.append(h('div', { class: 'k-cols' }, h('div', { class: 'k-stack' }, stage, h('div', { class: 'k-row' }, start, pauseB, stopB, clock)), settings), result);
warnLeave(() => !!rec); host.dataset.ready = '1'; window.__rec = () => rec;
if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then((x) => { const free = x.quota - x.usage; if (free < 2e9) settings.append(h('p', { class: 'k-note' }, T(`Space available for recordings: ${fmtBytes(free)}`, `พื้นที่ที่ใช้อัดได้: ${fmtBytes(free)}`))); }).catch(() => {});
