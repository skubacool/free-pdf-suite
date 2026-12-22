// Shared parts of the creative studios (design, video, audio, recorder, subtitles, vector,
// photo developer, brand kit): language, small DOM helpers, fonts, brand kit, file hand-over.
import { openInStudio } from '../shelf.js';

export const TH = (document.documentElement.getAttribute('lang') || 'en') === 'th';
export const T = (en, th) => (TH ? th : en);
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Build an element. Text goes in as text nodes, so file names can never become markup. */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}
export const btn = (label, onclick, cls = '', attrs = {}) => h('button', { type: 'button', class: `st-btn ${cls}`, onclick, ...attrs }, label);
export const field = (label, control, cls = '') => h('label', { class: `k-field ${cls}` }, h('span', {}, label), control);
export const select = (opts, value, onchange, attrs = {}) => { const s = h('select', { class: 'st-select', onchange: (e) => onchange && onchange(e.target.value), ...attrs }, opts.map(([v, l]) => h('option', { value: v }, l))); if (value != null) s.value = value; return s; };
export const check = (label, on, onchange, attrs = {}) => h('label', { class: 'k-check' }, h('input', { type: 'checkbox', checked: on, onchange: (e) => onchange && onchange(e.target.checked), ...attrs }), h('span', {}, label));
export function slider(label, min, max, step, value, oninput, fmt = (v) => v) {
  const out = h('output', {}, fmt(value));
  const i = h('input', { type: 'range', min, max, step, 'aria-label': label });
  i.value = value;
  i.addEventListener('input', () => { out.textContent = fmt(+i.value); oninput(+i.value, false); });
  i.addEventListener('change', () => oninput(+i.value, true));
  const el = h('label', { class: 'k-slider' }, h('span', {}, label), out, i);
  el.set = (v) => { i.value = v; out.textContent = fmt(v); };
  return el;
}

let toastEl;
export function toast(msg, bad = false) {
  if (!toastEl) { toastEl = h('div', { class: 'k-toast', role: 'status', 'aria-live': 'polite' }); document.body.append(toastEl); }
  toastEl.textContent = msg; toastEl.classList.toggle('bad', bad); toastEl.classList.add('on');
  clearTimeout(toastEl._t); toastEl._t = setTimeout(() => toastEl.classList.remove('on'), bad ? 7000 : 3500);
}
export const fail = (e) => { console.error(e); toast((e && e.message) || String(e), !(e && e.name === 'AbortError')); };

/** A progress dialog with a Stop button. */
export function progress(title) {
  const bar = h('i'), txt = h('p', { class: 'st-muted' }, '');
  const ctl = new AbortController();
  const d = h('dialog', { class: 'k-dlg', 'aria-label': title }, h('h2', {}, title), h('div', { class: 'st-bar' }, bar), txt, h('div', { class: 'k-row k-end' }, btn(T('Stop', 'หยุด'), () => ctl.abort())));
  d.addEventListener('cancel', (e) => { e.preventDefault(); ctl.abort(); });
  document.body.append(d); d.showModal();
  return { signal: ctl.signal, set(p, t) { bar.style.width = `${Math.round(p * 100)}%`; txt.textContent = t || `${Math.round(p * 100)}%`; }, close() { if (d.open) d.close(); d.remove(); } };
}
export const aborted = (signal) => { if (signal && signal.aborted) { const e = new Error(T('Stopped', 'หยุดแล้ว')); e.name = 'AbortError'; throw e; } };

/** Resolves with the chosen action, or null when cancelled. */
export function dialog(title, body, actions) {
  return new Promise((res) => {
    const d = h('dialog', { class: 'k-dlg', 'aria-label': title }, h('h2', {}, title), body);
    const done = (v) => { d.close(); d.remove(); res(v); };
    d.done = done;
    d.append(h('div', { class: 'k-row k-end' }, btn(T('Cancel', 'ยกเลิก'), () => done(null)), (actions || [['ok', T('OK', 'ตกลง')]]).map(([v, l]) => btn(l, () => done(v), 'st-primary', { 'data-v': v }))));
    d.addEventListener('cancel', () => { d.remove(); res(null); });
    document.body.append(d); d.showModal();
  });
}

const scripts = {};
export const loadScript = (src) => scripts[src] || (scripts[src] = new Promise((res, rej) => {
  const s = document.createElement('script'); s.src = src; s.onload = res;
  s.onerror = () => { delete scripts[src]; rej(new Error(T('A part of this page could not be loaded. Check the internet connection.', 'โหลดส่วนประกอบของหน้านี้ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ต'))); };
  document.head.append(s);
}));
export const VENDOR = '/assets/vendor/';
export async function jszip() { if (!window.JSZip) await loadScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js'); return window.JSZip; }
export async function pdflib() {
  if (!window.PDFLib) await loadScript('https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js');
  if (!window.fontkit) await loadScript('https://cdn.jsdelivr.net/npm/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js');
  return window.PDFLib;
}

export function download(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export const baseName = (n) => (n || 'file').replace(/\.[^.]+$/, '');
export const safeName = (n) => (n || 'file').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 120) || 'file';
export const fmtTime = (s, ms = true) => { s = Math.max(0, s || 0); if (ms) s = Math.round(s * 10) / 10; const m = Math.floor(s / 60), r = s - m * 60; return ms ? `${m}:${r.toFixed(1).padStart(4, '0')}` : `${m}:${String(Math.floor(r)).padStart(2, '0')}`; };
export const fmtBytes = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);

/** Drop area + file picker. */
export function dropArea(label, hint, accept, multiple, onfiles, id = 'k-file') {
  const input = h('input', { type: 'file', id, accept, multiple, hidden: true });
  const el = h('div', { class: 'st-drop', role: 'button', tabindex: '0' }, h('strong', {}, label), hint ? h('div', { class: 'st-muted', style: { fontSize: '.85rem', marginTop: '.25rem' } }, hint) : null, input);
  input.addEventListener('click', (e) => e.stopPropagation());
  input.addEventListener('change', () => { const f = [...input.files]; input.value = ''; if (f.length) onfiles(f); });
  el.addEventListener('click', () => input.click());
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  return el;
}
/** Files dropped anywhere on the page. */
export function pageDrop(onfiles) {
  addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); $$('.st-drop').forEach((d) => d.classList.add('over')); } });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) $$('.st-drop').forEach((d) => d.classList.remove('over')); });
  addEventListener('drop', (e) => { $$('.st-drop').forEach((d) => d.classList.remove('over')); if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); onfiles([...e.dataTransfer.files]); } });
}

// ---- small IndexedDB store: brand kit, autosaves and files handed from one studio to the next ----
let dbp;
const db = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open('upmypdf-studio', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => { dbp = null; rej(r.error); }; }));
const kv = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('kv', mode), q = fn(t.objectStore('kv')); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('storage')); }); };
export const kvGet = (k) => kv('readonly', (s) => s.get(k)).catch(() => undefined);
export const kvSet = (k, v) => kv('readwrite', (s) => s.put(v, k));
export const kvDel = (k) => kv('readwrite', (s) => s.delete(k)).catch(() => {});

export const appUrl = (slug) => `/${TH ? 'th/' : ''}${slug}/`;
/** Open one of the creative studios with a file (kept in this browser only until it is read). */
export async function sendTo(slug, file, extra = {}) {
  await kvSet(`handoff:${slug}`, { file, name: file.name, type: file.type, extra, at: Date.now() });
  location.href = `${appUrl(slug)}?take=1`;
}
export async function takeSent(slug) {
  if (!new URLSearchParams(location.search).has('take')) return null;
  history.replaceState(null, '', location.pathname);
  const it = await kvGet(`handoff:${slug}`); await kvDel(`handoff:${slug}`);
  return it ? { file: new File([it.file], it.name || 'file', { type: it.type || '' }), extra: it.extra || {} } : null;
}
export const toPhoto = (file) => openInStudio('photo', file, { source: 'studio' });
export const toPdf = (file) => openInStudio('pdf', file, { source: 'studio' });

// ---- fonts hosted on this site (all free licences) ----
const G = (id, label, thai = true) => ({ id, label, thai, r: `/fonts/g/${id}_400Regular.ttf`, b: `/fonts/g/${id}_700Bold.ttf` });
export const FONTS = [
  G('Kanit', 'Kanit'), G('Prompt', 'Prompt'), G('Sarabun', 'Sarabun'), { id: 'THSarabunNew', label: 'TH Sarabun New', thai: true, r: '/fonts/THSarabunNew.ttf', b: '/fonts/THSarabunNew-Bold.ttf' },
  G('IBMPlexSansThai', 'IBM Plex Sans Thai'), G('NotoSansThai', 'Noto Sans Thai'), G('Mitr', 'Mitr'), G('Athiti', 'Athiti'), G('BaiJamjuree', 'Bai Jamjuree'), G('K2D', 'K2D'), G('Krub', 'Krub'), G('Niramit', 'Niramit'),
  G('Pridi', 'Pridi'), G('Taviraj', 'Taviraj'), G('Trirong', 'Trirong'), G('Mali', 'Mali'), G('Fahkwang', 'Fahkwang'), G('ChakraPetch', 'Chakra Petch'), G('Charm', 'Charm'), G('Charmonman', 'Charmonman'),
  G('Inter', 'Inter', false), G('Montserrat', 'Montserrat', false), G('Poppins', 'Poppins', false), G('Lato', 'Lato', false), G('Oswald', 'Oswald', false), G('PlayfairDisplay', 'Playfair Display', false), G('Lora', 'Lora', false), G('Roboto', 'Roboto', false),
];
export const fontOf = (id) => FONTS.find((f) => f.id === id) || FONTS[0];
const fontCache = {};
export function fontBytes(id, bold) {
  const f = fontOf(id), url = bold ? f.b : f.r;
  return fontCache[url] || (fontCache[url] = fetch(url).then((r) => { if (!r.ok) throw new Error(`${f.label}: ${r.status}`); return r.arrayBuffer(); }).catch((e) => { delete fontCache[url]; throw e; }));
}
const faces = {};
/** Make a hosted font usable in canvas drawing (family name = its id). */
export function loadFont(id) {
  const f = fontOf(id);
  return faces[f.id] || (faces[f.id] = Promise.all([[false, '400'], [true, '700']].map(async ([b, weight]) => { const face = new FontFace(f.id, (await fontBytes(f.id, b)).slice(0), { weight }); await face.load(); document.fonts.add(face); })).then(() => f.id));
}
export const fontSelect = (value, onchange, attrs) => select(FONTS.map((f) => [f.id, f.label + (f.thai ? '' : T(' (English only)', ' (อังกฤษเท่านั้น)'))]), value, onchange, attrs);

// ---- Thai has no spaces between words: break lines at dictionary words ----
let seg;
export function words(s) {
  if (!seg && typeof Intl !== 'undefined' && Intl.Segmenter) seg = new Intl.Segmenter('th', { granularity: 'word' });
  if (!seg) return s.split(/(\s+)/).filter(Boolean);
  const out = [];
  for (const { segment: w } of seg.segment(s)) { // closing marks stay with the word before them
    if (out.length && /^[)\]}”’»,.!?:;%ๆฯ]+$/.test(w)) out[out.length - 1] += w; else out.push(w);
  }
  return out;
}
export function wrapText(ctx, text, max) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const w of words(para)) { if (line && ctx.measureText(line + w.trimEnd()).width > max) { lines.push(line.trim()); line = w.trimStart(); } else line += w; }
    lines.push(line.trim());
  }
  return lines;
}

// ---- brand kit ----
export const DEFAULT_BRAND = { v: 1, name: '', contact: '', colors: ['#12233F', '#1F5FBF', '#0E7C66', '#F2A900', '#F4F6F9'], heading: 'Kanit', body: 'Sarabun', logos: [] };
export function cleanBrand(b) {
  const o = { ...DEFAULT_BRAND, colors: [...DEFAULT_BRAND.colors], logos: [] };
  if (!b || typeof b !== 'object') return o;
  o.name = String(b.name || '').slice(0, 120); o.contact = String(b.contact || '').slice(0, 300);
  const cs = (Array.isArray(b.colors) ? b.colors : []).filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 12); if (cs.length) o.colors = cs;
  if (FONTS.some((f) => f.id === b.heading)) o.heading = b.heading;
  if (FONTS.some((f) => f.id === b.body)) o.body = b.body;
  o.logos = (Array.isArray(b.logos) ? b.logos : []).filter((l) => l && /^data:image\/(png|jpeg|webp|svg\+xml)[;,]/.test(l.src)).slice(0, 12).map((l) => ({ name: String(l.name || 'logo').slice(0, 80), src: l.src }));
  return o;
}
export const getBrand = async () => cleanBrand(await kvGet('brand'));
export const saveBrand = (b) => kvSet('brand', cleanBrand(b));
export const readData = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
export const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(T('This picture could not be opened.', 'เปิดรูปนี้ไม่ได้'))); i.src = src; });
export async function imageFile(file) {
  if (/\.(heic|heif)$/i.test(file.name) || /hei[cf]/i.test(file.type)) {
    if (!window.heic2any) await loadScript('https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js');
    let b = await window.heic2any({ blob: file, toType: 'image/jpeg', quality: 0.95 }); if (Array.isArray(b)) b = b[0];
    return new File([b], `${baseName(file.name)}.jpg`, { type: 'image/jpeg' });
  }
  return file;
}
export const isImage = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif|svg)$/i.test(f.name);
export const canvasBlob = (c, type = 'image/png', q = 0.92) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error(T('This picture is too large for the browser.', 'รูปใหญ่เกินกว่าที่เบราว์เซอร์รับได้')))), type, q));

/** Standard "finished" card: preview, size, download and next steps. */
export function resultCard(host, file, preview, next = []) {
  host.replaceChildren(h('div', { class: 'st-card st-edge k-result' }, preview,
    h('p', {}, h('strong', {}, file.name), ' ', h('span', { class: 'st-chip ok' }, fmtBytes(file.size))),
    h('div', { class: 'k-row' }, btn(T('Download', 'ดาวน์โหลด'), () => download(file, file.name), 'st-primary', { id: 'k-dl' }), next.map(([l, f]) => btn(l, () => Promise.resolve(f()).catch(fail))))));
  host.hidden = false; window.__result = file; host.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
export function warnLeave(isDirty) { addEventListener('beforeunload', (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } }); }
