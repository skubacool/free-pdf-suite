// Personal data that Thailand's PDPA protects, found in a line of PDF text:
// Thai ID card numbers (13 digits whose last digit checks out), phone numbers, bank
// account numbers and e-mail addresses. Pure functions: no page, no PDF.
//
// No look-behind assertions (older iPhones cannot parse them): every pattern captures an
// optional leading character (group 1) and the data itself (group 2).

export const PDPA_TYPES = {
  thaiid: { label: 'Thai ID numbers', one: 'Thai ID number', th: 'เลขบัตรประชาชน' },
  bank: { label: 'Bank account numbers', one: 'Bank account number', th: 'เลขบัญชีธนาคาร' },
  phone: { label: 'Phone numbers', one: 'Phone number', th: 'เบอร์โทรศัพท์' },
  email: { label: 'E-mail addresses', one: 'E-mail address', th: 'อีเมล' },
};

// Thai digits count as digits (same length, so positions do not move)
const toAscii = (s) => s.replace(/[๐-๙]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x0E50 + 48));
const digitsOf = (s) => toAscii(s).replace(/\D/g, '');

// the 13th digit of a Thai ID is a check digit over the first twelve
export function thaiIdValid(s) {
  const d = digitsOf(s);
  if (d.length !== 13 || /^(\d)\1+$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += +d[i] * (13 - i);
  return (11 - (sum % 11)) % 10 === +d[12];
}

const RE = {
  thaiid: /(^|\D)(\d(?:[ -]?\d){12})(?!\d)/g,
  bankFmt: /(^|\D)(\d{3}-\d{1,2}-\d{4,6}-\d)(?!\d)/g,
  email: /()([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g,
  phone: /(^|[^\d+])((?:\+66[ -]?|0)(?:[689](?:[ -]?\d){8}|[2-7](?:[ -]?\d){7}))(?!\d)/g,
  bankPlain: /(^|\D)(\d(?:[ -]?\d){9,14})(?!\d)/g,
};
const BANK_WORDS = /บัญชี|ธนาคาร|bank|account|a\/c|acct|acc\.?\s*no/i;

// all personal data in one line of text: [{ type, from, to, text }], no overlaps.
// context: text near the line (the line before), so a plain number next to the word
// "account" / "บัญชี" counts as a bank account number.
export function findPersonalData(line, context = '') {
  const text = toAscii(line);
  const out = [];
  const free = (a, b) => !out.some((m) => a < m.to && m.from < b);
  const scan = (re, type, ok = () => true) => {
    re.lastIndex = 0; let m;
    while ((m = re.exec(text))) {
      if (!m[0]) { re.lastIndex++; continue; }
      const from = m.index + m[1].length, to = from + m[2].length;
      if (ok(m[2]) && free(from, to)) out.push({ type, from, to, text: line.slice(from, to) });
      re.lastIndex = to;
    }
  };
  scan(RE.thaiid, 'thaiid', thaiIdValid);
  scan(RE.bankFmt, 'bank');
  scan(RE.email, 'email');
  scan(RE.phone, 'phone');
  if (BANK_WORDS.test(line) || BANK_WORDS.test(context)) scan(RE.bankPlain, 'bank', (s) => { const n = digitsOf(s).length; return n >= 10 && n <= 15; });
  return out.sort((a, b) => a.from - b.from);
}

// shown in the list without giving the whole number away: 1-2345-•••••-••-3
export function maskValue(type, s) {
  if (type === 'email') { const [u, d] = s.split('@'); return `${u.slice(0, 2)}${'•'.repeat(Math.max(1, u.length - 2))}@${d}`; }
  let seen = 0; const total = digitsOf(s).length;
  return s.replace(/[0-9๐-๙]/g, (c) => { seen++; return seen <= 2 || seen > total - 2 ? c : '•'; });
}
