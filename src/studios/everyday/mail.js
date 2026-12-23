// Certificates and letters from a list: one design, one page (or letter) per row.
import { TH, T, h, btn, field, select, check, toast, input, area, card, row, grid, listInput, num } from './kit.js';
import { dropArea, download, fail, progress, aborted, jszip, safeName, loadFont, fontSelect, imageFile, isImage, readData, loadImg, fontOf } from '../appkit.js';
import { fabricReady } from '../fabkit.js';
import { toPdf } from '../vecpdf.js';
import { unique } from './files.js';
import { parseCsv } from './logic.js';

const A4 = [794, 1123], PT = 96 / 72;
const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');
const SAMPLE = T('Name\tCourse\tDate\nSomchai Jaidee\tFire safety\t23 December 2026\nSuda Rakngan\tFirst aid\t23 December 2026', 'ชื่อ\tหลักสูตร\tวันที่\nสมชาย ใจดี\tความปลอดภัยจากอัคคีภัย\t23 ธันวาคม 2569\nสุดา รักงาน\tการปฐมพยาบาล\t23 ธันวาคม 2569');
const K = T(['Name', 'Course', 'Date'], ['ชื่อ', 'หลักสูตร', 'วันที่']);

export function mailMerge() {
  const st = { rows: parseCsv(SAMPLE), at: 1, mode: 'cert', bg: null, border: true, land: true, one: true, nameBy: 0 };
  const letter = { text: T(`Date: {${K[2]}}\n\nDear {${K[0]}},\n\nThank you for joining the "{${K[1]}}" course.\n\nYours sincerely,`, `วันที่ {${K[2]}}\n\nเรียน คุณ{${K[0]}}\n\nขอขอบคุณที่เข้าร่วมอบรมหลักสูตร "{${K[1]}}"\n\nขอแสดงความนับถือ`), font: 'Sarabun', size: 16 };
  let F, cv, boxes = [], sel = null, turn = 0; const heads = () => (st.rows[0] || []).map((x) => x.trim()), people = () => st.rows.slice(1);
  const fill = (t, r) => { const hs = heads().map(norm); return t.replace(/\{([^{}\n]+)\}/g, (m, k) => { const i = hs.indexOf(norm(k)); return i < 0 ? m : (r[i] || '').trim(); }); };
  const missing = () => { const hs = heads().map(norm), t = st.mode === 'cert' ? boxes.map((b) => b.tpl).join('\n') : letter.text; return [...new Set([...t.matchAll(/\{([^{}\n]+)\}/g)].map((m) => m[1]).filter((k) => !hs.includes(norm(k))))]; };
  const size = () => (st.mode === 'cert' && st.land ? [A4[1], A4[0]] : A4);
  const spec = (tpl, y, sz, bold, color = '#12233F', font = 'Sarabun') => ({ tpl, x: 0.5, y, size: sz, bold, color, font, w: 0.8, align: 'center' });
  boxes = [spec(T('Certificate of completion', 'ประกาศนียบัตร'), 0.2, 40, true, '#1F5FBF', 'Kanit'), spec(T('This is to certify that', 'ขอมอบประกาศนียบัตรฉบับนี้ให้ไว้เพื่อแสดงว่า'), 0.36, 18, false), spec(`{${K[0]}}`, 0.47, 38, true, '#12233F', 'Kanit'), spec(T(`has completed the course "{${K[1]}}"`, `ได้ผ่านการอบรมหลักสูตร "{${K[1]}}"`), 0.6, 20, false), spec(T(`{${K[2]}}`, `ให้ไว้ ณ วันที่ {${K[2]}}`), 0.72, 16, false)];
  const make = (b, text, W, H, fit) => { const o = new F.ThaiBox(text || ' ', { width: W * b.w, fontSize: b.size * PT, fontFamily: b.font, fontWeight: b.bold ? 'bold' : 'normal', fill: b.color, textAlign: b.align, lineHeight: 1.15 }); if (fit) { let s = o.fontSize; while ((o.textLines.length > 2 || o.width > W * b.w + 1) && s > 8) { s -= 1; o.set({ fontSize: s, width: W * b.w }); o.initDimensions(); } } o.set({ left: b.x * W - (W * b.w) / 2, top: b.y * H - o.height / 2 }); return o; };
  const backdrop = (c, W, H) => { if (st.bg) { const im = new F.FabricImage(st.bg, { selectable: false, evented: false }), k = Math.min(W / st.bg.naturalWidth, H / st.bg.naturalHeight); im.set({ scaleX: k, scaleY: k, left: (W - st.bg.naturalWidth * k) / 2, top: (H - st.bg.naturalHeight * k) / 2 }); c.add(im); } else if (st.mode === 'cert' && st.border) for (const [d, sw, col] of [[28, 6, '#1F5FBF'], [42, 1.5, '#F2A900']]) c.add(new F.Rect({ left: d, top: d, width: W - d * 2, height: H - d * 2, fill: 'transparent', stroke: col, strokeWidth: sw, selectable: false, evented: false })); };
  const fonts = () => Promise.all([...new Set(st.mode === 'cert' ? boxes.map((b) => b.font) : [letter.font])].map((f) => loadFont(f)));
  /** The finished pages of one row. */
  const pages = (r) => {
    const [W, H] = size(), blank = () => { const c = new F.StaticCanvas(undefined, { width: W, height: H, backgroundColor: '#fff', renderOnAddRemove: false }); backdrop(c, W, H); return c; };
    if (st.mode === 'cert') { const c = blank(); for (const b of boxes) { const t = fill(b.tpl, r); if (t.trim()) c.add(make(b, t, W, H, true)); } return [c]; }
    const M = 96, opt = { width: W - M * 2, fontSize: letter.size * PT, fontFamily: letter.font, fill: '#000', lineHeight: 1.35 }, all = new F.ThaiBox(fill(letter.text, r) || ' ', opt), lh = all.getHeightOfLine(0), per = Math.max(1, Math.floor((H - M * 2) / lh)), out = [];
    for (let i = 0; i < all.textLines.length; i += per) { const c = blank(); c.add(new F.ThaiBox(all.textLines.slice(i, i + per).join('\n'), { ...opt, left: M, top: M, width: W - M * 2 + 4 })); out.push(c); } return out;
  };

  const stage = h('div', { class: 'e-stage' }), el = h('canvas', { id: 'e-stage' }), still = h('img', { class: 'e-still', hidden: true, alt: T('Preview', 'ตัวอย่าง') }), note = h('p', { class: 'k-note', 'aria-live': 'polite', id: 'e-mnote' }), who = h('span', { class: 'k-note' }); stage.append(el, still);
  const refresh = async () => {
    const me = ++turn; try { F = F || (await fabricReady()); await fonts(); } catch (e) { fail(e); return; } if (me !== turn) return;
    const [W, H] = size(), k = Math.min(1, (stage.clientWidth || 600) / W), r = people()[st.at - 1], miss = missing(), n = people().length;
    who.textContent = n ? `${st.at} / ${num(n)}` : T('The list is empty', 'รายการว่าง'); note.className = miss.length ? 'o-err' : 'k-note'; note.textContent = miss.length ? `${T('No column with this heading', 'ไม่มีคอลัมน์ชื่อนี้')}: ${miss.join(', ')}` : st.mode === 'cert' ? T('Drag the text to move it. Click it to change it.', 'ลากข้อความเพื่อย้าย คลิกเพื่อแก้ไข') : ''; go.disabled = !n || !!miss.length;
    if (st.mode === 'cert') {
      if (!cv) { cv = new F.Canvas(el, { selection: false, preserveObjectStacking: true }); cv.on('object:modified', ({ target: o }) => { const b = o.box; if (!b) return; const [w, hh] = size(); b.x = (o.left + o.width / 2) / w; b.y = (o.top + o.height / 2) / hh; }); cv.on('selection:created', pick); cv.on('selection:updated', pick); cv.on('selection:cleared', () => { sel = null; props(); }); }
      cv.wrapperEl.hidden = false; still.hidden = true; const keep = sel; cv.off('selection:cleared'); cv.clear(); cv.backgroundColor = '#fff'; cv.setDimensions({ width: W * k, height: H * k }); cv.setZoom(k); backdrop(cv, W, H);
      for (const b of boxes) { const o = make(b, r ? fill(b.tpl, r) : b.tpl, W, H, true); o.set({ editable: false, hasControls: false, box: b }); cv.add(o); if (b === keep) cv.setActiveObject(o); } cv.on('selection:cleared', () => { sel = null; props(); }); cv.requestRenderAll();
    } else { if (cv) cv.wrapperEl.hidden = true; const ps = pages(r || []); ps[0].renderAll(); still.src = ps[0].toDataURL({ multiplier: 1.3 }); still.hidden = false; if (ps.length > 1) note.textContent = `${ps.length} ${T('pages', 'หน้า')}`; ps.forEach((c) => c.dispose()); }
    window.__mail = { boxes, st, n };
  };
  const pick = ({ selected }) => { const b = selected && selected[0] && selected[0].box; if (b && b !== sel) { sel = b; props(); } };
  let slow; const soon = () => { clearTimeout(slow); slow = setTimeout(refresh, 200); };
  const panel = h('div', { class: 'k-stack' }), chips = (ta, set) => h('div', { class: 'k-chips' }, heads().filter(Boolean).map((c) => btn(`{${c}}`, () => { const a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? a; ta.setRangeText(`{${c}}`, a, b, 'end'); set(ta.value); ta.focus(); }, 'st-sm')));
  const props = () => {
    if (st.mode === 'letter') { const ta = area({ rows: 12, id: 'e-letter' }, (v) => { letter.text = v; soon(); }); ta.value = letter.text; panel.replaceChildren(field(T('Letter text', 'ข้อความในจดหมาย'), ta), h('p', { class: 'k-note' }, T('Click a column to put it where the cursor is:', 'คลิกชื่อคอลัมน์เพื่อใส่ตรงเคอร์เซอร์:')), chips(ta, (v) => { letter.text = v; soon(); }), grid(field(T('Font', 'ฟอนต์'), fontSelect(letter.font, (v) => { letter.font = v; refresh(); })), field(T('Size', 'ขนาด'), input({ type: 'number', min: 8, max: 40, value: letter.size }, (v) => { letter.size = Math.min(40, Math.max(8, +v || 16)); soon(); })))); return; }
    const kids = [row(btn(T('Add text', 'เพิ่มข้อความ'), () => { const b = spec(T('New text', 'ข้อความใหม่'), 0.85, 18, false); boxes.push(b); sel = b; props(); refresh(); }, '', { id: 'e-addtext' }), check(T('Landscape', 'แนวนอน'), st.land, (v) => { st.land = v; refresh(); }), st.bg ? btn(T('Remove background', 'ลบพื้นหลัง'), () => { st.bg = null; props(); refresh(); }) : check(T('Border', 'กรอบ'), st.border, (v) => { st.border = v; refresh(); })),
      dropArea(T('Use my own background (JPG or PNG)', 'ใช้พื้นหลังของฉัน (JPG หรือ PNG)'), '', 'image/*', false, async ([f]) => { try { if (!isImage(f)) throw new Error(T('Choose a picture.', 'กรุณาเลือกรูปภาพ')); const im = await loadImg(await readData(await imageFile(f))); let out = im; const m = 3508 / Math.max(im.naturalWidth, im.naturalHeight); if (m < 1) { const c = h('canvas', { width: Math.round(im.naturalWidth * m), height: Math.round(im.naturalHeight * m) }); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); out = await loadImg(c.toDataURL('image/jpeg', 0.92)); } st.bg = out; st.land = out.naturalWidth >= out.naturalHeight; props(); refresh(); } catch (e) { fail(e); } }, 'e-bg')];
    if (sel) { const b = sel, ta = area({ rows: 2, id: 'e-btext' }, (v) => { b.tpl = v; soon(); }); ta.value = b.tpl; kids.push(h('div', { class: 'e-sel k-stack' }, field(T('Selected text', 'ข้อความที่เลือก'), ta), chips(ta, (v) => { b.tpl = v; soon(); }), grid(field(T('Font', 'ฟอนต์'), fontSelect(b.font, (v) => { b.font = v; refresh(); })), field(T('Size', 'ขนาด'), input({ type: 'number', min: 6, max: 200, value: b.size, id: 'e-bsize' }, (v) => { b.size = Math.min(200, Math.max(6, +v || 18)); soon(); })), field(T('Colour', 'สี'), h('input', { type: 'color', value: b.color, class: 'st-input', oninput: (e) => { b.color = e.target.value; soon(); } })), field(T('Align', 'จัดแนว'), select([['left', T('Left', 'ซ้าย')], ['center', T('Centre', 'กลาง')], ['right', T('Right', 'ขวา')]], b.align, (v) => { b.align = v; refresh(); }))), row(check(T('Bold', 'ตัวหนา'), b.bold, (v) => { b.bold = v; refresh(); }), btn(T('Centre on the page', 'จัดกลางหน้า'), () => { b.x = 0.5; refresh(); }, 'st-sm'), btn(T('Delete', 'ลบ'), () => { boxes = boxes.filter((x) => x !== b); sel = null; props(); refresh(); }, 'st-sm st-danger')))); }
    panel.replaceChildren(...kids);
  };
  const go = btn(T('Make the files', 'สร้างไฟล์'), async () => {
    const list = people(); if (list.length > 1000) { toast(T('Up to 1,000 rows at a time.', 'ครั้งละไม่เกิน 1,000 แถว'), true); return; } const p = progress(T('Making the files', 'กำลังสร้างไฟล์')), [w, hh] = size();
    try {
      await fonts(); const wrap = function* (rs) { let i = 0; for (const r of rs) { for (const c of pages(r)) { c.renderAll(); yield { canvas: c, w, h: hh, bg: '#ffffff' }; c.dispose(); } i++; if (i % 5 === 0) p.set(i / list.length); aborted(p.signal); } };
      if (st.one) download(new Blob([await toPdf(wrap(list), { title: st.mode === 'cert' ? 'Certificates' : 'Letters' })], { type: 'application/pdf' }), st.mode === 'cert' ? 'certificates.pdf' : 'letters.pdf');
      else { const Z = new (await jszip())(), used = new Set(); let i = 0; for (const r of list) { aborted(p.signal); const nm = safeName((r[st.nameBy] || '').trim() || String(i + 1)); Z.file(unique(used, `${nm}.pdf`), await toPdf(wrap([r]), { title: nm })); p.set(++i / list.length); } download(await Z.generateAsync({ type: 'blob' }), st.mode === 'cert' ? 'certificates.zip' : 'letters.zip'); }
      toast(`${num(list.length)} ${T('done', 'รายการเสร็จแล้ว')}`);
    } catch (e) { fail(e); } finally { p.close(); }
  }, 'st-primary', { id: 'e-go' });
  const by = h('div'), names = () => by.replaceChildren(st.one ? '' : field(T('Name each file by', 'ตั้งชื่อไฟล์ตาม'), select(heads().map((c, i) => [String(i), c || `${i + 1}`]), String(Math.min(st.nameBy, heads().length - 1)), (v) => { st.nameBy = +v; })));
  const move = (d) => { const n = people().length; if (n) { st.at = ((st.at - 1 + d + n) % n) + 1; refresh(); } };
  props(); names(); setTimeout(refresh); let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(refresh, 250); });
  return [h('div', { class: 'e-split e-mail' }, h('div', { class: 'k-stack' }, card(h('h2', { class: 'k-h' }, T('1. Your list', '1. รายการของคุณ')), h('p', { class: 'k-note' }, T('The first row holds the headings. Each row below makes one certificate or letter.', 'แถวแรกเป็นหัวตาราง แต่ละแถวถัดไปจะได้หนึ่งใบหรือหนึ่งฉบับ')), listInput(SAMPLE, (r) => { st.rows = r; st.at = Math.min(st.at, Math.max(1, people().length)); names(); if (!sel) props(); soon(); }, fail)),
    card(h('h2', { class: 'k-h' }, T('2. The design', '2. ออกแบบ')), field(T('Make', 'สร้าง'), select([['cert', T('Certificates', 'ประกาศนียบัตร')], ['letter', T('Letters', 'จดหมาย')]], 'cert', (v) => { st.mode = v; sel = null; props(); refresh(); }, { id: 'e-mode' })), panel)),
  h('div', { class: 'k-stack' }, stage, row(btn('‹', () => move(-1), 'st-sm', { 'aria-label': T('Previous', 'ก่อนหน้า') }), who, btn('›', () => move(1), 'st-sm', { 'aria-label': T('Next', 'ถัดไป') })), note, card(field(T('Save as', 'บันทึกเป็น'), select([['one', T('One PDF for printing', 'PDF ไฟล์เดียวสำหรับพิมพ์')], ['zip', T('A PDF for each person (ZIP)', 'PDF แยกแต่ละคน (ZIP)')]], 'one', (v) => { st.one = v === 'one'; names(); }, { id: 'e-as' })), by, row(go))))];
}
