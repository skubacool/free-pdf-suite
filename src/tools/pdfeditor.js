// PDF Editor — a full-page editor laid out like a desktop PDF app: all tools on the
// left, a floating tool strip beside the document, every page in one scrolling view,
// and a page/zoom rail on the right. You work directly on the page:
//   * Edit: click any line of text and type over it in place, in the PDF's own font;
//     click a picture to move, resize, flip, rotate, replace or delete it.
//   * Add text, highlight, draw, box, white-out, sign, insert a picture.
//   * Pages: reorder, rotate, delete, insert pages or a blank page.
// Every action is applied to the real PDF straight away and the page is re-drawn from
// it, so the screen always shows exactly what you will download. Undo / redo keep the
// previous versions in memory. Nothing leaves the browser.
import { extractLines, addTextLayer, fixMsThai } from './textlayer.js';
import { parseFontName, resolveFont } from './fontmatch.js';
import { loadEmbeddedFonts } from './embeddedfont.js';
import { makeContext, planLine, emitLine } from './textwriter.js';
import { planVectorErase, pageContentText, setPageContent, setFormContent, makeStdFonts, scanShows, fontRefAt } from './vectoredit.js';
import { scanImages, applyImageEdits, editedBox, textPictureColor } from './editimages.js';
import { matchPictureFont } from './picfont.js';
import { blendFill } from './erase.js';
import { idbGetAll, idbPut, keyOfName, famKey, appBase, loadSiteFontsInto } from './edittext.js';
import { localFontBytes } from './ttc.js';
import { listRecent, getRecent, putRecent, removeRecent, clearRecent, findRecentId, recentEnabled, setRecentEnabled } from './perecent.js';

const NUMERIC = /^[\s\d,.\-+%()฿$]+(บาท|THB|Baht)?\s*$/i;
// S: the line as pdf.js read it; D: the same characters decoded from the instructions, in
// drawing order. Characters of S that D does not have are stand-ins (empty, or a stray
// letter for a Thai mark); D's leftover characters are what they stand for. Fill them in,
// left to right, only when the counts agree exactly.
function repairLine(S, D) {
  if (!D) return null;
  const dch = [...D.replace(/\s/g, '').replace(/ำ/g, 'ํา')];
  const used = new Array(dch.length).fill(false);
  const chars = [...S];
  const real = chars.map((c, i) => [c, i]).filter(([c]) => !/\s/.test(c));
  const holes = [];
  real.forEach(([c, i], k) => {
    const parts = c === 'ำ' ? ['ํ', 'า'] : [c];
    const want = (k / Math.max(1, real.length)) * dch.length; // about where it should be in D
    const picks = [];
    for (const q of parts) {
      let best = -1, bd = 1e9;
      dch.forEach((d, j) => { if (!used[j] && d === q && !picks.includes(j) && Math.abs(j - want) < bd) { bd = Math.abs(j - want); best = j; } });
      if (best < 0) { picks.length = 0; break; }
      picks.push(best);
    }
    if (picks.length === parts.length) picks.forEach((j) => { used[j] = true; }); else holes.push(i);
  });
  if (!holes.length) return null;
  const left = dch.filter((d, j) => !used[j] && d !== '\u0000');
  if (left.length !== holes.length || !left.every((c) => /[ั-๎]/.test(c))) return null;
  holes.forEach((i, k) => { chars[i] = left[k]; });
  return chars.join('');
}
const mulM = (A, B) => [A[0] * B[0] + A[1] * B[2], A[0] * B[1] + A[1] * B[3], A[2] * B[0] + A[3] * B[2], A[2] * B[1] + A[3] * B[3], A[4] * B[0] + A[5] * B[2] + B[4], A[4] * B[1] + A[5] * B[3] + B[5]];
const invM = (m) => { const d = m[0] * m[3] - m[1] * m[2]; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
const hexToRgb = (c) => { const n = parseInt(c.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
const rgbToHex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');

// tools that open another page of the site with the current PDF handed over
// The site's other tools, run inside the editor on the open document (their panels are part
// of the editor page). 'apply': the result replaces the document (Undo takes it back);
// 'download': the result is a separate file (a password-locked or signed copy, Word, JPG ...)
// and the document stays open as it is.
const MORE_TOOLS = [
  { group: 'Page design', items: [['watermark', '💧', 'Watermark'], ['pagenum', '🔢', 'Page numbers'], ['headfoot', '📄', 'Header & footer'], ['crop', '✂️', 'Crop pages'], ['removeblank', '🧹', 'Remove blank pages']] },
  { group: 'Redact & clean up', items: [['redact', '⬛', 'Redact areas'], ['findredact', '🕵️', 'Find & redact'], ['rmwatermark', '🧼', 'Remove watermark'], ['erase', '🧽', 'Smart erase'], ['flatten', '🧊', 'Flatten']] },
  { group: 'Optimize', items: [['compress', '🗜️', 'Compress (smaller copy)', 'download'], ['ocr', '🔎', 'Make searchable (OCR)'], ['grayscale', '🌑', 'Grayscale copy', 'download'], ['pdfa', '🗄️', 'PDF/A archive'], ['formcreate', '📋', 'Create a form']] },
  { group: 'Protect', items: [['protect', '🔒', 'Add a password', 'download'], ['certsign', '🔏', 'Digital signature', 'download']] },
  { group: 'Convert & split', items: [['pdf2word', '📝', 'Export to Word', 'download'], ['pdf2excel', '📊', 'Export to Excel', 'download'], ['pdf2ppt', '📽️', 'Export to PowerPoint', 'download'], ['pdf2jpg', '🖼️', 'Export to JPG', 'download'], ['split', '🪓', 'Split PDF', 'download']] },
];

export function initPdfEditor() {
  const root = document.getElementById('pe-app');
  if (!root) return;
  const { PDFLib, fmtBytes, baseName } = window.appHelpers;
  const PL = PDFLib;
  const { PDFDocument, rgb, degrees, BlendMode } = PL;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const st = {
    name: 'document.pdf', bytes: null, pdf: null, lib: null, fonts: null, stdFont: null,
    undo: [], redo: [], zoom: 1, fit: true, tool: 'edit', pages: [], segs: {}, imgs: {},
    editing: null, selImg: null, userFonts: new Map(), siteList: null, siteLoaded: new Set(),
    color: '#e11d48', width: 2, pendingImage: null, busy: false, cur: 1,
    handle: null, savedBytes: null, recentId: null,
  };
  const isDirty = () => !!st.bytes && st.bytes !== st.savedBytes;

  if (/[?&]debug/.test(location.search)) window.__pe = st; // inspection in tests only
  // ---------------------------------------------------------------- helpers
  const toast = (msg, kind = '') => {
    const t = $('#pe-toast'); t.textContent = msg; t.className = `pe-toast show ${kind}`;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = 'pe-toast'; }, kind === 'error' ? 6000 : 3000);
  };
  const busy = (on, msg) => { st.busy = on; $('#pe-busy').classList.toggle('show', on); if (msg) $('#pe-busy-msg').textContent = msg; };
  const pageEl = (n) => st.pages[n - 1];

  const loadSiteFonts = (rawNames) => loadSiteFontsInto(rawNames, st.userFonts, st.siteLoaded);

  // ---------------------------------------------------------------- loading
  // An encrypted PDF (permissions only, or with an open password) is decrypted in the
  // browser with the @cantoo/pdf-lib fork, so its text stays editable text. The edited
  // copy is saved without encryption; add a password again with Protect a PDF.
  let cantoo = null;
  const loadCantoo = () => {
    if (!cantoo) {
      cantoo = new Promise((resolve, reject) => {
        const orig = window.PDFLib;
        const sc = document.createElement('script');
        sc.src = 'https://cdn.jsdelivr.net/npm/@cantoo/pdf-lib/dist/pdf-lib.min.js';
        sc.onload = () => { const lib = window.PDFLib; window.PDFLib = orig; lib && lib !== orig ? resolve(lib) : reject(new Error('Could not load the decryption library.')); };
        sc.onerror = () => { window.PDFLib = orig; cantoo = null; reject(new Error('Could not load the decryption library — check your connection.')); };
        document.head.appendChild(sc);
      });
    }
    return cantoo;
  };
  async function decryptIfNeeded(buf) {
    try { await PDFDocument.load(buf.slice(), { updateMetadata: false }); return buf; } catch (err) {
      if (!/encrypt/i.test(String(err))) throw err;
    }
    const C = await loadCantoo();
    let password = '';
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const doc = await C.PDFDocument.load(buf.slice(), { password, updateMetadata: false });
        const out = await doc.save({ useObjectStreams: true });
        toast(password ? 'Opened with your password. The edited copy is saved without a password.' : 'This PDF had editing restrictions. The edited copy is saved without them.', 'warn');
        return new Uint8Array(out);
      } catch (e) {
        busy(false);
        const pw = window.prompt(attempt ? 'That password did not work. Try again:' : 'This PDF needs a password to open. Enter it (it stays on this device):');
        if (pw === null) { toast('Not opened: a password is needed.', 'error'); return null; }
        password = pw;
        busy(true, 'Opening…');
      }
    }
    toast('Not opened: the password did not work.', 'error');
    return null;
  }

  async function openFile(file, handle = null, recentId = null) {
    if (isDirty() && !window.confirm(`“${st.name}” has unsaved changes. Open another file and lose them?`)) return;
    try {
      busy(true, 'Opening…');
      let buf = new Uint8Array(await file.arrayBuffer());
      const encrypted = buf;
      buf = await decryptIfNeeded(buf);
      if (!buf) return;
      st.name = file.name || 'document.pdf';
      st.handle = handle;
      st.savedBytes = buf === encrypted ? buf : null; // a decrypted copy differs from the file on disk until saved
      st.undo = []; st.redo = []; st.picFamilies = new Set();
      st.userFonts = await idbGetAll();
      await loadBytes(buf, 'all');
      $('#pe-empty').classList.add('hidden');
      $('#pe-docname').textContent = st.name;
      document.title = `${st.name} — PDF Editor`;
      $$('.pe-needs-doc').forEach((b) => { b.disabled = false; });
      setTool('edit');
      updateUndo();
      st.recentId = recentId || await findRecentId(st.name, handle, buf.length);
      rememberRecent();
    } catch (err) {
      toast(err && err.name === 'PasswordException' ? 'This PDF is password-protected — unlock it first.' : `Could not open this file: ${err.message || err}`, 'error');
    } finally { busy(false); }
  }

  async function loadBytes(bytes, affected) {
    const prevCount = st.pdf ? st.pdf.numPages : 0;
    st.bytes = bytes;
    // the editor keeps its own pdf.js document: the shared loader closes its oldest documents
    // when tools in the side sheet open theirs, which must never be the one on screen
    const prevDoc = st.pdf;
    st.pdf = await window.pdfjsLib.getDocument({ data: bytes.slice() }).promise;
    if (prevDoc) setTimeout(() => { try { prevDoc.destroy(); } catch (_) { /* already closed */ } }, 4000);
    st.lib = null; st.fonts = null; st.segs = {}; st.imgs = {}; st.shows = {};
    if (affected === 'all' || st.pdf.numPages !== prevCount) await buildPages();
    else for (const n of affected) await renderPage(n, true);
    renderThumbs();
    $('#pe-total').textContent = `/ ${st.pdf.numPages}`;
  }

  async function getLib() { if (!st.lib) st.lib = await PDFDocument.load(st.bytes.slice(), { updateMetadata: false }); return st.lib; }
  async function getFonts() { if (!st.fonts) { try { st.fonts = await loadEmbeddedFonts(st.bytes.slice()); } catch (_) { st.fonts = { fonts: [], byRawName: () => null }; } } return st.fonts; }

  // apply a change to the real PDF, save, and re-draw (pages = list of page numbers or 'all').
  // Changes run one after another in the order they were made, so quick edits are never lost.
  let queue = Promise.resolve(); let pending = 0;
  const enqueue = (label, run) => {
    pending++; busy(true, label);
    const job = queue.then(run).finally(() => { pending--; if (!pending) busy(false); });
    queue = job.catch(() => {});
    return job;
  };
  function commit(label, fn, pages = 'all') {
    return enqueue(label, async () => {
      try {
        const doc = await PDFDocument.load(st.bytes.slice(), { updateMetadata: false });
        const res = await fn(doc);
        const out = res && res.save ? res : doc;
        const bytes = await out.save({ useObjectStreams: true });
        st.undo.push(st.bytes); if (st.undo.length > 40) st.undo.shift();
        st.redo = [];
        await loadBytes(bytes, pages);
        updateUndo();
        return res && res.info ? res.info : true;
      } catch (err) {
        console.error('[upmypdf] edit failed', err); toast(`❌ ${err.message || err}`, 'error');
        return false;
      }
    });
  }
  const updateUndo = () => {
    $('#pe-undo').disabled = !st.undo.length; $('#pe-redo').disabled = !st.redo.length;
    $('#pe-download').disabled = !st.bytes; $('#pe-save').disabled = !st.bytes; $('#pe-print').disabled = !st.bytes;
    const ch = $('#pe-changes');
    if (!st.bytes) ch.textContent = '';
    else if (isDirty()) { ch.textContent = st.handle ? 'Unsaved changes' : (st.undo.length ? `${st.undo.length} change${st.undo.length > 1 ? 's' : ''} — not saved yet` : 'Not saved yet'); ch.className = 'pe-changes pe-unsaved'; }
    else { ch.textContent = st.handle ? 'Saved' : ''; ch.className = 'pe-changes pe-saved'; }
    document.title = `${isDirty() ? '• ' : ''}${st.name} — PDF Editor`;
    if (st.bytes) rememberSoon();
  };
  function undo() { endEdit(false); return enqueue('Undoing…', async () => { if (!st.undo.length) return; st.redo.push(st.bytes); await loadBytes(st.undo.pop(), 'all'); updateUndo(); }); }
  function redo() { endEdit(false); return enqueue('Redoing…', async () => { if (!st.redo.length) return; st.undo.push(st.bytes); await loadBytes(st.redo.pop(), 'all'); updateUndo(); }); }

  // ---------------------------------------------------------------- pages view
  const view = () => $('#pe-view');
  async function buildPages() {
    const holder = $('#pe-pages');
    holder.textContent = '';
    st.pages = [];
    if (st.fit) st.zoom = await fitZoom();
    for (let n = 1; n <= st.pdf.numPages; n++) {
      const pg = await st.pdf.getPage(n);
      const vp = pg.getViewport({ scale: 1 });
      const el = document.createElement('div');
      el.className = 'pe-page';
      el.dataset.n = n;
      el.style.width = `${vp.width * st.zoom}px`; el.style.height = `${vp.height * st.zoom}px`;
      const cv = document.createElement('canvas'); cv.className = 'pe-canvas';
      const ov = document.createElement('div'); ov.className = 'pe-ov';
      el.append(cv, ov);
      holder.appendChild(el);
      st.pages.push({ el, cv, ov, vp1: vp, rendered: false, n });
      bindOverlay(n);
    }
    observe();
  }
  async function fitZoom() {
    const pg = await st.pdf.getPage(1);
    const w = pg.getViewport({ scale: 1 }).width;
    const avail = view().clientWidth - 48;
    return Math.max(0.3, Math.min(2.5, avail / w));
  }
  let io = null;
  function observe() {
    if (io) io.disconnect();
    io = new IntersectionObserver((ents) => {
      ents.forEach((e) => { if (e.isIntersecting) renderPage(+e.target.dataset.n); });
      // current page = the one nearest the top of the view
      const vis = st.pages.filter((p) => { const r = p.el.getBoundingClientRect(); const v = view().getBoundingClientRect(); return r.bottom > v.top + 80 && r.top < v.bottom; });
      if (vis.length) { st.cur = vis[0].n; $('#pe-pagenum').value = st.cur; markThumb(); }
    }, { root: view(), rootMargin: '600px 0px' });
    st.pages.forEach((p) => io.observe(p.el));
  }
  async function renderPage(n, force = false) {
    const p = pageEl(n);
    if (!p || (p.rendered && !force)) return;
    p.rendered = true;
    const pg = await st.pdf.getPage(n);
    const vp1 = pg.getViewport({ scale: 1 });
    p.vp1 = vp1;
    const z = st.zoom;
    p.el.style.width = `${vp1.width * z}px`; p.el.style.height = `${vp1.height * z}px`;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const vp = pg.getViewport({ scale: z * dpr });
    const cv = document.createElement('canvas'); cv.className = 'pe-canvas';
    cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    await pg.render({ canvasContext: ctx, viewport: vp }).promise;
    p.cv.replaceWith(cv); p.cv = cv; // swap in one go, so the page never flashes blank
    p.dpr = dpr;
    drawMarks(n);
  }
  async function setZoom(z, keepFit = false) {
    endEdit(true);
    st.fit = keepFit;
    st.zoom = Math.max(0.3, Math.min(4, z));
    $('#pe-zoomval').textContent = `${Math.round(st.zoom * 100)}%`;
    const cur = st.cur;
    st.pages.forEach((p) => { p.rendered = false; p.el.style.width = `${p.vp1.width * st.zoom}px`; p.el.style.height = `${p.vp1.height * st.zoom}px`; });
    goPage(cur, false);
    st.pages.forEach((p) => { const r = p.el.getBoundingClientRect(); const v = view().getBoundingClientRect(); if (r.bottom > v.top - 600 && r.top < v.bottom + 600) renderPage(p.n); });
  }
  function goPage(n, smooth = true) {
    n = Math.max(1, Math.min(st.pdf ? st.pdf.numPages : 1, n));
    const p = pageEl(n); if (!p) return;
    view().scrollTo({ top: p.el.offsetTop - 16, behavior: smooth ? 'smooth' : 'auto' });
    st.cur = n; $('#pe-pagenum').value = n; markThumb();
  }

  // ---------------------------------------------------------------- text lines & pictures on a page
  async function getSegs(n) {
    if (st.segs[n]) return st.segs[n];
    const fonts = await getFonts();
    const pg = await st.pdf.getPage(n);
    const { width: W, lines } = await extractLines(pg, { split: true, measure: true }); // measure: wait for the page's fonts, so their names are known
    const rawNameOf = (fn) => { try { return (pg.commonObjs.get(fn) || {}).name || ''; } catch (_) { return ''; } };
    // the font object that really draws each line, found through the page's own instructions
    const byRef = new Map((fonts.fonts || []).filter((f) => f.ref).map((f) => [f.ref.tag, f]));
    // read every text instruction with our own font reading too (it knows marks that the
    // PDF left unnamed), so lines can be shown with the right characters
    const decode = (fref, code) => { const f = fref && byRef.get(fref.tag); const c = f && f.codeToUni.get(code); return c ? String.fromCodePoint(...c) : '\u0000'; };
    let shows = [];
    try {
      {
        const lib = await getLib(); const lp = lib.getPage(n - 1);
        if (!st.stdFont) st.stdFont = await makeStdFonts(PL);
        const rotT = (pg.rotate || 0) % 360 ? pg.getViewport({ scale: 1 }).transform : null; // rotated: display coordinates
        shows = scanShows(PL, lib, lp, pageContentText(PL, lib, lp), st.stdFont, decode, rotT);
        st.shows = st.shows || {}; st.shows[n] = shows.filter((h) => h.horiz);
      }
    } catch (_) { shows = []; }
    const view0 = pg.view;
    const rotated = !!((pg.rotate || 0) % 360);
    const PX = (l) => (rotated ? l.x : l.x + view0[0]), PY = (l) => (rotated ? l.base : view0[3] - l.base);
    const segs = lines.map((l, id) => {
      const pdfName = rawNameOf(l.fontName);
      const fr = shows.length ? fontRefAt(shows, PX(l), PY(l), l.w, l.size) : null;
      const emb = (fr && byRef.get(fr.tag)) || fonts.byRawName(pdfName);
      let rawName = pdfName || (emb ? emb.rawName : '');
      if (emb && emb.fk && /^(CIDFont\+)?F\d+$|^TT\d+$|^Font\d*$/i.test(pdfName.replace(/^[A-Z]{6}\+/, ''))) rawName = emb.fk.postscriptName || (emb.fk.fullName || '').replace(/\s+/g, '-') || pdfName;
      l.str = l.str.replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F]/g, '\u0000');
      // repair characters pdf.js could not read (empty, or a stray letter standing in for a
      // Thai mark): the page's own instructions hold the same characters, in drawing order
      if (shows.length && /[\u0E00-\u0E7F]/.test(l.str)) {
        const y = PY(l), x0 = PX(l), x1 = x0 + l.w;
        const on = shows.filter((h) => h.horiz && h.text && h.Tr !== 3 && h.Tr !== 7 && Math.abs(h.sy - y) <= Math.max(1, l.size * 0.3) && h.ex > x0 - 1 && h.sx < x1 + 1).sort((a, b) => a.sx - b.sx);
        const fixed = repairLine(l.str, on.map((h) => h.text).join(''));
        if (fixed) l.str = fixed;
      }
      const text = l.str.replace(/\s+$/, '').replace(/ํา/g, 'ำ');
      return { id, text, line: l, size: l.size, rawName, emb, fontRef: fr, bold: parseFontName(rawName).weight >= 600, fontName: l.fontName, hidden: (l.str.match(/\u0000/g) || []).length };
    });
    const L = (s) => s.line.x, R = (s) => s.line.x + s.line.w;
    segs.forEach((s) => {
      const o = segs.filter((q) => q !== s && Math.abs(q.line.base - s.line.base) > 3);
      const rightStrict = o.some((q) => Math.abs(R(q) - R(s)) < 1.5 && Math.abs(L(q) - L(s)) >= 1.5);
      const leftStrict = o.some((q) => Math.abs(L(q) - L(s)) < 1.5 && Math.abs(R(q) - R(s)) >= 1.5);
      const midStrict = o.some((q) => Math.abs((L(q) + R(q)) / 2 - (L(s) + R(s)) / 2) < 1.5 && Math.abs(L(q) - L(s)) >= 1.5 && Math.abs(R(q) - R(s)) >= 1.5);
      const numeric = NUMERIC.test(s.text) && R(s) > W * 0.5;
      s.autoAlign = rightStrict && !leftStrict ? 'right' : leftStrict && !rightStrict ? 'left' : midStrict && !leftStrict && !rightStrict ? 'center' : numeric ? 'right' : 'left';
    });
    st.segs[n] = segs;
    loadSiteFonts(segs.map((q) => q.rawName));
    return segs;
  }
  async function getImgs(n) {
    if (st.imgs[n]) return st.imgs[n];
    const lib = await getLib();
    try { st.imgs[n] = scanImages(PL, lib, lib.getPage(n - 1)); } catch (_) { st.imgs[n] = []; }
    return st.imgs[n];
  }

  // hover outlines for text (and pictures) in Edit mode
  async function drawMarks(n) {
    const p = pageEl(n); if (!p) return;
    $$('.pe-line,.pe-imgbox', p.ov).forEach((d) => d.remove());
    if (st.tool !== 'edit' || !p.rendered) return;
    const z = st.zoom;
    const segs = await getSegs(n);
    if (st.tool !== 'edit') return;
    segs.forEach((s) => {
      const d = document.createElement('div');
      d.className = 'pe-line';
      d.style.cssText = `left:${(s.line.x - 1) * z}px;top:${(s.line.base - s.size * 0.95) * z}px;width:${(s.line.w + 2) * z}px;height:${s.size * 1.25 * z}px`;
      d.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); beginEdit(n, s); });
      p.ov.appendChild(d);
    });
    const imgs = await getImgs(n);
    const pg = await st.pdf.getPage(n);
    const vp = pg.getViewport({ scale: z });
    imgs.forEach((img, i) => {
      const r = vp.convertToViewportRectangle(img.bbox);
      const x = Math.min(r[0], r[2]), y = Math.min(r[1], r[3]), w = Math.abs(r[2] - r[0]), h = Math.abs(r[3] - r[1]);
      if (w * h > vp.width * vp.height * 0.9) return; // a full-page background is not offered as a picture to edit
      if ((img.pw && img.pw <= 4) || (img.ph && img.ph <= 4)) return; // a tiny stretched image is a colour fill (PowerPoint), not a picture
      const d = document.createElement('div');
      d.className = 'pe-imgbox' + (st.selImg && st.selImg.n === n && st.selImg.i === i ? ' sel' : '');
      d.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;z-index:${Math.max(1, Math.round(5000 - (w * h) / 100))}`;
      d.addEventListener('pointerdown', (e) => imgPointer(e, n, i, img, d, vp));
      if (st.selImg && st.selImg.n === n && st.selImg.i === i) { const hd = document.createElement('div'); hd.className = 'pe-handle'; d.appendChild(hd); }
      p.ov.appendChild(d);
    });
    if (st.selImg && st.selImg.n === n) showImgBar();
    if (st.hits && st.hits.length) drawHits(n);
  }
  const redrawAllMarks = () => st.pages.forEach((p) => { if (p.rendered) drawMarks(p.n); else $$('.pe-line,.pe-imgbox', p.ov).forEach((d) => d.remove()); });

  // ---------------------------------------------------------------- in-place text editing
  // colour of the paper just outside a text box (a ring around it), read from the rendered page
  function paperColor(p, x, y, w, h) {
    const k = p.dpr * st.zoom; const ctx = p.cv.getContext('2d', { willReadFrequently: true });
    const g = 3 * k;
    const X0 = Math.max(0, Math.floor(x * k - g)), Y0 = Math.max(0, Math.floor(y * k - g));
    const X1 = Math.min(p.cv.width - 1, Math.ceil((x + w) * k + g)), Y1 = Math.min(p.cv.height - 1, Math.ceil((y + h) * k + g));
    const d = ctx.getImageData(X0, Y0, Math.max(1, X1 - X0), Math.max(1, Y1 - Y0)).data; const W = Math.max(1, X1 - X0), H = Math.max(1, Y1 - Y0);
    const px = [[], [], []];
    for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
      if (yy > 1 && yy < H - 2 && xx > 1 && xx < W - 2) continue; // the ring only
      const i = (yy * W + xx) * 4; px[0].push(d[i]); px[1].push(d[i + 1]); px[2].push(d[i + 2]);
    }
    const med = px.map((a) => { a.sort((m, n) => m - n); return a[a.length >> 1] || 255; });
    return `rgb(${med.join(',')})`;
  }
  // the text's real colour, from the page's own drawing instructions
  async function inkColor(n, ref) {
    try {
      const pg = await st.pdf.getPage(n);
      if ((pg.rotate || 0) % 360) return null;
      st.shows = st.shows || {};
      if (!st.shows[n]) {
        const lib = await getLib(); const lp = lib.getPage(n - 1);
        if (!st.stdFont) st.stdFont = await makeStdFonts(PL);
        st.shows[n] = scanShows(PL, lib, lp, pageContentText(PL, lib, lp), st.stdFont).filter((h) => h.horiz);
      }
      const v = pg.view; const y = v[3] - ref.line.base, x = ref.line.x + v[0];
      const near = st.shows[n].filter((h) => Math.abs(h.sy - y) < Math.max(1.5, ref.size * 0.35) && h.ex > x - 1 && h.sx < x + Math.max(2, ref.line.w) + 1)[0];
      if (near && near.alpha < 0.02) {
        // transparent text over a one-colour picture of it: the picture's colour is what shows
        const lib = await getLib(); const lp = lib.getPage(n - 1);
        for (const img of scanImages(PL, lib, lp)) {
          const b = img.bbox; const cy = (b[1] + b[3]) / 2;
          if (cy < y - ref.size * 0.3 || cy > y + ref.size || b[2] < x || b[0] > x + ref.line.w) continue;
          const c = textPictureColor(PL, lib, img);
          if (c) return c;
        }
      }
      return near ? near.color : null;
    } catch (_) { return null; }
  }

  // Click on a line: the edit box appears at once (so no keystroke is lost), then the
  // exact font and the text's real colour are applied a moment later.
  let editSeq = 0;
  function beginEdit(n, seg, isNewAt) {
    endEdit(true);
    const my = ++editSeq;
    const p = pageEl(n);
    const z = st.zoom;
    let s = seg;
    if (isNewAt) {
      const segs = st.segs[n] || [];
      const [px, py] = isNewAt;
      const tpl = segs.slice().sort((a, b) => (Math.abs(a.line.base - a.size * 0.35 - py) + Math.abs(a.line.x - px) * 0.15) - (Math.abs(b.line.base - b.size * 0.35 - py) + Math.abs(b.line.x - px) * 0.15))[0];
      const size = tpl ? tpl.size : 12;
      s = { id: 'new', isNew: true, tpl, text: '', size, line: { x: px, w: 0, base: py + size * 0.35, size, str: '', fontName: tpl ? tpl.fontName : null }, rawName: tpl ? tpl.rawName : '', emb: tpl ? tpl.emb : null, bold: tpl ? tpl.bold : false, fontName: tpl ? tpl.fontName : null, autoAlign: 'left' };
    }
    const top = (s.line.base - s.size * 0.95) * z, left = s.line.x * z, h = s.size * 1.3 * z;
    const ref = s.isNew ? s.tpl : s;
    const bg = ref && !s.isNew ? paperColor(p, ref.line.x * z, (ref.line.base - ref.size * 0.95) * z, Math.max(4, ref.line.w * z), ref.size * 1.3 * z) : 'rgba(255,255,255,0)';
    const ed = document.createElement('div');
    ed.className = 'pe-edit';
    ed.contentEditable = 'true';
    ed.spellcheck = false;
    ed.textContent = s.text.replace(/\u0000/g, '');
    const state = { n, s, el: ed, size: s.size, bold: s.bold, color: '#000000', align: 'auto', colorTouched: false, fontCss: null, fullFace: null, orig: ed.textContent };
    const style = () => {
      const px = state.size * z;
      ed.style.font = state.fontCss ? state.fontCss.font(px) : `${state.bold ? 700 : 400} ${px}px sans-serif`;
      if (state.fullFace) ed.style.fontFamily = `"${state.fullFace}", ${(state.fontCss ? state.fontCss.font(10) : '10px sans-serif').replace(/^.*?10px\s+/, '')}`;
      if (state.bold !== s.bold) ed.style.fontWeight = state.bold ? '700' : '400';
      ed.style.color = state.color;
      ed.style.lineHeight = `${h}px`;
      ed.style.textAlign = state.align === 'auto' ? s.autoAlign : state.align;
    };
    ed.style.cssText = `left:${left - 2}px;top:${top}px;min-width:${Math.max(40, (s.line.w + 4) * z)}px;height:${h}px;background:${bg};`;
    // a right-aligned amount grows to the left, a centred title both ways
    if (!s.isNew && s.autoAlign === 'right') { ed.style.left = 'auto'; ed.style.right = `${(p.vp1.width - s.line.x - s.line.w) * z - 2}px`; }
    style();
    p.ov.appendChild(ed);
    st.editing = state;
    state.restyle = style;
    showFmt(state);
    $$('.pe-line', p.ov).forEach((d) => d.classList.add('dim'));
    ed.focus();
    const range = document.createRange(); range.selectNodeContents(ed); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    if (!s.isNew) sel.collapseToEnd();
    ed.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); endEdit(true); }
      else if (e.key === 'Escape') { e.preventDefault(); endEdit(false); }
    });
    ed.addEventListener('paste', (e) => { e.preventDefault(); const t = (e.clipboardData || window.clipboardData).getData('text').replace(/\s*\n\s*/g, ' '); document.execCommand('insertText', false, t); });
    // now the details that need a moment: exact font, full font file, real ink colour
    (async () => {
      try {
        const pg = await st.pdf.getPage(n);
        const ink = ref ? await inkColor(n, ref) : null;
        let fontCss = null;
        try { if (s.fontName) fontCss = await resolveFont(pg, s.fontName, {}); } catch (_) { fontCss = null; }
        let fullFace = null;
        try {
          const ub = ref && st.userFonts.get(keyOfName(ref.rawName));
          if (ub) {
            st.faces = st.faces || new Map();
            const k = keyOfName(ref.rawName);
            if (!st.faces.has(k)) { const ff = new FontFace(`pefull${st.faces.size}`, ub); await ff.load(); document.fonts.add(ff); st.faces.set(k, ff.family); }
            fullFace = st.faces.get(k);
          }
        } catch (_) { fullFace = null; }
        if (my !== editSeq || st.editing !== state) return; // the user has moved on
        state.fontCss = fontCss; state.fullFace = fullFace;
        if (!state.colorTouched && ink) state.color = rgbToHex(ink);
        style(); showFmt(state);
      } catch (_) { /* the basic box still works */ }
    })();
  }

  function showFmt(state) {
    const f = $('#pe-fmt');
    const s = state.s;
    $('#pe-fmt-font').textContent = (s.isNew && s.tpl ? parseFontName(s.tpl.rawName).family : parseFontName(s.rawName).family) || 'Font';
    $('#pe-fmt-size').value = Math.round(state.size * 10) / 10;
    $('#pe-fmt-bold').classList.toggle('on', state.bold);
    $('#pe-fmt-color').value = state.color;
    $$('[data-align]', f).forEach((b) => b.classList.toggle('on', b.dataset.align === state.align));
    $('#pe-fmt-note').textContent = s.hidden ? `⚠️ ${s.hidden} tone mark${s.hidden > 1 ? 's' : ''} not named in this PDF — please type ${s.hidden > 1 ? 'them' : 'it'} in` : '';
    const r = state.el.getBoundingClientRect(); const v = view().getBoundingClientRect();
    f.classList.add('show');
    const fw = f.offsetWidth || 420;
    f.style.left = `${Math.max(v.left + 8, Math.min(v.right - fw - 8, r.left))}px`;
    f.style.top = `${Math.max(v.top + 8, r.top - f.offsetHeight - 10)}px`;
  }
  const hideFmt = () => $('#pe-fmt').classList.remove('show');

  // finish typing: write it into the PDF (keep=true) or throw it away
  async function endEdit(keep) {
    const state = st.editing;
    if (!state) return;
    st.editing = null;
    hideFmt();
    const text = state.el.innerText.replace(/[\r\n]+/g, ' ').replace(/ /g, ' ');
    state.el.remove();
    const p = pageEl(state.n); if (p) $$('.pe-line', p.ov).forEach((d) => d.classList.remove('dim'));
    const s = state.s;
    const changed = text !== state.orig || state.size !== s.size || state.bold !== s.bold || state.colorTouched || state.align !== 'auto';
    if (!keep || !changed || (s.isNew && !text.trim())) return;
    const e = { text: s.isNew ? text.trim() : text, size: state.size, bold: state.bold, align: state.align, color: state.colorTouched ? hexToRgb(state.color) : null };
    const info = await commit(s.isNew ? 'Adding text…' : 'Changing text…', (doc) => writeLine(doc, state.n, s, e), [state.n]);
    if (info && info.raster) toast('This page could not be edited as text, so it was re-drawn as a sharp image with searchable text.', 'warn');
    else if (info && info.missing) toast(`Some characters (${info.missing}) are not in this PDF's copy of the font, so the closest match was used.`, 'warn');
  }

  // the text engine shared with Edit PDF Text: vector edit, image fallback only when needed.
  // items: [{ s: line (or new line), e: { text, size, bold, align, color } }], all on page n,
  // erased and written in one pass (so Replace All can change many lines on one page).
  // A simple font the PDF uses but does not embed (WinAnsi-encoded): text can be written
  // with that same font object. Returns { ref, name, codeOf(ch), width(code) } or null.
  const WIN = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };
  function docFont(doc, fref) {
    try {
      const { PDFName, PDFDict, PDFArray, PDFNumber } = PL;
      const fd = doc.context.lookup(fref);
      if (!(fd instanceof PDFDict)) return null;
      const sub = String(fd.get(PDFName.of('Subtype')) || '');
      if (sub !== '/TrueType' && sub !== '/Type1') return null;
      const desc = fd.lookupMaybe(PDFName.of('FontDescriptor'), PDFDict);
      if (desc && (desc.get(PDFName.of('FontFile')) || desc.get(PDFName.of('FontFile2')) || desc.get(PDFName.of('FontFile3')))) return null; // embedded: handled elsewhere
      const enc = fd.get(PDFName.of('Encoding'));
      if (enc && String(enc) !== '/WinAnsiEncoding') return null;
      const W = fd.lookupMaybe(PDFName.of('Widths'), PDFArray);
      if (!W) return null;
      const fcN = fd.lookupMaybe(PDFName.of('FirstChar'), PDFNumber); const first = fcN ? fcN.asNumber() : 0;
      const ws = W.asArray().map((v) => { const o = doc.context.lookup(v) || v; return o.asNumber ? o.asNumber() : 0; });
      const width = (c) => (c - first >= 0 && c - first < ws.length ? ws[c - first] : 0);
      const codeOf = (ch) => {
        const cp = ch.codePointAt(0);
        const c = WIN[cp] || (cp >= 0x20 && cp <= 0x7E) || (cp >= 0xA0 && cp <= 0xFF) ? (WIN[cp] || cp) : null;
        return c != null && width(c) > 0 ? c : (cp === 0x20 && c === 0x20 ? 0x20 : null);
      };
      return { ref: fref, name: String(fd.get(PDFName.of('BaseFont')) || '').replace(/^\//, ''), codeOf, width };
    } catch (_) { return null; }
  }

  // Slides saved from PowerPoint / Canva may show a line as a one-colour picture with the
  // letter shapes in its mask, under the real text drawn fully transparent. To edit such a
  // line, the picture is removed and the text is written again, visibly, in the picture's colour.
  async function swapTextPictures(doc, n, lp, olds, ids, text, view0) {
    if (!olds.length) return null;
    const imgs = scanImages(PL, doc, lp);
    const same = (a, b) => a === b || (Math.abs(a.line.x - b.line.x) < 0.5 && Math.abs(a.line.base - b.line.base) < 0.5);
    const others = (await getSegs(n)).filter((q) => !olds.some((it) => same(it.s, q)));
    const rectOf = (s) => [s.line.x + view0[0], view0[3] - s.line.base - s.size * 0.3, s.line.x + s.line.w + view0[0], view0[3] - s.line.base + s.size * 1.0];
    const hit = (a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 0.5 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 0.5;
    const found = []; const colors = {};
    for (const it of olds) {
      const r = rectOf(it.s);
      const pics = imgs.map((img, i) => ({ img, i })).filter(({ img }) => {
        const b = img.bbox;
        if (!hit(b, r) || b[3] - b[1] > it.s.size * 2.5) return false;
        const cy = (b[1] + b[3]) / 2;
        return cy > r[1] && cy < r[3];
      });
      let col = null;
      for (const p of pics) {
        const c = textPictureColor(PL, doc, p.img);
        if (!c) continue;
        // the picture must hold nothing but the edited line(s)
        if (others.some((q) => hit(p.img.bbox, rectOf(q)))) return null;
        if (!found.some((f) => f.i === p.i)) found.push(p);
        if (!col) { col = c; it.picImg = p.img; }
      }
      if (!col) return null;
      colors[ids.get(it)] = col;
    }
    // the font people actually see in the picture (the invisible copy names a stand-in)
    for (const it of olds) {
      try { const m = await matchPictureFont(PL, doc, it.picImg.ref, it.s.line.str, it.s.bold, it.s.emb && it.s.emb.fk, [...(st.picFamilies || [])]); if (m) { it.picFont = m; (st.picFamilies = st.picFamilies || new Set()).add(m.family); } } catch (_) { /* keep the PDF's font */ }
    }
    const plan = planVectorErase(PL, doc, lp, olds.map((it) => ({ id: ids.get(it), x0: it.s.line.x + view0[0], x1: it.s.line.x + it.s.line.w + view0[0], y: view0[3] - it.s.line.base, size: it.s.size, text: it.s.line.str })), text, st.stdFont, undefined, true);
    if (!plan.ok) return null;
    if (plan.content !== null) setPageContent(PL, doc, lp, plan.content);
    (plan.forms || []).forEach((f) => setFormContent(PL, doc, f.ref, f.stream, f.content));
    // the same pictures, found again in the rewritten content, are taken out
    const again = scanImages(PL, doc, lp);
    const del = {};
    found.forEach(({ img }) => {
      const k = again.findIndex((q) => q.name === img.name && Math.abs(q.bbox[0] - img.bbox[0]) < 0.01 && Math.abs(q.bbox[1] - img.bbox[1]) < 0.01);
      if (k >= 0) del[k] = { del: true };
    });
    await applyImageEdits(PL, doc, { [n]: del });
    return { ok: true, content: null, forms: [], colors };
  }

  async function writeLines(doc, n, items) {
    items.forEach((it) => { it.e.text = String(it.e.text).replace(/[\u0000-\u001F\u007F]/g, ''); });
    const pg = await st.pdf.getPage(n);
    const vp1 = pg.getViewport({ scale: 1 });
    const view0 = pg.view || [0, 0, vp1.width, vp1.height];
    const wctx = makeContext(doc);
    if (!st.stdFont) st.stdFont = await makeStdFonts(PL);
    const lp = doc.getPage(n - 1);
    const optsFor = ({ s, e, picFont }, color, pageH, dx = 0) => {
      if (picFont) {
        // a line shown as a picture: written in the font matched to that picture
        const align = e.align === 'auto' ? s.autoAlign : e.align;
        return { text: e.text, size: e.size, base: s.line.base, x0: s.line.x + dx, x1: s.line.x + s.line.w + dx, align, color, emb: null, rawName: picFont.family, userKey: `pic|${picFont.family}|${picFont.w}`, userBytes: picFont.bytes, userLabel: picFont.family, tracking: (picFont.track || 0) * e.size, family: 'orig', bold: e.bold, forceSub: false, pageH };
      }
      const align = e.align === 'auto' ? (s.isNew ? 'left' : s.autoAlign) : e.align;
      const ref = s.isNew ? s.tpl : s;
      const rawName = ref ? ref.rawName : '';
      const wantW = ref && e.bold === ref.bold ? parseFontName(rawName).weight : (e.bold ? 700 : 400);
      const ukey = keyOfName(rawName, wantW);
      const userBytes = st.userFonts.get(ukey) || null;
      return {
        refFont: ref && !ref.emb && ref.fontRef ? docFont(doc, ref.fontRef) : null,
        text: e.text, size: e.size, base: s.line.base, x0: s.line.x + dx, x1: s.line.x + s.line.w + dx, align, color, emb: ref ? ref.emb : null, rawName,
        userKey: ukey, userBytes, userLabel: userBytes ? 'font file' : '', family: 'orig', bold: e.bold, forceSub: !!ref && e.bold !== ref.bold && !userBytes, pageH,
      };
    };
    const ids = new Map(items.map((it, k) => [it, `w${k}`]));
    const missing = new Set();
    let vec = null;
    if ((pg.rotate || 0) % 360) {
      // a rotated page: find the old words in display coordinates, then write the new ones
      // inside a transform that turns the page's display back into its own orientation
      try {
        const T = vp1.transform;
        const text = pageContentText(PL, doc, lp);
        const olds = items.filter((it) => !it.s.isNew);
        vec = olds.length
          ? planVectorErase(PL, doc, lp, olds.map((it) => ({ id: ids.get(it), x0: it.s.line.x, x1: it.s.line.x + it.s.line.w, y: it.s.line.base, size: it.s.size, text: it.s.line.str })), text, st.stdFont, T)
          : { ok: true, content: null, forms: [], colors: {} };
        if (vec.ok) {
          if (vec.content !== null) setPageContent(PL, doc, lp, vec.content);
          (vec.forms || []).forEach((f) => setFormContent(PL, doc, f.ref, f.stream, f.content));
          const C = mulM([1, 0, 0, -1, 0, vp1.height], invM(T));
          lp.pushOperators(PL.pushGraphicsState(), PL.concatTransformationMatrix(...C));
          for (const it of items) {
            const plan = await planLine(wctx, optsFor(it, it.e.color || vec.colors[ids.get(it)] || [0, 0, 0], vp1.height));
            emitLine(wctx, lp, plan);
            plan.missing.forEach((m) => missing.add(m));
          }
          lp.pushOperators(PL.popGraphicsState());
          return { info: { missing: [...missing].join('') } };
        }
      } catch (err) { vec = { ok: false, reason: err && err.message }; }
    } else {
      try {
        const text = pageContentText(PL, doc, lp);
        const olds = items.filter((it) => !it.s.isNew);
        vec = olds.length
          ? planVectorErase(PL, doc, lp, olds.map((it) => ({ id: ids.get(it), x0: it.s.line.x + view0[0], x1: it.s.line.x + it.s.line.w + view0[0], y: view0[3] - it.s.line.base, size: it.s.size, text: it.s.line.str })), text, st.stdFont)
          : { ok: true, content: null, forms: [], colors: {} };
        if (!vec.ok && vec.reason === 'invisible text over a picture') vec = await swapTextPictures(doc, n, lp, olds, ids, text, view0) || vec;
        if (vec.ok && items.some((it) => it.s.isNew)) {
          const shows = scanShows(PL, doc, lp, text, st.stdFont).filter((h) => h.horiz);
          items.filter((it) => it.s.isNew && it.s.tpl).forEach((it) => {
            const t = it.s.tpl; const y = view0[3] - t.line.base, x = t.line.x + view0[0];
            const near = shows.slice().sort((a, b) => (Math.abs(a.sy - y) * 4 + Math.abs(a.sx - x)) - (Math.abs(b.sy - y) * 4 + Math.abs(b.sx - x)))[0];
            if (near) vec.colors[ids.get(it)] = near.color;
          });
        }
      } catch (err) { vec = { ok: false, reason: err && err.message }; }
    }
    if (vec && vec.ok) {
      if (vec.content !== null) setPageContent(PL, doc, lp, vec.content);
      (vec.forms || []).forEach((f) => setFormContent(PL, doc, f.ref, f.stream, f.content));
      for (const it of items) {
        const plan = await planLine(wctx, optsFor(it, it.e.color || vec.colors[ids.get(it)] || [0, 0, 0], view0[3], view0[0]));
        emitLine(wctx, lp, plan);
        plan.missing.forEach((m) => missing.add(m));
      }
      return { info: { missing: [...missing].join('') } };
    }
    // fallback: re-draw the page as an image with the old words erased
    console.info('[upmypdf] editor image fallback:', vec && vec.reason);
    const SCALE = Math.max(1.5, Math.min(3, Math.sqrt(14e6 / (vp1.width * vp1.height))));
    const vp = pg.getViewport({ scale: SCALE });
    const canvas = document.createElement('canvas'); canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await pg.render({ canvasContext: ctx, viewport: vp }).promise;
    const inkOf = (ref) => { const d = ctx.getImageData(Math.max(0, ref.line.x * SCALE), Math.max(0, (ref.line.base - ref.size) * SCALE), Math.max(1, ref.line.w * SCALE), Math.max(1, ref.size * 1.3 * SCALE)).data; let b = 0, bi = 0; for (let i = 0; i < d.length; i += 4) { const v = 765 - d[i] - d[i + 1] - d[i + 2]; if (v > b) { b = v; bi = i; } } return [d[bi] / 255, d[bi + 1] / 255, d[bi + 2] / 255]; };
    // measure every colour first, then erase (a later erase must not smear an earlier sample)
    const colors = items.map((it) => it.e.color || ((it.s.isNew ? it.s.tpl : it.s) ? inkOf(it.s.isNew ? it.s.tpl : it.s) : [0, 0, 0]));
    items.forEach(({ s }) => { if (!s.isNew) { const px = s.size * SCALE; blendFill(ctx, canvas.width, canvas.height, s.line.x * SCALE - px * 0.04, s.line.base * SCALE - px, s.line.w * SCALE + px * 0.08, px * 1.35, 'auto'); } });
    const png = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const img = png && png.size < 1600000 ? await doc.embedPng(await png.arrayBuffer()) : await doc.embedJpg(await window.appHelpers.canvasToJpeg(canvas, 0.93));
    const outPage = doc.insertPage(n - 1, [vp1.width, vp1.height]);
    doc.removePage(n);
    outPage.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
    for (let k = 0; k < items.length; k++) {
      const plan = await planLine(wctx, optsFor(items[k], colors[k], vp1.height));
      emitLine(wctx, outPage, plan);
      plan.missing.forEach((m) => missing.add(m));
    }
    const changed = new Set(items.map((it) => it.s));
    const keep = (await getSegs(n)).filter((q) => !changed.has(q)).map((q) => ({ text: q.line.str, x: q.line.x, w: q.line.w, base: q.line.base, size: q.line.size }));
    try { await addTextLayer(doc, outPage, vp1.height, keep); } catch (_) { /* optional */ }
    return { info: { raster: true, missing: [...missing].join('') } };
  }
  const writeLine = (doc, n, s, e) => writeLines(doc, n, [{ s, e }]);

  // format bar
  const fmtChange = () => { const s = st.editing; if (!s) return; s.restyle(); };
  $('#pe-fmt-size').addEventListener('input', () => { if (!st.editing) return; st.editing.size = Math.max(2, +$('#pe-fmt-size').value || st.editing.size); fmtChange(); });
  $('#pe-fmt-minus').addEventListener('click', () => { if (!st.editing) return; st.editing.size = Math.max(2, Math.round((st.editing.size - 0.5) * 10) / 10); $('#pe-fmt-size').value = st.editing.size; fmtChange(); st.editing.el.focus(); });
  $('#pe-fmt-plus').addEventListener('click', () => { if (!st.editing) return; st.editing.size = Math.round((st.editing.size + 0.5) * 10) / 10; $('#pe-fmt-size').value = st.editing.size; fmtChange(); st.editing.el.focus(); });
  $('#pe-fmt-bold').addEventListener('click', () => { if (!st.editing) return; st.editing.bold = !st.editing.bold; $('#pe-fmt-bold').classList.toggle('on', st.editing.bold); fmtChange(); st.editing.el.focus(); });
  $('#pe-fmt-color').addEventListener('input', () => { if (!st.editing) return; st.editing.color = $('#pe-fmt-color').value; st.editing.colorTouched = true; fmtChange(); });
  $$('#pe-fmt [data-align]').forEach((b) => b.addEventListener('click', () => { if (!st.editing) return; st.editing.align = st.editing.align === b.dataset.align ? 'auto' : b.dataset.align; $$('#pe-fmt [data-align]').forEach((q) => q.classList.toggle('on', q.dataset.align === st.editing.align)); fmtChange(); st.editing.el.focus(); }));
  $('#pe-fmt-done').addEventListener('click', () => endEdit(true));
  // Desktop Chrome / Edge can hand over the fonts installed on this computer (after the user
  // allows it). Office PCs have Angsana, Cordia, Browallia, Tahoma, Calibri ...: with them,
  // letters the PDF's copy of the font lacks are written in that exact font too.
  if ('queryLocalFonts' in window) $('#pe-fmt-pcfont').hidden = false;
  $('#pe-fmt-pcfont').addEventListener('click', async () => {
    const state = st.editing; if (!state) return;
    const ref = state.s.isNew ? state.s.tpl : state.s;
    if (!ref || !ref.rawName) return;
    try {
      const fam = keyOfName(ref.rawName).split('|')[0];
      const list = await window.queryLocalFonts();
      let added = 0;
      for (const fd of list) {
        if (keyOfName(fd.postscriptName || fd.fullName || '').split('|')[0] !== fam) continue;
        try {
          const bytes = await localFontBytes(fd); // .ttc collections (Angsana, Cordia ...) are unpacked
          const fk = window.fontkit.create(bytes);
          const own = famKey(fk.familyName || '');
          if (!own || (own !== fam && !own.startsWith(fam) && !fam.startsWith(own))) continue;
          const key = keyOfName(fk.postscriptName || fd.postscriptName);
          if (!key.startsWith(fam)) continue;
          st.userFonts.set(key, bytes); idbPut(key, bytes); added++;
        } catch (_) { /* font collections and unreadable faces are skipped */ }
      }
      const name = parseFontName(ref.rawName).family;
      toast(added ? `Using ${name} from this computer for any letters the PDF does not include.` : `${name} is not installed on this computer.`, added ? '' : 'warn');
      if (added && st.faces) st.faces.delete(keyOfName(ref.rawName));
      state.el.focus();
    } catch (_) { toast('Access to installed fonts was not allowed.', 'warn'); }
  });
  $('#pe-fmt-cancel').addEventListener('click', () => endEdit(false));
  // keep focus in the text while using the bar
  $('#pe-fmt').addEventListener('pointerdown', (e) => { if (!e.target.closest('input')) e.preventDefault(); });

  // ---------------------------------------------------------------- pictures
  function imgPointer(e, n, i, img, d, vp) {
    if (st.tool !== 'edit') return;
    e.preventDefault(); e.stopPropagation();
    endEdit(true);
    if (!st.selImg || st.selImg.n !== n || st.selImg.i !== i) { st.selImg = { n, i, img }; redrawAllMarks(); showImgBar(); return; }
    const z = st.zoom; const sx = e.clientX, sy = e.clientY;
    const resizing = e.target.classList.contains('pe-handle');
    const bb = img.bbox; const bw = bb[2] - bb[0], bh = bb[3] - bb[1];
    const edit = {};
    const move = (mv) => {
      const ddx = (mv.clientX - sx) / z, ddy = (mv.clientY - sy) / z;
      if (resizing) { const f = Math.max(0.05, ((bw + ddx) / bw + (bh + ddy) / bh) / 2); edit.scale = f; edit.dx = (bw * (f - 1)) / 2; edit.dy = -(bh * (f - 1)) / 2; edit.dragged = true; }
      else { edit.dx = ddx; edit.dy = -ddy; edit.dragged = Math.abs(ddx) + Math.abs(ddy) > 1; }
      const nb = editedBox(img, edit); const r = vp.convertToViewportRectangle(nb);
      d.style.left = `${Math.min(r[0], r[2])}px`; d.style.top = `${Math.min(r[1], r[3])}px`; d.style.width = `${Math.abs(r[2] - r[0])}px`; d.style.height = `${Math.abs(r[3] - r[1])}px`;
      showImgBar();
    };
    const up = async () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      if (edit.dragged) { delete edit.dragged; await imgEdit(edit); }
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }
  async function imgEdit(e) {
    const sel = st.selImg; if (!sel) return;
    st.selImg = null; hideImgBar();
    await commit('Updating picture…', (doc) => applyImageEdits(PL, doc, { [sel.n]: { [sel.i]: e } }), [sel.n]);
  }
  function showImgBar() {
    const bar = $('#pe-imgbar'); const sel = st.selImg; if (!sel) return;
    const box = $('.pe-imgbox.sel'); if (!box) return;
    const r = box.getBoundingClientRect(); const v = view().getBoundingClientRect();
    bar.classList.add('show');
    bar.style.left = `${Math.max(v.left + 8, Math.min(v.right - bar.offsetWidth - 8, r.left))}px`;
    bar.style.top = `${Math.max(v.top + 8, r.top - bar.offsetHeight - 10)}px`;
  }
  const hideImgBar = () => $('#pe-imgbar').classList.remove('show');
  $('#pe-img-fliph').addEventListener('click', () => imgEdit({ flipH: true }));
  $('#pe-img-flipv').addEventListener('click', () => imgEdit({ flipV: true }));
  $('#pe-img-rotate').addEventListener('click', () => imgEdit({ rot: 90 }));
  $('#pe-img-delete').addEventListener('click', () => imgEdit({ del: true }));
  $('#pe-img-replace').addEventListener('change', async () => {
    const f = $('#pe-img-replace').files[0]; $('#pe-img-replace').value = '';
    if (!f || !st.selImg) return;
    const pic = await pictureBytes(f);
    if (pic) imgEdit({ replace: { ...pic, mode: 'fit' } });
  });
  async function pictureBytes(f) {
    try {
      let bytes = new Uint8Array(await f.arrayBuffer()); let type = /png/i.test(f.type) ? 'png' : 'jpg';
      if (!/jpe?g|png/i.test(f.type)) {
        const bmp = await createImageBitmap(f); const cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height; cv.getContext('2d').drawImage(bmp, 0, 0);
        bytes = new Uint8Array(await (await new Promise((r) => cv.toBlob(r, 'image/png'))).arrayBuffer()); type = 'png';
      }
      return { bytes, type };
    } catch (_) { toast('That file is not a picture this browser can read.', 'error'); return null; }
  }

  // ---------------------------------------------------------------- drawing tools on the page
  // page pixel position -> PDF point (handles rotated pages and offset page boxes)
  const toPdf = async (n, x, y) => { const pg = await st.pdf.getPage(n); return pg.getViewport({ scale: st.zoom }).convertToPdfPoint(x, y); };
  function bindOverlay(n) {
    const p = pageEl(n);
    p.ov.addEventListener('pointerdown', async (e) => {
      if (e.button > 0) return;
      const r = p.ov.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const tool = st.tool;
      if (tool === 'edit') { endEdit(true); if (st.selImg) { st.selImg = null; hideImgBar(); redrawAllMarks(); } return; }
      if (tool === 'text') { e.preventDefault(); if (!st.segs[n]) await getSegs(n); beginEdit(n, null, [x / st.zoom, y / st.zoom]); return; }
      if (tool === 'place' && st.pendingImage) { e.preventDefault(); await placePicture(n, x, y); return; }
      if (!['highlight', 'draw', 'box', 'whiteout', 'strike'].includes(tool)) return;
      e.preventDefault();
      p.ov.setPointerCapture(e.pointerId);
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg'); svg.setAttribute('class', 'pe-sketch'); svg.setAttribute('width', r.width); svg.setAttribute('height', r.height);
      const shape = document.createElementNS(svgNS, tool === 'draw' ? 'polyline' : 'rect');
      const col = st.color;
      if (tool === 'draw') { shape.setAttribute('fill', 'none'); shape.setAttribute('stroke', col); shape.setAttribute('stroke-width', st.width * st.zoom); shape.setAttribute('stroke-linecap', 'round'); shape.setAttribute('stroke-linejoin', 'round'); }
      else if (tool === 'highlight') { shape.setAttribute('fill', '#facc15'); shape.setAttribute('fill-opacity', '0.4'); }
      else if (tool === 'whiteout') { shape.setAttribute('fill', '#ffffff'); shape.setAttribute('stroke', '#94a3b8'); shape.setAttribute('stroke-dasharray', '4 3'); }
      else { shape.setAttribute('fill', 'none'); shape.setAttribute('stroke', col); shape.setAttribute('stroke-width', st.width * st.zoom); }
      svg.appendChild(shape); p.ov.appendChild(svg);
      const pts = [[x, y]];
      let x1 = x, y1 = y;
      const upd = () => {
        if (tool === 'draw') shape.setAttribute('points', pts.map((q) => q.join(',')).join(' '));
        else { shape.setAttribute('x', Math.min(x, x1)); shape.setAttribute('y', Math.min(y, y1)); shape.setAttribute('width', Math.abs(x1 - x)); shape.setAttribute('height', Math.abs(y1 - y)); }
      };
      upd();
      const move = (mv) => { x1 = mv.clientX - r.left; y1 = mv.clientY - r.top; if (tool === 'draw') pts.push([x1, y1]); upd(); };
      const up = async () => {
        p.ov.removeEventListener('pointermove', move); p.ov.removeEventListener('pointerup', up);
        if (tool !== 'draw' && (Math.abs(x1 - x) < 3 || Math.abs(y1 - y) < 3)) { svg.remove(); return; }
        if (tool === 'draw' && pts.length < 2) { svg.remove(); return; }
        const pdfPts = [];
        for (const q of (tool === 'draw' ? pts : [[x, y], [x1, y1]])) pdfPts.push(await toPdf(n, q[0], q[1]));
        const c = hexToRgb(col);
        await commit('Drawing…', (doc) => {
          const page = doc.getPage(n - 1);
          if (tool === 'draw') {
            const { pushGraphicsState, popGraphicsState, setStrokingRgbColor, setLineWidth, setLineCap, setLineJoin, moveTo, lineTo, stroke, LineCapStyle, LineJoinStyle } = PL;
            const ops = [pushGraphicsState(), setStrokingRgbColor(c[0], c[1], c[2]), setLineWidth(st.width), setLineCap(LineCapStyle.Round), setLineJoin(LineJoinStyle.Round), moveTo(pdfPts[0][0], pdfPts[0][1])];
            pdfPts.slice(1).forEach((q) => ops.push(lineTo(q[0], q[1])));
            ops.push(stroke(), popGraphicsState());
            page.pushOperators(...ops);
          } else {
            const [a, b] = pdfPts;
            const box = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), width: Math.abs(b[0] - a[0]), height: Math.abs(b[1] - a[1]) };
            if (tool === 'highlight') page.drawRectangle({ ...box, color: rgb(1, 0.85, 0.1), opacity: 0.4, blendMode: BlendMode.Multiply });
            else if (tool === 'whiteout') page.drawRectangle({ ...box, color: rgb(1, 1, 1) });
            else page.drawRectangle({ ...box, borderColor: rgb(c[0], c[1], c[2]), borderWidth: st.width });
          }
        }, [n]);
        svg.remove();
      };
      p.ov.addEventListener('pointermove', move); p.ov.addEventListener('pointerup', up);
    });
  }

  async function placePicture(n, x, y) {
    const pic = st.pendingImage; st.pendingImage = null;
    const [px, py] = await toPdf(n, x, y);
    await commit('Placing…', async (doc) => {
      const img = pic.type === 'png' ? await doc.embedPng(pic.bytes) : await doc.embedJpg(pic.bytes);
      const w = pic.width || Math.min(220, img.width), h = (img.height / img.width) * w;
      doc.getPage(n - 1).drawImage(img, { x: px - w / 2, y: py - h / 2, width: w, height: h });
    }, [n]);
    setTool('edit');
    toast('Placed. Click it to move or resize it.');
  }

  // ---------------------------------------------------------------- signature
  const sig = { pad: null, drawing: false, has: false };
  function openSign() {
    if (!st.bytes) return;
    $('#pe-sign').classList.add('show');
    const cv = $('#pe-sign-pad'); const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height); sig.has = false; $('#pe-sign-type').value = '';
  }
  (() => {
    const cv = $('#pe-sign-pad'); const ctx = cv.getContext('2d');
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * (cv.width / r.width), (e.clientY - r.top) * (cv.height / r.height)]; };
    cv.addEventListener('pointerdown', (e) => { sig.drawing = true; cv.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.moveTo(...pos(e)); ctx.lineWidth = 3.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = $('#pe-sign-color').value; });
    cv.addEventListener('pointermove', (e) => { if (!sig.drawing) return; ctx.lineTo(...pos(e)); ctx.stroke(); sig.has = true; });
    cv.addEventListener('pointerup', () => { sig.drawing = false; });
    $('#pe-sign-clear').addEventListener('click', () => { ctx.clearRect(0, 0, cv.width, cv.height); sig.has = false; $('#pe-sign-type').value = ''; });
    $('#pe-sign-type').addEventListener('input', () => {
      ctx.clearRect(0, 0, cv.width, cv.height);
      const t = $('#pe-sign-type').value; sig.has = !!t.trim();
      ctx.fillStyle = $('#pe-sign-color').value; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
      ctx.font = `64px "Segoe Script","Brush Script MT","Lucida Handwriting",cursive`;
      ctx.fillText(t, cv.width / 2, cv.height / 2, cv.width - 20);
    });
    $('#pe-sign-cancel').addEventListener('click', () => $('#pe-sign').classList.remove('show'));
    $('#pe-sign-ok').addEventListener('click', async () => {
      if (!sig.has) { toast('Draw or type your signature first.', 'error'); return; }
      // trim the empty margin so the signature sits where you click
      const d = ctx.getImageData(0, 0, cv.width, cv.height).data; let x0 = cv.width, y0 = cv.height, x1 = 0, y1 = 0;
      for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) if (d[(y * cv.width + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      const t = document.createElement('canvas'); t.width = Math.max(1, x1 - x0 + 8); t.height = Math.max(1, y1 - y0 + 8);
      t.getContext('2d').drawImage(cv, x0 - 4, y0 - 4, t.width, t.height, 0, 0, t.width, t.height);
      const bytes = new Uint8Array(await (await new Promise((r) => t.toBlob(r, 'image/png'))).arrayBuffer());
      st.pendingImage = { bytes, type: 'png', width: 150 };
      $('#pe-sign').classList.remove('show');
      setTool('place');
      toast('Click on the page where the signature should go.');
    });
  })();

  // ---------------------------------------------------------------- tools
  function setTool(t) {
    if (t !== st.tool) endEdit(true);
    st.tool = t;
    if (t !== 'edit') { st.selImg = null; hideImgBar(); }
    $$('#pe-strip [data-pt]').forEach((b) => b.classList.toggle('on', b.dataset.pt === t || (t === 'place' && b.dataset.pt === 'sign')));
    root.dataset.pt = t;
    $('#pe-toolopts').classList.toggle('show', ['draw', 'box'].includes(t));
    redrawAllMarks();
    const hint = { edit: 'Click text to edit it in place, or a picture to move it.', text: 'Click anywhere on the page to add text.', highlight: 'Drag over the text to highlight it.', draw: 'Draw on the page.', box: 'Drag to draw a box.', whiteout: 'Drag over anything to cover it with white.', place: 'Click on the page to place it.' }[t];
    if (hint && st.bytes) { $('#pe-hint').textContent = hint; clearTimeout(setTool.t); setTool.t = setTimeout(() => { $('#pe-hint').textContent = ''; }, 4500); }
  }
  $$('#pe-strip [data-pt]').forEach((b) => b.addEventListener('click', () => {
    if (!st.bytes) { openPicker(); return; }
    const t = b.dataset.pt;
    if (t === 'sign') { openSign(); return; }
    if (t === 'image') { $('#pe-insert-img').click(); return; }
    setTool(t);
  }));
  $('#pe-insert-img').addEventListener('change', async () => {
    const f = $('#pe-insert-img').files[0]; $('#pe-insert-img').value = '';
    if (!f) return;
    const pic = await pictureBytes(f); if (!pic) return;
    st.pendingImage = pic; setTool('place'); toast('Click on the page where the picture should go.');
  });
  $('#pe-color').addEventListener('input', () => { st.color = $('#pe-color').value; });
  $('#pe-width').addEventListener('input', () => { st.width = +$('#pe-width').value || 2; });

  // ---------------------------------------------------------------- pages panel
  async function renderThumbs() {
    const box = $('#pe-thumbs'); box.textContent = '';
    if (!st.pdf) return;
    for (let n = 1; n <= st.pdf.numPages; n++) {
      const t = document.createElement('div'); t.className = 'pe-thumb'; t.dataset.n = n; t.draggable = true;
      const cv = document.createElement('canvas'); t.appendChild(cv);
      const lab = document.createElement('div'); lab.className = 'pe-thumb-n'; lab.textContent = n; t.appendChild(lab);
      const bar = document.createElement('div'); bar.className = 'pe-thumb-bar';
      const mk = (txt, title, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt; b.title = title; b.setAttribute('aria-label', title); b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); return b; };
      bar.append(
        mk('⟳', 'Rotate page', () => commit('Rotating…', (doc) => { const p = doc.getPage(n - 1); p.setRotation(degrees((p.getRotation().angle + 90) % 360)); }, 'all')),
        mk('⧉', 'Duplicate page', () => commit('Duplicating…', async (doc) => { const [c] = await doc.copyPages(doc, [n - 1]); doc.insertPage(n, c); }, 'all')),
        mk('✕', 'Delete page', () => { if (st.pdf.numPages < 2) { toast('A PDF needs at least one page.', 'error'); return; } commit('Deleting…', (doc) => { doc.removePage(n - 1); }, 'all'); }),
      );
      t.appendChild(bar);
      t.addEventListener('click', () => goPage(n));
      box.appendChild(t);
    }
    markThumb();
    // draw the thumbnails after the list is in place
    for (let n = 1; n <= st.pdf.numPages; n++) {
      const t = box.children[n - 1]; if (!t) break;
      const pg = await st.pdf.getPage(n);
      const vp = pg.getViewport({ scale: 140 / pg.getViewport({ scale: 1 }).width });
      const cv = t.querySelector('canvas'); cv.width = vp.width; cv.height = vp.height;
      await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
    }
  }
  const markThumb = () => $$('.pe-thumb').forEach((t) => t.classList.toggle('on', +t.dataset.n === st.cur));
  (() => { // drag to reorder pages
    const box = $('#pe-thumbs'); let from = null;
    box.addEventListener('dragstart', (e) => { const t = e.target.closest('.pe-thumb'); if (t) { from = +t.dataset.n; t.classList.add('drag'); } });
    box.addEventListener('dragover', (e) => { e.preventDefault(); });
    box.addEventListener('drop', async (e) => {
      e.preventDefault();
      const t = e.target.closest('.pe-thumb'); if (!t || from === null) return;
      const to = +t.dataset.n; const f = from; from = null;
      if (to === f) { renderThumbs(); return; }
      await commit('Moving page…', async (doc) => {
        const order = [...Array(doc.getPageCount()).keys()];
        const [m] = order.splice(f - 1, 1); order.splice(to - 1, 0, m);
        const out = await PDFDocument.create();
        (await out.copyPages(doc, order)).forEach((p) => out.addPage(p));
        return out;
      }, 'all');
      goPage(to);
    });
    box.addEventListener('dragend', () => { $$('.pe-thumb.drag').forEach((q) => q.classList.remove('drag')); });
  })();
  $('#pe-addblank').addEventListener('click', () => {
    if (!st.bytes) return;
    const at = st.cur;
    commit('Adding a page…', (doc) => { const ref = doc.getPage(at - 1).getSize(); doc.insertPage(at, [ref.width, ref.height]); }, 'all').then(() => goPage(at + 1));
  });
  $('#pe-addfile').addEventListener('change', async () => {
    const files = [...$('#pe-addfile').files]; $('#pe-addfile').value = '';
    if (!files.length || !st.bytes) return;
    const at = st.cur;
    await commit('Inserting pages…', async (doc) => {
      let pos = at;
      for (const f of files) {
        if (/pdf/i.test(f.type) || /\.pdf$/i.test(f.name)) {
          const src = await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: false });
          const pages = await doc.copyPages(src, src.getPageIndices());
          pages.forEach((p) => doc.insertPage(pos++, p));
        } else {
          const pic = await pictureBytes(f); if (!pic) continue;
          const img = pic.type === 'png' ? await doc.embedPng(pic.bytes) : await doc.embedJpg(pic.bytes);
          const w = 595, h = (img.height / img.width) * 595;
          const p = doc.insertPage(pos++, [w, h]); p.drawImage(img, { x: 0, y: 0, width: w, height: h });
        }
      }
    }, 'all');
    goPage(at + 1);
  });

  // ---------------------------------------------------------------- left panel tabs + all tools
  const showPanel = (name) => {
    $$('.pe-tab').forEach((b) => b.classList.toggle('on', b.dataset.panel === name));
    $$('.pe-panel').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== name));
    root.classList.remove('left-closed');
  };
  $$('.pe-tab').forEach((b) => b.addEventListener('click', () => showPanel(b.dataset.panel)));
  $('#pe-left-close').addEventListener('click', () => root.classList.add('left-closed'));
  $('#pe-left-open').addEventListener('click', () => root.classList.toggle('left-closed'));
  $('#pe-rail-pages').addEventListener('click', () => showPanel('pages'));
  $$('[data-act]').forEach((b) => b.addEventListener('click', () => {
    const a = b.dataset.act;
    if (a === 'recent') { openRecentDlg(); return; }
    if (!st.bytes && a !== 'open') { openPicker(); return; }
    if (a === 'open') openPicker();
    else if (a === 'pages') showPanel('pages');
    else if (a === 'sign') openSign();
    else if (a === 'find') openFind();
    else setTool(a);
    if (window.innerWidth < 900) root.classList.add('left-closed');
  }));
  // ---------------------------------------------------------------- more tools (side sheet)
  const { feedTool, onResult, hideResult } = window.appHelpers;
  const more = $('#pe-moretools');
  const sheetTools = new Map();
  MORE_TOOLS.forEach((g) => {
    const items = g.items.filter(([key]) => document.getElementById(`panel-${key}`));
    if (!items.length) return;
    const h = document.createElement('div'); h.className = 'pe-moregrp'; h.textContent = g.group; more.appendChild(h);
    items.forEach(([key, icon, label, mode]) => {
      const t = { key, icon, label, mode: mode || 'apply' };
      sheetTools.set(key, t);
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pe-toolitem'; b.dataset.sheet = key;
      b.innerHTML = '<span class="pe-emo"></span><span></span>';
      b.firstChild.textContent = icon; b.lastChild.textContent = label;
      b.addEventListener('click', () => openSheet(key));
      more.appendChild(b);
    });
  });
  const docFile = () => new File([st.bytes], st.name.replace(/\.pdf$/i, '') + '.pdf', { type: 'application/pdf' });
  function closeSheet() {
    const t = st.sheet; if (!t) return;
    const panel = document.getElementById(`panel-${t.key}`);
    if (panel) { panel.classList.add('hidden'); $('#pe-panels').appendChild(panel); }
    $('#pe-sheet').classList.toggle('show', false);
    root.classList.toggle('sheet-open', false); window.dispatchEvent(new Event('resize'));
    $$('[data-sheet]').forEach((b) => b.classList.toggle('on', false));
    st.sheet = null;
  }
  async function openSheet(key) {
    const t = sheetTools.get(key); if (!t) return;
    if (!st.bytes) { openPicker(); return; }
    await endEdit(true);
    await queue; // pending edits are in the document first
    closeSheet();
    closeFind();
    const panel = document.getElementById(`panel-${key}`);
    $('#pe-sheet-body').appendChild(panel);
    panel.classList.toggle('hidden', false);
    hideResult(key);
    $('#pe-sheet-ico').textContent = t.icon;
    $('#pe-sheet-title').textContent = t.label;
    $('#pe-sheet-note').textContent = t.mode === 'apply'
      ? 'Works on the open document. The result appears on your pages (Undo takes it back).'
      : 'Makes a separate file from the open document; your document stays open here.';
    $('#pe-sheet').classList.add('show');
    root.classList.add('sheet-open'); window.dispatchEvent(new Event('resize'));
    $$('[data-sheet]').forEach((b) => b.classList.toggle('on', b.dataset.sheet === key));
    st.sheet = t;
    if (window.innerWidth < 900) root.classList.add('left-closed');
    try { await feedTool(key, docFile()); } catch (err) { toast(`❌ ${err.message || err}`, 'error'); }
    $('#pe-sheet-body').scrollTop = 0;
  }
  $('#pe-sheet-close').addEventListener('click', closeSheet);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && st.sheet && !st.editing) closeSheet(); });
  onResult(async (tool, blob) => {
    const t = st.sheet;
    if (!t || t.key !== tool || t.mode !== 'apply' || blob.type !== 'application/pdf') return;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    closeSheet();
    hideResult(tool);
    await enqueue(`${t.label}…`, async () => {
      const before = st.bytes;
      try {
        await loadBytes(bytes, 'all');
        st.undo.push(before); if (st.undo.length > 40) st.undo.shift();
        st.redo = [];
        updateUndo();
        toast(`${t.icon} ${t.label} applied. Undo takes it back.`);
      } catch (err) { await loadBytes(before, 'all'); toast(`❌ ${err.message || err}`, 'error'); }
    });
  });

  // ---------------------------------------------------------------- find & replace
  // Finds a word or phrase on every page and highlights it; Replace all rewrites each line
  // that holds it, in that line's own font, size, colour and alignment.
  st.hits = [];
  const findNorm = (t, cs) => (cs ? t : t.toLowerCase()).replace(/ํา/g, 'ำ');
  async function findAll() {
    const q = $('#pe-find-q').value; const cs = $('#pe-find-case').checked;
    st.hits = [];
    clearHits();
    if (!q.trim() || !st.pdf) { $('#pe-find-msg').textContent = ''; return []; }
    $('#pe-find-msg').textContent = 'Searching…';
    const needle = findNorm(q, cs);
    for (let n = 1; n <= st.pdf.numPages; n++) {
      const segs = await getSegs(n);
      for (const s of segs) {
        const hay = findNorm(s.text, cs);
        let i = hay.indexOf(needle); let count = 0;
        while (i >= 0) { count++; i = hay.indexOf(needle, i + Math.max(1, needle.length)); }
        if (count) st.hits.push({ n, s, count });
      }
    }
    const total = st.hits.reduce((a, h) => a + h.count, 0);
    const pages = new Set(st.hits.map((h) => h.n)).size;
    $('#pe-find-msg').textContent = total ? `${total} match${total > 1 ? 'es' : ''} on ${pages} page${pages > 1 ? 's' : ''}` : 'No matches. Scanned pages need OCR first.';
    $('#pe-find-all').disabled = !total;
    st.pages.forEach((p) => { if (p.rendered) drawHits(p.n); });
    if (st.hits.length) goPage(st.hits[0].n);
    return st.hits;
  }
  function clearHits() { $$('.pe-hit').forEach((d) => d.remove()); }
  function drawHits(n) {
    const p = pageEl(n); if (!p) return;
    $$('.pe-hit', p.ov).forEach((d) => d.remove());
    const z = st.zoom;
    st.hits.filter((h) => h.n === n).forEach(({ s }) => {
      const d = document.createElement('div'); d.className = 'pe-hit';
      d.style.cssText = `left:${(s.line.x - 1) * z}px;top:${(s.line.base - s.size * 0.95) * z}px;width:${(s.line.w + 2) * z}px;height:${s.size * 1.25 * z}px`;
      p.ov.appendChild(d);
    });
  }
  const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  async function replaceAll() {
    const q = $('#pe-find-q').value; const r = $('#pe-find-r').value; const cs = $('#pe-find-case').checked;
    if (!q.trim()) return;
    endEdit(true);
    await queue; // work from the latest version of the document
    const hits = await findAll();
    if (!hits.length) return;
    const re = new RegExp(escRe(q).replace(/ำ/g, '(?:ำ|ํา)'), cs ? 'g' : 'gi');
    const byPage = new Map();
    hits.forEach(({ n, s }) => {
      const text = s.text.replace(/ํา/g, 'ำ').replace(re, r);
      if (!byPage.has(n)) byPage.set(n, []);
      byPage.get(n).push({ s, e: { text, size: s.size, bold: s.bold, align: 'auto', color: null } });
    });
    const total = hits.reduce((a, h) => a + h.count, 0);
    let raster = false; const miss = new Set();
    const ok = await commit(`Replacing ${total}…`, async (doc) => {
      for (const [n, items] of byPage) {
        const res = await writeLines(doc, n, items);
        if (res.info.raster) raster = true;
        [...(res.info.missing || '')].forEach((c) => miss.add(c));
      }
    }, [...byPage.keys()]);
    st.hits = []; clearHits();
    if (ok) {
      $('#pe-find-msg').textContent = `Replaced ${total} match${total > 1 ? 'es' : ''}.`;
      toast(`Replaced ${total} match${total > 1 ? 'es' : ''}${raster ? ' (a page had to be re-drawn as an image)' : ''}${miss.size ? `; ${[...miss].join('')} not in this PDF's font, closest match used` : ''}.`, raster || miss.size ? 'warn' : '');
    }
    $('#pe-find-all').disabled = true;
  }
  const openFind = () => { if (!st.bytes) return; $('#pe-find').classList.add('show'); $('#pe-find-q').focus(); $('#pe-find-q').select(); };
  const closeFind = () => { $('#pe-find').classList.remove('show'); st.hits = []; clearHits(); };
  $('#pe-findbtn').addEventListener('click', () => ($('#pe-find').classList.contains('show') ? closeFind() : openFind()));
  $('#pe-find-close').addEventListener('click', closeFind);
  $('#pe-find-go').addEventListener('click', findAll);
  $('#pe-find-all').addEventListener('click', replaceAll);
  $('#pe-find-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); findAll(); } else if (e.key === 'Escape') closeFind(); });
  $('#pe-find-r').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); replaceAll(); } else if (e.key === 'Escape') closeFind(); });
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && st.bytes) { e.preventDefault(); openFind(); } });

  // ---------------------------------------------------------------- top bar + rail
  $('#pe-undo').addEventListener('click', undo);
  $('#pe-redo').addEventListener('click', redo);
  $('#pe-download').addEventListener('click', async () => {
    await endEdit(true); await queue;
    if (!st.bytes) return;
    downloadBytes(`${baseName(st.name)}_edited.pdf`);
    // without a file on disk to save into, the download is the saved copy
    if (!st.handle) { st.savedBytes = st.bytes; updateUndo(); }
    toast(`Downloaded a copy (${fmtBytes(st.bytes.length)}).`);
  });
  $('#pe-zoomin').addEventListener('click', () => setZoom(st.zoom * 1.2));
  $('#pe-zoomout').addEventListener('click', () => setZoom(st.zoom / 1.2));
  $('#pe-fit').addEventListener('click', async () => setZoom(await fitZoom(), true));
  $('#pe-prev').addEventListener('click', () => goPage(st.cur - 1));
  $('#pe-next').addEventListener('click', () => goPage(st.cur + 1));
  $('#pe-pagenum').addEventListener('change', () => goPage(+$('#pe-pagenum').value || 1));
  $('#pe-rotate').addEventListener('click', () => { if (!st.bytes) return; const n = st.cur; commit('Rotating…', (doc) => { const p = doc.getPage(n - 1); p.setRotation(degrees((p.getRotation().angle + 90) % 360)); }, 'all').then(() => goPage(n, false)); });
  let rz = null;
  window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(async () => { if (st.pdf && st.fit) setZoom(await fitZoom(), true); }, 250); });
  view().addEventListener('scroll', () => { if (st.editing) showFmt(st.editing); if (st.selImg) showImgBar(); }, { passive: true });

  // keyboard: undo/redo, escape, delete picture
  document.addEventListener('keydown', (e) => {
    if (!st.bytes) return;
    const inField = e.target.closest && e.target.closest('input,textarea,[contenteditable="true"]');
    if ((e.ctrlKey || e.metaKey) && !inField && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if ((e.ctrlKey || e.metaKey) && !inField && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (e.shiftKey) $('#pe-download').click(); else save(); }
    else if (e.key === 'Escape' && !inField) { st.pendingImage = null; setTool('edit'); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && !inField && st.selImg) { e.preventDefault(); imgEdit({ del: true }); }
  });
  window.addEventListener('beforeunload', (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } });

  // ---------------------------------------------------------------- save, print, recent files
  // Save writes back to the file on disk when the browser gave us a handle to it (opened with
  // the Open button, dropped, or opened from Windows with "Open with"); otherwise it asks where
  // to save once, and Ctrl+S saves there from then on. Browsers without file access download.
  const PDF_TYPES = [{ description: 'PDF document', accept: { 'application/pdf': ['.pdf'] } }];
  async function writeTo(h) {
    if (h.queryPermission && (await h.queryPermission({ mode: 'readwrite' })) !== 'granted'
      && (await h.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('permission to save to this file was not given');
    const w = await h.createWritable();
    await w.write(st.bytes); await w.close();
  }
  function downloadBytes(name) {
    const blob = new Blob([st.bytes], { type: 'application/pdf' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  async function save(as = false) {
    await endEdit(true); await queue;
    if (!st.bytes) return;
    try {
      if (st.handle && !as) await writeTo(st.handle);
      else if (window.showSaveFilePicker) {
        const h = await window.showSaveFilePicker({ suggestedName: `${baseName(st.name)}.pdf`, types: PDF_TYPES });
        await writeTo(h);
        const hadFile = !!st.handle; // a copy kept only in the browser becomes this file; another file on disk keeps its own entry
        st.handle = h; st.name = h.name || st.name; $('#pe-docname').textContent = st.name;
        if (hadFile) st.recentId = await findRecentId(st.name, h, st.bytes.length);
      } else { downloadBytes(`${baseName(st.name)}.pdf`); }
      st.savedBytes = st.bytes; updateUndo(); rememberRecent();
      toast(st.handle ? `Saved “${st.name}”.` : `Downloaded “${baseName(st.name)}.pdf” (${fmtBytes(st.bytes.length)}).`);
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      toast(`❌ Could not save: ${err.message || err}. Use Download to keep a copy.`, 'error');
    }
  }
  // Print through the browser's own PDF viewer (page range, copies, printer), in a hidden frame
  async function printDoc() {
    await endEdit(true); await queue;
    if (!st.bytes) return;
    const url = URL.createObjectURL(new Blob([st.bytes], { type: 'application/pdf' }));
    setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
    if (navigator.pdfViewerEnabled === false) { window.open(url, '_blank'); toast('Opened the PDF in a new tab: print it from there.'); return; }
    const old = document.getElementById('pe-printframe'); if (old) old.remove();
    const fr = document.createElement('iframe');
    fr.id = 'pe-printframe'; fr.title = 'Print'; fr.setAttribute('aria-hidden', 'true');
    fr.style.cssText = 'position:fixed;right:0;bottom:0;width:2px;height:2px;border:0;opacity:0;pointer-events:none;';
    fr.addEventListener('load', () => setTimeout(() => {
      try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (_) { window.open(url, '_blank'); toast('Opened the PDF in a new tab: print it from there.'); }
    }, 400));
    fr.src = url; document.body.appendChild(fr);
    busy(true, 'Preparing to print…'); setTimeout(() => busy(false), 1200);
  }
  // Open: the file picker that hands over a file handle (so Save can write back), else the old input
  async function openPicker() {
    if (!window.showOpenFilePicker) { $('#pe-file').click(); return; }
    try {
      const [h] = await window.showOpenFilePicker({ types: PDF_TYPES, multiple: false });
      if (h) openFile(await h.getFile(), h);
    } catch (err) { if (err && err.name !== 'AbortError') $('#pe-file').click(); }
  }
  // recent files: a small picture of page 1, the name, when, and the document (or its handle)
  async function thumbOf() {
    try {
      const pg = await st.pdf.getPage(1); const vp = pg.getViewport({ scale: 68 / pg.getViewport({ scale: 1 }).width });
      const cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
      await pg.render({ canvasContext: ctx, viewport: vp }).promise;
      return cv.toDataURL('image/jpeg', 0.7);
    } catch (_) { return ''; }
  }
  async function rememberRecent() {
    if (!st.bytes || !st.recentId || !recentEnabled()) return;
    if (!st.thumbFor || st.thumbFor !== st.recentId) { st.thumb = await thumbOf(); st.thumbFor = st.recentId; }
    await putRecent({ id: st.recentId, name: st.name, bytes: st.bytes, handle: st.handle, thumb: st.thumb, pages: st.pdf ? st.pdf.numPages : 0, unsaved: isDirty() });
  }
  let remT = null;
  const rememberSoon = () => { clearTimeout(remT); remT = setTimeout(rememberRecent, 1500); };
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`; const h = Math.round(m / 60); if (h < 24) return `${h} h ago`; return new Date(t).toLocaleDateString(); };
  async function openRecent(id) {
    const it = await getRecent(id); if (!it) { toast('That file is no longer in the list.', 'warn'); renderRecent(); return; }
    try {
      if (it.handle) {
        if (it.handle.queryPermission && (await it.handle.queryPermission({ mode: 'read' })) !== 'granted'
          && (await it.handle.requestPermission({ mode: 'read' })) !== 'granted') { toast('Permission to open that file was not given.', 'warn'); return; }
        await openFile(await it.handle.getFile(), it.handle, id);
      } else if (it.bytes) {
        await openFile(new File([it.bytes], it.name, { type: 'application/pdf' }), null, id);
        if (it.unsaved) toast('Reopened with your last changes. Save or Download to keep them as a file.', 'warn');
      }
      closeRecentDlg();
    } catch (err) {
      toast(`Could not open “${it.name}”: ${err && err.name === 'NotFoundError' ? 'the file was moved or deleted' : (err.message || err)}.`, 'error');
    }
  }
  async function renderRecent() {
    const on = recentEnabled();
    $$('.pe-recent-on').forEach((c) => { c.checked = on; });
    const items = on ? await listRecent() : [];
    $$('.pe-recentlist').forEach((list) => {
      list.textContent = '';
      items.forEach((it) => {
        const row = document.createElement('div'); row.className = 'pe-recentitem'; row.tabIndex = 0; row.setAttribute('role', 'button');
        const th = it.thumb ? Object.assign(document.createElement('img'), { src: it.thumb, alt: '' }) : Object.assign(document.createElement('span'), { className: 'pe-rthumb' });
        const txt = document.createElement('div'); txt.style.minWidth = '0';
        const nm = document.createElement('div'); nm.className = 'pe-rname'; nm.textContent = it.name;
        const meta = document.createElement('div'); meta.className = 'pe-rmeta';
        meta.textContent = `${ago(it.when)} · ${it.pages ? `${it.pages} page${it.pages > 1 ? 's' : ''} · ` : ''}${fmtBytes(it.size)}${it.handle ? '' : it.unsaved ? ' · edited, not saved as a file' : ' · copy kept in this browser'}`;
        txt.append(nm, meta);
        const x = document.createElement('button'); x.type = 'button'; x.className = 'pe-rx'; x.title = 'Remove from the list'; x.setAttribute('aria-label', `Remove ${it.name} from the list`); x.textContent = '✕';
        x.addEventListener('click', async (e) => { e.stopPropagation(); await removeRecent(it.id); renderRecent(); });
        row.append(th, txt, x);
        row.addEventListener('click', (e) => { e.stopPropagation(); openRecent(it.id); });
        row.addEventListener('keydown', (e) => { if (e.key === 'Enter') openRecent(it.id); });
        list.appendChild(row);
      });
    });
    $('#pe-recent').classList.toggle('hidden', !items.length);
    $('#pe-recentdlg-empty').classList.toggle('hidden', !!items.length);
    return items;
  }
  const openRecentDlg = () => { renderRecent(); $('#pe-recentdlg').classList.add('show'); };
  const closeRecentDlg = () => $('#pe-recentdlg').classList.remove('show');
  $$('.pe-recent-clear').forEach((b) => b.addEventListener('click', async (e) => { e.stopPropagation(); if (!window.confirm('Remove every file from the recent list on this device?')) return; await clearRecent(); renderRecent(); }));
  $$('.pe-recent-on').forEach((c) => c.addEventListener('change', async (e) => {
    e.stopPropagation(); setRecentEnabled(c.checked);
    if (!c.checked) { await clearRecent(); toast('Recent files are off. The list was cleared.'); } else rememberRecent();
    renderRecent();
  }));
  $$('.pe-recentopt').forEach((l) => l.addEventListener('click', (e) => e.stopPropagation()));
  $('#pe-recentdlg-close').addEventListener('click', closeRecentDlg);
  $('#pe-recentdlg-open').addEventListener('click', () => { closeRecentDlg(); openPicker(); });
  renderRecent();

  // keyboard shortcuts list
  const openKeys = () => $('#pe-keysdlg').classList.add('show');
  $('#pe-keys').addEventListener('click', openKeys);
  $('#pe-keys-close').addEventListener('click', () => $('#pe-keysdlg').classList.remove('show'));
  $$('.pe-modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) m.classList.remove('show'); }));
  $('#pe-save').addEventListener('click', () => save());
  $('#pe-print').addEventListener('click', printDoc);
  $('#pe-openbtn').addEventListener('click', (e) => { if (window.showOpenFilePicker && e.target !== $('#pe-file')) { e.preventDefault(); openPicker(); } });

  const TOOL_KEYS = { e: 'edit', t: 'text', h: 'highlight', d: 'draw', b: 'box', w: 'whiteout' };
  document.addEventListener('keydown', (e) => {
    const inField = e.target.closest && e.target.closest('input,textarea,select,[contenteditable="true"]');
    const mod = e.ctrlKey || e.metaKey; const k = e.key;
    if (e.key === 'Escape') $$('.pe-modal.show').forEach((m) => m.classList.remove('show'));
    if (mod && !e.shiftKey && k.toLowerCase() === 'o') { e.preventDefault(); openPicker(); return; }
    if (!inField && !mod && k === '?') { e.preventDefault(); openKeys(); return; }
    if (!st.bytes) return;
    if (mod && k.toLowerCase() === 'p') { e.preventDefault(); printDoc(); }
    else if (mod && (k === '=' || k === '+')) { e.preventDefault(); setZoom(st.zoom * 1.2); }
    else if (mod && k === '-') { e.preventDefault(); setZoom(st.zoom / 1.2); }
    else if (mod && k === '0') { e.preventDefault(); fitZoom().then((z) => setZoom(z, true)); }
    else if (inField || mod || e.altKey || $('.pe-modal.show') || $('#pe-sign').classList.contains('show')) return;
    else if (k === 'PageDown') { e.preventDefault(); goPage(st.cur + 1); }
    else if (k === 'PageUp') { e.preventDefault(); goPage(st.cur - 1); }
    else if (k === 'Home') { e.preventDefault(); goPage(1); }
    else if (k === 'End') { e.preventDefault(); goPage(st.pdf.numPages); }
    else if (TOOL_KEYS[k.toLowerCase()] && !e.shiftKey) { e.preventDefault(); setTool(TOOL_KEYS[k.toLowerCase()]); }
  });
  // Ctrl + mouse wheel zooms the document (not the whole page)
  let wheelZ = null, wheelT = null;
  view().addEventListener('wheel', (e) => {
    if (!e.ctrlKey || !st.bytes) return;
    e.preventDefault();
    wheelZ = (wheelZ || st.zoom) * (e.deltaY < 0 ? 1.1 : 1 / 1.1);
    $('#pe-zoomval').textContent = `${Math.round(Math.max(0.3, Math.min(4, wheelZ)) * 100)}%`;
    clearTimeout(wheelT); wheelT = setTimeout(() => { const z = wheelZ; wheelZ = null; setZoom(z); }, 140);
  }, { passive: false });

  // opened from Windows ("Open with" / double-click when the app is installed)
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(async (params) => {
      const h = params && params.files && params.files[0];
      if (!h) return;
      try { await openFile(await h.getFile(), h); } catch (err) { toast(`Could not open the file: ${err.message || err}`, 'error'); }
    });
  }

  // ---------------------------------------------------------------- open
  $('#pe-file').addEventListener('change', () => { const f = $('#pe-file').files[0]; if (f) openFile(f); $('#pe-file').value = ''; });
  const dz = $('#pe-view');
  ['dragover', 'dragenter'].forEach((ev) => dz.addEventListener(ev, (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); root.classList.add('dropping'); } }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, () => root.classList.remove('dropping')));
  dz.addEventListener('drop', async (e) => {
    const f = e.dataTransfer && e.dataTransfer.files[0];
    if (!f || !(/pdf/i.test(f.type) || /\.pdf$/i.test(f.name))) return;
    e.preventDefault();
    // a dropped file can also hand over a handle (Chrome / Edge), so Save writes back to it
    const item = e.dataTransfer.items && e.dataTransfer.items[0];
    const hp = item && item.getAsFileSystemHandle ? item.getAsFileSystemHandle().catch(() => null) : null;
    let h = null; try { const got = hp ? await hp : null; if (got && got.kind === 'file') h = got; } catch (_) { h = null; }
    openFile(f, h);
  });
  $('#pe-empty').addEventListener('click', (e) => { if (!e.target.closest('a,.pe-recent,.pe-recentopt')) openPicker(); });
  // a file handed over from another tool page arrives through this input
  $('#file-pdfeditor').addEventListener('change', () => { const f = $('#file-pdfeditor').files[0]; if (f) openFile(f); });
  if (window.innerWidth < 900) root.classList.add('left-closed');
}
