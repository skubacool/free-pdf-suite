// Rules of the second set of tools; no screen code. Checked in tests/everyday_logic.mjs.
import { ymdBetween, daysBetween, randomInt } from './logic.js';
const cap = (v, m) => Math.min(Math.max(0, v || 0), m), R2 = (v) => Math.round(v * 100) / 100;
export const BANDS = [[150000, 0], [300000, 5], [500000, 10], [750000, 15], [1000000, 20], [2000000, 25], [5000000, 30], [Infinity, 35]];
/** Thai tax on a yearly net income. */
export function bandTax(net) { let t = 0, lo = 0; for (const [hi, r] of BANDS) { if (net > lo) t += ((Math.min(net, hi) - lo) * r) / 100; lo = hi; } return R2(t); }
/** Social security, section 33: 5% of pay counted from 1,650 up to 17,500 baht (2026 to 2028). */
export const socialSecurity = (monthly) => (monthly > 0 ? Math.round(Math.min(17500, Math.max(1650, monthly)) * 0.05) : 0);
/** Personal income tax on salary. All amounts for one year, in baht. */
export function incomeTax(o) {
  const income = (o.monthly || 0) * 12 + (o.bonus || 0), expense = Math.min(income * 0.5, 100000), health = cap(o.health, 25000);
  const allow = 60000 + (o.spouse ? 60000 : 0) + (o.kids1 || 0) * 30000 + (o.kids2 || 0) * 60000 + (o.parents || 0) * 30000 + cap(o.sso, 10500) + Math.min(cap(o.life, 100000) + health, 100000) + cap(o.home, 100000) + cap(o.retire, 500000) + Math.min(cap(o.esg, 300000), income * 0.3) + Math.max(0, o.other || 0);
  const before = Math.max(0, income - expense - allow), give = Math.min(Math.max(0, o.give || 0), before * 0.1), net = R2(before - give), tax = bandTax(net), band = BANDS.find(([hi]) => net <= hi)[1];
  return { income, expense, allow: allow + give, net, tax, band, rate: income ? R2((tax / income) * 100) : 0, due: R2(tax - (o.paid || 0)) };
}
/** Days of severance pay (Labour Protection Act, section 118) for work from `a` to `b`, both days counted. */
export function severanceDays(a, b) { const days = daysBetween(a, b) + 1, next = new Date(b.getTime() + 864e5), y = ymdBetween(a, next).y; return days < 120 ? 0 : y < 1 ? 30 : y < 3 ? 90 : y < 6 ? 180 : y < 10 ? 240 : y < 20 ? 300 : 400; }
/** Overtime for one month. kind 'month': paid on holidays already; 'day': not. */
export function overtime({ pay, kind, hours = 8, ot = 0, hol = 0, holOt = 0 }) { const hr = kind === 'month' ? pay / 30 / hours : pay / hours, x = kind === 'month' ? 1 : 2; const r = { hr: R2(hr), ot: R2(hr * 1.5 * ot), hol: R2(hr * x * hol), holOt: R2(hr * 3 * holOt) }; r.total = R2(r.ot + r.hol + r.holOt); return r; }
/** Money saved: paid in at the end of each month, interest added monthly. */
export function savings(start, monthly, rate, months) { const i = rate / 1200; let b = start, paid = start; const rows = []; for (let m = 1; m <= months; m++) { b = b * (1 + i) + monthly; paid += monthly; if (m % 12 === 0 || m === months) rows.push({ m, paid: R2(paid), total: R2(b) }); } return { total: R2(b), paid: R2(paid), interest: R2(b - paid), rows }; }
/** Monthly saving needed to reach a goal. */
export function savingsGoal(goal, start, rate, months) { const i = rate / 1200, g = (1 + i) ** months, need = goal - start * g; return need <= 0 ? 0 : Math.ceil((i ? (need * i) / (g - 1) : need / months) * 100) / 100; }
export const bmi = (kg, cm) => Math.round((kg / (cm / 100) ** 2) * 10) / 10;
export const bmiBand = (b) => (b < 18.5 ? 0 : b < 23 ? 1 : b < 25 ? 2 : b < 30 ? 3 : 4);
export function shuffle(list) { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
export function groups(list, n) { const out = Array.from({ length: Math.min(n, list.length) }, () => []); shuffle(list).forEach((x, i) => out[i % out.length].push(x)); return out; }
/** The moment (UTC ms) at which a clock in `zone` shows y-m-d h:mi. */
export function zoneOffset(zone, ms) { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(ms)).map((x) => [x.type, +x.value])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(ms / 60000) * 60000; }
export function zonedTime(zone, y, m, d, h, mi) { const w = Date.UTC(y, m - 1, d, h, mi); let t = w - zoneOffset(zone, w); t = w - zoneOffset(zone, t); return t; }
/** Shares of a bill in satang. items: [{ amount, who: [index] }]. The parts always add up to the total. */
export function splitBill(n, items, { service = 0, vat = 0, discount = 0 } = {}) {
  const raw = Array(n).fill(0); for (const it of items) for (const w of it.who) raw[w] += it.amount / it.who.length;
  const sub = items.reduce((s, x) => s + (x.who.length ? x.amount : 0), 0), off = Math.min(discount, sub), total = Math.round((sub - off) * (1 + service / 100) * (1 + vat / 100)); if (!sub) return { sub: 0, total: 0, parts: raw };
  const want = raw.map((v) => (v / sub) * total), parts = want.map(Math.floor); let left = total - parts.reduce((a, b) => a + b, 0); want.map((v, i) => [v - parts[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { parts[i]++; left--; } }); return { sub, total, parts };
}
/** Totals of a sales document, in satang. mode: 'none' | 'add' | 'in' (prices include VAT). */
export function docTotals(lines, { discount = 0, mode = 'none', rate = 7, wht = 0 } = {}) { const sub = lines.reduce((s, l) => s + Math.round(l.qty * l.price), 0), after = Math.max(0, sub - discount), base = mode === 'in' ? Math.round((after * 100) / (100 + rate)) : after, vat = mode === 'add' ? Math.round((base * rate) / 100) : after - base, total = base + vat, tax = Math.round((base * wht) / 100); return { sub, discount: sub - after, base, vat, total, wht: tax, pay: total - tax }; }
