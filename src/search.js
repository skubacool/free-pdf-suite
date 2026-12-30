// Home page search by task: "make photo smaller", "join files", "รวมไฟล์", "ลดขนาดรูป".
const TH = (document.documentElement.getAttribute('lang') || 'en') === 'th';
// Words that mean the same thing here. A typed word matches a tool when the tool mentions any word of its group.
const SAME = [
  'photo photos picture pictures pic image images jpg jpeg png webp heic รูป รูปภาพ ภาพ ภาพถ่าย รูปถ่าย',
  'smaller small compress shrink reduce lighter optimize squeeze ลด เล็ก เล็กลง บีบอัด บีบ ย่อ ลดขนาด',
  'size resize dimensions mb kb ขนาด',
  'merge join combine together รวม ต่อ รวมไฟล์ รวมกัน',
  'split separate divide extract แยก แบ่ง ตัด แยกไฟล์',
  'sign signature esign เซ็น ลายเซ็น ลงนาม เซ็นชื่อ ลงชื่อ',
  'edit change modify correct แก้ แก้ไข เปลี่ยน ปรับ',
  'word docx doc เวิร์ด', 'excel xlsx xls csv spreadsheet sheet table เอ็กเซล เอกเซล ตาราง ชีต', 'powerpoint pptx ppt slides สไลด์',
  'convert turn export into แปลง แปลงไฟล์ เปลี่ยนเป็น', 'scan scanner scanned สแกน', 'camera กล้อง',
  'ocr recognize copy ข้อความ คัดลอก text', 'password passwords protect lock secure encrypt รหัส รหัสผ่าน ล็อก ป้องกัน', 'unlock open ปลดล็อก เปิด',
  'delete remove erase clean ลบ เอาออก นำออก', 'background bg พื้นหลัง', 'rotate turn flip mirror หมุน กลับด้าน พลิก', 'crop trim cut ครอบ ครอบตัด ตัด', 'page pages หน้า', 'number numbers numbering เลข หมายเลข ตัวเลข', 'watermark stamp ลายน้ำ ตราประทับ ประทับตรา',
  'hide redact blackout censor private pdpa ปิดข้อมูล ปิดทับ เซ็นเซอร์ ข้อมูลส่วนบุคคล', 'compare difference different diff เทียบ เปรียบเทียบ ต่าง', 'form forms fill แบบฟอร์ม ฟอร์ม กรอก',
  'video clip movie mp4 film วิดีโอ คลิป หนัง', 'sound audio voice music mp3 noise เสียง เพลง', 'subtitle subtitles caption captions transcript คำบรรยาย ซับ ซับไตเติล ถอดเสียง', 'record recorder recording บันทึก อัด อัดหน้าจอ', 'screen หน้าจอ', 'poster banner design logo card โปสเตอร์ แบนเนอร์ ออกแบบ โลโก้ นามบัตร',
  'passport visa id พาสปอร์ต หนังสือเดินทาง วีซ่า บัตร', 'qr qrcode คิวอาร์ คิวอาร์โค้ด', 'barcode label labels sticker บาร์โค้ด ป้าย สติกเกอร์', 'pay payment promptpay money พร้อมเพย์ จ่าย จ่ายเงิน รับเงิน ชำระเงิน โอน โอนเงิน เงิน',
  'baht บาท', 'words คำ คำอ่าน ตัวอักษร ตัวหนังสือ', 'tax vat withholding wht ภาษี แวต หัก หักณที่จ่าย', 'invoice bill receipt quotation ใบแจ้งหนี้ บิล ใบเสร็จ ใบเสนอราคา', 'date dates day days calendar วันที่ วัน ปฏิทิน พศ คศ วันทำงาน', 'age birthday อายุ วันเกิด', 'land rai wa plot ที่ดิน ไร่ งาน วา ตารางวา โฉนด', 'loan mortgage instalment installment interest กู้ เงินกู้ ผ่อน ค่างวด ดอกเบี้ย สินเชื่อ โปะ', 'percent percentage discount margin profit เปอร์เซ็นต์ ร้อยละ ส่วนลด กำไร', 'unit units convert measure หน่วย', 'gold weight ทอง ทองคำ น้ำหนัก', 'keyboard typed typing แป้นพิมพ์ คีย์บอร์ด พิมพ์ผิด ลืมเปลี่ยนภาษา', 'count counter นับ นับคำ', 'sort order arrange organize reorder เรียง จัดเรียง เรียงลำดับ', 'duplicate duplicates repeated ซ้ำ', 'certificate certificates diploma ประกาศนียบัตร เกียรติบัตร ใบประกาศ วุฒิบัตร', 'letter letters mail merge จดหมาย หนังสือ', 'zip archive folder บีบไฟล์ ซิป โฟลเดอร์', 'email mail อีเมล เมล ส่งเมล', 'website web เว็บ เว็บไซต์', 'file files document documents pdf ไฟล์ เอกสาร',
].map((g) => g.split(' '));
// What each tool is for, in words people type. Keyed by the page's folder name.
const ALSO = {
  'powerpoint-to-pdf': 'ppt pptx slides presentation สไลด์ พาวเวอร์พอยต์ พรีเซนต์', 'heic-to-pdf': 'iphone photo ไอโฟน รูป', 'signature-maker': 'sign autograph transparent png ลายเซ็น ลายมือชื่อ พื้นหลังใส', 'withholding-tax-certificate': 'wht 50 tawi bis pnd ทวิ 50ทวิ หักณที่จ่าย ภงด', 'salary-certificate': 'income letter employment visa loan รับรอง เงินเดือน รายได้ วีซ่า กู้', 'payslip-maker': 'pay slip salary wage payroll สลิป เงินเดือน', 'leave-request-form': 'sick annual vacation absence ลา ลาป่วย ลากิจ พักร้อน', 'office-forms': 'employment letter petty cash voucher template hr รับรองการทำงาน เงินสดย่อย ใบเบิก ใบสำคัญจ่าย แทนใบเสร็จ', 'resume-maker': 'cv curriculum vitae job application biodata เรซูเม่ ประวัติ สมัครงาน ซีวี',
  'income-tax-calculator': 'personal salary allowance refund ภาษีเงินได้ บุคคลธรรมดา ลดหย่อน เงินคืน เงินเดือน', 'overtime-severance-calculator': 'ot overtime layoff labour law โอที ล่วงเวลา เลิกจ้าง ชดเชย', 'electricity-cost-calculator': 'electric bill power air conditioner ค่าไฟ แอร์', 'savings-calculator': 'compound interest save goal ออม ฝาก', 'fuel-cost-calculator': 'petrol gas trip car ev น้ำมัน เดินทาง', 'gpa-calculator': 'grade average student เกรด นักศึกษา', 'bmi-calculator': 'body weight health น้ำหนัก สุขภาพ', 'random-picker': 'lucky draw wheel spin names teams raffle สุ่ม จับฉลาก แบ่งกลุ่ม', 'online-timer': 'countdown stopwatch pomodoro clock นับถอยหลัง นาฬิกา จับเวลา', 'meeting-time-planner': 'time zone world clock โซนเวลา ต่างประเทศ ประชุม', 'email-signature-maker': 'gmail outlook footer ลายเซ็นอีเมล', 'quotation-invoice-maker': 'quote receipt billing note delivery tax invoice purchase order ใบวางบิล ใบส่งของ ใบกำกับภาษี ใบสั่งซื้อ', 'parcel-label-maker': 'shipping address online seller พัสดุ ที่อยู่ จ่าหน้า ขนส่ง', 'calendar-maker': 'print month year holiday ปฏิทิน วันหยุด', 'split-bill': 'share restaurant dinner friends หาร ค่าอาหาร',
  'promptpay-qr': 'shop payment qr พร้อมเพย์ รับเงิน ร้านค้า', 'baht-text': 'cheque amount in words บาทถ้วน เช็ค ตัวเลขเป็นตัวอักษร', 'tax-calculator': 'vat withholding ภาษีมูลค่าเพิ่ม หักณที่จ่าย', 'date-calculator': 'working days age buddhist year อายุ วันทำงาน', 'land-area-converter': 'rai ngan wa land', 'thai-keyboard-fixer': 'wrong language keyboard พิมพ์ผิดภาษา ลืมเปลี่ยนภาษา', 'text-tools': 'word count sort duplicate lines นับคำ', 'loan-calculator': 'car house mortgage บ้าน รถ', 'percentage-calculator': 'discount margin ส่วนลด', 'unit-converter': 'length weight gold temperature btu ทองคำ หน่วย',
  'qr-code-reader': 'scan read qr barcode camera สแกน อ่าน', 'barcode-labels': 'print stickers price tags พิมพ์ ป้ายราคา', 'mail-merge-pdf': 'certificate letter names list รายชื่อ', 'excel-tools': 'merge split duplicate rows csv thai รวม แยก ลบแถวซ้ำ ภาษาไทยเพี้ยน', 'zip-files': 'unzip folder แตกไฟล์', 'password-generator': 'random pin password สุ่ม',
  'compress-image': 'photo smaller reduce size ลดขนาดรูป', 'compress-image-to-size': 'photo under kb', 'compress-pdf': 'smaller email size ลดขนาด', 'compress-pdf-to-size': 'smaller limit mb ลดขนาดให้ไม่เกิน', 'merge-pdf': 'join combine', 'jpg-to-pdf': 'photo to pdf รูปเป็น pdf', 'scan-to-pdf': 'camera paper document scanner', 'sign-pdf': 'signature', 'pdf-to-word': 'convert edit in word', 'pdf-to-excel': 'convert table', 'ocr-pdf': 'copy text from scan', 'redact-pdf': 'hide private pdpa', 'remove-image-background': 'cut out transparent พื้นหลังใส', 'resize-image': 'dimensions pixels', 'passport-photo': 'visa id photo รูปติดบัตร',
};
const STOP = new Set('a an the to my me i it its of for in on with and or how do does can you want need make made please into from is are be some this that all one tool tools free online'.split(' ').concat('ทำ ทำให้ ให้ ที่ ใน ของ และ หรือ จะ อยาก ต้องการ ฉัน ผม ช่วย ได้ ไหม อย่างไร ยังไง วิธี การ แบบ เป็น จาก ลง ขึ้น เครื่องมือ ฟรี'.split(' ')));
const thai = /[\u0E00-\u0E7F]/, clean = (s) => s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}%]+/gu, ' ').trim();
const known = [...new Set(SAME.flat().filter((w) => thai.test(w)))].sort((a, b) => b.length - a.length);
const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('th', { granularity: 'word' }) : null;
/** Words of a query. Thai has no spaces: known task words are taken out first, then the browser's word list is used. */
export function queryWords(q) {
  const out = [];
  for (const part of clean(q).split(' ')) {
    if (!thai.test(part)) { if (part) out.push(part); continue; }
    let rest = part; while (rest) {
      const k = known.find((w) => rest.startsWith(w)); if (k) { out.push(k); rest = rest.slice(k.length); continue; }
      const w = seg ? [...seg.segment(rest)][0].segment : rest; out.push(w); rest = rest.slice(w.length);
    }
  }
  const keep = out.filter((w) => !STOP.has(w)); return [...new Set(keep.length ? keep : out)];
}
const has = (hay, w) => (thai.test(w) ? hay.includes(w) : new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(hay));
/** How well one tool ({ name, text }) answers the words: 0 = not at all; `full` when every word is covered. */
export function score(tool, words, raw) {
  let s = 0, hit = 0;
  for (const w of words) {
    const near = SAME.filter((g) => g.some((x) => x === w || (w.length > 3 && !thai.test(w) && x.startsWith(w)))).flat();
    const v = has(tool.name, w) ? 3 : near.some((x) => has(tool.name, x)) ? 2.5 : has(tool.text, w) ? 1.5 : near.some((x) => has(tool.text, x)) ? 1 : 0; if (v) hit++; s += v * (w === 'pdf' || w === 'file' || w === 'files' || w === 'ไฟล์' ? 0.4 : 1);
  }
  if (raw && tool.name.includes(raw)) { s += 4; hit = words.length; } else if (raw && tool.text.includes(raw)) { s += 2; hit = words.length; }
  return { s: s + 0.5 / tool.name.split(' ').length, hit, full: hit === words.length };
}

/** The best tools for what was typed. items: [{ slug, title, body }]. */
export function ranked(items, q) {
  const raw = clean(q), ws = queryWords(q), all = items.map((x) => ({ x, ...score({ name: clean(`${x.title} ${x.slug.replace(/-/g, ' ')} ${/-to-/.test(x.slug) ? 'convert แปลง' : ''}`), text: clean(`${x.title} ${x.body} ${ALSO[x.slug] || ''}`) }, ws, raw) })).filter((r) => r.hit), full = all.filter((r) => r.full);
  return { full: !!full.length, list: (full.length ? full : all).sort((a, b) => b.s - a.s).slice(0, full.length ? 60 : 6).map((r) => r.x) };
}
export function initSearch() {
  const main = document.getElementById('hm-main'), input = document.getElementById('search-tools'), res = document.getElementById('search-results'), empty = document.getElementById('search-empty'), clearBtn = document.getElementById('search-clear'); if (!main || !input) return;
  const items = [...main.querySelectorAll('.hm-groups .tc')].map((el) => ({ el, slug: el.dataset.slug, title: el.querySelector('b').textContent, body: el.querySelector('small').textContent }));
  const apply = () => {
    const v = input.value.trim(), on = !!clean(v); clearBtn.hidden = !input.value; main.hidden = on; res.hidden = !on; empty.hidden = true; if (!on) { res.replaceChildren(); return; }
    const { full, list } = ranked(items, v); res.replaceChildren(...list.map((t) => { const c = t.el.cloneNode(true); c.classList.remove('more'); c.querySelectorAll('[data-star]').forEach((x) => x.remove()); return c; }));
    empty.textContent = !list.length ? (TH ? `ไม่พบเครื่องมือสำหรับ "${v}" ลองใช้คำอื่น เช่น "รวม" "ลดขนาด" หรือ "แปลง"` : `Nothing found for "${v}". Try other words, such as "join", "smaller" or "convert".`) : !full ? (TH ? 'ไม่มีเครื่องมือที่ตรงทั้งหมด นี่คือที่ใกล้เคียง' : 'No exact match. These are the closest.') : ''; empty.hidden = !empty.textContent;
  };
  input.addEventListener('input', apply); input.addEventListener('keydown', (e) => { const a = res.querySelector('a'); if (e.key === 'Enter' && a && !res.hidden) { e.preventDefault(); a.click(); } else if (e.key === 'Escape' && input.value) { e.preventDefault(); input.value = ''; apply(); } });
  clearBtn.addEventListener('click', () => { input.value = ''; apply(); input.focus(); });
  document.addEventListener('keydown', (e) => { if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '') && !document.querySelector('dialog[open]')) { e.preventDefault(); input.focus(); } });
  if (input.value) apply();
}
