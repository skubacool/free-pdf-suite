// Image Optimiser (/compress-image/): makes pictures small for e-mail or for a fast website while the
// measured likeness stays high. The work runs in imgopt-worker.js; this file is the page.
import { $, h, T, TH, btn, field, select, check, dropArea, pageDrop, toast, fail, dialog, download, fmtBytes, baseName, safeName, imageFile, jszip, receive, keep, kvGet, kvSet, loadImg } from './appkit.js';

const app = $('#app'), IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const MAX = 100, SIZES = [480, 960, 1600], EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' };
const st = { mode: 'small', level: 'same', format: { small: 'same', web: 'webp' }, width: { small: 0, web: 1920 }, sizes: true };
const items = []; let round = 0;

// ---- workers: a few pictures at a time, so a long list never freezes the page ----
const pool = [], waiting = []; let ids = 0;
const POOL = IOS || matchMedia('(max-width:820px)').matches ? 1 : Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));
function pump() {
  while (waiting.length) {
    let w = pool.find((x) => !x.job); if (!w) { if (pool.length >= POOL) return; w = { el: new Worker('/assets/js/imgopt-worker.js?v=2', { type: 'module' }) }; pool.push(w); }
    const job = waiting.shift(); if (job.dead()) { job.rej(Object.assign(new Error('stopped'), { name: 'AbortError' })); continue; }
    w.job = job; const free = () => { w.job = null; pump(); };
    w.el.onmessage = ({ data: m }) => { if (m.ask) { draw(m).then((r) => w.el.postMessage({ reply: m.ask, ...r }, r.px ? [r.px] : []), () => w.el.postMessage({ reply: m.ask, error: 'read' })); return; } if (m.id !== job.msg.id || m.step) return; free(); if (m.ok) job.res(m); else job.rej(new Error(m.error)); };
    w.el.onerror = (e) => { e.preventDefault(); pool.splice(pool.indexOf(w), 1); w.el.terminate(); w.job = null; job.rej(new Error('worker')); pump(); };
    w.el.postMessage(job.msg);
  }
}
/** Drawing for workers that cannot do it themselves (see imgopt-worker.js). */
async function draw({ blob, w, h: hh }) {
  const url = URL.createObjectURL(blob);
  try {
    const im = await loadImg(url); if (!w) return { w: im.naturalWidth, h: im.naturalHeight };
    let s = im, sw = im.naturalWidth, sh = im.naturalHeight, c;
    do { const a = Math.max(w, sw >> 1), b = Math.max(hh, sh >> 1), last = sw < w * 2 || sh < hh * 2; c = document.createElement('canvas'); c.width = last ? w : a; c.height = last ? hh : b; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(s, 0, 0, c.width, c.height); s = c; sw = c.width; sh = c.height; if (last) break; } while (sw !== w || sh !== hh);
    const px = c.getContext('2d').getImageData(0, 0, w, hh).data.buffer; c.width = c.height = 0; return { px };
  } finally { URL.revokeObjectURL(url); }
}
const run = (msg, dead) => new Promise((res, rej) => { waiting.push({ msg: { ...msg, id: ++ids }, dead, res, rej }); pump(); });
function stopOld() { for (const w of pool.slice()) if (w.job && w.job.dead()) { const j = w.job; w.el.terminate(); pool.splice(pool.indexOf(w), 1); j.rej(Object.assign(new Error('stopped'), { name: 'AbortError' })); } }

const say = (e) => ({
  read: T('This picture could not be opened. The file may be damaged.', 'เปิดรูปนี้ไม่ได้ ไฟล์อาจเสียหาย'),
  worker: T('This picture is too large for this device, or the browser is too old. Try a smaller picture or a recent browser.', 'รูปใหญ่เกินไปสำหรับเครื่องนี้ หรือเบราว์เซอร์เก่าเกินไป ลองใช้รูปเล็กลงหรือเบราว์เซอร์รุ่นใหม่'),
}[e.message] || T('This picture could not be made smaller. Try again, or use another browser.', 'ลดขนาดรูปนี้ไม่ได้ ลองอีกครั้งหรือใช้เบราว์เซอร์อื่น'));

/** Pictures this page must not touch: re-encoding would lose the movement or the vector shapes. */
async function refuse(f, buf) {
  const b = new Uint8Array(buf, 0, Math.min(buf.byteLength, 4096)), s = String.fromCharCode(...b);
  if (/^GIF8/.test(s)) return T('GIF files are not supported here.', 'หน้านี้ไม่รองรับไฟล์ GIF');
  if (/\.svg$/i.test(f.name) || /svg/.test(f.type)) return T('SVG is already a small format for the web. Use it as it is.', 'SVG เป็นไฟล์ขนาดเล็กสำหรับเว็บอยู่แล้ว ใช้ได้เลย');
  if (/^\x89PNG/.test(s) && s.includes('acTL')) return T('Moving PNG pictures are not supported.', 'ไม่รองรับ PNG แบบเคลื่อนไหว');
  if (/^RIFF....WEBP/s.test(s) && s.includes('ANIM')) return T('Moving WebP pictures are not supported.', 'ไม่รองรับ WebP แบบเคลื่อนไหว');
  return null;
}
const sniff = (buf) => { const b = new Uint8Array(buf, 0, Math.min(12, buf.byteLength)), s = String.fromCharCode(...b); return s.startsWith('\x89PNG') ? 'image/png' : b[0] === 0xFF && b[1] === 0xD8 ? 'image/jpeg' : /^RIFF....WEBP/s.test(s) ? 'image/webp' : /ftypavi[fs]/.test(s) ? 'image/avif' : ''; };

// ---- one picture ----
const format = () => st.format[st.mode], width = () => st.width[st.mode], many = () => st.mode === 'web' && st.sizes;
async function work(it) {
  const r = ++it.run, dead = () => it.run !== r || it.gone; it.outs = null; it.err = ''; it.busy = true; row(it); sum();
  try {
    if (!it.buf) {
      const f = await imageFile(it.file), buf = await f.arrayBuffer(), no = await refuse(f, buf); if (no) { it.err = no; return; }
      it.type = sniff(buf) || f.type || 'image/png'; it.converted = f !== it.file; it.buf = buf;
    }
    const top = width(), widths = [...(many() ? SIZES.filter((w) => !top || w < top) : []), top];
    const m = await run({ buf: it.buf, type: it.type, format: format(), level: st.level, widths, maxPx: IOS ? 16e6 : 6e7 }, dead); if (dead()) return;
    it.w0 = m.w0; it.h0 = m.h0; const big = m.outs[m.outs.length - 1];
    it.outs = m.outs.map((o) => ({ ...o, blob: new Blob([o.buf], { type: o.type }), buf: null }));
    it.shrunk = big.w < m.w0; it.kept = false;
    if (!it.shrunk && big.type === it.type && !it.converted && it.outs[it.outs.length - 1].blob.size >= it.file.size * 0.98) { it.outs[it.outs.length - 1] = { blob: it.file, type: it.type, w: m.w0, h: m.h0, score: 1 }; it.kept = true; }
  } catch (e) { if (dead() || e.name === 'AbortError') return; it.err = say(e); } finally { if (!dead()) { it.busy = false; row(it); sum(); } }
}
function redo() { round++; for (const it of items) it.run++; stopOld(); waiting.splice(0).forEach((j) => j.rej(Object.assign(new Error('stopped'), { name: 'AbortError' }))); items.forEach(work); kvSet('imgopt', { mode: st.mode, level: st.level, format: st.format, width: st.width, sizes: st.sizes }).catch(() => {}); }
const best = (it) => it.outs && it.outs[it.outs.length - 1];
const named = (it, o) => `${safeName(baseName(it.file.name))}${many() && it.outs.length > 1 ? `-${o.w}` : ''}.${EXT[o.type] || 'jpg'}`;
const looks = (o) => (o.score >= 0.9995 ? T('Exact copy', 'เหมือนต้นฉบับทุกจุด') : o.score >= 0.96 ? T('Looks the same', 'ดูเหมือนต้นฉบับ') : o.score >= 0.92 ? T('Very close', 'ใกล้เคียงมาก') : T('Some loss: compare it', 'คุณภาพลดลงบ้าง ควรเทียบดู'));

function row(it) {
  const o = best(it), pct = o ? Math.round((1 - o.blob.size / it.file.size) * 100) : 0;
  const info = it.err ? h('span', { class: 'o-err' }, it.err) : it.busy ? h('span', { class: 'st-muted' }, T('Working…', 'กำลังทำ…')) : o && [
    h('span', {}, fmtBytes(it.file.size), ' → ', h('b', {}, fmtBytes(o.blob.size))),
    h('span', { class: `st-chip ${pct > 0 ? 'ok' : ''}` }, it.kept ? T('Already small', 'เล็กอยู่แล้ว') : pct > 0 ? `−${pct}%` : `+${-pct}%`),
    h('span', { class: 'st-muted' }, [it.kept ? null : looks(o), `${o.w} × ${o.h}`, EXT[o.type].toUpperCase(), it.outs.length > 1 ? T(`${it.outs.length} sizes`, `${it.outs.length} ขนาด`) : null].filter(Boolean).join(' · '))];
  const heavy = o && !it.kept && o.type === 'image/png' && o.blob.size > 60000 && it.type === 'image/png' && pct < 40;
  const el = h('li', { class: 'o-row', 'data-state': it.err ? 'error' : it.busy ? 'busy' : 'done' }, h('img', { src: it.url, alt: '', loading: 'lazy' }),
    h('div', { class: 'o-info' }, h('strong', {}, it.file.name), h('div', { class: 'o-line' }, info), heavy ? h('p', { class: 'k-note' }, T('If this is a photo, WebP is usually much smaller than PNG. ', 'ถ้าเป็นรูปถ่าย WebP มักเล็กกว่า PNG มาก '), h('button', { type: 'button', class: 'o-link', onclick: () => { st.format[st.mode] = 'webp'; options(); redo(); } }, T('Use WebP', 'ใช้ WebP'))) : null),
    h('div', { class: 'k-row' }, o ? [it.kept ? null : btn(T('Compare', 'เทียบ'), () => compare(it), 'st-sm'), btn(T('Download', 'ดาวน์โหลด'), () => save([it]).catch(fail), 'st-sm')] : null, h('button', { type: 'button', class: 'c-x', 'aria-label': T(`Remove ${it.file.name}`, `เอา ${it.file.name} ออก`), onclick: () => remove(it) }, '×')));
  it.el.replaceWith(el); it.el = el;
}
function remove(it) { it.gone = true; stopOld(); URL.revokeObjectURL(it.url); it.el.remove(); items.splice(items.indexOf(it), 1); sum(); }

function sum() {
  const ok = items.filter(best), busy = items.filter((i) => i.busy).length; list.hidden = foot.hidden = !items.length;
  const a = ok.reduce((n, i) => n + i.file.size, 0), b = ok.reduce((n, i) => n + best(i).blob.size, 0), sec = (n) => { const s = n * 8 / 10e6; return s < 0.1 ? T('under 0.1 s', 'ไม่ถึง 0.1 วินาที') : `${s.toFixed(1)} ${T('s', 'วินาที')}`; };
  total.replaceChildren(...(ok.length ? [h('strong', {}, `${fmtBytes(a)} → ${fmtBytes(b)}`), ' ', h('span', { class: 'st-chip ok' }, `−${Math.max(0, Math.round((1 - b / a) * 100))}%`), h('div', { class: 'st-muted' }, T(`Loading time on a 10 Mbps connection: ${sec(a)} before, ${sec(b)} now`, `เวลาโหลดที่ความเร็ว 10 Mbps: เดิม ${sec(a)} ตอนนี้ ${sec(b)}`))] : []));
  prog.textContent = busy ? T(`${items.length - busy} of ${items.length} ready`, `เสร็จแล้ว ${items.length - busy} จาก ${items.length}`) : '';
  all.disabled = !ok.length || !!busy; code.disabled = all.disabled; code.hidden = st.mode !== 'web';
  all.textContent = ok.length > 1 || (ok[0] && ok[0].outs.length > 1) ? T('Download all (ZIP)', 'ดาวน์โหลดทั้งหมด (ZIP)') : T('Download', 'ดาวน์โหลด');
  app.dataset.busy = busy;
}
async function save(list) {
  const files = [], used = new Set(); // names are kept unique, also between photo.png and photo.jpg
  for (const it of list) for (const o of it.outs) { let n = named(it, o), i = 1; while (used.has(n.toLowerCase())) n = named(it, o).replace(/(\.\w+)$/, `-${++i}$1`); used.add(n.toLowerCase()); files.push([n, o.blob]); }
  if (files.length === 1) { const f = new File([files[0][1]], files[0][0], { type: files[0][1].type }); window.__result = f; keep(f); download(f, f.name); return; }
  const z = new (await jszip())(); files.forEach(([n, b]) => z.file(n, b, { compression: 'STORE' })); if (st.mode === 'web' && list.length > 1 || many()) z.file('html.txt', list.map(html).join('\n\n'));
  const out = await z.generateAsync({ type: 'blob' }); window.__result = out; download(out, list.length === 1 ? `${safeName(baseName(list[0].file.name))}.zip` : 'images.zip');
}

// ---- HTML for the website ----
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const src = (it, o) => `images/${encodeURIComponent(named(it, o))}`;
function html(it) {
  const o = best(it), alt = esc(baseName(it.file.name).replace(/[-_]+/g, ' ')), set = it.outs.length > 1 ? `\n     srcset="${it.outs.map((x) => `${src(it, x)} ${x.w}w`).join(',\n             ')}"\n     sizes="100vw"` : '';
  return `<img src="${src(it, o)}"${set}\n     width="${o.w}" height="${o.h}" alt="${alt}" loading="lazy" decoding="async">`;
}
async function showCode() {
  const text = items.filter(best).map(html).join('\n\n'), box = h('textarea', { class: 'st-input o-code', readonly: true, rows: 12, spellcheck: 'false', 'aria-label': 'HTML' }); box.value = text;
  const v = await dialog(T('HTML for your website', 'โค้ด HTML สำหรับเว็บไซต์'), h('div', { class: 'k-stack' }, box,
    h('ul', { class: 'k-note' }, h('li', {}, T('Put the pictures in a folder named "images", or change the address.', 'วางรูปในโฟลเดอร์ชื่อ "images" หรือแก้ที่อยู่ไฟล์ในโค้ด')), h('li', {}, T('For the large picture at the top of a page, remove loading="lazy" and add fetchpriority="high".', 'รูปใหญ่บนสุดของหน้า ให้ลบ loading="lazy" แล้วเพิ่ม fetchpriority="high"')), h('li', {}, T('If a picture fills only part of the page, change sizes, for example sizes="(min-width: 800px) 50vw, 100vw".', 'ถ้ารูปไม่ได้เต็มความกว้างหน้า ให้แก้ sizes เช่น sizes="(min-width: 800px) 50vw, 100vw"')), h('li', {}, T('Change alt to a short description of the picture.', 'แก้ alt เป็นคำบรรยายรูปสั้น ๆ')))), [['copy', T('Copy', 'คัดลอก')]]);
  if (v) { try { await navigator.clipboard.writeText(text); toast(T('Copied', 'คัดลอกแล้ว')); } catch (_) { toast(T('Copying was blocked. Select the text and copy it.', 'คัดลอกไม่ได้ กรุณาเลือกข้อความแล้วคัดลอกเอง'), true); } }
}

// ---- before / after with one line to drag ----
async function compare(it) {
  const o = best(it), a = URL.createObjectURL(new Blob([it.buf], { type: it.type })), b = URL.createObjectURL(o.blob);
  const top = h('img', { src: a, alt: T('Original', 'ต้นฉบับ') }), line = h('i'), pic = h('div', { class: 'o-cmp', style: { aspectRatio: `${o.w} / ${o.h}`, maxWidth: `min(100%, calc(52vh * ${o.w / o.h}))` } }, h('img', { src: b, alt: T('Smaller file', 'ไฟล์ที่ลดแล้ว') }), top, line);
  const set = (v) => { top.style.clipPath = `inset(0 ${100 - v}% 0 0)`; line.style.left = `${v}%`; };
  const range = h('input', { type: 'range', min: 0, max: 100, value: 50, 'aria-label': T('Move the line', 'เลื่อนเส้น'), oninput: (e) => set(+e.target.value) }); set(50);
  const wrap = h('div', { class: 'o-view' }, pic), zoom = check(T('Actual size', 'ขนาดจริง'), false, (on) => { pic.style.width = on ? `${o.w / devicePixelRatio}px` : ''; pic.style.maxWidth = on ? 'none' : `min(100%, calc(52vh * ${o.w / o.h}))`; });
  const p = dialog(it.file.name, h('div', { class: 'k-stack' }, h('div', { class: 'k-row' }, h('span', {}, `◀ ${T('Original', 'ต้นฉบับ')} ${fmtBytes(it.file.size)}`), h('span', { class: 'k-grow' }), h('span', {}, `${T('Now', 'ตอนนี้')} ${fmtBytes(o.blob.size)} ▶`)), wrap, range, zoom), [['dl', T('Download', 'ดาวน์โหลด')]]);
  $('dialog[open]').classList.add('o-wide');
  if (await p) await save([it]); URL.revokeObjectURL(a); URL.revokeObjectURL(b);
}

// ---- page ----
async function add(files) {
  await loaded;
  const room = MAX - items.length; if (files.length > room) toast(T(`Up to ${MAX} pictures at a time.`, `ใส่ได้ครั้งละไม่เกิน ${MAX} รูป`), true);
  for (const file of files.slice(0, room)) { const it = { file, url: URL.createObjectURL(file), el: h('li'), run: 0 }; items.push(it); list.append(it.el); work(it); }
}
const optBox = h('div', { class: 'k-stack' });
function options() {
  const set = (fn) => (v) => { fn(v); options(); redo(); }, web = st.mode === 'web';
  const tab = (m, l) => h('button', { type: 'button', role: 'tab', id: `o-${m}`, 'aria-selected': String(st.mode === m), onclick: () => { if (st.mode !== m) { st.mode = m; options(); redo(); } } }, l);
  optBox.replaceChildren(...[h('div', { class: 'k-tabs', role: 'tablist' }, tab('small', T('Smaller files', 'ลดขนาดไฟล์')), tab('web', T('For a website', 'สำหรับเว็บไซต์'))),
    h('div', { class: 'o-opts' },
      field(T('Quality', 'คุณภาพ'), select([['same', T('Looks the same', 'ดูเหมือนต้นฉบับ')], ['best', T('Highest quality', 'คุณภาพสูงสุด')], ['small', T('Smallest file', 'ไฟล์เล็กที่สุด')]], st.level, set((v) => { st.level = v; }), { id: 'o-level' })),
      field(T('Format', 'รูปแบบไฟล์'), select([['same', T('Same as original', 'เหมือนต้นฉบับ')], ['webp', T('WebP (small)', 'WebP (เล็ก)')], ['avif', T('AVIF (smallest)', 'AVIF (เล็กที่สุด)')], ['jpeg', 'JPG'], ['png', 'PNG']], format(), set((v) => { st.format[st.mode] = v; }), { id: 'o-format' })),
      field(T('Largest width', 'ความกว้างสูงสุด'), select([[0, T('Keep the size', 'คงขนาดเดิม')], ...[3840, 2560, 1920, 1280, 800].map((w) => [w, `${w} px`])], width(), set((v) => { st.width[st.mode] = +v; }), { id: 'o-width' }))),
    web ? check(T('Also make phone and tablet sizes (480, 960 and 1600 px)', 'ทำขนาดสำหรับมือถือและแท็บเล็ตด้วย (480, 960 และ 1600 px)'), st.sizes, set((v) => { st.sizes = v; }), { id: 'o-sizes' }) : null,
    format() === 'jpeg' ? h('p', { class: 'k-note' }, T('JPG has no transparency: see-through areas become white.', 'JPG ไม่มีพื้นโปร่งใส ส่วนที่โปร่งใสจะเป็นสีขาว')) : null].filter(Boolean));
}
const list = h('ul', { class: 'o-list', id: 'o-list', hidden: true }), total = h('div', { id: 'o-total' }), prog = h('span', { class: 'st-muted', role: 'status' });
const all = btn(T('Download all (ZIP)', 'ดาวน์โหลดทั้งหมด (ZIP)'), () => save(items.filter(best)).catch(fail), 'st-primary', { id: 'o-all' }), code = btn(T('HTML code', 'โค้ด HTML'), () => showCode().catch(fail), '', { id: 'o-code' });
const foot = h('div', { class: 'o-foot', hidden: true }, total, prog, code, all, btn(T('Clear', 'ล้าง'), () => { [...items].forEach(remove); }, '', { id: 'o-clear' }));

const loaded = (async () => {
  const o = await kvGet('imgopt'), F = ['same', 'webp', 'avif', 'jpeg', 'png'], W = [0, 3840, 2560, 1920, 1280, 800];
  if (o && ['small', 'web'].includes(o.mode)) {
    st.mode = o.mode; st.sizes = o.sizes !== false; if (['same', 'best', 'small'].includes(o.level)) st.level = o.level;
    for (const m of ['small', 'web']) { if (o.format && F.includes(o.format[m])) st.format[m] = o.format[m]; if (o.width && W.includes(o.width[m])) st.width[m] = o.width[m]; }
  }
  if (new URLSearchParams(location.search).get('for') === 'website') st.mode = 'web';
  options();
})();
// the input's name is the one app.js uses to hand over a file from another tool ("Keep going: Compress")
app.append(dropArea(T('Drop pictures here, or click to choose', 'ลากรูปมาวางที่นี่ หรือคลิกเพื่อเลือก'), T(`JPG, PNG, WebP, AVIF, HEIC. Up to ${MAX} at a time.`, `JPG, PNG, WebP, AVIF, HEIC ครั้งละไม่เกิน ${MAX} รูป`), 'image/*,.heic,.heif,.avif', true, add, 'file-imgcompress'), h('div', { class: 'st-card o-card' }, optBox), foot, list);
pageDrop(add); sum(); window.__opt = { st, items, html };
loaded.then(() => receive('compress-image', ({ file, more }) => add([file, ...more]))).catch(() => {}).then(() => { app.dataset.ready = '1'; });
