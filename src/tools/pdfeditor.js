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
import { siteFont, siteFontBytes, loadSiteFont, fontOptions } from '../sitefonts.js';
import { extractLines, addTextLayer, fixMsThai, rangeBox } from './textlayer.js';
import { findPersonalData, maskValue, PDPA_TYPES } from './pepdpa.js';
import { parseFontName, resolveFont } from './fontmatch.js';
import { loadEmbeddedFonts } from './embeddedfont.js';
import { makeContext, planLine, emitLine } from './textwriter.js';
import { newBoxId, boxTag, boxRows, rowLine, withoutBoxes, joinRows } from './textboxes.js';
import { planVectorErase, pageContentText, setPageContent, setFormContent, makeStdFonts, scanShows, fontRefAt } from './vectoredit.js';
import { leaderAt, ruleUnder, hasWords } from './formline.js';
import { makeTextSelect, ALIGN } from './textselect.js';
import { detailsFor, openDetails } from './mydetails.js';
import { T, icon } from '../toolstore.js';
import { signatureSaver } from './savedsig.js';
import { scanImages, applyImageEdits, editedBox, textPictureColor } from './editimages.js';
import { matchPictureFont } from './picfont.js';
import { blendFill } from './erase.js';
import { idbGetAll, idbPut, keyOfName, famKey, appBase, loadSiteFontsInto } from './edittext.js';
import { localFontBytes } from './ttc.js';
import { listAnnots, addHighlight, addSquare, addInk, addNote, addReply, setStatus, editContents, deleteAnnot, getAuthor, setAuthor, STATES, addMeasureLine, addMeasureShape, addStampAnnot, addTextMarkup, addCircle, addArrow, addLink } from './peannots.js';
import { makeForms } from './peforms.js';
import { inspectPdf, cleanPdf, reportHtml } from './pesecurity.js';
import { STAMPS, drawStamp, todayIso, loadStampFont, stampDate } from './pestamp.js';
import { checkSignatures } from './pesig.js';
import { shelfAdd, takeShelfParam, openInStudio } from '../shelf.js';
import { offerShare } from '../sharefile.js';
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
  { group: 'Page design', tone: 'blue', items: [['watermark', 'droplets', 'Watermark'], ['pagenum', 'hash', 'Page numbers'], ['headfoot', 'panel-top', 'Header & footer'], ['crop', 'crop', 'Crop pages'], ['removeblank', 'file-minus', 'Remove blank pages'], ['bookmark', 'bookmark', 'Bookmarks & contents']] },
  { group: 'Redact & clean up', tone: 'slate', items: [['redact', 'eye-off', 'Redact areas'], ['findredact', 'text-search', 'Find & redact'], ['rmwatermark', 'droplet-off', 'Remove watermark'], ['erase', 'eraser', 'Smart erase'], ['flatten', 'layers', 'Flatten']] },
  { group: 'Optimize', tone: 'green', items: [['compress', 'minimize-2', 'Compress (smaller copy)', 'download'], ['ocr', 'scan-text', 'Make searchable (OCR)'], ['grayscale', 'contrast', 'Grayscale copy', 'download'], ['pdfa', 'archive', 'PDF/A archive'], ['formcreate', 'clipboard-pen', 'Create a form']] },
  { group: 'Protect', tone: 'violet', items: [['protect', 'lock', 'Add a password', 'download'], ['certsign', 'badge-check', 'Digital signature', 'download']] },
  { group: 'Convert & split', tone: 'amber', items: [['pdf2word', 'file-text', 'Export to Word', 'download'], ['pdf2excel', 'sheet', 'Export to Excel', 'download'], ['pdf2ppt', 'presentation', 'Export to PowerPoint', 'download'], ['pdf2jpg', 'image', 'Export to JPG', 'download'], ['split', 'split', 'Split PDF', 'download']] },
];
const OPEN_KEY = 'upmypdf-menu-open'; // which groups of the side menu are unfolded
const phone = () => window.matchMedia('(max-width: 640px)').matches;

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
    editing: null, selImg: null, selN: 0, selText: [], userFonts: new Map(), siteList: null, siteLoaded: new Set(),
    color: '#e11d48', width: 2, pendingImage: null, busy: false, cur: 1,
    handle: null, savedBytes: null, recentId: null,
  };
  const isDirty = () => !!st.bytes && st.bytes !== st.savedBytes;
  // several PDFs can be open, one tab each; the shown one lives in st, the others keep their
  // own copy of these fields until they are shown again
  const DOC_KEYS = ['name', 'bytes', 'handle', 'savedBytes', 'recentId', 'undo', 'redo', 'cur', 'picFamilies', 'signed', 'signWarned', 'thumb', 'thumbFor', 'shelfId'];
  st.docs = []; st.docId = null; let docSeq = 0; const startTitle = document.title;
  const docField = (d, k) => (d.id === st.docId ? st[k] : d[k]);
  const docDirty = (d) => { const b = docField(d, 'bytes'); return !!b && b !== docField(d, 'savedBytes'); };

  if (/[?&]debug/.test(location.search)) window.__pe = st; // inspection in tests only
  // start the editor's pdf.js worker while the page is idle, so the first file opens faster
  {
    let tries = 0;
    const warm = () => {
      if (st.worker) return;
      if (window.pdfjsLib && window.pdfjsLib.PDFWorker) { try { st.worker = new window.pdfjsLib.PDFWorker({ name: 'upmypdf-editor' }); } catch (_) { /* made on first open */ } return; }
      if (++tries < 40) setTimeout(warm, 500);
    };
    setTimeout(warm, 300);
  }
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
        sc.src = '/assets/vendor/npm/@cantoo/pdf-lib@2.11.1/dist/pdf-lib.min.js';
        sc.onload = () => { const lib = window.PDFLib; window.PDFLib = orig; lib && lib !== orig ? resolve(lib) : reject(new Error('Could not load the decryption library.')); };
        sc.onerror = () => { window.PDFLib = orig; cantoo = null; reject(new Error('Could not load the decryption library — check your connection.')); };
        document.head.appendChild(sc);
      });
    }
    return cantoo;
  };
  async function decryptIfNeeded(buf) {
    // the parse is kept (st.lib), so fonts and side panels do not parse a long file again
    try { const lib = await PDFDocument.load(buf.slice(), { updateMetadata: false }); st.lib = lib; st.libFor = buf; return buf; } catch (err) {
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
    // the same file already open in a tab: show that tab
    for (const d of st.docs) {
      const h = docField(d, 'handle');
      let same = !!recentId && docField(d, 'recentId') === recentId;
      if (!same && h && handle) { try { same = await h.isSameEntry(handle); } catch (_) { same = false; } }
      if (same) { await switchDoc(d.id); return; }
    }
    let added = null; const prevId = st.docId;
    try {
      busy(true, 'Opening…');
      let buf = new Uint8Array(await file.arrayBuffer());
      // the very same file (same name and bytes) already open and unchanged: show that tab
      const twin = st.docs.find((d) => { const sb = docField(d, 'savedBytes'); return docField(d, 'name') === file.name && sb && sb.length === buf.length && !docDirty(d) && sb.every((v, i) => v === buf[i]); });
      if (twin) { busy(false); await switchDoc(twin.id); return; }
      const encrypted = buf;
      buf = await decryptIfNeeded(buf);
      if (!buf) return;
      await endEdit(true); await queue;
      stashDoc();
      added = { id: ++docSeq }; st.docs.push(added); st.docId = added.id;
      st.name = file.name || 'document.pdf';
      st.handle = handle;
      st.wasEncrypted = buf !== encrypted; sec.forBytes = null;
      st.savedBytes = buf === encrypted ? buf : null; // a decrypted copy differs from the file on disk until saved
      st.undo = []; st.redo = []; st.picFamilies = new Set(); st.cur = 1;
      st.signed = undefined; st.signWarned = false; st.thumb = null; st.thumbFor = null; st.recentId = null;
      st.userFonts = await idbGetAll();
      await loadBytes(buf, 'all');
      view().scrollTop = 0;
      docShown();
      setTool('edit');
      st.recentId = recentId || await findRecentId(st.name, handle, buf.length);
      rememberRecent();
    } catch (err) {
      if (added) { // back to the tab that was shown before
        st.docs = st.docs.filter((d) => d !== added); st.docId = null;
        const prev = st.docs.find((d) => d.id === prevId);
        if (prev) { try { await showDoc(prev); } catch (_) { showEmpty(); } } else showEmpty();
      }
      toast(err && err.name === 'PasswordException' ? 'This PDF is password-protected — unlock it first.' : `Could not open this file: ${err.message || err}`, 'error');
    } finally { busy(false); }
  }
  // ---------------------------------------------------------------- document tabs
  function stashDoc() {
    const d = st.docs.find((x) => x.id === st.docId); if (!d) return;
    DOC_KEYS.forEach((k) => { d[k] = st[k]; }); d.scroll = view().scrollTop;
  }
  // put a stashed document on screen (st.docId must not point at another shown document)
  async function showDoc(d) {
    st.docId = d.id; DOC_KEYS.forEach((k) => { st[k] = d[k]; });
    st.selAnn = null; st.selImg = null; st.hits = []; clearHits(); $('#pe-find').classList.remove('show');
    await loadBytes(st.bytes, 'all');
    view().scrollTop = d.scroll || 0;
    docShown();
  }
  function docShown() {
    $('#pe-empty').classList.add('hidden');
    $('#pe-docname').textContent = st.name;
    $$('.pe-needs-doc').forEach((b) => { b.disabled = false; });
    updateUndo();
    renderDocTabs();
  }
  async function switchDoc(id) {
    if (id === st.docId) return;
    const d = st.docs.find((x) => x.id === id); if (!d) return;
    await endEdit(true); await queue;
    stashDoc();
    await enqueue('Opening…', () => showDoc(d));
  }
  async function closeDoc(id) {
    const d = st.docs.find((x) => x.id === id); if (!d) return;
    if (docDirty(d) && !window.confirm(`“${docField(d, 'name')}” has changes that are not saved. Close it and lose them?`)) return;
    const shown = id === st.docId;
    if (shown) { await endEdit(false); await queue; }
    const i = st.docs.indexOf(d); st.docs.splice(i, 1);
    if (!shown) { renderDocTabs(); return; }
    st.docId = null;
    const next = st.docs[i] || st.docs[i - 1];
    if (next) await enqueue('Opening…', () => showDoc(next));
    else showEmpty();
  }
  // nothing open: back to the start card
  function showEmpty() {
    st.docId = null;
    const old = st.pdf; st.pdf = null; if (old) setTimeout(() => { try { old.destroy(); } catch (_) { /* closed */ } }, 500);
    st.bytes = null; st.savedBytes = null; st.handle = null; st.recentId = null; st.name = 'document.pdf';
    st.undo = []; st.redo = []; st.pages = []; st.segs = {}; st.imgs = {}; st.shows = {}; st.lib = null; st.libFor = null; st.fonts = null;
    st.editing = null; st.selImg = null; st.selAnn = null; st.hits = []; st.ann = { all: [], top: [] };
    $('#pe-pages').textContent = ''; $('#pe-thumbs').textContent = '';
    $('#pe-find').classList.remove('show');
    $('#pe-empty').classList.remove('hidden');
    $('#pe-docname').textContent = 'PDF Editor';
    $$('.pe-needs-doc').forEach((b) => { b.disabled = true; });
    renderComments(); renderOutline();
    $('#pe-siglist').textContent = ''; $('#pe-sempty').classList.remove('hidden'); $('#pe-scount').textContent = '';
    updateUndo(); document.title = startTitle;
    renderDocTabs(); renderRecent();
  }
  function renderDocTabs() {
    const bar = $('#pe-doctabs'); const list = $('#pe-dtlist');
    bar.classList.toggle('hidden', !st.docs.length);
    list.textContent = '';
    st.docs.forEach((d) => {
      const name = docField(d, 'name');
      const b = document.createElement('div'); b.className = `pe-dt${d.id === st.docId ? ' on' : ''}${docDirty(d) ? ' dirty' : ''}`;
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', d.id === st.docId ? 'true' : 'false'); b.tabIndex = 0;
      b.dataset.id = d.id; b.title = docDirty(d) ? `${name} (changes not saved)` : name;
      const nm = document.createElement('span'); nm.className = 'pe-dt-name'; nm.textContent = name;
      const dot = document.createElement('span'); dot.className = 'pe-dt-dot';
      const x = document.createElement('span'); x.className = 'pe-dt-x'; x.textContent = '×'; x.title = 'Close'; x.setAttribute('role', 'button'); x.setAttribute('aria-label', `Close ${name}`);
      b.append(nm, dot, x);
      list.appendChild(b);
    });
    const on = list.querySelector('.pe-dt.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  $('#pe-dtlist').addEventListener('click', (e) => {
    const t = e.target.closest('.pe-dt'); if (!t) return;
    if (e.target.closest('.pe-dt-x')) closeDoc(+t.dataset.id); else switchDoc(+t.dataset.id);
  });
  // middle click closes a tab (mousedown is stopped so the browser does not start auto-scroll)
  let midTab = null;
  $('#pe-dtlist').addEventListener('mousedown', (e) => { if (e.button === 1) { const t = e.target.closest('.pe-dt'); if (t) { e.preventDefault(); midTab = t.dataset.id; } } });
  $('#pe-dtlist').addEventListener('mouseup', (e) => { if (e.button !== 1) return; const t = e.target.closest('.pe-dt'); if (t && t.dataset.id === midTab) closeDoc(+t.dataset.id); midTab = null; });
  $('#pe-dtlist').addEventListener('keydown', (e) => {
    const t = e.target.closest('.pe-dt'); if (!t) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); switchDoc(+t.dataset.id); }
    else if (e.key === 'Delete') { e.preventDefault(); closeDoc(+t.dataset.id); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const sib = e.key === 'ArrowRight' ? t.nextElementSibling : t.previousElementSibling; if (sib) sib.focus(); }
  });
  $('#pe-dtadd').addEventListener('click', () => openPicker());
  // next / previous tab: Alt+PageDown / Alt+PageUp (Ctrl+Tab belongs to the browser)
  document.addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || st.docs.length < 2 || (e.key !== 'PageDown' && e.key !== 'PageUp')) return;
    e.preventDefault();
    const i = st.docs.findIndex((d) => d.id === st.docId);
    const j = (i + (e.key === 'PageDown' ? 1 : -1) + st.docs.length) % st.docs.length;
    switchDoc(st.docs[j].id);
  });

  async function loadBytes(bytes, affected) {
    const prevCount = st.pdf ? st.pdf.numPages : 0;
    st.bytes = bytes;
    // the editor keeps its own pdf.js document: the shared loader closes its oldest documents
    // when tools in the side sheet open theirs, which must never be the one on screen
    const prevDoc = st.pdf;
    const L0 = performance.now(); const LT = {};
    // one pdf.js worker for the editor: otherwise every change starts a new worker, which loads
    // the worker script again (sometimes several seconds)
    if (!st.worker || st.worker.destroyed) st.worker = new window.pdfjsLib.PDFWorker({ name: 'upmypdf-editor' });
    st.pdf = await window.pdfjsLib.getDocument({ data: bytes.slice(), worker: st.worker }).promise; LT.pdfjs = performance.now() - L0;
    if (prevDoc) setTimeout(() => { try { prevDoc.destroy(); } catch (_) { /* already closed */ } }, 4000);
    if (st.libFor !== bytes) { st.lib = null; st.libFor = null; }
    if (pd.forBytes && pd.forBytes !== bytes) pdpaReset();
    if (sec.forBytes && sec.forBytes !== bytes) { sec.forBytes = null; const sp = document.querySelector('[data-panel="security"]'); if (sp && !sp.classList.contains('hidden')) setTimeout(secScan, 50); }
    st.fonts = null; st.segs = {}; st.imgs = {}; st.shows = {};
    if (affected === 'all' || st.pdf.numPages !== prevCount) await buildPages();
    else for (const n of affected) await renderPage(n, true);
    LT.pages = performance.now() - L0;
    if (affected !== 'all' && st.pdf.numPages === prevCount && $$('.pe-thumb').length === prevCount) affected.forEach((n) => redrawThumb(n));
    else renderThumbs();
    $('#pe-total').textContent = `/ ${st.pdf.numPages}`; LT.thumbs = performance.now() - L0;
    refreshSide();
    if (DEBUG) console.info('[upmypdf] load', JSON.stringify(Object.fromEntries(Object.entries(LT).map(([k, v]) => [k, Math.round(v)]))), affected === 'all' ? 'all' : affected.join(','));
  }

  // the parsed copy of the current bytes, for reading (one parse shared by everyone who asks)
  async function getLib() {
    if (st.lib && st.libFor === st.bytes) return st.lib;
    const b = st.bytes;
    if (!st.libJob || st.libJob.b !== b) st.libJob = { b, p: PDFDocument.load(b.slice(), { updateMetadata: false }) };
    const lib = await st.libJob.p;
    if (b === st.bytes && !(st.lib && st.libFor === b)) { st.lib = lib; st.libFor = b; }
    return st.libFor === b ? st.lib : lib;
  }
  async function getFonts() {
    if (!st.fonts) {
      const b = st.bytes;
      st.fonts = (async () => { try { return await loadEmbeddedFonts(await getLib()); } catch (_) { try { return await loadEmbeddedFonts(b.slice()); } catch (__) { return { fonts: [], byRawName: () => null }; } } })();
    }
    return st.fonts;
  }

  // apply a change to the real PDF, save, and re-draw (pages = list of page numbers or 'all').
  // Changes run one after another in the order they were made, so quick edits are never lost.
  let queue = Promise.resolve(); let pending = 0;
  const enqueue = (label, run) => {
    pending++; busy(true, label);
    const job = queue.then(run).finally(() => { pending--; if (!pending) busy(false); });
    queue = job.catch(() => {});
    return job;
  };
  const DEBUG = /[?&]debug\b/.test(location.search);
  function commit(label, fn, pages = 'all') {
    return enqueue(label, async () => {
      const T0 = performance.now(); const T = {};
      try {
        // the copy already parsed for reading is used (and given up): parsing a big file again is slow
        const doc = st.lib && st.libFor === st.bytes ? st.lib : await PDFDocument.load(st.bytes.slice(), { updateMetadata: false });
        st.lib = null; st.libFor = null; T.load = performance.now() - T0;
        if (st.signed && !st.signWarned) {
          st.signWarned = true;
          if (!window.confirm('This PDF has a digital signature. Any change makes that signature invalid. Change it anyway?\n\n(Comments and edits are still saved; the signature will show as changed.)')) throw new Error('Not changed: the signature was kept.');
        }
        const res = await fn(doc); T.change = performance.now() - T0;
        const out = res && res.save ? res : doc;
        const bytes = await out.save({ useObjectStreams: true }); T.save = performance.now() - T0;
        st.undo.push(st.bytes); if (st.undo.length > 40) st.undo.shift();
        st.redo = [];
        // (the document just saved is NOT reused for reading: streams pdf-lib made itself are not
        // raw streams, so fonts and later edits would read them wrong; the new bytes are parsed)
        await loadBytes(bytes, pages); T.redraw = performance.now() - T0;
        updateUndo();
        if (DEBUG) console.info('[upmypdf] commit', label, JSON.stringify(Object.fromEntries(Object.entries(T).map(([k, v]) => [k, Math.round(v)]))));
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
    // The tab shows the file's name, except when the visitor allowed Google's code: that code can read the title.
    if (st.bytes) document.title = window.gtag || window.adsbygoogle ? `${isDirty() ? '• ' : ''}${startTitle}` : `${isDirty() ? '• ' : ''}${st.name} — PDF Editor`;
    if (st.bytes) rememberSoon();
    if (st.docs.length) { const t = $(`.pe-dt[data-id="${st.docId}"]`); if (t) { t.classList.toggle('dirty', isDirty()); $('.pe-dt-name', t).textContent = st.name; } }
  };
  function undo() { endEdit(false); return enqueue('Undoing…', async () => { if (!st.undo.length) return; st.redo.push(st.bytes); await loadBytes(st.undo.pop(), 'all'); updateUndo(); }); }
  function redo() { endEdit(false); return enqueue('Redoing…', async () => { if (!st.redo.length) return; st.undo.push(st.bytes); await loadBytes(st.redo.pop(), 'all'); updateUndo(); }); }

  // ---------------------------------------------------------------- pages view
  const view = () => $('#pe-view');
  const forms = makeForms({ st, commit, PL, toast });
  async function buildPages() {
    const holder = $('#pe-pages');
    holder.textContent = '';
    st.pages = [];
    if (st.fit) st.zoom = await fitZoom();
    const doc = st.pdf; const N = doc.numPages; const vps = new Array(N);
    for (let a = 0; a < N; a += 64) {
      const chunk = await Promise.all(Array.from({ length: Math.min(64, N - a) }, (_, k) => doc.getPage(a + k + 1).then((pg) => pg.getViewport({ scale: 1 }))));
      chunk.forEach((v, k) => { vps[a + k] = v; });
      if (doc !== st.pdf) return;
    }
    for (let n = 1; n <= N; n++) {
      const vp = vps[n - 1];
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
      // a page is drawn only if it is still near the view a moment later, and a drawing still
      // under way is stopped when the page leaves: scrolling fast through a long file must not
      // queue hundreds of pages ahead of the next edit
      ents.forEach((e) => {
        const p = pageEl(+e.target.dataset.n); if (!p) return;
        p.near = e.isIntersecting;
        if (p.near) setTimeout(() => { if (p.near && st.pages.includes(p)) renderPage(p.n); }, 140);
        else if (p.task) { try { p.task.cancel(); } catch (_) { /* finished */ } }
      });
      // current page = the one nearest the top of the view
      const vis = st.pages.filter((p) => { const r = p.el.getBoundingClientRect(); const v = view().getBoundingClientRect(); return r.bottom > v.top + 80 && r.top < v.bottom; });
      if (vis.length) { st.cur = vis[0].n; $('#pe-pagenum').value = st.cur; markThumb(); }
    }, { root: view(), rootMargin: '600px 0px' });
    st.pages.forEach((p) => io.observe(p.el));
    // pages far outside the view give their picture back (a 400-page file would otherwise keep
    // hundreds of full-size page images in memory); they are drawn again when you come back
    if (farIo) farIo.disconnect();
    farIo = new IntersectionObserver((ents) => ents.forEach((e) => {
      if (e.isIntersecting) return;
      const p = pageEl(+e.target.dataset.n);
      if (!p || !p.rendered || (st.editing && st.editing.n === p.n) || (st.selImg && st.selImg.n === p.n)) return;
      p.rendered = false;
      const blank = document.createElement('canvas'); blank.className = 'pe-canvas'; blank.width = 1; blank.height = 1;
      p.cv.width = 0; p.cv.height = 0; p.cv.replaceWith(blank); p.cv = blank;
    }), { root: view(), rootMargin: '3000px 0px' });
    st.pages.forEach((p) => farIo.observe(p.el));
  }
  let farIo = null;
  async function renderPage(n, force = false) {
    const p = pageEl(n);
    if (!p || (p.rendered && !force)) return;
    p.rendered = true;
    const pg = await st.pdf.getPage(n);
    if (!force && p.near === false) { p.rendered = false; return; }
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
    p.task = pg.render({ canvasContext: ctx, viewport: vp });
    try { await p.task.promise; } catch (e) { p.task = null; p.rendered = false; cv.width = 0; cv.height = 0; if (e && e.name === 'RenderingCancelledException') return; throw e; }
    p.task = null;
    p.cv.replaceWith(cv); p.cv = cv; // swap in one go, so the page never flashes blank
    p.dpr = dpr;
    const marks = drawMarks(n);
    drawAnnBoxes(n);
    drawPdpaBoxes(n);
    // links and form fields after this page's text outlines (both use the PDF worker; text first)
    // (only pages that have annotations at all: asking the worker costs time on big drawings)
    Promise.resolve(marks).catch(() => {}).then(async () => {
      if (p.cv !== cv) return;
      let has = true;
      try { const a = (await getLib()).getPage(n - 1).node.lookup(PL.PDFName.of('Annots')); has = !!(a && a.size && a.size()); } catch (_) { /* check anyway */ }
      if (p.cv !== cv) return;
      if (has) { drawLinks(p, pg); forms.draw(p, pg, n); } else $$('.pe-link, .pe-forms', p.el).forEach((d) => d.remove());
    });
  }
  // web and page links: a dashed outline so you can see where they are (pdf.js does not draw them)
  async function drawLinks(p, pg) {
    $$('.pe-link', p.el).forEach((d) => d.remove());
    let list = [];
    try { list = (await (pg.__annP || (pg.__annP = pg.getAnnotations({ intent: 'display' }).catch(() => [])))).filter((a) => a.subtype === 'Link'); } catch (_) { return; }
    const vp = pg.getViewport({ scale: st.zoom });
    for (const a of list) {
      const r = vp.convertToViewportRectangle(a.rect);
      const d = document.createElement('div'); d.className = 'pe-link';
      d.title = a.url ? `Link: ${a.url}` : a.dest ? 'Link to a page of this document' : 'Link';
      d.style.cssText = `left:${Math.min(r[0], r[2])}px;top:${Math.min(r[1], r[3])}px;width:${Math.abs(r[2] - r[0])}px;height:${Math.abs(r[3] - r[1])}px`;
      p.el.appendChild(d);
    }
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
    // text written by this editor: its pieces are put back together as the rows of a box
    const charOf = (h, c) => {
      if (c.t && c.t !== '\u0000') return c.t;
      if (!c.one || (h.fref && byRef.has(h.fref.tag))) return '\u0000';
      const u = Object.keys(WIN).find((k) => WIN[k] === c.code); return String.fromCodePoint(u ? +u : c.code); // a font every reader has: plain Windows codes
    };
    let rows = [];
    try {
      rows = boxRows(shows).map((g) => { const r = rowLine(g, (x) => (rotated ? x : x - view0[0]), (y) => (rotated ? y : view0[3] - y), charOf); return { ...r, box: g.box, row: g.row, align: g.align, mainX: rotated ? r.main.sx : r.main.sx - view0[0] }; }).filter((r) => r.line.str.trim());
    } catch (_) { rows = []; }
    const all = rows.length ? withoutBoxes(lines, rows) : lines;
    rows.forEach((r) => all.push({ ...r.line, fontName: r.fontName || r.anyFont || null, written: r }));
    const segs = all.map((l, id) => {
      const pdfName = l.fontName ? rawNameOf(l.fontName) : '';
      const fr = l.written ? l.written.main.fref : shows.length ? fontRefAt(shows, PX(l), PY(l), l.w, l.size) : null;
      const emb = (fr && byRef.get(fr.tag)) || fonts.byRawName(pdfName);
      let rawName = pdfName || (emb ? emb.rawName : '');
      if (emb && emb.fk && /^(CIDFont\+)?F\d+$|^TT\d+$|^Font\d*$/i.test(pdfName.replace(/^[A-Z]{6}\+/, ''))) rawName = emb.fk.postscriptName || (emb.fk.fullName || '').replace(/\s+/g, '-') || pdfName;
      l.str = l.str.replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F]/g, '\u0000');
      // repair characters pdf.js could not read (empty, or a stray letter standing in for a
      // Thai mark): the page's own instructions hold the same characters, in drawing order
      if (!l.written && shows.length && /[\u0E00-\u0E7F]/.test(l.str)) {
        const y = PY(l), x0 = PX(l), x1 = x0 + l.w;
        const on = shows.filter((h) => h.horiz && h.text && h.Tr !== 3 && h.Tr !== 7 && Math.abs(h.sy - y) <= Math.max(1, l.size * 0.3) && h.ex > x0 - 1 && h.sx < x1 + 1).sort((a, b) => a.sx - b.sx);
        const fixed = repairLine(l.str, on.map((h) => h.text).join(''));
        if (fixed) l.str = fixed;
      }
      const text = l.str.replace(/\s+$/, '').replace(/\u0E4D([\u0E48-\u0E4B]?)\u0E32/g, '$1\u0E33');
      const w = l.written;
      return { ...(w ? { own: w.own, box: w.box, row: w.row || 0, align: w.align } : {}), id, text, line: l, size: l.size, rawName, emb, fontRef: fr, bold: parseFontName(rawName).weight >= 600, fontName: l.fontName, hidden: (l.str.match(/\u0000/g) || []).length };
    });
    const L = (s) => s.line.x, R = (s) => s.line.x + s.line.w;
    segs.forEach((s) => {
      const o = segs.filter((q) => q !== s && Math.abs(q.line.base - s.line.base) > 3);
      const rightStrict = o.some((q) => Math.abs(R(q) - R(s)) < 1.5 && Math.abs(L(q) - L(s)) >= 1.5);
      const leftStrict = o.some((q) => Math.abs(L(q) - L(s)) < 1.5 && Math.abs(R(q) - R(s)) >= 1.5);
      const midStrict = o.some((q) => Math.abs((L(q) + R(q)) / 2 - (L(s) + R(s)) / 2) < 1.5 && Math.abs(L(q) - L(s)) >= 1.5 && Math.abs(R(q) - R(s)) >= 1.5);
      const numeric = NUMERIC.test(s.text) && R(s) > W * 0.5;
      s.autoAlign = s.align || (rightStrict && !leftStrict ? 'right' : leftStrict && !rightStrict ? 'left' : midStrict && !leftStrict && !rightStrict ? 'center' : numeric ? 'right' : 'left');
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
    const tok = (p.markTok = (p.markTok || 0) + 1); // only the latest call draws (calls overlap while pages load)
    $$('.pe-line,.pe-imgbox', p.ov).forEach((d) => d.remove());
    if (st.tool !== 'edit' || !p.rendered) return;
    const z = st.zoom;
    const segs = await getSegs(n);
    if (st.tool !== 'edit' || tok !== p.markTok) return;
    $$('.pe-line,.pe-imgbox', p.ov).forEach((d) => d.remove());
    joinRows(segs).forEach((s) => {
      const d = document.createElement('div');
      d.className = 'pe-line';
      d.style.cssText = `left:${(s.line.x - 1) * z}px;top:${(s.line.base - s.size * 0.95) * z}px;width:${(s.line.w + 2) * z}px;height:${lineBox(s).h * z}px`;
      d.addEventListener('pointerdown', (e) => linePointer(e, n, s, d));
      d._seg = s; d._n = n;
      if (isSel(n, s)) d.classList.add('sel');
      p.ov.appendChild(d);
    });
    if (st.selText.length && st.selN === n) { if ($('.pe-line.sel', p.ov)) showSelBar(); else clearSel(); } // gone after an undo
    const imgs = await getImgs(n);
    const pg = await st.pdf.getPage(n);
    const vp = pg.getViewport({ scale: z });
    if (tok !== p.markTok) { $$('.pe-line', p.ov).forEach((d) => d.remove()); return; }
    $$('.pe-imgbox', p.ov).forEach((d) => d.remove());
    imgs.forEach((img, i) => {
      const r = vp.convertToViewportRectangle(img.bbox);
      const x = Math.min(r[0], r[2]), y = Math.min(r[1], r[3]), w = Math.abs(r[2] - r[0]), h = Math.abs(r[3] - r[1]);
      if (w * h > vp.width * vp.height * 0.9) return; // a full-page background is not offered as a picture to edit
      if ((img.pw && img.pw <= 4) || (img.ph && img.ph <= 4)) return; // a tiny stretched image is a colour fill (PowerPoint), not a picture
      const d = document.createElement('div');
      d.className = 'pe-imgbox' + (st.selImg && st.selImg.n === n && st.selImg.i === i ? ' sel' : '');
      d.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;z-index:${Math.max(1, Math.round(5000 - (w * h) / 100))}`;
      d.addEventListener('pointerdown', (e) => imgPointer(e, n, i, img, d, vp));
      d._pic = { n, i, img };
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
    let s = seg, spot = null;
    if (isNewAt) {
      const segs = st.segs[n] || [];
      let [px, py] = isNewAt;
      const near = segs.slice().sort((a, b) => (Math.abs(a.line.base - a.size * 0.35 - py) + Math.abs(a.line.x - px) * 0.15) - (Math.abs(b.line.base - b.size * 0.35 - py) + Math.abs(b.line.x - px) * 0.15));
      // on a dotted line, or just above a drawn one, the text sits on that line
      spot = leaderAt(segs, px, py);
      const tpl = (spot && spot.tpl) || near.find((q) => hasWords(q.text)) || near[0];
      const size = tpl ? tpl.size : 12;
      let base = py + size * 0.35;
      if (spot) { px = spot.x; base = spot.base; } else if (p.rendered) {
        const r = ruleUnder(p.cv, (p.dpr || 1) * z, px, py, size);
        if (r) { base = r.y - size * 0.15; if (px - r.x0 < 25) px = Math.max(px, r.x0 + size * 0.3); }
      }
      s = { id: 'new', isNew: true, tpl, text: '', size, line: { x: px, w: 0, base, size, str: '', fontName: tpl ? tpl.fontName : null }, rawName: tpl ? tpl.rawName : '', emb: tpl ? tpl.emb : null, bold: tpl ? tpl.bold : false, fontName: tpl ? tpl.fontName : null, autoAlign: 'left' };
    }
    const rowGap = s.gap || s.size * 1.3; // from one row of the box to the next
    const top = (s.line.base - s.size * 0.95 - (rowGap - s.size * 1.3) / 2) * z, left = s.line.x * z;
    const ref = s.isNew ? s.tpl : s;
    const bg = ref && !s.isNew ? paperColor(p, ref.line.x * z, (ref.line.base - ref.size * 0.95) * z, Math.max(4, ref.line.w * z), (ref.size * 1.3 + ((s.n || 1) - 1) * rowGap) * z) : 'rgba(255,255,255,0)';
    const ed = document.createElement('div');
    ed.className = 'pe-edit';
    try { ed.contentEditable = 'plaintext-only'; } catch (_) { ed.contentEditable = 'true'; }
    ed.spellcheck = false;
    ed.textContent = s.text.replace(/\u0000/g, '');
    const state = { n, s, el: ed, size: s.size, bold: s.bold, color: '#000000', align: 'auto', colorTouched: false, fontCss: null, fullFace: null, orig: ed.textContent, label: spot ? spot.label : '' };
    const style = () => {
      const px = state.size * z;
      ed.style.font = state.fontCss ? state.fontCss.font(px) : `${state.bold ? 700 : 400} ${px}px sans-serif`;
      if (state.fullFace) ed.style.fontFamily = `"${state.fullFace}", ${(state.fontCss ? state.fontCss.font(10) : '10px sans-serif').replace(/^.*?10px\s+/, '')}`;
      if (state.bold !== s.bold) ed.style.fontWeight = state.bold ? '700' : '400';
      if (state.pick) { ed.style.fontFamily = `"${state.pick}"`; ed.style.fontWeight = state.bold ? '700' : '400'; }
      ed.style.color = state.color;
      ed.style.lineHeight = `${rowGap * z * (/\n/.test(ed.innerText.trimEnd()) ? state.size / s.size : 1)}px`;
      ed.style.textAlign = state.align === 'auto' ? s.autoAlign : state.align;
    };
    ed.style.cssText = `left:${left - 2}px;top:${top}px;min-width:${Math.max(40, (s.line.w + 4) * z)}px;min-height:${rowGap * z}px;background:${bg};`;
    // a right-aligned amount grows to the left, a centred title both ways
    if (!s.isNew && s.autoAlign === 'right') { ed.style.left = 'auto'; ed.style.right = `${(p.vp1.width - s.line.x - s.line.w) * z - 2}px`; }
    style();
    p.ov.appendChild(ed);
    st.editing = state;
    state.restyle = style;
    // a handle moves the whole box while it is being typed in
    const grip = document.createElement('button');
    grip.type = 'button'; grip.className = 'pe-grip'; grip.tabIndex = -1; grip.textContent = '✥';
    grip.title = document.documentElement.lang === 'th' ? 'ลากเพื่อย้ายกล่องข้อความ' : 'Drag to move this text box'; grip.setAttribute('aria-label', grip.title);
    grip.style.cssText = `left:${ed.offsetLeft - 28}px;top:${top}px`;
    if (phone() && top > 44) grip.style.cssText = `left:${ed.offsetLeft}px;top:${top - 42}px`; // beside the box it would cover words
    else if (ed.offsetLeft < 30) grip.style.cssText = `left:${ed.offsetLeft}px;top:${top + ed.offsetHeight + 4}px`;
    state.grip = grip; state.mx = 0; state.my = 0;
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); // the text keeps the cursor
      if (!s.isNew && !state.cover) { // the words on the page stay hidden while their box is moved away
        const b = lineBox(s); state.cover = document.createElement('div'); state.cover.className = 'pe-paracover';
        state.cover.style.cssText = `left:${b.x * z - 1}px;top:${b.y * z}px;width:${b.w * z + 2}px;height:${b.h * z}px;background:${bg};z-index:19`; p.ov.insertBefore(state.cover, ed);
      }
      const x0 = e.clientX - state.mx, y0 = e.clientY - state.my;
      const move = (m) => { state.mx = m.clientX - x0; state.my = m.clientY - y0; ed.style.transform = grip.style.transform = `translate(${state.mx}px,${state.my}px)`; hideFmt(); };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); if (st.editing === state) { showFmt(state); ed.focus(); } };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    });
    p.ov.appendChild(grip);
    $('#pe-fmt').classList.remove('more'); $('#pe-fmt-more').setAttribute('aria-expanded', 'false');
    showFmt(state);
    $$('.pe-line', p.ov).forEach((d) => d.classList.add('dim'));
    ed.focus({ preventScroll: phone() });
    keepInView(ed, $('#pe-fmt'));
    const range = document.createRange(); range.selectNodeContents(ed); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    if (!s.isNew) sel.collapseToEnd();
    ed.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); endEdit(true, true); }
      else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (!document.execCommand('insertLineBreak')) document.execCommand('insertText', false, '\n'); style(); }
      else if (e.key === 'Escape') { e.preventDefault(); endEdit(false); }
    });
    ed.addEventListener('paste', (e) => { e.preventDefault(); const t = (e.clipboardData || window.clipboardData).getData('text').replace(/\r\n?/g, '\n').replace(/\s+$/, ''); document.execCommand('insertText', false, t); style(); });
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
    // the first choice of the list is the document's own font, by name
    $('#pe-fmt-pick').options[0].textContent = (s.isNew && s.tpl ? parseFontName(s.tpl.rawName).family : parseFontName(s.rawName).family) || T('Same font', 'แบบอักษรเดิม');
    $('#pe-fmt-pick').value = state.pick || '';
    const sug = $('#pe-fmt-sug'), me = !state.isPara && !state.el.textContent.trim() && state.label ? detailsFor(state.label)[0] : null;
    sug.hidden = !(me && me.fits); if (me && me.fits) { sug.firstElementChild.textContent = me.value; sug.dataset.value = me.value; }
    $('#pe-fmt-me').hidden = !!state.isPara;
    $('#pe-fmt-size').value = Math.round(state.size * 10) / 10;
    $('#pe-fmt-bold').classList.toggle('on', state.bold);
    $('#pe-fmt-color').value = state.color;
    $$('[data-align]', f).forEach((b) => b.classList.toggle('on', b.dataset.align === state.align));
    const para = !state.isPara && !s.isNew ? paragraphOf(state.n, s) : null;
    $('#pe-fmt-para').hidden = !para; $('#pe-fmt-para').title = para ? `Edit all ${para.lines.length} lines as one paragraph: the text re-wraps as you type` : '';
    $('#pe-fmt-note').textContent = s.hidden ? `⚠️ ${s.hidden} tone mark${s.hidden > 1 ? 's' : ''} not named in this PDF — please type ${s.hidden > 1 ? 'them' : 'it'} in` : '';
    placeBar(f, state.el.getBoundingClientRect());
  }
  const hideFmt = () => { $('#pe-fmt').classList.remove('show'); undock(); };
  // a floating bar goes above what it belongs to, or below when there is no room, and never on top of it.
  // On a phone it sits at the bottom of the screen, just above the keyboard.
  const vis = () => { const v = window.visualViewport; return v ? { top: v.offsetTop, bottom: v.offsetTop + v.height } : { top: 0, bottom: window.innerHeight }; };
  function placeBar(bar, r) {
    bar.classList.add('show');
    const dock = phone(); bar.classList.toggle('dock', dock);
    if (dock) { root.classList.add('docked'); bar.style.bottom = `${Math.max(0, window.innerHeight - vis().bottom)}px`; return; }
    bar.style.bottom = '';
    const v = view().getBoundingClientRect(); const h = bar.offsetHeight;
    bar.style.left = `${Math.max(v.left + 8, Math.min(v.right - bar.offsetWidth - 8, r.left))}px`;
    const above = r.top - h - 10;
    bar.style.top = `${above >= v.top + 8 || r.bottom + 10 + h > v.bottom ? Math.max(v.top + 8, above) : Math.max(v.top + 8, r.bottom + 10)}px`;
  }
  const undock = () => { if (!$('.pe-float.dock.show')) root.classList.remove('docked'); };
  // on a phone: scroll until the words show between the top bar and the docked bar
  function keepInView(el, bar) {
    if (!phone() || !el || !el.isConnected) return;
    const r = el.getBoundingClientRect(); const v = view().getBoundingClientRect();
    const top = Math.max(v.top, vis().top) + 12, bottom = Math.min(v.bottom, vis().bottom - bar.offsetHeight) - 12;
    if (r.bottom > bottom) view().scrollTop += Math.min(r.bottom - bottom, r.top - top); else if (r.top < top) view().scrollTop -= top - r.top;
    if (r.left < v.left + 40) view().scrollLeft -= v.left + 40 - r.left;
  }
  if (window.visualViewport) ['resize', 'scroll'].forEach((ev) => window.visualViewport.addEventListener(ev, () => {
    if (!phone()) return;
    if (st.editing) { showFmt(st.editing); if (ev === 'resize') keepInView(st.editing.el, $('#pe-fmt')); } else if (st.selText.length) showSelBar();
  }));

  // finish typing: write it into the PDF (keep=true) or throw it away
  const pickedFont = async (state) => (state.pick ? { family: siteFont(state.pick).label, bytes: new Uint8Array(await siteFontBytes(state.pick, state.bold)), w: state.bold ? 700 : 400 } : undefined);
  // finish: ended with Done or Ctrl+Enter, so the box stays selected, ready to be moved or duplicated
  async function endEdit(keep, finish = false) {
    forms.flush();
    const state = st.editing;
    if (!state) return;
    if (state.isPara) return endPara(state, keep);
    st.editing = null;
    hideFmt();
    const text = state.el.innerText.replace(/\r\n?/g, '\n').replace(/\n\s*$/, '').replace(/ /g, ' ');
    state.el.remove(); state.grip.remove(); if (state.cover) state.cover.remove();
    const dx = state.mx / st.zoom, dy = state.my / st.zoom, moved = Math.hypot(dx, dy) > 0.3;
    const p = pageEl(state.n); if (p) $$('.pe-line', p.ov).forEach((d) => d.classList.remove('dim'));
    const s = state.s;
    const changed = moved || text !== state.orig || state.size !== s.size || state.bold !== s.bold || state.colorTouched || state.align !== 'auto' || !!state.pick;
    if (finish && st.tool === 'text') setTool('edit');
    if (!keep || !changed || (s.isNew && !text.trim())) { if (finish && !s.isNew) select(state.n, [s]); return; }
    const box = s.box || newBoxId();
    const e = { text: s.isNew ? text.trim() : text, size: state.size, bold: state.bold, align: state.align, color: state.colorTouched ? hexToRgb(state.color) : null, dx: moved ? dx : 0, dy: moved ? dy : 0 };
    const info = await commit(s.isNew ? 'Adding text…' : 'Changing text…', async (doc) => {
      const res = await writeLines(doc, state.n, [{ s, e, box, picFont: await pickedFont(state) }]);
      if (finish && text.trim() && st.tool === 'edit' && !st.editing && !st.selText.length) { st.selN = state.n; st.selText = [{ box }]; }
      return res;
    }, [state.n]);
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
    items.forEach((it) => { it.e.text = String(it.e.text).replace(/\t/g, '    ').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, ''); });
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
        return { text: e.text, size: e.size, base: s.line.base + (e.dy || 0), x0: s.line.x + dx + (e.dx || 0), x1: s.line.x + s.line.w + dx + (e.dx || 0), align, color, emb: null, rawName: picFont.family, userKey: `pic|${picFont.family}|${picFont.w}`, userBytes: picFont.bytes, userLabel: picFont.family, tracking: (picFont.track || 0) * e.size, family: 'orig', bold: e.bold, forceSub: false, pageH };
      }
      const align = e.align === 'auto' ? (s.isNew ? 'left' : s.autoAlign) : e.align;
      const ref = s.isNew ? s.tpl : s;
      const rawName = ref ? ref.rawName : '';
      const wantW = ref && e.bold === ref.bold ? parseFontName(rawName).weight : (e.bold ? 700 : 400);
      const ukey = keyOfName(rawName, wantW);
      const userBytes = st.userFonts.get(ukey) || null;
      return {
        refFont: ref && !ref.emb && ref.fontRef ? docFont(doc, ref.fontRef) : null,
        text: e.text, size: e.size, base: s.line.base + (e.dy || 0), x0: s.line.x + dx + (e.dx || 0), x1: s.line.x + s.line.w + dx + (e.dx || 0), align, color, emb: ref ? ref.emb : null, rawName,
        userKey: ukey, userBytes, userLabel: userBytes ? 'font file' : '', family: 'orig', bold: e.bold, forceSub: !!ref && e.bold !== ref.bold && !userBytes, pageH,
      };
    };
    const ids = new Map(items.map((it, k) => [it, `w${k}`]));
    const missing = new Set();
    const known = (it) => ({ own: it.s.own, skipBoxes: !it.s.own });
    // every row is written inside a tag, so the box is found again as one piece
    const emitBox = async (page, it, color, pageH, dx = 0) => {
      const o = optsFor(it, color, pageH, dx); const id = it.box || it.s.box || newBoxId();
      const gap = (it.s.gap || it.s.size * 1.3) * (it.e.size / it.s.size);
      for (const [k, text] of it.e.text.split('\n').entries()) {
        if (!text.trim()) continue; // an empty row keeps its space
        const plan = await planLine(wctx, { ...o, text, base: o.base + k * gap });
        page.pushOperators(PL.PDFOperator.of('BMC', [PL.PDFName.of(boxTag(id, (it.s.row || 0) + k, o.align))]));
        emitLine(wctx, page, plan);
        page.pushOperators(PL.PDFOperator.of('EMC'));
        plan.missing.forEach((m) => missing.add(m));
      }
    };
    let vec = null;
    if ((pg.rotate || 0) % 360) {
      // a rotated page: find the old words in display coordinates, then write the new ones
      // inside a transform that turns the page's display back into its own orientation
      try {
        const T = vp1.transform;
        const text = pageContentText(PL, doc, lp);
        const olds = items.filter((it) => !it.s.isNew);
        vec = olds.length
          ? planVectorErase(PL, doc, lp, olds.map((it) => ({ ...known(it), id: ids.get(it), x0: it.s.line.x, x1: it.s.line.x + it.s.line.w, y: it.s.line.base, size: it.s.size, text: it.s.line.str })), text, st.stdFont, T)
          : { ok: true, content: null, forms: [], colors: {} };
        if (vec.ok) {
          if (vec.content !== null) setPageContent(PL, doc, lp, vec.content);
          (vec.forms || []).forEach((f) => setFormContent(PL, doc, f.ref, f.stream, f.content));
          const C = mulM([1, 0, 0, -1, 0, vp1.height], invM(T));
          lp.pushOperators(PL.pushGraphicsState(), PL.concatTransformationMatrix(...C));
          for (const it of items) {
            await emitBox(lp, it, it.e.color || vec.colors[ids.get(it)] || [0, 0, 0], vp1.height);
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
          ? planVectorErase(PL, doc, lp, olds.map((it) => ({ ...known(it), id: ids.get(it), x0: it.s.line.x + view0[0], x1: it.s.line.x + it.s.line.w + view0[0], y: view0[3] - it.s.line.base, size: it.s.size, text: it.s.line.str })), text, st.stdFont)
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
        await emitBox(lp, it, it.e.color || vec.colors[ids.get(it)] || [0, 0, 0], view0[3], view0[0]);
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
    items.flatMap((it) => (it.s.rows || [it.s]).map((s) => ({ s }))).forEach(({ s }) => { if (!s.isNew) { const px = s.size * SCALE; blendFill(ctx, canvas.width, canvas.height, s.line.x * SCALE - px * 0.04, s.line.base * SCALE - px, s.line.w * SCALE + px * 0.08, px * 1.35, 'auto'); } });
    const png = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const img = png && png.size < 1600000 ? await doc.embedPng(await png.arrayBuffer()) : await doc.embedJpg(await window.appHelpers.canvasToJpeg(canvas, 0.93));
    const outPage = doc.insertPage(n - 1, [vp1.width, vp1.height]);
    doc.removePage(n);
    outPage.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
    for (let k = 0; k < items.length; k++) {
      await emitBox(outPage, items[k], colors[k], vp1.height);
    }
    const changed = new Set(items.flatMap((it) => it.s.rows || [it.s]));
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
  $('#pe-fmt-done').addEventListener('click', () => endEdit(true, true));
  $('#pe-fmt-more').addEventListener('click', () => {
    const on = $('#pe-fmt').classList.toggle('more'); $('#pe-fmt-more').setAttribute('aria-expanded', String(on));
    if (st.editing) { showFmt(st.editing); keepInView(st.editing.el, $('#pe-fmt')); st.editing.el.focus({ preventScroll: true }); }
  });
  // my details: one click writes a saved name, position, phone ... where the cursor is
  function typeIn(state, range, value) {
    if (st.editing !== state) return;
    state.el.focus({ preventScroll: true });
    if (range) { const sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(range); }
    document.execCommand('insertText', false, value); state.restyle(); showFmt(state);
  }
  const caret = (state) => { const sl = window.getSelection(); return sl.rangeCount && state.el.contains(sl.anchorNode) ? sl.getRangeAt(0).cloneRange() : null; };
  $('#pe-fmt-sug').addEventListener('click', () => { const s = st.editing; if (s) typeIn(s, caret(s), $('#pe-fmt-sug').dataset.value); });
  $('#pe-fmt-me').addEventListener('click', () => {
    const state = st.editing; if (!state) return; const at = caret(state); const list = detailsFor(state.label); const r = $('#pe-fmt-me').getBoundingClientRect();
    const setUp = () => openDetails(() => { if (st.editing === state) { showFmt(state); typeIn(state, at, ''); } });
    if (list.length < 2) { setUp(); return; } // nothing saved yet
    openMenu(r.left, r.bottom + 4, [...list.map((d) => ({ label: d.value, key: d.label, fn: () => typeIn(state, at, d.value) })), '-', { label: T('Change my details…', 'แก้ข้อมูลของฉัน…'), fn: setUp }]);
  });
  // any font hosted on the site, for the text being edited: the same choice on every device
  const pick = $('#pe-fmt-pick');
  if (pick) {
    pick.append(...fontOptions(document.documentElement.lang === 'th'));
    pick.addEventListener('change', async () => {
      const state = st.editing; if (!state) return;
      const id = pick.value;
      if (id) { try { await loadSiteFont(id); } catch (e) { toast(e.message, 'error'); pick.value = state.pick || ''; return; } }
      if (st.editing !== state) return;
      state.pick = id || null; fmtChange(); state.el.focus();
    });
  }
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
  $('#pe-fmt').addEventListener('mousedown', (e) => { if (!e.target.closest('input, select')) e.preventDefault(); });

  // ---------------------------------------------------------------- pictures
  function imgPointer(e, n, i, img, d, vp) {
    if (st.tool !== 'edit') return;
    e.preventDefault(); e.stopPropagation();
    endEdit(true); clearSel();
    if (!st.selImg || st.selImg.n !== n || st.selImg.i !== i) { st.selImg = { n, i, img }; redrawAllMarks(); showImgBar(); return; }
    const z = st.zoom; const sx = e.clientX, sy = e.clientY;
    const resizing = e.target.classList.contains('pe-handle');
    const bb = img.bbox; const bw = bb[2] - bb[0], bh = bb[3] - bb[1];
    const edit = {};
    const move = (mv) => {
      const ddx = (mv.clientX - sx) / z, ddy = (mv.clientY - sy) / z;
      if (resizing) { const f = Math.max(0.05, ((bw + ddx) / bw + (bh + ddy) / bh) / 2); edit.scale = f; edit.dx = (bw * (f - 1)) / 2; edit.dy = -(bh * (f - 1)) / 2; edit.dragged = true; }
      else {
        let mx = ddx, my = ddy;
        if (mv.shiftKey) { if (Math.abs(mx) > Math.abs(my)) my = 0; else mx = 0; }
        const r0 = vp.convertToViewportRectangle(bb); const bx = Math.min(r0[0], r0[2]) / z, by = Math.min(r0[1], r0[3]) / z, bw0 = Math.abs(r0[2] - r0[0]) / z, bh0 = Math.abs(r0[3] - r0[1]) / z;
        const sn = snap(n, { x: bx + mx, y: by + my, w: bw0, h: bh0, ys: [0, bh0 / 2, bh0] }, img, mv.altKey);
        mx = sn.x - bx; my = sn.y - by;
        edit.dx = mx; edit.dy = -my; edit.dragged = Math.abs(mx) + Math.abs(my) > 1;
      }
      const nb = editedBox(img, edit); const r = vp.convertToViewportRectangle(nb);
      d.style.left = `${Math.min(r[0], r[2])}px`; d.style.top = `${Math.min(r[1], r[3])}px`; d.style.width = `${Math.abs(r[2] - r[0])}px`; d.style.height = `${Math.abs(r[3] - r[1])}px`;
      showImgBar();
    };
    const up = async () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      clearGuides();
      if (edit.dragged) { delete edit.dragged; await imgEdit(edit, true); }
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }
  // keepSel: the picture stays selected afterwards (moving, nudging), so it can be moved again
  async function imgEdit(e, keepSel = false) {
    const sel = st.selImg; if (!sel) return;
    st.selImg = null; hideImgBar();
    const ok = await commit('Updating picture…', (doc) => applyImageEdits(PL, doc, { [sel.n]: { [sel.i]: e } }), [sel.n]);
    if (ok && keepSel && !e.del) {
      const imgs = await getImgs(sel.n);
      if (imgs[sel.i]) { st.selImg = { n: sel.n, i: sel.i, img: imgs[sel.i] }; drawMarks(sel.n); }
    }
  }
  function showImgBar() {
    const bar = $('#pe-imgbar'); const sel = st.selImg; if (!sel) return;
    const box = $('.pe-imgbox.sel'); if (!box) return;
    placeBar(bar, box.getBoundingClientRect());
  }
  const hideImgBar = () => { $('#pe-imgbar').classList.remove('show'); undock(); };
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
      if (st.editing && st.editing.el.contains(e.target)) return; // a click in the open box only moves the cursor
      const r = p.ov.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const tool = st.tool;
      if (tool === 'edit') { const typing = !!st.editing; endEdit(true); if (st.selImg) { st.selImg = null; hideImgBar(); redrawAllMarks(); } if (!typing && e.pointerType === 'mouse') marquee(e, n); return; }
      if (tool === 'text') { e.preventDefault(); if (!st.segs[n]) await getSegs(n); beginEdit(n, null, [x / st.zoom, y / st.zoom]); return; }
      if (tool === 'place' && st.pendingImage) { e.preventDefault(); await placePicture(n, x, y); return; }
      if (tool === 'note') { e.preventDefault(); openNoteBox(n, x, y, e.clientX, e.clientY); return; }
      if (tool === 'stamp') { e.preventDefault(); await placeStamp(n, x, y); return; }
      if (tool === 'measure') { e.preventDefault(); measureDown(e, n, x, y); return; }
      if (!['highlight', 'draw', 'box', 'whiteout', 'strike', 'underline', 'strikeout', 'ellipse', 'arrow', 'link'].includes(tool)) return;
      e.preventDefault();
      p.ov.setPointerCapture(e.pointerId);
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg'); svg.setAttribute('class', 'pe-sketch'); svg.setAttribute('width', r.width); svg.setAttribute('height', r.height);
      const shape = document.createElementNS(svgNS, tool === 'draw' ? 'polyline' : tool === 'ellipse' ? 'ellipse' : tool === 'arrow' ? 'line' : 'rect');
      const col = st.color;
      if (tool === 'draw') { shape.setAttribute('fill', 'none'); shape.setAttribute('stroke', col); shape.setAttribute('stroke-width', st.width * st.zoom); shape.setAttribute('stroke-linecap', 'round'); shape.setAttribute('stroke-linejoin', 'round'); }
      else if (tool === 'highlight') { shape.setAttribute('fill', '#facc15'); shape.setAttribute('fill-opacity', '0.4'); }
      else if (tool === 'whiteout') { shape.setAttribute('fill', '#ffffff'); shape.setAttribute('stroke', '#94a3b8'); shape.setAttribute('stroke-dasharray', '4 3'); }
      else if (tool === 'underline' || tool === 'strikeout' || tool === 'link') { shape.setAttribute('fill', tool === 'link' ? 'rgba(31,95,191,.08)' : 'rgba(225,29,72,.06)'); shape.setAttribute('stroke', tool === 'link' ? '#1F5FBF' : col); shape.setAttribute('stroke-dasharray', '4 3'); }
      else if (tool === 'arrow') { shape.setAttribute('stroke', col); shape.setAttribute('stroke-width', st.width * st.zoom); shape.setAttribute('stroke-linecap', 'round'); }
      else { shape.setAttribute('fill', 'none'); shape.setAttribute('stroke', col); shape.setAttribute('stroke-width', st.width * st.zoom); }
      svg.appendChild(shape); p.ov.appendChild(svg);
      const pts = [[x, y]];
      let x1 = x, y1 = y;
      const upd = () => {
        if (tool === 'draw') shape.setAttribute('points', pts.map((q) => q.join(',')).join(' '));
        else if (tool === 'ellipse') { shape.setAttribute('cx', (x + x1) / 2); shape.setAttribute('cy', (y + y1) / 2); shape.setAttribute('rx', Math.abs(x1 - x) / 2); shape.setAttribute('ry', Math.abs(y1 - y) / 2); }
        else if (tool === 'arrow') { shape.setAttribute('x1', x); shape.setAttribute('y1', y); shape.setAttribute('x2', x1); shape.setAttribute('y2', y1); }
        else { shape.setAttribute('x', Math.min(x, x1)); shape.setAttribute('y', Math.min(y, y1)); shape.setAttribute('width', Math.abs(x1 - x)); shape.setAttribute('height', Math.abs(y1 - y)); }
      };
      upd();
      const move = (mv) => { x1 = mv.clientX - r.left; y1 = mv.clientY - r.top; if (tool === 'draw') pts.push([x1, y1]); upd(); };
      const up = async () => {
        p.ov.removeEventListener('pointermove', move); p.ov.removeEventListener('pointerup', up);
        if (tool === 'arrow' ? Math.hypot(x1 - x, y1 - y) < 6 : tool !== 'draw' && (Math.abs(x1 - x) < 3 || Math.abs(y1 - y) < 3)) { svg.remove(); return; }
        if (tool === 'draw' && pts.length < 2) { svg.remove(); return; }
        const pdfPts = [];
        for (const q of (tool === 'draw' ? pts : [[x, y], [x1, y1]])) pdfPts.push(await toPdf(n, q[0], q[1]));
        const c = hexToRgb(col);
        if (tool !== 'whiteout') {
          // highlight, pen and box are real PDF comments: other readers list them and can reply
          const [a, b] = pdfPts; const box = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), width: Math.abs(b[0] - a[0]), height: Math.abs(b[1] - a[1]) };
          if (tool === 'link') {
            const target = askLinkTarget(); if (!target) { svg.remove(); return; }
            const ok = await commit('Adding link…', (doc) => { addLink(PL, doc, n - 1, box, target.page !== undefined ? target.page : target.url); }, [n]);
            svg.remove(); if (ok) toast(target.url ? `Link to ${target.url} added.` : `Link to page ${target.page + 1} added.`); return;
          }
          const lines = tool === 'underline' || tool === 'strikeout' ? await markupLines(n, Math.min(x, x1), Math.min(y, y1), Math.max(x, x1), Math.max(y, y1)) : null;
          const key = await commit('Adding comment…', (doc) => {
            const ref = tool === 'underline' || tool === 'strikeout' ? addTextMarkup(PL, doc, n - 1, lines && lines.length ? lines : [box], tool === 'underline' ? 'Underline' : 'StrikeOut', { color: c })
              : tool === 'ellipse' ? addCircle(PL, doc, n - 1, box, { color: c, width: st.width })
              : tool === 'arrow' ? addArrow(PL, doc, n - 1, a, b, { color: c, width: st.width })
              : tool === 'draw' ? addInk(PL, doc, n - 1, pdfPts, { color: c, width: st.width })
              : tool === 'highlight' ? addHighlight(PL, doc, n - 1, box)
                : addSquare(PL, doc, n - 1, box, { color: c, width: st.width });
            return { info: ref.toString() };
          }, [n]);
          svg.remove();
          if (typeof key === 'string') { st.selAnn = key; await refreshAnnots(); }
          return;
        }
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

  // the text lines a drag box covers, each cut to the box, as PDF boxes (for underline / strike-out)
  async function markupLines(n, sx0, sy0, sx1, sy1) {
    try {
      const pg = await st.pdf.getPage(n); if ((pg.rotate || 0) % 360) return null;
      const segs = await getSegs(n); const z = st.zoom; const out = [];
      const x0 = sx0 / z, x1 = sx1 / z, y0 = sy0 / z, y1 = sy1 / z;
      for (const sg of segs) {
        const l = sg.line; const top = l.base - l.size * 0.82, bot = l.base + l.size * 0.22;
        if (bot < y0 || top > y1 || l.x + l.w < x0 || l.x > x1) continue;
        const a = Math.max(l.x, x0), b = Math.min(l.x + l.w, x1); if (b - a < 1) continue;
        const p0 = await toPdf(n, a * z, bot * z), p1 = await toPdf(n, b * z, top * z);
        out.push({ x: Math.min(p0[0], p1[0]), y: Math.min(p0[1], p1[1]), width: Math.abs(p1[0] - p0[0]), height: Math.abs(p1[1] - p0[1]) });
      }
      return out;
    } catch (_) { return null; }
  }
  // where a new link goes: a web address, an e-mail address, or a page number
  function askLinkTarget() {
    const v = (window.prompt(`Link to a web address (https://…), an e-mail address, or a page number (1–${st.pdf.numPages}):`, 'https://') || '').trim();
    if (!v || v === 'https://') return null;
    if (/^\d+$/.test(v)) { const pn = +v; if (pn < 1 || pn > st.pdf.numPages) { toast(`There is no page ${pn}.`, 'error'); return null; } return { page: pn - 1 }; }
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return { url: `mailto:${v}` };
    let u = v; if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = `https://${u}`;
    if (!/^(https?|mailto|tel):/i.test(u)) { toast('Only web, e-mail and phone links can be added.', 'error'); return null; }
    try { new URL(u); } catch (_) { toast('That address does not look right.', 'error'); return null; }
    return { url: u };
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
    $('#pe-sign-type').addEventListener('input', async () => {
      try { await loadSiteFont('Charmonman', 'UPM Signature'); } catch (e) { toast(e.message, 'error'); return; }
      ctx.clearRect(0, 0, cv.width, cv.height);
      const t = $('#pe-sign-type').value; sig.has = !!t.trim();
      ctx.fillStyle = $('#pe-sign-color').value; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
      ctx.font = '700 64px "UPM Signature"';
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
      await saver.keep(t.toDataURL('image/png'));
      place(bytes);
    });
    const place = (bytes) => {
      st.pendingImage = { bytes, type: 'png', width: 150 };
      $('#pe-sign').classList.remove('show');
      setTool('place');
      toast('Click on the page where the signature should go.');
    };
    // the saved signature goes straight to the page, no drawing needed
    const saver = signatureSaver($('#pe-sign-ok').parentElement, (url) => place(Uint8Array.from(atob(url.split(',')[1]), (ch) => ch.charCodeAt(0))));
    $('#pe-sign-cancel').addEventListener('click', () => saver.refresh());
  })();

  // ---------------------------------------------------------------- tools
  function setTool(t) {
    if (t !== st.tool) endEdit(true);
    clearSel();
    st.tool = t;
    if (t !== 'edit') { st.selImg = null; hideImgBar(); }
    $$('#pe-strip [data-pt]').forEach((b) => b.classList.toggle('on', b.dataset.pt === t || (t === 'place' && b.dataset.pt === 'sign')));
    root.dataset.pt = t;
    $('#pe-toolopts').classList.toggle('show', ['draw', 'box', 'ellipse', 'arrow', 'underline', 'strikeout'].includes(t));
    $$('#pe-markmenu [data-pt]').forEach((b) => b.classList.toggle('on', b.dataset.pt === t));
    const mk = $('#pe-markbtn'); if (mk) mk.classList.toggle('on', MARK_TOOLS.includes(t));
    $('#pe-stampbox').classList.toggle('show', t === 'stamp' && !!st.bytes); if (t === 'stamp') renderStampBox();
    $('#pe-measbar').classList.toggle('show', t === 'measure' && !!st.bytes); if (t !== 'measure') measureCancel(); else measureRead('');
    redrawAllMarks();
    const hint = { stamp: 'Click on the page to place the stamp.', measure: 'Distance: drag a line. Area / perimeter: click the corners, double-click to finish.', note: 'Click where the comment should go.', edit: T('Click text to select it, click again to change it. Click a dotted line to fill it in.', 'คลิกข้อความเพื่อเลือก คลิกอีกครั้งเพื่อแก้ คลิกเส้นประเพื่อกรอกข้อมูล'), text: T('Click anywhere on the page to add text. On a dotted line it lines up by itself.', 'คลิกตรงไหนก็ได้เพื่อเพิ่มข้อความ ถ้าคลิกบนเส้นประ ข้อความจะวางตรงเส้นให้เอง'), highlight: 'Drag over the text to highlight it.', draw: 'Draw on the page.', box: 'Drag to draw a box.', ellipse: 'Drag to draw an oval.', arrow: 'Drag from the start to the point of the arrow.', underline: 'Drag over the text to underline it.', strikeout: 'Drag over the text to strike it out.', link: 'Drag a box over the text or area that should be clickable.', whiteout: 'Drag over anything to cover it with white.', place: 'Click on the page to place it.' }[t];
    if (hint && st.bytes) { $('#pe-hint').textContent = hint; clearTimeout(setTool.t); setTool.t = setTimeout(() => { $('#pe-hint').textContent = ''; }, 4500); }
  }
  const MARK_TOOLS = ['underline', 'strikeout', 'ellipse', 'arrow', 'link'];
  (() => {
    const btn = $('#pe-markbtn'), menu = $('#pe-markmenu'); if (!btn || !menu) return;
    const close = () => { menu.classList.remove('show'); btn.setAttribute('aria-expanded', 'false'); };
    btn.addEventListener('click', (e) => { e.stopPropagation(); if (!st.bytes) { openPicker(); return; } const open = !menu.classList.contains('show'); menu.classList.toggle('show', open); btn.setAttribute('aria-expanded', String(open)); if (open) { const r = btn.getBoundingClientRect(); menu.style.top = `${r.top}px`; menu.style.left = `${r.right + 8}px`; const f = menu.querySelector('button'); if (f) f.focus(); } });
    menu.addEventListener('click', (e) => { const b = e.target.closest('[data-pt]'); if (!b) return; setTool(b.dataset.pt); close(); });
    menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); btn.focus(); } });
    document.addEventListener('pointerdown', (e) => { if (!menu.contains(e.target) && e.target !== btn && !btn.contains(e.target)) close(); });
  })();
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
      const cv = document.createElement('canvas'); cv.width = 140; cv.height = 181; t.appendChild(cv);
      const lab = document.createElement('div'); lab.className = 'pe-thumb-n'; lab.textContent = n; t.appendChild(lab);
      const bar = document.createElement('div'); bar.className = 'pe-thumb-bar';
      const mk = (txt, title, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt; b.title = title; b.setAttribute('aria-label', title); b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); return b; };
      bar.append(
        mk('⟳', 'Rotate page', () => pageOps.rotate(n)),
        mk('⧉', 'Duplicate page', () => pageOps.duplicate(n)),
        mk('✕', 'Delete page', () => pageOps.remove(n)),
      );
      t.appendChild(bar);
      t.addEventListener('click', () => goPage(n));
      box.appendChild(t);
    }
    markThumb();
    // draw each thumbnail when it comes into view (a long document has hundreds)
    if (thumbIo) thumbIo.disconnect();
    thumbIo = new IntersectionObserver((ents) => ents.forEach((e) => { if (e.isIntersecting) { thumbIo.unobserve(e.target); drawThumb(e.target); } }), { root: box.closest('.pe-panel'), rootMargin: '400px 0px' });
    [...box.children].forEach((t) => thumbIo.observe(t));
  }
  let thumbIo = null;
  async function drawThumb(t) {
    const n = +t.dataset.n; const doc = st.pdf; if (!doc || n > doc.numPages) return;
    try {
      const pg = await doc.getPage(n);
      const vp = pg.getViewport({ scale: 140 / pg.getViewport({ scale: 1 }).width });
      const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height;
      await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      if (doc !== st.pdf) return;
      const old = t.querySelector('canvas'); if (old) old.replaceWith(cv); else t.prepend(cv);
      t.dataset.drawn = '1';
    } catch (_) { /* the document changed meanwhile */ }
  }
  function redrawThumb(n) {
    const t = $(`.pe-thumb[data-n="${n}"]`); if (!t) return;
    if (thumbIo) { thumbIo.unobserve(t); thumbIo.observe(t); } // drawn again when visible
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




  // ---------------------------------------------------------------- paragraph editing
  // Lines of one paragraph (same font and size, one under the other at an even spacing, lined up
  // on the left, centre or right) are edited together in one box. The box wraps the text with the
  // PDF's own font, Thai words included (the browser's line breaking), and each line as you see
  // it is written back into the PDF at exactly that place.
  function paragraphOf(n, s) {
    const boxed = (q) => q.box && (st.segs[n] || []).some((o) => o !== q && o.box === q.box); // rows of a text box are edited in that box
    const segs = (st.segs[n] || []).filter((q) => !q.isNew && !boxed(q));
    if (!s || s.isNew || !segs.includes(s)) return null;
    const same = (q) => q !== s && q.rawName === s.rawName && Math.abs(q.size - s.size) < 0.35 && !!q.bold === !!s.bold;
    const lined = (a, b) => Math.abs(a.line.x - b.line.x) < 2.5 || Math.abs(a.line.x + a.line.w / 2 - (b.line.x + b.line.w / 2)) < 2.5 || Math.abs(a.line.x + a.line.w - (b.line.x + b.line.w)) < 2.5;
    const alone = (q) => !segs.some((o) => o !== q && Math.abs(o.line.base - q.line.base) < q.size * 0.4 && o.line.x < q.line.x + q.line.w + q.size && o.line.x + o.line.w > q.line.x - q.size);
    if (!alone(s)) return null;
    const step = (cur, dir, gap) => segs.filter((q) => same(q) && lined(q, cur) && alone(q)).map((q) => ({ q, g: (q.line.base - cur.line.base) * dir }))
      .filter(({ g }) => g > cur.size * 0.9 && g < cur.size * 2.3 && (!gap || Math.abs(g - gap) < gap * 0.15)).sort((a, b) => a.g - b.g)[0];
    const lines = [s]; let gap = 0;
    for (const dir of [1, -1]) {
      let cur = s;
      for (;;) { const nx = step(cur, dir, gap); if (!nx) break; if (!gap) gap = nx.g; if (dir > 0) lines.push(nx.q); else lines.unshift(nx.q); cur = nx.q; }
    }
    if (lines.length < 2) return null;
    const left = Math.min(...lines.map((q) => q.line.x)), right = Math.max(...lines.map((q) => q.line.x + q.line.w));
    const lefts = lines.every((q) => Math.abs(q.line.x - lines[0].line.x) < 2.5);
    const rights = lines.every((q) => Math.abs(q.line.x + q.line.w - right) < 2.5);
    const centres = lines.every((q) => Math.abs(q.line.x + q.line.w / 2 - (left + right) / 2) < 2.5);
    const align = lefts ? 'left' : rights ? 'right' : centres ? 'center' : 'left';
    return { lines, gap, left, right, align };
  }
  // join the old lines into one text: a short line ends a paragraph (a hard break), a full line
  // flows on; Thai joins without a space, other scripts with one
  function joinLines(para, n) {
    const W = para.right - para.left; let out = '';
    // a block much narrower than the page's text (an address, a signature block) keeps its lines
    const all = st.segs[n] || []; const textW = all.length ? Math.max(...all.map((q) => q.line.x + q.line.w)) - Math.min(...all.map((q) => q.line.x)) : W;
    const block = W < textW * 0.45;
    para.lines.forEach((q, k) => {
      const t = q.text.replace(/\u0000/g, '').trim();
      if (k === 0) { out = t; return; }
      const prev = para.lines[k - 1];
      const hard = block || (prev.line.w < W * 0.72 && para.align === 'left');
      const thai = /[\u0E00-\u0E7F]$/.test(out) && /^[\u0E00-\u0E7F]/.test(t);
      out += hard ? `\n${t}` : (thai ? '' : ' ') + t;
    });
    return out;
  }
  async function beginPara(n, s) {
    await endEdit(true);
    const para = paragraphOf(n, s); if (!para) { beginEdit(n, s); return; }
    if (para.lines.some((q) => /\u0000/.test(q.text) || q.hidden)) { toast('Some characters in this paragraph are not named in the PDF; edit those lines one by one first.', 'warn'); beginEdit(n, s); return; }
    const p = pageEl(n); const z = st.zoom; const first = para.lines[0];
    const ed = document.createElement('div');
    ed.className = 'pe-edit pe-para';
    try { ed.contentEditable = 'plaintext-only'; } catch (_) { ed.contentEditable = 'true'; }
    if (ed.contentEditable !== 'plaintext-only') ed.contentEditable = 'true';
    ed.spellcheck = false;
    ed.textContent = joinLines(para, n);
    const top = (first.line.base - first.size * 0.95) * z;
    const bg = paperColor(p, para.left * z, top, (para.right - para.left) * z, (para.lines[para.lines.length - 1].line.base - first.line.base + first.size * 1.3) * z);
    const state = { n, s: first, para, el: ed, isPara: true, size: first.size, bold: first.bold, color: '#000000', align: 'auto', colorTouched: false, fontCss: null, orig: ed.textContent };
    const style = () => {
      const px = state.size * z;
      ed.style.font = state.fontCss ? state.fontCss.font(px) : `${state.bold ? 700 : 400} ${px}px sans-serif`;
      if (state.bold !== first.bold) ed.style.fontWeight = state.bold ? '700' : '400';
      if (state.pick) { ed.style.fontFamily = `"${state.pick}"`; ed.style.fontWeight = state.bold ? '700' : '400'; }
      ed.style.color = state.color;
      ed.style.lineHeight = `${para.gap * (state.size / first.size) * z}px`;
      ed.style.textAlign = state.align === 'auto' ? para.align : state.align;
    };
    ed.style.cssText = `left:${para.left * z}px;top:${top + (first.size * 0.95 - para.gap * 0.8) * z}px;width:${(para.right - para.left) * z + 2}px;height:auto;min-height:${para.gap * z}px;white-space:pre-wrap;overflow-wrap:break-word;background:${bg};`;
    style();
    // the first baseline of the box must sit on the first line's baseline: measured after layout
    p.ov.appendChild(ed);
    st.editing = state; state.restyle = () => { style(); alignBox(); };
    const alignBox = () => {
      const rg = document.createRange(); const tn = ed.firstChild; if (!tn || tn.nodeType !== 3 || !tn.length) return;
      rg.setStart(tn, 0); rg.setEnd(tn, 1); const r = rg.getBoundingClientRect(); const o = p.ov.getBoundingClientRect();
      // a glyph box's bottom is about 0.25 em under the baseline for most fonts
      const baseNow = (r.bottom - o.top) / z - state.size * 0.22;
      const cur = parseFloat(ed.style.top) || 0; ed.style.top = `${cur + (first.line.base - baseNow) * z}px`;
    };
    alignBox();
    $$('.pe-line', p.ov).forEach((d) => d.classList.add('dim'));
    para.lines.forEach((q) => { const c = document.createElement('div'); c.className = 'pe-paracover'; const b = lineBox(q); c.style.cssText = `left:${b.x * z - 1}px;top:${b.y * z}px;width:${b.w * z + 2}px;height:${b.h * z}px;background:${bg}`; p.ov.insertBefore(c, ed); });
    showFmt(state);
    ed.focus();
    const range = document.createRange(); range.selectNodeContents(ed); range.collapse(false); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    ed.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); endEdit(false); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); endEdit(true); }
      else if (e.key === 'Enter') { e.preventDefault(); document.execCommand('insertText', false, '\n'); }
    });
    ed.addEventListener('paste', (e) => { e.preventDefault(); document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text')); });
    try {
      const pg = await st.pdf.getPage(n);
      const ink = await inkColor(n, first);
      let fontCss = null; try { if (first.fontName) fontCss = await resolveFont(pg, first.fontName, {}); } catch (_) { fontCss = null; }
      if (st.editing !== state) return;
      state.fontCss = fontCss; if (!state.colorTouched && ink) state.color = rgbToHex(ink);
      style(); alignBox(); showFmt(state);
    } catch (_) { /* the basic box still works */ }
  }
  // the lines exactly as the box shows them: text, left edge and baseline (page units)
  function visualLines(ed, p) {
    const out = []; const o = p.ov.getBoundingClientRect(); const z = st.zoom;
    const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
    const graphemes = (t) => (seg ? [...seg.segment(t)].map((g) => [g.segment, g.index]) : [...t].reduce((a, ch) => { a.push([ch, a.length ? a[a.length - 1][1] + a[a.length - 1][0].length : 0]); return a; }, []));
    let cur = null; const rg = document.createRange();
    const push = () => { if (cur) { cur.text = cur.text.replace(/\s+$/, ''); out.push(cur); } cur = null; };
    let hardPending = false;
    const walk = (node) => {
      for (const c of node.childNodes) {
        if (c.nodeType === 1 && c.nodeName === 'BR') { if (!cur) out.push({ text: '', hard: true }); push(); hardPending = true; continue; }
        if (c.nodeType === 1) { const block = /^(DIV|P)$/.test(c.nodeName); if (block && cur) push(); walk(c); if (block) push(); continue; }
        if (c.nodeType !== 3) continue;
        for (const [g, i] of graphemes(c.data)) {
          if (g === '\n') { if (!cur && hardPending) out.push({ text: '', hard: true }); push(); hardPending = true; continue; }
          rg.setStart(c, i); rg.setEnd(c, i + g.length);
          const rs = rg.getClientRects(); const r = rs[rs.length - 1] || rg.getBoundingClientRect();
          if (cur && r.top > cur.top + cur.h * 0.5) push();
          if (!cur) { if (/^\s$/.test(g)) continue; cur = { text: '', left: (r.left - o.left) / z, top: r.top, h: r.height || 1 }; hardPending = false; }
          cur.text += g;
        }
      }
    };
    walk(ed); push();
    return out;
  }
  async function endPara(state, keep) {
    st.editing = null; hideFmt();
    const p = pageEl(state.n); const { para } = state; const first = para.lines[0];
    const lines = keep ? visualLines(state.el, p) : null;
    const text = state.el.innerText;
    state.el.remove(); $$('.pe-paracover', p.ov).forEach((d) => d.remove());
    $$('.pe-line', p.ov).forEach((d) => d.classList.remove('dim'));
    const changed = text.replace(/\s+/g, ' ').trim() !== state.orig.replace(/\s+/g, ' ').trim() || state.size !== first.size || state.bold !== first.bold || state.colorTouched || state.align !== 'auto' || !!state.pick;
    if (!keep || !changed) return;
    const gap = para.gap * (state.size / first.size);
    const color = state.colorTouched ? hexToRgb(state.color) : null;
    const items = []; let k = 0;
    for (const L of lines) {
      const base = first.line.base + k * gap; k++;
      if (!L.text) continue; // an empty line keeps its space
      const e = { text: L.text, size: state.size, bold: state.bold, align: 'left', color };
      const old = para.lines[items.filter((it) => !it.s.isNew).length];
      if (old && items.length < para.lines.length) { e.dx = L.left - old.line.x; e.dy = base - old.line.base; items.push({ s: old, e }); }
      else {
        const tpl = para.lines[para.lines.length - 1];
        items.push({ s: { id: 'new', isNew: true, tpl, text: '', size: state.size, line: { x: L.left, w: 0, base, size: state.size, str: '', fontName: tpl.fontName }, rawName: tpl.rawName, emb: tpl.emb, bold: tpl.bold, fontName: tpl.fontName, autoAlign: 'left' }, e });
      }
    }
    // old lines no longer needed are erased
    const used = new Set(items.map((it) => it.s));
    para.lines.forEach((q) => { if (!used.has(q)) items.push({ s: q, e: { text: '', size: q.size, bold: q.bold, align: 'left', color: null } }); });
    const info = await commit('Changing paragraph…', async (doc) => { const f = await pickedFont(state); if (f) items.forEach((it) => { it.picFont = f; }); return writeLines(doc, state.n, items); }, [state.n]);
    if (info && info.raster) toast('This page could not be edited as text, so it was re-drawn as a sharp image with searchable text.', 'warn');
    else if (info && info.missing) toast(`Some characters (${info.missing}) are not in this PDF's copy of the font, so the closest match was used.`, 'warn');
    // runs into whatever is under it?
    const lastBase = first.line.base + (k - 1) * gap; const lastOld = para.lines[para.lines.length - 1].line.base;
    if (lastBase > lastOld + 1 && (st.segs[state.n] || []).some((q) => !para.lines.includes(q) && q.line.base > lastOld + 1 && q.line.base < lastBase + state.size && q.line.x < para.right && q.line.x + q.line.w > para.left)) {
      toast('The paragraph is longer now and runs into the text below it. Drag the lines below down, or make the text smaller.', 'warn');
    }
  }
  $('#pe-fmt-para').addEventListener('click', () => { const s0 = st.editing; if (!s0 || s0.isPara) return; const { n, s: seg } = s0; endEdit(false).then(() => beginPara(n, seg)); });

  // ---------------------------------------------------------------- move text by dragging, alignment guides
  // A short click on a line edits it; dragging it moves the whole line (erased and written
  // again at the new place, in the same font). Edges, centres and baselines snap to other
  // lines, pictures and the page centre; Shift keeps the move straight, Alt turns snapping off.
  function clearGuides() { $$('.pe-guide').forEach((g) => g.remove()); }
  function guide(n, dir, at) {
    const p = pageEl(n); if (!p) return;
    const g = document.createElement('div'); g.className = `pe-guide ${dir}`;
    if (dir === 'v') g.style.left = `${at * st.zoom}px`; else g.style.top = `${at * st.zoom}px`;
    p.ov.appendChild(g);
  }
  function snapTargets(n, exclude) {
    const p = pageEl(n); const W = p.vp1.width, H = p.vp1.height;
    const xs = [W / 2], ys = [H / 2];
    const out = [].concat(exclude || []).flatMap((x) => (x.rows ? [x, ...x.rows] : [x]));
    for (const q of st.segs[n] || []) { if (out.includes(q)) continue; xs.push(q.line.x, q.line.x + q.line.w, q.line.x + q.line.w / 2); ys.push(q.line.base); }
    for (const img of st.imgs[n] || []) {
      if (img === exclude) continue;
      const r = p.vp1.convertToViewportRectangle(img.bbox); const x0 = Math.min(r[0], r[2]), x1 = Math.max(r[0], r[2]), y0 = Math.min(r[1], r[3]), y1 = Math.max(r[1], r[3]);
      if ((x1 - x0) * (y1 - y0) > W * H * 0.9) continue;
      xs.push(x0, x1, (x0 + x1) / 2); ys.push(y0, y1, (y0 + y1) / 2);
    }
    return { xs, ys };
  }
  // b: { x, y, w, h, ys: offsets from y that should line up (a baseline, or top/middle/bottom) }
  function snap(n, b, exclude, off) {
    clearGuides();
    if (off) return b;
    const T = snapTargets(n, exclude); const tol = 6 / st.zoom;
    let bx = null;
    for (const v of [b.x, b.x + b.w / 2, b.x + b.w]) for (const t of T.xs) { const d = t - v; if (Math.abs(d) <= tol && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d, t }; }
    let by = null;
    for (const o of b.ys || []) for (const t of T.ys) { const d = t - (b.y + o); if (Math.abs(d) <= tol && (!by || Math.abs(d) < Math.abs(by.d))) by = { d, t }; }
    const out = { ...b };
    if (bx) { out.x += bx.d; guide(n, 'v', bx.t); }
    if (by) { out.y += by.d; guide(n, 'h', by.t); }
    return out;
  }
  const lineBox = (s) => ({ x: s.line.x, y: s.line.base - s.size * 0.95, w: Math.max(2, s.line.w), h: s.size * 1.25 + ((s.n || 1) - 1) * (s.gap || 0) });
  // selecting, moving, duplicating and aligning lines and boxes
  const { isSel, select, clearSel, showSelBar, startEdit, duplicateSel, deleteSel, alignSel, copySel, marquee, linePointer } = makeTextSelect({
    $, $$, st, phone, pageEl, view, commit, writeLines, getSegs, getFonts, inkColor, lineBox, beginEdit, endEdit, setZoom, setTool, placeBar, undock, keepInView, snap, clearGuides, toast,
    dropPicture: () => { if (st.selImg) { st.selImg = null; hideImgBar(); redrawAllMarks(); } },
    menuOpen: () => menu.classList.contains('show'), idle: () => queue, writing: () => pending > 0,
  });

  // ---------------------------------------------------------------- right-click menus
  const menu = document.createElement('div'); menu.id = 'pe-ctx'; menu.className = 'pe-ctx'; menu.setAttribute('role', 'menu'); document.body.appendChild(menu);
  const closeMenu = () => { menu.classList.remove('show'); menu.textContent = ''; };
  function openMenu(x, y, items) {
    menu.textContent = '';
    for (const it of items) {
      if (!it) continue;
      if (it === '-') { const hr = document.createElement('div'); hr.className = 'pe-ctxsep'; menu.appendChild(hr); continue; }
      const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.className = it.danger ? 'danger' : '';
      const l = document.createElement('span'); l.textContent = it.label; b.appendChild(l);
      if (it.key) { const k = document.createElement('kbd'); k.textContent = it.key; b.appendChild(k); }
      b.disabled = !!it.disabled;
      b.addEventListener('click', () => { closeMenu(); it.fn(); });
      menu.appendChild(b);
    }
    menu.classList.add('show');
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = `${Math.max(4, Math.min(window.innerWidth - w - 4, x))}px`;
    menu.style.top = `${Math.max(4, Math.min(vis().bottom - h - 4, y))}px`;
    const first = $('button:not(:disabled)', menu); if (first) first.focus({ preventScroll: true });
  }
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#pe-ctx')) closeMenu(); }, true);
  document.addEventListener('keydown', (e) => {
    if (!menu.classList.contains('show')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); const bs = $$('button:not(:disabled)', menu); const i = bs.indexOf(document.activeElement);
      (bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length] || bs[0]).focus();
    }
  }, true);
  view().addEventListener('scroll', closeMenu, { passive: true });
  window.addEventListener('blur', closeMenu);

  // page operations shared by the menus, the thumbnails and the rail
  const pageOps = {
    rotate: (n, by = 90) => commit('Rotating…', (doc) => { const p = doc.getPage(n - 1); p.setRotation(degrees((p.getRotation().angle + by + 360) % 360)); }, 'all').then(() => goPage(n, false)),
    duplicate: (n) => commit('Duplicating…', async (doc) => { const [c] = await doc.copyPages(doc, [n - 1]); doc.insertPage(n, c); }, 'all').then(() => goPage(n + 1)),
    blankAfter: (n) => commit('Adding a page…', (doc) => { const ref = doc.getPage(n - 1).getSize(); doc.insertPage(n, [ref.width, ref.height]); }, 'all').then(() => goPage(n + 1)),
    remove: (n) => { if (st.pdf.numPages < 2) { toast('A PDF needs at least one page.', 'error'); return; } commit('Deleting…', (doc) => { doc.removePage(n - 1); }, 'all'); },
    extract: async (n) => {
      await endEdit(true); await queue;
      const src = await PDFDocument.load(st.bytes.slice(), { updateMetadata: false }); const out = await PDFDocument.create();
      const [c] = await out.copyPages(src, [n - 1]); out.addPage(c);
      const bytes = await out.save({ useObjectStreams: true });
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })); a.download = `${baseName(st.name)}_page${n}.pdf`;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      toast(`Page ${n} saved as its own PDF.`);
    },
  };
  const pageItems = (n) => [
    { label: 'Rotate page clockwise', fn: () => pageOps.rotate(n, 90) },
    { label: 'Rotate page anticlockwise', fn: () => pageOps.rotate(n, -90) },
    { label: 'Insert a blank page after', fn: () => pageOps.blankAfter(n) },
    { label: 'Duplicate page', fn: () => pageOps.duplicate(n) },
    { label: 'Save this page as a PDF', fn: () => pageOps.extract(n) },
    { label: 'Delete page', danger: true, fn: () => pageOps.remove(n), disabled: st.pdf && st.pdf.numPages < 2 },
  ];
  // page position (page units) -> PDF point
  const unitToPdf = (n, ux, uy) => toPdf(n, ux * st.zoom, uy * st.zoom);
  async function highlightBox(n, b, contents = '') {
    const [ax, ay] = await unitToPdf(n, b.x, b.y); const [bx2, by2] = await unitToPdf(n, b.x + b.w, b.y + b.h);
    const box = { x: Math.min(ax, bx2), y: Math.min(ay, by2), width: Math.abs(bx2 - ax), height: Math.abs(by2 - ay) };
    const key = await commit('Adding comment…', (doc) => ({ info: addHighlight(PL, doc, n - 1, box, { contents, author: getAuthor() || 'Guest' }).toString() }), [n]);
    if (typeof key === 'string') { st.selAnn = key; await refreshAnnots(); }
    return key;
  }
  function savePicture(sel) {
    (async () => {
      const pg = await st.pdf.getPage(sel.n); const sc = 3;
      const vp = pg.getViewport({ scale: sc }); const r = vp.convertToViewportRectangle(sel.img.bbox);
      const x = Math.max(0, Math.floor(Math.min(r[0], r[2]))), y = Math.max(0, Math.floor(Math.min(r[1], r[3])));
      const w = Math.ceil(Math.abs(r[2] - r[0])), h = Math.ceil(Math.abs(r[3] - r[1]));
      const full = document.createElement('canvas'); full.width = Math.ceil(vp.width); full.height = Math.ceil(vp.height);
      const fctx = full.getContext('2d'); fctx.fillStyle = '#fff'; fctx.fillRect(0, 0, full.width, full.height);
      await pg.render({ canvasContext: fctx, viewport: vp }).promise;
      const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); c.getContext('2d').drawImage(full, x, y, w, h, 0, 0, w, h);
      const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${baseName(st.name)}_p${sel.n}_picture${sel.i + 1}.png`;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    })().catch((err) => toast(`❌ ${err.message || err}`, 'error'));
  }
  view().addEventListener('contextmenu', (e) => {
    if (!st.bytes || e.target.closest('.pe-edit, input, textarea')) return; // typing: the browser's own menu (copy, paste ...)
    const pageDiv = e.target.closest('.pe-page'); if (!pageDiv) return;
    e.preventDefault(); endEdit(true);
    const n = +pageDiv.dataset.n; const p = pageEl(n);
    const r = p.ov.getBoundingClientRect(); const px = e.clientX - r.left, py = e.clientY - r.top;
    const ann = e.target.closest('.pe-annbox');
    const line = e.target.closest('.pe-line');
    const pic = e.target.closest('.pe-imgbox');
    if (ann) {
      const key = ann.dataset.key; const a = st.ann.top.find((x) => x.key === key);
      selectAnn(key);
      openMenu(e.clientX, e.clientY, [
        { label: 'Open in Comments', fn: () => selectAnn(key, true) },
        { label: 'Reply…', fn: () => selectAnn(key, true) },
        '-',
        ...['Accepted', 'Completed', 'Rejected', 'None'].map((s2) => ({ label: s2 === 'None' ? 'Clear status' : `Mark as ${s2}`, fn: () => changeStatus(key, s2), disabled: a && (a.status || 'None') === s2 })),
        '-',
        { label: 'Delete comment', key: 'Del', danger: true, fn: () => removeAnn(key) },
      ]);
      return;
    }
    if (line && line._seg) {
      const s = line._seg; const text = s.text.replace(/\u0000/g, '');
      const dup = { label: T('Duplicate', 'ทำสำเนา'), key: 'Ctrl+D', fn: duplicateSel };
      if (!isSel(n, s)) select(n, [s]);
      if (st.selText.length > 1) {
        openMenu(e.clientX, e.clientY, [dup, { label: 'Copy text', key: 'Ctrl+C', fn: () => copySel(true) }, '-', ...ALIGN.map(([k, label]) => ({ label, fn: () => alignSel(k) })), '-', { label: T('Delete', 'ลบ'), key: 'Del', danger: true, fn: deleteSel }]);
        return;
      }
      openMenu(e.clientX, e.clientY, [
        { label: 'Edit text', key: 'Enter', fn: () => startEdit(n, s) },
        paragraphOf(n, s) ? { label: 'Edit as paragraph (re-wraps)', fn: () => { clearSel(); beginPara(n, s); } } : null,
        dup,
        { label: 'Copy text', key: 'Ctrl+C', fn: () => copySel(true) },
        { label: 'Find & replace this text…', fn: () => { openFind(); $('#pe-find-q').value = text; } },
        '-',
        { label: 'Highlight this line', fn: () => highlightBox(n, lineBox(s)) },
        { label: 'Add a comment on this line…', fn: () => { const b = lineBox(s); const ox = p.ov.getBoundingClientRect(); openNoteBox(n, (b.x + b.w) * st.zoom + 4, b.y * st.zoom, ox.left + (b.x + b.w) * st.zoom, ox.top + b.y * st.zoom); } },
        '-',
        { label: 'Delete this line', key: 'Del', danger: true, fn: deleteSel },
      ]);
      return;
    }
    if (pic && pic._pic) {
      const sel = pic._pic; st.selImg = sel; redrawAllMarks();
      openMenu(e.clientX, e.clientY, [
        { label: 'Replace picture…', fn: () => { st.selImg = sel; $('#pe-img-replace').click(); } },
        { label: 'Flip horizontally', fn: () => { st.selImg = sel; imgEdit({ flipH: true }, true); } },
        { label: 'Flip vertically', fn: () => { st.selImg = sel; imgEdit({ flipV: true }, true); } },
        { label: 'Rotate 90°', fn: () => { st.selImg = sel; imgEdit({ rot: 90 }, true); } },
        { label: 'Save picture as PNG', fn: () => savePicture(sel) },
        '-',
        { label: 'Delete picture', key: 'Del', danger: true, fn: () => { st.selImg = sel; imgEdit({ del: true }); } },
      ]);
      return;
    }
    openMenu(e.clientX, e.clientY, [
      { label: 'Add text here', fn: async () => { if (!st.segs[n]) await getSegs(n); setTool('edit'); beginEdit(n, null, [px / st.zoom, py / st.zoom]); } },
      { label: 'Paste text here', fn: async () => {
        let t = ''; try { t = (await navigator.clipboard.readText()).replace(/\r\n?/g, '\n').trim(); } catch (_) { toast('Paste was not allowed. Use Add text here, then Ctrl+V.', 'warn'); return; }
        if (!t) return; if (!st.segs[n]) await getSegs(n); beginEdit(n, null, [px / st.zoom, py / st.zoom]);
        if (st.editing) { st.editing.el.textContent = t; const rg = document.createRange(); rg.selectNodeContents(st.editing.el); rg.collapse(false); const sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(rg); }
      } },
      { label: 'Add a comment here…', fn: () => openNoteBox(n, px, py, e.clientX, e.clientY) },
      '-',
      ...pageItems(n),
      '-',
      { label: 'Print…', key: 'Ctrl+P', fn: () => printDoc() },
    ]);
  });
  $('#pe-thumbs').addEventListener('contextmenu', (e) => {
    const t = e.target.closest('.pe-thumb'); if (!t || !st.bytes) return;
    e.preventDefault(); const n = +t.dataset.n;
    openMenu(e.clientX, e.clientY, [{ label: `Go to page ${n}`, fn: () => goPage(n) }, '-', ...pageItems(n)]);
  });

  // ---------------------------------------------------------------- comments (real PDF annotations)
  const TYPE_ICON = { Text: '🗨️', Highlight: '🖍️', Underline: 'U̲', StrikeOut: 'S̶', Squiggly: '〰️', Square: '▭', Circle: '◯', Ink: '✏️', FreeText: '🅃', Line: '╱', Polygon: '⬠', PolyLine: '⌇', Stamp: '🔖', Caret: '‸', FileAttachment: '📎' };
  const TYPE_NAME = { Text: 'Note', Highlight: 'Highlight', Underline: 'Underline', StrikeOut: 'Strike-out', Squiggly: 'Squiggly', Square: 'Box', Circle: 'Circle', Ink: 'Drawing', FreeText: 'Text box', Line: 'Line', Polygon: 'Shape', PolyLine: 'Lines', Stamp: 'Stamp', Caret: 'Insert', FileAttachment: 'Attachment' };
  const DONE = new Set(['Accepted', 'Completed', 'Rejected', 'Cancelled']);
  st.ann = { all: [], top: [] }; st.selAnn = null;
  $('#pe-author').value = getAuthor();
  $('#pe-author').addEventListener('change', () => setAuthor($('#pe-author').value.trim()));
  let annT = null;
  function refreshSide() { clearTimeout(annT); annT = setTimeout(() => { refreshAnnots(); renderOutline(); renderSigs(); }, 60); }
  async function refreshAnnots() {
    if (!st.bytes) return;
    try { st.ann = listAnnots(PL, await getLib()); } catch (err) { console.warn('[upmypdf] comments', err); st.ann = { all: [], top: [] }; }
    if (st.selAnn && !st.ann.top.some((a) => a.key === st.selAnn)) st.selAnn = null;
    renderComments();
    st.pages.forEach((p) => { if (p.rendered) drawAnnBoxes(p.n); });
  }
  async function drawAnnBoxes(n) {
    const p = pageEl(n); if (!p) return;
    $$('.pe-annbox', p.ov).forEach((d) => d.remove());
    const list = st.ann.top.filter((a) => a.page === n && !a.hidden && a.rect.length === 4);
    if (!list.length) return;
    const pg = await st.pdf.getPage(n); const vp = pg.getViewport({ scale: st.zoom });
    list.forEach((a) => {
      const r = vp.convertToViewportRectangle(a.rect);
      const d = document.createElement('div'); d.className = 'pe-annbox' + (a.key === st.selAnn ? ' sel' : ''); d.dataset.key = a.key;
      d.title = `${TYPE_NAME[a.subtype] || a.subtype}${a.author ? ` · ${a.author}` : ''}${a.contents ? `\n${a.contents.slice(0, 200)}` : ''}`;
      d.style.cssText = `left:${Math.min(r[0], r[2]) - 2}px;top:${Math.min(r[1], r[3]) - 2}px;width:${Math.abs(r[2] - r[0]) + 4}px;height:${Math.abs(r[3] - r[1]) + 4}px`;
      d.addEventListener('pointerdown', (e) => { if (st.tool !== 'edit' || e.button > 0) return; e.stopPropagation(); e.preventDefault(); endEdit(true); selectAnn(a.key, true); });
      p.ov.appendChild(d);
    });
  }
  function selectAnn(key, fromPage = false) {
    st.selAnn = key;
    $$('.pe-annbox').forEach((d) => d.classList.toggle('sel', d.dataset.key === key));
    $$('.pe-card').forEach((c) => c.classList.toggle('sel', c.dataset.key === key));
    const a = st.ann.top.find((x) => x.key === key); if (!a) return;
    if (fromPage) {
      showPanel('comments');
      const card = $(`.pe-card[data-key="${CSS.escape(key)}"]`);
      if (card) { card.scrollIntoView({ block: 'nearest' }); const t = $('.pe-rinput', card); if (t) setTimeout(() => t.focus(), 50); }
    } else if (a.page !== st.cur || !$(`.pe-annbox[data-key="${CSS.escape(key)}"]`)) goPage(a.page);
  }
  const fmtWhen = (d) => (d ? d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  function renderComments() {
    const list = $('#pe-clist'); list.textContent = '';
    const f = $('#pe-cfilter').value; const q = $('#pe-csearch').value.trim().toLowerCase();
    const shown = st.ann.top.filter((a) => {
      if (f === 'open' && DONE.has(a.status)) return false;
      if (f === 'done' && !DONE.has(a.status)) return false;
      if (q && ![a.contents, a.author, ...a.replies.map((r) => `${r.contents} ${r.author}`)].join(' ').toLowerCase().includes(q)) return false;
      return true;
    });
    const total = st.ann.top.length;
    const badge = $('#pe-ccount'); badge.textContent = total > 99 ? '99+' : total; badge.classList.toggle('show', total > 0);
    $('#pe-cempty').classList.toggle('hidden', total > 0);
    let lastPage = 0;
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    for (const a of shown) {
      if (a.page !== lastPage) { list.appendChild(el('div', 'pe-cpage', `Page ${a.page}`)); lastPage = a.page; }
      const card = el('div', 'pe-card' + (a.key === st.selAnn ? ' sel' : '')); card.dataset.key = a.key;
      const col = a.color && a.color.length >= 3 ? `rgb(${a.color.map((v) => Math.round(v * 255)).join(',')})` : '#facc15';
      card.style.borderLeftColor = col;
      const meta = el('div', 'pe-cmeta');
      meta.append(el('span', 'pe-ctype', TYPE_ICON[a.subtype] || '💬'), el('b', '', a.author || 'Unknown'), el('span', '', fmtWhen(a.date)));
      const act = el('span', 'pe-cact');
      const btn = (t, title, fn) => { const b = el('button', '', t); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); return b; };
      const stSel = el('select'); stSel.title = 'Status'; stSel.setAttribute('aria-label', 'Status');
      stSel.className = 'pe-cstate';
      STATES.forEach((s) => { const o = el('option', '', s === 'None' ? 'No status' : s); o.value = s; stSel.appendChild(o); });
      stSel.value = a.status || 'None';
      stSel.addEventListener('click', (e) => e.stopPropagation());
      stSel.addEventListener('change', () => changeStatus(a.key, stSel.value));
      act.append(btn('✎', 'Edit the comment', () => editCard(card, a)), btn('✕', 'Delete the comment and its replies', () => removeAnn(a.key)));
      meta.appendChild(act);
      card.appendChild(meta);
      if (a.status && a.status !== 'None') { const s = el('span', `pe-status ${a.status}`, `${a.status}${a.statusBy ? ` by ${a.statusBy}` : ''}`); card.appendChild(s); }
      card.appendChild(el('div', 'pe-ctext' + (a.contents ? '' : ' none'), a.contents || (a.subtype === 'Text' ? '(empty note)' : `${TYPE_NAME[a.subtype] || a.subtype}: no comment yet (✎ to add one)`)));
      for (const r of a.replies) {
        const rp = el('div', 'pe-reply');
        const rm = el('div', 'pe-cmeta'); rm.append(el('b', '', r.author || 'Unknown'), el('span', '', fmtWhen(r.date)));
        rm.appendChild(Object.assign(el('span', 'pe-cact'), {}));
        rm.lastChild.appendChild(btn('✕', 'Delete this reply', () => removeAnn(r.key)));
        rp.append(rm, el('div', 'pe-ctext', r.contents));
        card.appendChild(rp);
      }
      const row = el('div', 'pe-rrow'); const inp = el('input', 'pe-rinput'); inp.type = 'text'; inp.placeholder = 'Reply…'; inp.setAttribute('aria-label', 'Reply');
      const send = btn('➤', 'Post reply', () => postReply(a.key, inp.value));
      send.style.cssText = 'border:0;background:var(--pe-brand);color:#fff;border-radius:8px;width:34px;cursor:pointer';
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); postReply(a.key, inp.value); } });
      inp.addEventListener('click', (e) => e.stopPropagation());
      row.append(inp, send, stSel); card.appendChild(row);
      card.addEventListener('click', () => selectAnn(a.key));
      list.appendChild(card);
    }
    if (total && !shown.length) list.appendChild(el('p', 'pe-small pe-pempty', 'No comments match.'));
  }
  $('#pe-cfilter').addEventListener('change', renderComments);
  $('#pe-csearch').addEventListener('input', renderComments);
  const who = () => { const v = $('#pe-author').value.trim(); if (v) setAuthor(v); return v || 'Guest'; };
  async function annCommit(label, fn, page) { const ok = await commit(label, fn, page ? [page] : 'all'); if (ok) await refreshAnnots(); return ok; }
  async function postReply(key, text) {
    text = (text || '').trim(); if (!text) return;
    const a = st.ann.top.find((x) => x.key === key);
    st.selAnn = key;
    await annCommit('Posting reply…', (doc) => { addReply(PL, doc, key, text, who()); }, a && a.page);
  }
  async function changeStatus(key, state) {
    const a = st.ann.top.find((x) => x.key === key);
    st.selAnn = key;
    await annCommit('Setting status…', (doc) => { setStatus(PL, doc, key, state, who()); }, a && a.page);
  }
  async function removeAnn(key) {
    const a = st.ann.all.find((x) => x.key === key);
    if (a && !a.irt && (a.contents || a.replies.length) && !window.confirm('Delete this comment and its replies?')) return;
    st.selAnn = null;
    await annCommit('Deleting comment…', (doc) => { deleteAnnot(PL, doc, key); }, a && a.page);
  }
  function editCard(card, a) {
    const t = $('.pe-ctext', card); if (!t) return;
    const ta = document.createElement('textarea'); ta.rows = 3; ta.value = a.contents || '';
    const row = document.createElement('div'); row.className = 'pe-rrow';
    const mk = (txt, cls, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = `pe-btn ${cls} sm`; b.textContent = txt; b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); return b; };
    row.append(mk('Cancel', 'ghost', () => renderComments()), mk('Save', 'primary', async () => { st.selAnn = a.key; await annCommit('Saving comment…', (doc) => { editContents(PL, doc, a.key, ta.value); }, a.page); }));
    ta.addEventListener('click', (e) => e.stopPropagation());
    t.replaceWith(ta); ta.after(row); ta.focus();
  }
  // sticky note: a small box to type in, posted where you clicked
  let noteAt = null;
  function openNoteBox(n, x, y, cx, cy) {
    noteAt = { n, x, y };
    const box = $('#pe-notebox'); box.classList.add('show');
    box.style.left = `${Math.min(window.innerWidth - 276, cx + 12)}px`; box.style.top = `${Math.min(window.innerHeight - 150, cy + 12)}px`;
    $('#pe-note-text').value = ''; setTimeout(() => $('#pe-note-text').focus(), 20);
  }
  const closeNoteBox = () => { $('#pe-notebox').classList.remove('show'); noteAt = null; };
  $('#pe-note-cancel').addEventListener('click', closeNoteBox);
  $('#pe-note-text').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeNoteBox(); } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('#pe-note-ok').click(); });
  $('#pe-note-ok').addEventListener('click', async () => {
    const at = noteAt; const text = $('#pe-note-text').value.trim(); closeNoteBox();
    if (!at || !text) return;
    const [px, py] = await toPdf(at.n, at.x, at.y);
    const key = await commit('Adding comment…', (doc) => ({ info: addNote(PL, doc, at.n - 1, px - 4, py + 4, text, { author: who() }).toString() }), [at.n]);
    if (typeof key === 'string') { st.selAnn = key; await refreshAnnots(); showPanel('comments'); }
  });

  // ---------------------------------------------------------------- bookmarks (the PDF's outline)
  async function renderOutline() {
    const box = $('#pe-outline'); box.textContent = '';
    let items = null; try { items = st.pdf ? await st.pdf.getOutline() : null; } catch (_) { items = null; }
    $('#pe-oempty').classList.toggle('hidden', !!(items && items.length));
    const make = (list, parent, depth) => {
      for (const it of list) {
        const row = document.createElement('div'); row.className = 'pe-oitem';
        const kids = it.items && it.items.length ? document.createElement('div') : null;
        const tog = document.createElement('button'); tog.type = 'button'; tog.className = 'pe-otog';
        if (kids) { kids.className = 'pe-okids' + (depth > 0 ? ' closed' : ''); tog.textContent = depth > 0 ? '▸' : '▾'; tog.setAttribute('aria-label', 'Show or hide'); tog.addEventListener('click', () => { kids.classList.toggle('closed'); tog.textContent = kids.classList.contains('closed') ? '▸' : '▾'; }); } else tog.disabled = true;
        const link = document.createElement('button'); link.type = 'button'; link.className = 'pe-olink'; link.textContent = it.title || '(untitled)';
        if (it.bold) link.style.fontWeight = '700'; if (it.italic) link.style.fontStyle = 'italic';
        link.addEventListener('click', () => openDest(it));
        row.append(tog, link); parent.appendChild(row);
        if (kids) { parent.appendChild(kids); make(it.items, kids, depth + 1); }
      }
    };
    if (items) make(items, box, 0);
  }
  async function openDest(it) {
    try {
      if (it.url) { if (window.confirm(`Open this link in a new tab?\n${it.url}`)) window.open(it.url, '_blank', 'noopener'); return; }
      let dest = it.dest; if (typeof dest === 'string') dest = await st.pdf.getDestination(dest);
      if (!Array.isArray(dest)) return;
      const idx = typeof dest[0] === 'number' ? dest[0] : await st.pdf.getPageIndex(dest[0]);
      goPage(idx + 1);
    } catch (_) { toast('That bookmark points nowhere in this file.', 'warn'); }
  }
  $('#pe-oedit').addEventListener('click', () => { if (!st.bytes) { openPicker(); return; } openSheet('bookmark'); });

  // ---------------------------------------------------------------- digital signatures
  let sigFor = null;
  async function renderSigs() {
    if (!st.bytes || sigFor === st.bytes) return;
    const bytes = st.bytes; sigFor = bytes;
    const list = $('#pe-siglist'); let sigs = [];
    try { sigs = await checkSignatures(PL, await getLib(), bytes); } catch (err) { console.warn('[upmypdf] signatures', err); }
    if (bytes !== st.bytes) return;
    if (st.signed === undefined || st.undo.length === 0) st.signed = sigs.some((g) => !g.empty);
    list.textContent = '';
    const real = sigs.filter((g) => !g.empty); st.sigCount = real.length;
    const badge = $('#pe-scount'); badge.textContent = real.length; badge.classList.toggle('show', real.length > 0);
    badge.classList.toggle('bad', real.some((g) => !g.ok || !g.coversWhole));
    $('#pe-sempty').classList.toggle('hidden', sigs.length > 0);
    const fmtD = (d) => (d ? d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
    sigs.forEach((g, i) => {
      const card = document.createElement('div');
      let cls, icon, head;
      if (g.empty) { cls = 'none'; icon = '○'; head = 'Empty signature field'; }
      else if (g.error) { cls = 'warn'; icon = '?'; head = 'Could not check this signature'; }
      else if (!g.ok) { cls = 'bad'; icon = '✕'; head = 'Signature is NOT valid — the signed content does not match'; }
      else if (!g.coversWhole) { cls = 'warn'; icon = '!'; head = i === real.length - 1 && st.undo.length ? 'Valid, but the file was changed after signing (your edits)' : 'Valid, but the file was changed after signing'; }
      else { cls = 'ok'; icon = '✓'; head = 'Valid — not changed since signing'; }
      card.className = `pe-sig ${cls}`;
      const h = document.createElement('div'); h.className = 'pe-sighead';
      const ic = document.createElement('span'); ic.className = 'pe-sigico'; ic.textContent = icon;
      const ht = document.createElement('span'); ht.textContent = head;
      h.append(ic, ht); card.appendChild(h);
      const dl = document.createElement('dl');
      const row = (k, v) => { if (!v) return; const dt = document.createElement('dt'); dt.textContent = k; const dd = document.createElement('dd'); dd.textContent = v; dl.append(dt, dd); };
      row('Signed by', [g.signer && g.signer.CN, g.signer && g.signer.O].filter(Boolean).join(', ') || g.signerName);
      row('Email', g.signer && g.signer.E);
      row('Issued by', [g.issuer && g.issuer.CN, g.issuer && g.issuer.O].filter(Boolean).join(', ') + (g.selfSigned ? ' (self-signed)' : ''));
      row('Signed on', g.empty ? '' : fmtD(g.time || g.signTime));
      row('Certificate', g.from ? `${fmtD(g.from)} – ${fmtD(g.to)}` : '');
      row('Reason', g.reason); row('Location', g.location);
      row('Field', g.name ? `${g.name}${g.page ? ` (page ${g.page})` : ''}` : '');
      row('Note', [g.error, ...(g.notes || [])].filter(Boolean).join(' '));
      card.appendChild(dl);
      if (g.page) { card.style.cursor = 'pointer'; card.addEventListener('click', () => goPage(g.page)); }
      list.appendChild(card);
    });
  }
  $('#pe-sadd').addEventListener('click', () => { if (!st.bytes) { openPicker(); return; } openSheet('certsign'); });

  // ---------------------------------------------------------------- stamps
  const STAMP_KEY = 'upmypdf-stamp';
  const sb = (() => { try { return JSON.parse(localStorage.getItem(STAMP_KEY)) || {}; } catch (_) { return {}; } })();
  const sbSave = () => { try { localStorage.setItem(STAMP_KEY, JSON.stringify({ key: sb.key, lang: sb.lang, dateOn: sb.dateOn, dateLang: sb.dateLang, nameOn: sb.nameOn, burn: sb.burn })); } catch (_) { /* private mode */ } };
  function stampOpts() {
    const stamp = STAMPS.find((x) => x.key === sb.key) || STAMPS[0];
    return { stamp, text: $('#pe-stamp-custom').value.trim(), lang: $('#pe-stamp-lang').value, date: $('#pe-stamp-dateon').checked ? ($('#pe-stamp-date').value || todayIso()) : '', dateLang: $('#pe-stamp-datelang').value, name: $('#pe-stamp-nameon').checked ? $('#pe-stamp-name').value.trim() : '' };
  }
  let stampGridMade = false;
  function renderStampBox() {
    if (!stampGridMade) {
      stampGridMade = true;
      const g = $('#pe-stamp-grid');
      STAMPS.forEach((x) => {
        const b = document.createElement('button'); b.type = 'button'; b.dataset.key = x.key; b.style.color = x.color; b.setAttribute('role', 'option');
        b.textContent = x.th; const sm = document.createElement('small'); sm.textContent = x.en; b.appendChild(sm);
        b.addEventListener('click', () => { sb.key = x.key; $('#pe-stamp-custom').value = ''; sbSave(); renderStampBox(); });
        g.appendChild(b);
      });
      $('#pe-stamp-lang').value = sb.lang || 'both';
      $('#pe-stamp-dateon').checked = sb.dateOn !== false; $('#pe-stamp-datelang').value = sb.dateLang || 'th';
      $('#pe-stamp-nameon').checked = sb.nameOn !== false; $('#pe-stamp-burn').checked = !!sb.burn;
      $('#pe-stamp-date').value = todayIso();
      $('#pe-stamp-name').value = getAuthor();
      ['#pe-stamp-lang', '#pe-stamp-dateon', '#pe-stamp-datelang', '#pe-stamp-nameon', '#pe-stamp-burn', '#pe-stamp-date', '#pe-stamp-custom', '#pe-stamp-name'].forEach((q) => $(q).addEventListener('input', () => {
        sb.lang = $('#pe-stamp-lang').value; sb.dateOn = $('#pe-stamp-dateon').checked; sb.dateLang = $('#pe-stamp-datelang').value; sb.nameOn = $('#pe-stamp-nameon').checked; sb.burn = $('#pe-stamp-burn').checked;
        if (q === '#pe-stamp-name') setAuthor($('#pe-stamp-name').value.trim());
        sbSave(); stampPreview();
      }));
      $('#pe-stamp-close').addEventListener('click', () => setTool('edit'));
      $('#pe-stampbox').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); document.activeElement.blur(); setTool('edit'); } });
      loadStampFont(appBase()).then(stampPreview);
    }
    $$('#pe-stamp-grid button').forEach((b) => b.classList.toggle('on', b.dataset.key === (sb.key || STAMPS[0].key) && !$('#pe-stamp-custom').value.trim()));
    stampPreview();
  }
  let prevT = null;
  function stampPreview() {
    clearTimeout(prevT);
    prevT = setTimeout(async () => {
      const { canvas, w, h } = await drawStamp({ ...stampOpts(), scale: 2 }, appBase());
      const pv = $('#pe-stamp-prev'); pv.width = canvas.width; pv.height = canvas.height; pv.style.width = `${Math.min(300, w)}px`;
      pv.getContext('2d').drawImage(canvas, 0, 0);
      void h;
    }, 60);
  }
  // the stamp is about 4.5 cm wide on paper (at its natural size 1 px = 0.7 pt)
  async function placeStamp(n, x, y) {
    const o = stampOpts(); const burn = $('#pe-stamp-burn').checked;
    if (document.activeElement && document.activeElement.closest && document.activeElement.closest('#pe-stampbox')) document.activeElement.blur();
    const { canvas, w, h } = await drawStamp({ ...o, scale: 4 }, appBase());
    const png = await new Promise((res) => canvas.toBlob((b) => b.arrayBuffer().then((ab) => res(new Uint8Array(ab))), 'image/png'));
    const W = w * 0.7, H = h * 0.7; const x0 = x / st.zoom - W / 2, y0 = y / st.zoom - H / 2;
    const pg = await st.pdf.getPage(n); const vp = pg.getViewport({ scale: 1 });
    const P = (dx, dy) => vp.convertToPdfPoint(dx, dy);
    const corners = [P(x0, y0 + H), P(x0 + W, y0 + H), P(x0, y0)];
    const label = o.text || `${o.stamp.th} / ${o.stamp.en}`;
    await commit('Stamping…', async (doc) => {
      const img = await doc.embedPng(png);
      if (!burn) { addStampAnnot(PL, doc, n - 1, img, corners, { name: o.stamp.pdf, contents: [label, o.date && stampDate(o.date, o.dateLang), o.name].filter(Boolean).join(' · '), author: o.name || undefined }); return; }
      const lp = doc.getPage(n - 1); const [p0, p1, p2] = corners;
      const nm = lp.node.newXObject('Stamp', img.ref);
      lp.pushOperators(PL.pushGraphicsState(), PL.concatTransformationMatrix(p1[0] - p0[0], p1[1] - p0[1], p2[0] - p0[0], p2[1] - p0[1], p0[0], p0[1]), PL.drawObject(nm), PL.popGraphicsState());
    }, [n]);
  }

  // ---------------------------------------------------------------- measure
  // Distances and areas on drawings and plans, at a scale (1:100 …) or a scale taken from a
  // line of known length. Each result is kept as a PDF measurement comment (a dimension line
  // or an outline with its label), so it is saved, printed and shown by other PDF readers.
  const MEAS_KEY = 'upmypdf-measure';
  const ms = Object.assign({ mode: 'distance', scale: '100', unit: 'm', mPerPt: null }, (() => { try { return JSON.parse(localStorage.getItem(MEAS_KEY)) || {}; } catch (_) { return {}; } })());
  const msSave = () => { try { localStorage.setItem(MEAS_KEY, JSON.stringify(ms)); } catch (_) { /* private mode */ } };
  const PER_M = { mm: 1000, cm: 100, m: 1, in: 39.3700787, ft: 3.2808399 };
  const mPerPt = () => (ms.scale === 'custom' && ms.mPerPt ? ms.mPerPt : (25.4 / 72 / 1000) * (+ms.scale || 1));
  const DEC = { mm: 0, cm: 1, m: 2, in: 1, ft: 2 };
  const fmtNum = (v, d) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const fmtLen = (pt) => `${fmtNum(pt * mPerPt() * PER_M[ms.unit], DEC[ms.unit])} ${ms.unit}`;
  const fmtArea = (pt2) => { const u = ms.unit; const v = pt2 * mPerPt() * mPerPt() * PER_M[u] * PER_M[u]; return `${fmtNum(v, u === 'mm' ? 0 : 2)} ${u}²`; };
  const scaleText = () => (ms.scale === 'custom' ? `from a line, 1 cm on the page = ${fmtNum(mPerPt() * (72 / 2.54) * PER_M[ms.unit], DEC[ms.unit] + 1)} ${ms.unit}` : `1:${ms.scale}`);
  function measureRead(t) { $('#pe-mread').textContent = t; }
  $('#pe-mscale').value = ms.scale; $('#pe-munit').value = ms.unit;
  $$('[data-mm]').forEach((b) => { b.classList.toggle('on', b.dataset.mm === ms.mode); b.addEventListener('click', () => { ms.mode = b.dataset.mm; msSave(); measureCancel(); $$('[data-mm]').forEach((x) => x.classList.toggle('on', x === b)); }); });
  $('#pe-mscale').addEventListener('change', () => { ms.scale = $('#pe-mscale').value; msSave(); measureRead(`Scale ${scaleText()}`); });
  $('#pe-munit').addEventListener('change', () => { ms.unit = $('#pe-munit').value; msSave(); measureRead(`Scale ${scaleText()}`); });
  $('#pe-mcal').addEventListener('click', () => { mz.calibrate = true; measureRead('Drag a line over something whose real length you know.'); });
  const mz = { pts: null, n: 0, svg: null, live: null, calibrate: false };
  function measureCancel() { if (mz.svg) mz.svg.remove(); if (mz.live) mz.live.remove(); mz.pts = null; mz.svg = null; mz.live = null; }
  function msvg(n) {
    const p = pageEl(n); const r = p.ov.getBoundingClientRect(); const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'pe-sketch'); svg.setAttribute('width', r.width); svg.setAttribute('height', r.height);
    const pl = document.createElementNS(NS, 'polyline'); pl.setAttribute('fill', 'rgba(220,38,38,.10)'); pl.setAttribute('stroke', '#dc2626'); pl.setAttribute('stroke-width', '2'); pl.setAttribute('stroke-dasharray', '6 3');
    svg.appendChild(pl); p.ov.appendChild(svg);
    const live = document.createElement('div'); live.className = 'pe-mlive'; p.ov.appendChild(live);
    return { svg, pl, live };
  }
  const shoelace = (pts) => Math.abs(pts.reduce((a, q, i) => { const r = pts[(i + 1) % pts.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;
  const pathLen = (pts, closed) => pts.reduce((a, q, i) => (i === pts.length - 1 && !closed ? a : a + Math.hypot(pts[(i + 1) % pts.length][0] - q[0], pts[(i + 1) % pts.length][1] - q[1])), 0);
  function snap45(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy); const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    return [a[0] + L * Math.cos(ang), a[1] + L * Math.sin(ang)];
  }
  function measureDraw(cursor) {
    const z = st.zoom; const pts = cursor ? [...mz.pts, cursor] : mz.pts;
    mz.el.pl.setAttribute('points', pts.map((q) => `${q[0] * z},${q[1] * z}`).join(' '));
    let txt;
    if (ms.mode === 'distance' || mz.calibrate) txt = fmtLen(pathLen(pts, false));
    else if (ms.mode === 'area') txt = pts.length >= 3 ? fmtArea(shoelace(pts)) : fmtLen(pathLen(pts, false));
    else txt = fmtLen(pathLen(pts, false));
    const last = pts[pts.length - 1];
    mz.el.live.textContent = txt; Object.assign(mz.el.live.style, { left: `${last[0] * z}px`, top: `${last[1] * z}px` });
    measureRead(txt);
  }
  function measureDown(e, n, x, y) {
    const pt = [x / st.zoom, y / st.zoom];
    const p = pageEl(n);
    if (ms.mode === 'distance' || mz.calibrate) {
      measureCancel(); mz.pts = [pt]; mz.n = n; mz.el = msvg(n); mz.svg = mz.el.svg; mz.live = mz.el.live;
      p.ov.setPointerCapture(e.pointerId);
      const move = (ev) => { const r = p.ov.getBoundingClientRect(); let q = [(ev.clientX - r.left) / st.zoom, (ev.clientY - r.top) / st.zoom]; if (ev.shiftKey) q = snap45(mz.pts[0], q); mz.cur = q; measureDraw(q); };
      const up = async () => {
        p.ov.removeEventListener('pointermove', move); p.ov.removeEventListener('pointerup', up);
        const a = mz.pts[0], b = mz.cur; const cal = mz.calibrate; measureCancel();
        if (!b || Math.hypot(b[0] - a[0], b[1] - a[1]) * st.zoom < 4) return;
        const lenPt = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (cal) { mz.calibrate = false; return calibrateFrom(lenPt); }
        await saveMeasure(n, [a, b], 'line');
      };
      p.ov.addEventListener('pointermove', move); p.ov.addEventListener('pointerup', up);
      return;
    }
    // area / perimeter: click the corners
    if (mz.pts && mz.n !== n) measureCancel();
    if (!mz.pts) {
      mz.pts = []; mz.n = n; mz.el = msvg(n); mz.svg = mz.el.svg; mz.live = mz.el.live;
      const move = (ev) => { if (!mz.pts) { p.ov.removeEventListener('pointermove', move); return; } const r = p.ov.getBoundingClientRect(); let q = [(ev.clientX - r.left) / st.zoom, (ev.clientY - r.top) / st.zoom]; if (ev.shiftKey && mz.pts.length) q = snap45(mz.pts[mz.pts.length - 1], q); mz.cur = q; if (mz.pts.length) measureDraw(q); };
      p.ov.addEventListener('pointermove', move);
    }
    let q = pt; if (e.shiftKey && mz.pts.length) q = snap45(mz.pts[mz.pts.length - 1], q);
    // a click on the first corner (or a double-click) finishes
    const first = mz.pts[0];
    const now = performance.now(); const last = mz.pts[mz.pts.length - 1];
    const dbl = last && now - (mz.lastT || 0) < 400 && Math.hypot(last[0] - q[0], last[1] - q[1]) * st.zoom < 6;
    mz.lastT = now;
    if (dbl && mz.pts.length >= 2) { measureFinish(); return; }
    if (dbl) return;
    if (mz.pts.length >= 3 && first && Math.hypot(first[0] - q[0], first[1] - q[1]) * st.zoom < 9) { measureFinish(); return; }
    mz.pts.push(q); measureDraw(null);
  }
  async function measureFinish() {
    if (!mz.pts) return;
    const pts = mz.pts.filter((q, i, a) => !i || Math.hypot(q[0] - a[i - 1][0], q[1] - a[i - 1][1]) > 0.5); const n = mz.n; measureCancel();
    if (pts.length < (ms.mode === 'area' ? 3 : 2)) { measureRead('Click at least ' + (ms.mode === 'area' ? 'three' : 'two') + ' corners.'); return; }
    await saveMeasure(n, pts, ms.mode === 'area' ? 'area' : 'perimeter');
  }
  async function saveMeasure(n, pts, kind) {
    const label = kind === 'line' ? fmtLen(pathLen(pts, false)) : kind === 'area' ? fmtArea(shoelace(pts)) : fmtLen(pathLen(pts, false));
    measureRead(label);
    const pg = await st.pdf.getPage(n); const vp = pg.getViewport({ scale: 1 }); const rot = pg.rotate || 0;
    const P = pts.map((q) => vp.convertToPdfPoint(q[0], q[1]));
    const info = `${label} (scale ${scaleText()})`;
    await commit('Measuring…', (doc) => {
      const ref = kind === 'line' ? addMeasureLine(PL, doc, n - 1, P[0], P[1], label, { rot, author: who() })
        : addMeasureShape(PL, doc, n - 1, P, label, { closed: kind === 'area', rot, author: who() });
      doc.context.lookup(ref).set(PL.PDFName.of('Contents'), PL.PDFHexString.fromText(info));
    }, [n]);
  }
  function calibrateFrom(lenPt) {
    const ans = window.prompt('How long is this line in real life? For example: 5 m, 2500 mm, 12 ft', '');
    if (!ans) { measureRead(''); return; }
    const m = ans.trim().replace(',', '.').match(/^([\d.]+)\s*(mm|cm|m|in|ft)?$/i);
    if (!m || !(+m[1] > 0)) { toast('Type a number and a unit, like 5 m or 2500 mm.', 'warn'); return; }
    const unit = (m[2] || ms.unit).toLowerCase();
    ms.mPerPt = (+m[1] / PER_M[unit]) / lenPt; ms.scale = 'custom'; ms.unit = unit; msSave();
    $('#pe-mscale').value = 'custom'; $('#pe-munit').value = unit;
    measureRead(`Scale set: ${scaleText()}`);
    toast(`Scale set from your line. Measurements now use ${scaleText()}.`);
  }
  document.addEventListener('keydown', (e) => {
    if (st.tool !== 'measure' || !mz.pts || e.target.closest('input,textarea,select')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); measureCancel(); measureRead(''); }
    else if (e.key === 'Enter') { e.preventDefault(); measureFinish(); }
    else if (e.key === 'Backspace' && mz.pts.length) { e.preventDefault(); mz.pts.pop(); if (mz.pts.length) measureDraw(mz.cur); }
  }, true);

  // ---------------------------------------------------------------- PDPA check
  // Finds Thai ID numbers (check digit verified), bank account numbers, phone numbers and
  // e-mail addresses in the page text. Removing them takes the characters out of the
  // content (the rest of the line is written again in its own font and place) and draws a
  // black box; then every page is read again, and a page where any of it can still be found
  // is re-drawn as a picture with the boxes burned in (plus an invisible copy of the
  // remaining text), so nothing is ever left behind.
  const pd = { scanned: false, items: [], forBytes: null };
  // ---------------------------------------------------------------- security check
  const sec = { forBytes: null, findings: [] };
  async function secScan() {
    if (!st.bytes) { $('#pe-sec-list').textContent = ''; $('#pe-sec-msg').textContent = 'Open a PDF first.'; return; }
    if (sec.forBytes === st.bytes) return;
    $('#pe-sec-msg').textContent = 'Checking…';
    try {
      if (st.signed === undefined) await renderSigs();
      let perms = [];
      sec.findings = inspectPdf(PL, await getLib(), st.bytes, { encrypted: st.wasEncrypted, signed: !!st.signed, sigCount: st.sigCount || 0, permissions: perms });
      sec.forBytes = st.bytes; renderSec();
    } catch (err) { $('#pe-sec-msg').textContent = `❌ The check could not finish: ${err.message || err}`; }
  }
  function renderSec() {
    const list = $('#pe-sec-list'); list.textContent = '';
    const icon = { danger: '⛔', warn: '⚠️', info: 'ℹ️', ok: '✅' };
    const nd = sec.findings.filter((f) => f.level === 'danger').length, nw = sec.findings.filter((f) => f.level === 'warn').length;
    $('#pe-sec-msg').textContent = nd ? `${nd} high-risk item${nd > 1 ? 's' : ''}${nw ? ` and ${nw} to check` : ''}.` : nw ? `${nw} item${nw > 1 ? 's' : ''} to check.` : 'Nothing risky found.';
    for (const f of sec.findings) {
      const d = document.createElement('div'); d.className = `pe-sec-item ${f.level}`;
      const h = document.createElement('div'); h.className = 'pe-sec-t'; h.textContent = `${icon[f.level]} ${f.title}`;
      const p = document.createElement('p'); p.textContent = f.detail;
      d.append(h, p);
      if (f.items && f.items.length) { const ul = document.createElement('ul'); f.items.forEach((i) => { const li = document.createElement('li'); li.textContent = i; ul.appendChild(li); }); d.appendChild(ul); }
      list.appendChild(d);
    }
    const has = (k) => sec.findings.some((f) => f.key === k);
    $('#pe-sec-scripts').closest('label').hidden = !(has('js') || has('launch') || has('open') || has('aa') || has('submit') || has('xfa'));
    $('#pe-sec-files').closest('label').hidden = !has('files');
    $('#pe-sec-meta').closest('label').hidden = !has('meta');
    $('#pe-sec-clean').hidden = $$('.pe-sec-opts label').every((l) => l.hidden);
  }
  $('#pe-sec-clean') && $('#pe-sec-clean').addEventListener('click', async () => {
    const what = { scripts: $('#pe-sec-scripts').checked && !$('#pe-sec-scripts').closest('label').hidden, files: $('#pe-sec-files').checked && !$('#pe-sec-files').closest('label').hidden, meta: $('#pe-sec-meta').checked && !$('#pe-sec-meta').closest('label').hidden };
    if (!what.scripts && !what.files && !what.meta) { toast('Tick what should be removed.', 'warn'); return; }
    let n = 0;
    const ok = await commit('Removing…', (doc) => { n = cleanPdf(PL, doc, what); }, 'all');
    if (ok) { sec.forBytes = null; await secScan(); toast(n ? 'Removed. Save or download the file to keep the clean copy.' : 'Nothing needed removing.'); }
  });
  $('#pe-sec-report') && $('#pe-sec-report').addEventListener('click', async () => {
    await secScan(); if (!sec.findings.length) return;
    const blob = new Blob([reportHtml(st.name, sec.findings)], { type: 'text/html' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${baseName(st.name)} - security check.html`; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  });

  function pdpaReset() { pd.scanned = false; pd.items = []; pd.forBytes = null; $$('.pe-pdpabox').forEach((d) => d.remove()); renderPdpa(); }
  const pdpaOn = () => { const t = new Set($$('[data-pdpa]').filter((c) => c.checked).map((c) => c.dataset.pdpa)); return pd.items.filter((m) => m.on && t.has(m.type)); };
  const normVal = (s) => String(s).toLowerCase().replace(/[๐-๙]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x0E50 + 48)).replace(/[\s\-.]/g, '');
  async function pdpaScan() {
    if (!st.bytes) return;
    const bytes = st.bytes; const N = st.pdf.numPages; const msg = $('#pe-pdpa-msg');
    $('#pe-pdpa-scan').disabled = true; pd.items = []; let anyText = false; let k = 0;
    try {
      for (let n = 1; n <= N; n++) {
        if (n % 5 === 1) msg.textContent = `Checking page ${n} of ${N}…`;
        const segs = await getSegs(n);
        if (bytes !== st.bytes) return; // another file or a change meanwhile
        if (segs.length) anyText = true;
        segs.forEach((q, i) => {
          // the line just above (for "บัญชี" / "Account No." written before the number)
          const above = segs.filter((o, j) => j !== i && o.line.base < q.line.base && q.line.base - o.line.base < q.size * 2.2 && o.line.x < q.line.x + q.line.w && q.line.x < o.line.x + o.line.w + q.size * 20).map((o) => o.line.str).join(' ');
          const left = segs.filter((o) => o !== q && Math.abs(o.line.base - q.line.base) < q.size * 0.4 && o.line.x + o.line.w <= q.line.x + 2).map((o) => o.line.str).join(' ');
          for (const m of findPersonalData(q.line.str, `${above} ${left}`)) {
            const box = rangeBox(q.line, m.from, m.to); if (!box) continue;
            const pad = q.size * 0.12;
            pd.items.push({ id: ++k, n, s: q, from: m.from, to: m.to, type: m.type, text: m.text, on: true, box: { x: box.x - pad, y: box.top, w: box.w + pad * 2, h: box.h } });
          }
        });
      }
      pd.scanned = true; pd.forBytes = bytes;
      msg.textContent = !anyText ? 'This PDF has no text to check (it looks like a scan). Run OCR first, or cover the data with Redact areas.'
        : pd.items.length ? `Found ${pd.items.length} item${pd.items.length > 1 ? 's' : ''}. Untick anything that should stay, then press Remove. Click an item to see it on the page.`
          : 'No personal data found in the text of this PDF.';
      st.pages.forEach((p) => { if (p.rendered) drawPdpaBoxes(p.n); });
    } finally { $('#pe-pdpa-scan').disabled = false; renderPdpa(); }
  }
  function renderPdpa() {
    const list = $('#pe-pdpa-list'); list.textContent = '';
    const types = new Set($$('[data-pdpa]').filter((c) => c.checked).map((c) => c.dataset.pdpa));
    Object.keys(PDPA_TYPES).forEach((t) => { $(`[data-pdpan="${t}"]`).textContent = pd.scanned ? String(pd.items.filter((m) => m.type === t).length) : ''; });
    pd.items.filter((m) => types.has(m.type)).forEach((m) => {
      const row = document.createElement('label'); row.className = 'pe-pdpa-row'; row.dataset.id = m.id;
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = m.on;
      cb.addEventListener('change', () => { m.on = cb.checked; drawPdpaBoxes(m.n); renderPdpaCount(); });
      const v = document.createElement('span'); v.className = 'v'; v.textContent = maskValue(m.type, m.text); v.title = 'Shown partly hidden';
      const t = document.createElement('span'); t.className = 't'; t.textContent = PDPA_TYPES[m.type].one;
      const pg = document.createElement('span'); pg.className = 'pg'; pg.textContent = `p. ${m.n}`;
      row.append(cb, v, t, pg);
      row.addEventListener('click', (e) => { if (e.target === cb) return; e.preventDefault(); showPdpaItem(m); });
      list.appendChild(row);
    });
    renderPdpaCount();
  }
  function renderPdpaCount() {
    const n = pdpaOn().length; const b = $('#pe-pdpa-go');
    b.disabled = !n; b.textContent = n ? `Remove ${n} item${n > 1 ? 's' : ''} for good` : 'Remove';
  }
  $$('[data-pdpa]').forEach((c) => c.addEventListener('change', () => { renderPdpa(); st.pages.forEach((p) => { if (p.rendered) drawPdpaBoxes(p.n); }); }));
  $('#pe-pdpa-scan').addEventListener('click', () => { if (!st.bytes) { openPicker(); return; } pdpaScan(); });
  $$('[data-panelgo]').forEach((b) => b.addEventListener('click', () => showPanel(b.dataset.panelgo)));
  function drawPdpaBoxes(n) {
    const p = pageEl(n); if (!p || !p.ov) return;
    $$('.pe-pdpabox', p.ov).forEach((d) => d.remove());
    if (!pd.scanned || pd.forBytes !== st.bytes) return;
    const types = new Set($$('[data-pdpa]').filter((c) => c.checked).map((c) => c.dataset.pdpa));
    pd.items.filter((m) => m.n === n && types.has(m.type)).forEach((m) => {
      const d = document.createElement('div'); d.className = `pe-pdpabox ${m.on ? 'on' : 'off'}`; d.dataset.id = m.id;
      d.title = `${PDPA_TYPES[m.type].one}: ${m.on ? 'will be removed' : 'kept'} (click to change)`;
      Object.assign(d.style, { left: `${m.box.x * st.zoom}px`, top: `${m.box.y * st.zoom}px`, width: `${m.box.w * st.zoom}px`, height: `${m.box.h * st.zoom}px` });
      d.addEventListener('pointerdown', (e) => e.stopPropagation());
      d.addEventListener('click', (e) => { e.stopPropagation(); m.on = !m.on; drawPdpaBoxes(n); const cb = $(`.pe-pdpa-row[data-id="${m.id}"] input`); if (cb) cb.checked = m.on; renderPdpaCount(); });
      p.ov.appendChild(d);
    });
  }
  async function showPdpaItem(m) {
    goPage(m.n, false);
    const p = pageEl(m.n);
    view().scrollTo({ top: p.el.offsetTop + m.box.y * st.zoom - view().clientHeight / 3, behavior: 'smooth' });
    await renderPage(m.n);
    setTimeout(() => { const d = $(`.pe-pdpabox[data-id="${m.id}"]`); if (d) { d.classList.remove('flash'); void d.offsetWidth; d.classList.add('flash'); } }, 350);
  }
  $('#pe-pdpa-go').addEventListener('click', () => pdpaRemove());
  async function pdpaRemove() {
    const chosen = pdpaOn(); if (!chosen.length) return;
    await endEdit(true); await queue;
    const byPage = new Map(); chosen.forEach((m) => { if (!byPage.has(m.n)) byPage.set(m.n, []); byPage.get(m.n).push(m); });
    const pages = [...byPage.keys()];
    // 1) take the characters out, write the rest of each line back, draw the boxes
    const ok1 = await commit('Removing personal data…', async (doc) => {
      for (const [n, ms] of byPage) {
        const bySeg = new Map(); ms.forEach((m) => { if (!bySeg.has(m.s)) bySeg.set(m.s, []); bySeg.get(m.s).push(m); });
        const items = [];
        for (const [q, list] of bySeg) {
          items.push({ s: q, e: { text: '', size: q.size, bold: q.bold, align: 'left', color: null } });
          const cuts = list.map((m) => [m.from, m.to]).sort((a, b) => a[0] - b[0]);
          let pos = 0; const pieces = [];
          cuts.forEach(([a, b]) => { if (a > pos) pieces.push([pos, a]); pos = Math.max(pos, b); });
          if (pos < q.line.str.length) pieces.push([pos, q.line.str.length]);
          for (const [a, b] of pieces) {
            const txt = q.line.str.slice(a, b); if (!txt.trim()) continue;
            const lead = txt.length - txt.trimStart().length; const box = rangeBox(q.line, a + lead, b); if (!box) continue;
            items.push({ s: { id: 'new', isNew: true, tpl: q, text: '', size: q.size, line: { x: box.x, w: 0, base: q.line.base, size: q.size, str: '', fontName: q.fontName }, rawName: q.rawName, emb: q.emb, bold: q.bold, fontName: q.fontName, autoAlign: 'left' }, e: { text: txt.trim(), size: q.size, bold: q.bold, align: 'left', color: null } });
          }
        }
        await writeLines(doc, n, items);
        blackBoxes(doc, n, ms.map((m) => m.box));
      }
    }, pages);
    if (!ok1) return;
    // 2) read every changed page again: anything still there? then that page becomes a picture
    const left = [];
    for (const n of pages) {
      const pg = await st.pdf.getPage(n); const tc = await pg.getTextContent();
      const all = normVal(tc.items.map((i) => i.str).join(''));
      if (byPage.get(n).some((m) => all.includes(normVal(m.text)))) left.push(n);
    }
    if (left.length) {
      await commit('Making sure it is gone…', async (doc) => {
        for (const n of left) await pictureRedact(doc, n, byPage.get(n));
      }, left);
    }
    const n = chosen.length;
    pdpaReset();
    toast(`Removed ${n} item${n > 1 ? 's' : ''} of personal data${left.length ? ` (${left.length} page${left.length > 1 ? 's were' : ' was'} re-drawn as a picture to be sure)` : ''}. Save to keep it.`);
    await pdpaScan();
    const still = pd.items.length;
    $('#pe-pdpa-msg').textContent = still ? `Removed ${n}. ${still} more item${still > 1 ? 's' : ''} found: check the list.` : `Done: removed ${n} item${n > 1 ? 's' : ''}, and a fresh check finds no personal data in the text. Save the file to keep it.`;
  }
  // black boxes, given in page display coordinates (top-left origin)
  function blackBoxes(doc, n, boxes) {
    const p = pageEl(n); const lp = doc.getPage(n - 1);
    const C = mulM([1, 0, 0, -1, 0, p.vp1.height], invM(p.vp1.transform));
    lp.pushOperators(PL.pushGraphicsState(), PL.concatTransformationMatrix(...C));
    boxes.forEach((b) => lp.drawRectangle({ x: b.x, y: p.vp1.height - b.y - b.h, width: b.w, height: b.h, color: rgb(0, 0, 0) }));
    lp.pushOperators(PL.popGraphicsState());
  }
  // last resort: the page as a picture with the boxes burned in, and an invisible copy of
  // the text that is left so it can still be searched and copied
  async function pictureRedact(doc, n, ms) {
    const p = pageEl(n); const pg = await st.pdf.getPage(n); const S = 2.5;
    const vp = pg.getViewport({ scale: S }); const W = p.vp1.width, H = p.vp1.height;
    const cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
    const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    await pg.render({ canvasContext: ctx, viewport: vp }).promise;
    ctx.fillStyle = '#000'; ms.forEach((m) => ctx.fillRect(Math.floor(m.box.x * S), Math.floor(m.box.y * S), Math.ceil(m.box.w * S), Math.ceil(m.box.h * S)));
    const img = await doc.embedJpg(await window.appHelpers.canvasToJpeg(cv, 0.92));
    const lp = doc.getPage(n - 1);
    lp.node.set(PL.PDFName.of('Contents'), doc.context.obj([]));
    lp.node.set(PL.PDFName.of('Resources'), doc.context.obj({}));
    const C = mulM([1, 0, 0, -1, 0, H], invM(p.vp1.transform));
    lp.pushOperators(PL.pushGraphicsState(), PL.concatTransformationMatrix(...C));
    lp.drawImage(img, { x: 0, y: 0, width: W, height: H });
    const gone = ms.map((m) => normVal(m.text));
    const tc = await pg.getTextContent(); const layer = [];
    const lines = (await extractLines(pg, { split: true })).lines || [];
    lines.forEach((ln) => { if (ln.str.trim() && !gone.some((g) => normVal(ln.str).includes(g))) layer.push({ text: ln.str, x: ln.x, w: ln.w, base: ln.base, size: ln.size }); });
    if (tc && layer.length) { try { await addTextLayer(doc, lp, H, layer); } catch (_) { /* picture only */ } }
    lp.pushOperators(PL.popGraphicsState());
  }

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
    if (a === 'pdpa') { showPanel('pdpa'); if (st.bytes && !pd.scanned) pdpaScan(); return; }
    if (a === 'security') { showPanel('security'); if (st.bytes) secScan(); return; }
    if (!st.bytes && a !== 'open') { openPicker(); return; }
    if (a === 'open') openPicker();
    else if (a === 'pages') showPanel('pages');
    else if (a === 'highlight') { setTool('highlight'); showPanel('comments'); return; }
    else if (a === 'sign') openSign();
    else if (a === 'find') openFind();
    else setTool(a);
    if (window.innerWidth < 900) root.classList.add('left-closed');
  }));
  // ---------------------------------------------------------------- more tools (side sheet)
  const { feedTool, onResult, hideResult } = window.appHelpers;
  const more = $('#pe-moretools');
  const sheetTools = new Map();
  const unfolded = () => { try { const v = JSON.parse(localStorage.getItem(OPEN_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (_) { return []; } };
  MORE_TOOLS.forEach((g) => {
    const items = g.items.filter(([key]) => document.getElementById(`panel-${key}`));
    if (!items.length) return;
    // the groups are folded, so the tools used most stay in sight; what was unfolded is remembered
    const h = document.createElement('button'); h.type = 'button'; h.className = 'pe-moregrp'; h.textContent = g.group;
    const list = document.createElement('div'); list.className = 'pe-moreitems'; list.id = `pe-grp-${MORE_TOOLS.indexOf(g)}`; h.setAttribute('aria-controls', list.id);
    const fold = (open) => { list.hidden = !open; h.setAttribute('aria-expanded', String(open)); };
    fold(unfolded().includes(g.group));
    h.addEventListener('click', () => { fold(list.hidden); const v = unfolded().filter((x) => x !== g.group); if (!list.hidden) v.push(g.group); try { localStorage.setItem(OPEN_KEY, JSON.stringify(v)); } catch (_) { /* private window */ } });
    more.append(h, list);
    items.forEach(([key, ic, label, mode]) => {
      const t = { key, icon: `<span class="pe-ico pe-lni t-${g.tone}">${icon(ic)}</span>`, label, mode: mode || 'apply' };
      sheetTools.set(key, t);
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pe-toolitem'; b.dataset.sheet = key;
      b.innerHTML = `${t.icon}<span></span>`; b.lastChild.textContent = label;
      b.addEventListener('click', () => openSheet(key));
      list.appendChild(b);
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
    await endEdit(true); clearSel();
    await queue; // pending edits are in the document first
    closeSheet();
    closeFind();
    const panel = document.getElementById(`panel-${key}`);
    $('#pe-sheet-body').appendChild(panel);
    panel.classList.toggle('hidden', false);
    hideResult(key);
    $('#pe-sheet-ico').innerHTML = t.icon;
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
        toast(`✅ ${t.label} applied. Undo takes it back.`);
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
  let rz = null, fitW = 0; // only a new width needs a new fit: a phone's keyboard changes the height, and must not end the typing
  window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(async () => { const w = view().clientWidth; if (w === fitW) return; fitW = w; if (st.pdf && st.fit) setZoom(await fitZoom(), true); }, 250); });
  // small screens: what the top bar has no room for
  const topMore = document.createElement('button'); topMore.type = 'button'; topMore.id = 'pe-topmore'; topMore.className = 'pe-iconbtn'; topMore.title = T('More', 'เพิ่มเติม'); topMore.setAttribute('aria-label', topMore.title);
  topMore.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/></svg>';
  $('#pe-save').before(topMore);
  topMore.addEventListener('click', () => {
    const r = topMore.getBoundingClientRect(); const press = (id) => () => { const b = document.getElementById(id); if (b) b.click(); }; const off = !st.bytes;
    openMenu(r.right - 240, r.bottom + 4, [
      { label: T('Open a PDF', 'เปิด PDF'), fn: () => openPicker() }, { label: T('Download a copy', 'ดาวน์โหลดสำเนา'), disabled: off, fn: press('pe-download') }, { label: T('Print', 'พิมพ์'), disabled: off, fn: () => printDoc() }, { label: T('Find & replace', 'ค้นหาและแทนที่'), disabled: off, fn: press('pe-findbtn') },
      '-', { label: T('Zoom in', 'ขยาย'), disabled: off, fn: () => setZoom(st.zoom * 1.4) }, { label: T('Zoom out', 'ย่อ'), disabled: off, fn: () => setZoom(st.zoom / 1.4) }, { label: T('Fit width', 'พอดีความกว้าง'), disabled: off, fn: press('pe-fit') },
      '-', { label: T('Find a tool', 'ค้นหาเครื่องมือ'), fn: press('tb-open') }, { label: T('Larger text', 'ตัวอักษรใหญ่ขึ้น'), fn: press('ui-text-size') }, { label: T('Light or dark', 'โหมดสว่างหรือมืด'), fn: () => { const b = document.querySelector('.pe-topright [id*="theme"], .pe-topright [id*="dark"]'); if (b) b.click(); } },
    ]);
  });
  view().addEventListener('scroll', () => { if (st.editing) showFmt(st.editing); if (st.selImg) showImgBar(); if (st.selText.length) showSelBar(); }, { passive: true });

  const nudge = { dx: 0, dy: 0, t: null };
  // keyboard: undo/redo, escape, delete picture
  document.addEventListener('keydown', (e) => {
    if (!st.bytes) return;
    const inField = e.target.closest && e.target.closest('input,textarea,[contenteditable]:not([contenteditable="false"])');
    if ((e.ctrlKey || e.metaKey) && !inField && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if ((e.ctrlKey || e.metaKey) && !inField && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (e.shiftKey) $('#pe-download').click(); else save(); }
    else if (e.key === 'Escape' && !inField) { st.pendingImage = null; setTool('edit'); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && !inField && st.selImg) { e.preventDefault(); imgEdit({ del: true }); }
    else if (/^Arrow/.test(e.key) && !inField && st.selImg && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1; const k = e.key.slice(5);
      nudge.dx += k === 'Left' ? -step : k === 'Right' ? step : 0; nudge.dy += k === 'Up' ? step : k === 'Down' ? -step : 0;
      clearTimeout(nudge.t); nudge.t = setTimeout(() => { const d = { dx: nudge.dx, dy: nudge.dy }; nudge.dx = 0; nudge.dy = 0; if (d.dx || d.dy) imgEdit(d, true); }, 350);
      const box = $('.pe-imgbox.sel'); if (box) { box.style.transform = `translate(${nudge.dx * st.zoom}px, ${-nudge.dy * st.zoom}px)`; }
    }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && !inField && st.selAnn && st.tool === 'edit') { e.preventDefault(); removeAnn(st.selAnn); }
  });
  window.addEventListener('beforeunload', (e) => { if (st.docs.some(docDirty)) { e.preventDefault(); e.returnValue = ''; } });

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
    offerShare(blob, name);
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
      const hs = await window.showOpenFilePicker({ types: PDF_TYPES, multiple: true });
      for (const h of hs) await openFile(await h.getFile(), h);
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
    rememberShelf();
    if (!st.bytes || !st.recentId || !recentEnabled()) return;
    if (!st.thumbFor || st.thumbFor !== st.recentId) { st.thumb = await thumbOf(); st.thumbFor = st.recentId; }
    await putRecent({ id: st.recentId, name: st.name, bytes: st.bytes, handle: st.handle, thumb: st.thumb, pages: st.pdf ? st.pdf.numPages : 0, unsaved: isDirty() });
  }
  // the shared shelf: other studios (Photo, Batch) can open this document without picking it again
  async function rememberShelf() {
    if (!st.bytes) return;
    const bytes = st.bytes, name = st.name;
    const id = await shelfAdd(new File([bytes], name, { type: 'application/pdf' }), { source: 'pdf', id: st.shelfId || undefined, thumb: st.thumb || '' });
    if (id && st.bytes === bytes) st.shelfId = id;
  }
  // render one page as a PNG file (for Photo Studio)
  async function pageAsPng(n) {
    const pg = await st.pdf.getPage(n);
    const base = pg.getViewport({ scale: 1 });
    const scale = Math.min(3, 3000 / Math.max(base.width, base.height));
    const vp = pg.getViewport({ scale });
    const cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
    const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    await pg.render({ canvasContext: ctx, viewport: vp }).promise;
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    return new File([blob], `${st.name.replace(/\.pdf$/i, '')}-page${n}.png`, { type: 'image/png' });
  }
  const sendTo = async (studio, file) => {
    try { busy(true, 'Opening…'); await openInStudio(studio, file, { source: 'pdf' }); } catch (err) { busy(false); toast(err.message || String(err), 'error'); }
  };
  const sendBtn = document.getElementById('pe-sendto');
  if (sendBtn) sendBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const r = sendBtn.getBoundingClientRect();
    openMenu(r.left, r.bottom + 4, [
      { label: `Edit page ${st.cur} in Photo Studio`, fn: async () => { await endEdit(true); await queue; sendTo('photo', await pageAsPng(st.cur)); } },
      { label: 'Process in Batch (with other files)', fn: async () => { await endEdit(true); await queue; sendTo('batch', new File([st.bytes], st.name, { type: 'application/pdf' })); } },
      '-',
      { label: 'Keep a copy on this device\u2019s shelf', fn: async () => { await endEdit(true); await queue; const id = await shelfAdd(new File([st.bytes], st.name, { type: 'application/pdf' }), { source: 'pdf', force: true, pinned: true, id: st.shelfId || undefined }); if (id) { st.shelfId = id; toast('Kept on the shelf. See everything stored on this device at My data.'); } else toast('This file is too big to keep in the browser.', 'warn'); } },
      { label: 'See what is stored on this device', fn: () => { location.href = '../my-data/'; } },
    ]);
  });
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

  const TOOL_KEYS = { e: 'edit', t: 'text', h: 'highlight', d: 'draw', b: 'box', w: 'whiteout', n: 'note', k: 'stamp', m: 'measure', u: 'underline', x: 'strikeout', o: 'ellipse', a: 'arrow', l: 'link' };
  document.addEventListener('keydown', (e) => {
    const inField = e.target.closest && e.target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])');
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
  // opened from another studio or a tool page through the shelf (?shelf=<id>)
  takeShelfParam().then((f) => { if (f) openFile(f); });
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(async (params) => {
      for (const h of (params && params.files) || []) {
        try { await openFile(await h.getFile(), h); } catch (err) { toast(`Could not open the file: ${err.message || err}`, 'error'); }
      }
    });
  }

  // ---------------------------------------------------------------- open
  $('#pe-file').addEventListener('change', async () => { const fs = [...$('#pe-file').files]; $('#pe-file').value = ''; for (const f of fs) await openFile(f); });
  const dz = $('#pe-view');
  ['dragover', 'dragenter'].forEach((ev) => dz.addEventListener(ev, (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); root.classList.add('dropping'); } }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, () => root.classList.remove('dropping')));
  dz.addEventListener('drop', async (e) => {
    const dt = e.dataTransfer; if (!dt) return;
    const isPdf = (f) => f && (/pdf/i.test(f.type) || /\.pdf$/i.test(f.name));
    const files = [...dt.files];
    if (!files.some(isPdf)) return;
    e.preventDefault();
    // a dropped file can also hand over a handle (Chrome / Edge), so Save writes back to it;
    // the handles must be asked for now, while the drop is still going on
    const items = [...(dt.items || [])].filter((it) => it.kind === 'file');
    const hps = items.map((it) => (it.getAsFileSystemHandle ? it.getAsFileSystemHandle().catch(() => null) : null));
    for (let i = 0; i < files.length; i++) {
      if (!isPdf(files[i])) continue;
      let h = null; try { const got = hps[i] ? await hps[i] : null; if (got && got.kind === 'file') h = got; } catch (_) { h = null; }
      await openFile(files[i], h);
    }
  });
  $('#pe-empty').addEventListener('click', (e) => { if (!e.target.closest('a,.pe-recent,.pe-recentopt')) openPicker(); });
  // a file handed over from another tool page arrives through this input
  $('#file-pdfeditor').addEventListener('change', () => { const f = $('#file-pdfeditor').files[0]; if (f) openFile(f); });
  if (window.innerWidth < 900) root.classList.add('left-closed');
}
