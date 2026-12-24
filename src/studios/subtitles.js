// Subtitle maker: speech in a video or recording becomes timed Thai or English text on this device.
import { T, $, h, btn, field, select, toast, fail, progress, dropArea, pageDrop, sendTo, receive, HOST, download, baseName, safeName, fmtTime, warnLeave } from './appkit.js';
import { openMedia, readPcm } from './vengine.js';
import { parseSubs, toSrt, toVtt, toTxt, splitLong, dropLoops } from './subs.js';

const host = $('#app');
const st = { m: null, file: null, segs: [], lang: T('english', 'thai'), task: 'transcribe', model: 'better', dirty: false };
const list = h('div', { class: 's-list', id: 's-list' }), work = h('div', { hidden: true }), player = h('div', { class: 'k-stage' });
let el = null, worker = null;
const clone = () => st.segs.map((s) => ({ start: s.start, end: s.end, text: s.text }));

async function open(files) {
  for (const f of files) {
    try {
      if (/\.(srt|vtt)$/i.test(f.name)) { st.segs = parseSubs(await f.text()); render(); continue; }
      const m = await openMedia(f); if (!m.a) throw new Error(T('That file has no sound.', 'ไฟล์นี้ไม่มีเสียง'));
      st.m = m; st.file = f; st.segs = []; st.dirty = false;
      el = h(m.v ? 'video' : 'audio', { src: URL.createObjectURL(f), controls: true, playsinline: true }); el.addEventListener('timeupdate', mark); player.replaceChildren(el);
      name.textContent = `${f.name} · ${fmtTime(m.dur)}`; work.hidden = false; render();
    } catch (e) { fail(e); }
  }
}
const mono16 = async (pr) => {
  const buf = await readPcm(st.m.a, 0, st.m.dur, (x) => pr.set(x * 0.1, T('Reading the sound…', 'กำลังอ่านเสียง…')));
  const oc = new OfflineAudioContext(1, Math.ceil(buf.duration * 16000), 16000), s = oc.createBufferSource(); s.buffer = buf; s.connect(oc.destination); s.start();
  return (await oc.startRendering()).getChannelData(0);
};
async function run() {
  if (!st.m) return; const pr = progress(T('Turning speech into text…', 'กำลังแปลงเสียงเป็นข้อความ…'));
  try {
    const audio = await mono16(pr); worker = worker || new Worker('/assets/js/speech-worker.js?v=2', { type: 'module' });
    const segs = await new Promise((res, rej) => {
      pr.signal.addEventListener('abort', () => { worker.terminate(); worker = null; rej(new DOMException(T('Stopped', 'หยุดแล้ว'), 'AbortError')); });
      worker.onerror = (e) => { worker = null; rej(new Error(T('The speech model could not be started. Check the internet connection and try again.', 'เริ่มโมเดลเสียงไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่') + (e.message ? ` (${e.message})` : ''))); };
      const got = [];
      worker.onmessage = ({ data: d }) => {
        if (d.type === 'load') pr.set(0.1 + 0.3 * (d.loaded / d.total), T(`Getting the speech model (first time only): ${Math.round(d.loaded / 1e6)} of ${Math.round(d.total / 1e6)} MB`, `กำลังโหลดโมเดลเสียง (เฉพาะครั้งแรก): ${Math.round(d.loaded / 1e6)} จาก ${Math.round(d.total / 1e6)} MB`));
        else if (d.type === 'start') pr.set(0.4, T('Listening…', 'กำลังฟัง…'));
        else if (d.type === 'part') { got.push(...d.segs); st.segs = splitLong(dropLoops(got)); render(); } else if (d.type === 'progress') pr.set(0.4 + 0.6 * d.done, T(`Listening… ${Math.round(d.done * 100)}%`, `กำลังฟัง… ${Math.round(d.done * 100)}%`));
        else if (d.type === 'done') res(d.segs);
        else if (d.type === 'error') rej(new Error(d.message === 'needs-gpu' ? T('"Most accurate" needs a computer with a recent graphics chip and Chrome or Edge. Choose "Better" instead.', 'ตัวเลือก "แม่นที่สุด" ต้องใช้คอมพิวเตอร์ที่มีชิปกราฟิกรุ่นใหม่และ Chrome หรือ Edge กรุณาเลือก "ดีขึ้น" แทน') : /fetch|network|load/i.test(d.message) ? T('The speech model could not be downloaded. The office network may be blocking huggingface.co.', 'ดาวน์โหลดโมเดลเสียงไม่ได้ เครือข่ายของสำนักงานอาจปิดกั้น huggingface.co') : d.message));
      };
      worker.postMessage({ audio, model: st.model, language: st.lang, task: st.task }, [audio.buffer]);
    });
    st.segs = splitLong(dropLoops(segs)); st.dirty = true; render();
    toast(st.segs.length ? T(`${st.segs.length} lines. Please read them through: names and numbers need checking.`, `ได้ ${st.segs.length} บรรทัด กรุณาอ่านตรวจทาน โดยเฉพาะชื่อและตัวเลข`) : T('No speech was found.', 'ไม่พบเสียงพูด'), !st.segs.length);
  } catch (e) { fail(e); } finally { pr.close(); }
}
const parseT = (v) => { const x = v.split(':').map(Number); return x.some(Number.isNaN) ? null : x.reduce((n, y) => n * 60 + y, 0); };
function mark() { [...list.children].forEach((r, i) => { const s = st.segs[i]; r.classList.toggle('on', !!s && el.currentTime >= s.start && el.currentTime < s.end); }); }
function render() {
  count.textContent = T(`${st.segs.length} lines`, `${st.segs.length} บรรทัด`); out.hidden = !st.segs.length;
  list.replaceChildren(...st.segs.map((s, i) => h('div', { class: 's-row' },
    ...['start', 'end'].map((k) => h('input', { value: fmtTime(s[k]), 'aria-label': k === 'start' ? T('From', 'เริ่ม') : T('To', 'ถึง'), onfocus: () => { if (el) el.currentTime = s.start + 0.01; }, onchange: (e) => { const v = parseT(e.target.value); if (v != null) s[k] = v; e.target.value = fmtTime(s[k]); st.dirty = true; } })),
    h('textarea', { rows: 1, 'aria-label': T('Text', 'ข้อความ'), value: s.text, onfocus: () => { if (el && el.paused) el.currentTime = s.start + 0.01; }, oninput: (e) => { s.text = e.target.value; st.dirty = true; } }),
    h('div', { class: 'k-row' }, btn('▶', () => { if (el) { el.currentTime = s.start; el.play(); } }, 'st-sm', { 'aria-label': T('Play from here', 'เล่นจากตรงนี้') }), btn('+', () => { st.segs.splice(i + 1, 0, { start: s.end, end: s.end + 2, text: '' }); render(); }, 'st-sm', { 'aria-label': T('Add a line after', 'เพิ่มบรรทัดต่อท้าย') }), btn('×', () => { st.segs.splice(i, 1); render(); }, 'st-sm st-danger', { 'aria-label': T('Delete line', 'ลบบรรทัด') })))));
}
const save = (fn, ext) => { download(new Blob([(ext === 'srt' ? '\uFEFF' : '') + fn(clone())], { type: 'text/plain;charset=utf-8' }), `${safeName(baseName(st.file ? st.file.name : 'subtitles'))}.${ext}`); st.dirty = false; };

const name = h('p', { class: 'k-note' }), count = h('strong', {}, ''), out = h('div', { class: 'k-row', hidden: true },
  btn('SRT', () => save(toSrt, 'srt'), 'st-primary', { id: 's-srt' }), btn('VTT', () => save(toVtt, 'vtt')), btn(T('Plain text', 'ข้อความล้วน'), () => save(toTxt, 'txt')),
  btn(T('Put on the video', 'ใส่ลงในวิดีโอ'), () => { if (!st.m || !st.m.v) return toast(T('This file has no picture. Add the SRT file to a video in Video Studio.', 'ไฟล์นี้ไม่มีภาพ นำไฟล์ SRT ไปใส่กับวิดีโอใน Video Studio ได้'), true); if (!HOST) st.dirty = false; sendTo('video-studio', st.file, { subs: clone() }).catch(fail); }, '', { id: 's-video' }));
work.append(h('div', { class: 'k-cols', style: { marginTop: '1rem' } },
  h('div', { class: 'k-stack' }, player, name, h('div', { class: 'k-row' }, count, h('span', { class: 'k-grow' }), out), list),
  h('div', { class: 'st-card st-edge k-stack' },
    field(T('Language spoken', 'ภาษาที่พูด'), select([['thai', 'ไทย'], ['english', 'English'], ['chinese', '中文'], ['japanese', '日本語'], ['burmese', 'မြန်မာ'], ['khmer', 'ខ្មែរ'], ['lao', 'ລາວ']], st.lang, (v) => { st.lang = v; }, { id: 's-lang' })),
    field(T('Write in', 'เขียนเป็น'), select([['transcribe', T('The same language', 'ภาษาเดียวกับที่พูด')], ['translate', T('English (translate)', 'ภาษาอังกฤษ (แปล)')]], st.task, (v) => { st.task = v; })),
    field(T('Accuracy', 'ความแม่นยำ'), select([['quick', T('Quick (80 MB, clear English)', 'เร็ว (80 MB เหมาะกับอังกฤษที่ชัด)')], ['better', T('Better (250 MB)', 'ดีขึ้น (250 MB)')], ['best', T('Most accurate (560 MB, best for Thai, needs a graphics chip)', 'แม่นที่สุด (560 MB ดีที่สุดสำหรับภาษาไทย ต้องมีชิปกราฟิก)')]], st.model, (v) => { st.model = v; }, { id: 's-model' })),
    btn(T('Create subtitles', 'สร้างคำบรรยาย'), run, 'st-primary', { id: 's-run' }),
    h('p', { class: 'k-note' }, T('The model is downloaded once and kept in this browser. Your recording is not sent anywhere.', 'โมเดลจะดาวน์โหลดครั้งเดียวและเก็บไว้ในเบราว์เซอร์นี้ ไฟล์เสียงของคุณไม่ถูกส่งไปที่ใด')))));
host.append(dropArea(T('Drop a video or recording here, or click to choose', 'ลากวิดีโอหรือไฟล์เสียงมาวางที่นี่ หรือคลิกเพื่อเลือก'), 'MP4, MOV, WebM, MP3, M4A, WAV · SRT, VTT', 'video/*,audio/*,.srt,.vtt,.mkv', false, open), work);
pageDrop(open); warnLeave(() => st.dirty);
(async () => { if (navigator.gpu && T(0, 1)) { const a = await navigator.gpu.requestAdapter().catch(() => null); if (a && a.features.has('shader-f16')) { st.model = 'best'; $('#s-model').value = 'best'; } } await receive('subtitle-maker', (s) => open([s.file])); window.__subs = { st, render }; host.dataset.ready = '1'; })();
