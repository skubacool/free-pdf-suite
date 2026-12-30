// Batch: one queue for many files. A pipeline of steps runs on every file, each file in a
// background worker (so the page never freezes), with per-file progress, pause, retry and
// a ZIP of the results. Steps that need pdf.js or Tesseract (pages to pictures, OCR) run on
// the page but one file at a time. Nothing is uploaded.
import { moreLangs } from '../tools/tess.js';
import { shelfAdd, shelfList, shelfFile, takeShelfParam, openInStudio, fmtBytes, kindOf } from '../shelf.js';
import { pagesToSearchablePdf } from './ocrpdf.js';

const $ = (s, r = document) => r.querySelector(s);
const TH = (document.documentElement.lang || 'en').startsWith('th');
const t = (en, th) => (TH && th ? th : en);
const CDN = '/assets/vendor/npm/';

// ---------------------------------------------------------------- the steps
const DPI = [[96, t('96 – screen', '96 – ดูบนจอ')], [150, t('150 – standard', '150 – มาตรฐาน')], [200, t('200 – print', '200 – พิมพ์')]];
const POS = [['bottom-center', t('Bottom centre', 'ล่างกลาง')], ['bottom-right', t('Bottom right', 'ล่างขวา')], ['bottom-left', t('Bottom left', 'ล่างซ้าย')], ['top-center', t('Top centre', 'บนกลาง')], ['top-right', t('Top right', 'บนขวา')]];
export const STEPS = {
  'pdf.shrink': { kind: 'pdf', label: t('Make PDF smaller', 'ลดขนาด PDF'), help: t('Pictures are made smaller; text stays sharp and selectable.', 'ลดขนาดรูปภาพในไฟล์ ข้อความยังคมชัดและคัดลอกได้'),
    params: [{ k: 'dpi', label: t('Picture detail', 'ความละเอียดรูป'), type: 'select', opts: DPI, def: 150 }, { k: 'quality', label: t('Picture quality', 'คุณภาพรูป'), type: 'select', opts: [[0.6, t('Smaller', 'เล็กกว่า')], [0.72, t('Balanced', 'สมดุล')], [0.85, t('Better', 'ดีกว่า')]], def: 0.72 }] },
  'pdf.rotate': { kind: 'pdf', label: t('Rotate pages', 'หมุนหน้า'), params: [{ k: 'angle', label: t('Turn', 'หมุน'), type: 'select', opts: [[90, '90° →'], [180, '180°'], [270, '90° ←']], def: 90 }] },
  'pdf.pagenumbers': { kind: 'pdf', label: t('Add page numbers', 'ใส่เลขหน้า'), params: [{ k: 'format', label: t('Format', 'รูปแบบ'), type: 'text', def: '{n} / {total}' }, { k: 'position', label: t('Where', 'ตำแหน่ง'), type: 'select', opts: POS, def: 'bottom-center' }, { k: 'size', label: t('Size', 'ขนาด'), type: 'number', def: 10 }, { k: 'start', label: t('First number', 'เริ่มที่เลข'), type: 'number', def: 1 }] },
  'pdf.watermark': { kind: 'pdf', label: t('Watermark text', 'ลายน้ำข้อความ'), params: [{ k: 'text', label: t('Text', 'ข้อความ'), type: 'text', def: 'CONFIDENTIAL' }, { k: 'opacity', label: t('Strength', 'ความเข้ม'), type: 'select', opts: [[0.1, t('Light', 'จาง')], [0.18, t('Medium', 'กลาง')], [0.3, t('Strong', 'เข้ม')]], def: 0.18 }, { k: 'color', label: t('Colour', 'สี'), type: 'color', def: '#B42318' }, { k: 'angle', label: t('Angle', 'มุม'), type: 'select', opts: [[45, '45°'], [0, '0°'], [-45, '-45°']], def: 45 }] },
  'pdf.extract': { kind: 'pdf', label: t('Keep only some pages', 'เลือกเก็บบางหน้า'), params: [{ k: 'range', label: t('Pages (e.g. 1-3, 5)', 'หน้า (เช่น 1-3, 5)'), type: 'text', def: '1' }] },
  'pdf.split': { kind: 'pdf', label: t('Split into single pages', 'แยกทีละหน้า'), params: [] },
  'pdf.removeannots': { kind: 'pdf', label: t('Remove comments and markups', 'ลบคอมเมนต์และไฮไลต์'), params: [{ k: 'keepLinks', label: t('Keep links', 'เก็บลิงก์ไว้'), type: 'check', def: true }] },
  'pdf.cleanmeta': { kind: 'pdf', label: t('Remove hidden details (author, title…)', 'ลบข้อมูลแฝง (ผู้เขียน ชื่อเรื่อง…)'), params: [] },
  'pdf.setmeta': { kind: 'pdf', label: t('Set title and author', 'ตั้งชื่อเรื่องและผู้เขียน'), params: [{ k: 'title', label: t('Title ({name} = file name)', 'ชื่อเรื่อง ({name} = ชื่อไฟล์)'), type: 'text', def: '{name}' }, { k: 'author', label: t('Author', 'ผู้เขียน'), type: 'text', def: '' }] },
  'pdf.ocr': { kind: 'pdf', main: true, label: t('Make text searchable (OCR)', 'ทำให้ค้นหาข้อความได้ (OCR)'), help: t('Reads scanned pages. Slow: about 5–15 s a page.', 'อ่านหน้าที่สแกน ใช้เวลาประมาณ 5–15 วินาทีต่อหน้า'), params: [{ k: 'lang', label: t('Language', 'ภาษา'), type: 'select', opts: [['tha+eng', 'ไทย + English'], ['eng', 'English'], ['tha', 'ไทย'], ...moreLangs()], def: 'tha+eng' }] },
  'pdf.toimages': { kind: 'pdf', main: true, label: t('Pages to pictures', 'แปลงหน้าเป็นรูป'), params: [{ k: 'format', label: t('Format', 'ชนิด'), type: 'select', opts: [['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']], def: 'jpg' }, { k: 'scale', label: t('Size', 'ขนาด'), type: 'select', opts: [[1.5, t('Screen', 'จอ')], [2, t('Standard', 'มาตรฐาน')], [3, t('Large', 'ใหญ่')]], def: 2 }] },
  'pdf.protect': { kind: 'pdf', label: t('Protect with a password', 'ใส่รหัสผ่าน'), params: [{ k: 'user', label: t('Password to open', 'รหัสผ่านเปิดไฟล์'), type: 'password', def: '' }, { k: 'allowPrint', label: t('Allow printing', 'อนุญาตให้พิมพ์'), type: 'check', def: true }, { k: 'allowCopy', label: t('Allow copying text', 'อนุญาตให้คัดลอก'), type: 'check', def: false }] },
  'img.resize': { kind: 'image', label: t('Resize pictures', 'ปรับขนาดรูป'), params: [{ k: 'mode', label: t('How', 'วิธี'), type: 'select', opts: [['fit', t('Fit inside a box', 'ให้พอดีกรอบ')], ['percent', t('Percent', 'เปอร์เซ็นต์')]], def: 'fit' }, { k: 'width', label: t('Max width (px)', 'กว้างสุด (px)'), type: 'number', def: 1600, when: { mode: 'fit' } }, { k: 'height', label: t('Max height (px)', 'สูงสุด (px)'), type: 'number', def: 1600, when: { mode: 'fit' } }, { k: 'percent', label: '%', type: 'number', def: 50, when: { mode: 'percent' } }] },
  'img.convert': { kind: 'image', label: t('Convert pictures', 'แปลงชนิดรูป'), params: [{ k: 'format', label: t('To', 'เป็น'), type: 'select', opts: [['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']], def: 'jpg' }, { k: 'quality', label: t('Quality', 'คุณภาพ'), type: 'select', opts: [[0.75, t('Smaller', 'เล็กกว่า')], [0.88, t('Balanced', 'สมดุล')], [0.95, t('Best', 'ดีที่สุด')]], def: 0.88 }] },
  'img.target': { kind: 'image', label: t('Pictures under a size (KB)', 'บีบรูปให้ไม่เกิน (KB)'), params: [{ k: 'kb', label: 'KB', type: 'number', def: 200 }, { k: 'format', label: t('Format', 'ชนิด'), type: 'select', opts: [['jpg', 'JPG'], ['webp', 'WebP']], def: 'jpg' }] },
  'img.rotate': { kind: 'image', label: t('Rotate or flip pictures', 'หมุน/กลับด้านรูป'), params: [{ k: 'angle', label: t('Turn', 'หมุน'), type: 'select', opts: [[0, '0°'], [90, '90° →'], [180, '180°'], [270, '90° ←']], def: 90 }, { k: 'flip', label: t('Flip', 'กลับด้าน'), type: 'select', opts: [['', t('No', 'ไม่')], ['h', t('Left–right', 'ซ้าย–ขวา')], ['v', t('Up–down', 'บน–ล่าง')]], def: '' }] },
  'img.watermark': { kind: 'image', label: t('Watermark pictures', 'ลายน้ำบนรูป'), params: [{ k: 'text', label: t('Text', 'ข้อความ'), type: 'text', def: '© Company' }, { k: 'position', label: t('Where', 'ตำแหน่ง'), type: 'select', opts: [['bottom-right', t('Bottom right', 'ล่างขวา')], ['bottom-left', t('Bottom left', 'ล่างซ้าย')], ['center', t('Centre', 'กลาง')], ['tile', t('Repeat across', 'ซ้ำทั้งภาพ')]], def: 'bottom-right' }, { k: 'opacity', label: t('Strength', 'ความเข้ม'), type: 'select', opts: [[0.25, t('Light', 'จาง')], [0.45, t('Medium', 'กลาง')], [0.7, t('Strong', 'เข้ม')]], def: 0.45 }, { k: 'color', label: t('Colour', 'สี'), type: 'color', def: '#FFFFFF' }] },
  'img.topdf': { kind: 'image', label: t('Pictures to PDF', 'แปลงรูปเป็น PDF'), params: [{ k: 'page', label: t('Page size', 'ขนาดหน้า'), type: 'select', opts: [['fit', t('Same as picture', 'เท่ารูป')], ['a4', 'A4']], def: 'a4' }] },
  'agg.merge': { kind: 'pdf', agg: true, label: t('Join everything into one PDF', 'รวมทุกไฟล์เป็น PDF เดียว'), help: t('Runs once, after every file is done, in the order of the list.', 'ทำครั้งเดียวหลังทุกไฟล์เสร็จ เรียงตามลำดับในรายการ'), params: [{ k: 'name', label: t('File name', 'ชื่อไฟล์'), type: 'text', def: 'merged' }] },
  'rename': { kind: 'any', main: true, label: t('Rename results', 'ตั้งชื่อไฟล์ผลลัพธ์'), params: [{ k: 'pattern', label: t('Pattern: {name} {n} {date}', 'รูปแบบ: {name} {n} {date}'), type: 'text', def: '{name}' }] },
};

const PRESETS = [
  { name: t('Email-ready PDFs (smaller)', 'PDF พร้อมส่งอีเมล (ไฟล์เล็ก)'), steps: [{ op: 'pdf.shrink', params: { dpi: 150, quality: 0.72 } }] },
  { name: t('Scans → one searchable PDF', 'งานสแกน → PDF เดียวที่ค้นหาได้'), steps: [{ op: 'img.topdf', params: { page: 'a4' } }, { op: 'pdf.ocr', params: { lang: 'tha+eng' } }, { op: 'agg.merge', params: { name: 'scans' } }] },
  { name: t('Confidential copies', 'สำเนาเอกสารลับ'), steps: [{ op: 'pdf.watermark', params: { text: 'CONFIDENTIAL', opacity: 0.18, color: '#B42318', angle: 45 } }, { op: 'pdf.cleanmeta', params: {} }] },
  { name: t('Number pages and join', 'ใส่เลขหน้าแล้วรวมไฟล์'), steps: [{ op: 'agg.merge', params: { name: 'combined' } }, { op: 'pdf.pagenumbers', params: { format: '{n} / {total}', position: 'bottom-center', size: 10, start: 1 } }] },
  { name: t('Photos for the web', 'รูปสำหรับเว็บไซต์'), steps: [{ op: 'img.resize', params: { mode: 'fit', width: 1600, height: 1600 } }, { op: 'img.convert', params: { format: 'webp', quality: 0.88 } }] },
  { name: t('Pictures under 200 KB', 'รูปไม่เกิน 200 KB'), steps: [{ op: 'img.target', params: { kb: 200, format: 'jpg' } }] },
];
const SAVED_KEY = 'upmypdf-pipelines';
const readSaved = () => { try { return JSON.parse(localStorage.getItem(SAVED_KEY) || '[]'); } catch (_) { return []; } };
const writeSaved = (a) => { try { localStorage.setItem(SAVED_KEY, JSON.stringify(a)); } catch (_) { /* private mode */ } };
// passwords are never stored
const stripSecrets = (steps) => steps.map((s) => ({ op: s.op, params: Object.fromEntries(Object.entries(s.params || {}).filter(([k]) => !(STEPS[s.op].params.find((p) => p.k === k) || {}).type?.includes('password'))) }));

// ---------------------------------------------------------------- state
const st = { items: [], steps: [], running: false, paused: false, agg: [], seq: 0, startedAt: 0 };
const defaults = (op) => Object.fromEntries(STEPS[op].params.map((p) => [p.k, p.def]));

// ---------------------------------------------------------------- worker pool
const POOL = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));
let workers = [];
const workerUrl = () => new URL('../assets/js/batch-worker.js', document.baseURI.replace(/[^/]*$/, '')).href;
function makeWorker() {
  const w = new Worker(document.querySelector('meta[name="batch-worker"]')?.content || workerUrl());
  w.busy = false; w.calls = new Map();
  w.onmessage = (e) => {
    const m = e.data; const c = w.calls.get(m.id); if (!c) return;
    if (m.progress !== undefined && m.ok === undefined) { c.onProgress && c.onProgress(m.progress); return; }
    w.calls.delete(m.id);
    if (m.ok) c.res(m.files); else c.rej(new Error(m.error));
  };
  w.onerror = (e) => { for (const c of w.calls.values()) c.rej(new Error(e.message || 'The background worker stopped.')); w.calls.clear(); };
  return w;
}
function callWorker(w, msg, transfer, onProgress) {
  return new Promise((res, rej) => {
    const id = ++st.seq; w.calls.set(id, { res, rej, onProgress });
    w.postMessage({ ...msg, id }, transfer || []);
  });
}
const killWorkers = () => { workers.forEach((w) => { try { w.terminate(); } catch (_) {} for (const c of w.calls.values()) c.rej(new Error('Cancelled')); }); workers = []; };

// ---------------------------------------------------------------- page-side steps
let mainLock = Promise.resolve();
const withMainLock = (fn) => { const p = mainLock.then(fn, fn); mainLock = p.catch(() => {}); return p; };

function loadScript(src, name) {
  if (window[name]) return Promise.resolve(window[name]);
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = () => res(window[name]); s.onerror = () => rej(new Error(`Could not load ${name}`)); document.head.appendChild(s); });
}
async function pdfjs() {
  const lib = await loadScript(`${CDN}pdfjs-dist@3.11.174/build/pdf.min.js`, 'pdfjsLib');
  if (!lib.GlobalWorkerOptions.workerSrc) lib.GlobalWorkerOptions.workerSrc = (`/assets/vendor/npm/pdfjs-dist@${(window.pdfjsLib && window.pdfjsLib.version) || '3.11.174'}/build/pdf.worker.min.${parseInt((window.pdfjsLib && window.pdfjsLib.version) || '3', 10) >= 4 ? 'mjs' : 'js'}`);
  return lib;
}
const base = (n) => (n || 'file').replace(/\.[^./\\]+$/, '');
async function renderPages(buf, scale, each) {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(buf) }).promise;
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i);
      const vp = pg.getViewport({ scale }); const vp1 = pg.getViewport({ scale: 1 });
      const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await pg.render({ canvasContext: g, viewport: vp }).promise;
      pg.cleanup();
      await each(c, i, doc.numPages, vp1);
    }
  } finally { doc.destroy(); }
}
const MAIN_OPS = {
  async 'pdf.toimages'(f, p, prog) {
    const type = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[p.format] || 'image/jpeg';
    const out = [];
    await renderPages(f.buf, +p.scale || 2, async (c, i, n) => {
      const blob = await new Promise((r) => c.toBlob(r, type, 0.9));
      out.push({ name: `${base(f.name)}-p${String(i).padStart(String(n).length, '0')}.${p.format === 'png' ? 'png' : p.format === 'webp' ? 'webp' : 'jpg'}`, type, buf: await blob.arrayBuffer() });
      prog(i / n);
    });
    return out;
  },
  async 'pdf.ocr'(f, p, prog) {
    if (!window.PDFLib) await loadScript(`${CDN}pdf-lib@1.17.1/dist/pdf-lib.min.js`, 'PDFLib');
    const pages = [];
    await renderPages(f.buf, 2, async (c, i, n, vp1) => { pages.push({ canvas: c, w: vp1.width, h: vp1.height }); prog((i / n) * 0.1); });
    const { bytes } = await pagesToSearchablePdf(pages, { lang: p.lang || 'tha+eng', title: base(f.name), onProgress: (x, i, n) => { if (i) prog(0.1 + 0.9 * ((i - 1) / n)); } });
    return [{ name: f.name, type: 'application/pdf', buf: bytes.buffer }];
  },
};

// HEIC and TIFF cannot be decoded in a worker: turn them into PNG first, here.
async function normaliseInput(file) {
  const n = file.name.toLowerCase();
  if (/\.(heic|heif)$/.test(n) || /hei[cf]/.test(file.type)) {
    const heic2any = await loadScript(`${CDN}heic2any@0.0.4/dist/heic2any.min.js`, 'heic2any');
    let b = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.92 }); if (Array.isArray(b)) b = b[0];
    return { name: base(file.name) + '.jpg', type: 'image/jpeg', buf: await b.arrayBuffer() };
  }
  if (/\.tiff?$/.test(n) || file.type === 'image/tiff') {
    const UTIF = await loadScript(`${CDN}utif@3.1.0/UTIF.js`, 'UTIF');
    const buf = await file.arrayBuffer(); const ifds = UTIF.decode(buf); UTIF.decodeImage(buf, ifds[0]);
    const rgba = UTIF.toRGBA8(ifds[0]); const c = document.createElement('canvas'); c.width = ifds[0].width; c.height = ifds[0].height;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer), c.width, c.height), 0, 0);
    const b = await new Promise((r) => c.toBlob(r, 'image/png'));
    return { name: base(file.name) + '.png', type: 'image/png', buf: await b.arrayBuffer() };
  }
  return { name: file.name, type: file.type || (n.endsWith('.pdf') ? 'application/pdf' : ''), buf: await file.arrayBuffer() };
}
const applies = (op, f) => { const k = STEPS[op].kind; return k === 'any' || k === kindOf(f.type, f.name); };

// ---------------------------------------------------------------- running
async function runItem(it, w) {
  it.status = 'running'; it.error = ''; it.notes = []; it.progress = 0; it.outputs = []; drawRow(it);
  try {
    let files = [await normaliseInput(it.file)];
    const cut = st.steps.findIndex((s) => STEPS[s.op].agg);
    const steps = (cut < 0 ? st.steps : st.steps.slice(0, cut)).filter((s) => s.op !== 'rename');
    for (let si = 0; si < steps.length; si++) {
      const s = steps[si]; const def = STEPS[s.op];
      const next = [];
      for (const f of files) {
        if (!applies(s.op, f)) { next.push(f); continue; }
        const prog = (x) => { it.progress = (si + Math.min(1, x)) / steps.length; drawProgress(it); };
        let out;
        if (def.main) out = await withMainLock(() => MAIN_OPS[s.op](f, s.params, prog));
        else {
          const buf = f.buf instanceof ArrayBuffer ? f.buf : (f.buf.byteOffset === 0 && f.buf.byteLength === f.buf.buffer.byteLength ? f.buf.buffer : f.buf.slice().buffer);
          out = await callWorker(w, { op: s.op, params: s.params, file: { name: f.name, type: f.type, buf } }, [buf], prog);
        }
        out.forEach((o) => { if (o.note) it.notes.push(o.note); });
        next.push(...out);
      }
      files = next;
      it.progress = (si + 1) / steps.length; drawProgress(it);
      if (st.cancelled) throw new Error('Cancelled');
    }
    it.outputs = files.map((f) => ({ name: f.name, type: f.type, blob: new Blob([f.buf], { type: f.type }) }));
    it.status = 'done'; it.progress = 1;
  } catch (err) {
    it.status = st.cancelled ? 'waiting' : 'failed';
    it.error = st.cancelled ? '' : (err.message || String(err));
  }
  drawRow(it); drawSummary();
}

async function run() {
  if (st.running) return;
  if (!st.steps.length) { flash(t('Add at least one step first.', 'เพิ่มอย่างน้อยหนึ่งขั้นตอนก่อน')); return; }
  const missing = st.steps.find((s) => s.op === 'pdf.protect' && !s.params.user);
  if (missing) { flash(t('The Protect step needs a password.', 'ขั้นตอนใส่รหัสผ่านต้องมีรหัสผ่าน')); return; }
  if (!st.items.some((i) => i.status === 'waiting')) st.items.forEach((i) => { if (i.status !== 'running') { i.status = 'waiting'; i.outputs = []; i.progress = 0; } });
  st.running = true; st.paused = false; st.cancelled = false; st.agg = []; st.startedAt = performance.now();
  if (!workers.length) workers = Array.from({ length: POOL }, makeWorker);
  drawControls(); drawResults();
  const lane = async (w) => {
    for (;;) {
      if (st.paused || st.cancelled) return;
      const it = st.items.find((i) => i.status === 'waiting'); if (!it) return;
      await runItem(it, w);
    }
  };
  await Promise.all(workers.map(lane));
  if (!st.cancelled && !st.paused && st.items.length && st.items.every((i) => i.status === 'done' || i.status === 'failed')) await finish();
  st.running = false; drawControls(); drawSummary();
}

// steps that run once over everything, then renaming
async function finish() {
  const doneItems = st.items.filter((i) => i.status === 'done');
  let all = doneItems.flatMap((i) => i.outputs);
  const rest = st.steps.slice(st.steps.findIndex((s) => STEPS[s.op].agg));
  const hasAgg = st.steps.some((s) => STEPS[s.op].agg);
  try {
    if (hasAgg) {
      // the steps after the join run on the joined file
      let files = await Promise.all(all.map(async (o) => ({ name: o.name, type: o.type, buf: await o.blob.arrayBuffer() })));
      const w = workers[0] || makeWorker();
      for (const s of rest) {
        if (s.op === 'rename') continue;
        const def = STEPS[s.op];
        if (def.agg) {
          files = files.map((f) => ({ ...f, buf: f.buf instanceof ArrayBuffer ? f.buf : f.buf.slice().buffer }));
          const bufs = files.map((f) => f.buf);
          files = await callWorker(w, { op: s.op, params: s.params, files }, bufs, (x) => setOverall(x));
        } else {
          const next = [];
          for (const f of files) {
            if (!applies(s.op, f)) { next.push(f); continue; }
            const fb = f.buf instanceof ArrayBuffer ? f.buf : f.buf.slice().buffer;
            next.push(...(def.main ? await MAIN_OPS[s.op](f, s.params, () => {}) : await callWorker(w, { op: s.op, params: s.params, file: { ...f, buf: fb } }, [fb])));
          }
          files = next;
        }
      }
      all = files.map((f) => ({ name: f.name, type: f.type, blob: new Blob([f.buf], { type: f.type }) }));
    }
    const ren = st.steps.find((s) => s.op === 'rename');
    if (ren) {
      const date = new Date().toISOString().slice(0, 10);
      const pad = String(all.length).length;
      all.forEach((o, i) => {
        const ext = (o.name.match(/\.[^.]+$/) || [''])[0];
        o.name = (ren.params.pattern || '{name}').replace('{name}', base(o.name)).replace('{n}', String(i + 1).padStart(pad, '0')).replace('{date}', date) + ext;
      });
    }
    // unique names inside the ZIP
    const seen = new Map();
    all.forEach((o) => { const k = o.name.toLowerCase(); const n = seen.get(k) || 0; seen.set(k, n + 1); if (n) o.name = o.name.replace(/(\.[^.]+)?$/, ` (${n + 1})$1`); });
    st.agg = all;
  } catch (err) {
    flash(`${t('The final step failed', 'ขั้นตอนสุดท้ายไม่สำเร็จ')}: ${err.message || err}`, true);
    st.agg = all;
  }
  drawResults();
}

// ---------------------------------------------------------------- UI
let flashT = null;
function flash(msg, bad) { const el = $('#b-msg'); el.textContent = msg; el.className = `st-chip ${bad ? 'bad' : 'run'}`; el.hidden = false; clearTimeout(flashT); flashT = setTimeout(() => { el.hidden = true; }, 6000); }
const STATUS = { waiting: [t('Waiting', 'รอ'), ''], running: [t('Working', 'กำลังทำ'), 'run'], done: [t('Done', 'เสร็จ'), 'ok'], failed: [t('Failed', 'ไม่สำเร็จ'), 'bad'] };

function drawRow(it) {
  let tr = document.getElementById(`b-row-${it.id}`);
  if (!tr) {
    tr = document.createElement('tr'); tr.id = `b-row-${it.id}`;
    tr.innerHTML = '<td class="b-name"></td><td class="b-size st-muted"></td><td class="b-stat"></td><td style="width:28%"><div class="st-bar"><i></i></div><div class="b-note st-muted" style="font-size:.75rem;margin-top:.2rem"></div></td><td class="b-act" style="text-align:right;white-space:nowrap"></td>';
    $('#b-list').appendChild(tr);
  }
  $('.b-name', tr).textContent = it.file.name;
  $('.b-size', tr).textContent = fmtBytes(it.file.size);
  const [lab, cls] = STATUS[it.status];
  $('.b-stat', tr).innerHTML = `<span class="st-chip ${cls}">${lab}</span>`;
  drawProgress(it);
  const note = it.status === 'failed' ? it.error : it.status === 'done' ? `${it.outputs.length} ${t('result', 'ไฟล์')}${it.outputs.length === 1 || TH ? '' : 's'} · ${fmtBytes(it.outputs.reduce((n, o) => n + o.blob.size, 0))}${it.notes.length ? ' · ' + [...new Set(it.notes)].join(', ') : ''}` : '';
  $('.b-note', tr).textContent = note;
  $('.b-note', tr).style.color = it.status === 'failed' ? 'var(--danger)' : '';
  const act = $('.b-act', tr); act.textContent = '';
  if (it.status === 'done' && it.outputs.length === 1 && !st.steps.some((s) => STEPS[s.op].agg)) {
    const a = document.createElement('a'); a.className = 'st-btn st-sm'; a.textContent = t('Download', 'ดาวน์โหลด');
    a.href = URL.createObjectURL(it.outputs[0].blob); a.download = it.outputs[0].name; act.appendChild(a);
  }
  if (it.status === 'failed' && !st.running) {
    const b = document.createElement('button'); b.className = 'st-btn st-sm'; b.textContent = t('Retry', 'ลองใหม่');
    b.onclick = () => { it.status = 'waiting'; drawRow(it); run(); }; act.appendChild(b);
  }
  if (!st.running || it.status === 'waiting') {
    const x = document.createElement('button'); x.className = 'st-btn st-sm'; x.textContent = '✕'; x.title = t('Remove from the list', 'นำออกจากรายการ'); x.setAttribute('aria-label', `${t('Remove', 'นำออก')} ${it.file.name}`);
    x.onclick = () => { st.items = st.items.filter((i) => i !== it); tr.remove(); drawSummary(); }; act.appendChild(x);
  }
}
function drawProgress(it) { const tr = document.getElementById(`b-row-${it.id}`); if (tr) $('.st-bar > i', tr).style.width = `${Math.round((it.progress || 0) * 100)}%`; }
function setOverall(x) { $('#b-overall > i').style.width = `${Math.round(x * 100)}%`; }
function drawSummary() {
  const n = st.items.length, done = st.items.filter((i) => i.status === 'done').length, bad = st.items.filter((i) => i.status === 'failed').length;
  $('#b-empty').hidden = n > 0;
  $('#b-table').hidden = n === 0;
  $('#b-count').textContent = n ? `${n} ${t('files', 'ไฟล์')} · ${fmtBytes(st.items.reduce((s, i) => s + i.file.size, 0))}` : '';
  const prog = n ? st.items.reduce((s, i) => s + (i.status === 'done' || i.status === 'failed' ? 1 : i.progress || 0), 0) / n : 0;
  setOverall(prog);
  const secs = st.startedAt ? Math.round((performance.now() - st.startedAt) / 1000) : 0;
  $('#b-summary').textContent = n ? `${done} ${t('done', 'เสร็จ')}${bad ? ` · ${bad} ${t('failed', 'ไม่สำเร็จ')}` : ''}${st.running || done ? ` · ${secs}s` : ''}` : '';
  drawControls();
}
function drawControls() {
  const n = st.items.length;
  $('#b-run').disabled = st.running || !n || !st.steps.length;
  $('#b-run').textContent = st.paused ? t('Continue', 'ทำต่อ') : t('Run', 'เริ่มทำ');
  $('#b-pause').disabled = !st.running || st.paused;
  $('#b-cancel').disabled = !st.running;
  $('#b-retry').disabled = st.running || !st.items.some((i) => i.status === 'failed');
  $('#b-clear').disabled = st.running || !n;
}
function drawResults() {
  const box = $('#b-results'); const list = $('#b-reslist');
  const outs = st.agg.length ? st.agg : [];
  box.hidden = !outs.length;
  list.textContent = '';
  outs.slice(0, 200).forEach((o) => {
    const li = document.createElement('li'); li.style.cssText = 'display:flex;gap:.5rem;align-items:center;padding:.3rem 0;border-bottom:1px solid var(--line)';
    const nm = document.createElement('span'); nm.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'; nm.textContent = o.name;
    const sz = document.createElement('span'); sz.className = 'st-muted'; sz.style.fontSize = '.8rem'; sz.textContent = fmtBytes(o.blob.size);
    const a = document.createElement('a'); a.className = 'st-btn st-sm'; a.textContent = t('Download', 'ดาวน์โหลด'); a.href = URL.createObjectURL(o.blob); a.download = o.name;
    li.append(nm, sz, a);
    const k = kindOf(o.type, o.name);
    if (k === 'pdf' || k === 'image') {
      const b = document.createElement('button'); b.className = 'st-btn st-sm'; b.textContent = k === 'pdf' ? 'PDF Studio' : 'Photo Studio';
      b.onclick = () => openInStudio(k === 'pdf' ? 'pdf' : 'photo', new File([o.blob], o.name, { type: o.type }), { source: 'batch' }).catch((e) => flash(e.message, true));
      li.appendChild(b);
    }
    list.appendChild(li);
  });
  $('#b-restitle').textContent = `${outs.length} ${t('result files', 'ไฟล์ผลลัพธ์')} · ${fmtBytes(outs.reduce((n, o) => n + o.blob.size, 0))}`;
}

// ---- the step list
function fieldEl(stepIdx, p, val) {
  const id = `b-s${stepIdx}-${p.k}`;
  const wrap = document.createElement('div'); wrap.style.minWidth = '9rem';
  if (p.type === 'check') {
    wrap.innerHTML = `<label style="display:flex;gap:.4rem;align-items:center;font-size:.85rem;min-height:38px"><input type="checkbox" id="${id}"> <span></span></label>`;
    $('span', wrap).textContent = p.label; const cb = $('input', wrap); cb.checked = !!val;
    cb.onchange = () => { st.steps[stepIdx].params[p.k] = cb.checked; };
    return wrap;
  }
  const lab = document.createElement('label'); lab.className = 'st-label'; lab.htmlFor = id; lab.textContent = p.label; wrap.appendChild(lab);
  let el;
  if (p.type === 'select') {
    el = document.createElement('select'); el.className = 'st-select';
    p.opts.forEach(([v, l]) => { const o = document.createElement('option'); o.value = String(v); o.textContent = l; el.appendChild(o); });
    el.value = String(val);
    el.onchange = () => { const raw = el.value; st.steps[stepIdx].params[p.k] = typeof p.def === 'number' ? +raw : raw; drawSteps(); };
  } else {
    el = document.createElement('input'); el.className = 'st-input';
    el.type = p.type === 'number' ? 'number' : p.type === 'password' ? 'password' : p.type === 'color' ? 'color' : 'text';
    if (p.type === 'password') el.autocomplete = 'new-password';
    el.value = val ?? ''; el.style.width = p.type === 'color' ? '3.2rem' : p.type === 'number' ? '6.5rem' : '12rem';
    el.oninput = () => { st.steps[stepIdx].params[p.k] = p.type === 'number' ? +el.value : el.value; };
  }
  el.id = id; wrap.appendChild(el);
  return wrap;
}
function drawSteps() {
  const box = $('#b-steps'); box.textContent = '';
  $('#b-nosteps').hidden = st.steps.length > 0;
  st.steps.forEach((s, i) => {
    const def = STEPS[s.op];
    const card = document.createElement('div'); card.className = 'st-card'; card.style.cssText = 'padding:.75rem .9rem';
    const head = document.createElement('div'); head.style.cssText = 'display:flex;align-items:center;gap:.5rem';
    head.innerHTML = `<span class="st-chip">${i + 1}</span><strong style="flex:1;font-size:.95rem"></strong>`;
    $('strong', head).textContent = def.label + (def.kind === 'pdf' && !def.agg ? ' · PDF' : def.kind === 'image' ? ` · ${t('pictures', 'รูป')}` : '');
    const mk = (txt, title, fn, dis) => { const b = document.createElement('button'); b.className = 'st-btn st-sm'; b.textContent = txt; b.title = title; b.setAttribute('aria-label', title); b.disabled = dis || st.running; b.onclick = fn; head.appendChild(b); };
    mk('↑', t('Move up', 'เลื่อนขึ้น'), () => { [st.steps[i - 1], st.steps[i]] = [st.steps[i], st.steps[i - 1]]; drawSteps(); }, i === 0);
    mk('↓', t('Move down', 'เลื่อนลง'), () => { [st.steps[i + 1], st.steps[i]] = [st.steps[i], st.steps[i + 1]]; drawSteps(); }, i === st.steps.length - 1);
    mk('✕', t('Remove step', 'ลบขั้นตอน'), () => { st.steps.splice(i, 1); drawSteps(); });
    card.appendChild(head);
    if (def.help) { const h = document.createElement('p'); h.className = 'st-muted'; h.style.cssText = 'font-size:.8rem;margin:.35rem 0 0'; h.textContent = def.help; card.appendChild(h); }
    const fields = def.params.filter((p) => !p.when || Object.entries(p.when).every(([k, v]) => s.params[k] === v));
    if (fields.length) {
      const row = document.createElement('div'); row.style.cssText = 'display:flex;flex-wrap:wrap;gap:.6rem;margin-top:.6rem';
      fields.forEach((p) => row.appendChild(fieldEl(i, p, s.params[p.k] ?? p.def)));
      card.appendChild(row);
    }
    box.appendChild(card);
  });
  drawControls();
}
function addStep(op, params) { st.steps.push({ op, params: { ...defaults(op), ...(params || {}) } }); drawSteps(); }

function fillPresetSelect() {
  const sel = $('#b-preset'); sel.textContent = '';
  const o0 = document.createElement('option'); o0.value = ''; o0.textContent = t('Ready-made and saved pipelines…', 'ชุดขั้นตอนสำเร็จรูปและที่บันทึกไว้…'); sel.appendChild(o0);
  const g1 = document.createElement('optgroup'); g1.label = t('Ready-made', 'สำเร็จรูป');
  PRESETS.forEach((p, i) => { const o = document.createElement('option'); o.value = `b${i}`; o.textContent = p.name; g1.appendChild(o); });
  sel.appendChild(g1);
  const saved = readSaved();
  if (saved.length) {
    const g2 = document.createElement('optgroup'); g2.label = t('Saved on this device', 'บันทึกในเครื่องนี้');
    saved.forEach((p, i) => { const o = document.createElement('option'); o.value = `u${i}`; o.textContent = p.name; g2.appendChild(o); });
    sel.appendChild(g2);
  }
  $('#b-delpreset').disabled = true;
}

// ---- adding files
function addFiles(files) {
  let added = 0;
  for (const f of files) {
    if (!f || !f.size) continue;
    const k = kindOf(f.type, f.name);
    if (k !== 'pdf' && k !== 'image') continue;
    const it = { id: ++st.seq, file: f, status: 'waiting', progress: 0, outputs: [], notes: [], error: '' };
    st.items.push(it); drawRow(it); added++;
  }
  if (!added && files.length) flash(t('Only PDFs and pictures can be added.', 'เพิ่มได้เฉพาะ PDF และรูปภาพ'), true);
  drawSummary();
  if (st.running && added) { /* lanes pick waiting items up on their own */ }
}

async function openShelfPicker() {
  const dlg = $('#b-shelfdlg'); const list = $('#b-shelflist'); list.textContent = '';
  const items = (await shelfList()).filter((i) => i.kind === 'pdf' || i.kind === 'image');
  $('#b-shelfempty').hidden = items.length > 0;
  items.forEach((it) => {
    const lab = document.createElement('label'); lab.style.cssText = 'display:flex;gap:.6rem;align-items:center;padding:.35rem 0;border-bottom:1px solid var(--line)';
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.value = it.id;
    const img = document.createElement(it.thumb ? 'img' : 'span'); if (it.thumb) { img.src = it.thumb; img.alt = ''; } img.style.cssText = 'width:36px;height:36px;object-fit:contain;background:var(--surface);border-radius:4px';
    const nm = document.createElement('span'); nm.style.flex = '1'; nm.textContent = it.name;
    const sz = document.createElement('span'); sz.className = 'st-muted'; sz.style.fontSize = '.8rem'; sz.textContent = fmtBytes(it.size);
    lab.append(cb, img, nm, sz); list.appendChild(lab);
  });
  dlg.showModal();
}

async function zipAll() {
  const outs = st.agg; if (!outs.length) return;
  const btn = $('#b-zip'); btn.disabled = true; const old = btn.textContent; btn.textContent = t('Making ZIP…', 'กำลังทำ ZIP…');
  try {
    const JSZip = await loadScript(`${CDN}jszip@3.10.1/dist/jszip.min.js`, 'JSZip');
    const z = new JSZip(); outs.forEach((o) => z.file(o.name, o.blob));
    const blob = await z.generateAsync({ type: 'blob', compression: 'STORE' }, (m) => { btn.textContent = `${t('Making ZIP', 'กำลังทำ ZIP')} ${Math.round(m.percent)}%`; });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `batch-${new Date().toISOString().slice(0, 10)}.zip`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } catch (e) { flash(e.message || String(e), true); } finally { btn.disabled = false; btn.textContent = old; }
}

export function initBatch() {
  if (!$('#b-app')) return;
  // the step picker
  const sel = $('#b-addstep');
  const groups = [['pdf', 'PDF'], ['image', t('Pictures', 'รูปภาพ')], ['any', t('All files', 'ทุกไฟล์')]];
  groups.forEach(([k, label]) => {
    const g = document.createElement('optgroup'); g.label = label;
    Object.entries(STEPS).filter(([, d]) => d.kind === k || (k === 'pdf' && d.agg)).forEach(([op, d]) => { if (k !== 'pdf' && d.agg) return; const o = document.createElement('option'); o.value = op; o.textContent = d.label; g.appendChild(o); });
    sel.appendChild(g);
  });
  sel.onchange = () => { if (sel.value) addStep(sel.value); sel.value = ''; };
  fillPresetSelect();
  $('#b-preset').onchange = () => {
    const v = $('#b-preset').value; $('#b-delpreset').disabled = !v.startsWith('u');
    if (!v) return;
    const p = v.startsWith('b') ? PRESETS[+v.slice(1)] : readSaved()[+v.slice(1)];
    if (!p) return;
    st.steps = []; p.steps.forEach((s) => addStep(s.op, s.params));
    flash(`${t('Loaded', 'โหลดแล้ว')}: ${p.name}`);
  };
  $('#b-savepreset').onclick = () => {
    if (!st.steps.length) { flash(t('Add steps first.', 'เพิ่มขั้นตอนก่อน'), true); return; }
    const name = window.prompt(t('Name for this pipeline:', 'ตั้งชื่อชุดขั้นตอนนี้:'), ''); if (!name) return;
    const saved = readSaved().filter((p) => p.name !== name); saved.push({ name, steps: stripSecrets(st.steps) }); writeSaved(saved);
    fillPresetSelect(); flash(t('Saved on this device (passwords are never saved).', 'บันทึกในเครื่องนี้แล้ว (ไม่บันทึกรหัสผ่าน)'));
  };
  $('#b-delpreset').onclick = () => {
    const v = $('#b-preset').value; if (!v.startsWith('u')) return;
    const saved = readSaved(); saved.splice(+v.slice(1), 1); writeSaved(saved); fillPresetSelect();
  };
  // files
  const dz = $('#b-drop'), input = $('#b-file');
  dz.addEventListener('click', () => input.click());
  dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  input.addEventListener('change', () => { addFiles([...input.files]); input.value = ''; });
  ['dragover', 'dragenter'].forEach((ev) => document.addEventListener(ev, (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); dz.classList.add('over'); } }));
  ['dragleave', 'drop'].forEach((ev) => document.addEventListener(ev, () => dz.classList.remove('over')));
  document.addEventListener('drop', (e) => { if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); addFiles([...e.dataTransfer.files]); } });
  $('#b-fromshelf').onclick = openShelfPicker;
  $('#b-shelfadd').onclick = async () => {
    const ids = [...document.querySelectorAll('#b-shelflist input:checked')].map((c) => c.value);
    for (const id of ids) { const f = await shelfFile(id); if (f) addFiles([f]); }
    $('#b-shelfdlg').close();
  };
  $('#b-shelfcancel').onclick = () => $('#b-shelfdlg').close();
  // controls
  $('#b-run').onclick = () => run();
  $('#b-pause').onclick = () => { st.paused = true; flash(t('Pausing after the files now in progress…', 'จะหยุดหลังไฟล์ที่กำลังทำเสร็จ…')); drawControls(); };
  $('#b-cancel').onclick = () => { st.cancelled = true; killWorkers(); st.items.forEach((i) => { if (i.status === 'running') { i.status = 'waiting'; i.progress = 0; drawRow(i); } }); st.running = false; drawSummary(); flash(t('Stopped.', 'หยุดแล้ว')); };
  $('#b-retry').onclick = () => { st.items.forEach((i) => { if (i.status === 'failed') { i.status = 'waiting'; drawRow(i); } }); run(); };
  $('#b-clear').onclick = () => { st.items = []; st.agg = []; $('#b-list').textContent = ''; drawSummary(); drawResults(); };
  $('#b-zip').onclick = zipAll;
  $('#b-keep').onclick = async () => {
    let n = 0; for (const o of st.agg.slice(0, 40)) if (await shelfAdd(new File([o.blob], o.name, { type: o.type }), { source: 'batch', force: true })) n++;
    flash(`${n} ${t('files kept on the shelf.', 'ไฟล์เก็บไว้บนชั้นแล้ว')}`);
  };
  window.addEventListener('beforeunload', (e) => { if (st.running) { e.preventDefault(); e.returnValue = ''; } });
  drawSteps(); drawSummary();
  takeShelfParam().then((f) => { if (f) addFiles([f]); });
  window.__batch = { st, addFiles, addStep, run }; // for the automated tests
}
initBatch();
