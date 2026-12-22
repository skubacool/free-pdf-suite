// Photo Developer: one look for a whole folder of photos, with per-photo changes, stamps,
// file naming, ZIP export and a photo report as PDF.
import { T, TH, $, h, btn, field, select, check, slider, toast, fail, progress, aborted, dropArea, pageDrop, receive, onBrand, resultCard, toPhoto, toPdf as openPdf, imageFile, isImage, loadImg, canvasBlob, jszip, getBrand, loadFont, baseName, safeName, wrapText, warnLeave } from './appkit.js';
import { mk, defaultAdjust, isIdentity, buildLuts, adjustPixels, fitPixels } from './photoengine.js';
import { glAdjust } from './photogl.js';
import { fabricReady } from './fabkit.js';
import { toPdf } from './vecpdf.js';

const host = $('#app'), MAX = 16700000; // the largest picture every phone can handle
const LOOKS = [
  ['none', T('Original', 'ต้นฉบับ'), {}], ['clear', T('Clear and bright', 'สว่างชัด'), { exposure: 8, contrast: 12, shadows: 18, vibrance: 18 }],
  ['site', T('Site visit (shadows opened)', 'งานหน้าไซต์ (เปิดเงา)'), { shadows: 45, highlights: -30, contrast: 14, vibrance: 12 }], ['warm', T('Warm', 'โทนอุ่น'), { temperature: 22, contrast: 6, vibrance: 14 }],
  ['cool', T('Cool and clean', 'โทนเย็น'), { temperature: -20, contrast: 10, exposure: 5 }], ['vivid', T('Vivid', 'สีสด'), { saturation: 18, vibrance: 35, contrast: 16 }],
  ['soft', T('Soft', 'นุ่มนวล'), { contrast: -18, shadows: 20, exposure: 6, saturation: -8 }], ['film', T('Film', 'ฟิล์ม'), { contrast: 10, saturation: -15, temperature: 10, blacks: 25 }],
  ['mono', T('Black and white', 'ขาวดำ'), { saturation: -100, contrast: 22 }],
];
const SLIDERS = [['exposure', T('Exposure', 'แสง')], ['contrast', T('Contrast', 'คอนทราสต์')], ['highlights', T('Highlights', 'ส่วนสว่าง')], ['shadows', T('Shadows', 'ส่วนเงา')], ['temperature', T('Warmth', 'โทนอุ่น-เย็น')], ['tint', T('Tint', 'ทินต์')], ['vibrance', T('Vibrance', 'ความสด')], ['saturation', T('Colour', 'ความอิ่มสี')]];
const zero = () => Object.fromEntries(SLIDERS.map(([k]) => [k, 0]).concat([['blacks', 0]]));
const recipe = () => ({ look: 'none', auto: false, sharp: 0, v: zero() });
const st = { items: [], cur: 0, all: recipe(), brand: null, logo: null, onlyThis: false, peek: false, out: { size: 2048, ratio: '', type: 'image/jpeg', q: 0.88, stamp: 'none', stampText: '', pos: 'br', date: false, name: '{name}' }, rep: { per: 4, title: '', num: true, date: true } };
let dirty = false, timer, job = 0;

// ---- opening ----
/** "Date taken" from a JPG's EXIF block, or null. */
export async function takenAt(file) {
  try {
    const d = new DataView(await file.slice(0, 262144).arrayBuffer()); if (d.getUint16(0) !== 0xffd8) return null;
    let p = 2;
    while (p + 4 < d.byteLength) {
      const m = d.getUint16(p), len = d.getUint16(p + 2); if (m >> 8 !== 0xff || m === 0xffda) return null;
      if (m === 0xffe1 && d.getUint32(p + 4) === 0x45786966) {
        const t = p + 10, le = d.getUint16(t) === 0x4949, u16 = (o) => d.getUint16(t + o, le), u32 = (o) => d.getUint32(t + o, le);
        const find = (ifd, tag) => { const n = u16(ifd); for (let i = 0; i < n; i++) if (u16(ifd + 2 + i * 12) === tag) return ifd + 2 + i * 12; return 0; };
        const str = (e) => { let s = ''; const o = u32(e + 8); for (let i = 0; i < 19; i++) s += String.fromCharCode(d.getUint8(t + o + i)); return s; };
        const i0 = u32(4), ex = find(i0, 0x8769), sub = ex && u32(ex + 8), e = (sub && find(sub, 0x9003)) || find(i0, 0x0132); if (!e) return null;
        const q = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(str(e)); return q && +q[1] > 1970 ? new Date(+q[1], q[2] - 1, +q[3], +q[4], +q[5], +q[6]) : null;
      }
      p += 2 + len;
    }
  } catch (_) { /* damaged EXIF: no date */ }
  return null;
}
const dateText = (d, time = true) => (d ? d.toLocaleString(TH ? 'th-TH' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', ...(time ? { hour: '2-digit', minute: '2-digit' } : {}) }) : '');
async function decode(it, max) { // full picture, upright, within the pixel budget
  const url = URL.createObjectURL(it.pic);
  try {
    const im = await loadImg(url), s = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), f = fitPixels(im.naturalWidth * s, im.naturalHeight * s, MAX), q = it.rot % 180 !== 0;
    const c = mk(q ? f.h : f.w, q ? f.w : f.h), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
    g.translate(c.width / 2, c.height / 2); g.rotate((it.rot * Math.PI) / 180); g.drawImage(im, -f.w / 2, -f.h / 2, f.w, f.h); g.setTransform(1, 0, 0, 1, 0, 0); return c;
  } finally { URL.revokeObjectURL(url); }
}
async function add(files) {
  const list = files.filter(isImage).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })), bad = [];
  if (!list.length) { toast(T('Add photos (JPG, PNG, WebP or HEIC).', 'เพิ่มได้เฉพาะรูปภาพ (JPG, PNG, WebP หรือ HEIC)'), true); return; }
  const pr = progress(T('Opening photos…', 'กำลังเปิดรูป…'));
  try {
    for (let i = 0; i < list.length; i++) {
      aborted(pr.signal); pr.set(i / list.length, `${i + 1} / ${list.length}`);
      const f = list[i], it = { name: f.name, pic: null, rot: 0, own: null, caption: '', date: await takenAt(f), skip: false };
      try { it.pic = await imageFile(f); const t = await decode(it, 240); it.auto = tone(t); it.thumb = t.toDataURL('image/jpeg', 0.75); st.items.push(it); } catch (_) { bad.push(f.name); }
    }
  } catch (e) { fail(e); } finally { pr.close(); }
  if (bad.length) toast(T(`Could not open: ${bad.join(', ')}`, `เปิดไม่ได้: ${bad.join(', ')}`), true);
  if (!st.items.length) return;
  dirty = true; work.hidden = false; first.hidden = true; strip(); await pickPhoto(Math.min(st.cur, st.items.length - 1));
}

// ---- developing ----
/** Levels that use the full range, a gamma that brings the middle to a normal brightness, and gentle white balance. */
function tone(c) {
  const p = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, H = new Uint32Array(256), hi = new Uint32Array(256), sum = [0, 0, 0]; let n = 0;
  for (let i = 0; i < p.length; i += 4) { const l = Math.round(p[i] * 0.2126 + p[i + 1] * 0.7152 + p[i + 2] * 0.0722); H[l]++; n++; const mx = Math.max(p[i], p[i + 1], p[i + 2]), mn = Math.min(p[i], p[i + 1], p[i + 2]); hi[mx]++; if (mx - mn < 60) { sum[0] += p[i]; sum[1] += p[i + 1]; sum[2] += p[i + 2]; } }
  const at = (q, h2 = H) => { let a = 0; for (let i = 0; i < 256; i++) { a += h2[i]; if (a >= n * q) return i; } return 255; };
  const black = Math.min(60, at(0.004)), white = Math.max(120, at(0.996, hi)), mid = Math.max(0.02, Math.min(0.98, (at(0.5) - black) / Math.max(1, white - black)));
  const gamma = Math.max(0.8, Math.min(1.7, Math.log(mid) / Math.log(0.45))), y = sum[0] + sum[1] + sum[2];
  return { levels: { black, white, gamma }, temperature: y ? Math.max(-18, Math.min(18, ((sum[2] - sum[0]) / y) * 160)) : 0 };
}
function adjustOf(it) {
  const r = it.own || st.all, a = defaultAdjust(), look = LOOKS.find((l) => l[0] === r.look)[2];
  for (const k of Object.keys(r.v)) a[k] = Math.max(-100, Math.min(100, (look[k] || 0) + r.v[k]));
  if (r.auto) { a.levels = { ...it.auto.levels }; a.temperature = Math.max(-100, Math.min(100, a.temperature + it.auto.temperature)); }
  return a;
}
function sharpen(c, amount) { // unsharp mask on brightness only, so no coloured edges
  const w = c.width, hh = c.height, g = c.getContext('2d'), d = g.getImageData(0, 0, w, hh), p = d.data, L = new Float32Array(w * hh), k = (amount / 100) * 1.2;
  for (let i = 0; i < L.length; i++) L[i] = p[i * 4] * 0.2126 + p[i * 4 + 1] * 0.7152 + p[i * 4 + 2] * 0.0722;
  for (let y = 1; y < hh - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, b = (L[i - 1] + L[i + 1] + L[i - w] + L[i + w]) / 8 + (L[i - w - 1] + L[i - w + 1] + L[i + w - 1] + L[i + w + 1]) / 16 + L[i] / 4, e = (L[i] - b) * k * 2;
    if (Math.abs(e) > 0.8) { p[i * 4] += e; p[i * 4 + 1] += e; p[i * 4 + 2] += e; }
  }
  g.putImageData(d, 0, 0);
}
function crop(c, ratio) {
  if (!ratio) return c; let [a, b] = ratio.split(':').map(Number); if (c.height > c.width && a > b) [a, b] = [b, a];
  const r = a / b, w = Math.min(c.width, Math.round(c.height * r)), hh = Math.min(c.height, Math.round(w / r)); if (w === c.width && hh === c.height) return c;
  const o = mk(w, hh); o.getContext('2d').drawImage(c, (c.width - w) / 2, (c.height - hh) / 2, w, hh, 0, 0, w, hh); return o;
}
async function develop(it, max, stamps = true) {
  let c = await decode(it, max); const a = adjustOf(it), r = it.own || st.all;
  if (!isIdentity(a)) {
    const gl = glAdjust(c, a), g = c.getContext('2d');
    if (gl) { g.clearRect(0, 0, c.width, c.height); g.drawImage(gl, 0, 0); } else { const d = g.getImageData(0, 0, c.width, c.height); adjustPixels(d, a, buildLuts(a)); g.putImageData(d, 0, 0); }
  }
  if (r.sharp) sharpen(c, r.sharp);
  c = crop(c, st.out.ratio); if (stamps) await stamp(c, it); return c;
}
async function stamp(c, it) {
  const o = st.out, g = c.getContext('2d'), m = Math.min(c.width, c.height), pad = m * 0.03, text = o.stamp === 'text' ? o.stampText.trim() : '', logo = o.stamp === 'logo' ? st.logo : null;
  const spot = (w, hh, pos) => [pos[1] === 'r' ? c.width - w - pad : pos[1] === 'c' ? (c.width - w) / 2 : pad, pos[0] === 'b' ? c.height - hh - pad : pos[0] === 'm' ? (c.height - hh) / 2 : pad];
  const words = (s, size, pos) => { g.font = `700 ${size}px ${st.brand.body}`; const w = g.measureText(s).width, [x, y] = spot(w, size * 1.3, pos); g.textBaseline = 'alphabetic'; g.lineJoin = 'round'; g.lineWidth = size * 0.16; g.strokeStyle = 'rgba(0,0,0,.55)'; g.strokeText(s, x, y + size); g.fillStyle = '#fff'; g.fillText(s, x, y + size); };
  if (text || (o.date && it.date)) await loadFont(st.brand.body);
  if (logo) { const k = Math.min((c.width * 0.22) / logo.naturalWidth, (m * 0.16) / logo.naturalHeight), w = logo.naturalWidth * k, hh = logo.naturalHeight * k, [x, y] = spot(w, hh, o.pos); g.globalAlpha = 0.9; g.drawImage(logo, x, y, w, hh); g.globalAlpha = 1; }
  if (text) words(text, m * 0.04, o.pos);
  if (o.date && it.date) words(dateText(it.date), m * 0.032, o.pos === 'bl' ? 'br' : 'bl');
}

// ---- screen ----
const view = h('canvas', { id: 'f-canvas' }), info = h('p', { class: 'k-note', id: 'f-info' }), stripBox = h('div', { class: 'f-strip', id: 'f-strip' }), side = h('div', { class: 'st-card st-edge k-stack' }), result = h('div', { hidden: true, id: 'f-result', style: { marginTop: '1rem' } }), work = h('div', { hidden: true }), first = h('div', {});
const caption = h('input', { class: 'st-input', id: 'f-caption', placeholder: T('Caption for the report', 'คำบรรยายสำหรับรายงาน'), 'aria-label': T('Caption', 'คำบรรยาย'), oninput: (e) => { cur().caption = e.target.value; } });
const cur = () => st.items[st.cur], now = () => (st.onlyThis ? cur().own || st.all : st.all);
let tab = 'look';
async function draw() {
  const me = ++job, it = cur(); if (!it) return;
  try {
    const c = st.peek ? crop(await decode(it, 1400), st.out.ratio) : await develop(it, 1400); if (me !== job) return;
    view.width = c.width; view.height = c.height; view.getContext('2d').drawImage(c, 0, 0); view.dataset.n = String(me);
    info.textContent = [`${st.cur + 1} / ${st.items.length}`, it.name, dateText(it.date), it.own ? T('has its own settings', 'ตั้งค่าเฉพาะรูปนี้') : ''].filter(Boolean).join(' · ');
  } catch (e) { fail(e); }
}
const later = () => { clearTimeout(timer); timer = setTimeout(draw, 60); };
function change(fn) { dirty = true; if (st.onlyThis && !cur().own) cur().own = JSON.parse(JSON.stringify(st.all)); fn(now()); later(); }
async function pickPhoto(i) { st.cur = i; caption.value = cur().caption; st.onlyThis = !!cur().own; [...stripBox.children].forEach((b, j) => b.classList.toggle('on', j === i)); panel(); await draw(); }
function strip() { stripBox.replaceChildren(...st.items.map((it, i) => h('button', { type: 'button', class: i === st.cur ? 'on' : '', title: it.name, onclick: () => pickPhoto(i) }, h('img', { src: it.thumb, alt: '', loading: 'lazy' }), h('span', {}, it.name)))); }
function panel() {
  const r = now(), o = st.out, tabs = [['look', T('Look', 'ลุค')], ['out', T('Size and stamp', 'ขนาดและตรา')], ['save', T('Save', 'บันทึก')]], body = [];
  if (tab === 'look') body.push(
    check(T('Change this photo only', 'แก้เฉพาะรูปนี้'), st.onlyThis, (v) => { st.onlyThis = v; if (!v) cur().own = null; panel(); draw(); }, { id: 'f-only' }),
    field(T('Look', 'ลุค'), select(LOOKS.map((l) => [l[0], l[1]]), r.look, (v) => change((x) => { x.look = v; }), { id: 'f-look' })),
    check(T('Auto light and colour (worked out per photo)', 'ปรับแสงและสีอัตโนมัติ (คำนวณทีละรูป)'), r.auto, (v) => change((x) => { x.auto = v; }), { id: 'f-auto' }),
    ...SLIDERS.map(([k, l]) => slider(l, -100, 100, 1, r.v[k], (v) => change((x) => { x.v[k] = v; }))), slider(T('Sharpen', 'ความคมชัด'), 0, 100, 5, r.sharp, (v) => change((x) => { x.sharp = v; })),
    btn(T('Reset', 'รีเซ็ต'), () => { change((x) => Object.assign(x, recipe())); panel(); }, 'st-sm'));
  if (tab === 'out') body.push(
    field(T('Longest side', 'ด้านยาวสุด'), select([[1280, '1280 px (LINE, e-mail)'], [2048, '2048 px'], [3000, '3000 px'], [99999, T('Full size', 'ขนาดเต็ม')]], o.size, (v) => { o.size = +v; }, { id: 'f-size' })),
    field(T('Crop', 'ครอบตัด'), select([['', T('No crop', 'ไม่ครอบตัด')], ['4:3', '4:3'], ['3:2', '3:2'], ['16:9', '16:9'], ['1:1', T('Square', 'จัตุรัส')]], o.ratio, (v) => { o.ratio = v; later(); }, { id: 'f-ratio' })),
    field(T('Mark on each photo', 'ตราบนรูป'), select([['none', T('None', 'ไม่มี')], ['logo', T('My logo', 'โลโก้ของฉัน')], ['text', T('Text', 'ข้อความ')]], o.stamp, async (v) => { o.stamp = v; if (v === 'logo' && !st.logo) { toast(T('Add a logo in the brand kit first.', 'กรุณาเพิ่มโลโก้ในชุดแบรนด์ก่อน'), true); } if (v === 'text' && !o.stampText) o.stampText = st.brand.name; panel(); draw(); }, { id: 'f-stamp' })),
    o.stamp === 'text' && h('input', { class: 'st-input', id: 'f-stamptext', value: o.stampText, 'aria-label': T('Text', 'ข้อความ'), oninput: (e) => { o.stampText = e.target.value; later(); } }),
    o.stamp !== 'none' && field(T('Place', 'ตำแหน่ง'), select([['br', T('Bottom right', 'ล่างขวา')], ['bl', T('Bottom left', 'ล่างซ้าย')], ['tr', T('Top right', 'บนขวา')], ['tl', T('Top left', 'บนซ้าย')], ['mc', T('Middle', 'กลาง')]], o.pos, (v) => { o.pos = v; later(); })),
    check(T('Print the date the photo was taken', 'พิมพ์วันที่ถ่ายบนรูป'), o.date, (v) => { o.date = v; later(); }, { id: 'f-date' }), h('p', { class: 'k-note' }, T('The date comes from the camera. Photos sent through chat apps usually lose it.', 'วันที่มาจากกล้อง รูปที่ส่งผ่านแอปแชตมักไม่มีข้อมูลนี้')));
  if (tab === 'save') body.push(
    field(T('File type', 'ชนิดไฟล์'), select([['image/jpeg', 'JPG'], ['image/webp', 'WebP'], ['image/png', 'PNG']], o.type, (v) => { o.type = v; }, { id: 'f-type' })), slider(T('Quality', 'คุณภาพ'), 0.5, 1, 0.02, o.q, (v) => { o.q = v; }, (v) => `${Math.round(v * 100)}%`),
    field(T('File names', 'ชื่อไฟล์'), h('input', { class: 'st-input', id: 'f-name', value: o.name, oninput: (e) => { o.name = e.target.value; } })), h('p', { class: 'k-note' }, T('{name} = old name, {n} = number, {date} = date taken', '{name} = ชื่อเดิม, {n} = ลำดับ, {date} = วันที่ถ่าย')),
    btn(T(`Save ${st.items.length} photos`, `บันทึก ${st.items.length} รูป`), () => save().catch(fail), 'st-primary', { id: 'f-save' }), h('h2', {}, T('Photo report (PDF)', 'รายงานรูปภาพ (PDF)')),
    h('input', { class: 'st-input', id: 'f-title', value: st.rep.title, placeholder: T('Report title', 'ชื่อรายงาน'), 'aria-label': T('Report title', 'ชื่อรายงาน'), oninput: (e) => { st.rep.title = e.target.value; } }),
    field(T('Photos on each page', 'จำนวนรูปต่อหน้า'), select([[1, '1'], [2, '2'], [4, '4'], [6, '6']], st.rep.per, (v) => { st.rep.per = +v; }, { id: 'f-per' })), btn(T('Make the report', 'สร้างรายงาน'), () => report().catch(fail), '', { id: 'f-report' }));
  side.replaceChildren(h('div', { class: 'k-tabs', role: 'tablist' }, tabs.map(([id, l]) => h('button', { type: 'button', role: 'tab', id: `f-tab-${id}`, 'aria-selected': String(tab === id), onclick: () => { tab = id; panel(); } }, l))), ...body.filter(Boolean));
}

// ---- saving ----
const ymd = (d) => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : 'no-date');
function names() {
  const used = new Set(), n = String(st.items.length).length, ext = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png' }[st.out.type];
  return st.items.map((it, i) => { const b = safeName((st.out.name || '{name}').replaceAll('{name}', baseName(it.name)).replaceAll('{n}', String(i + 1).padStart(Math.max(2, n), '0')).replaceAll('{date}', ymd(it.date))); let f = `${b}.${ext}`, k = 2; while (used.has(f.toLowerCase())) f = `${b}-${k++}.${ext}`; used.add(f.toLowerCase()); return f; });
}
async function save() {
  const pr = progress(T('Developing…', 'กำลังปรับรูป…')), list = names(), blobs = [], { type, q, size } = st.out;
  try {
    for (let i = 0; i < st.items.length; i++) { aborted(pr.signal); pr.set(i / st.items.length, `${i + 1} / ${st.items.length}`); const c = await develop(st.items[i], size); blobs.push(await canvasBlob(c, type, q)); c.width = 1; }
    let f; const view1 = h('img', { src: URL.createObjectURL(blobs[0]), alt: '' });
    if (blobs.length === 1) f = new File([blobs[0]], list[0], { type: blobs[0].type }); else { const Z = new (await jszip())(); blobs.forEach((b, i) => Z.file(list[i], b)); f = new File([await Z.generateAsync({ type: 'blob', compression: 'STORE' })], `photos-${blobs.length}.zip`, { type: 'application/zip' }); }
    dirty = false; resultCard(result, f, view1, blobs.length === 1 ? [[T('Open in Photo Studio', 'เปิดใน Photo Studio'), () => toPhoto(f)]] : []);
  } finally { pr.close(); }
}
async function report() {
  const pr = progress(T('Making the report…', 'กำลังสร้างรายงาน…')), W = 794, H = 1123, M = 48, per = st.rep.per, cols = per >= 4 ? 2 : 1, rows = per / cols, pages = [], b = st.brand;
  try {
    const F = await fabricReady(); await Promise.all([loadFont(b.heading), loadFont(b.body)]);
    const text = (s, left, top, width, o) => new F.ThaiBox(s, { left, top, width, fontFamily: b.body, fontSize: 13, fill: '#33415C', lineHeight: 1.25, ...o }), total = Math.ceil(st.items.length / per), title = st.rep.title.trim() || T('Photo report', 'รายงานรูปภาพ');
    const g = mk(1, 1).getContext('2d'); g.font = `400 13px ${b.body}`;
    for (let p = 0; p < total; p++) {
      const s = new F.StaticCanvas(null, { width: W, height: H, renderOnAddRemove: false, enableRetinaScaling: false }); s.backgroundColor = '#ffffff';
      s.add(new F.Rect({ left: 0, top: 0, width: W, height: 8, fill: b.colors[0], strokeWidth: 0 }), text(title, M, 34, W - M * 2 - 150, { fontFamily: b.heading, fontWeight: '700', fontSize: 22, fill: b.colors[0] }), text([b.name, dateText(new Date(), false)].filter(Boolean).join(' · '), M, 68, W - M * 2 - 150, { fontSize: 12 }));
      if (st.logo) { const im = await F.FabricImage.fromURL(b.logos[0].src), k = Math.min(140 / im.width, 48 / im.height); im.set({ left: W - M - im.width * k, top: 32, scaleX: k, scaleY: k }); s.add(im); }
      const top = 104, cw = (W - M * 2 - (cols - 1) * 18) / cols, ch = (H - top - 56) / rows;
      for (let j = 0; j < per; j++) {
        const i = p * per + j, it = st.items[i]; if (!it) break; aborted(pr.signal); pr.set(i / st.items.length, `${i + 1} / ${st.items.length}`);
        const label = [`${i + 1}. ${it.caption || baseName(it.name)}`, dateText(it.date)].filter(Boolean).join('\n'), lines = wrapText(g, label, cw - 4).slice(0, 4).length, cap = lines * 17 + 14, c = await develop(it, 1500), k = Math.min(cw / c.width, (ch - cap - 8) / c.height), x = M + (j % cols) * (cw + 18), y = top + Math.floor(j / cols) * ch;
        const im = await F.FabricImage.fromURL(c.toDataURL('image/jpeg', 0.86)); im.set({ left: x + (cw - c.width * k) / 2, top: y, scaleX: k, scaleY: k }); s.add(im, text(label, x, y + c.height * k + 6, cw, {}));
      }
      s.add(text(T(`Page ${p + 1} of ${total}`, `หน้า ${p + 1} จาก ${total}`), M, H - 36, W - M * 2, { fontSize: 11, textAlign: 'right' })); s.renderAll(); pages.push({ canvas: s, w: W, h: H, bg: '#ffffff' });
    }
    const f = new File([await toPdf(pages, { title })], `${safeName(title)}.pdf`, { type: 'application/pdf' }), im = h('img', { src: pages[0].canvas.toDataURL({ format: 'jpeg', multiplier: 0.8 }), alt: '' }); pages.forEach((x) => x.canvas.dispose());
    resultCard(result, f, im, [[T('Open in PDF Studio', 'เปิดใน PDF Studio'), () => openPdf(f)]]);
  } finally { pr.close(); }
}

const peek = btn(T('Hold to see the original', 'กดค้างเพื่อดูต้นฉบับ'), null, 'st-sm', { id: 'f-peek' });
for (const [e, v] of [['pointerdown', true], ['pointerup', false], ['pointerleave', false], ['keydown', true], ['keyup', false]]) peek.addEventListener(e, (ev) => { if (/^key/.test(e) && ev.key !== ' ' && ev.key !== 'Enter') return; if (st.peek !== v) { st.peek = v; draw(); } });
const more = h('input', { type: 'file', accept: 'image/*,.heic,.heif', multiple: true, hidden: true, onchange: (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) add(f); } });
first.append(dropArea(T('Drop your photos here, or click to choose', 'ลากรูปมาวางที่นี่ หรือคลิกเพื่อเลือก'), T('A whole folder at once: JPG, PNG, WebP, HEIC', 'เลือกทั้งโฟลเดอร์ได้: JPG, PNG, WebP, HEIC'), 'image/*,.heic,.heif', true, add));
work.append(h('div', { class: 'k-cols', style: { marginTop: '1rem' } }, h('div', { class: 'k-stack' }, h('div', { class: 'k-stage' }, view), info,
  h('div', { class: 'k-row' }, peek, btn(T('Turn', 'หมุน'), () => { cur().rot = (cur().rot + 90) % 360; draw(); }, 'st-sm', { id: 'f-turn' }), btn(T('Add photos', 'เพิ่มรูป'), () => more.click(), 'st-sm'), btn(T('Take out this photo', 'เอารูปนี้ออก'), () => { st.items.splice(st.cur, 1); if (!st.items.length) { work.hidden = true; first.hidden = false; dirty = false; return; } strip(); pickPhoto(Math.min(st.cur, st.items.length - 1)); }, 'st-sm st-danger', { id: 'f-out' })), caption, stripBox), side), more);
host.append(first, work, result); pageDrop(add); warnLeave(() => dirty && st.items.length > 1);
(async () => {
  const brandIn = async () => { st.brand = await getBrand(); st.logo = st.brand.logos[0] ? await loadImg(st.brand.logos[0].src).catch(() => null) : null; };
  await brandIn(); onBrand(async () => { await brandIn(); if (st.items.length) draw(); });
  window.__photodev = { st, draw }; await receive('photo-developer', (s) => add([s.file])); host.dataset.ready = '1';
})();
