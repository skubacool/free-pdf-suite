// Document Scanner (/scan-to-pdf/): photos or camera frames -> straightened, cleaned pages ->
// one PDF, optionally made searchable (OCR) and opened straight in PDF Studio.
// Review screen: every page shows its cleaned preview; "Adjust corners" lets the person drag
// the four page corners on the photo. Everything runs in this tab; nothing is uploaded.
import { fillLangs } from './tess.js';
import { detectCorners, detectByEdges, fullFrame, quadSize, warpQuad, rotate90, rotateSmall, detectSkew, enhance, scaled, mkCanvas } from './scanimg.js';
import { pagesToSearchablePdf, ocrReader } from '../studios/ocrpdf.js';
import { shelfAdd, takeShelfParam, openInStudio } from '../shelf.js';

const WORK_MAX = 2600; // working size of a photo (long side, px): about 300 dpi on A4
const PREVIEW_MAX = 520;

export function initScanner() {
  const H = window.appHelpers; const $ = H && H.$;
  if (!H || !$('#dz-scan') || !$('#btn-scan')) return;
  const { setupDropzone, setStatus, showResult, hideResult, fmtBytes } = H;
  const TH = (document.documentElement.lang || 'en').startsWith('th');
  const t = (en, th) => (TH ? th : en);
  const st = { pages: [], stream: null, seq: 0 };

  // ---- options (built here so every copy of the panel gets them)
  const enh = $('#enh-scan');
  enh.innerHTML = `<option value="clean" selected>${t('Document — clean colour, shadows removed', 'เอกสาร — สีสะอาด ลบเงา')}</option>
    <option value="bw">${t('Black & white — crispest, smallest file', 'ขาวดำ — คมชัด ไฟล์เล็กที่สุด')}</option>
    <option value="gray">${t('Greyscale — shadows removed', 'โทนเทา — ลบเงา')}</option>
    <option value="color">${t('Original photo — no clean-up', 'รูปต้นฉบับ — ไม่ปรับแต่ง')}</option>`;
  const optBox = enh.closest('.grid') || enh.parentElement.parentElement;
  const extra = document.createElement('div'); extra.className = 'grid gap-3';
  extra.innerHTML = `
    <label class="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" id="ocr-scan" checked /> ${t('Make the text searchable and copyable (OCR)', 'ทำให้ค้นหาและคัดลอกข้อความได้ (OCR)')}</label>
    <label class="text-sm font-semibold" id="ocrlangwrap-scan">${t('Language on the pages', 'ภาษาในเอกสาร')}
      <select id="ocrlang-scan" class="mt-1.5 block w-full border border-slate-300 rounded-xl px-4 py-2.5 bg-white"><option value="tha+eng" selected>ไทย + English</option><option value="eng">English</option><option value="tha">ไทย</option></select></label>
    <label class="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" id="orient-scan" checked /> ${t('Turn sideways or upside-down pages the right way', 'หมุนหน้าที่กลับหัวหรือตะแคงให้ถูกทาง')}</label>`;
  optBox.appendChild(extra);
  const sizeSel = $('#size-scan');
  if (sizeSel && !sizeSel.querySelector('option[value="letter"]')) sizeSel.insertAdjacentHTML('beforeend', '<option value="letter">Letter</option>');
  fillLangs($('#ocrlang-scan'));
  const syncOcr = () => { $('#ocrlangwrap-scan').style.display = $('#ocr-scan').checked ? '' : 'none'; };
  $('#ocr-scan').addEventListener('change', syncOcr); syncOcr();

  // ---- per-page processing
  const opts = () => ({ auto: $('#auto-scan').checked, mode: enh.value });
  function geometry(pg, src, o) {
    // corners in this source's pixels (they are stored relative to the full photo)
    const k = src.width / pg.canvas.width;
    let q = pg.q && (pg.userQ || o.auto) ? pg.q.map((p) => ({ x: p.x * k, y: p.y * k })) : null;
    let cv = src;
    if (q) { const { w, h } = quadSize(q); cv = warpQuad(src, q, w, h); }
    cv = rotate90(cv, pg.rot);
    if (o.auto && pg.skew) cv = rotateSmall(cv, -pg.skew);
    return cv;
  }
  async function prepare(pg) {
    // corners + skew, measured once on the full photo
    if (pg.q === undefined) pg.q = detectCorners(pg.canvas) || null;
    if (pg.skew === undefined) {
      // measured on a cleaned, slightly inset copy: shadows and the page rim would swamp the text
      const sc = scaled(pg.canvas, 1200); const k = sc.width / pg.canvas.width;
      let base = sc;
      if (pg.q) { const q = pg.q.map((p) => ({ x: p.x * k, y: p.y * k })); const { w, h } = quadSize(q); base = warpQuad(sc, q, w, h); }
      const ix = Math.round(base.width * 0.04), iy = Math.round(base.height * 0.04);
      const inner = mkCanvas(base.width - 2 * ix, base.height - 2 * iy); inner.getContext('2d').drawImage(base, -ix, -iy);
      pg.skew = detectSkew(enhance(inner, 'gray'));
    }

  }
  function previewOf(pg) {
    const o = opts(); const key = JSON.stringify([o, pg.q, pg.rot, pg.skew, pg.userQ]);
    if (pg.prevKey === key && pg.prev) return pg.prev;
    const small = scaled(pg.canvas, PREVIEW_MAX * 1.6);
    pg.prev = scaled(enhance(geometry(pg, small, o), o.mode), PREVIEW_MAX); pg.prevKey = key;
    return pg.prev;
  }
  const finalOf = (pg) => { const o = opts(); return enhance(geometry(pg, pg.canvas, o), o.mode); };

  // ---- review list
  const list = $('#pages-scan');
  list.className = 'mt-4 grid gap-3';
  list.style.gridTemplateColumns = 'repeat(auto-fill,minmax(150px,1fr))';
  const btn = (act, label, title) => `<button type="button" data-act="${act}" title="${title}" aria-label="${title}" class="border border-slate-300 rounded-lg px-2 py-1 text-sm hover:bg-slate-100 min-w-[34px] min-h-[34px]">${label}</button>`;
  async function renderList() {
    list.textContent = '';
    for (let i = 0; i < st.pages.length; i++) {
      const pg = st.pages[i];
      const card = document.createElement('div'); card.className = 'bg-white border border-slate-200 rounded-xl p-2 flex flex-col gap-2'; card.dataset.i = i;
      const pv = previewOf(pg);
      const img = document.createElement('canvas'); img.width = pv.width; img.height = pv.height; img.getContext('2d').drawImage(pv, 0, 0);
      img.style.cssText = 'width:100%;height:auto;border:1px solid #e2e8f0;border-radius:4px;background:#fff;cursor:pointer';
      img.title = t('Adjust the corners', 'ปรับมุมกระดาษ'); img.dataset.act = 'edit';
      card.appendChild(img);
      const row = document.createElement('div'); row.className = 'flex flex-wrap items-center gap-1';
      row.innerHTML = `<span class="text-sm font-semibold mr-auto">${t('Page', 'หน้า')} ${i + 1}</span>${btn('edit', '⌗', t('Adjust corners', 'ปรับมุม'))}${btn('rotl', '↺', t('Turn left', 'หมุนซ้าย'))}${btn('rotr', '↻', t('Turn right', 'หมุนขวา'))}${btn('up', '↑', t('Move up', 'เลื่อนขึ้น'))}${btn('down', '↓', t('Move down', 'เลื่อนลง'))}<button type="button" data-act="rm" title="${t('Remove', 'ลบ')}" aria-label="${t('Remove page', 'ลบหน้า')} ${i + 1}" class="border border-red-200 text-red-700 rounded-lg px-2 py-1 text-sm hover:bg-red-50 min-w-[34px] min-h-[34px]">✕</button>`;
      card.appendChild(row);
      list.appendChild(card);
    }
    $('#btn-scan').disabled = !st.pages.length;
    $('#count-scan').textContent = st.pages.length ? (TH ? `พร้อม ${st.pages.length} หน้า — แตะที่ภาพเพื่อปรับมุมกระดาษ` : `${st.pages.length} page${st.pages.length > 1 ? 's' : ''} ready — tap a page to adjust its corners`) : '';
  }
  list.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const card = el.closest('[data-i]'); const i = +card.dataset.i; const pg = st.pages[i]; const act = el.dataset.act;
    if (act === 'edit') { openEditor(i); return; }
    if (act === 'rm') st.pages.splice(i, 1);
    if (act === 'rotl') pg.rot = (pg.rot + 270) % 360;
    if (act === 'rotr') pg.rot = (pg.rot + 90) % 360;
    if (act === 'up' && i > 0) [st.pages[i - 1], st.pages[i]] = [st.pages[i], st.pages[i - 1]];
    if (act === 'down' && i < st.pages.length - 1) [st.pages[i + 1], st.pages[i]] = [st.pages[i], st.pages[i + 1]];
    hideResult('scan'); renderList();
  });
  ['#auto-scan', '#enh-scan'].forEach((s) => $(s).addEventListener('change', () => { hideResult('scan'); renderList(); }));

  // ---- corner editor
  const dlg = document.createElement('div');
  dlg.id = 'scanedit'; dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-label', t('Adjust the page corners', 'ปรับมุมกระดาษ'));
  dlg.style.cssText = 'position:fixed;inset:0;z-index:80;background:rgba(18,35,63,.72);display:none;align-items:center;justify-content:center;padding:12px';
  dlg.innerHTML = `<div style="background:#fff;border-radius:8px;max-width:min(980px,100%);max-height:100%;display:flex;flex-direction:column;overflow:hidden;width:100%">
    <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 12px;border-bottom:1px solid #D7DDE6">
      <strong style="flex:1;min-width:10rem">${t('Drag the corners onto the page edges', 'ลากมุมให้ตรงกับขอบกระดาษ')}</strong>
      <button type="button" data-e="auto" class="border border-slate-300 rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-slate-100">${t('Find the page', 'หาขอบกระดาษ')}</button>
      <button type="button" data-e="full" class="border border-slate-300 rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-slate-100">${t('Whole photo', 'ทั้งภาพ')}</button>
      <button type="button" data-e="cancel" class="border border-slate-300 rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-slate-100">${t('Cancel', 'ยกเลิก')}</button>
      <button type="button" data-e="done" class="bg-brand-600 text-white rounded-lg px-4 py-1.5 text-sm font-bold">${t('Done', 'เสร็จ')}</button>
    </div>
    <div id="scanedit-stage" style="position:relative;flex:1;min-height:0;overflow:auto;background:#F4F6F9;display:flex;align-items:center;justify-content:center;padding:18px;touch-action:none">
      <div id="scanedit-wrap" style="position:relative;line-height:0">
        <canvas id="scanedit-cv" style="max-width:100%;max-height:70vh;display:block"></canvas>
        <svg id="scanedit-svg" style="position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none"><polygon fill="rgba(31,95,191,.12)" stroke="#1F5FBF" stroke-width="2"/></svg>
      </div>
    </div>
    <p style="margin:0;padding:8px 12px;font-size:13px;color:#4F5B6B">${t('Tip: use Tab to pick a corner, then the arrow keys to move it (Shift = faster).', 'เคล็ดลับ: กด Tab เพื่อเลือกมุม แล้วใช้ปุ่มลูกศรเลื่อน (กด Shift เพื่อเลื่อนเร็ว)')}</p>
  </div>`;
  document.body.appendChild(dlg);
  const ecv = dlg.querySelector('#scanedit-cv'); const wrap = dlg.querySelector('#scanedit-wrap'); const poly = dlg.querySelector('polygon');
  const names = TH ? ['มุมบนซ้าย', 'มุมบนขวา', 'มุมล่างขวา', 'มุมล่างซ้าย'] : ['Top-left corner', 'Top-right corner', 'Bottom-right corner', 'Bottom-left corner'];
  const handles = names.map((n, k) => {
    const h = document.createElement('button'); h.type = 'button'; h.setAttribute('aria-label', n); h.dataset.k = k;
    h.style.cssText = 'position:absolute;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:3px solid #1F5FBF;background:rgba(255,255,255,.85);box-shadow:0 1px 4px rgba(0,0,0,.3);cursor:grab;touch-action:none;padding:0';
    wrap.appendChild(h); return h;
  });
  let ed = null; // { i, q (photo px), k (photo px per css px) }
  const place = () => {
    const r = ecv.getBoundingClientRect(); const sx = r.width / ed.w, sy = r.height / ed.h;
    handles.forEach((h, k) => { h.style.left = `${ed.q[k].x * sx}px`; h.style.top = `${ed.q[k].y * sy}px`; });
    poly.setAttribute('points', ed.q.map((p) => `${p.x * sx},${p.y * sy}`).join(' '));
  };
  function openEditor(i) {
    const pg = st.pages[i];
    const shown = scaled(pg.canvas, 1400);
    ecv.width = shown.width; ecv.height = shown.height; ecv.getContext('2d').drawImage(shown, 0, 0);
    const k = shown.width / pg.canvas.width;
    const q = (pg.q || fullFrame(pg.canvas)).map((p) => ({ x: p.x * k, y: p.y * k }));
    ed = { i, q, w: shown.width, h: shown.height, k, rot: pg.rot };
    dlg.style.display = 'flex';
    requestAnimationFrame(place);
    handles[0].focus();
  }
  const closeEditor = () => { dlg.style.display = 'none'; ed = null; };
  let drag = null;
  handles.forEach((h, k) => {
    h.addEventListener('pointerdown', (e) => { e.preventDefault(); h.setPointerCapture(e.pointerId); drag = k; h.style.cursor = 'grabbing'; });
    h.addEventListener('pointermove', (e) => {
      if (drag !== k || !ed) return;
      const r = ecv.getBoundingClientRect();
      ed.q[k] = { x: Math.max(0, Math.min(ed.w, ((e.clientX - r.left) / r.width) * ed.w)), y: Math.max(0, Math.min(ed.h, ((e.clientY - r.top) / r.height) * ed.h)) };
      place();
    });
    const up = () => { drag = null; h.style.cursor = 'grab'; };
    h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
    h.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d || !ed) return;
      e.preventDefault(); const stp = (e.shiftKey ? 20 : 3) * (ed.w / ecv.getBoundingClientRect().width);
      ed.q[k] = { x: Math.max(0, Math.min(ed.w, ed.q[k].x + d[0] * stp)), y: Math.max(0, Math.min(ed.h, ed.q[k].y + d[1] * stp)) }; place();
    });
  });
  window.addEventListener('resize', () => { if (ed) place(); });
  dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closeEditor(); } });
  dlg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-e]'); if (!b || !ed) return;
    const pg = st.pages[ed.i];
    if (b.dataset.e === 'auto') { const q = detectCorners(pg.canvas); ed.q = (q || fullFrame(pg.canvas)).map((p) => ({ x: p.x * ed.k, y: p.y * ed.k })); place(); if (!q) setStatus('scan', t('No clear page edge was found — drag the corners by hand.', 'ไม่พบขอบกระดาษชัดเจน — ลากมุมเอง'), 'info'); }
    if (b.dataset.e === 'full') { ed.q = fullFrame(ecv).map((p) => ({ ...p })); place(); }
    if (b.dataset.e === 'cancel') closeEditor();
    if (b.dataset.e === 'done') {
      // keep a sensible order (TL,TR,BR,BL) even if corners were dragged past each other
      const q = ed.q.map((p) => ({ x: p.x / ed.k, y: p.y / ed.k }));
      const cx = q.reduce((s, p) => s + p.x, 0) / 4, cy = q.reduce((s, p) => s + p.y, 0) / 4;
      q.sort((a, b2) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b2.y - cy, b2.x - cx));
      const tl = q.reduce((best, p, idx) => (p.x + p.y < q[best].x + q[best].y ? idx : best), 0);
      pg.q = [0, 1, 2, 3].map((j) => q[(tl + j) % 4]); pg.userQ = true;
      pg.skew = 0; // the person placed the corners: do not straighten again
      closeEditor(); hideResult('scan'); renderList();
    }
  });

  // ---- adding pages
  const isImg = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(f.name);
  async function addCanvas(cv) {
    const pg = { canvas: scaled(cv, WORK_MAX), rot: 0, id: ++st.seq };
    await prepare(pg);
    st.pages.push(pg);
  }
  async function addFiles(files) {
    const imgs = files.filter(isImg);
    if (!imgs.length) { setStatus('scan', t('❌ Please choose photos (JPG, PNG or HEIC).', '❌ กรุณาเลือกรูปภาพ (JPG, PNG หรือ HEIC)'), 'error'); return; }
    for (let i = 0; i < imgs.length; i++) {
      setStatus('scan', t(`Reading photo ${i + 1} of ${imgs.length}…`, `กำลังอ่านรูปที่ ${i + 1} จาก ${imgs.length}…`));
      try {
        const im = await H.loadImageEl(imgs[i]);
        const c = mkCanvas(im.naturalWidth, im.naturalHeight); c.getContext('2d').drawImage(im, 0, 0);
        await addCanvas(c);
      } catch (err) { setStatus('scan', `❌ ${imgs[i].name}: ${err.message || err}`, 'error'); return; }
    }
    setStatus('scan', ''); hideResult('scan'); renderList();
  }
  setupDropzone('scan', addFiles);

  // ---- camera (optional)
  const camWrap = $('#camwrap-scan'), video = $('#video-scan');
  const stopCam = () => { if (st.stream) { st.stream.getTracks().forEach((tr) => tr.stop()); st.stream = null; } camWrap.classList.add('hidden'); };
  if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { $('#cam-scan').disabled = true; $('#cam-scan').title = t('This browser has no camera access', 'เบราว์เซอร์นี้ใช้กล้องไม่ได้'); }
  $('#cam-scan').addEventListener('click', async () => {
    try {
      setStatus('scan', t('Starting camera…', 'กำลังเปิดกล้อง…'));
      st.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false });
      video.srcObject = st.stream; await video.play(); camWrap.classList.remove('hidden');
      setStatus('scan', t('Camera ready — line up the page and tap Capture.', 'กล้องพร้อมแล้ว — จัดกระดาษให้อยู่ในกรอบแล้วแตะถ่าย'));
    } catch (err) { stopCam(); setStatus('scan', t(`❌ Could not open the camera (${err.name || err.message}). You can still add photos below.`, `❌ เปิดกล้องไม่ได้ (${err.name || err.message}) ยังเพิ่มรูปจากเครื่องได้ด้านล่าง`), 'error'); }
  });
  $('#shoot-scan').addEventListener('click', async () => {
    if (!st.stream) return;
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) { setStatus('scan', t('Camera is still warming up — try again in a second.', 'กล้องยังไม่พร้อม — ลองอีกครั้ง'), 'info'); return; }
    const c = mkCanvas(vw, vh); c.getContext('2d').drawImage(video, 0, 0);
    await addCanvas(c); hideResult('scan'); renderList();
    setStatus('scan', t(`Captured page ${st.pages.length}. Capture more, or create the PDF below.`, `ถ่ายหน้า ${st.pages.length} แล้ว ถ่ายต่อ หรือสร้าง PDF ด้านล่าง`), 'success');
  });
  $('#stopcam-scan').addEventListener('click', () => { stopCam(); setStatus('scan', ''); });
  window.addEventListener('pagehide', stopCam);

  // ---- orientation: which of the four turns gives the most readable text
  async function fixOrientation(pages, lang) {
    const reader = await ocrReader(lang);
    try {
      for (let i = 0; i < pages.length; i++) {
        setStatus('scan', t(`Checking which way up page ${i + 1} is…`, `กำลังตรวจทิศทางหน้า ${i + 1}…`));
        const base = scaled(pages[i].cv, 1000);
        const scores = [];
        // Tesseract's overall confidence is high only when the text is the right way up
        // (measured: 94 the right way, 50-70 the other three, for Thai and English alike)
        for (const deg of [0, 90, 180, 270]) { const r = await reader.confidence(rotate90(base, deg)); scores.push({ deg, c: r.words >= 3 ? r.confidence : 0 }); }
        // keep the page as it is unless another way up reads clearly better
        const other = scores.slice(1).reduce((a, b) => (b.c > a.c ? b : a));
        const best = other.c > scores[0].c + 10 ? other : scores[0];
        if (best.deg) { pages[i].cv = rotate90(pages[i].cv, best.deg); pages[i].turned = best.deg; }
      }
    } finally { reader.end(); }
  }

  // ---- make the PDF
  $('#btn-scan').addEventListener('click', async () => {
    const b = $('#btn-scan'); b.disabled = true; hideResult('scan');
    try {
      if (!st.pages.length) throw new Error(t('Add at least one photo or capture a page first.', 'เพิ่มรูปหรือถ่ายภาพอย่างน้อยหนึ่งหน้าก่อน'));
      const { PDFDocument } = window.PDFLib;
      const size = $('#size-scan').value;
      const PAGE = size === 'letter' ? [612, 792] : [595.28, 841.89];
      const wantOcr = $('#ocr-scan').checked; const lang = $('#ocrlang-scan').value;
      const out = [];
      for (let i = 0; i < st.pages.length; i++) {
        setStatus('scan', t(`Cleaning page ${i + 1} of ${st.pages.length}…`, `กำลังปรับหน้า ${i + 1} จาก ${st.pages.length}…`));
        await new Promise((r) => setTimeout(r, 0));
        out.push({ cv: finalOf(st.pages[i]) });
      }
      if ($('#orient-scan').checked) await fixOrientation(out, lang === 'tha' ? 'tha+eng' : lang);
      // page sizes: the photo's own shape, or fitted on A4/Letter (turned to match the photo)
      const sized = out.map(({ cv }) => {
        if (size === 'fit') { const k = 72 / 200; return { cv, w: cv.width * k, h: cv.height * k, fit: true }; }
        const land = cv.width > cv.height; const [pw, ph] = land ? [PAGE[1], PAGE[0]] : PAGE;
        return { cv, w: pw, h: ph };
      });
      let bytes;
      if (wantOcr) {
        // Tesseract writes each page as picture + invisible text; centre the picture on the page first
        const pages = sized.map(({ cv, w, h, fit }) => {
          if (fit) return { canvas: cv, w, h };
          const pxPerPt = Math.max(cv.width / w, cv.height / h) || 1; // the canvas holds the whole picture
          const c = mkCanvas(w * pxPerPt, h * pxPerPt); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
          g.drawImage(cv, (c.width - cv.width) / 2, (c.height - cv.height) / 2);
          return { canvas: c, w, h };
        });
        const r = await pagesToSearchablePdf(pages, { lang, title: 'Scan', onProgress: (x, i, n) => setStatus('scan', i ? t(`Reading the text on page ${i} of ${n}…`, `กำลังอ่านข้อความหน้า ${i} จาก ${n}…`) : t(`Reading the text… ${Math.round(x * 100)}%`, `กำลังอ่านข้อความ… ${Math.round(x * 100)}%`)) });
        bytes = r.bytes;
        // Tesseract keeps a full-size PNG of each page: swap in a JPEG so the file stays small
        setStatus('scan', t('Making the file smaller…', 'กำลังลดขนาดไฟล์…'));
        bytes = await swapPicturesForJpeg(bytes, pages.map((p) => p.canvas), enh.value === 'bw');
      } else {
        const doc = await PDFDocument.create();
        for (const { cv, w, h, fit } of sized) {
          const jpgBytes = await H.canvasToJpeg(cv, enh.value === 'bw' ? 0.75 : 0.82);
          const jpg = await doc.embedJpg(jpgBytes);
          const pg = doc.addPage([w, h]);
          if (fit) pg.drawImage(jpg, { x: 0, y: 0, width: w, height: h });
          else { const k = Math.min(w / jpg.width, h / jpg.height); pg.drawImage(jpg, { x: (w - jpg.width * k) / 2, y: (h - jpg.height * k) / 2, width: jpg.width * k, height: jpg.height * k }); }
        }
        doc.setTitle('Scan');
        bytes = await doc.save({ useObjectStreams: true });
      }
      const name = `scan-${new Date().toISOString().slice(0, 10)}.pdf`;
      const turned = out.filter((p) => p.turned).length;
      showResult('scan', bytes, name, 'application/pdf', `${name} · ${st.pages.length} ${t('page', 'หน้า')}${st.pages.length > 1 && !TH ? 's' : ''} · ${fmtBytes(bytes.length)}${wantOcr ? t(' · text searchable', ' · ค้นหาข้อความได้') : ''}${turned ? t(` · ${turned} turned the right way`, ` · หมุนให้ถูกทาง ${turned} หน้า`) : ''}`);
      shelfAdd(new File([bytes], name, { type: 'application/pdf' }), { source: 'scan' });
      addStudioButton(bytes, name);
    } catch (err) {
      setStatus('scan', `❌ ${err.message || err}`, 'error');
    } finally { b.disabled = !st.pages.length; }
  });

  // a prominent "Open in PDF Studio" next to the download
  function addStudioButton(bytes, name) {
    const res = $('#res-scan'); if (!res || res.querySelector('#scan-open-pdf')) return;
    const b = document.createElement('button'); b.type = 'button'; b.id = 'scan-open-pdf';
    b.className = 'btn mt-3 border border-brand-600 text-brand-700 font-bold px-5 py-2.5 rounded-xl hover:bg-brand-50';
    b.textContent = t('Open in PDF Studio →', 'เปิดใน PDF Studio →');
    b.addEventListener('click', () => openInStudio('pdf', new File([bytes], name, { type: 'application/pdf' }), { source: 'scan' }).catch((e) => setStatus('scan', `❌ ${e.message}`, 'error')));
    const dl = res.querySelector('[id^="dl-"]'); if (dl && dl.parentElement) dl.parentElement.appendChild(b); else res.appendChild(b);
  }

  // Replace Tesseract's lossless page pictures with JPEG (or keep 1-bit-friendly PNG for
  // black & white), keeping the invisible text layer exactly as it is.
  async function swapPicturesForJpeg(bytes, canvases, bw) {
    try {
      const { PDFDocument, PDFName, PDFRawStream } = window.PDFLib;
      const doc = await PDFDocument.load(bytes);
      const pages = doc.getPages();
      for (let i = 0; i < pages.length; i++) {
        const xo = pages[i].node.Resources().lookup(PDFName.of('XObject')); if (!xo) continue;
        for (const k of xo.keys()) {
          const ref = xo.get(k); const obj = doc.context.lookup(ref);
          if (!(obj instanceof PDFRawStream) || String(obj.dict.get(PDFName.of('Subtype'))) !== '/Image') continue;
          const cv = canvases[i];
          const jpg = new Uint8Array(await H.canvasToJpeg(cv, bw ? 0.7 : 0.8));
          if (jpg.length >= obj.contents.length) continue;
          const nd = doc.context.obj({ Type: 'XObject', Subtype: 'Image', Width: cv.width, Height: cv.height, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode', Length: jpg.length });
          doc.context.assign(ref, PDFRawStream.of(nd, jpg));
        }
      }
      return await doc.save({ useObjectStreams: true });
    } catch (_) { return bytes; }
  }

  // opened from the shelf with a photo
  takeShelfParam().then(async (f) => { if (f && isImg(f)) await addFiles([f]); });
  window.__scan = { st, addFiles, renderList, previewOf, finalOf, detectCorners, detectByEdges,
    async orientScores(i, lang = 'tha+eng', size = 1000) { const r = await ocrReader(lang); try { const b = scaled(finalOf(st.pages[i]), size); const o = []; for (const d of [0, 90, 180, 270]) o.push([d, await r.confidence(rotate90(b, d))]); return o; } finally { r.end(); } } };
}
