// Calculators and text tools.
import { TH, T, h, btn, field, select, check, toast, input, area, card, row, grid, copy, answer, tabs, num, readNum, dateText } from './kit.js';
import { words, download } from '../appkit.js';
import * as L from './logic.js';

const wrong = () => h('p', { class: 'k-note' }, T('Type an amount, for example 1,250.50', 'พิมพ์จำนวนเงิน เช่น 1,250.50'));

export function bahtText() {
  const out = h('div', { class: 'e-outs', 'aria-live': 'polite' }), many = area({ rows: 5, id: 'e-many', placeholder: '1250\n990.75' }), res = h('div', { class: 'e-outs' });
  const show = (v) => { const s = L.toSatang(v); out.replaceChildren(...(s == null ? [wrong()] : [answer(T('Thai', 'ภาษาไทย'), L.bahtTextTh(s), true), answer(T('In brackets', 'ในวงเล็บ'), `(${L.bahtTextTh(s)})`), answer(T('English', 'ภาษาอังกฤษ'), L.bahtTextEn(s)), answer(T('Amount', 'จำนวนเงิน'), `฿${L.money(s)}`, false, L.money(s))])); };
  const i = input({ id: 'e-amount', inputmode: 'decimal', class: 'st-input e-bigin', value: '1,250.50' }, show); show(i.value);
  many.addEventListener('input', () => { const a = many.value.split('\n').filter((x) => x.trim()).map((x) => { const s = L.toSatang(x); return s == null ? '' : L.bahtTextTh(s); }); res.replaceChildren(...(a.length ? [h('textarea', { class: 'st-input e-area', rows: 5, readonly: true, id: 'e-many-out' }, a.join('\n')), btn(T('Copy all', 'คัดลอกทั้งหมด'), () => copy(a.join('\n')))] : [])); });
  return [card(field(T('Amount in baht', 'จำนวนเงิน (บาท)'), i), out), h('details', { class: 'st-card e-card' }, h('summary', {}, T('Many amounts at once', 'ทำหลายจำนวนพร้อมกัน')), field(T('One amount per line, or paste a column from Excel', 'บรรทัดละหนึ่งจำนวน หรือวางคอลัมน์จาก Excel'), many), res)];
}

export function taxCalc() {
  const st = { from: 'base', vat: true, wht: 3, v: '10,000' }, out = h('div', { class: 'e-outs', 'aria-live': 'polite' });
  const show = () => {
    const s = L.toSatang(st.v); if (s == null || s < 0) { out.replaceChildren(wrong()); return; }
    const r = L.tax(s, { from: st.from, vat: st.vat ? L.VAT : 0, wht: st.wht }), m = (l, v, b) => answer(l, L.money(v), b);
    out.replaceChildren(...[m(T('Price before VAT', 'ราคาก่อน VAT'), r.base), st.vat ? m(`VAT ${L.VAT}%`, r.vat) : null, st.vat ? m(T('Total with VAT', 'รวม VAT'), r.total) : null, st.wht ? m(T(`Withholding tax ${st.wht}%`, `หัก ณ ที่จ่าย ${st.wht}%`), r.wht) : null, m(T('Money received', 'ยอดรับสุทธิ'), r.net, true),
      r.exact ? null : h('p', { class: 'k-note' }, T('No whole-satang price gives exactly this amount; this is the closest.', 'ไม่มีราคาที่ให้ยอดนี้พอดีถึงสตางค์ นี่คือค่าที่ใกล้ที่สุด')), h('p', { class: 'k-note' }, st.wht ? T('Withholding tax is worked out on the price before VAT.', 'ภาษีหัก ณ ที่จ่ายคิดจากราคาก่อน VAT') : '')].filter(Boolean));
  };
  const other = input({ id: 'e-other', inputmode: 'decimal', value: '3', hidden: true, 'aria-label': T('Other rate, %', 'อัตราอื่น %') }, (v) => { const n = readNum(v); st.wht = n >= 0 && n <= 50 ? n : 0; show(); });
  const rates = [['0', T('None', 'ไม่มี')], ['1', T('1% Transport, insurance', '1% ค่าขนส่ง เบี้ยประกันวินาศภัย')], ['2', T('2% Advertising', '2% ค่าโฆษณา')], ['3', T('3% Services, contract work, professional fees', '3% ค่าบริการ รับจ้างทำของ วิชาชีพอิสระ')], ['5', T('5% Rent, prizes', '5% ค่าเช่า รางวัล')], ['e', T('1% through e-Withholding Tax', '1% ผ่านระบบ e-Withholding Tax')], ['x', T('Other rate', 'อัตราอื่น')]];
  show();
  return [card(grid(field(T('Amount in baht', 'จำนวนเงิน (บาท)'), input({ id: 'e-amount', inputmode: 'decimal', value: st.v }, (v) => { st.v = v; show(); })),
    field(T('This amount is', 'จำนวนนี้คือ'), select([['base', T('Price before VAT', 'ราคาก่อน VAT')], ['total', T('Total with VAT', 'ราคารวม VAT')], ['net', T('Money received after tax', 'ยอดรับสุทธิหลังหักภาษี')]], st.from, (v) => { st.from = v; show(); }, { id: 'e-from' })),
    field(T('Withholding tax', 'ภาษีหัก ณ ที่จ่าย'), h('div', { class: 'k-stack' }, select(rates, '3', (v) => { other.hidden = v !== 'x'; st.wht = v === 'e' ? 1 : v === 'x' ? readNum(other.value) || 0 : +v; show(); }, { id: 'e-wht' }), other))), check(T(`Add VAT ${L.VAT}%`, `มี VAT ${L.VAT}%`), true, (v) => { st.vat = v; show(); }, { id: 'e-vat' })), card(out),
  h('p', { class: 'k-note' }, T('Rates checked 23 December 2026: VAT 7% applies until 30 September 2027; the 1% e-Withholding Tax rate until 31 December 2027. Special cases can differ, so check with your accountant.', 'ตรวจสอบอัตราเมื่อ 23 ธันวาคม 2569: VAT 7% ใช้ถึง 30 กันยายน 2570 และอัตรา 1% ของ e-Withholding Tax ใช้ถึง 31 ธันวาคม 2570 บางกรณีอาจต่างไป กรุณาตรวจสอบกับฝ่ายบัญชี'))];
}

// ---- dates ----
const today = () => { const d = new Date(); return L.ymd(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
function dateIn(id, t, on) { // a calendar box, and a line that also shows the Buddhist year
  const note = h('small', { class: 'st-muted' }), i = h('input', { type: 'date', class: 'st-input', id, max: '9999-12-31' }); i.value = L.isoDate(t);
  const set = () => { const v = L.readDate(i.value); note.textContent = v ? dateText(v) : ''; on(v); }; i.addEventListener('input', set); note.textContent = dateText(t);
  return h('div', { class: 'k-stack', style: { gap: '.2rem' } }, i, note);
}
const period = (p) => (TH ? [[p.y, 'ปี'], [p.m, 'เดือน'], [p.d, 'วัน']].filter((x) => x[0]).map((x) => x.join(' ')).join(' ') || '0 วัน' : [[p.y, 'year'], [p.m, 'month'], [p.d, 'day']].filter((x) => x[0]).map(([n, w]) => `${n} ${w}${n > 1 ? 's' : ''}`).join(' ') || '0 days');
const unitDays = (n) => T(`${num(n)} day${Math.abs(n) === 1 ? '' : 's'}`, `${num(n)} วัน`);
function offDays(on) {
  const st = { off: [0, 6], hol: [] }, bad = h('small', { class: 'o-err' }), names = [...Array(7)].map((_, i) => new Date(Date.UTC(2023, 0, 1 + i)).toLocaleDateString(TH ? 'th-TH' : 'en-GB', { weekday: 'short', timeZone: 'UTC' }));
  const box = area({ rows: 3, id: 'e-hol', placeholder: '31/12/2569\n1/1/2570' }, (v) => { const a = v.split(/[\n,;]+/).filter((x) => x.trim()), d = a.map(L.readDate); st.hol = d.filter(Boolean).map(L.isoDate); const n = d.filter((x) => !x).length; bad.textContent = n ? T(`${n} not read. Write them like 31/12/2026.`, `อ่านไม่ได้ ${n} รายการ พิมพ์แบบ 31/12/2569`) : ''; on(st); });
  return [st, h('details', { class: 'e-more' }, h('summary', {}, T('Days off and holidays', 'วันหยุดประจำสัปดาห์และวันหยุดอื่น')), row(names.map((l, i) => check(l, st.off.includes(i), (v) => { st.off = v ? [...st.off, i] : st.off.filter((x) => x !== i); on(st); }))), field(T('Holidays, one date per line', 'วันหยุด บรรทัดละหนึ่งวัน'), box), bad)];
}
export function dates() {
  const between = () => {
    let a = today(), b = L.addDays(a, 30), both = false; const out = h('div', { class: 'e-outs', 'aria-live': 'polite' }), [off, offBox] = offDays(() => show());
    const show = () => { if (!a || !b) { out.replaceChildren(h('p', { class: 'k-note' }, T('Choose both dates.', 'เลือกวันที่ให้ครบทั้งสองช่อง'))); return; } const [x, y] = a <= b ? [a, b] : [b, a], end = both ? L.addDays(y, 1) : y, w = L.daysBetween(x, y) > 80000 ? null : L.workDays(x, y, off.off, off.hol); out.replaceChildren(answer(T('Days', 'จำนวนวัน'), unitDays(L.daysBetween(x, end)), true), answer(T('That is', 'เท่ากับ'), period(L.ymdBetween(x, end))), ...(w ? [answer(T('Working days (first and last day counted)', 'วันทำงาน (นับวันแรกและวันสุดท้าย)'), unitDays(w.days))] : [])); };
    show(); return [grid(field(T('From', 'ตั้งแต่'), dateIn('e-a', a, (v) => { a = v; show(); })), field(T('To', 'ถึง'), dateIn('e-b', b, (v) => { b = v; show(); }))), check(T('Count the last day too', 'นับวันสุดท้ายด้วย'), false, (v) => { both = v; show(); }, { id: 'e-both' }), offBox, out];
  };
  const add = () => {
    let a = today(), n = 30, u = 'd'; const out = h('div', { class: 'e-outs', 'aria-live': 'polite' }), [off, offBox] = offDays(() => show());
    const show = () => { if (!a || !Number.isInteger(n) || Math.abs(n) > 100000) { out.replaceChildren(h('p', { class: 'k-note' }, T('Choose a date and type a whole number.', 'เลือกวันที่และพิมพ์จำนวนเต็ม'))); return; } const r = u === 'd' ? L.addDays(a, n) : u === 'w' ? L.addDays(a, n * 7) : u === 'm' ? L.addMonths(a, n) : u === 'y' ? L.addMonths(a, n * 12) : L.addWorkDays(a, n, off.off, off.hol); out.replaceChildren(...(r ? [answer(T('Date', 'วันที่'), dateText(r), true)] : [h('p', { class: 'k-note' }, T('Leave at least one working day in the week.', 'ต้องมีวันทำงานอย่างน้อยหนึ่งวันต่อสัปดาห์'))])); };
    show(); return [grid(field(T('Start date', 'วันที่เริ่มต้น'), dateIn('e-s', a, (v) => { a = v; show(); })), field(T('Add (use a minus sign to go back)', 'บวกเพิ่ม (ใส่เครื่องหมายลบเพื่อนับย้อนหลัง)'), input({ id: 'e-n', inputmode: 'numeric', value: '30' }, (v) => { n = readNum(v); show(); })), field(T('Unit', 'หน่วย'), select([['d', T('Days', 'วัน')], ['k', T('Working days', 'วันทำงาน')], ['w', T('Weeks', 'สัปดาห์')], ['m', T('Months', 'เดือน')], ['y', T('Years', 'ปี')]], 'd', (v) => { u = v; show(); }, { id: 'e-u' }))), offBox, out];
  };
  const age = () => { let a = L.ymd(1990, 1, 1), b = today(); const out = h('div', { class: 'e-outs', 'aria-live': 'polite' }); const show = () => out.replaceChildren(...(a && b && a <= b ? [answer(T('Age', 'อายุ'), period(L.ymdBetween(a, b)), true), answer(T('Total', 'รวม'), unitDays(L.daysBetween(a, b)))] : [h('p', { class: 'k-note' }, T('The birthday must be before the second date.', 'วันเกิดต้องอยู่ก่อนวันที่คำนวณ'))])); show(); return [grid(field(T('Date of birth', 'วันเกิด'), dateIn('e-born', a, (v) => { a = v; show(); })), field(T('Age on', 'อายุ ณ วันที่'), dateIn('e-on', b, (v) => { b = v; show(); }))), out]; };
  const be = () => { const out = h('div', { class: 'e-outs', 'aria-live': 'polite' }), show = (v) => { const t = L.arabicDigits(v.trim()), y = /^\d{1,4}$/.test(t) ? +t : 0, d = L.readDate(t); out.replaceChildren(...(d ? [answer(T('Common Era', 'ค.ศ.'), d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }), true), answer(T('Buddhist Era', 'พ.ศ.'), d.toLocaleDateString('th-TH-u-ca-buddhist', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }))] : y ? [answer(T(`If ${y} is a Buddhist year`, `ถ้า ${y} เป็น พ.ศ.`), y > 543 ? `${T('CE', 'ค.ศ.')} ${y - 543}` : '-', y >= 2400, y - 543), answer(T(`If ${y} is a Common Era year`, `ถ้า ${y} เป็น ค.ศ.`), `${T('BE', 'พ.ศ.')} ${y + 543}`, y < 2400, y + 543)] : [h('p', { class: 'k-note' }, T('Type a year or a full date.', 'พิมพ์ปี หรือวันที่เต็ม'))])); }; const v = String(new Date().getFullYear() + 543); show(v); return [field(T('Year or date, such as 2569 or 23/12/2569', 'ปีหรือวันที่ เช่น 2569 หรือ 23/12/2569'), input({ id: 'e-year', value: v }, show)), out]; };
  return [card(tabs([['between', T('Between two dates', 'ระยะห่างของวันที่'), between], ['add', T('Add or subtract', 'บวกลบวันที่'), add], ['age', T('Age', 'อายุ'), age], ['year', T('Buddhist and Common Era', 'พ.ศ. ↔ ค.ศ.'), be]]))];
}

export function land() {
  const v = { rai: 1, ngan: 0, wa: 0 }, unit = [['sqm', T('Square metres', 'ตารางเมตร'), 1], ['wa', T('Square wa', 'ตารางวา'), 4], ['rai', T('Rai (decimal)', 'ไร่ (ทศนิยม)'), 1600], ['acre', T('Acres', 'เอเคอร์'), 4046.8564224], ['ha', T('Hectares', 'เฮกตาร์'), 10000], ['sqft', T('Square feet', 'ตารางฟุต'), 0.09290304]];
  const outs = {}, ins = {}, price = h('div', { class: 'e-outs', 'aria-live': 'polite' }); let sqm = 1600, pv = '', pu = 'wa';
  const showPrice = () => { const p = readNum(pv); if (!(p >= 0) || !(sqm > 0)) { price.replaceChildren(); return; } const total = pu === 'total' ? p : p * (sqm / { wa: 4, rai: 1600, sqm: 1 }[pu]); price.replaceChildren(answer(T('Total price', 'ราคารวม'), `${num(total)} ${T('baht', 'บาท')}`, true, Math.round(total * 100) / 100), answer(T('Per square wa', 'ต่อตารางวา'), num((total / sqm) * 4)), answer(T('Per rai', 'ต่อไร่'), num((total / sqm) * 1600)), answer(T('Per square metre', 'ต่อตารางเมตร'), num(total / sqm))); };
  const show = (skip) => { for (const [k, , f] of unit) if (k !== skip) outs[k].value = sqm >= 0 ? num(sqm / f, 4) : ''; if (skip !== 'land') { const l = sqm >= 0 ? L.toLand(sqm) : { rai: '', ngan: '', wa: '' }; for (const k of ['rai', 'ngan', 'wa']) ins[k].value = l[k]; } showPrice(); };
  for (const k of ['rai', 'ngan', 'wa']) ins[k] = input({ id: `e-${k}`, inputmode: 'decimal', value: v[k] }, () => { const n = Object.fromEntries(['rai', 'ngan', 'wa'].map((q) => [q, ins[q].value.trim() ? readNum(ins[q].value) : 0])); sqm = Object.values(n).every((x) => x >= 0) ? L.fromLand(n) : NaN; show('land'); });
  for (const [k, , f] of unit) outs[k] = input({ id: `e-o-${k}`, inputmode: 'decimal' }, (t) => { const n = readNum(t); sqm = n >= 0 ? n * f : NaN; show(k); });
  show('land');
  return [card(h('div', { class: 'e-three' }, field(T('Rai', 'ไร่'), ins.rai), field(T('Ngan', 'งาน'), ins.ngan), field(T('Square wa', 'ตารางวา'), ins.wa)), h('p', { class: 'k-note' }, T('Type in any box. All the others follow.', 'พิมพ์ช่องไหนก็ได้ ช่องอื่นจะเปลี่ยนตาม')), grid(unit.map(([k, l]) => field(l, outs[k])))), card(h('h2', { class: 'k-h' }, T('Land price', 'ราคาที่ดิน')), grid(field(T('Price in baht', 'ราคา (บาท)'), input({ id: 'e-price', inputmode: 'decimal', placeholder: '25,000' }, (t) => { pv = t; showPrice(); })), field(T('This price is', 'ราคานี้คือ'), select([['wa', T('Per square wa', 'ต่อตารางวา')], ['rai', T('Per rai', 'ต่อไร่')], ['sqm', T('Per square metre', 'ต่อตารางเมตร')], ['total', T('For the whole plot', 'ทั้งแปลง')]], 'wa', (x) => { pu = x; showPrice(); }, { id: 'e-pu' }))), price)];
}

export function keyboard() {
  let to = 'auto'; const out = area({ rows: 5, readonly: true, id: 'e-out', 'aria-live': 'polite' }), show = () => { out.value = L.fixKeyboard(i.value, to === 'auto' ? undefined : to); };
  const i = area({ rows: 5, id: 'e-in', placeholder: 'l;ylfu' }, show); i.value = 'l;ylfu'; show();
  return [card(field(T('Text typed in the wrong language', 'ข้อความที่พิมพ์ผิดภาษา'), i), row(field(T('Change to', 'เปลี่ยนเป็น'), select([['auto', T('Find out by itself', 'เลือกให้อัตโนมัติ')], ['th', T('Thai', 'ภาษาไทย')], ['en', T('English', 'ภาษาอังกฤษ')]], 'auto', (v) => { to = v; show(); }, { id: 'e-to' }))), field(T('Corrected', 'แก้แล้ว'), out), row(btn(T('Copy', 'คัดลอก'), () => copy(out.value), 'st-primary'), btn(T('Clear', 'ล้าง'), () => { i.value = ''; show(); i.focus(); })))];
}

export function textTools() {
  const hist = [], box = area({ rows: 12, id: 'e-text', placeholder: T('Type or paste your text here', 'พิมพ์หรือวางข้อความที่นี่') }), stats = h('div', { class: 'e-stats', 'aria-live': 'polite' }), undo = btn(T('Undo', 'ย้อนกลับ'), () => { if (hist.length) { box.value = hist.pop(); count(); } }, '', { disabled: true });
  const count = () => { const t = box.value, w = words(t).filter((x) => /[\p{L}\p{N}]/u.test(x)).length, g = [...t].length; stats.replaceChildren(...[[T('Words', 'คำ'), w], [T('Characters', 'ตัวอักษร'), g], [T('Without spaces', 'ไม่รวมช่องว่าง'), [...t.replace(/\s/g, '')].length], [T('Lines', 'บรรทัด'), t ? t.split('\n').length : 0], [T('Paragraphs', 'ย่อหน้า'), t.split(/\n\s*\n/).filter((x) => x.trim()).length]].map(([l, n]) => h('span', {}, h('strong', {}, num(n)), ' ', l))); undo.disabled = !hist.length; };
  const act = (f) => () => { const v = f(box.value); if (v === box.value) { toast(T('Nothing to change', 'ไม่มีอะไรต้องแก้')); return; } hist.push(box.value); if (hist.length > 50) hist.shift(); box.value = v; count(); };
  const lines = (f) => act((t) => f(t.split('\n')).join('\n')), cmp = (a, b) => a.localeCompare(b, 'th', { numeric: true });
  const once = (a) => { const s = new Set(); return a.filter((x) => { const k = x.trim(); if (!k) return true; if (s.has(k)) return false; s.add(k); return true; }); };
  const B = (l, f, id) => btn(l, f, 'st-sm', id ? { id } : {}), group = (l, ...b) => h('div', { class: 'e-group' }, h('span', {}, l), row(...b)), find = input({ id: 'e-find' }), rep = input({ id: 'e-rep' });
  box.addEventListener('input', count); count();
  return [card(box, stats, row(btn(T('Copy', 'คัดลอก'), () => copy(box.value), 'st-primary'), undo, btn(T('Save as text file', 'บันทึกเป็นไฟล์ข้อความ'), () => download(new Blob(['\uFEFF', box.value], { type: 'text/plain;charset=utf-8' }), 'text.txt')), btn(T('Clear', 'ล้าง'), act(() => '')))),
    card(group(T('Spaces and lines', 'ช่องว่างและบรรทัด'), B(T('Tidy spaces', 'จัดช่องว่าง'), act((t) => t.replace(/[^\S\n]+/g, ' ').replace(/^ | $/gm, '')), 'e-tidy'), B(T('Remove empty lines', 'ลบบรรทัดว่าง'), lines((a) => a.filter((x) => x.trim()))), B(T('Remove repeated lines', 'ลบบรรทัดซ้ำ'), lines(once), 'e-once'), B(T('Join into one line', 'รวมเป็นบรรทัดเดียว'), act((t) => t.split('\n').map((x) => x.trim()).filter(Boolean).join(' ')))),
      group(T('Order', 'เรียงลำดับ'), B(T('A to Z, ก to ฮ', 'ก-ฮ, A-Z'), lines((a) => [...a].sort(cmp)), 'e-sort'), B(T('Z to A, ฮ to ก', 'ฮ-ก, Z-A'), lines((a) => [...a].sort((x, y) => cmp(y, x)))), B(T('Turn upside down', 'กลับลำดับ'), lines((a) => [...a].reverse())), B(T('Number the lines', 'ใส่เลขบรรทัด'), lines((a) => a.map((x, i) => `${i + 1}. ${x}`)))),
      group(T('Letters', 'ตัวอักษร'), B('UPPERCASE', act((t) => t.toUpperCase()), 'e-up'), B('lowercase', act((t) => t.toLowerCase())), B('Title Case', act((t) => t.toLowerCase().replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()))), B('Sentence case', act((t) => t.toLowerCase().replace(/(^|[.!?]\s+|\n)(\p{L})/gu, (m, a, b) => a + b.toUpperCase()))), B('123 → ๑๒๓', act(L.thaiDigits)), B('๑๒๓ → 123', act(L.arabicDigits)), B(T('Repair broken Thai', 'ซ่อมภาษาไทยที่เพี้ยน'), act((t) => t.split('\n').map(L.fixThai).join('\n')))),
      h('div', { class: 'e-group' }, h('span', {}, T('Find and replace', 'ค้นหาและแทนที่')), row(field(T('Find', 'ค้นหา'), find), field(T('Replace with', 'แทนที่ด้วย'), rep), btn(T('Replace all', 'แทนที่ทั้งหมด'), act((t) => (find.value ? t.split(find.value).join(rep.value) : t)), '', { id: 'e-doreplace' }))))];
}

export function loans() {
  const st = { v: '1,000,000', r: '6', n: '10', u: 'y', x: '' }, out = h('div', { class: 'e-outs', 'aria-live': 'polite' }), tb = h('div');
  const get = () => { const a = readNum(st.v), r = readNum(st.r), n = readNum(st.n) * (st.u === 'y' ? 12 : 1); return a > 0 && a <= 1e12 && r >= 0 && r <= 100 && n >= 1 && n <= 600 ? { a, r, n: Math.round(n), x: Math.max(0, readNum(st.x) || 0) } : null; };
  const need = () => h('p', { class: 'k-note' }, T('Type the amount, a yearly rate up to 100% and a term up to 50 years.', 'พิมพ์ยอดเงิน อัตราดอกเบี้ยต่อปีไม่เกิน 100% และระยะเวลาไม่เกิน 50 ปี')), B = T('baht', 'บาท'), M = (v) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  let mode = 'red';
  const show = () => {
    const g = get(); tb.replaceChildren(); extra.parentElement.hidden = mode !== 'red'; if (!g) { out.replaceChildren(need()); return; }
    if (mode === 'flat') { const f = L.flatLoan(g.a, g.r, g.n); out.replaceChildren(answer(T('Payment each month', 'ผ่อนต่อเดือน'), `${M(f.pay)} ${B}`, true, f.pay), answer(T('Total interest', 'ดอกเบี้ยรวม'), `${M(f.interest)} ${B}`, false, f.interest), answer(T('Real yearly rate (compare this with a bank loan)', 'อัตราที่แท้จริงต่อปี (ใช้เทียบกับเงินกู้ธนาคาร)'), `${f.real}%`)); return; }
    const l = L.loan(g.a, g.r, g.n, g.x), base = g.x ? L.loan(g.a, g.r, g.n) : null;
    out.replaceChildren(...[answer(T('Payment each month', 'ผ่อนต่อเดือน'), `${M(l.pay + g.x)} ${B}`, true, l.pay + g.x), answer(T('Total interest', 'ดอกเบี้ยรวม'), `${M(l.interest)} ${B}`, false, l.interest), answer(T('Total paid', 'จ่ายทั้งหมด'), `${M(g.a + l.interest)} ${B}`), base ? answer(T('Paying more saves', 'จ่ายเพิ่มช่วยประหยัด'), T(`${M(base.interest - l.interest)} baht and ${base.months - l.months} months`, `${M(base.interest - l.interest)} บาท และ ${base.months - l.months} เดือน`)) : null].filter(Boolean));
    const head = [T('Month', 'งวด'), T('Payment', 'ค่างวด'), T('Interest', 'ดอกเบี้ย'), T('Principal', 'เงินต้น'), T('Balance', 'คงเหลือ')];
    tb.replaceChildren(h('details', { class: 'e-more' }, h('summary', {}, T('Payment table', 'ตารางผ่อนชำระ')), row(btn(T('Download for Excel (CSV)', 'ดาวน์โหลดเปิดใน Excel (CSV)'), () => download(new Blob([L.toCsv([head, ...l.rows.map((r) => [r.i, r.pay.toFixed(2), r.int.toFixed(2), r.cap.toFixed(2), r.left.toFixed(2)])])], { type: 'text/csv;charset=utf-8' }), 'loan.csv'), 'st-sm')), h('div', { class: 'e-scroll' }, h('table', { class: 'st-table' }, h('thead', {}, h('tr', {}, head.map((x) => h('th', {}, x)))), h('tbody', {}, l.rows.map((r) => h('tr', {}, h('td', {}, r.i), [r.pay, r.int, r.cap, r.left].map((v) => h('td', {}, M(v))))))))));
  };
  const I = (k, id) => input({ id, inputmode: 'decimal', value: st[k] }, (v) => { st[k] = v; show(); }), extra = I('x', 'e-x');
  const ui = card(grid(field(T('Loan type', 'แบบดอกเบี้ย'), select([['red', T('Reducing balance (home, personal)', 'ลดต้นลดดอก (บ้าน ส่วนบุคคล)')], ['flat', T('Flat rate (car, instalments)', 'คงที่ (รถยนต์ เช่าซื้อ)')]], 'red', (v) => { mode = v; show(); }, { id: 'e-mode' })), field(T('Amount in baht', 'ยอดเงินกู้ (บาท)'), I('v', 'e-amount')), field(T('Interest per year, %', 'ดอกเบี้ยต่อปี (%)'), I('r', 'e-rate')), field(T('Term', 'ระยะเวลา'), h('div', { class: 'k-row', style: { flexWrap: 'nowrap' } }, I('n', 'e-term'), select([['y', T('years', 'ปี')], ['m', T('months', 'เดือน')]], 'y', (v) => { st.u = v; show(); }, { id: 'e-tu' }))), field(T('Pay extra each month (optional)', 'จ่ายเพิ่มต่อเดือน (ถ้ามี)'), extra)));
  show(); return [ui, card(out, tb), h('p', { class: 'k-note' }, T('An estimate. Banks may count interest by the day and add fees or insurance.', 'เป็นค่าประมาณ ธนาคารอาจคิดดอกเบี้ยรายวันและมีค่าธรรมเนียมหรือประกันเพิ่ม'))];
}

export function percent() {
  const line = (id, parts, f, a, b) => { const out = h('strong', { class: 'e-inline', 'aria-live': 'polite', id: `${id}-o` }), show = () => { const x = readNum(i.value), y = readNum(j.value), r = f(x, y); out.textContent = Number.isFinite(r) ? parts[3](r) : '-'; }; const i = input({ id: `${id}-a`, inputmode: 'decimal', value: a, 'aria-label': `${parts[0]} 1` }, show), j = input({ id: `${id}-b`, inputmode: 'decimal', value: b, 'aria-label': `${parts[0]} 2` }, show); show(); return h('div', { class: 'st-card e-card e-line' }, h('h2', { class: 'k-h' }, parts[0]), h('div', { class: 'k-row' }, i, h('span', {}, parts[1]), j, h('span', {}, parts[2]), '=', out)); };
  const n = (r) => num(r, 4), p = (r) => `${num(r, 4)}%`, q = (r) => (r > 0 ? '+' : '') + p(r);
  return [line('of', [T('Part of an amount', 'หาเปอร์เซ็นต์ของจำนวน'), T('% of', '% ของ'), '', n], (a, b) => (a * b) / 100, '15', '2,400'), line('is', [T('What percent is it?', 'คิดเป็นกี่เปอร์เซ็นต์'), T('out of', 'จาก'), '', p], (a, b) => (a / b) * 100, '45', '60'),
    line('ch', [T('Increase or decrease', 'เพิ่มหรือลดกี่เปอร์เซ็นต์'), T('to', 'เป็น'), '', q], (a, b) => ((b - a) / Math.abs(a)) * 100, '800', '1,000'), line('dis', [T('Price after a discount', 'ราคาหลังหักส่วนลด'), T('less', 'ลด'), '%', n], (a, b) => a * (1 - b / 100), '1,290', '20'),
    line('up', [T('Price before a discount', 'ราคาก่อนลด'), T('after', 'หลังลด'), '%', n], (a, b) => a / (1 - b / 100), '1,032', '20'), line('mk', [T('Selling price for a profit margin', 'ราคาขายตามอัตรากำไร'), T('cost, with a margin of', 'ต้นทุน ต้องการกำไร'), T('% of the selling price', '% ของราคาขาย'), n], (a, b) => (b < 100 ? a / (1 - b / 100) : NaN), '700', '30')];
}

const U = {
  len: [['Length', 'ความยาว'], [['mm', 'Millimetres', 'มิลลิเมตร', 0.001], ['cm', 'Centimetres', 'เซนติเมตร', 0.01], ['m', 'Metres', 'เมตร', 1], ['km', 'Kilometres', 'กิโลเมตร', 1000], ['in', 'Inches', 'นิ้ว', 0.0254], ['ft', 'Feet', 'ฟุต', 0.3048], ['yd', 'Yards', 'หลา', 0.9144], ['mi', 'Miles', 'ไมล์', 1609.344], ['wa', 'Wa (Thai)', 'วา', 2], ['sok', 'Sok (Thai)', 'ศอก', 0.5], ['khuep', 'Khuep (Thai)', 'คืบ', 0.25]]],
  mass: [['Weight', 'น้ำหนัก'], [['g', 'Grams', 'กรัม', 0.001], ['kg', 'Kilograms', 'กิโลกรัม', 1], ['t', 'Tonnes', 'ตัน', 1000], ['oz', 'Ounces', 'ออนซ์', 0.028349523125], ['lb', 'Pounds', 'ปอนด์', 0.45359237], ['khit', 'Khit (Thai)', 'ขีด', 0.1], ['bbar', 'Baht of gold, bars', 'บาททองคำแท่ง', 0.015244], ['born', 'Baht of gold, ornaments', 'บาททองรูปพรรณ', 0.01516]]],
  temp: [['Temperature', 'อุณหภูมิ'], [['c', 'Celsius', 'เซลเซียส', 1, 0], ['f', 'Fahrenheit', 'ฟาเรนไฮต์', 5 / 9, -32], ['k', 'Kelvin', 'เคลวิน', 1, -273.15]]],
  area: [['Area', 'พื้นที่'], [['sqm', 'Square metres', 'ตารางเมตร', 1], ['sqcm', 'Square centimetres', 'ตารางเซนติเมตร', 0.0001], ['sqkm', 'Square kilometres', 'ตารางกิโลเมตร', 1e6], ['sqft', 'Square feet', 'ตารางฟุต', 0.09290304], ['sqwa', 'Square wa', 'ตารางวา', 4], ['rai', 'Rai', 'ไร่', 1600], ['acre', 'Acres', 'เอเคอร์', 4046.8564224], ['ha', 'Hectares', 'เฮกตาร์', 10000]]],
  vol: [['Volume', 'ปริมาตร'], [['ml', 'Millilitres', 'มิลลิลิตร', 0.001], ['l', 'Litres', 'ลิตร', 1], ['m3', 'Cubic metres', 'ลูกบาศก์เมตร', 1000], ['tsp', 'Teaspoons (5 ml)', 'ช้อนชา (5 มล.)', 0.005], ['tbsp', 'Tablespoons (15 ml)', 'ช้อนโต๊ะ (15 มล.)', 0.015], ['cup', 'Cups (240 ml)', 'ถ้วยตวง (240 มล.)', 0.24], ['gal', 'US gallons', 'แกลลอน (US)', 3.785411784], ['ft3', 'Cubic feet', 'ลูกบาศก์ฟุต', 28.316846592]]],
  speed: [['Speed', 'ความเร็ว'], [['kmh', 'Kilometres per hour', 'กิโลเมตรต่อชั่วโมง', 1 / 3.6], ['ms', 'Metres per second', 'เมตรต่อวินาที', 1], ['mph', 'Miles per hour', 'ไมล์ต่อชั่วโมง', 0.44704], ['kn', 'Knots', 'นอต', 1852 / 3600]]],
  energy: [['Energy', 'พลังงาน'], [['kwh', 'Kilowatt-hours (units)', 'กิโลวัตต์ชั่วโมง (หน่วย)', 3.6e6], ['mj', 'Megajoules', 'เมกะจูล', 1e6], ['kj', 'Kilojoules', 'กิโลจูล', 1000], ['kcal', 'Kilocalories', 'กิโลแคลอรี', 4184], ['btu', 'BTU', 'บีทียู', 1055.05585262]]],
  power: [['Power', 'กำลัง'], [['w', 'Watts', 'วัตต์', 1], ['kw', 'Kilowatts', 'กิโลวัตต์', 1000], ['hp', 'Horsepower', 'แรงม้า', 745.69987158], ['btuh', 'BTU per hour', 'บีทียูต่อชั่วโมง', 0.29307107017], ['rt', 'Tons of cooling', 'ตันความเย็น', 3516.8528421]]],
  data: [['File size', 'ขนาดไฟล์'], [['kb', 'KB (1,000)', 'KB (1,000)', 1e3], ['mb', 'MB', 'MB', 1e6], ['gb', 'GB', 'GB', 1e9], ['tb', 'TB', 'TB', 1e12], ['mib', 'MiB (1,048,576)', 'MiB (1,048,576)', 1048576], ['gib', 'GiB', 'GiB', 1073741824]]],
};
export function units() {
  let cat = 'len'; const host = h('div', { class: 'e-grid' });
  const build = () => { const us = U[cat][1], ins = us.map(([k, en, th, f, o = 0]) => { const i = input({ id: `u-${k}`, inputmode: 'decimal' }, (t) => { const n = readNum(t); us.forEach(([, , , f2, o2 = 0], j) => { if (ins[j] !== i) ins[j].value = Number.isFinite(n) ? nice(((n + o) * f) / f2 - o2) : ''; }); }); i.lab = T(en, th); return i; }); host.replaceChildren(...ins.map((i) => field(i.lab, i))); const first = ins[cat === 'temp' ? 0 : Math.min(2, ins.length - 1)]; first.value = cat === 'temp' ? '37' : '1'; first.dispatchEvent(new Event('input')); };
  const nice = (v) => (v !== 0 && Math.abs(v) < 1e-4 ? v.toPrecision(5) : num(v, Math.abs(v) >= 1000 ? 2 : 6)); build();
  return [card(field(T('What do you want to convert?', 'ต้องการแปลงอะไร'), select(Object.entries(U).map(([k, [n]]) => [k, T(...n)]), cat, (v) => { cat = v; build(); }, { id: 'e-cat' })), h('p', { class: 'k-note' }, T('Type in any box. All the others follow.', 'พิมพ์ช่องไหนก็ได้ ช่องอื่นจะเปลี่ยนตาม')), host)];
}

export function passwords() {
  const st = { n: 16, low: true, up: true, dig: true, sym: true, easy: true, kind: 'pw' }, out = h('div', { class: 'e-pws', 'aria-live': 'polite' }), info = h('p', { class: 'k-note' }), lenOut = h('output', {}, '16');
  const S = { low: 'abcdefghijklmnopqrstuvwxyz', up: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', dig: '0123456789', sym: '!@#$%&*+-=?' };
  const make = () => {
    const sets = (st.kind === 'pin' ? ['dig'] : ['low', 'up', 'dig', 'sym'].filter((k) => st[k])).map((k) => (st.easy && st.kind !== 'pin' ? S[k].replace(/[Il1O0o]/g, '') : S[k])); opts.hidden = st.kind === 'pin'; if (!sets.length) { out.replaceChildren(h('p', { class: 'o-err' }, T('Choose at least one kind of character.', 'เลือกชนิดตัวอักษรอย่างน้อยหนึ่งแบบ'))); info.textContent = ''; return; }
    out.replaceChildren(...[...Array(5)].map(() => { const p = L.password(st.n, sets); return h('div', { class: 'e-pw' }, h('code', {}, p), btn(T('Copy', 'คัดลอก'), () => copy(p), 'st-sm')); }));
    const bits = Math.floor(st.n * Math.log2(sets.join('').length)); info.textContent = `${T('Strength', 'ความแข็งแรง')}: ${bits >= 100 ? T('very strong', 'แข็งแรงมาก') : bits >= 70 ? T('strong', 'แข็งแรง') : bits >= 45 ? T('fair, use it only with a second step such as a code by phone', 'พอใช้ ควรใช้คู่กับการยืนยันอีกขั้น เช่น รหัสทางโทรศัพท์') : T('weak, only for a phone or card that locks after wrong tries', 'อ่อน ใช้กับเครื่องหรือบัตรที่ล็อกเมื่อใส่ผิดเท่านั้น')}`;
  };
  const C = (k, l) => check(l, st[k], (v) => { st[k] = v; make(); }, { id: `p-${k}` }), opts = h('div', { class: 'k-row' }, C('low', 'abc'), C('up', 'ABC'), C('dig', '123'), C('sym', '!@#'), C('easy', T('Leave out look-alikes (l, 1, O, 0)', 'ไม่ใช้ตัวที่คล้ายกัน (l, 1, O, 0)')));
  const len = h('input', { type: 'range', min: 4, max: 40, id: 'e-len', 'aria-label': T('Length', 'ความยาว'), oninput: (e) => { st.n = +e.target.value; lenOut.textContent = st.n; make(); } }); len.value = 16;
  const kind = select([['pw', T('Password', 'รหัสผ่าน')], ['pin', T('Number code (PIN)', 'รหัสตัวเลข (PIN)')]], 'pw', (v) => { st.kind = v; st.n = v === 'pin' ? 6 : 16; len.value = st.n; lenOut.textContent = st.n; make(); }, { id: 'e-kind' }); make();
  return [card(grid(field(T('Make a', 'สร้าง'), kind), h('label', { class: 'k-slider' }, h('span', {}, T('Length', 'ความยาว')), lenOut, len)), opts), card(out, info, row(btn(T('Make new ones', 'สร้างใหม่'), make, 'st-primary', { id: 'e-new' }))), h('p', { class: 'k-note' }, T('Made on this device with secure random numbers. Nothing is saved or sent.', 'สร้างในเครื่องนี้ด้วยเลขสุ่มที่ปลอดภัย ไม่มีการบันทึกหรือส่งออก'))];
}
