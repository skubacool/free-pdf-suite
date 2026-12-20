// PDF accessibility checker (/pdf-accessibility-checker/): checks a PDF against the parts of
// PDF/UA and WCAG that can be tested by a program, fixes what can be fixed safely (title, language,
// show-title, tab order, tooltips from field names), and lists what a person must still check.
// Runs in this tab; nothing is uploaded.
const TH = (document.documentElement.lang || 'en').startsWith('th');
const t = (en, th) => (TH ? th : en);
const $ = (s, r = document) => r.querySelector(s);

function N(PL, n) { return PL.PDFName.of(n); }
const str = (PL, v) => { if (!v) return ''; try { if (v instanceof PL.PDFString || v instanceof PL.PDFHexString) return v.decodeText(); } catch (_) { /* odd string */ } return String(v); };

/** Run the checks. Returns { items:[{id, level:'pass'|'fail'|'warn'|'manual', title, detail, fix}], facts } */
export async function checkPdf(PL, pdfjs, bytes) {
  const doc = await PL.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const cat = doc.catalog; const ctx = doc.context; const items = []; const add = (o) => items.push(o);
  const n = doc.getPageCount();
  // tagged
  const mark = cat.lookup(N(PL, 'MarkInfo')); const marked = mark instanceof PL.PDFDict && String(mark.get(N(PL, 'Marked'))) === 'true';
  const tree = cat.lookup(N(PL, 'StructTreeRoot'));
  add({ id: 'tags', level: marked && tree ? 'pass' : 'fail', title: t('Tagged PDF (structure for screen readers)', 'PDF มีแท็กโครงสร้าง (สำหรับโปรแกรมอ่านหน้าจอ)'),
    detail: marked && tree ? t('The file has a structure tree, so screen readers can tell headings, paragraphs, lists and tables apart.', 'ไฟล์มีโครงสร้าง โปรแกรมอ่านหน้าจอแยกหัวข้อ ย่อหน้า รายการ และตารางได้')
      : t('No tags. Screen readers will read the text as one stream, with no headings or tables. Export again from Word / Google Docs with "accessible PDF" or "document structure tags" switched on — tags cannot be added reliably afterwards.', 'ไม่มีแท็ก โปรแกรมอ่านหน้าจอจะอ่านเป็นข้อความต่อกันโดยไม่รู้หัวข้อหรือตาราง ให้ส่งออก PDF ใหม่จาก Word หรือ Google Docs โดยเปิดตัวเลือก "PDF ที่เข้าถึงได้" หรือ "แท็กโครงสร้างเอกสาร"') });
  // title
  const title = (() => { try { return doc.getTitle() || ''; } catch (_) { return ''; } })();
  const vp = cat.lookup(N(PL, 'ViewerPreferences')); const showTitle = vp instanceof PL.PDFDict && String(vp.get(N(PL, 'DisplayDocTitle'))) === 'true';
  add({ id: 'title', level: title.trim() && showTitle ? 'pass' : 'fail', title: t('Document title', 'ชื่อเอกสาร'), fix: 'title',
    detail: title.trim() ? (showTitle ? t(`“${title}” — shown in the window title.`, `“${title}” แสดงที่แถบชื่อหน้าต่าง`) : t(`“${title}” is set but readers show the file name instead. Fix: show the title.`, `ตั้งชื่อ “${title}” ไว้แล้ว แต่โปรแกรมจะแสดงชื่อไฟล์แทน แก้ได้ด้วยการตั้งให้แสดงชื่อเอกสาร`)) : t('No title. Screen readers announce the file name, which is often meaningless.', 'ไม่มีชื่อเอกสาร โปรแกรมอ่านหน้าจอจะอ่านชื่อไฟล์แทน ซึ่งมักไม่มีความหมาย') });
  // language
  const lang = str(PL, cat.lookup(N(PL, 'Lang')));
  add({ id: 'lang', level: lang ? 'pass' : 'fail', title: t('Document language', 'ภาษาของเอกสาร'), fix: 'lang',
    detail: lang ? t(`Set to “${lang}”.`, `ตั้งเป็น “${lang}”`) : t('Not set. Screen readers may read Thai text with an English voice (or the other way round).', 'ยังไม่ได้ตั้ง โปรแกรมอ่านหน้าจออาจอ่านภาษาไทยด้วยเสียงภาษาอังกฤษ') });
  // text on each page (scanned pages)
  const pj = await pdfjs.getDocument({ data: bytes.slice(0) }).promise; const noText = []; let chars = 0;
  for (let i = 1; i <= pj.numPages; i++) { const pg = await pj.getPage(i); const tc = await pg.getTextContent(); const c = tc.items.reduce((a, it) => a + it.str.trim().length, 0); chars += c; if (c < 5) noText.push(i); }
  let perms = null; try { perms = await pj.getPermissions(); } catch (_) { /* none */ }
  pj.destroy();
  add({ id: 'text', level: !noText.length ? 'pass' : noText.length === n ? 'fail' : 'warn', title: t('Real text (not only pictures of text)', 'มีข้อความจริง (ไม่ใช่รูปภาพของข้อความ)'),
    detail: !noText.length ? t('Every page has selectable text.', 'ทุกหน้ามีข้อความที่เลือกได้')
      : t(`${noText.length === n ? 'No page' : `Page${noText.length > 1 ? 's' : ''} ${noText.slice(0, 12).join(', ')}${noText.length > 12 ? '…' : ''}`} ${noText.length === n ? 'has' : noText.length > 1 ? 'have' : 'has'} no text — probably scanned. Run OCR so the text can be read aloud and searched.`, `${noText.length === n ? 'ไม่มีหน้าใดมีข้อความ' : `หน้า ${noText.slice(0, 12).join(', ')} ไม่มีข้อความ`} น่าจะเป็นเอกสารสแกน ให้ทำ OCR เพื่อให้อ่านออกเสียงและค้นหาได้`),
    link: noText.length ? '../ocr-pdf/' : null });
  // pictures without alternative text (needs tags)
  let figs = 0, figsNoAlt = 0, headings = 0, tables = 0, thCells = 0;
  if (tree instanceof PL.PDFDict) {
    const seen = new Set(); const walk = (o, depth) => {
      if (depth > 200) return; const d = o instanceof PL.PDFRef ? ctx.lookup(o) : o;
      if (o instanceof PL.PDFRef) { if (seen.has(o.toString())) return; seen.add(o.toString()); }
      if (d instanceof PL.PDFArray) { d.asArray().forEach((x) => walk(x, depth + 1)); return; }
      if (!(d instanceof PL.PDFDict)) return;
      const s = d.get(N(PL, 'S')); const sn = s instanceof PL.PDFName ? s.decodeText() : '';
      if (sn === 'Figure') { figs++; if (!d.has(N(PL, 'Alt')) && !d.has(N(PL, 'ActualText'))) figsNoAlt++; }
      if (/^H[1-6]?$/.test(sn)) headings++; if (sn === 'Table') tables++; if (sn === 'TH') thCells++;
      const k = d.get(N(PL, 'K')); if (k) walk(k, depth + 1);
    };
    walk(tree.get(N(PL, 'K')), 0);
    add({ id: 'alt', level: !figs ? 'manual' : figsNoAlt ? 'fail' : 'pass', title: t('Alternative text for pictures', 'ข้อความอธิบายรูปภาพ'),
      detail: !figs ? t('No tagged pictures. If the document has meaningful pictures or charts, they need tags with a description.', 'ไม่พบรูปที่ติดแท็ก ถ้าเอกสารมีรูปหรือกราฟที่สำคัญ ต้องมีคำอธิบายรูป') : figsNoAlt ? t(`${figsNoAlt} of ${figs} pictures have no description. Add alt text in the source document (Word: right-click › Edit Alt Text) and export again.`, `รูป ${figsNoAlt} จาก ${figs} รูปไม่มีคำอธิบาย ให้เพิ่มในเอกสารต้นฉบับ (Word: คลิกขวา › แก้ไขข้อความแสดงแทน) แล้วส่งออกใหม่`) : t(`All ${figs} pictures have a description.`, `รูปทั้ง ${figs} รูปมีคำอธิบาย`) });
    add({ id: 'head', level: headings ? 'pass' : n > 2 ? 'warn' : 'manual', title: t('Headings', 'หัวข้อ'), detail: headings ? t(`${headings} tagged headings — screen-reader users can jump between sections.`, `มีหัวข้อที่ติดแท็ก ${headings} รายการ ผู้ใช้โปรแกรมอ่านหน้าจอข้ามไปแต่ละส่วนได้`) : t('No tagged headings. Use Heading styles in the source document.', 'ไม่มีหัวข้อที่ติดแท็ก ให้ใช้สไตล์หัวเรื่องในเอกสารต้นฉบับ') });
    if (tables) add({ id: 'tables', level: thCells ? 'pass' : 'warn', title: t('Table headers', 'หัวตาราง'), detail: thCells ? t(`${tables} table(s) with header cells.`, `ตาราง ${tables} ตารางมีเซลล์หัวตาราง`) : t(`${tables} table(s) without header cells — screen readers cannot say which column a value belongs to. Mark the header row in the source (Word: Repeat as header row).`, `ตาราง ${tables} ตารางไม่มีเซลล์หัวตาราง ให้กำหนดแถวหัวตารางในเอกสารต้นฉบับ`) });
  }
  // fonts embedded
  const notEmb = new Set();
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PL.PDFDict)) continue; const ty = obj.get(N(PL, 'Type')); if (!(ty instanceof PL.PDFName) || ty.decodeText() !== 'Font') continue;
    const st = obj.get(N(PL, 'Subtype')); const sub = st instanceof PL.PDFName ? st.decodeText() : '';
    if (sub === 'Type3' || sub === 'Type0') continue;
    const fd = obj.lookup(N(PL, 'FontDescriptor'));
    const base = obj.get(N(PL, 'BaseFont')); const name = base instanceof PL.PDFName ? base.decodeText() : '?';
    if (!(fd instanceof PL.PDFDict)) { if (!/^(Times|Helvetica|Courier|Symbol|ZapfDingbats)/.test(name)) notEmb.add(name); continue; }
    if (!fd.has(N(PL, 'FontFile')) && !fd.has(N(PL, 'FontFile2')) && !fd.has(N(PL, 'FontFile3'))) notEmb.add(name.replace(/^[A-Z]{6}\+/, ''));
  }
  add({ id: 'fonts', level: notEmb.size ? 'warn' : 'pass', title: t('Fonts embedded', 'ฝังฟอนต์ในไฟล์'), detail: notEmb.size ? t(`Not embedded: ${[...notEmb].slice(0, 8).join(', ')}. Text may show in a different font, or wrongly, on other devices.`, `ไม่ได้ฝัง: ${[...notEmb].slice(0, 8).join(', ')} ตัวอักษรอาจแสดงผิดบนเครื่องอื่น`) : t('All fonts are inside the file.', 'ฝังฟอนต์ครบทุกตัว') });
  // bookmarks for long documents
  const outl = cat.lookup(N(PL, 'Outlines')); const hasBm = outl instanceof PL.PDFDict && outl.has(N(PL, 'First'));
  if (n >= 10) add({ id: 'bm', level: hasBm ? 'pass' : 'warn', title: t('Bookmarks', 'บุ๊กมาร์ก'), detail: hasBm ? t('The document has bookmarks for moving around.', 'เอกสารมีบุ๊กมาร์กสำหรับไปยังส่วนต่าง ๆ') : t(`${n} pages and no bookmarks. Add them with the Bookmarks tool, or export with “Create bookmarks from headings”.`, `มี ${n} หน้าแต่ไม่มีบุ๊กมาร์ก เพิ่มได้ด้วยเครื่องมือบุ๊กมาร์ก หรือส่งออกโดยเลือก “สร้างบุ๊กมาร์กจากหัวเรื่อง”`), link: hasBm ? null : '../pdf-bookmark-editor/' });
  // forms: tooltips, tab order
  let fields = 0, noTip = 0; try { const f = doc.getForm(); for (const fl of f.getFields()) { fields++; if (!fl.acroField.dict.has(N(PL, 'TU'))) noTip++; } } catch (_) { /* no form */ }
  if (fields) add({ id: 'tips', level: noTip ? 'fail' : 'pass', title: t('Form field descriptions', 'คำอธิบายช่องกรอกฟอร์ม'), fix: noTip ? 'tips' : null, detail: noTip ? t(`${noTip} of ${fields} fields have no description (tooltip); a screen reader just says “edit text”. Fix: use each field's name as its description, then check the wording.`, `ช่อง ${noTip} จาก ${fields} ช่องไม่มีคำอธิบาย โปรแกรมอ่านหน้าจอจะอ่านแค่ “ช่องข้อความ” แก้ได้โดยใช้ชื่อช่องเป็นคำอธิบาย แล้วตรวจถ้อยคำอีกครั้ง`) : t(`All ${fields} fields have a description.`, `ทุกช่อง (${fields}) มีคำอธิบาย`) });
  let annPages = 0, noTabs = 0; doc.getPages().forEach((p) => { const a = p.node.lookup(N(PL, 'Annots')); if (a instanceof PL.PDFArray && a.size()) { annPages++; const tb = p.node.get(N(PL, 'Tabs')); if (!(tb instanceof PL.PDFName) || tb.decodeText() !== 'S') noTabs++; } });
  if (annPages) add({ id: 'tabs', level: noTabs ? 'fail' : 'pass', title: t('Tab order follows the structure', 'ลำดับการกด Tab ตามโครงสร้าง'), fix: noTabs ? 'tabs' : null, detail: noTabs ? t(`${noTabs} page(s) with links or fields do not set the tab order. Fix: follow the document structure.`, `${noTabs} หน้าที่มีลิงก์หรือช่องกรอกไม่ได้กำหนดลำดับ Tab แก้ได้โดยให้เป็นไปตามโครงสร้างเอกสาร`) : t('Set on every page with links or fields.', 'กำหนดไว้ทุกหน้าที่มีลิงก์หรือช่องกรอก') });
  // security blocking assistive technology
  if (perms && Array.isArray(perms)) {
    const COPY = 16, ACC = 512; const blocked = !perms.includes(ACC) && !perms.includes(COPY);
    add({ id: 'perm', level: blocked ? 'fail' : 'pass', title: t('Security lets screen readers read the text', 'การป้องกันไฟล์ยอมให้โปรแกรมอ่านหน้าจออ่านข้อความ'), detail: blocked ? t('The file’s security blocks text access for assistive technology. Remove the restriction (Unlock tool) or allow “content access for accessibility”.', 'การป้องกันไฟล์ปิดการเข้าถึงข้อความของโปรแกรมช่วยการเข้าถึง ให้ปลดล็อกไฟล์ หรืออนุญาต “การเข้าถึงเนื้อหาเพื่อการเข้าถึง”') : t('Text access is allowed.', 'อนุญาตให้เข้าถึงข้อความ'), link: blocked ? '../unlock-pdf/' : null });
  }
  // what a person must check
  add({ id: 'manual', level: 'manual', title: t('Still check by eye', 'ต้องตรวจด้วยตาเอง'), detail: t('Reading order makes sense • colour is not the only way information is shown • text contrast is at least 4.5:1 • link text says where it goes • headings follow the outline (H1, H2…)', 'ลำดับการอ่านสมเหตุสมผล • ไม่ใช้สีอย่างเดียวในการสื่อความหมาย • ความต่างของสีตัวอักษรกับพื้นอย่างน้อย 4.5:1 • ข้อความลิงก์บอกว่าไปที่ไหน • หัวข้อเรียงตามลำดับ (H1, H2…)') });
  return { items, facts: { pages: n, title, lang, chars, marked: !!(marked && tree) } };
}

/** Apply the safe fixes. opts: { title, lang, tips, tabs } */
export async function fixPdf(PL, bytes, opts) {
  const doc = await PL.PDFDocument.load(bytes, { updateMetadata: false }); const cat = doc.catalog;
  if (opts.title) { doc.setTitle(opts.title, { showInWindowTitleBar: true }); }
  else if (doc.getTitle()) { const vp = cat.lookup(N(PL, 'ViewerPreferences')); const d = vp instanceof PL.PDFDict ? vp : doc.context.obj({}); d.set(N(PL, 'DisplayDocTitle'), PL.PDFBool.True); cat.set(N(PL, 'ViewerPreferences'), d); }
  if (opts.lang) cat.set(N(PL, 'Lang'), PL.PDFString.of(opts.lang));
  if (opts.tips) { try { for (const f of doc.getForm().getFields()) { const d = f.acroField.dict; if (!d.has(N(PL, 'TU'))) d.set(N(PL, 'TU'), PL.PDFHexString.fromText(f.getName().split('.').pop().replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'))); } } catch (_) { /* no form */ } }
  if (opts.tabs) doc.getPages().forEach((p) => { const a = p.node.lookup(N(PL, 'Annots')); if (a instanceof PL.PDFArray && a.size()) p.node.set(N(PL, 'Tabs'), N(PL, 'S')); });
  return doc.save({ useObjectStreams: false });
}

// ------------------------------------------------------------------ page UI
function ui() {
  const app = $('#a11y-app'); if (!app) return;
  const st = { file: null, bytes: null, res: null };
  const msg = $('#a-msg'), list = $('#a-list');
  const say = (m) => { msg.hidden = !m; msg.textContent = m || ''; };
  const ICON = { pass: '✅', fail: '❌', warn: '⚠️', manual: '👁️' };
  async function open(f) {
    if (!f || !(/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name))) { say(t('Please choose a PDF file.', 'โปรดเลือกไฟล์ PDF')); return; }
    st.file = f; st.bytes = new Uint8Array(await f.arrayBuffer()); await run();
  }
  async function run() {
    say(t('Checking…', 'กำลังตรวจ…')); list.textContent = ''; $('#a-fixbox').hidden = true;
    try {
      if (!window.pdfjsLib.GlobalWorkerOptions.workerSrc) window.pdfjsLib.GlobalWorkerOptions.workerSrc = (`https://cdn.jsdelivr.net/npm/pdfjs-dist@${(window.pdfjsLib && window.pdfjsLib.version) || '3.11.174'}/build/pdf.worker.min.${parseInt((window.pdfjsLib && window.pdfjsLib.version) || '3', 10) >= 4 ? 'mjs' : 'js'}`);
      st.res = await checkPdf(window.PDFLib, window.pdfjsLib, st.bytes);
    } catch (err) { say(`❌ ${/encrypt|password/i.test(err.message) ? t('This PDF needs a password. Unlock it first.', 'ไฟล์นี้มีรหัสผ่าน ให้ปลดล็อกก่อน') : err.message || err}`); return; }
    const it = st.res.items; const fails = it.filter((x) => x.level === 'fail').length, warns = it.filter((x) => x.level === 'warn').length, passes = it.filter((x) => x.level === 'pass').length;
    say(`${st.file.name}: ${t(`${passes} passed · ${fails} failed · ${warns} to improve`, `ผ่าน ${passes} · ไม่ผ่าน ${fails} · ควรปรับ ${warns}`)}`);
    for (const x of it) {
      const d = document.createElement('div'); d.className = `st-card a-item a-${x.level}`;
      const h = document.createElement('div'); h.className = 'a-t'; h.textContent = `${ICON[x.level]} ${x.title}`;
      const p = document.createElement('p'); p.className = 'st-muted'; p.style.margin = '.3rem 0 0'; p.textContent = x.detail;
      d.append(h, p);
      if (x.link) { const a = document.createElement('a'); a.href = x.link; a.textContent = t('Open the tool →', 'เปิดเครื่องมือ →'); a.style.fontSize = '.9rem'; d.appendChild(a); }
      list.appendChild(d);
    }
    const fixes = new Set(it.filter((x) => x.fix && x.level !== 'pass').map((x) => x.fix));
    $('#a-fixbox').hidden = !fixes.size;
    $('#a-f-title').closest('label').hidden = !fixes.has('title'); $('#a-f-lang').closest('label').hidden = !fixes.has('lang');
    $('#a-f-tips').closest('label').hidden = !fixes.has('tips'); $('#a-f-tabs').closest('label').hidden = !fixes.has('tabs');
    $('#a-title').value = st.res.facts.title || st.file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ');
    $('#a-lang').value = /[\u0E00-\u0E7F]/.test(st.res.facts.title) || TH ? 'th-TH' : 'en-US';
    $('#a-report').disabled = false;
  }
  $('#a-fix').addEventListener('click', async () => {
    const o = { title: !$('#a-f-title').closest('label').hidden && $('#a-f-title').checked ? $('#a-title').value.trim() : '', lang: !$('#a-f-lang').closest('label').hidden && $('#a-f-lang').checked ? $('#a-lang').value : '', tips: !$('#a-f-tips').closest('label').hidden && $('#a-f-tips').checked, tabs: !$('#a-f-tabs').closest('label').hidden && $('#a-f-tabs').checked };
    try {
      const out = await fixPdf(window.PDFLib, st.bytes, o); st.bytes = out;
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([out], { type: 'application/pdf' })); a.download = st.file.name.replace(/\.pdf$/i, '') + ' (accessible).pdf'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      await run();
    } catch (err) { say(`❌ ${err.message || err}`); }
  });
  $('#a-report').addEventListener('click', () => {
    if (!st.res) return; const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const rows = st.res.items.map((x) => `<tr><td>${ICON[x.level]}</td><td><b>${esc(x.title)}</b><br>${esc(x.detail)}</td></tr>`).join('');
    const h = `<!doctype html><html lang="${TH ? 'th' : 'en'}"><meta charset="utf-8"><title>${esc(t('Accessibility check', 'ผลตรวจการเข้าถึง'))} – ${esc(st.file.name)}</title><style>body{font-family:system-ui,sans-serif;max-width:820px;margin:2rem auto;color:#12233F}td{border-top:1px solid #D7DDE6;padding:.6rem;vertical-align:top}</style><h1>${esc(t('PDF accessibility check', 'ผลตรวจการเข้าถึง PDF'))}</h1><p>${esc(st.file.name)} · ${st.res.facts.pages} ${esc(t('pages', 'หน้า'))} · ${new Date().toLocaleString()}</p><table>${rows}</table><p style="color:#4F5B6B;font-size:.9rem">${esc(t('Automatic checks cover part of PDF/UA and WCAG 2.1; the items marked 👁️ need a person. Made on this device by upmypdf.com.', 'การตรวจอัตโนมัติครอบคลุมบางส่วนของ PDF/UA และ WCAG 2.1 รายการที่มี 👁️ ต้องตรวจด้วยคน สร้างในเครื่องของคุณโดย upmypdf.com'))}</p></html>`;
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([h], { type: 'text/html' })); a.download = st.file.name.replace(/\.pdf$/i, '') + ' - accessibility.html'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  });
  const drop = $('#a-drop'), inp = $('#a-file');
  drop.addEventListener('click', () => inp.click()); drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
  inp.addEventListener('change', () => { open(inp.files[0]); inp.value = ''; });
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); }); drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); open(e.dataTransfer.files[0]); });
  window.__a11y = { st, checkPdf, fixPdf, open };
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ui); else ui();
