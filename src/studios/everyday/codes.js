// PromptPay QR maker, QR and barcode reader, barcode and QR label sheets.
import { TH, T, h, btn, field, select, check, toast, input, area, card, row, grid, copy, answer, listInput, num } from './kit.js';
import { dropArea, pageDrop, download, canvasBlob, imageFile, isImage, loadImg, fail, VENDOR, progress, loadFont } from '../appkit.js';
import { fabricReady } from '../fabkit.js';
import { toPdf } from '../vecpdf.js';
import * as L from './logic.js';
import qrcode from 'qrcode-generator';
import JsBarcode from 'jsbarcode';

qrcode.stringToBytes = (s) => [...new TextEncoder().encode(s)]; // Thai text
const qr = (text, level = 'M') => { const q = qrcode(0, level); q.addData(text); q.make(); return q; };
/** Dark squares as one path, in units of one square. */
function qrPath(q) { const n = q.getModuleCount(); let d = ''; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) { let e = c; while (e + 1 < n && q.isDark(r, e + 1)) e++; d += `M${c} ${r} L${e + 1} ${r} L${e + 1} ${r + 1} L${c} ${r + 1} Z `; c = e; } return [d, n]; }

export function promptPay() {
  const st = { id: '', amt: '', name: '', note: '' }, cv = h('canvas', { width: 1000, height: 1300, class: 'e-poster', hidden: true, id: 'e-qr', role: 'img' }), msg = h('p', { class: 'k-note', 'aria-live': 'polite' }), acts = row(); let payload = '';
  const FF = "'IBM Plex Sans Thai', sans-serif";
  const draw = async () => {
    const id = L.promptPayId(st.id), s = st.amt.trim() ? L.toSatang(st.amt) : 0, bad = s == null || s < 0 || s > 99999999999, digits = L.arabicDigits(st.id).replace(/\D/g, '').length; payload = '';
    if (!id || bad) { cv.hidden = true; acts.hidden = true; msg.className = digits >= 10 && !id ? 'o-err' : 'k-note'; msg.textContent = bad ? T('Type an amount such as 250 or 250.50, or leave it empty.', 'พิมพ์จำนวนเงิน เช่น 250 หรือ 250.50 หรือเว้นว่าง') : digits >= 10 ? T('This is not a PromptPay number. Check it for a mistyped digit.', 'หมายเลขนี้ไม่ใช่หมายเลขพร้อมเพย์ กรุณาตรวจว่าพิมพ์ผิดหรือไม่') : T('Type a mobile number, 13-digit ID or tax number, or 15-digit e-Wallet number.', 'พิมพ์เบอร์มือถือ เลขบัตรประชาชนหรือเลขผู้เสียภาษี 13 หลัก หรือเลข e-Wallet 15 หลัก'); return; }
    payload = L.promptPay(id, s); await Promise.all([document.fonts.load(`700 60px ${FF}`, 'กA'), document.fonts.load(`400 40px ${FF}`, 'กA')]).catch(() => {});
    const g = cv.getContext('2d'), q = qr(payload), n = q.getModuleCount(), px = Math.floor(720 / n), size = px * n, x = Math.round((1000 - size) / 2), y = 250; g.fillStyle = '#fff'; g.fillRect(0, 0, 1000, 1300); g.fillStyle = '#12233F'; g.fillRect(0, 0, 1000, 26); g.textAlign = 'center';
    const line = (t, yy, px0, w = 700) => { let p = px0; do g.font = `${w} ${p}px ${FF}`; while (g.measureText(t).width > 900 && (p -= 2) > 20); g.fillText(t, 500, yy); };
    line(T('Scan to pay with PromptPay', 'สแกนเพื่อจ่ายผ่านพร้อมเพย์'), 110, 50); if (st.name.trim()) line(st.name.trim(), 190, 58);
    g.fillStyle = '#000'; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(x + c * px, y + r * px, px, px);
    g.fillStyle = '#12233F'; const mask = id.kind === 'phone' ? `${id.value.slice(0, 3)}-${id.value.slice(3, 6)}-${id.value.slice(6)}` : id.kind === 'id' ? `x-xxxx-xxxx${id.value[9]}-${id.value.slice(10, 12)}-${id.value[12]}` : `xxxxxxxxxxx${id.value.slice(-4)}`;
    line(mask, y + size + 80, 40, 400); if (s) line(`฿${L.money(s)}`, y + size + 165, 76); if (st.note.trim()) line(st.note.trim(), y + size + 230, 36, 400);
    cv.setAttribute('aria-label', T('PromptPay QR code', 'คิวอาร์โค้ดพร้อมเพย์')); cv.hidden = false; acts.hidden = false; msg.className = 'k-note'; msg.textContent = T('Before you print it, scan it once with your banking app and check that your own name appears.', 'ก่อนพิมพ์ใช้งาน ให้สแกนด้วยแอปธนาคารหนึ่งครั้ง และตรวจว่าขึ้นชื่อของคุณ'); window.__pp = payload;
  };
  const print = () => { const w = h('iframe', { class: 'e-print', title: 'print' }); document.body.append(w); const d = w.contentDocument, i = d.createElement('img'); i.src = cv.toDataURL(); i.style.cssText = 'width:12cm;display:block;margin:1cm auto'; d.body.append(i); i.onload = () => { w.contentWindow.focus(); w.contentWindow.print(); setTimeout(() => w.remove(), 60000); }; };
  acts.append(btn(T('Download picture', 'ดาวน์โหลดรูป'), async () => download(await canvasBlob(cv), 'promptpay-qr.png'), 'st-primary', { id: 'e-dl' }), btn(T('Print', 'พิมพ์'), print));
  const I = (k, a) => input(a, (v) => { st[k] = v; draw(); }); draw();
  return [h('div', { class: 'e-split' }, card(field(T('PromptPay number', 'หมายเลขพร้อมเพย์'), I('id', { id: 'e-id', inputmode: 'tel', placeholder: '081-234-5678' })), field(T('Amount in baht (optional)', 'จำนวนเงิน (ถ้ามี)'), I('amt', { id: 'e-amount', inputmode: 'decimal', placeholder: '250.00' })), field(T('Shop or account name (optional)', 'ชื่อร้านหรือชื่อบัญชี (ถ้ามี)'), I('name', { id: 'e-name', maxlength: 60 })), field(T('Note under the QR (optional)', 'ข้อความใต้ QR (ถ้ามี)'), I('note', { maxlength: 80 })), h('p', { class: 'k-note' }, T('With an amount, the payer cannot mistype it. Without one, the payer types it.', 'ถ้าใส่จำนวนเงิน ผู้จ่ายไม่ต้องพิมพ์เอง ถ้าเว้นว่าง ผู้จ่ายเป็นคนพิมพ์')), msg), h('div', { class: 'k-stack' }, cv, acts))];
}

// ---- reader ----
let engine;
const reader = () => engine || (engine = import('zxing-wasm/reader').then((m) => { m.prepareZXingModule({ overrides: { locateFile: (p) => (p.endsWith('.wasm') ? `${VENDOR}zxing/zxing_reader.wasm` : p) } }); return m; }));
const KIND = { url: ['Web link', 'ลิงก์เว็บไซต์'], wifi: ['Wi-Fi', 'Wi-Fi'], pay: ['PromptPay payment', 'ชำระเงินพร้อมเพย์'], text: ['Text', 'ข้อความ'], code: ['Barcode', 'บาร์โค้ด'], contact: ['Contact', 'ข้อมูลติดต่อ'] };
function explain(r) {
  const t = r.text, box = h('div', { class: 'k-stack' }); let kind = /QR|Matrix|Aztec|PDF417/i.test(r.format) ? 'text' : 'code', p; const open = [];
  if (/^https?:\/\//i.test(t)) { try { const u = new URL(t); kind = 'url'; box.append(answer(T('Website', 'เว็บไซต์'), u.hostname, true)); if (u.protocol === 'http:' || /xn--/.test(u.hostname) || /^\d+(\.\d+){3}$/.test(u.hostname) || u.username) box.append(h('p', { class: 'o-err' }, T('Take care: this address is unusual. Open it only if you trust who gave you the code.', 'ระวัง: ที่อยู่เว็บนี้ผิดปกติ เปิดเฉพาะเมื่อเชื่อถือผู้ให้โค้ด'))); open.push(h('a', { class: 'st-btn', href: u.href, target: '_blank', rel: 'noopener noreferrer nofollow' }, T('Open link', 'เปิดลิงก์'))); } catch (_) { kind = 'text'; } }
  else if ((p = L.readPayment(t)) && p.promptpay) { kind = 'pay'; box.append(answer(T('Pay to', 'จ่ายให้'), p.name || p.to || '-', true)); if (p.name && p.to) box.append(answer(T('Number', 'หมายเลข'), p.to)); box.append(answer(T('Amount', 'จำนวนเงิน'), p.amount ? `฿${p.amount}` : T('the payer types it', 'ผู้จ่ายพิมพ์เอง'))); }
  else if (/^WIFI:/i.test(t)) { kind = 'wifi'; const f = {}; for (const m of t.slice(5).matchAll(/([A-Z]):((?:\\.|[^;\\])*);/gi)) f[m[1].toUpperCase()] = m[2].replace(/\\(.)/g, '$1'); box.append(answer(T('Network', 'ชื่อเครือข่าย'), f.S || '-', true), answer(T('Password', 'รหัสผ่าน'), f.P || '-')); }
  else if (/^BEGIN:VCARD/i.test(t)) kind = 'contact';
  return h('div', { class: 'st-card e-card e-found', 'data-kind': kind }, h('p', {}, h('span', { class: 'st-chip ok' }, T(...KIND[kind])), ' ', h('span', { class: 'st-chip' }, r.format)), box, h('textarea', { class: 'st-input e-area', readonly: true, rows: Math.min(6, 1 + Math.ceil(t.length / 60) + (t.match(/\n/g) || []).length) }, t), row(btn(T('Copy', 'คัดลอก'), () => copy(t), 'st-primary'), open));
}
export function codeReader() {
  const found = h('div', { class: 'e-outs', id: 'e-found', 'aria-live': 'polite' }), video = h('video', { playsinline: true, muted: true, class: 'e-video' }), camBox = h('div', { class: 'k-stack', hidden: true }, video); let stream = null, seen = new Set();
  const opts = { tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 20 };
  const add = (rs) => { let n = 0; for (const r of rs) { if (!r.isValid || seen.has(r.format + r.text)) continue; seen.add(r.format + r.text); found.prepend(explain(r)); n++; } return n; };
  const files = async (fs) => {
    try {
      const Z = await reader(); seen = new Set(); found.replaceChildren(h('p', { class: 'k-note' }, T('Looking…', 'กำลังอ่าน…'))); let n = 0; const miss = [];
      for (const f of fs.slice(0, 50)) {
        if (!isImage(f)) { miss.push(f.name); continue; }
        const src = URL.createObjectURL(await imageFile(f)); let k = 0;
        try { const im = await loadImg(src); for (const max of [1600, 4000, 800]) { const s = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), c = h('canvas', { width: Math.max(1, Math.round(im.naturalWidth * s)), height: Math.max(1, Math.round(im.naturalHeight * s)) }), g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height); const rs = await Z.readBarcodes(g.getImageData(0, 0, c.width, c.height), opts); k = add(rs); if (rs.some((r) => r.isValid)) { k = 1; break; } } } catch (_) { k = 0; } finally { URL.revokeObjectURL(src); }
        if (k) n++; else miss.push(f.name);
      }
      found.querySelector(':scope > .k-note')?.remove(); if (miss.length) found.append(h('p', { class: 'o-err' }, `${T('No code found in', 'ไม่พบโค้ดใน')}: ${miss.join(', ')}. ${T('Try a sharper picture with some space around the code.', 'ลองใช้รูปที่คมชัดขึ้นและมีขอบว่างรอบโค้ด')}`));
    } catch (e) { found.replaceChildren(); fail(e); }
  };
  const stop = () => { if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; camBox.hidden = true; cam.textContent = T('Use the camera', 'ใช้กล้อง'); };
  const start = async () => {
    if (stream) { stop(); return; }
    if (!navigator.mediaDevices?.getUserMedia) { toast(T('This browser has no camera access. Use a picture.', 'เบราว์เซอร์นี้ใช้กล้องไม่ได้ กรุณาใช้รูปภาพ'), true); return; }
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } }); } catch (_) { stream = null; toast(T('The camera is blocked or missing. Allow it in the browser, or use a picture.', 'เปิดกล้องไม่ได้ กรุณาอนุญาตในเบราว์เซอร์ หรือใช้รูปภาพ'), true); return; }
    const mine = stream; video.srcObject = stream; camBox.hidden = false; cam.textContent = T('Stop the camera', 'ปิดกล้อง'); await video.play().catch(() => {}); let Z; try { Z = await reader(); } catch (e) { stop(); fail(e); return; }
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
    while (stream === mine) { if (video.videoWidth > 10) { c.width = video.videoWidth; c.height = video.videoHeight; g.drawImage(video, 0, 0); try { if (add(await Z.readBarcodes(g.getImageData(0, 0, c.width, c.height), { ...opts, tryHarder: false, maxNumberOfSymbols: 4 }))) { if (navigator.vibrate) navigator.vibrate(60); toast(T('Code found', 'พบโค้ดแล้ว')); } } catch (_) { /* next frame */ } } await new Promise((r) => setTimeout(r, 180)); }
  };
  const cam = btn(T('Use the camera', 'ใช้กล้อง'), start, 'st-primary', { id: 'e-cam' }); addEventListener('pagehide', stop); document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); }); pageDrop(files);
  addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])].filter(isImage); if (f.length) { e.preventDefault(); files(f); } });
  return [card(dropArea(T('Drop a picture with a QR code or barcode, or click to choose', 'ลากรูปที่มี QR หรือบาร์โค้ดมาวาง หรือคลิกเพื่อเลือก'), T('You can also paste a screenshot with Ctrl+V', 'วางภาพหน้าจอด้วย Ctrl+V ก็ได้'), 'image/*,.heic,.heif', true, files, 'e-pic'), row(cam), camBox), found];
}

// ---- label sheets ----
const SHEETS = [['a24', '24 (3 × 8), 70 × 37 mm', 3, 8, 70, 37, 0, 0.5, 0, 0], ['a21', '21 (3 × 7), 63.5 × 38.1 mm', 3, 7, 63.5, 38.1, 7.2, 15.1, 2.5, 0], ['a14', '14 (2 × 7), 99.1 × 38.1 mm', 2, 7, 99.1, 38.1, 4.7, 15.1, 2.5, 0], ['a40', '40 (4 × 10), 52.5 × 29.7 mm', 4, 10, 52.5, 29.7, 0, 0, 0, 0], ['a65', '65 (5 × 13), 38.1 × 21.2 mm', 5, 13, 38.1, 21.2, 4.7, 10.7, 2.5, 0]];
const MM = 96 / 25.4;
export function labels() {
  const st = { rows: [], type: 'CODE128', sheet: 'a24', skip: 0, head: false, border: false, c: [3, 8, 70, 37, 0, 0.5, 0, 0] }, prev = h('div', { class: 'e-sheet' }), msg = h('p', { class: 'k-note', 'aria-live': 'polite', id: 'e-lmsg' });
  const encode = (text) => { // -> [path, width in units, square?]
    if (st.type === 'QR') { const [d, n] = qrPath(qr(text)); return [d, n, true]; }
    const o = {}; let ok = true; try { JsBarcode(o, st.type === 'EAN13' ? text.replace(/\s/g, '') : text, { format: st.type, valid: (v) => { ok = v; } }); } catch (_) { ok = false; } if (!ok || !o.encodings) return null;
    const bits = o.encodings.map((e) => (Array.isArray(e) ? e.map((x) => x.data).join('') : e.data)).join(''); let d = ''; for (let i = 0; i < bits.length; i++) if (bits[i] === '1') { let e = i; while (bits[e + 1] === '1') e++; d += `M${i} 0 L${e + 1} 0 L${e + 1} 100 L${i} 100 Z `; i = e; } return [d, bits.length, false];
  };
  const items = () => { const out = [], bad = []; for (const r of st.head ? st.rows.slice(1) : st.rows) { const code = (r[0] || '').trim(); if (!code) continue; const n = Math.min(500, Math.max(1, Math.round(+(r[3] || 1)) || 1)), e = encode(code); if (!e) { bad.push(code); continue; } for (let i = 0; i < n && out.length < 5000; i++) out.push({ code, a: (r[1] || '').trim(), b: (r[2] || '').trim(), e }); } return [out, bad]; };
  const page = (F, list, first) => {
    const [cols, rws, w, hh, ml, mt, gx, gy] = st.c, cvs = new F.StaticCanvas(undefined, { width: 210 * MM, height: 297 * MM, renderOnAddRemove: false, backgroundColor: '#fff' });
    list.forEach((it, i) => {
      const k = first + i, x = ml + (k % cols) * (w + gx), y = mt + Math.floor(k / cols) * (hh + gy), pad = Math.min(3, w * 0.07), [d, n, square] = it.e, big = Math.max(5.5, Math.min(10, hh * 0.24)), lh = big * 0.3528 * 1.3;
      if (st.border) cvs.add(new F.Rect({ left: x * MM, top: y * MM, width: w * MM, height: hh * MM, fill: 'transparent', stroke: '#C9D2DE', strokeWidth: 0.5 }));
      const text = (t, l, tp, wd, size, bold, align) => { const o = new F.ThaiBox(t, { left: l * MM, top: tp * MM, width: wd * MM, fontSize: size * (96 / 72), fontFamily: 'Sarabun', fontWeight: bold ? 'bold' : 'normal', fill: '#000', textAlign: align, lineHeight: 1 }); let s = o.fontSize; while ((o.textLines.length > 1 || o.width > wd * MM + 1) && s > 4) { s -= 0.5; o.set({ fontSize: s, width: wd * MM }); o.initDimensions(); } cvs.add(o); };
      const shape = (l, tp, wd, ht) => { const p = new F.Path(d, { fill: '#000', strokeWidth: 0, left: l * MM, top: tp * MM }); p.set({ scaleX: (wd * MM) / n, scaleY: (ht * MM) / (square ? n : 100) }); if (square) { p.set({ left: l * MM, top: tp * MM }); } cvs.add(p); };
      if (square) { const s = Math.min(hh - pad * 2, w * 0.45), tx = x + pad + s + 2, tw = w - pad * 2 - s - 2, rows = [it.a, it.b, it.code.length <= 24 ? it.code : ''].filter(Boolean); shape(x + pad, y + (hh - s) / 2, s, s); rows.forEach((t, j) => text(t, tx, y + (hh - rows.length * lh) / 2 + j * lh, tw, big, !j && !!it.a, 'left')); }
      else { const top = it.a ? lh : 0, bot = lh * (it.b ? 2 : 1), unit = Math.min((w - pad * 2 - 4) / n, 0.45), bw = unit * n; if (it.a) text(it.a, x + pad, y + pad * 0.6, w - pad * 2, big, true, 'center'); shape(x + (w - bw) / 2, y + pad * 0.6 + top, bw, Math.max(4, hh - pad * 1.2 - top - bot)); text(it.code, x + pad, y + hh - pad * 0.6 - bot + 0.3, w - pad * 2, big * 0.9, false, 'center'); if (it.b) text(it.b, x + pad, y + hh - pad * 0.6 - lh, w - pad * 2, big, true, 'center'); }
    });
    return cvs;
  };
  const per = () => st.c[0] * st.c[1]; let turn = 0;
  const check1 = () => { const [c, r, w, hh, ml, mt, gx, gy] = st.c; return st.c.every((v) => v >= 0) && c >= 1 && r >= 1 && w >= 10 && hh >= 8 && ml + c * w + (c - 1) * gx <= 210.6 && mt + r * hh + (r - 1) * gy <= 297.6; };
  const show = async () => {
    const me = ++turn; if (!check1()) { prev.replaceChildren(); go.disabled = true; msg.textContent = T('These labels do not fit on an A4 page. Check the sizes.', 'ป้ายขนาดนี้ไม่พอดีหน้า A4 กรุณาตรวจขนาด'); return; }
    const [all, bad] = items(); go.disabled = !all.length; msg.textContent = `${num(all.length)} ${T('labels', 'ป้าย')}, ${Math.ceil((all.length + st.skip) / per()) || 0} ${T('pages', 'หน้า')}${bad.length ? `. ${T('Cannot be made into this kind of barcode', 'ทำบาร์โค้ดแบบนี้ไม่ได้')}: ${bad.slice(0, 5).join(', ')}${bad.length > 5 ? '…' : ''}` : ''}`; msg.className = bad.length ? 'o-err' : 'k-note';
    const F = await fabricReady(); await ready; if (me !== turn) return;
    const c = page(F, all.slice(0, per() - st.skip), st.skip); c.renderAll(); prev.replaceChildren(h('img', { src: c.toDataURL({ multiplier: 1.4 }), alt: T('First page', 'หน้าแรก') })); c.dispose();
  };
  const make = async () => {
    const p = progress(T('Making the labels', 'กำลังทำป้าย'));
    try { const F = await fabricReady(); await ready; const [all] = items(), n = per(), pages = []; let i = 0, first = st.skip; while (i < all.length) { pages.push([all.slice(i, i + n - first), first]); i += n - first; first = 0; }
      let old = null; const gen = function* () { for (const [l, f] of pages) { if (old) old.dispose(); old = page(F, l, f); old.renderAll(); yield { canvas: old, w: 210 * MM, h: 297 * MM, bg: '#ffffff' }; } };
      const b = await toPdf(gen(), { title: 'Labels', scale: 72 / 96 }); download(new Blob([b], { type: 'application/pdf' }), 'labels.pdf'); } catch (e) { fail(e); } finally { p.close(); }
  };
  const ready = loadFont('Sarabun').catch(() => {});
  const go = btn(T('Download PDF', 'ดาวน์โหลด PDF'), make, 'st-primary', { id: 'e-go' }), skip = input({ type: 'number', min: 0, max: 64, value: '0', id: 'e-skip' }, (v) => { st.skip = Math.min(per() - 1, Math.max(0, Math.round(+v) || 0)); show(); });
  const NAMES = [T('Columns', 'คอลัมน์'), T('Rows', 'แถว'), T('Width, mm', 'กว้าง (มม.)'), T('Height, mm', 'สูง (มม.)'), T('Left margin', 'ขอบซ้าย'), T('Top margin', 'ขอบบน'), T('Gap across', 'ช่องว่างแนวนอน'), T('Gap down', 'ช่องว่างแนวตั้ง')], own = h('div', { class: 'e-grid', hidden: true });
  const sizes = () => own.replaceChildren(...NAMES.map((l, i) => field(l, input({ type: 'number', step: 'any', value: st.c[i] }, (v) => { st.c[i] = i < 2 ? Math.min(30, Math.round(+v)) : +v; st.skip = Math.min(st.skip, Math.max(0, per() - 1)); show(); }))));
  const sample = '8850000000010\tน้ำดื่ม 600 มล.\t7 บาท\t3\nSKU-1002\tสมุดโน้ต A5\t45 บาท\t2\nASSET-0007\tNotebook PC\tIT Department\t1'; st.rows = L.parseCsv(sample); let t0; show();
  return [h('div', { class: 'e-split' }, h('div', { class: 'k-stack' }, card(h('h2', { class: 'k-h' }, T('1. Your list', '1. รายการของคุณ')), h('p', { class: 'k-note' }, T('Columns: code, first line, second line, number of labels', 'คอลัมน์: รหัส, บรรทัดแรก, บรรทัดที่สอง, จำนวนป้าย')), listInput(sample, (r) => { st.rows = r; clearTimeout(t0); t0 = setTimeout(show, 200); }, fail), check(T('The first row is a heading', 'แถวแรกเป็นหัวตาราง'), false, (v) => { st.head = v; show(); }, { id: 'e-head' })),
    card(h('h2', { class: 'k-h' }, T('2. Label sheet', '2. กระดาษป้าย')), grid(field(T('Kind of code', 'ชนิดโค้ด'), select([['CODE128', T('Barcode (Code 128)', 'บาร์โค้ด (Code 128)')], ['EAN13', T('Shop barcode (EAN-13)', 'บาร์โค้ดสินค้า (EAN-13)')], ['CODE39', 'Code 39'], ['QR', 'QR']], st.type, (v) => { st.type = v; show(); }, { id: 'e-type' })), field(T('Labels on an A4 page', 'จำนวนป้ายต่อหน้า A4'), select([...SHEETS.map((s) => [s[0], s[1]]), ['own', T('My own size', 'กำหนดเอง')]], st.sheet, (v) => { st.sheet = v; own.hidden = v !== 'own'; if (v !== 'own') st.c = SHEETS.find((s) => s[0] === v).slice(2); else sizes(); st.skip = Math.min(st.skip, per() - 1); skip.value = st.skip; show(); }, { id: 'e-sheet' })), field(T('Labels already used on the first page', 'ป้ายที่ใช้ไปแล้วในหน้าแรก'), skip)), own, check(T('Thin border to cut along', 'เส้นขอบบาง ๆ สำหรับตัด'), false, (v) => { st.border = v; show(); }))), h('div', { class: 'k-stack' }, prev, msg, row(go), h('p', { class: 'k-note' }, T('Print at 100% (Actual size), not "Fit to page". Try one page on plain paper first.', 'พิมพ์ที่ขนาด 100% (Actual size) ไม่ใช่ "Fit to page" และลองพิมพ์บนกระดาษธรรมดาก่อนหนึ่งหน้า'))))];
}
