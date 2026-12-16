// Company stamps as used in Thai offices: รับแล้ว / อนุมัติ / จ่ายแล้ว ... with the date
// (Buddhist year by default) and who stamped it. Drawn on a canvas in TH Sarabun New
// (hosted on this site), so Thai is shaped by the browser, then placed as a PDF stamp.

export const STAMPS = [
  { key: 'received', th: 'รับแล้ว', en: 'RECEIVED', color: '#1d4ed8', pdf: 'Received' },
  { key: 'approved', th: 'อนุมัติ', en: 'APPROVED', color: '#15803d', pdf: 'Approved' },
  { key: 'paid', th: 'จ่ายแล้ว', en: 'PAID', color: '#b91c1c', pdf: 'Paid' },
  { key: 'checked', th: 'ตรวจสอบแล้ว', en: 'CHECKED', color: '#1d4ed8', pdf: 'Checked' },
  { key: 'copy', th: 'สำเนาถูกต้อง', en: 'CERTIFIED TRUE COPY', color: '#1e3a8a', pdf: 'CertifiedCopy' },
  { key: 'rejected', th: 'ไม่อนุมัติ', en: 'NOT APPROVED', color: '#b91c1c', pdf: 'NotApproved' },
  { key: 'cancelled', th: 'ยกเลิก', en: 'CANCELLED', color: '#b91c1c', pdf: 'Void' },
  { key: 'urgent', th: 'ด่วน', en: 'URGENT', color: '#b91c1c', pdf: 'Urgent' },
  { key: 'confidential', th: 'ลับ', en: 'CONFIDENTIAL', color: '#b91c1c', pdf: 'Confidential' },
  { key: 'draft', th: 'ฉบับร่าง', en: 'DRAFT', color: '#475569', pdf: 'Draft' },
];

const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// '2026-12-16' -> '16 ธ.ค. 2569' (th) or '16 Dec 2026' (en)
export function stampDate(iso, lang = 'th') {
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y || !m || !d) return '';
  return lang === 'th' ? `${d} ${TH_MONTHS[m - 1]} ${y + 543}` : `${d} ${EN_MONTHS[m - 1]} ${y}`;
}
export const todayIso = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };

let fontP = null;
export function loadStampFont(base) {
  if (!fontP) {
    fontP = (async () => {
      try {
        const ff = new FontFace('UpmStampTH', `url(${base}fonts/THSarabunNew-Bold.ttf)`, { weight: '700' });
        await ff.load(); document.fonts.add(ff); return 'UpmStampTH';
      } catch (_) { fontP = null; return 'sans-serif'; }
    })();
  }
  return fontP;
}

// draws the stamp; returns the canvas (transparent outside the ink). Size in CSS px at scale 1.
// o: { stamp, text (custom), lang: 'th'|'en'|'both', date (iso or ''), dateLang, name, scale }
export async function drawStamp(o, base) {
  const fam = await loadStampFont(base);
  const s = o.stamp || STAMPS[0]; const color = o.color || s.color;
  const main = o.text || (o.lang === 'en' ? s.en : s.th);
  const sub = o.text ? '' : o.lang === 'both' ? s.en : '';
  const lines = [];
  if (o.date) lines.push(`${o.dateLang === 'en' ? 'Date' : 'วันที่'} ${stampDate(o.date, o.dateLang || 'th')}`);
  if (o.name) lines.push(`${o.dateLang === 'en' ? 'By' : 'โดย'} ${o.name}`);
  const K = o.scale || 4;
  const meas = document.createElement('canvas').getContext('2d');
  // sizes in CSS px; the drawing canvas is scaled by K, so fonts are given unscaled
  const font = (px, w = 700) => `${w} ${px}px "${fam}", "Tahoma", sans-serif`;
  meas.font = font(34); const wMain = meas.measureText(main).width;
  meas.font = font(13); const wSub = sub ? meas.measureText(sub).width + sub.length * 1.2 : 0;
  meas.font = font(17, 700); const wLines = Math.max(0, ...lines.map((t) => meas.measureText(t).width));
  const W = Math.ceil(Math.max(150, wMain, wSub, wLines) + 34);
  const H = Math.ceil(16 + 32 + (sub ? 15 : 0) + (lines.length ? 6 + lines.length * 19 : 0) + 12);
  const cv = document.createElement('canvas'); cv.width = W * K; cv.height = H * K;
  const ctx = cv.getContext('2d'); ctx.scale(K, K);
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineJoin = 'round';
  const rr = (x, y, w, h, r) => { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); };
  ctx.lineWidth = 2.6; rr(2, 2, W - 4, H - 4, 9); ctx.stroke();
  ctx.lineWidth = 1; rr(6, 6, W - 12, H - 12, 6); ctx.stroke();
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  let y = 12 + 30;
  ctx.font = font(34); ctx.fillText(main, W / 2, y);
  if (sub) { y += 15; ctx.font = font(13); if ('letterSpacing' in ctx) ctx.letterSpacing = '1.2px'; ctx.fillText(sub, W / 2, y); if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'; }
  if (lines.length) {
    y += 6; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(14, y); ctx.lineTo(W - 14, y); ctx.stroke();
    ctx.font = font(17, 700);
    lines.forEach((t) => { y += 19; ctx.fillText(t, W / 2, y - 3); });
  }
  // a stamp's ink is never quite even
  ctx.globalCompositeOperation = 'destination-out';
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < W * H * 0.02; i++) { ctx.globalAlpha = 0.25 + rnd() * 0.35; ctx.fillRect(rnd() * W, rnd() * H, 0.6 + rnd() * 1.2, 0.6 + rnd() * 1.2); }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  return { canvas: cv, w: W, h: H };
}
