// Small parts shared by the everyday tools.
import { TH, T, h, btn, field, select, check, toast, dropArea, loadScript, VENDOR } from '../appkit.js';
import { parseCsv, readText } from './logic.js';

export const input = (attrs = {}, oninput) => h('input', { class: 'st-input', autocomplete: 'off', oninput: oninput && ((e) => oninput(e.target.value)), ...attrs });
export const area = (attrs = {}, oninput) => h('textarea', { class: 'st-input e-area', spellcheck: 'false', oninput: oninput && ((e) => oninput(e.target.value)), ...attrs });
export const card = (...k) => h('div', { class: 'st-card e-card' }, ...k);
export const row = (...k) => h('div', { class: 'k-row' }, ...k);
export const grid = (...k) => h('div', { class: 'e-grid' }, ...k);
export async function copy(text) { try { await navigator.clipboard.writeText(text); } catch (_) { const t = h('textarea', { style: { position: 'fixed', opacity: 0 } }); t.value = text; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); } toast(T('Copied', 'คัดลอกแล้ว')); }
/** One line of an answer with its own Copy button. */
export const answer = (label, value, big, raw = value) => h('div', { class: `e-ans ${big ? 'big' : ''}` }, h('span', {}, label), h('strong', {}, value), h('button', { type: 'button', class: 'o-link', 'aria-label': `${T('Copy', 'คัดลอก')} ${label}`, onclick: () => copy(String(raw)) }, T('Copy', 'คัดลอก')));
/** Tabs: [[id, label, build]]; each screen is built once and keeps what was typed. */
export function tabs(list) {
  const made = {}, body = h('div', { class: 'e-body' }), bar = h('div', { class: 'k-tabs', role: 'tablist' });
  const go = (id) => { for (const b of bar.children) b.setAttribute('aria-selected', String(b.dataset.id === id)); const it = list.find((x) => x[0] === id); if (!made[id]) { made[id] = h('div', {}, it[2]()); body.append(made[id]); } for (const [k, e] of Object.entries(made)) e.hidden = k !== id; };
  for (const [id, label] of list) bar.append(h('button', { type: 'button', role: 'tab', 'data-id': id, onclick: () => go(id) }, label));
  const el = h('div', {}, bar, body); el.go = go; const want = new URLSearchParams(location.search).get('for'); go(list.some((x) => x[0] === want) ? want : list[0][0]); return el;
}
export const num = (v, d = 2) => (Number.isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: d }) : '-');
export const readNum = (s) => { const t = String(s).replace(/[,\s]/g, ''); return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? +t : NaN; };

export async function xlsx() { if (!window.XLSX) await loadScript(`${VENDOR}xlsx/xlsx.full.min.js`); return window.XLSX; }
/** Rows of text from an Excel or CSV file (what a person sees in each cell). */
export async function fileRows(file) {
  const buf = await file.arrayBuffer(); if (/\.(csv|tsv|txt)$/i.test(file.name)) return parseCsv(readText(buf).text);
  const X = await xlsx(); let wb; try { wb = X.read(buf); } catch (e) { throw new Error(/password/i.test(e.message) ? T('This Excel file has a password. Save a copy without it first.', 'ไฟล์ Excel นี้มีรหัสผ่าน กรุณาบันทึกสำเนาแบบไม่มีรหัสผ่านก่อน') : T('This file could not be read. Use Excel or CSV.', 'อ่านไฟล์นี้ไม่ได้ กรุณาใช้ไฟล์ Excel หรือ CSV')); }
  return X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' }).map((r) => r.map((v) => String(v).trim())).filter((r) => r.some(Boolean));
}
/** Paste box + file button for a list; onrows gets rows of text. */
export function listInput(sample, onrows, fail) {
  const box = area({ rows: 6, id: 'e-list', 'aria-label': T('List', 'รายการ') }, (v) => onrows(parseCsv(v))); box.value = sample;
  const drop = dropArea(T('Open an Excel or CSV list', 'เปิดรายการจาก Excel หรือ CSV'), T('or copy cells from Excel and paste them below', 'หรือคัดลอกเซลล์จาก Excel แล้ววางด้านล่าง'), '.xlsx,.xls,.xlsm,.csv,.tsv,.txt,.ods', false, async (f) => { try { const r = await fileRows(f[0]); if (!r.length) throw new Error(T('This file has no rows.', 'ไฟล์นี้ไม่มีข้อมูล')); box.value = r.map((x) => x.map((v) => (/["\t\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join('\t')).join('\n'); onrows(r); } catch (e) { fail(e); } }, 'e-list-file');
  return h('div', { class: 'k-stack e-listin' }, drop, box);
}
export const dateText = (t) => t.toLocaleDateString(TH ? 'th-TH-u-ca-buddhist' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export { TH, T, h, btn, field, select, check, toast };
