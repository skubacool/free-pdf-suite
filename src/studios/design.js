// Design Studio and Animation Maker: multi-page layouts, brand kit, vector PDF, PNG, SVG, GIF, MP4.
import { T, $, h, btn, field, select, check, slider, fail, progress, dialog, pageDrop, receive, onBrand, loadScript, VENDOR, loadFont, fontBytes, fontSelect, fontOf, THAI_RANGE, THAI_FALLBACK, getBrand, readData, loadImg, imageFile, isImage, canvasBlob, jszip, safeName, baseName, resultCard, sendTo, toPhoto, toPdf as openPdf, kvGet, kvSet, words, aborted, download } from './appkit.js';
import { SIZES, TEMPLATES } from './designtpl.js';
import { toPdf } from './vecpdf.js';
import { encodeCanvas } from './vengine.js';
import { EFFECTS, pose, settleTime } from './motion.js';
import { fabricReady } from './fabkit.js';

const host = $('#app'), ANIM = host.dataset.mode === 'animate', AUTO = `autosave:${ANIM ? 'anim' : 'design'}`;
const KEEP = ['name', 'anim', 'delay', 'dur', 'locked'], SM = 'st-sm';
const doc = { name: T('My design', 'งานออกแบบ'), w: 794, h: 1123, pt: 0.75, print: true, pages: [] };
let F, c, cur = 0, zoom = 1, zoomK = 1, brand, hist = [], hi = -1, quiet = false, tab = ANIM ? 'move' : 'style', saveT, typeT;
const blank = () => ({ json: { version: '7.4.0', objects: [], background: '#ffffff' }, dur: 5, thumb: '' });
const unit = () => Math.min(doc.w, doc.h) / 100;

const text = (s, o) => new F.ThaiBox(s, { fontFamily: brand.body, fontSize: 32, fill: '#12233F', lineHeight: 1.25, fontWeight: '400', ...o });
/** Build a starter layout as a StaticCanvas. */
async function build(id, w, hh) {
  const tpl = TEMPLATES.find((t) => t[0] === id), C = brand.colors, b = { p: C[0], s: C[1] || C[0], a: C[3] || C[1] || C[0], name: brand.name, contact: brand.contact }, { bg, objs } = tpl[3](w, hh, b), out = [];
  await Promise.all([loadFont(brand.heading), loadFont(brand.body)]);
  for (const o of objs) {
    if (o.logo) {
      if (!brand.logos[0]) continue;
      const im = await F.FabricImage.fromURL(brand.logos[0].src), k = Math.min(o.w / im.width, o.h / im.height);
      im.set({ left: o.left, top: o.top + (o.h - im.height * k) / 2, scaleX: k, scaleY: k, anim: 'fade', delay: 0, dur: 0.6 }); out.push(im); continue;
    }
    const { type, hd, anim, delay, text: s, ...r } = o;
    if (anim) { r.anim = anim; r.delay = delay ?? +(out.length * 0.15).toFixed(2); r.dur = 0.7; }
    out.push(type === 'Textbox' ? text(s, { ...r, fontFamily: hd ? brand.heading : brand.body, fontWeight: hd ? '700' : '400' }) : new F[type](r));
  }
  const sc = new F.StaticCanvas(null, { width: w, height: hh, renderOnAddRemove: false, enableRetinaScaling: false });
  sc.backgroundColor = bg; sc.add(...out); sc.renderAll(); return sc;
}

// ---- pages, undo, autosave ----
const ready = async (j) => { const fams = new Set(), walk = (o) => { if (o.fontFamily) fams.add(o.fontFamily); (o.objects || []).forEach(walk); }; walk(j); await Promise.all([...fams].map((f) => loadFont(f).catch(() => {}))); };
function store() {
  const p = doc.pages[cur]; if (!p) return; p.json = c.toObject(KEEP);
  try { p.thumb = c.toDataURL({ format: 'jpeg', quality: 0.7, multiplier: 148 / doc.h / zoom }); } catch (_) { /* keep the old one */ }
}
function changed() {
  if (quiet) return;
  store(); hist = hist.slice(0, hi + 1); hist.push(JSON.stringify({ w: doc.w, h: doc.h, pt: doc.pt, print: doc.print, cur, pages: doc.pages })); if (hist.length > 40) hist.shift();
  hi = hist.length - 1; buttons(); pagesBar();
  clearTimeout(saveT); saveT = setTimeout(() => kvSet(AUTO, { name: doc.name, data: hist[hi], at: Date.now() }).catch(() => {}), 800);
}
async function travel(d) {
  if (!hist[hi + d]) return;
  hi += d; const s = JSON.parse(hist[hi]); Object.assign(doc, { w: s.w, h: s.h, pt: s.pt, print: s.print, pages: s.pages });
  await show(Math.min(s.cur, s.pages.length - 1), false); buttons();
}
async function show(i, keep = true) {
  if (keep) store();
  cur = i; quiet = true; c.discardActiveObject();
  try { await ready(doc.pages[i].json); await c.loadFromJSON(doc.pages[i].json); c.getObjects().forEach(applyLock); } finally { quiet = false; }
  fit(); pagesBar(); inspect();
}
function fit() {
  const W = Math.max(200, stage.clientWidth - 34), H = Math.max(200, stage.clientHeight - 34);
  zoom = Math.min(W / doc.w, H / doc.h, 3) * zoomK; c.setDimensions({ width: doc.w * zoom, height: doc.h * zoom }); c.setZoom(zoom); c.requestRenderAll();
}
const applyLock = (o) => { const v = !!o.locked; o.set({ lockMovementX: v, lockMovementY: v, lockScalingX: v, lockScalingY: v, lockRotation: v, hasControls: !v, editable: !v }); };
function buttons() { undoB.disabled = hi < 1; redoB.disabled = hi >= hist.length - 1; }
const EMPTY = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==';
function pagesBar() {
  const w = `${Math.round((74 * doc.w) / doc.h)}px`, multi = doc.pages.length > 1;
  pages.replaceChildren(
    ...doc.pages.map((p, i) => h('button', { type: 'button', class: `d-page ${i === cur ? 'on' : ''}`, 'aria-label': T(`Page ${i + 1}`, `หน้า ${i + 1}`), onclick: () => i !== cur && show(i).catch(fail) }, h('img', { src: p.thumb || EMPTY, alt: '', style: { width: w } }))),
    btn(T('+ Page', '+ หน้า'), () => insertPage(blank()), SM, { id: 'd-addpage' }), btn(T('Copy page', 'ทำสำเนาหน้า'), () => { store(); insertPage(JSON.parse(JSON.stringify(doc.pages[cur]))); }, SM),
    ...(multi ? [btn('←', () => shift(-1), SM, { 'aria-label': T('Move page earlier', 'เลื่อนหน้าไปก่อน') }), btn('→', () => shift(1), SM, { 'aria-label': T('Move page later', 'เลื่อนหน้าไปหลัง') }), btn(T('Delete page', 'ลบหน้า'), async () => { doc.pages.splice(cur, 1); await show(Math.max(0, cur - 1), false); changed(); }, 'st-sm st-danger')] : []));
}
async function insertPage(p) { store(); doc.pages.splice(cur + 1, 0, p); await show(cur + 1, false); changed(); }
function shift(d) { const j = cur + d; if (j < 0 || j >= doc.pages.length) return; store(); [doc.pages[cur], doc.pages[j]] = [doc.pages[j], doc.pages[cur]]; cur = j; changed(); }

// ---- adding things ----
function place(o) {
  const n = c.size() % 6;
  o.set({ left: (doc.w - o.getScaledWidth()) / 2 + n * unit(), top: (doc.h - o.getScaledHeight()) / 2 + n * unit() });
  if (ANIM && !o.anim) Object.assign(o, { anim: 'fade', delay: +(c.size() * 0.2).toFixed(1), dur: 0.7 });
  o.setCoords(); c.add(o); c.setActiveObject(o); c.requestRenderAll();
}
async function addText(big) {
  const fam = big ? brand.heading : brand.body; await loadFont(fam);
  place(text(big ? T('Heading', 'หัวเรื่อง') : T('Write your text here', 'พิมพ์ข้อความที่นี่'), { width: doc.w * 0.6, fontSize: Math.round(unit() * (big ? 9 : 4)), fontFamily: fam, fontWeight: big ? '700' : '400', fill: big ? brand.colors[0] : '#33415C' }));
}
const starPts = (R, r) => Array.from({ length: 10 }, (_, i) => { const a = (Math.PI * i) / 5 - Math.PI / 2, q = i % 2 ? r : R; return { x: R + q * Math.cos(a), y: R + q * Math.sin(a) }; });
const col = (i, d) => brand.colors[i] || d;
const shapes = {
  rect: (u) => new F.Rect({ width: u * 40, height: u * 24, fill: col(1, '#1F5FBF') }), round: (u) => new F.Rect({ width: u * 40, height: u * 24, rx: u * 3, ry: u * 3, fill: col(1, '#1F5FBF') }),
  circle: (u) => new F.Ellipse({ rx: u * 15, ry: u * 15, fill: col(2, '#0E7C66') }), triangle: (u) => new F.Triangle({ width: u * 30, height: u * 26, fill: col(3, '#F2A900') }), star: (u) => new F.Polygon(starPts(u * 16, u * 6.5), { fill: col(3, '#F2A900') }),
  line: (u) => new F.Line([0, 0, u * 50, 0], { stroke: brand.colors[0], strokeWidth: Math.max(1, u * 0.6) }),
  arrow: (u) => { const L = u * 45, s = u * 1.1; return new F.Polygon([[0, s * 1.6], [L - s * 4, s * 1.6], [L - s * 4, 0], [L, s * 2.4], [L - s * 4, s * 4.8], [L - s * 4, s * 3.2], [0, s * 3.2]].map(([x, y]) => ({ x, y })), { fill: brand.colors[0] }); },
};
const SHAPE_NAMES = [['rect', T('Box', 'กล่อง')], ['round', T('Rounded', 'มุมมน')], ['circle', T('Circle', 'วงกลม')], ['triangle', T('Triangle', 'สามเหลี่ยม')], ['star', T('Star', 'ดาว')], ['line', T('Line', 'เส้น')], ['arrow', T('Arrow', 'ลูกศร')]];
async function addPicture(src, name) {
  let o = null; const svg = /^data:image\/svg/.test(src);
  if (svg) {
    const r = await F.loadSVGFromString(await (await fetch(src)).text()).catch(() => null), ok = r ? r.objects.filter(Boolean) : [];
    if (ok.length) o = F.util.groupSVGElements(ok, r.options);
  }
  if (!o) {
    const im = await loadImg(src), iw = im.naturalWidth || 800, ih = im.naturalHeight || 800, k = Math.min(1, 3500 / Math.max(iw, ih));
    if (k < 1 || svg) { const cc = h('canvas', { width: Math.round(iw * k), height: Math.round(ih * k) }); cc.getContext('2d').drawImage(im, 0, 0, cc.width, cc.height); src = cc.toDataURL(/^data:image\/jpe?g/.test(src) ? 'image/jpeg' : 'image/png', 0.92); }
    o = await F.FabricImage.fromURL(src);
  }
  o.name = name || ''; o.scale(Math.min((doc.w * 0.6) / o.width, (doc.h * 0.6) / o.height)); place(o);
}
async function openFiles(files) {
  for (const f of files) {
    try {
      if (/\.updesign$/i.test(f.name)) { await openProject(JSON.parse(await f.text()), baseName(f.name)); continue; }
      if (!isImage(f)) throw new Error(T('Add pictures (JPG, PNG, SVG) or a saved design.', 'เพิ่มได้เฉพาะรูป (JPG, PNG, SVG) หรืองานที่บันทึกไว้'));
      if (app.hidden) await fresh('square');
      await addPicture(await readData(/\.svg$/i.test(f.name) ? new Blob([f], { type: 'image/svg+xml' }) : await imageFile(f)), f.name);
    } catch (e) { fail(e); }
  }
}
async function addQr() {
  const inp = h('input', { class: 'st-input', type: 'text', placeholder: 'https://' });
  if (!(await dialog(T('QR code', 'คิวอาร์โค้ด'), field(T('Web address or text', 'ที่อยู่เว็บหรือข้อความ'), inp))) || !inp.value.trim()) return;
  await loadScript('https://cdn.jsdelivr.net/npm/qrcode@1.4.4/build/qrcode.min.js');
  const q = window.QRCode.create(inp.value.trim(), { errorCorrectionLevel: 'M' }), n = q.modules.size; let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.modules.data[y * n + x]) d += `M${x} ${y}L${x + 1} ${y}L${x + 1} ${y + 1}L${x} ${y + 1}Z`;
  const g = new F.Group([new F.Rect({ left: 0, top: 0, width: n + 8, height: n + 8, fill: '#ffffff', strokeWidth: 0 }), new F.Path(d, { left: 4, top: 4, fill: '#000000', strokeWidth: 0 })]);
  g.name = 'QR'; g.scale((unit() * 26) / (n + 8)); place(g);
}

// ---- changing things ----
const active = () => c.getActiveObject(), kindOf = (o) => (o ? o.type.toLowerCase() : ''), many = (o) => kindOf(o) === 'activeselection';
const each = (fn) => { const o = active(); if (!o) return; (many(o) ? o.getObjects() : [o]).forEach(fn); o.setCoords(); c.requestRenderAll(); };
function setP(k, v, done = true) {
  const go = (x) => { if (kindOf(x) === 'group' && (k === 'fill' || k === 'stroke')) x.getObjects().forEach(go); else { x.set(k, v); x.dirty = true; if (x.group) x.group.dirty = true; } };
  each((o) => { go(o); if (o.initDimensions && /font|char|lineHeight/.test(k)) { o.dynamicMinWidth = 0; o.initDimensions(); o.setCoords(); } }); if (done) changed();
}
const colorIn = (val, label, input, done) => h('input', { type: 'color', class: 'k-sw', value: /^#[0-9a-f]{6}$/i.test(val) ? val : '#ffffff', 'aria-label': label, oninput: (e) => input(e.target.value), onchange: done });
const swatch = (label, val, key, none = true) => field(label, h('div', { class: 'k-chips' }, colorIn(val, label, (v) => setP(key, v, false), () => changed()),
  brand.colors.map((k) => h('button', { type: 'button', class: 'k-sw', style: { background: k }, 'aria-label': `${label} ${k}`, onclick: () => { setP(key, k); inspect(); } })),
  none && h('button', { type: 'button', class: 'k-sw', style: { background: 'linear-gradient(135deg,#fff 45%,#B42318 46%,#B42318 54%,#fff 55%)' }, 'aria-label': `${label}: ${T('none', 'ไม่มี')}`, onclick: () => { setP(key, 'transparent'); inspect(); } })));
function align(how) {
  const o = active(); if (!o) return; const r = o.getBoundingRect();
  const [k, d] = { l: ['left', -r.left], c: ['left', (doc.w - r.width) / 2 - r.left], r: ['left', doc.w - r.width - r.left], t: ['top', -r.top], m: ['top', (doc.h - r.height) / 2 - r.top], b: ['top', doc.h - r.height - r.top] }[how];
  o.set(k, o[k] + d); o.setCoords(); c.requestRenderAll(); changed();
}
const layer = (m) => { each((o) => c[m](o)); changed(); };
async function duplicate() {
  const o = active(); if (!o) return; const list = many(o) ? [...o.getObjects()] : [o]; quiet = true;
  try {
    c.discardActiveObject(); const made = [];
    for (const x of list) { const k = await x.clone(KEEP); k.set({ left: x.left + unit() * 3, top: x.top + unit() * 3 }); k.setCoords(); c.add(k); made.push(k); }
    c.setActiveObject(made.length > 1 ? new F.ActiveSelection(made, { canvas: c }) : made[0]);
  } finally { quiet = false; }
  c.requestRenderAll(); changed(); inspect();
}
function del() { const o = active(); if (!o || o.isEditing) return; const list = many(o) ? [...o.getObjects()] : [o]; quiet = true; c.discardActiveObject(); c.remove(...list); quiet = false; c.requestRenderAll(); changed(); inspect(); }
function group() {
  const o = active(); if (!o) return; quiet = true;
  if (many(o)) { const k = [...o.getObjects()]; c.discardActiveObject(); c.remove(...k); const g = new F.Group(k); c.add(g); c.setActiveObject(g); } else if (kindOf(o) === 'group') { c.discardActiveObject(); const k = o.removeAll(); c.remove(o); c.add(...k); c.setActiveObject(new F.ActiveSelection(k, { canvas: c })); }
  quiet = false; c.requestRenderAll(); changed(); inspect();
}
function fillPage(o) { const k = Math.max(doc.w / o.width, doc.h / o.height); o.set({ scaleX: k, scaleY: k, angle: 0, left: (doc.w - o.width * k) / 2, top: (doc.h - o.height * k) / 2 }); c.sendObjectToBack(o); o.setCoords(); c.requestRenderAll(); changed(); }
function roundPic(o) {
  const s = Math.min(o.width, o.height); o.set({ cropX: (o.cropX || 0) + (o.width - s) / 2, cropY: (o.cropY || 0) + (o.height - s) / 2, width: s, height: s });
  o.clipPath = new F.Circle({ radius: s / 2, originX: 'center', originY: 'center', left: 0, top: 0, strokeWidth: 0 }); o.dirty = true; o.setCoords(); c.requestRenderAll(); changed();
}
async function resize() {
  let id = 'square', scale = true;
  const sel = select(SIZES.map((s) => [s[0], `${s[1]} (${s[2]})`]), id, (v) => { id = v; }, { id: 'd-newsize' });
  if (!(await dialog(T('Change size', 'เปลี่ยนขนาด'), h('div', { class: 'k-stack' }, field(T('New size', 'ขนาดใหม่'), sel), check(T('Rescale everything to fit', 'ย่อขยายทุกอย่างให้พอดี'), true, (v) => { scale = v; }))))) return;
  store(); const s = SIZES.find((x) => x[0] === id), k = Math.min(s[3] / doc.w, s[4] / doc.h), dx = (s[3] - doc.w * k) / 2, dy = (s[4] - doc.h * k) / 2;
  if (scale) for (const p of doc.pages) for (const x of p.json.objects) {
    const shape = kindOf(x) === 'rect', wide = shape && x.left <= 1 && x.width * x.scaleX >= doc.w - 2, tall = shape && x.top <= 1 && x.height * x.scaleY >= doc.h - 2;
    x.left = x.left * k + dx; x.top = x.top * k + dy; x.scaleX *= k; x.scaleY *= k;
    if (wide) { x.left = 0; x.scaleX = s[3] / x.width; } // full-width bars stay full width
    if (tall) { x.top = 0; x.scaleY = s[4] / x.height; }
  }
  Object.assign(doc, { w: s[3], h: s[4], pt: s[6] || 0.75, print: s[5] === 'print' }); await show(cur, false); changed();
}

// ---- inspector ----
const numIn = (v, on, attrs) => h('input', { class: 'st-input', type: 'number', value: v, onchange: (e) => on(+e.target.value || 0), ...attrs });
function pageTab() {
  const bg = (k) => { c.backgroundColor = k; c.requestRenderAll(); }, L = T('Background', 'พื้นหลัง');
  return [field(L, h('div', { class: 'k-chips' }, colorIn(c.backgroundColor, L, bg, () => changed()), brand.colors.concat('#ffffff').map((k) => h('button', { type: 'button', class: 'k-sw', style: { background: k }, 'aria-label': `${L} ${k}`, onclick: () => { bg(k); changed(); } })))),
    h('p', { class: 'k-note' }, `${doc.w} × ${doc.h}`), btn(T('Change size', 'เปลี่ยนขนาด'), () => resize().catch(fail), SM, { id: 'd-resize' }), h('p', { class: 'k-note' }, T('Click something on the page to change it. Double-click text to type.', 'คลิกสิ่งที่อยู่บนหน้าเพื่อแก้ไข ดับเบิลคลิกข้อความเพื่อพิมพ์'))];
}
function styleTab(o) {
  const t = kindOf(o), isT = t === 'textbox', im = t === 'image', out = [];
  if (isT) out.push(field(T('Font', 'ฟอนต์'), fontSelect(o.fontFamily, (v) => loadFont(v).then(() => { F.cache.clearFontCache(); setP('fontFamily', v); }).catch(fail), { id: 'd-font' })),
    h('div', { class: 'd-two' }, field(T('Size', 'ขนาด'), numIn(Math.round(o.fontSize * o.scaleX), (v) => { each((x) => x.set({ width: x.width * x.scaleX, scaleX: 1, scaleY: 1 })); setP('fontSize', v || 12); }, { min: 4, max: 900, id: 'd-size' })), field(T('Align', 'จัดข้อความ'), select([['left', T('Left', 'ซ้าย')], ['center', T('Centre', 'กลาง')], ['right', T('Right', 'ขวา')]], o.textAlign, (v) => setP('textAlign', v), { id: 'd-align' }))),
    h('div', { class: 'k-row' }, btn('B', () => setP('fontWeight', +o.fontWeight >= 600 || o.fontWeight === 'bold' ? '400' : '700'), SM, { style: 'font-weight:700', 'aria-label': T('Bold', 'ตัวหนา') }), btn('I', () => setP('fontStyle', o.fontStyle === 'italic' ? 'normal' : 'italic'), SM, { style: 'font-style:italic', 'aria-label': T('Italic', 'ตัวเอียง') }), btn('U', () => setP('underline', !o.underline), SM, { style: 'text-decoration:underline', 'aria-label': T('Underline', 'ขีดเส้นใต้') })),
    slider(T('Line spacing', 'ระยะบรรทัด'), 0.8, 2.5, 0.05, o.lineHeight, (v, d) => setP('lineHeight', v, d)), slider(T('Letter spacing', 'ระยะตัวอักษร'), 0, 400, 10, o.charSpacing || 0, (v, d) => setP('charSpacing', v, d)));
  if (!im && t !== 'line') out.push(swatch(isT ? T('Text colour', 'สีข้อความ') : T('Fill', 'สีพื้น'), o.fill, 'fill', !isT));
  if (!isT) out.push(swatch(T('Outline', 'เส้นขอบ'), o.stroke, 'stroke'), slider(T('Outline width', 'ความหนาเส้น'), 0, Math.max(10, Math.round(unit() * 4)), 0.5, o.strokeWidth || 0, (v, d) => setP('strokeWidth', v, d)));
  if (t === 'rect') out.push(slider(T('Round corners', 'มุมโค้ง'), 0, Math.round(unit() * 20), 1, o.rx || 0, (v, d) => { setP('rx', v, false); setP('ry', v, d); }));
  if (im) out.push(h('div', { class: 'k-row' }, btn(T('Fill the page', 'เต็มหน้า'), () => fillPage(o), SM), btn(T('Round', 'วงกลม'), () => roundPic(o), SM)));
  const place6 = [['l', '⇤', T('Left', 'ซ้าย')], ['c', '↔', T('Centre', 'กลาง')], ['r', '⇥', T('Right', 'ขวา')], ['t', '⤒', T('Top', 'บน')], ['m', '↕', T('Middle', 'กึ่งกลาง')], ['b', '⤓', T('Bottom', 'ล่าง')]];
  out.push(slider(T('Opacity', 'ความทึบ'), 0, 1, 0.05, o.opacity, (v, d) => setP('opacity', v, d), (v) => `${Math.round(v * 100)}%`),
    check(T('Soft shadow', 'เงานุ่ม'), !!o.shadow, (v) => { each((x) => { x.set('shadow', v ? new F.Shadow({ color: 'rgba(18,35,63,.35)', blur: unit() * 2, offsetX: 0, offsetY: unit() * 0.6 }) : null); x.dirty = true; }); changed(); }),
    field(T('Place on the page', 'จัดตำแหน่งบนหน้า'), h('div', { class: 'k-chips' }, place6.map(([k, s, l]) => btn(s, () => align(k), SM, { title: l, 'aria-label': l, 'data-align': k })))),
    h('div', { class: 'k-row' }, btn(T('To front', 'ไว้หน้าสุด'), () => layer('bringObjectToFront'), SM), btn(T('To back', 'ไว้หลังสุด'), () => layer('sendObjectToBack'), SM), btn(T('Copy', 'ทำซ้ำ'), () => duplicate().catch(fail), SM, { id: 'd-dup' }),
      (many(o) || t === 'group') && btn(t === 'group' ? T('Ungroup', 'แยกกลุ่ม') : T('Group', 'รวมกลุ่ม'), group, SM), btn(o.locked ? T('Unlock', 'ปลดล็อก') : T('Lock', 'ล็อก'), () => { const v = !o.locked; each((x) => { x.locked = v; applyLock(x); }); changed(); inspect(); }, SM), btn(T('Delete', 'ลบ'), del, 'st-sm st-danger', { id: 'd-del' })));
  return out;
}
function moveTab(o) {
  const p = doc.pages[cur] || blank();
  return [field(T('This page lasts (seconds)', 'หน้านี้แสดงนาน (วินาที)'), numIn(p.dur, (v) => { p.dur = Math.max(0.5, Math.min(60, v || 5)); changed(); }, { min: 0.5, max: 60, step: 0.5, id: 'd-dur' })),
    ...(o && !many(o) ? [field(T('How it arrives', 'รูปแบบการปรากฏ'), select(EFFECTS, o.anim || 'none', (v) => { o.anim = v; if (o.dur == null) { o.dur = 0.7; o.delay = 0; } changed(); preview(); }, { id: 'd-effect' })), slider(T('Starts after (seconds)', 'เริ่มหลังจาก (วินาที)'), 0, p.dur, 0.1, o.delay || 0, (v, d) => { o.delay = v; if (d) changed(); }), slider(T('Takes (seconds)', 'ใช้เวลา (วินาที)'), 0.1, 3, 0.1, o.dur || 0.7, (v, d) => { o.dur = v; if (d) changed(); })]
      : [h('p', { class: 'k-note' }, T('Choose something on the page, then pick how it arrives.', 'เลือกสิ่งที่อยู่บนหน้า แล้วเลือกรูปแบบการปรากฏ'))]),
    h('div', { class: 'k-row' }, btn(T('Play', 'เล่น'), preview, 'st-primary', { id: 'd-play' }), btn(T('Animate everything', 'ใส่ให้ทุกชิ้น'), () => { c.getObjects().forEach((x, i) => { x.anim = x.anim && x.anim !== 'none' ? x.anim : 'up'; x.delay = +(i * 0.2).toFixed(1); x.dur = 0.7; }); changed(); inspect(); preview(); }, SM))];
}
function inspect() {
  if (quiet) return; const o = active();
  const tabs = [['style', T('Style', 'รูปแบบ')], ['move', T('Animate', 'เคลื่อนไหว')], ['page', T('Page', 'หน้า')]], body = tab === 'move' ? moveTab(o) : tab === 'page' || !o ? pageTab() : styleTab(o);
  side.replaceChildren(h('div', { class: 'k-tabs', role: 'tablist' }, tabs.map(([id, l]) => h('button', { type: 'button', role: 'tab', id: `d-tab-${id}`, 'aria-selected': String(id === tab), onclick: () => { tab = id; inspect(); } }, l))), ...body.filter(Boolean));
}
let playing = null;
function settle() { if (!playing) return; cancelAnimationFrame(playing); playing = null; pose(c.getObjects(), Infinity); quiet = false; c.renderAll(); }
function preview() {
  if (playing) return;
  quiet = true; c.discardActiveObject(); const t0 = performance.now(), L = settleTime(c.getObjects()) + 0.3;
  const f = (now) => { const t = Math.max(0, (now - t0) / 1000); if (t > L) { settle(); inspect(); return; } pose(c.getObjects(), t, doc.w, doc.h); c.renderAll(); playing = requestAnimationFrame(f); };
  playing = requestAnimationFrame(f);
}

// ---- output ----
async function stat(p, k = 1) {
  await ready(p.json); const s = new F.StaticCanvas(null, { width: Math.round(doc.w * k), height: Math.round(doc.h * k), renderOnAddRemove: false, enableRetinaScaling: false });
  await s.loadFromJSON(p.json); s.setZoom(k); s.renderAll(); return s;
}
const bitmap = async (p, k) => { const s = await stat(p, k), e = s.getElement(), o = h('canvas', { width: e.width, height: e.height }); o.getContext('2d').drawImage(e, 0, 0); s.dispose(); return o; };
async function exportAs() {
  settle(); c.discardActiveObject(); store();
  let kind = ANIM ? 'mp4' : doc.print ? 'pdf' : 'png', k = doc.print ? 3 : 1, bleed = false;
  const size = field(T('Size', 'ขนาด'), select([[1, '1×'], [2, '2×'], [3, '3×'], [4, '4×']], k, (v) => { k = +v; }, { id: 'd-scale' })), bl = check(T('Add 3 mm bleed for a print shop', 'เผื่อตัดตก 3 มม. สำหรับโรงพิมพ์'), false, (v) => { bleed = v; }, { id: 'd-bleed' });
  const upd = () => { size.hidden = !['png', 'jpg'].includes(kind); bl.hidden = kind !== 'pdf'; };
  const sel = select([['pdf', T('PDF (print, sharp at any size)', 'PDF (งานพิมพ์ คมชัดทุกขนาด)')], ['png', T('PNG picture', 'รูป PNG')], ['jpg', T('JPG picture', 'รูป JPG')], ['svg', T('SVG (vector, this page)', 'SVG (เวกเตอร์ หน้านี้)')], ['mp4', T('MP4 video with movement', 'วิดีโอ MP4 แบบเคลื่อนไหว')], ['gif', T('GIF with movement', 'GIF เคลื่อนไหว')], ['proj', T('Editable design file', 'ไฟล์งานที่แก้ต่อได้')]], kind, (v) => { kind = v; upd(); }, { id: 'd-kind' }); upd();
  if (!(await dialog(T('Export', 'ส่งออก'), h('div', { class: 'k-stack' }, field(T('File type', 'ชนิดไฟล์'), sel), size, bl), [['go', T('Export', 'ส่งออก')]]))) return;
  const name = safeName(doc.name), pr = progress(T('Exporting…', 'กำลังส่งออก…')), img = (x) => h('img', { src: typeof x === 'string' ? x : URL.createObjectURL(x), alt: '' });
  try {
    let f, view = null, next = [];
    if (kind === 'proj') { f = new File([JSON.stringify({ app: 'upmypdf-design', v: 1, name: doc.name, w: doc.w, h: doc.h, pt: doc.pt, print: doc.print, pages: doc.pages })], `${name}.updesign`, { type: 'application/json' }); download(f, f.name); }
    else if (kind === 'pdf') {
      const ps = []; for (const p of doc.pages) ps.push({ canvas: await stat(p), w: doc.w, h: doc.h, bg: p.json.background });
      f = new File([await toPdf(ps, { title: doc.name, bleed: bleed ? ((3 / 25.4) * 72) / doc.pt : 0, scale: doc.pt })], `${name}.pdf`, { type: 'application/pdf' }); ps.forEach((p) => p.canvas.dispose()); view = img(doc.pages[0].thumb); next = [[T('Open in PDF Studio', 'เปิดใน PDF Studio'), () => openPdf(f)]];
    } else if (kind === 'svg') { const s = await stat(doc.pages[cur]); f = new File([await svg(s)], `${name}.svg`, { type: 'image/svg+xml' }); view = img(f); } else if (kind === 'png' || kind === 'jpg') {
      const type = kind === 'png' ? 'image/png' : 'image/jpeg', blobs = [], z = Math.min(k, Math.max(1, Math.sqrt(6e7 / (doc.w * doc.h))));
      for (let i = 0; i < doc.pages.length; i++) { aborted(pr.signal); pr.set(i / doc.pages.length); blobs.push(await canvasBlob(await bitmap(doc.pages[i], z), type, 0.93)); }
      if (blobs.length === 1) { f = new File([blobs[0]], `${name}.${kind}`, { type }); next = [[T('Open in Photo Studio', 'เปิดใน Photo Studio'), () => toPhoto(f)]]; } else { const Z = new (await jszip())(); blobs.forEach((b, i) => Z.file(`${name}-${i + 1}.${kind}`, b)); f = new File([await Z.generateAsync({ type: 'blob' })], `${name}.zip`, { type: 'application/zip' }); }
      view = img(blobs[0]);
    } else { f = await movie(kind, name, pr); if (kind === 'gif') view = img(f); else { view = h('video', { src: URL.createObjectURL(f), controls: true, loop: true, playsinline: true }); next = [[T('Use in Video Studio', 'ใช้ใน Video Studio'), () => sendTo('video-studio', f)]]; } }
    resultCard(result, f, view, next);
  } finally { pr.close(); }
}
async function svg(s) {
  const used = new Set(), walk = (o) => { if (o.fontFamily) used.add(`${o.fontFamily}|${+o.fontWeight >= 600 || o.fontWeight === 'bold'}`); if (o.getObjects) o.getObjects().forEach(walk); }; s.getObjects().forEach(walk); let css = '';
  for (const k of used) { const [fam, b] = k.split('|'), d = await readData(new Blob([await fontBytes(fam, b === 'true')], { type: 'font/ttf' })); css += `@font-face{font-family:"${fam}";font-weight:${b === 'true' ? 700 : 400};src:url(${d})}`; if (!fontOf(fam).thai) css += `@font-face{font-family:"${fam}";font-weight:${b === 'true' ? 700 : 400};unicode-range:${THAI_RANGE};src:url(${await readData(new Blob([await fontBytes(THAI_FALLBACK, b === 'true')], { type: 'font/ttf' }))})}`; }
  const out = s.toSVG(); s.dispose(); return css ? out.replace(/(<svg[^>]*>)/, `$1<style>${css}</style>`) : out;
}
async function movie(kind, name, pr) {
  const gif = kind === 'gif', k = Math.min(1, (gif ? 800 : 1920) / Math.max(doc.w, doc.h)), fps = gif ? 12 : 30, W = Math.round((doc.w * k) / 2) * 2, H = Math.round((doc.h * k) / 2) * 2, durs = doc.pages.map((p) => p.dur || 5), total = durs.reduce((a, b) => a + b, 0), stats = [];
  for (const p of doc.pages) stats.push(await stat(p, k));
  const draw = (g, t) => { let i = 0, a = 0; while (i < durs.length - 1 && t >= a + durs[i] - 1e-6) { a += durs[i]; i++; } const s = stats[i]; pose(s.getObjects(), t - a, doc.w, doc.h); s.renderAll(); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(s.getElement(), 0, 0, W, H); };
  try {
    if (!gif) return await encodeCanvas({ w: W, h: H, fps, dur: total, draw, name, signal: pr.signal, onprogress: (x) => pr.set(x) });
    const G = await import(/* @vite-ignore */ `${location.origin}${VENDOR}gifenc.mjs`), e = G.GIFEncoder(), g = h('canvas', { width: W, height: H }).getContext('2d', { willReadFrequently: true }), n = Math.max(1, Math.round(total * fps)); let pend = null, key = null, hold = 0;
    const put = () => { if (!pend) return; const pal = G.quantize(pend, 256); e.writeFrame(G.applyPalette(pend, pal), W, H, { palette: pal, delay: Math.round((hold * 1000) / fps) }); };
    for (let i = 0; i < n; i++) { // frames that do not change are held, not repeated
      aborted(pr.signal); draw(g, i / fps); const d = g.getImageData(0, 0, W, H).data, now = new Uint32Array(d.buffer); let same = !!key; for (let j = 0; same && j < now.length; j++) if (now[j] !== key[j]) same = false;
      if (same) hold++; else { put(); pend = d; key = now; hold = 1; } if (i % 3 === 0) { pr.set(i / n); await new Promise((r) => setTimeout(r)); }
    }
    put(); e.finish(); return new File([e.bytes()], `${name}.gif`, { type: 'image/gif' });
  } finally { stats.forEach((s) => s.dispose()); }
}

// ---- starting ----
async function begin(o) {
  Object.assign(doc, { w: +o.w, h: +o.h, pt: +o.pt || 0.75, print: !!o.print, pages: o.pages, name: o.name || doc.name }); title.value = doc.name;
  startBox.hidden = true; app.hidden = false; result.hidden = true; zoomK = 1; hist = []; hi = -1; await show(0, false); changed();
}
const fresh = (id) => { const s = SIZES.find((x) => x[0] === id); return begin({ w: s[3], h: s[4], pt: s[6], print: s[5] === 'print', pages: [blank()], name: s[1] }); };
async function useTemplate(id) { const t = TEMPLATES.find((x) => x[0] === id), s = SIZES.find((x) => x[0] === t[2]), sc = await build(id, s[3], s[4]), p = blank(); p.json = sc.toObject(KEEP); sc.dispose(); await begin({ w: s[3], h: s[4], pt: s[6], print: s[5] === 'print', pages: [p], name: t[1] }); }
async function openProject(j, name) {
  if (!j || j.app !== 'upmypdf-design' || !Array.isArray(j.pages) || !j.pages.length || !(j.w > 0 && j.h > 0)) throw new Error(T('This is not a saved design.', 'ไฟล์นี้ไม่ใช่งานออกแบบที่บันทึกไว้'));
  const clean = (o) => { if (o.src && !/^data:image\//.test(o.src)) o.src = EMPTY; (o.objects || []).forEach(clean); if (o.clipPath) clean(o.clipPath); }; // a shared file may not call other servers
  j.pages.forEach((p) => { clean(p.json); p.thumb = /^data:image\//.test(p.thumb) ? p.thumb : ''; }); await begin({ ...j, name: j.name || name });
}
function snapLines() { // gentle snapping to the page centre, edges and other objects (hold Alt to switch off)
  let lines = [];
  c.on('object:moving', ({ target: o, e }) => {
    lines = []; if (e && e.altKey) return;
    const r = o.getBoundingRect(), d = 6 / zoom, xs = [0, doc.w / 2, doc.w], ys = [0, doc.h / 2, doc.h];
    c.getObjects().forEach((x) => { if (x === o || (o.getObjects && o.getObjects().includes(x))) return; const q = x.getBoundingRect(); xs.push(q.left, q.left + q.width / 2, q.left + q.width); ys.push(q.top, q.top + q.height / 2, q.top + q.height); });
    const near = (mine, all) => { let b = null; for (const m of mine) for (const v of all) if (Math.abs(v - m) < d && (!b || Math.abs(v - m) < Math.abs(b[0]))) b = [v - m, v]; return b; };
    const a = near([r.left, r.left + r.width / 2, r.left + r.width], xs), b = near([r.top, r.top + r.height / 2, r.top + r.height], ys);
    if (a) { o.left += a[0]; lines.push([a[1], 0, a[1], doc.h]); } if (b) { o.top += b[0]; lines.push([0, b[1], doc.w, b[1]]); }
  });
  c.on('after:render', () => { if (!lines.length) return; const g = c.getContext(), k = c.getRetinaScaling() * zoom; g.save(); g.setTransform(k, 0, 0, k, 0, 0); g.strokeStyle = '#1F5FBF'; g.lineWidth = 1 / zoom; lines.forEach((l) => { g.beginPath(); g.moveTo(l[0], l[1]); g.lineTo(l[2], l[3]); g.stroke(); }); g.restore(); });
  const off = () => { if (lines.length) { lines = []; c.requestRenderAll(); } }; c.on('object:modified', off); c.on('mouse:up', off);
}
function keys(e) {
  if (app.hidden || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
  const m = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), o = active(); if (o && o.isEditing) return; const does = (fn) => { e.preventDefault(); Promise.resolve(fn()).catch(fail); };
  if (m && k === 'z') does(() => travel(e.shiftKey ? 1 : -1)); else if (m && k === 'y') does(() => travel(1)); else if (m && k === 'd') does(duplicate); else if (m && k === 'g') does(group);
  else if (m && k === 'a') does(() => { c.discardActiveObject(); const l = c.getObjects().filter((x) => !x.locked); if (l.length) c.setActiveObject(new F.ActiveSelection(l, { canvas: c })); c.requestRenderAll(); });
  else if ((k === 'delete' || k === 'backspace') && o) does(del);
  else if (/^arrow/.test(k) && o && !o.locked) does(() => { const d = e.shiftKey ? 10 : 1; o.set({ left: o.left + (k === 'arrowleft' ? -d : k === 'arrowright' ? d : 0), top: o.top + (k === 'arrowup' ? -d : k === 'arrowdown' ? d : 0) }); o.setCoords(); c.requestRenderAll(); clearTimeout(typeT); typeT = setTimeout(changed, 300); });
}

const title = h('input', { class: 'st-input', value: doc.name, 'aria-label': T('Name', 'ชื่องาน'), oninput: (e) => { doc.name = e.target.value; } });
const undoB = btn('↶', () => travel(-1).catch(fail), SM, { id: 'd-undo', title: 'Ctrl+Z', 'aria-label': T('Undo', 'เลิกทำ') }), redoB = btn('↷', () => travel(1).catch(fail), SM, { id: 'd-redo', title: 'Ctrl+Y', 'aria-label': T('Redo', 'ทำซ้ำ') });
const stage = h('div', { class: 'k-stage d-stage' }), side = h('div', { class: 'st-card st-edge k-stack d-side', id: 'd-side' }), pages = h('div', { class: 'd-pages' }), result = h('div', { hidden: true, id: 'd-result', style: { marginTop: '1rem' } }), startBox = h('div', {}), app = h('div', { hidden: true, id: 'd-app' });
const pick = h('input', { type: 'file', accept: 'image/*,.updesign,.heic', multiple: true, hidden: true, id: 'd-file', onchange: (e) => { const f = [...e.target.files]; e.target.value = ''; openFiles(f); } });

async function home() {
  const auto = await kvGet(AUTO), grid = h('div', { class: 'd-sizes' }), list = ANIM ? ['banner', 'promo', 'event', 'notice', 'report'] : TEMPLATES.map((t) => t[0]);
  startBox.append(h('div', { class: 'st-card st-edge k-stack' }, h('h2', {}, T('Start from a layout', 'เริ่มจากแบบสำเร็จ')), grid, h('h2', {}, T('Or a blank page', 'หรือหน้าเปล่า')),
    h('div', { class: 'd-sizes' }, SIZES.filter((s) => !ANIM || s[5] === 'screen').map((s) => h('button', { type: 'button', 'data-size': s[0], onclick: () => fresh(s[0]).catch(fail) }, s[1], h('small', {}, s[2])))),
    h('div', { class: 'k-row' }, auto && btn(T('Continue my last design', 'ทำงานล่าสุดต่อ'), () => begin({ ...JSON.parse(auto.data), name: auto.name }).catch(fail), 'st-primary', { id: 'd-continue' }), btn(T('Open a saved design', 'เปิดงานที่บันทึกไว้'), () => pick.click()), h('a', { class: 'st-btn', href: '../brand-kit/' }, T('Set up my brand kit', 'ตั้งค่าชุดแบรนด์')))));
  for (const id of list) {
    const t = TEMPLATES.find((x) => x[0] === id), s = SIZES.find((x) => x[0] === t[2]), im = h('img', { alt: '', src: EMPTY });
    grid.append(h('button', { type: 'button', 'data-tpl': id, onclick: () => useTemplate(id).catch(fail) }, im, t[1], h('small', {}, s[2])));
    build(id, s[3], s[4]).then((sc) => { im.src = sc.toDataURL({ format: 'png', multiplier: 280 / Math.max(s[3], s[4]) }); sc.dispose(); }).catch(fail);
  }
}
(async () => {
  try {
    brand = await getBrand(); F = await fabricReady();
    const el = h('canvas', { id: 'd-canvas' }); stage.append(el); c = new F.Canvas(el, { preserveObjectStacking: true, backgroundColor: '#ffffff' });
    const logoBox = h('div', { class: 'k-stack' });
    const logos = () => logoBox.replaceChildren(...(brand.logos.length ? [h('h2', {}, T('My logos', 'โลโก้ของฉัน')), h('div', { class: 'd-tools' }, brand.logos.map((l) => h('button', { type: 'button', class: 'st-btn st-sm', title: l.name, onclick: () => addPicture(l.src, l.name).catch(fail) }, h('img', { src: l.src, alt: l.name, style: { maxWidth: '100%', maxHeight: '34px' } }))))] : []));
    logos();
    const z = (k) => () => { zoomK = k ? zoomK * k : 1; fit(); };
    app.append(
      h('div', { class: 'k-row', style: { marginBottom: '.6rem' } }, title, undoB, redoB, btn('−', z(0.8), SM, { 'aria-label': T('Zoom out', 'ย่อ') }), btn(T('Fit', 'พอดี'), z(0), SM), btn('+', z(1.25), SM, { 'aria-label': T('Zoom in', 'ขยาย') }), h('span', { class: 'k-grow' }),
        btn(T('New', 'ใหม่'), () => { settle(); app.hidden = true; startBox.hidden = false; result.hidden = true; }, SM), btn(T('Export', 'ส่งออก'), () => exportAs().catch(fail), 'st-primary', { id: 'd-export' })),
      h('div', { class: 'd-app' },
        h('div', { class: 'st-card k-stack d-side' }, h('h2', {}, T('Add', 'เพิ่ม')), h('div', { class: 'd-tools' }, btn(T('Heading', 'หัวเรื่อง'), () => addText(true).catch(fail), SM, { id: 'd-heading' }), btn(T('Text', 'ข้อความ'), () => addText(false).catch(fail), SM, { id: 'd-text' }), btn(T('Picture', 'รูปภาพ'), () => pick.click(), SM), btn('QR', () => addQr().catch(fail), SM, { id: 'd-qr' }), SHAPE_NAMES.map(([k, l]) => btn(l, () => place(shapes[k](unit())), SM, { 'data-shape': k }))),
          logoBox),
        h('div', { style: { minWidth: 0 } }, stage, pages), side));
    host.append(pick, startBox, app, result); snapLines();
    ['object:added', 'object:removed', 'object:modified'].forEach((e) => c.on(e, changed)); c.on('text:changed', () => { clearTimeout(typeT); typeT = setTimeout(changed, 400); });
    ['selection:created', 'selection:updated', 'selection:cleared', 'object:modified'].forEach((e) => c.on(e, inspect)); c.on('mouse:down', settle);
    addEventListener('resize', () => !app.hidden && fit()); addEventListener('keydown', keys); pageDrop(openFiles);
    await home(); onBrand(async () => { brand = await getBrand(); loadFont(brand.heading).catch(() => {}); logos(); if (!app.hidden) return; startBox.replaceChildren(); await home(); });
    await receive(ANIM ? 'animation-maker' : 'design-studio', (s) => openFiles([s.file]));
    window.__design = { doc, c, F, changed, useTemplate, fresh }; host.dataset.ready = '1';
  } catch (e) { fail(e); }
})();
