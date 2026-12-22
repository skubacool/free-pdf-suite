// The all-in-one Creative Studio (/studio/): design, video and sound tools around one file list.
// Each tool is its normal page in a frame of this same site, so switching tools keeps the work in
// all of them. Files opened or made in one tool are offered to the others. Nothing is uploaded.
import { T, $, $$, h, btn, toast, fail, dialog, dropArea, pageDrop, appUrl, download, fmtBytes } from './appkit.js';

const V = 'video', A = 'audio', I = 'image';
// slug: name, short text, icon, group, kinds of file it can work on, what a new file does to work already there
const TOOLS = {
  'design-studio': { n: 'Design Studio', d: T('Posters, notices, posts, name cards', 'โปสเตอร์ ประกาศ โพสต์ นามบัตร'), i: '🎨', g: 0, k: [I], add: true, ask: true },
  'animation-maker': { n: T('Animation Maker', 'แบนเนอร์เคลื่อนไหว'), d: T('Moving banners, MP4 or GIF', 'แบนเนอร์เคลื่อนไหว MP4 หรือ GIF'), i: '✨', g: 0, k: [I], add: true, ask: true },
  'image-to-vector': { n: T('Picture to Vector', 'แปลงรูปเป็นเวกเตอร์'), d: T('Make a logo sharp at any size', 'ทำโลโก้ให้คมชัดทุกขนาด'), i: '✒️', g: 0, k: [I] },
  'photo-developer': { n: 'Photo Developer', d: T('Many photos at once, photo report', 'ปรับหลายรูปพร้อมกัน ทำรายงานรูปภาพ'), i: '📷', g: 0, k: [I], add: true },
  'brand-kit': { n: T('Brand Kit', 'ชุดแบรนด์'), d: T('Company logo, colours and fonts', 'โลโก้ สี และฟอนต์ของบริษัท'), i: '🏷️', g: 0, k: [] },
  'video-studio': { n: 'Video Studio', d: T('Cut, join, titles, music', 'ตัด ต่อ ใส่ข้อความและเพลง'), i: '🎬', g: 1, k: [V, A, I], add: true },
  'audio-studio': { n: 'Audio Studio', d: T('Remove noise, cut, save MP3', 'ลดเสียงรบกวน ตัด บันทึก MP3'), i: '🎧', g: 1, k: [A, V] },
  'screen-recorder': { n: T('Screen Recorder', 'บันทึกหน้าจอ'), d: T('Screen, camera and voice', 'หน้าจอ กล้อง และเสียงพูด'), i: '⏺️', g: 1, k: [] },
  'subtitle-maker': { n: T('Subtitles from Speech', 'สร้างคำบรรยายจากเสียง'), d: T('Turn speech into text', 'แปลงเสียงพูดเป็นข้อความ'), i: '💬', g: 1, k: [V, A] },
};
const GROUPS = [T('Design', 'ออกแบบ'), T('Video and sound', 'วิดีโอและเสียง')];
const kindOf = (f) => (/^video\//.test(f.type) || /\.(mp4|mov|webm|mkv|m4v|avi)$/i.test(f.name) ? V : /^audio\//.test(f.type) || /\.(mp3|m4a|wav|ogg|aac|flac)$/i.test(f.name) ? A : /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif|svg)$/i.test(f.name) ? I : '');
const ICON = { [V]: '🎞️', [A]: '🎵', [I]: '🖼️' };

const app = $('#hub'), rail = $('#hub-rail'), start = $('#hub-start'), stage = $('#hub-stage');
const files = []; // newest first: { id, file, kind, from }
const handed = {}; // slug -> a file on its way to that tool
const frames = {}; // slug -> { el, ready, got: Set of file ids it was given }
const MAX = 100;
let cur = null, active = null, seq = 0;
const current = () => files.find((x) => x.id === cur) || null;
const fits = (slug, it) => !!it && TOOLS[slug].k.includes(it.kind);

// ---- the file list ----
function addFile(f, from, made = false) {
  const kind = kindOf(f); if (!kind) return null;
  let it = files.find((x) => x.file.name === f.name && x.file.size === f.size);
  if (!it) {
    it = { id: ++seq, file: new File([f], f.name || 'file', { type: f.type }), kind, from, made };
    files.unshift(it); while (files.length > MAX) files.pop();
  }
  cur = it.id; if (from && frames[from]) frames[from].got.add(it.id);
  render(); return it;
}
function removeFile(id) { const i = files.findIndex((x) => x.id === id); if (i >= 0) files.splice(i, 1); if (cur === id) cur = files[0] ? files[0].id : null; render(); }

// ---- tools ----
const doc = (slug) => { try { return frames[slug].el.contentDocument; } catch (_) { return null; } };
const win = (slug) => frames[slug].el.contentWindow;
const isReady = (slug) => { const d = frames[slug] && doc(slug), a = d && d.getElementById('app'); return !!(a && a.dataset.ready === '1'); };
function makeFrame(slug, take) {
  if (frames[slug]) frames[slug].el.remove();
  const el = h('iframe', { title: TOOLS[slug].n, src: `${appUrl(slug)}${take ? '?take=1' : ''}`, allow: 'camera; microphone; display-capture; fullscreen; clipboard-write; local-fonts; autoplay' });
  const f = frames[slug] = { el, ready: false, got: new Set() };
  f.wait = new Promise((res, rej) => {
    const t0 = Date.now(), look = setInterval(() => {
      if (frames[slug] !== f) { clearInterval(look); rej(new Error('replaced')); } else if (isReady(slug)) { clearInterval(look); f.ready = true; show(); res(); } else if (Date.now() - t0 > 60000) { clearInterval(look); f.failed = true; show(); rej(new Error(T('This tool could not be opened. Check the internet connection and try again.', 'เปิดเครื่องมือนี้ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'))); }
    }, 60);
  });
  f.wait.catch((e) => { if (e.message !== 'replaced') fail(e); });
  el.addEventListener('load', () => { // links inside a tool open here (another tool) or in a new tab, never in the frame
    const d = doc(slug); if (!d) return;
    d.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[href]'); if (!a || a.hasAttribute('download') || !/^https?:$/.test(a.protocol)) return;
      const to = a.origin === location.origin && slugOf(a.pathname);
      if (to) { e.preventDefault(); open(to); } else a.target = '_blank';
    });
  });
  stage.append(el); return f;
}
const slugOf = (path) => { const s = path.split('/').filter(Boolean).pop(); return TOOLS[s] ? s : null; };

function show() {
  app.dataset.view = active ? 'tool' : 'start'; start.hidden = !!active; stage.hidden = !active; bar.hidden = !active;
  // hidden with visibility, not display: an export keeps running while another tool is in front
  for (const [s, f] of Object.entries(frames)) f.el.classList.toggle('on', s === active && f.ready);
  const f = active && frames[active]; wait.hidden = !f || f.ready;
  wait.replaceChildren(f && f.failed ? btn(T('Try again', 'ลองใหม่'), () => { makeFrame(active, false); show(); }, 'st-primary') : T('Opening…', 'กำลังเปิด…'));
  render();
  if (rail.scrollWidth > rail.clientWidth) { const b = active ? navBtn[active] : startBtn; rail.scrollLeft = b.offsetLeft - (rail.clientWidth - b.offsetWidth) / 2; } // phones: the tool list is one row
}
function leaveTool(to) {
  if (!active || active === to || !frames[active] || !frames[active].ready) return;
  try { const w = win(active); if (w.__studioHide) w.__studioHide(); doc(active).querySelectorAll('video,audio').forEach((m) => { if (!m.srcObject) m.pause(); }); // never a live camera or screen
    } catch (_) { /* the tool closed */ }
  if (active === 'brand-kit') setTimeout(() => { for (const [s, f] of Object.entries(frames)) if (f.ready && win(s).__studioBrand) Promise.resolve(win(s).__studioBrand()).catch(fail); }, 400); // the kit is saved a moment after typing
}
/** Bring a tool to the front. A tool that needs a file to start opens with the current one. */
export function open(slug) {
  leaveTool(slug); active = slug;
  const it = current();
  if (!frames[slug]) { if (fits(slug, it) && !TOOLS[slug].ask) { give(slug, it).catch(fail); return; } makeFrame(slug, false); }
  setHash(slug); show();
}
function home() { leaveTool(null); active = null; setHash(''); show(); }
const setHash = (s) => { if (location.hash.slice(1) !== s) history.pushState(null, '', s ? `#${s}` : location.pathname); };

/** Hand a file to a tool: added to its work, or opened in place of it after asking. */
async function give(slug, it, extra = {}) {
  let f = frames[slug];
  const replace = f && !TOOLS[slug].add;
  if (f && !f.ready && !f.failed) await f.wait;
  f = frames[slug];
  if (replace && win(slug).__studioDirty && win(slug).__studioDirty() && !(await dialog(T('Open this file instead?', 'เปิดไฟล์นี้แทนไหม'), h('p', {}, T(`${TOOLS[slug].n} has work that is not saved. Opening "${it.file.name}" closes it.`, `งานใน ${TOOLS[slug].n} ยังไม่ได้บันทึก ถ้าเปิด "${it.file.name}" งานเดิมจะปิดไป`)), [['ok', T('Open the new file', 'เปิดไฟล์ใหม่')]]))) return;
  handed[slug] = { file: it.file, name: it.file.name, type: it.file.type, extra };
  leaveTool(slug); active = slug; setHash(slug);
  if (!f || replace || f.failed) { f = makeFrame(slug, true); f.got.add(it.id); show(); } else { f.got.add(it.id); show(); await win(slug).__studioTake(); }
}

// ---- what the tools call (see HOST in appkit.js) ----
window.__studioHost = {
  take(slug) { const x = handed[slug]; delete handed[slug]; return x || null; },
  opened(slug, list) { if (list.length <= 5) [...list].reverse().forEach((f) => addFile(f, slug)); },
  made(slug, file) { addFile(file, slug, true); },
  async send(slug, file, extra, from) { const it = addFile(file, from) || { id: 0, file }; await give(slug, it, extra); },
  leave(url) { if (!window.open(url, '_blank')) location.href = url; },
};

// ---- screen parts ----
const pick = h('input', { type: 'file', id: 'hub-file', multiple: true, hidden: true, accept: 'image/*,video/*,audio/*,.heic,.heif,.mkv,.mov', onchange: (e) => { const f = [...e.target.files]; e.target.value = ''; take(f); } });
function take(list) {
  const ok = list.filter((f) => kindOf(f)); if (ok.length < list.length) toast(T('Use pictures, videos or sound files here. For a PDF, open the PDF Editor.', 'ที่นี่ใช้กับรูป วิดีโอ และเสียง ถ้าเป็น PDF ให้เปิดโปรแกรมแก้ไข PDF'), true);
  if (!ok.length) return;
  if (ok.length > MAX) { toast(T(`Up to ${MAX} files at once here. For a bigger folder, open Photo Developer and drop it there.`, `เปิดที่นี่ได้ครั้งละไม่เกิน ${MAX} ไฟล์ ถ้าโฟลเดอร์ใหญ่กว่านี้ ให้เปิด Photo Developer แล้วลากไปวางที่นั่น`), true); return; }
  ok.reverse().forEach((f) => addFile(f, null)); if (!active) start.scrollTop = 0;
}
const navBtn = {};
const nav = GROUPS.map((g, i) => h('div', { class: 'c-group' }, h('h2', {}, g), Object.entries(TOOLS).filter(([, t]) => t.g === i).map(([s, t]) => (navBtn[s] = h('button', { type: 'button', class: 'c-tool', 'data-slug': s, title: t.d, onclick: () => open(s) }, h('span', { class: 'c-ic', 'aria-hidden': 'true' }, t.i), h('span', {}, t.n))))));
const startBtn = h('button', { type: 'button', class: 'c-tool', id: 'hub-home', onclick: home }, h('span', { class: 'c-ic', 'aria-hidden': 'true' }, '🏠'), h('span', {}, T('Start', 'หน้าเริ่มต้น')));
const list = h('div', { class: 'c-files', id: 'hub-files' }), listBox = h('div', { class: 'c-group c-filebox', hidden: true }, h('h2', {}, T('Files', 'ไฟล์')), list);
rail.append(btn(T('Open a file', 'เปิดไฟล์'), () => pick.click(), 'st-primary c-open', { id: 'hub-open' }), pick, startBtn, ...nav, listBox);

const barName = h('strong', { id: 'hub-title' }), barFile = h('div', { class: 'c-use' });
const bar = h('div', { class: 'c-bar', hidden: true }, barName, h('span', { class: 'k-grow' }), barFile), wait = h('div', { class: 'c-wait', role: 'status', hidden: true });
stage.before(bar); stage.append(wait);

const doBox = h('section', { class: 'st-card st-edge', id: 'hub-do', hidden: true });
$('#hub-drop').replaceWith(h('div', { id: 'hub-drop' }, (() => { const d = dropArea(T('Drop a picture, video or recording here, or click to choose', 'ลากรูป วิดีโอ หรือไฟล์เสียงมาวางที่นี่ หรือคลิกเพื่อเลือก'), T('Open it once, then use any tool on it', 'เปิดครั้งเดียว แล้วใช้ได้ทุกเครื่องมือ'), pick.accept, true, take, 'hub-dropfile'); return d; })()), doBox);

const DO = { // what people usually want, per kind of file
  [I]: [['design-studio', T('Put it in a poster, post or card', 'ใส่ในโปสเตอร์ โพสต์ หรือนามบัตร')], ['animation-maker', T('Make a moving banner with it', 'ทำแบนเนอร์เคลื่อนไหว')], ['image-to-vector', T('Turn it into a sharp vector', 'แปลงเป็นเวกเตอร์คมชัด')], ['photo-developer', T('Correct light and colour, or make a photo report', 'ปรับแสงและสี หรือทำรายงานรูปภาพ')], ['video-studio', T('Use it in a video', 'ใส่ในวิดีโอ')]],
  [V]: [['video-studio', T('Cut it, add titles and music', 'ตัดต่อ ใส่ข้อความและเพลง')], ['subtitle-maker', T('Create subtitles', 'สร้างคำบรรยาย')], ['audio-studio', T('Take out or clean up the sound', 'ดึงเสียงออก หรือปรับเสียงให้ชัด')]],
  [A]: [['audio-studio', T('Remove noise, cut it', 'ลดเสียงรบกวน ตัดเสียง')], ['subtitle-maker', T('Turn it into text', 'แปลงเป็นข้อความ')], ['video-studio', T('Use it as music in a video', 'ใช้เป็นเพลงในวิดีโอ')]],
};
/** All opened files of the same kind go along when the tool can take several. */
async function start1(slug) {
  const it = current(), many = TOOLS[slug].add ? files.filter((x) => !x.made && x.kind === it.kind && x.fresh !== false) : [it];
  const order = many.length > 1 ? [...many].reverse() : [it]; order.forEach((x) => { x.fresh = false; });
  for (const x of order) { await give(slug, x); if (!frames[slug].ready) await frames[slug].wait; }
}
function render() {
  const it = current();
  for (const [s, b] of Object.entries(navBtn)) { b.setAttribute('aria-current', s === active ? 'page' : 'false'); b.classList.toggle('fit', fits(s, it)); b.classList.toggle('has', !!frames[s]); }
  startBtn.setAttribute('aria-current', active ? 'false' : 'page');
  listBox.hidden = !files.length;
  list.replaceChildren(...files.map((x) => h('div', { class: `c-file${x.id === cur ? ' on' : ''}` },
    h('button', { type: 'button', class: 'c-pick', title: x.file.name, 'aria-pressed': x.id === cur ? 'true' : 'false', onclick: () => { cur = x.id; render(); } }, h('span', { class: 'c-ic', 'aria-hidden': 'true' }, ICON[x.kind]), h('span', { class: 'c-fn' }, h('b', {}, x.file.name), h('small', {}, `${fmtBytes(x.file.size)}${x.made ? ` · ${T('made here', 'สร้างที่นี่')}` : ''}`))),
    h('button', { type: 'button', class: 'c-x', 'aria-label': T(`Download ${x.file.name}`, `ดาวน์โหลด ${x.file.name}`), title: T('Download', 'ดาวน์โหลด'), onclick: () => download(x.file, x.file.name) }, '↓'),
    h('button', { type: 'button', class: 'c-x', 'aria-label': T(`Remove ${x.file.name} from the list`, `เอา ${x.file.name} ออกจากรายการ`), title: T('Remove from the list', 'เอาออกจากรายการ'), onclick: () => removeFile(x.id) }, '×'))));
  if (active) {
    barName.textContent = TOOLS[active].n;
    const can = fits(active, it) && frames[active] && !frames[active].got.has(it.id);
    barFile.replaceChildren(...(can ? [h('span', { class: 'c-cur' }, `${ICON[it.kind]} ${it.file.name}`), btn(TOOLS[active].add ? T('Add this file', 'เพิ่มไฟล์นี้') : T('Open this file', 'เปิดไฟล์นี้'), () => give(active, it).catch(fail), 'st-sm st-primary', { id: 'hub-use' })] : []));
  }
  doBox.hidden = !it;
  if (it) {
    const n = files.filter((x) => !x.made && x.kind === it.kind && x.fresh !== false).length;
    doBox.replaceChildren(h('h2', { class: 'k-h' }, n > 1 ? T(`What do you want to do with these ${n} files?`, `อยากทำอะไรกับ ${n} ไฟล์นี้`) : T(`What do you want to do with ${it.file.name}?`, `อยากทำอะไรกับ ${it.file.name}`)),
      h('div', { class: 'k-tiles' }, DO[it.kind].map(([s, text]) => h('button', { type: 'button', class: 'k-tile', 'data-do': s, onclick: () => start1(s).catch(fail) }, h('strong', {}, text), h('span', {}, `${TOOLS[s].i} ${TOOLS[s].n}`)))));
  }
}

// ---- start ----
$('#hub-foot').append(...$$('.st-footer')); // the footer scrolls with the start view
start.addEventListener('click', (e) => { const a = e.target.closest('a.k-tile, a[data-tool-link]'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; const s = slugOf(a.pathname); if (s) { e.preventDefault(); open(s); } });
pageDrop(take);
const route = () => { const s = slugOf(`/${location.hash.slice(1)}/`); if (s !== active) { if (s) open(s); else home(); } };
addEventListener('popstate', route); addEventListener('hashchange', route);

/** A file dropped on the home page (stored by app.js in this browser until it is read here). */
async function fromHome() {
  const db = await new Promise((res) => { const r = indexedDB.open('upmypdf'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); r.onupgradeneeded = () => { r.transaction.abort(); }; });
  if (!db) return null;
  try {
    if (!db.objectStoreNames.contains('handoff')) return null;
    return await new Promise((res) => { const s = db.transaction('handoff', 'readwrite').objectStore('handoff'), q = s.get('pending'); q.onerror = () => res(null); q.onsuccess = () => { const r = q.result; if (r && r.target === 'studio') { s.delete('pending'); res(new File([r.buf], r.name || 'file', { type: r.type || '' })); } else res(null); }; });
  } finally { db.close(); }
}
(async () => {
  render(); const f = await fromHome().catch(() => null); if (f) take([f]);
  route(); show(); app.dataset.ready = '1'; window.__hub = { files, frames, open, home, get active() { return active; } };
})();
