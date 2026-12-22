// Video Studio: join, trim, split, titles, subtitles, logo, music, export to MP4 at a chosen size.
import { T, $, h, btn, field, select, check, slider, toast, fail, progress, dropArea, pageDrop, sendTo, receive, onHide, onBrand, HOST, loadFont, fontSelect, getBrand, loadImg, imageFile, isImage, baseName, safeName, fmtTime, fmtBytes, resultCard, warnLeave, canvasBlob, toPhoto } from './appkit.js';
import { openMedia, renderVideo, paint, clipAt, clipLen, totalLen } from './vengine.js';
import { parseSubs } from './subs.js';

const host = $('#app');
const p = { w: 1920, h: 1080, fps: 30, clips: [], titles: [], logo: null, music: null, subs: [], subStyle: { font: 'Sarabun', size: 0.055, color: '#ffffff', box: false } };
const st = { sel: 0, t: 0, playing: false, dirty: false, shape: 'auto', res: 1080, q: '1', busy: false, sizeAsked: null };
let brand, musicEl = null;

const cv = h('canvas', { width: 960, height: 540, id: 'v-canvas', 'aria-label': T('Preview', 'ตัวอย่าง') }), ctx = cv.getContext('2d');
const seek = h('input', { type: 'range', class: 'v-seek', min: 0, max: 1, step: 0.01, value: 0, 'aria-label': T('Position', 'ตำแหน่ง'), oninput: (e) => { pause(); go(+e.target.value); } });
const clock = h('span', { class: 'st-muted', style: { fontVariantNumeric: 'tabular-nums', fontSize: '.88rem' } }, '0:00.0');
const strip = h('div', { class: 'v-strip', id: 'v-strip' });
const playBtn = btn(T('Play', 'เล่น'), () => (st.playing ? pause() : play()), 'st-primary', { id: 'v-play' });
const inspector = h('div', { class: 'k-stack' });
const result = h('div', { hidden: true, id: 'v-result', style: { marginTop: '1rem' } });
const work = h('div', { hidden: true });
let tab = 'clip';

const drop = dropArea(T('Drop videos and pictures here, or click to choose', 'ลากวิดีโอและรูปมาวางที่นี่ หรือคลิกเพื่อเลือก'), 'MP4, MOV, WebM, MKV · JPG, PNG, HEIC', 'video/*,image/*,.mkv,.mov,.heic,.heif', true, addFiles);

async function addFiles(files) {
  for (const f of files) {
    try {
      if (/\.(srt|vtt)$/i.test(f.name)) { p.subs = parseSubs(await f.text()); await loadFont(p.subStyle.font); toast(T(`${p.subs.length} subtitle lines added`, `เพิ่มคำบรรยาย ${p.subs.length} บรรทัดแล้ว`)); continue; }
      if (isImage(f)) { const g = await imageFile(f), img = await loadImg(URL.createObjectURL(g)); p.clips.push({ kind: 'image', file: g, img, in: 0, out: 4, vol: 0, fit: 'contain', fade: false, zoom: true }); } else {
        const m = await openMedia(f);
        if (!m.v) { if (m.a) setMusic(m); continue; }
        const el = h('video', { src: URL.createObjectURL(f), preload: 'auto', playsinline: true }); el.muted = false;
        el.addEventListener('seeked', () => { if (!st.playing) draw(); }); el.addEventListener('loadeddata', () => { thumbs(); draw(); });
        p.clips.push({ kind: 'video', file: f, m, el, in: 0, out: m.dur, vol: 1, fit: 'contain', fade: false });
      }
      st.dirty = true; st.sel = p.clips.length - 1;
    } catch (e) { fail(e); }
  }
  refresh();
}
function setMusic(m) {
  if (musicEl) musicEl.pause();
  musicEl = h('audio', { src: URL.createObjectURL(m.file), loop: true });
  p.music = { m, vol: p.music ? p.music.vol : 0.5, duck: true }; tab = 'music'; st.dirty = true; refresh();
}

function applyShape() {
  const first = p.clips.find((c) => c.kind === 'video') || p.clips[0]; if (!first) return;
  const iw = first.m ? first.m.w : first.img.naturalWidth, ih = first.m ? first.m.h : first.img.naturalHeight;
  const r = st.shape === 'auto' ? iw / ih : { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5 }[st.shape];
  const short = st.shape === 'auto' && first.m ? Math.min(st.res, Math.min(iw, ih)) : st.res, e = (n) => Math.round(n / 2) * 2;
  if (r >= 1) { p.h = e(short); p.w = e(short * r); } else { p.w = e(short); p.h = e(short / r); }
  const s = Math.min(1, 960 / Math.max(p.w, p.h)); cv.width = Math.round(p.w * s); cv.height = Math.round(p.h * s);
}
/** Draw the frame at the current time on the preview, at preview size. */
function draw() {
  const k = clipAt(p, st.t); if (!k) return;
  const c = k.c, view = { ...p, w: cv.width, h: cv.height };
  if (c.kind === 'image') paint(ctx, view, st.t, c.img, c.img.naturalWidth, c.img.naturalHeight);
  else paint(ctx, view, st.t, c.el.readyState >= 2 ? c.el : null, c.el.videoWidth, c.el.videoHeight);
  clock.textContent = `${fmtTime(st.t)} / ${fmtTime(totalLen(p))}`; seek.value = st.t;
}
function go(t) {
  st.t = Math.max(0, Math.min(t, Math.max(0, totalLen(p) - 0.02))); const k = clipAt(p, st.t); if (!k) return;
  if (k.c.kind === 'video') k.c.el.currentTime = k.c.in + k.local;
  if (k.i !== st.sel && !st.playing) { st.sel = k.i; [...strip.children].forEach((b, i) => b.classList.toggle('on', i === st.sel)); if (tab === 'clip') renderInspector(); }
  draw();
}
let raf, last;
function play() {
  if (!p.clips.length) return;
  if (st.t >= totalLen(p) - 0.05) go(0);
  st.playing = true; playBtn.textContent = T('Pause', 'หยุดชั่วคราว'); last = performance.now(); let cur = -1;
  if (musicEl) { musicEl.volume = p.music.vol; musicEl.currentTime = st.t % p.music.m.dur; musicEl.play().catch(() => {}); }
  const tick = (now) => {
    if (!st.playing) return;
    const k = clipAt(p, st.t), c = k.c;
    if (k.i !== cur) { p.clips.forEach((x) => x.el && x.el.pause()); cur = k.i; if (c.el) { c.el.currentTime = c.in + k.local; c.el.volume = Math.min(1, c.vol); c.el.play().catch(() => {}); } }
    if (c.el && !c.el.seeking && c.el.readyState >= 2 && !c.el.paused) st.t = k.start + Math.max(0, Math.min(clipLen(c), c.el.currentTime - c.in)); else if (!c.el || c.el.ended) st.t += (now - last) / 1000;
    if (c.el && c.el.currentTime >= c.out - 0.03) st.t = k.start + clipLen(c) + 0.001;
    last = now; if (st.t >= totalLen(p)) { pause(); go(0); return; }
    draw(); raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}
function pause() { st.playing = false; cancelAnimationFrame(raf); playBtn.textContent = T('Play', 'เล่น'); p.clips.forEach((c) => c.el && c.el.pause()); if (musicEl) musicEl.pause(); }

function thumbs() {
  [...strip.children].forEach((b, i) => { const c = p.clips[i], t = $('canvas', b); if (!c || !t) return; const s = c.kind === 'image' ? c.img : c.el, w = s.naturalWidth || s.videoWidth, hh = s.naturalHeight || s.videoHeight; if (!w || (c.el && c.el.readyState < 2)) return; const k = Math.max(120 / w, 62 / hh); t.getContext('2d').drawImage(s, (120 - w * k) / 2, (62 - hh * k) / 2, w * k, hh * k); });
}
function refresh() {
  const any = p.clips.length > 0; work.hidden = !any; if (!any) { result.hidden = true; if (p.music) toast(T('Music added. Now add a video or pictures.', 'เพิ่มเพลงแล้ว เลือกวิดีโอหรือรูปต่อได้เลย')); return; }
  st.sel = Math.min(st.sel, p.clips.length - 1); applyShape();
  strip.replaceChildren(...p.clips.map((c, i) => h('button', { type: 'button', class: `v-clip ${i === st.sel ? 'on' : ''}`, onclick: () => { st.sel = i; tab = 'clip'; pause(); go(p.clips.slice(0, i).reduce((n, x) => n + clipLen(x), 0) + 0.01); refresh(); } }, h('canvas', { width: 120, height: 62 }), h('span', {}, `${i + 1}. ${c.file.name}`), h('span', { class: 'st-muted' }, fmtTime(clipLen(c))))));
  seek.max = totalLen(p); st.t = Math.min(st.t, totalLen(p) - 0.02); thumbs(); renderInspector(); draw();
}
function cut() {
  const k = clipAt(p, st.t); if (!k || k.local < 0.1 || clipLen(k.c) - k.local < 0.1) return toast(T('Move the position to where you want to split.', 'เลื่อนไปยังจุดที่ต้องการแบ่งก่อน'), true);
  const c = k.c, b = { ...c, in: c.in + k.local }; if (c.el) { b.el = c.el.cloneNode(); b.el.addEventListener('seeked', () => { if (!st.playing) draw(); }); b.el.addEventListener('loadeddata', () => { b.el.currentTime = b.in; thumbs(); }); }
  c.out = c.in + k.local; p.clips.splice(k.i + 1, 0, b); st.sel = k.i + 1; st.dirty = true; refresh();
}
const num = (v, on, attrs = {}) => h('input', { class: 'st-input', type: 'number', step: 0.1, min: 0, value: (+v).toFixed(1), onchange: (e) => on(+e.target.value || 0), ...attrs });
const color = (v, on) => h('input', { type: 'color', value: v, class: 'k-sw', oninput: (e) => on(e.target.value) });

function renderInspector() {
  const tabs = [['clip', T('Clip', 'คลิป')], ['title', T('Titles', 'ข้อความ')], ['subs', T('Subtitles', 'คำบรรยาย')], ['music', T('Music & logo', 'เพลงและโลโก้')], ['export', T('Export', 'ส่งออก')]];
  const body = { clip: clipTab, title: titleTab, subs: subsTab, music: musicTab, export: exportTab }[tab]();
  inspector.replaceChildren(h('div', { class: 'k-tabs', role: 'tablist' }, tabs.map(([id, l]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === tab), id: `v-tab-${id}`, onclick: () => { tab = id; renderInspector(); } }, l))), ...body.filter(Boolean));
}
function clipTab() {
  const c = p.clips[st.sel]; if (!c) return [];
  const upd = () => { st.dirty = true; refresh(); }, max = c.m ? c.m.dur : 600;
  const move = (d) => { const j = st.sel + d; if (j < 0 || j >= p.clips.length) return; [p.clips[st.sel], p.clips[j]] = [p.clips[j], p.clips[st.sel]]; st.sel = j; upd(); };
  return [
    h('div', { class: 'd-two' }, c.kind === 'video' ? [field(T('Start (seconds)', 'เริ่มที่ (วินาที)'), num(c.in, (v) => { c.in = Math.max(0, Math.min(v, c.out - 0.1)); upd(); }, { id: 'v-in' })), field(T('End (seconds)', 'จบที่ (วินาที)'), num(c.out, (v) => { c.out = Math.min(max, Math.max(v, c.in + 0.1)); upd(); }, { id: 'v-out' }))] : field(T('Show for (seconds)', 'แสดงนาน (วินาที)'), num(c.out, (v) => { c.out = Math.max(0.3, Math.min(600, v)); upd(); }))),
    c.kind === 'video' && h('div', { class: 'k-row' }, btn(T('Start here', 'เริ่มตรงนี้'), () => { const k = clipAt(p, st.t); if (k.c === c && clipLen(c) - k.local > 0.1) { c.in += k.local; st.t = k.start; upd(); } }, 'st-sm'), btn(T('End here', 'จบตรงนี้'), () => { const k = clipAt(p, st.t); if (k.c === c && k.local > 0.1) { c.out = c.in + k.local; upd(); } }, 'st-sm')),
    c.m && c.m.a && slider(T('Sound', 'ระดับเสียง'), 0, 2, 0.05, c.vol, (v) => { c.vol = v; c.el.volume = Math.min(1, v); st.dirty = true; }, (v) => `${Math.round(v * 100)}%`),
    field(T('Fit', 'การจัดเต็มจอ'), select([['contain', T('Show everything', 'เห็นครบทั้งภาพ')], ['cover', T('Fill the frame (crops edges)', 'เต็มจอ (ตัดขอบ)')]], c.fit, (v) => { c.fit = v; st.dirty = true; draw(); })),
    check(T('Fade in and out', 'ค่อย ๆ เข้าและออก'), c.fade, (v) => { c.fade = v; st.dirty = true; draw(); }),
    c.kind === 'image' && check(T('Slow zoom', 'ซูมช้า ๆ'), c.zoom, (v) => { c.zoom = v; st.dirty = true; draw(); }),
    h('div', { class: 'k-row' }, btn('←', () => move(-1), 'st-sm', { 'aria-label': T('Move earlier', 'เลื่อนไปก่อน') }), btn('→', () => move(1), 'st-sm', { 'aria-label': T('Move later', 'เลื่อนไปหลัง') }), btn(T('Duplicate', 'ทำซ้ำ'), () => { const b = { ...c }; if (c.el) { b.el = c.el.cloneNode(); b.el.addEventListener('seeked', () => { if (!st.playing) draw(); }); } p.clips.splice(st.sel + 1, 0, b); upd(); }, 'st-sm'), btn(T('Delete', 'ลบ'), () => { p.clips.splice(st.sel, 1); upd(); }, 'st-sm st-danger')),
  ];
}
function titleTab() {
  const add = (pos, text) => { p.titles.push({ text, start: +st.t.toFixed(1), end: +Math.min(totalLen(p), st.t + 4).toFixed(1), pos, size: pos === 'lower' ? 0.055 : 0.09, font: brand.heading, color: '#ffffff', box: pos === 'lower', boxColor: brand.colors[0] }); st.dirty = true; loadFont(brand.heading).then(() => { renderInspector(); draw(); }); };
  return [
    h('div', { class: 'k-row' }, btn(T('+ Big title', '+ หัวเรื่องใหญ่'), () => add('middle', T('Your title', 'หัวเรื่อง')), 'st-sm', { id: 'v-addtitle' }), btn(T('+ Name bar', '+ แถบชื่อ'), () => add('lower', T('Name\nPosition', 'ชื่อ นามสกุล\nตำแหน่ง')), 'st-sm')),
    ...p.titles.map((o, i) => h('div', { class: 'v-item' },
      h('textarea', { class: 'st-input', rows: 2, 'aria-label': T('Text', 'ข้อความ'), value: o.text, oninput: (e) => { o.text = e.target.value; draw(); } }),
      h('div', { class: 'd-two' }, field(T('From', 'เริ่ม'), num(o.start, (v) => { o.start = v; draw(); })), field(T('To', 'ถึง'), num(o.end, (v) => { o.end = v; draw(); }))),
      fontSelect(o.font, (v) => { o.font = v; loadFont(v).then(draw); }, { 'aria-label': T('Font', 'ฟอนต์') }),
      select([['top', T('Top', 'บน')], ['middle', T('Middle', 'กลาง')], ['bottom', T('Bottom', 'ล่าง')], ['lower', T('Lower left', 'ล่างซ้าย')]], o.pos, (v) => { o.pos = v; draw(); }, { 'aria-label': T('Place', 'ตำแหน่ง') }),
      slider(T('Size', 'ขนาด'), 0.03, 0.2, 0.005, o.size, (v) => { o.size = v; draw(); }, (v) => Math.round(v * 100)),
      h('div', { class: 'k-chips' }, color(o.color, (v) => { o.color = v; draw(); }), check(T('Background', 'พื้นหลัง'), o.box, (v) => { o.box = v; draw(); }), color(o.boxColor, (v) => { o.boxColor = v; draw(); }), h('span', { class: 'k-grow' }), btn(T('Delete', 'ลบ'), () => { p.titles.splice(i, 1); renderInspector(); draw(); }, 'st-sm st-danger')))),
  ];
}
function subsTab() {
  const s = p.subStyle, inp = h('input', { type: 'file', accept: '.srt,.vtt', hidden: true, id: 'v-srt', onchange: (e) => { if (e.target.files[0]) addFiles([e.target.files[0]]).then(renderInspector); } });
  return [
    h('p', { class: 'k-note' }, p.subs.length ? T(`${p.subs.length} subtitle lines. They become part of the picture when you export.`, `คำบรรยาย ${p.subs.length} บรรทัด จะฝังลงในภาพเมื่อส่งออก`) : T('Add a subtitle file (SRT or VTT), or create one from the speech in this clip.', 'เพิ่มไฟล์คำบรรยาย (SRT หรือ VTT) หรือสร้างจากเสียงพูดในคลิปนี้')),
    inp, h('div', { class: 'k-row' }, btn(T('Open subtitle file', 'เปิดไฟล์คำบรรยาย'), () => inp.click(), 'st-sm'), p.subs.length ? btn(T('Remove', 'เอาออก'), () => { p.subs = []; renderInspector(); draw(); }, 'st-sm st-danger') : btn(T('Create from speech', 'สร้างจากเสียงพูด'), () => { const c = p.clips[st.sel]; if (!c || !c.m) return toast(T('Choose a video clip first.', 'เลือกคลิปวิดีโอก่อน'), true); if (!HOST) st.dirty = false; sendTo('subtitle-maker', c.file).catch(fail); }, 'st-sm')),
    fontSelect(s.font, (v) => { s.font = v; loadFont(v).then(draw); }, { 'aria-label': T('Font', 'ฟอนต์') }),
    slider(T('Size', 'ขนาด'), 0.03, 0.1, 0.005, s.size, (v) => { s.size = v; draw(); }, (v) => Math.round(v * 1000) / 10),
    check(T('Dark box behind the text', 'พื้นหลังเข้มใต้ข้อความ'), s.box, (v) => { s.box = v; draw(); }), color(s.color, (v) => { s.color = v; draw(); }),
  ];
}
function musicTab() {
  const inp = h('input', { type: 'file', accept: 'audio/*,video/*', hidden: true, id: 'v-music', onchange: async (e) => { try { const m = await openMedia(e.target.files[0]); if (!m.a) throw new Error(T('That file has no sound.', 'ไฟล์นี้ไม่มีเสียง')); setMusic(m); } catch (x) { fail(x); } } });
  const lg = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async (e) => { try { p.logo = { img: await loadImg(URL.createObjectURL(e.target.files[0])), pos: 'tr', size: 0.14 }; renderInspector(); draw(); } catch (x) { fail(x); } } });
  return [
    h('h2', {}, T('Music', 'เพลงประกอบ')), inp,
    p.music ? [h('p', { class: 'k-note' }, p.music.m.file.name), slider(T('Music volume', 'ระดับเสียงเพลง'), 0, 1, 0.05, p.music.vol, (v) => { p.music.vol = v; if (musicEl) musicEl.volume = v; }, (v) => `${Math.round(v * 100)}%`), check(T('Lower the music when a clip has sound', 'ลดเสียงเพลงเมื่อคลิปมีเสียง'), p.music.duck, (v) => { p.music.duck = v; }), btn(T('Remove music', 'เอาเพลงออก'), () => { if (musicEl) musicEl.pause(); musicEl = null; p.music = null; renderInspector(); }, 'st-sm st-danger')] : btn(T('Choose music', 'เลือกเพลง'), () => inp.click(), 'st-sm'),
    h('p', { class: 'k-note' }, T('Only use music you have the right to use.', 'ใช้เฉพาะเพลงที่คุณมีสิทธิ์ใช้')),
    h('h2', {}, T('Logo', 'โลโก้')), lg,
    h('div', { class: 'k-row' }, brand.logos.map((l) => btn(l.name, async () => { p.logo = { img: await loadImg(l.src), pos: 'tr', size: 0.14 }; renderInspector(); draw(); }, 'st-sm')), btn(T('Choose a picture', 'เลือกรูป'), () => lg.click(), 'st-sm')),
    p.logo && [select([['tr', T('Top right', 'ขวาบน')], ['tl', T('Top left', 'ซ้ายบน')], ['br', T('Bottom right', 'ขวาล่าง')], ['bl', T('Bottom left', 'ซ้ายล่าง')]], p.logo.pos, (v) => { p.logo.pos = v; draw(); }, { 'aria-label': T('Place', 'ตำแหน่ง') }), slider(T('Size', 'ขนาด'), 0.05, 0.4, 0.01, p.logo.size, (v) => { p.logo.size = v; draw(); }, (v) => Math.round(v * 100)), btn(T('Remove logo', 'เอาโลโก้ออก'), () => { p.logo = null; renderInspector(); draw(); }, 'st-sm st-danger')],
  ].flat();
}
function exportTab() {
  const mb = h('input', { class: 'st-input', type: 'number', min: 1, max: 4000, step: 1, id: 'v-mb', placeholder: T('No limit', 'ไม่จำกัด'), value: st.mb || '', oninput: (e) => { st.mb = +e.target.value || 0; } });
  return [
    field(T('Shape', 'สัดส่วน'), select([['auto', T('Same as the first clip', 'เท่าคลิปแรก')], ['16:9', T('Wide 16:9 (YouTube, meeting room)', 'แนวนอน 16:9 (YouTube, ห้องประชุม)')], ['9:16', T('Tall 9:16 (Reels, TikTok, Shorts)', 'แนวตั้ง 9:16 (Reels, TikTok, Shorts)')], ['1:1', T('Square 1:1', 'จัตุรัส 1:1')], ['4:5', '4:5 (Facebook, Instagram)']], st.shape, (v) => { st.shape = v; applyShape(); draw(); }, { id: 'v-shape' })),
    field(T('Sharpness', 'ความคมชัด'), select([[2160, '4K'], [1080, 'Full HD 1080p'], [720, 'HD 720p'], [480, '480p']], st.res, (v) => { st.res = +v; applyShape(); draw(); }, { id: 'v-res' })),
    field(T('Quality', 'คุณภาพ'), select([['1.6', T('High', 'สูง')], ['1', T('Normal', 'ปกติ')], ['0.5', T('Small file', 'ไฟล์เล็ก')]], st.q, (v) => { st.q = v; })),
    field(T('Keep under (MB)', 'ไม่เกิน (MB)'), mb),
    btn(T('Create video', 'สร้างวิดีโอ'), exportVideo, 'st-primary', { id: 'v-export' }),
    btn(T('Save this frame as a picture', 'บันทึกเฟรมนี้เป็นรูป'), frame, 'st-sm'),
    h('p', { class: 'k-note' }, T('Keep this tab open while the video is being made.', 'เปิดแท็บนี้ไว้ระหว่างสร้างวิดีโอ')),
  ];
}
async function frame() {
  try { const c = clipAt(p, st.t).c, s = c.el || c.img, o = h('canvas', { width: p.w, height: p.h }); paint(o.getContext('2d'), p, st.t, s, s.videoWidth || s.naturalWidth, s.videoHeight || s.naturalHeight); const f = new File([await canvasBlob(o, 'image/png')], `${safeName(baseName(c.file.name))}-${st.t.toFixed(1)}s.png`, { type: 'image/png' }); resultCard(result, f, h('img', { src: URL.createObjectURL(f), alt: '' }), [[T('Open in Photo Studio', 'เปิดใน Photo Studio'), () => toPhoto(f)]]); } catch (e) { fail(e); }
}
async function exportVideo() {
  pause(); const pr = progress(T('Making the video…', 'กำลังสร้างวิดีโอ…')), t0 = Date.now();
  try {
    await Promise.all([...new Set([...p.titles.map((o) => o.font), ...(p.subs.length ? [p.subStyle.font] : [])])].map((f) => loadFont(f)));
    const f = await renderVideo(p, { name: safeName(baseName(p.clips[0].file.name)) + T('-edited', '-ตัดต่อ'), quality: +st.q, targetMB: st.mb, signal: pr.signal, onprogress: (x) => pr.set(x, `${Math.round(x * 100)}%${x > 0.05 ? T(` · about ${fmtTime((Date.now() - t0) / 1000 / x * (1 - x), false)} left`, ` · เหลือประมาณ ${fmtTime((Date.now() - t0) / 1000 / x * (1 - x), false)} นาที`) : ''}`) });
    resultCard(result, f, h('video', { src: URL.createObjectURL(f), controls: true, playsinline: true }));
    st.dirty = false; if (st.mb && f.size > st.mb * 1e6) toast(T(`The result is ${fmtBytes(f.size)}, over the size you asked for. Try 720p or 480p.`, `ไฟล์ได้ ${fmtBytes(f.size)} เกินขนาดที่ตั้งไว้ ลองเลือก 720p หรือ 480p`), true);
  } catch (e) { fail(e); } finally { pr.close(); }
}

(async () => {
  brand = await getBrand(); loadFont(brand.heading).catch(() => {});
  work.append(h('div', { class: 'k-cols', style: { marginTop: '1rem' } },
    h('div', { class: 'k-stack' }, h('div', { class: 'k-stage' }, cv), seek, h('div', { class: 'k-row' }, playBtn, btn(T('Split here', 'แบ่งตรงนี้'), cut, '', { id: 'v-split' }), clock, h('span', { class: 'k-grow' }), btn(T('Export', 'ส่งออก'), () => { tab = 'export'; renderInspector(); }, 'st-primary')), strip),
    h('div', { class: 'st-card st-edge' }, inspector)));
  host.append(drop, work, result); pageDrop(addFiles); warnLeave(() => st.dirty);
  addEventListener('keydown', (e) => { if (/INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName) || !p.clips.length) return; if (e.key === ' ') { e.preventDefault(); st.playing ? pause() : play(); } else if (e.key === 'ArrowLeft') go(st.t - 0.1); else if (e.key === 'ArrowRight') go(st.t + 0.1); else if (e.key === 's') cut(); });
  onHide(() => st.playing && pause()); onBrand(async () => { brand = await getBrand(); loadFont(brand.heading).catch(() => {}); });
  await receive('video-studio', async (s) => {
    if (!s.extra.subs) return addFiles([s.file]);
    await loadFont(p.subStyle.font); tab = 'subs';
    // the video is still on the timeline (all-in-one studio): place the lines on it instead of adding it again
    const i = p.clips.findIndex((c) => c.kind === 'video' && c.file.name === s.file.name && c.file.size === s.file.size);
    if (i < 0) { p.subs = s.extra.subs; return addFiles([s.file]); }
    const c = p.clips[i], at = p.clips.slice(0, i).reduce((n, x) => n + clipLen(x), 0);
    p.subs = s.extra.subs.filter((x) => x.end > c.in && x.start < c.out).map((x) => ({ ...x, start: at + Math.max(0, x.start - c.in), end: at + Math.min(c.out, x.end) - c.in }));
    st.dirty = true; refresh(); return null;
  });
  window.__video = { p, st, go, addFiles }; host.dataset.ready = '1';
})();
