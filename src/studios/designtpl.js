// Page sizes and starter layouts for Design Studio. Layouts take their colours, fonts, name and
// logo from the brand kit. Lengths are CSS pixels (96 per inch).
import { T } from './appkit.js';

const mm = (v) => Math.round((v * 96) / 25.4);
// id, name, size text, width, height, use, points per pixel (when not 0.75)
export const SIZES = [
  ['a4', T('A4 upright', 'A4 แนวตั้ง'), '210 × 297 mm', mm(210), mm(297), 'print'],
  ['a4l', T('A4 sideways', 'A4 แนวนอน'), '297 × 210 mm', mm(297), mm(210), 'print'],
  ['a3', T('A3 poster', 'โปสเตอร์ A3'), '297 × 420 mm', mm(297), mm(420), 'print'],
  ['a5', T('A5 leaflet', 'ใบปลิว A5'), '148 × 210 mm', mm(148), mm(210), 'print'],
  ['card', T('Name card', 'นามบัตร'), '90 × 54 mm', mm(90), mm(54), 'print'],
  ['rollup', T('Roll-up banner', 'โรลอัป'), '800 × 2000 mm', 800, 2000, 'print', 72 / 25.4],
  ['square', T('Square post', 'โพสต์จัตุรัส'), '1080 × 1080', 1080, 1080, 'screen'],
  ['portrait', T('Tall post', 'โพสต์แนวตั้ง'), '1080 × 1350', 1080, 1350, 'screen'],
  ['story', T('Story / Reels cover', 'สตอรี / ปก Reels'), '1080 × 1920', 1080, 1920, 'screen'],
  ['wide', T('Slide or video cover', 'สไลด์ / ปกวิดีโอ'), '1920 × 1080', 1920, 1080, 'screen'],
  ['cover', T('Facebook cover', 'ปก Facebook'), '1640 × 624', 1640, 624, 'screen'],
  ['line', T('LINE rich message', 'LINE rich message'), '1040 × 1040', 1040, 1040, 'screen'],
];
const tx = (text, left, top, width, fontSize, o = {}) => ({ type: 'Textbox', text, left, top, width, fontSize, ...o });
const rc = (left, top, width, height, fill, o = {}) => ({ type: 'Rect', left, top, width, height, fill, ...o });
const logo = (left, top, w, h) => ({ logo: true, left, top, w, h });
const dark = (c) => { const v = parseInt(c.slice(1), 16); return ((v >> 16) * 0.299 + ((v >> 8) & 255) * 0.587 + (v & 255) * 0.114) < 150; };
const on = (c) => (dark(c) ? '#ffffff' : '#12233F');
const contact = (b) => b.contact || T('Telephone · e-mail · website', 'โทรศัพท์ · อีเมล · เว็บไซต์');
const company = (b) => b.name || T('Company name', 'ชื่อบริษัท');

/** Each layout: id, name, size id, build(w, h, brand) -> { bg, objs } */
export const TEMPLATES = [
  ['notice', T('Office notice', 'ประกาศสำนักงาน'), 'a4', (w, h, b) => ({ bg: '#ffffff', objs: [
    rc(0, 0, w, 18, b.p), logo(60, 56, 170, 64),
    tx(T('NOTICE', 'ประกาศ'), 60, 190, w - 120, 74, { hd: 1, fill: b.p, anim: 'left' }), rc(60, 306, 90, 6, b.a),
    tx(T('Office closed for the New Year holiday', 'เรื่อง วันหยุดเทศกาลปีใหม่'), 60, 344, w - 120, 34, { hd: 1, fill: '#12233F', anim: 'up' }),
    tx(T('Dear all,\n\nWrite the details here: what is happening, when, and who to contact with questions.\n\nThank you for your co-operation.', 'เรียน พนักงานทุกท่าน\n\nพิมพ์รายละเอียดที่นี่ เช่น เรื่องที่แจ้ง วันและเวลา และผู้ที่ติดต่อสอบถามได้\n\nขอขอบคุณในความร่วมมือ'), 60, 470, w - 120, 23, { fill: '#33415C', lineHeight: 1.5, anim: 'up' }),
    rc(60, h - 150, w - 120, 1.5, '#D7DDE6'), tx(company(b), 60, h - 130, w - 120, 20, { hd: 1, fill: b.p }), tx(contact(b), 60, h - 94, w - 120, 16, { fill: '#4F5B6B' })] })],
  ['event', T('Event poster', 'โปสเตอร์กิจกรรม'), 'a3', (w, h, b) => ({ bg: '#ffffff', objs: [
    rc(0, 0, w, h * 0.46, b.p), { type: 'Circle', left: w - 330, top: -120, radius: 230, fill: b.a, opacity: 0.9 }, logo(80, 76, 230, 86),
    tx(T('Safety Day', 'วันความปลอดภัย'), 80, h * 0.2, w - 160, 116, { hd: 1, fill: on(b.p), lineHeight: 1.05, anim: 'left' }),
    tx(T('Learn, practise and take care of each other', 'เรียนรู้ ฝึกฝน และดูแลกัน'), 80, h * 0.37, w - 160, 38, { fill: on(b.p), anim: 'up' }),
    tx(T('Friday 15 January', 'วันศุกร์ที่ 15 มกราคม'), 80, h * 0.51, w - 160, 54, { hd: 1, fill: b.p, anim: 'up' }),
    tx(T('09:00 to 16:00 · Main meeting room', 'เวลา 09.00-16.00 น. · ห้องประชุมใหญ่'), 80, h * 0.575, w - 160, 32, { fill: '#33415C', anim: 'up' }),
    tx(T('• First-aid demonstration\n• Working-at-height practice\n• Fire extinguisher training\n• Prizes for the best team', '• สาธิตการปฐมพยาบาล\n• ฝึกทำงานบนที่สูง\n• ฝึกใช้ถังดับเพลิง\n• รางวัลสำหรับทีมที่ดีที่สุด'), 80, h * 0.66, w - 160, 34, { fill: '#33415C', lineHeight: 1.45 }),
    rc(0, h - 120, w, 120, '#F4F6F9'), tx(b.contact || T('Questions? Ask the HR team', 'สอบถามเพิ่มเติมที่ฝ่ายบุคคล'), 80, h - 82, w - 160, 28, { fill: '#33415C' })] })],
  ['promo', T('Social post', 'โพสต์ประชาสัมพันธ์'), 'square', (w, h, b) => ({ bg: '#F4F6F9', objs: [
    rc(0, 0, 36, h, b.p), logo(96, 84, 260, 90),
    tx(T('We are hiring', 'รับสมัครงาน'), 96, 280, w - 190, 128, { hd: 1, fill: b.p, lineHeight: 1.05, anim: 'left' }),
    tx(T('Sales engineer · 2 positions', 'วิศวกรฝ่ายขาย 2 อัตรา'), 96, 470, w - 190, 54, { fill: '#33415C', anim: 'up' }),
    rc(96, 590, w - 192, 200, '#ffffff', { rx: 18, ry: 18, anim: 'up' }),
    tx(T('Send your CV to our HR team today', 'ส่งประวัติมาที่ฝ่ายบุคคลได้วันนี้'), 136, 655, w - 272, 46, { hd: 1, fill: b.s, anim: 'up' }),
    tx(contact(b), 96, h - 140, w - 190, 34, { fill: '#4F5B6B' })] })],
  ['card', T('Name card', 'นามบัตร'), 'card', (w, h, b) => ({ bg: '#ffffff', objs: [
    rc(0, 0, 10, h, b.p), logo(w - 122, 18, 100, 38), tx(T('First Last', 'ชื่อ นามสกุล'), 28, 64, w - 56, 21, { hd: 1, fill: b.p }), tx(T('Position', 'ตำแหน่ง'), 28, 96, w - 56, 11.5, { fill: b.s }),
    tx(`${company(b)}\n${contact(b)}`, 28, 138, w - 56, 10, { fill: '#33415C', lineHeight: 1.35 })] })],
  ['cert', T('Certificate', 'ใบประกาศนียบัตร'), 'a4l', (w, h, b) => ({ bg: '#ffffff', objs: [
    rc(26, 26, w - 57, h - 57, 'transparent', { stroke: b.p, strokeWidth: 5 }), rc(40, 40, w - 81.5, h - 81.5, 'transparent', { stroke: b.a, strokeWidth: 1.5 }), logo(w / 2 - 100, 78, 200, 74),
    tx(T('Certificate of Completion', 'ใบประกาศนียบัตร'), 80, 172, w - 160, 56, { hd: 1, fill: b.p, textAlign: 'center' }),
    tx(T('This certifies that', 'มอบให้ไว้เพื่อแสดงว่า'), 80, 272, w - 160, 22, { fill: '#4F5B6B', textAlign: 'center' }),
    tx(T('First Last', 'ชื่อ นามสกุล'), 80, 316, w - 160, 46, { hd: 1, fill: '#12233F', textAlign: 'center' }), rc(w / 2 - 230, 398, 460, 1.5, '#9AA5B5'),
    tx(T('has completed the training "Course name"\non 15 January', 'ได้ผ่านการอบรมหลักสูตร "ชื่อหลักสูตร"\nเมื่อวันที่ 15 มกราคม'), 80, 424, w - 160, 24, { fill: '#33415C', textAlign: 'center', lineHeight: 1.45 }),
    rc(w / 2 - 130, h - 158, 260, 1.5, '#9AA5B5'), tx(T('Name\nPosition', 'ชื่อผู้ลงนาม\nตำแหน่ง'), w / 2 - 200, h - 146, 400, 18, { fill: '#4F5B6B', textAlign: 'center', lineHeight: 1.35 })] })],
  ['sign', T('Safety sign', 'ป้ายเตือน'), 'a4', (w, h, b) => ({ bg: '#ffffff', objs: [
    rc(0, 0, w, 250, '#F2A900'), tx(T('CAUTION', 'ระวัง'), 40, 50, w - 80, 118, { hd: 1, fill: '#111111', textAlign: 'center' }),
    { type: 'Triangle', left: w / 2 - 173, top: 320, width: 330, height: 288, fill: '#F2A900', stroke: '#111111', strokeWidth: 16, strokeLineJoin: 'round' },
    tx('!', w / 2 - 100, 352, 200, 200, { hd: 1, fill: '#111111', textAlign: 'center' }),
    tx(T('High voltage\nAuthorised staff only', 'ไฟฟ้าแรงสูง\nเฉพาะผู้ได้รับอนุญาตเท่านั้น'), 40, 690, w - 80, 58, { hd: 1, fill: '#111111', textAlign: 'center', lineHeight: 1.25 }),
    tx(b.contact || T('Emergency telephone', 'โทรฉุกเฉิน'), 40, h - 110, w - 80, 26, { fill: '#33415C', textAlign: 'center' })] })],
  ['report', T('Report cover', 'ปกรายงาน'), 'a4', (w, h, b) => ({ bg: '#ffffff', objs: [
    logo(64, 70, 210, 78), rc(0, h * 0.36, w, h * 0.3, b.p), rc(0, h * 0.66, w * 0.42, 14, b.a),
    tx(T('Monthly Report', 'รายงานประจำเดือน'), 64, h * 0.41, w - 128, 64, { hd: 1, fill: on(b.p), anim: 'left' }), tx(T('January', 'มกราคม'), 64, h * 0.53, w - 128, 32, { fill: on(b.p), anim: 'up' }),
    tx(T('Prepared by', 'จัดทำโดย'), 64, h * 0.74, w - 128, 18, { fill: '#4F5B6B' }), tx(company(b), 64, h * 0.768, w - 128, 28, { hd: 1, fill: b.p })] })],
  ['banner', T('Moving banner', 'แบนเนอร์เคลื่อนไหว'), 'wide', (w, h, b) => ({ bg: '#ffffff', objs: [
    rc(0, 0, w * 0.36, h, b.p, { anim: 'left' }), logo(w * 0.18 - 190, h / 2 - 100, 380, 200),
    tx(T('Welcome', 'ยินดีต้อนรับ'), w * 0.42, h * 0.26, w * 0.52, 150, { hd: 1, fill: b.p, anim: 'left', delay: 0.4 }),
    tx(T('Thank you for visiting us today', 'ขอบคุณที่มาเยี่ยมเราในวันนี้'), w * 0.42, h * 0.5, w * 0.52, 62, { fill: '#33415C', anim: 'up', delay: 0.9 }),
    rc(w * 0.42, h * 0.68, 260, 12, b.a, { anim: 'zoom', delay: 1.3 })] })],
];
