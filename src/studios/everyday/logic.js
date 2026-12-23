// Rules behind the everyday tools: no page, no DOM, so they can be tested on their own (tests/everyday_logic.mjs).

// ---- money is kept in satang (whole numbers), never in fractions ----
/** "1,250.50" -> 125050; null when it is not an amount. Thai digits are read too; a third decimal is rounded. */
export function toSatang(s) {
  const t = arabicDigits(String(s ?? '')).replace(/[,\s฿]/g, '').replace(/บาท$/, '');
  const m = /^(-?)(\d{0,15})(?:\.(\d*))?$/.exec(t); if (!m || !(m[2] || m[3])) return null;
  const f = (m[3] || '').padEnd(3, '0'), v = Number(m[2] || 0) * 100 + Number(f.slice(0, 2)) + (f[2] >= '5' ? 1 : 0);
  return Number.isSafeInteger(v) ? (m[1] && v ? -v : v) : null;
}
export const money = (satang) => (satang / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const TD = '๐๑๒๓๔๕๖๗๘๙';
export const arabicDigits = (s) => s.replace(/[๐-๙]/g, (c) => TD.indexOf(c));
export const thaiDigits = (s) => s.replace(/\d/g, (c) => TD[c]);

const N = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'], P = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];
function readThai(s, higher = false) {
  s = s.replace(/^0+(?=\d)/, '');
  if (s.length > 6) { const head = s.slice(0, -6), tail = s.slice(-6); return `${readThai(head, higher)}ล้าน${+tail ? readThai(tail, true) : ''}`; }
  let out = '';
  [...s].forEach((c, i) => {
    const d = +c, p = s.length - 1 - i; if (!d) return;
    if (p === 1) out += d === 1 ? 'สิบ' : d === 2 ? 'ยี่สิบ' : `${N[d]}สิบ`;
    else if (p === 0 && d === 1 && (out || higher)) out += 'เอ็ด';
    else out += N[d] + P[p];
  });
  return out || N[0];
}
export function bahtTextTh(satang) {
  const a = Math.abs(satang), b = String(Math.floor(a / 100)), s = a % 100;
  return (satang < 0 ? 'ลบ' : '') + (+b || !s ? `${readThai(b)}บาท` : '') + (s ? `${readThai(String(s))}สตางค์` : 'ถ้วน');
}
const E1 = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), E10 = ',,twenty,thirty,forty,fifty,sixty,seventy,eighty,ninety'.split(',');
function readEn(n) {
  if (n < 20) return E1[n];
  if (n < 100) return E10[Math.floor(n / 10)] + (n % 10 ? `-${E1[n % 10]}` : '');
  if (n < 1000) return `${E1[Math.floor(n / 100)]} hundred${n % 100 ? ` ${readEn(n % 100)}` : ''}`;
  for (const [v, w] of [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']]) if (n >= v) return `${readEn(Math.floor(n / v))} ${w}${n % v ? ` ${readEn(n % v)}` : ''}`;
  return '';
}
export function bahtTextEn(satang) {
  const a = Math.abs(satang), b = Math.floor(a / 100), s = a % 100;
  const t = `${satang < 0 ? 'minus ' : ''}${b || !s ? `${readEn(b)} baht` : ''}${b && s ? ' and ' : ''}${s ? `${readEn(s)} satang` : ' only'}`;
  return t[0].toUpperCase() + t.slice(1);
}

// ---- VAT 7% and withholding tax (worked out on the price before VAT) ----
export const VAT = 7;
const pct = (v, r) => Math.round((v * Math.round(r * 100)) / 10000);
/** from: 'base' (price before VAT), 'total' (price with VAT) or 'net' (money received). vat and wht are percentages. */
export function tax(amount, { from = 'base', vat = VAT, wht = 0 } = {}) {
  const work = (base) => { const v = pct(base, vat), w = pct(base, wht); return { base, vat: v, total: base + v, wht: w, net: base + v - w }; };
  if (from === 'base') return { ...work(amount), exact: true };
  const near = Math.round((amount * 100) / (100 + vat - (from === 'net' ? wht : 0))); let best = null;
  for (let d = 0; d <= 3; d++) for (const b of d ? [near - d, near + d] : [near]) { const r = work(b); if (r[from] === amount) return { ...r, exact: true }; best = best || r; }
  if (from === 'total') return { base: near, vat: amount - near, total: amount, wht: pct(near, wht), net: amount - pct(near, wht), exact: true };
  return { ...best, exact: false }; // some net amounts cannot come from any whole-satang price
}

// ---- dates: plain calendar days (UTC noon-free arithmetic, so clock changes cannot shift a day) ----
const DAY = 86400000;
export const ymd = (y, m, d) => { const t = new Date(Date.UTC(2000, 0, 1)); t.setUTCFullYear(y, m - 1, d); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t : null; };
/** Reads 2026-12-23, 23/12/2026, 23/12/2569 and 23-12-2569 (years from 2400 on are Buddhist years). */
export function readDate(s) {
  const t = arabicDigits(String(s || '').trim()); let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t), y, mo, d;
  if (m) [, y, mo, d] = m; else { m = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4})$/.exec(t); if (!m) return null; [, d, mo, y] = m; }
  y = +y; if (y >= 2400) y -= 543; return y > 0 ? ymd(y, +mo, +d) : null;
}
export const isoDate = (t) => `${String(t.getUTCFullYear()).padStart(4, '0')}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
const lastDay = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
/** Same day some months later; 31 January + 1 month = the last day of February. */
export function addMonths(t, n) { const k = t.getUTCFullYear() * 12 + t.getUTCMonth() + n, y = Math.floor(k / 12), m = k - y * 12; return new Date(Date.UTC(y, m, Math.min(t.getUTCDate(), lastDay(y, m)))); }
export const addDays = (t, n) => new Date(+t + n * DAY);
export const daysBetween = (a, b) => Math.round((b - a) / DAY);
export function ymdBetween(a, b) {
  let months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth(); if (addMonths(a, months) > b) months -= 1;
  return { y: Math.floor(months / 12), m: months % 12, d: daysBetween(addMonths(a, months), b) };
}
/** Working days from a to b, both counted. off: weekday numbers (0 = Sunday); holidays: ISO dates. */
export function workDays(a, b, off = [0, 6], holidays = []) {
  const h = new Set(holidays); let n = 0, skipped = 0;
  for (let t = a; t <= b; t = addDays(t, 1)) { if (off.includes(t.getUTCDay())) continue; if (h.has(isoDate(t))) skipped++; else n++; }
  return { days: n, holidays: skipped };
}
export function addWorkDays(t, n, off = [0, 6], holidays = []) { const h = new Set(holidays), step = n < 0 ? -1 : 1; if (off.length > 6) return null; for (let left = Math.abs(n), guard = 0; left && guard < 200000; guard++) { t = addDays(t, step); if (!off.includes(t.getUTCDay()) && !h.has(isoDate(t))) left--; } return t; }

// ---- land: 1 rai = 4 ngan = 400 square wa = 1,600 square metres ----
export const WA = 4;
export function toLand(sqm) { const wa = Math.round((sqm / WA) * 100) / 100, rai = Math.floor(wa / 400), ngan = Math.floor((wa - rai * 400) / 100); return { rai, ngan, wa: Math.round((wa - rai * 400 - ngan * 100) * 100) / 100 }; }
export const fromLand = ({ rai = 0, ngan = 0, wa = 0 }) => (rai * 400 + ngan * 100 + wa) * WA;

// ---- text typed with the wrong keyboard language (US layout <-> Thai Kedmanee) ----
const EN = '`1234567890-=qwertyuiop[]\\asdfghjkl;\'zxcvbnm,./~!@#$%^&*()_+QWERTYUIOP{}|ASDFGHJKL:"ZXCVBNM<>?';
const TK = '_ๅ/-ภถุึคตจขชๆไำพะัีรนยบลฃฟหกดเ้่าสวงผปแอิืทมใฝ%+๑๒๓๔ู฿๕๖๗๘๙๐"ฎฑธํ๊ณฯญฐ,ฅฤฆฏโฌ็๋ษศซ.()ฉฮฺ์?ฒฬฦ';
const e2t = new Map([...EN].map((c, i) => [c, TK[i]])), t2e = new Map([...TK].map((c, i) => [c, EN[i]]));
export const guessKeyboard = (s) => ((s.match(/[฀-๿]/g) || []).length > (s.match(/[A-Za-z]/g) || []).length ? 'en' : 'th');
export const fixKeyboard = (s, to = guessKeyboard(s)) => [...s].map((c) => (to === 'th' ? e2t : t2e).get(c) ?? c).join('');
export const KEYS_OK = [...EN].length === [...TK].length && t2e.size === [...TK].length;

// ---- PromptPay QR (EMV merchant QR, Bank of Thailand standard) ----
const tlv = (id, v) => id + String(v.length).padStart(2, '0') + v;
export function crc16(s) { let c = 0xffff; for (const ch of s) { c ^= ch.charCodeAt(0) << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; } return c.toString(16).toUpperCase().padStart(4, '0'); }
export function thaiIdOk(id) { if (!/^\d{13}$/.test(id)) return false; let s = 0; for (let i = 0; i < 12; i++) s += +id[i] * (13 - i); return (11 - (s % 11)) % 10 === +id[12]; }
/** Kind of PromptPay number: phone (10 digits), id (13, checked) or wallet (15); null when it cannot be one. */
export function promptPayId(s) {
  let d = arabicDigits(String(s)).replace(/[\s\-().]/g, ''); if (/^\+?66\d{9}$/.test(d)) d = `0${d.replace(/^\+?66/, '')}`;
  if (/^0[689]\d{8}$/.test(d)) return { kind: 'phone', value: d };
  if (thaiIdOk(d)) return { kind: 'id', value: d };
  if (/^\d{15}$/.test(d)) return { kind: 'wallet', value: d };
  return null;
}
export function promptPay(id, satang) {
  const who = id.kind === 'phone' ? tlv('01', `0066${id.value.slice(1)}`) : tlv(id.kind === 'id' ? '02' : '03', id.value);
  const s = tlv('00', '01') + tlv('01', satang ? '12' : '11') + tlv('29', tlv('00', 'A000000677010111') + who) + tlv('53', '764') + (satang ? tlv('54', (satang / 100).toFixed(2)) : '') + tlv('58', 'TH') + '6304';
  return s + crc16(s);
}
/** Reads a payment QR; null when it is not one or its check code is wrong. */
export function readPayment(s) {
  if (!/^000201/.test(s) || crc16(s.slice(0, -4)) !== s.slice(-4).toUpperCase()) return null;
  const parse = (t) => { const o = {}; for (let i = 0; i + 4 <= t.length;) { const n = +t.slice(i + 2, i + 4); if (Number.isNaN(n)) break; o[t.slice(i, i + 2)] = t.slice(i + 4, i + 4 + n); i += 4 + n; } return o; };
  const f = parse(s), p = parse(f['29'] || ''), bill = parse(f['30'] || '');
  const to = p['01'] ? p['01'].replace(/^0066/, '0') : p['02'] || p['03'] || bill['01'] || '';
  return { promptpay: !!(f['29'] || f['30']), to, amount: f['54'] || '', name: f['59'] || '', currency: f['53'] || '' };
}

// ---- loans ----
/** Equal monthly payments on the balance left. rate = percent a year. */
export function loan(amount, rate, months, extra = 0) {
  const r = rate / 1200, pay = r ? (amount * r) / (1 - (1 + r) ** -months) : amount / months, rows = []; let left = amount, interest = 0;
  const p = Math.round(pay * 100) / 100;
  for (let i = 1; i <= months && left > 0.004; i++) {
    const int = Math.round(left * r * 100) / 100, due = i === months ? left + int : Math.min(left + int, p + extra), cap = due - int;
    left = Math.max(0, Math.round((left - cap) * 100) / 100); interest += int; rows.push({ i, pay: due, int, cap, left });
  }
  return { pay: p, interest: Math.round(interest * 100) / 100, rows, months: rows.length };
}
/** Flat-rate loan (cars, instalments): interest on the full amount for the whole term, and the real yearly rate behind it. */
export function flatLoan(amount, rate, months) {
  const interest = (amount * rate * months) / 1200, pay = (amount + interest) / months; let lo = 0, hi = 1;
  for (let i = 0; i < 100; i++) { const r = (lo + hi) / 2, v = r ? (pay * (1 - (1 + r) ** -months)) / r : pay * months; if (v > amount) lo = r; else hi = r; }
  return { pay: Math.round(pay * 100) / 100, interest: Math.round(interest * 100) / 100, real: Math.round(lo * 1200 * 100) / 100 };
}

// ---- broken Thai text ----
const cp = (enc) => { const d = new TextDecoder(enc), m = new Map(); for (let i = 128; i < 256; i++) { const c = d.decode(new Uint8Array([i])); if (c !== '\uFFFD') m.set(c, i); } return m; };
let c1252, c874;
const back = (s, map) => { const o = new Uint8Array(s.length * 1); let n = 0; for (const c of s) { const k = c.charCodeAt(0); if (k < 128) o[n++] = k; else { const b = map.get(c) ?? (k < 256 ? k : null); if (b == null) return null; o[n++] = b; } } return o.slice(0, n); };
const thaiCount = (s) => (s.match(/[ก-ฮ]/g) || []).length;
const strict = (b) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (_) { return null; } };
/** Puts right Thai that was opened with the wrong character set; returns the text unchanged when it is fine. */
export function fixThai(s) {
  c1252 = c1252 || cp('windows-1252'); c874 = c874 || cp('windows-874');
  if (!/[^\x00-\x7f]/.test(s)) return s;
  let b = back(s, c874), t = b && strict(b); if (t && thaiCount(t) && /[เธ]/.test(s)) return t; // UTF-8 opened as Thai Windows
  b = back(s, c1252); if (!b) return s;
  t = strict(b); if (t && thaiCount(t)) return t; // UTF-8 opened as Western
  if (thaiCount(s)) return s;
  t = new TextDecoder('windows-874').decode(b); return thaiCount(t) >= (s.match(/[^\x00-\x7f]/g) || []).length * 0.4 && /[¡-ÿ]{2}/.test(s) ? t : s; // Thai Windows opened as Western
}
/** Text of a CSV/TXT file, whatever character set it was saved in. */
export function readText(bytes) {
  const u = new Uint8Array(bytes);
  if (u[0] === 0xff && u[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(u), from: 'UTF-16' };
  const t = strict(u); if (t != null) { const f = t.split('\n').map(fixThai).join('\n'); return { text: f.replace(/^\uFEFF/, ''), from: f === t ? 'UTF-8' : 'mixed' }; }
  return { text: new TextDecoder('windows-874').decode(u), from: 'Windows Thai' };
}
export function parseCsv(text, sep) {
  const first = text.slice(0, 5000).split(/\r?\n/)[0] || ''; const s = sep || ['\t', ';', ',', '|'].map((c) => [first.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = [[]]; let q = false, cell = '', i = 0;
  const end = () => { rows[rows.length - 1].push(cell); cell = ''; };
  for (; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && !cell) q = true; else if (c === s) end(); else if (c === '\n') { end(); rows.push([]); } else if (c !== '\r') cell += c;
  }
  end(); return rows.filter((r) => r.some((v) => v !== ''));
}
export const toCsv = (rows) => `\uFEFF${rows.map((r) => r.map((v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n')}\r\n`;

// ---- passwords ----
export function randomInt(n) { const max = Math.floor(4294967296 / n) * n, u = new Uint32Array(1); do crypto.getRandomValues(u); while (u[0] >= max); return u[0] % n; }
export function password(len, sets) {
  const all = sets.join(''), out = sets.slice(0, len).map((s) => s[randomInt(s.length)]); while (out.length < len) out.push(all[randomInt(all.length)]);
  for (let i = out.length - 1; i > 0; i--) { const j = randomInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; } return out.join('');
}
