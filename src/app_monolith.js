/* Free PDF Suite — 100% client-side PDF utilities.
 * Libraries: pdf-lib (write/assemble), pdfjs-dist (read/render/decrypt), mammoth (docx -> html).
 * No file data ever leaves the browser. */
'use strict';
import { loadSiteFont, siteFontBytes } from './sitefonts.js';

document.addEventListener('DOMContentLoaded', () => {
  // ---------------------------------------------------------------- helpers
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  pdfjsLib.GlobalWorkerOptions.workerSrc =
    (`https://cdn.jsdelivr.net/npm/pdfjs-dist@${(window.pdfjsLib && window.pdfjsLib.version) || '3.11.174'}/build/pdf.worker.min.${parseInt((window.pdfjsLib && window.pdfjsLib.version) || '3', 10) >= 4 ? 'mjs' : 'js'}`);
  const { PDFDocument, StandardFonts, rgb, degrees } = PDFLib;

  const fmtBytes = (n) => {
    if (!Number.isFinite(n)) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / 1024 / 1024).toFixed(2)} MB`;
  };

  const escapeHtml = (s) =>
    s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // pdf-lib standard fonts use WinAnsi encoding; map common typographic chars
  // and drop anything outside Latin-1 so drawText never throws mid-conversion.
  const toWinAnsi = (s) =>
    s
      .replace(/[‘’‚]/g, "'")
      .replace(/[“”„]/g, '"')
      .replace(/[–—]/g, '-')
      .replace(/…/g, '...')
      .replace(/[ \t]/g, ' ')
      .replace(/[^\x20-\xFF]/g, '');

  // Unicode (Thai/CJK) text support: pdf-lib standard fonts cannot encode Unicode, so
  // when text contains Unicode characters we embed Noto Sans Thai or Noto Sans CJK via fontkit.
  // The fonts are fetched once and cached for the session; subsetting keeps the saved PDF small.
  const UNICODE_FONT_URL = 'https://cdn.jsdelivr.net/npm/@expo-google-fonts/noto-sans-thai/NotoSansThai_400Regular.ttf';
  const CJK_FONT_URL = 'https://cdn.jsdelivr.net/gh/googlefonts/noto-cjk@main/Sans/OTF/SimplifiedChinese/NotoSansCJKsc-Regular.otf';
  const LATIN_FONT_URL = 'https://cdn.jsdelivr.net/npm/@expo-google-fonts/noto-sans/NotoSans_400Regular.ttf';
  const ARABIC_FONT_URL = 'https://cdn.jsdelivr.net/npm/@expo-google-fonts/noto-sans-arabic/NotoSansArabic_400Regular.ttf';
  const HEBREW_FONT_URL = 'https://cdn.jsdelivr.net/npm/@expo-google-fonts/noto-sans-hebrew/NotoSansHebrew_400Regular.ttf';
  const DEVANAGARI_FONT_URL = 'https://cdn.jsdelivr.net/npm/@expo-google-fonts/noto-sans-devanagari/NotoSansDevanagari_400Regular.ttf';
  // fontkit 1.1.1's Arabic/Indic shapers are transpiled generators referencing a
  // global `regeneratorRuntime` that its UMD bundle does not ship. Without this
  // polyfill they throw 'regeneratorRuntime is not defined' and the tool dies, so
  // it is loaded on demand the first time such a script is used.
  const REGENERATOR_URL = 'https://cdn.jsdelivr.net/npm/regenerator-runtime@0.14.1/runtime.js';
  const fontBytesCache = {}; // url -> ArrayBuffer
  const parsedFonts = {};    // url -> fontkit font, reused for glyph-coverage checks


  const hasUnicode = (s) => /[^ -ÿ]/.test(s);

  // Thai needs NO manual glyph remapping with the Noto fonts we embed.
  // This previously shifted marks after tall consonants (ป ผ ฝ พ ฟ ฬ) and
  // below-vowels after ญ/ฐ into the Private Use Area (c + 0xF000) — a trick for
  // legacy Thai fonts (Angsana/Cordia) that ship PUA alternates. Noto Sans Thai
  // has none, so e.g. "พื" became U+FE37 => .notdef (blank box), which is exactly
  // why "พื้นที่" rendered broken. fontkit's layout() (which pdf-lib calls) already
  // applies the font's GSUB/GPOS — it swaps in the descender-less ญ/ฐ variants and
  // positions stacked marks — so pass the text through untouched.
  const adjustThai = (str) => str || '';

  // Script-aware font routing. Previously ANY character above U+00FF that was
  // not Thai went to Noto Sans CJK - but that font has no Latin-Extended-A or
  // Greek glyphs, so Polish/Turkish/Czech/Greek text silently became blank
  // boxes. Route by script instead, and fall back to Noto Sans (Latin-Extended,
  // Greek, Cyrillic, Vietnamese) for everything else.
  const hasThaiChars = (t) => /[฀-๿]/.test(t);
  const hasCjkChars = (t) => /[ᄀ-ᇿ⺀-鿿ꥠ-꥿가-퟿豈-﫿︰-﹏＀-￯]/.test(t);

  // Script -> font table, tried in order (last entry is the fallback). `subset` is
  // per font and must be decided by RENDERING the output: pdf-lib's subsetter is
  // unreliable and differs per font (see the notes on the embed call below).
  const SCRIPT_FONTS = [
    { label: 'CJK', url: CJK_FONT_URL, subset: true, test: (t) => hasCjkChars(t) },
    { label: 'Thai', url: UNICODE_FONT_URL, subset: true, test: (t) => hasThaiChars(t) },
    { label: 'Arabic', url: ARABIC_FONT_URL, subset: false, needsShaper: true, test: (t) => /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/.test(t) },
    { label: 'Hebrew', url: HEBREW_FONT_URL, subset: false, needsShaper: true, test: (t) => /[֐-׿יִ-ﭏ]/.test(t) },
    { label: 'Devanagari', url: DEVANAGARI_FONT_URL, subset: false, needsShaper: true, test: (t) => /[ऀ-ॿ꣠-ꣿ]/.test(t) },
    { label: 'Unicode', url: LATIN_FONT_URL, subset: false, test: () => true },
  ];

  const getUnicodeFont = async (doc, text = '') => {
    if (typeof fontkit === 'undefined') throw new Error('Font engine still loading - please try again in a moment.');
    doc.registerFontkit(fontkit);
    const pick = SCRIPT_FONTS.find((f) => f.test(text)) || SCRIPT_FONTS[SCRIPT_FONTS.length - 1];
    if (pick.needsShaper && typeof regeneratorRuntime === 'undefined') {
      await loadScriptOnce(REGENERATOR_URL, 'regeneratorRuntime');
    }
    if (!fontBytesCache[pick.url]) {
      const res = await fetch(pick.url);
      if (!res.ok) throw new Error(`Could not download the ${pick.label} font - check your connection and try again.`);
      fontBytesCache[pick.url] = await res.arrayBuffer();
    }
    const bytes = fontBytesCache[pick.url];
    // Record any characters this font cannot draw, so callers can say so plainly
    // instead of emitting silent blank boxes (Arabic, Hebrew, Devanagari, ...).
    let unsupported = [];
    try {
      if (!parsedFonts[pick.url]) parsedFonts[pick.url] = fontkit.create(new Uint8Array(bytes.slice(0)));
      const fk = parsedFonts[pick.url];
      const seen = new Set();
      for (const ch of String(text || '')) {
        const cp = ch.codePointAt(0);
        if (cp <= 0x20 || seen.has(ch)) continue;
        seen.add(ch);
        if (!fk.hasGlyphForCodePoint(cp)) unsupported.push(ch);
      }
    } catch (_) { unsupported = []; }
    // Subsetting is set PER FONT because pdf-lib's subsetter behaves differently
    // for each (all verified by rendering the output, not by assumption):
    //   Thai  (47KB)   subset:true  - correct; subset:false drops glyphs (gaps mid-word)
    //   CJK   (15.7MB) subset:true  - correct for CJK, and far too big to embed whole
    //   Noto Sans (543KB) subset:false - subset:true renders Latin-Extended/Greek/
    //     Cyrillic blank, so this one is embedded intact
    const embedded = await doc.embedFont(bytes, { subset: pick.subset });
    try { embedded.__unsupported = unsupported; } catch (_) {}
    return embedded;
  };

  // Global scope helper definitions for landing page compatibility
  const parseRanges = (str, max) => {
    const picked = new Set();
    if (!str.trim()) return null;
    for (const part of str.split(',')) {
      const m = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(part);
      if (!m) return null;
      let a = +m[1];
      let b = m[2] ? +m[2] : a;
      if (a > b) [a, b] = [b, a];
      if (a < 1 || b > max) return null;
      for (let i = a; i <= b; i++) picked.add(i);
    }
    return [...picked].sort((x, y) => x - y);
  };

  async function renderPreview(state, canvasId, wrapId) {
    const canvas = $(canvasId);
    const page = await state.doc.getPage(state.pageNum);
    const containerW = Math.min(560, $(wrapId).parentElement.clientWidth || 560);
    const vp1 = page.getViewport({ scale: 1 });
    const scale = (containerW / vp1.width) * (window.devicePixelRatio > 1 ? 1.5 : 1);
    const vp = page.getViewport({ scale });
    canvas.width = Math.ceil(vp.width);
    canvas.height = Math.ceil(vp.height);
    canvas.style.width = `${containerW}px`;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    setTimeout(() => { try { page.cleanup(); } catch(e){} }, 0);
    $$('.place-marker', $(wrapId)).forEach((m) => m.remove());
  }

  const clickToNorm = (e, canvas) => {
    const rect = canvas.getBoundingClientRect();
    return {
      nx: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      ny: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };

  const decodeDataUrlBytes = (dataUrl) => {
    const base64 = dataUrl.split(',')[1];
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  };

  const getRotatedOrigin = (Vx, Vy, w, h, page) => {
    const { width: pw, height: ph } = page.getSize();
    const angle = page.getRotation().angle || 0;
    
    let cx, cy, pdfRotate;
    if (angle === 90) {
      cx = Vy; cy = Vx; pdfRotate = 90;
    } else if (angle === 180) {
      cx = pw - Vx; cy = Vy; pdfRotate = 180;
    } else if (angle === 270) {
      cx = pw - Vy; cy = ph - Vx; pdfRotate = 270;
    } else {
      cx = Vx; cy = ph - Vy; pdfRotate = 0;
    }
    
    const rad = pdfRotate * Math.PI / 180;
    const dx = (w/2) * Math.cos(rad) - (h/2) * Math.sin(rad);
    const dy = (w/2) * Math.sin(rad) + (h/2) * Math.cos(rad);
    
    return { x: cx - dx, y: cy - dy, rotate: degrees(pdfRotate) };
  };

  const wrapText = (text, font, size, maxWidth) => {
    const words = text.split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const word of words) {
      const probe = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(probe, size) <= maxWidth) {
        line = probe;
      } else {
        if (line) lines.push(line);
        let w = word;
        while (font.widthOfTextAtSize(w, size) > maxWidth && w.length > 1) {
          let cut = w.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(w.slice(0, cut), size) > maxWidth) cut--;
          lines.push(w.slice(0, cut));
          w = w.slice(cut);
        }
        line = w;
      }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [''];
  };

  const hexToRgb = (hex) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex);
    const n = m ? parseInt(m[1], 16) : 0;
    return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  };

  // ---------------------------------------------------- multi-file batch layer
  // Tools listed here accept many files at once. Each module still processes a
  // single file with its own state and click handler (untouched); this layer
  // feeds the files one by one, captures each result via showResult and packs
  // everything into one ZIP. Per-file failures are reported by name and never
  // abort the remaining files. Tools that need per-file input (page ranges,
  // signatures, form values, merge/interleave) are deliberately not listed.
  const BATCH_TOOLS = new Set([
    'compress', 'targetsize', 'protect', 'watermark', 'pagenum', 'headfoot', 'rotate', 'flip',
    'grayscale', 'invert', 'bgcolor', 'scanned', 'flatten', 'metaremove', 'unannotate',
    'reverse', 'resize', 'longpage', 'duplicate', 'nup', 'removeblank', 'extractimg',
    'pdf2jpg', 'pdf2png', 'pdf2webp', 'pdf2word', 'pdf2text', 'pdf2md', 'pdf2html',
    'pdf2ppt', 'pdf2excel', 'ocr', 'word2pdf', 'excel2pdf',
  ]);
  const batches = {}; // tool -> { files, cb, i, running, outcome, results, failed }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const batchPicked = (tool) => {
    const b = batches[tool];
    const el = $(`#picked-${tool}`);
    const btn = $(`#btn-${tool}`);
    if (!b) return;
    const total = b.files.reduce((n, f) => n + f.size, 0);
    if (el) el.textContent = `Selected: ${b.files.length} files (${fmtBytes(total)}) — the same settings will be applied to each; you'll get a ZIP`;
    if (btn) {
      if (!btn.dataset.label) btn.dataset.label = btn.textContent;
      btn.textContent = `${btn.dataset.label} × ${b.files.length}`;
    }
  };
  const batchRestoreLabel = (tool) => {
    const btn = $(`#btn-${tool}`);
    if (btn && btn.dataset.label) btn.textContent = btn.dataset.label;
  };
  const runBatch = async (tool) => {
    const b = batches[tool];
    const btn = $(`#btn-${tool}`);
    if (!b || b.running || !btn) return;
    b.running = true; b.results = []; b.failed = [];
    hideResult(tool);
    try {
      for (b.i = 0; b.i < b.files.length; b.i++) {
        const f = b.files[b.i];
        b.outcome = null;
        // Re-select this file through the module's own callback (may be async
        // when it reads page counts or renders thumbnails).
        try { const r = b.cb([f]); if (r && typeof r.then === 'function') await r; }
        catch (e) { b.outcome = { err: e.message || String(e) }; }
        if (!b.outcome) {
          batchPicked(tool);
          for (let n = 0; n < 100 && btn.disabled; n++) await sleep(50);
          if (btn.disabled) b.outcome = { err: 'could not load this file' };
        }
        if (!b.outcome) {
          // Leave the user's own click dispatch first: HTMLElement.click() is a
          // no-op while a click on the same element is still in progress.
          await sleep(0);
          btn.click(); // the module's normal handler; result/error arrive via showResult/setStatus
          let idle = 0;
          while (!b.outcome) {
            await sleep(100);
            // handler finished (button re-enabled) without producing anything
            if (!btn.disabled) { if (++idle > 10) b.outcome = { err: 'no output produced' }; } else idle = 0;
          }
        }
        if (b.outcome.err) b.failed.push(`${f.name} — ${b.outcome.err}`);
        else b.results.push(b.outcome);
      }
    } finally {
      b.running = false;
    }
    for (let n = 0; n < 100 && btn.disabled; n++) await sleep(50);
    btn.disabled = false;
    if (!b.results.length) {
      setStatus(tool, `❌ No files could be processed.\n${b.failed.join('\n')}`, 'error');
      return;
    }
    setStatus(tool, 'Packing ZIP…');
    const zip = new JSZip();
    const used = new Set();
    b.results.forEach((r) => {
      let name = r.filename, k = 2;
      while (used.has(name)) { name = r.filename.replace(/(\.[^.]+)?$/, ` (${k++})$1`); }
      used.add(name);
      zip.file(name, r.blob);
    });
    const blob = await zip.generateAsync({ type: 'blob' });
    const zipName = `${tool}_${b.results.length}_files.zip`;
    showResult(tool, blob, zipName, 'application/zip', `${zipName} · ${b.results.length} of ${b.files.length} files · ${fmtBytes(blob.size)}`);
    if (b.failed.length) setStatus(tool, `⚠️ ${b.results.length} done, ${b.failed.length} skipped: ${b.failed.join('; ')}`, 'error');
  };

  const setStatus = (tool, msg, kind = 'info') => {
    const el = $(`#status-${tool}`);
    if (!el) return;
    const b = batches[tool];
    if (b && b.running) {
      if (kind === 'error') { if (!b.outcome) b.outcome = { err: String(msg).replace(/^❌\s*/, '') }; }
      else if (msg) msg = `[${b.i + 1}/${b.files.length}] ${b.files[b.i].name}: ${msg}`;
    }
    el.textContent = msg;
    el.className = 'mt-4 text-sm font-medium ' +
      (kind === 'error' ? 'text-red-700' : kind === 'success' ? 'text-emerald-700' : 'text-slate-500');
  };



  const results = {}; // tool -> { blob, filename }
  const showResult = (tool, bytesOrBlob, filename, mime, infoText) => {
    const blob = bytesOrBlob instanceof Blob ? bytesOrBlob : new Blob([bytesOrBlob], { type: mime });
    const b = batches[tool];
    if (b && b.running) { if (!b.outcome) b.outcome = { blob, filename }; return; }
    results[tool] = { blob, filename };
    $(`div#res-${tool}`).classList.remove('hidden');
    $(`#info-${tool}`).textContent = infoText || `${filename} · ${fmtBytes(blob.size)}`;
    setStatus(tool, '✅ Done! Your file is ready below.', 'success');
    // Inline preview-before-download: render the produced PDF so users can
    // verify it before downloading. Gated on a viewable PDF + a preview slot.
    if (blob.type === 'application/pdf' && $(`#preview-result-${tool}`)) mountResultPreview(tool, blob);
    afterResult(tool);
    resultListeners.forEach((fn) => { try { fn(tool, blob, filename); } catch (e) { console.warn('[upmypdf] result listener failed:', e); } });
  };

  // Fired on every successful result: log an analytics event, remember the tool
  // for the "Recently used" row, and add a "Process another file" reset button.
  function afterResult(tool) {
    try { if (window.gtag) gtag('event', 'tool_completed', { tool_name: tool, page_path: location.pathname }); } catch (_) {}
    try {
      const h2 = document.querySelector(`#panel-${tool} h2`);
      const name = (h2 && h2.textContent.trim()) || tool;
      const url = location.pathname;
      if (url && url !== '/' && !/\/index\.html$/.test(url)) {
        const KEY = 'upmypdf_recent';
        let list = [];
        try { list = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (_) {}
        list = list.filter((r) => r && r.url !== url);
        list.unshift({ name, url });
        localStorage.setItem(KEY, JSON.stringify(list.slice(0, 6)));
      }
    } catch (_) {}
    const res = document.getElementById(`res-${tool}`);
    if (res && !res.querySelector('.do-another')) {
      const dl = res.querySelector('[id^="dl-"]');
      if (dl) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'do-another btn border border-slate-300 rounded-xl px-5 py-3 font-semibold hover:bg-slate-100';
        b.textContent = '↻ Process another file';
        b.addEventListener('click', () => { hideResult(tool); const dz = document.getElementById(`dz-${tool}`); if (dz) dz.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
        dl.insertAdjacentElement('afterend', b);
      }
    }
    chainButtons(tool);
  }
  $$('[id^="dl-"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tool = btn.id.slice(3);
      const r = results[tool];
      if (!r) return;
      const url = URL.createObjectURL(r.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = r.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    });
  });

  const hideResult = (tool) => {
    $(`#res-${tool}`)?.classList.add('hidden');
    const pv = $(`#preview-result-${tool}`);
    if (pv) { pv.classList.add('hidden'); pv.innerHTML = ''; }
    delete results[tool];
  };

  // Render a produced PDF inline (with page navigation) so the user can confirm
  // it looks right before downloading. Best-effort: any failure (e.g. the file
  // is itself password-protected, as Protect output is) just hides the preview
  // and never blocks the download. Declared as a hoisted function so showResult
  // can call it regardless of source order.
  async function mountResultPreview(tool, blob) {
    const host = $(`#preview-result-${tool}`);
    if (!host) return;
    try {
      const buf = await blob.arrayBuffer();
      const doc = await pdfjsLib.getDocument({ data: buf.slice(0) }).promise;
      const total = doc.numPages;
      let cur = 1;
      host.classList.remove('hidden');
      host.innerHTML =
        `<div class="text-xs font-semibold text-slate-500 mb-2">👁️ Preview — check this looks right before downloading</div>
         <div class="relative inline-block border border-slate-200 rounded-xl overflow-hidden bg-white">
           <canvas class="preview-canvas" style="cursor:default"></canvas>
         </div>
         <div class="mt-2 flex items-center gap-3 text-sm">
           <button type="button" data-prev class="btn border border-slate-300 rounded-lg px-3 py-1 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed">‹ Prev</button>
           <span data-label class="text-slate-500"></span>
           <button type="button" data-next class="btn border border-slate-300 rounded-lg px-3 py-1 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed">Next ›</button>
         </div>`;
      const canvas = host.querySelector('canvas');
      const label = host.querySelector('[data-label]');
      const prev = host.querySelector('[data-prev]');
      const next = host.querySelector('[data-next]');
      const draw = async () => {
        const page = await doc.getPage(cur);
        const containerW = Math.min(460, host.clientWidth || 460);
        const vp1 = page.getViewport({ scale: 1 });
        const scale = (containerW / vp1.width) * (window.devicePixelRatio > 1 ? 1.5 : 1);
        const vp = page.getViewport({ scale });
        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);
        canvas.style.width = `${containerW}px`;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
setTimeout(() => { try { page.cleanup(); } catch(e){} }, 0);
        label.textContent = `Page ${cur} of ${total}`;
        prev.disabled = cur <= 1;
        next.disabled = cur >= total;
      };
      prev.addEventListener('click', () => { if (cur > 1) { cur--; draw(); } });
      next.addEventListener('click', () => { if (cur < total) { cur++; draw(); } });
      await draw();
    } catch (_) {
      host.classList.add('hidden');
      host.innerHTML = '';
    }
  }

  const baseName = (name) => name.replace(/\.[^.]+$/, '');

  const dropCallbacks = {}; // tool -> select callback (see feedTool)
  const feedTool = (tool, file) => { const cb = dropCallbacks[tool]; if (!cb) throw new Error(`No tool "${tool}" on this page`); return cb([file]); };
  const resultListeners = [];
  const onResult = (fn) => resultListeners.push(fn);
  const setupDropzone = (tool, onFilesRaw) => {
    const dz = $(`#dz-${tool}`);
    const input = $(`#file-${tool}`);
    if (!dz || !input) { console.warn(`[upmypdf] ${tool}: dropzone markup incomplete, skipped`); return; }
    const batchable = BATCH_TOOLS.has(tool);
    const onFiles = !batchable ? onFilesRaw : (files) => {
      if (files.length > 1) {
        batches[tool] = { files, cb: onFilesRaw, running: false };
        const r = onFilesRaw([files[0]]);
        Promise.resolve(r).then(() => batchPicked(tool), () => batchPicked(tool));
        return;
      }
      delete batches[tool];
      batchRestoreLabel(tool);
      return onFilesRaw(files);
    };
    if (batchable) {
      if (input) input.multiple = true;
      const btn = $(`#btn-${tool}`);
      if (btn) btn.addEventListener('click', (e) => {
        const b = batches[tool];
        if (!b || b.running || b.files.length < 2) return;
        e.preventDefault(); e.stopImmediatePropagation();
        runBatch(tool);
      }, true);
      const lang = (document.documentElement.lang || 'en').toLowerCase();
      if (lang.startsWith('en') && !dz.querySelector('.batch-hint')) {
        const hint = document.createElement('p');
        hint.className = 'batch-hint mt-1 text-xs text-slate-500';
        hint.textContent = 'Several files? Select them all — same settings, one ZIP.';
        dz.appendChild(hint);
      }
    }
    dropCallbacks[tool] = onFiles; // lets the Workspace page hand a file straight to a tool
    dz.addEventListener('click', () => input.click());
    input.addEventListener('change', () => {
      if (input.files.length) onFiles([...input.files]);
      input.value = '';
    });
    ['dragover', 'dragenter'].forEach((ev) =>
      dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('dragover'); }));
    ['dragleave', 'drop'].forEach((ev) =>
      dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('dragover'); }));
    dz.addEventListener('drop', (e) => {
      const files = [...e.dataTransfer.files];
      if (files.length) onFiles(files);
    });
  };

  const canvasToJpeg = (canvas, quality) =>
    new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? b.arrayBuffer().then(resolve, reject) : reject(new Error('Canvas export failed'))),
        'image/jpeg',
        quality
      );
    });

  const _activePdfJsDocs = new Set();
  const loadPdfJs = async (data, password) => {
    if (_activePdfJsDocs.size >= 4) {
      const oldest = _activePdfJsDocs.values().next().value;
      try { oldest.destroy(); } catch (e) {}
      _activePdfJsDocs.delete(oldest);
    }
    const doc = await pdfjsLib.getDocument({ data: data.slice(0), password }).promise;
    _activePdfJsDocs.add(doc);
    return doc;
  };

  // ---------------------------------------------------- encrypted-PDF support
  // pdf-lib (1.17.1) cannot decrypt content streams, so an encrypted source —
  // even one with NO open password (owner-only / permissions encryption) —
  // makes PDFDocument.load throw "is encrypted". pdf.js *can* open such files
  // (it auto-tries an empty user password), so when pdf-lib balks we re-open
  // with pdf.js and rasterize each page into a fresh, unencrypted document the
  // editing tools can work on. We only surface an error when a real open
  // password is actually required — matching the rule "no password ⇒ no error".
  const PW_NEEDED_MSG = 'This PDF needs a password to open — unlock it first.';
  const rasterizeToDoc = async (src, scale = 2, quality = 0.85) => {
    const out = await PDFDocument.create();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    for (let i = 1; i <= src.numPages; i++) {
      const page = await src.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale });
      canvas.width = Math.ceil(vp.width);
      canvas.height = Math.ceil(vp.height);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
setTimeout(() => { try { page.cleanup(); } catch(e){} }, 0);
      const jpg = await out.embedJpg(await canvasToJpeg(canvas, quality));
      out.addPage([vp1.width, vp1.height]).drawImage(jpg, { x: 0, y: 0, width: vp1.width, height: vp1.height });
    }
    return out;
  };
  // Load a PDF for pdf-lib editing, transparently decrypting no-password
  // encryption. Throws PW_NEEDED_MSG only when a real open password is required.
  const loadPdfForEdit = async (buf) => {
    try {
      return await PDFDocument.load(buf.slice(0));
    } catch (err) {
      if (!/encrypt/i.test(String(err))) throw err;
      let src;
      try {
        src = await loadPdfJs(buf);
      } catch (e) {
        if (e?.name === 'PasswordException') throw new Error(PW_NEEDED_MSG);
        throw e;
      }
      return rasterizeToDoc(src);
    }
  };
  // Page count only — avoids rasterizing just to probe an encrypted file.
  const readPageCount = async (buf) => {
    try {
      return (await PDFDocument.load(buf.slice(0))).getPageCount();
    } catch (err) {
      if (!/encrypt/i.test(String(err))) throw err;
      try {
        return (await loadPdfJs(buf)).numPages;
      } catch (e) {
        if (e?.name === 'PasswordException') throw new Error(PW_NEEDED_MSG);
        throw e;
      }
    }
  };

  // Lazily inject a third-party UMD script once, resolving when its global is
  // available. Used for the heavier, less-common converters (PptxGenJS, SheetJS)
  // so the core tools stay lightweight.
  const scriptPromises = {};
  const loadScriptOnce = (src, globalName) => {
    if (window[globalName]) return Promise.resolve(window[globalName]);
    if (!scriptPromises[src]) {
      scriptPromises[src] = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = () => (window[globalName] ? resolve(window[globalName])
          : reject(new Error('Converter library failed to initialize.')));
        s.onerror = () => { delete scriptPromises[src]; reject(new Error('Could not load a required library — check your connection and try again.')); };
        document.head.appendChild(s);
      });
    }
    return scriptPromises[src];
  };

    // Expose core helpers to window for modular tools
  window.appHelpers = { $, $$, fmtBytes, baseName, loadPdfJs, loadPdfForEdit, canvasToJpeg, setupDropzone, showResult, hideResult, setStatus, feedTool, onResult, PW_NEEDED_MSG, PDFLib, getUnicodeFont, adjustThai, renderPreview, decodeDataUrlBytes, getRotatedOrigin, clickToNorm, loadScriptOnce };

  // ----------------------------------------------------------- view routing
  // Two page types share this script:
  //  - The homepage hub ("/") has #home-view (card grid) + #tool-view and swaps
  //    panels in place, mirroring the active tool in the URL hash.
  //  - Dedicated static landing pages (/merge-pdf/, /sign-pdf/, ...) declare
  //    <body data-default-tool="..."> and ship without #home-view. They never
  //    write to the URL, so each route remains a clean, individually indexable
  //    document with its own immutable <head> metadata.
  const TOOLS = ['editimages', 'rmwatermark', 'merge', 'split', 'rotate', 'compress', 'unlock', 'protect', 'sign', 'seal', 'type', 'pagenum', 'watermark', 'word2pdf', 'pdf2word', 'img2pdf', 'pdf2jpg', 'pdf2png', 'grayscale', 'redact', 'extractimg', 'addpage', 'pdf2ppt', 'pdf2excel', 'excel2pdf', 'delete', 'organize', 'crop', 'nup', 'ocr', 'targetsize', 'pdf2text', 'pdf2md', 'pdf2html', 'text2pdf', 'wordcount', 'metaview', 'metaedit', 'metaremove', 'flatten', 'unannotate', 'reverse', 'duplicate', 'interleave', 'zippdf', 'resize', 'invert', 'flip', 'scanned', 'longpage', 'split-horiz', 'addcover', 'removeblank', 'pdf2webp', 'svg2pdf', 'md2pdf', 'bgcolor', 'dimensions', 'links', 'compare', 'booklet', 'formfiller', 'png2pdf', 'webp2pdf', 'bmp2pdf', 'gif2pdf', 'tiff2pdf', 'divide', 'addimage', 'embedfile', 'extractfiles', 'xml2pdf', 'inspect', 'html2pdf', 'imgcompress', 'imgresize', 'imgconvert', 'heic2jpg', 'imgtargetsize', 'imgcrop', 'photoid', 'imgbgremove', 'imgocr', 'imgrotate', 'imgwatermark', 'imground', 'faviconmk', 'imgpalette', 'imgmerge', 'scan', 'letterhead', 'pdfgrid', 'headfoot', 'bates', 'qrcode', 'textdiff', 'batchrename', 'highlighter', 'bookmark', 'tableextract', 'invoice', 'imagecollage', 'workspace', 'erase', 'edittext', 'annotate', 'formcreate', 'certsign', 'findredact', 'pdfa'];
  const DEDICATED_TOOL = document.body.dataset.defaultTool || '';
  const activate = (view, scroll = true) => {
    const isTool = TOOLS.includes(view);
    $('#home-view')?.classList.toggle('hidden', isTool);
    $('#tool-view')?.classList.toggle('hidden', !isTool);
    if (isTool) {
      $$('.panel').forEach((p) => p.classList.add('hidden'));
      $(`#panel-${view}`)?.classList.remove('hidden');
    }
    if (!DEDICATED_TOOL) {
      history.replaceState(null, '', isTool ? `#${view}` : location.pathname + location.search);
    }
    if (scroll) window.scrollTo(0, 0);
  };
  $$('[data-tool]').forEach((b) => b.addEventListener('click', () => activate(b.dataset.tool)));
  $$('[data-home]').forEach((b) => b.addEventListener('click', () => activate('home')));

  // Close the language dropdown when clicking outside it.
  document.addEventListener('click', (e) => {
    $$('details.lang-switch[open]').forEach((d) => {
      if (!d.contains(e.target)) d.removeAttribute('open');
    });
  });
  activate(location.hash.replace('#', '') || DEDICATED_TOOL || 'home', false);
  // Use-case pages may declare a preset (e.g. <body data-preset='{"mb":2}'>) to
  // pre-fill a tool's options on load.
  try {
    const preset = document.body.dataset.preset && JSON.parse(document.body.dataset.preset);
    if (preset && preset.mb != null && $('#mb-targetsize')) $('#mb-targetsize').value = preset.mb;
  } catch (_) {}
  if ($('#year')) $('#year').textContent = new Date().getFullYear();

  // The original tool modules below predate the self-guard pattern and touch
  // their panel elements unconditionally. Lean pages (a single tool, e.g. the
  // localised /th/ pages) legitimately lack the others, so each module is
  // wrapped individually: a missing panel skips just that module instead of
  // aborting the rest of app.js. Gating the whole block on one panel was wrong
  // - a lean merge page satisfies the gate but still lacks compress, sign, etc.
  try {
  // ============================================================== COMPRESS
  const compressState = { file: null };
  setupDropzone('compress', ([f]) => {
    compressState.file = f;
    $('#picked-compress').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
    $('#btn-compress').disabled = false;
    hideResult('compress');
    setStatus('compress', '');
  });
  const COMPRESS_PRESETS = {
    extreme: { scale: 1.0, quality: 0.45 },
    balanced: { scale: 1.5, quality: 0.62 },
    light: { scale: 2.0, quality: 0.8 },
  };
  $('#btn-compress').addEventListener('click', async () => {
    const f = compressState.file;
    if (!f) return;
    const btn = $('#btn-compress');
    btn.disabled = true;
    hideResult('compress');
    const { scale, quality } = COMPRESS_PRESETS[$('#quality-compress').value];
    try {
      const data = await f.arrayBuffer();
      const src = await loadPdfJs(data);
      const out = await PDFDocument.create();
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      for (let i = 1; i <= src.numPages; i++) {
        setStatus('compress', `Compressing page ${i} of ${src.numPages}…`);
        const page = await src.getPage(i);
        const vp1 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale });
        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
setTimeout(() => { try { page.cleanup(); } catch(e){} }, 0);
        const jpg = await out.embedJpg(await canvasToJpeg(canvas, quality));
        const p = out.addPage([vp1.width, vp1.height]);
        p.drawImage(jpg, { x: 0, y: 0, width: vp1.width, height: vp1.height });
      }
      const bytes = await out.save({ useObjectStreams: true });
      const saved = Math.max(0, Math.round((1 - bytes.length / f.size) * 100));
      showResult('compress', bytes, `${baseName(f.name)}_compressed.pdf`, 'application/pdf',
        `${fmtBytes(f.size)} → ${fmtBytes(bytes.length)} (${saved}% smaller)`);
    } catch (err) {
      setStatus('compress',
        `❌ ${err?.name === 'PasswordException' ? 'This PDF is password-protected — unlock it first.' : err.message || err}`,
        'error');
    } finally {
      btn.disabled = false;
    }
  });
  } catch (e) { if (window.console) console.warn('[upmypdf] tool module skipped on this page:', e && e.message); }
  try {
  // ================================================================ UNLOCK
  // Accepts one or many PDFs that share the same password. One file → plain
  // PDF download; several → ZIP of the unlocked copies. Files that fail
  // (wrong password, corrupt) are reported by name without aborting the rest.
  const unlockState = { files: [] };
  setupDropzone('unlock', (fs) => {
    const files = fs.filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
    if (!files.length) { setStatus('unlock', '❌ Please choose PDF files.', 'error'); return; }
    unlockState.files = files;
    const total = files.reduce((n, f) => n + f.size, 0);
    $('#picked-unlock').textContent = files.length === 1
      ? `Selected: ${files[0].name} (${fmtBytes(files[0].size)})`
      : `Selected: ${files.length} PDFs (${fmtBytes(total)}) — the same password will be tried on each`;
    $('#btn-unlock').textContent = files.length === 1 ? 'Unlock PDF' : `Unlock ${files.length} PDFs`;
    $('#btn-unlock').disabled = false;
    hideResult('unlock');
    setStatus('unlock', '');
  });
  const unlockOne = async (f, password, label) => {
    const data = await f.arrayBuffer();
    let src;
    try {
      src = await loadPdfJs(data, password);
    } catch (err) {
      if (err?.name === 'PasswordException') {
        throw new Error(password
          ? 'Incorrect password. Please check it and try again.'
          : 'This PDF requires a password — enter it above and try again.');
      }
      throw err;
    }
    const out = await PDFDocument.create();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    for (let i = 1; i <= src.numPages; i++) {
      setStatus('unlock', `${label}Rebuilding page ${i} of ${src.numPages}…`);
      const page = await src.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: 2 });
      canvas.width = Math.ceil(vp.width);
      canvas.height = Math.ceil(vp.height);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      setTimeout(() => { try { page.cleanup(); } catch(e){} }, 0);
      const jpg = await out.embedJpg(await canvasToJpeg(canvas, 0.85));
      const p = out.addPage([vp1.width, vp1.height]);
      p.drawImage(jpg, { x: 0, y: 0, width: vp1.width, height: vp1.height });
    }
    try { src.destroy(); _activePdfJsDocs.delete(src); } catch (e) {}
    return out.save({ useObjectStreams: true });
  };
  $('#btn-unlock').addEventListener('click', async () => {
    const files = unlockState.files;
    if (!files.length) return;
    const btn = $('#btn-unlock');
    btn.disabled = true;
    hideResult('unlock');
    const password = $('#pw-unlock').value || undefined;
    try {
      if (files.length === 1) {
        const f = files[0];
        const bytes = await unlockOne(f, password, '');
        showResult('unlock', bytes, `${baseName(f.name)}_unlocked.pdf`, 'application/pdf');
        return;
      }
      const zip = new JSZip();
      const failed = [];
      let done = 0;
      for (let k = 0; k < files.length; k++) {
        const f = files[k];
        const label = `[${k + 1}/${files.length}] ${f.name}: `;
        try {
          const bytes = await unlockOne(f, password, label);
          zip.file(`${baseName(f.name)}_unlocked.pdf`, bytes);
          done++;
        } catch (err) {
          failed.push(`${f.name} — ${err.message || err}`);
        }
      }
      if (!done) throw new Error(`No files could be unlocked.\n${failed.join('\n')}`);
      setStatus('unlock', 'Packing ZIP…');
      const blob = await zip.generateAsync({ type: 'blob' });
      const info = `unlocked_pdfs.zip · ${done} of ${files.length} PDFs · ${fmtBytes(blob.size)}`;
      showResult('unlock', blob, 'unlocked_pdfs.zip', 'application/zip', info);
      if (failed.length) {
        setStatus('unlock', `⚠️ ${done} unlocked, ${failed.length} skipped: ${failed.join('; ')}`, 'error');
      }
    } catch (err) {
      setStatus('unlock', `❌ ${err.message || err}`, 'error');
    } finally {
      btn.disabled = false;
    }
  });
  } catch (e) { if (window.console) console.warn('[upmypdf] tool module skipped on this page:', e && e.message); }
  try {
  // =========================================================== TYPE ON PDF
  const typeState = { file: null, doc: null, pageNum: 1, items: [] };
  // Removed local hexToRgb (moved to global helper section)
  const renderTypeItems = () => {
    const ul = $('#items-type');
    ul.innerHTML = '';
    typeState.items.forEach((it, i) => {
      const li = document.createElement('li');
      li.className = 'flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-4 py-1.5';
      li.innerHTML = `<span class="truncate">“${escapeHtml(it.text)}” — page ${it.page}, ${it.size}pt</span>
        <button data-i="${i}" class="ml-auto border border-red-200 text-red-700 rounded-lg px-2.5 py-0.5 hover:bg-red-50">✕</button>`;
      ul.appendChild(li);
    });
    $('#btn-type').disabled = typeState.items.length === 0;
    redrawTypeMarkers();
  };
  const redrawTypeMarkers = () => {
    const wrap = $('#wrap-type');
    $$('.place-marker', wrap).forEach((m) => m.remove());
    const canvas = $('#preview-type');
    typeState.items.filter((it) => it.page === typeState.pageNum).forEach((it) => {
      const m = document.createElement('div');
      m.className = 'place-marker font-semibold whitespace-nowrap';
      m.style.left = `${it.nx * 100}%`;
      m.style.top = `${it.ny * 100}%`;
      m.style.color = it.colorHex;
      m.style.fontSize = `${Math.max(8, it.size * (canvas.clientWidth / (it.pageW || 595)))}px`;
      m.textContent = it.text;
      wrap.appendChild(m);
    });
  };
  $('#items-type').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-i]');
    if (!btn) return;
    typeState.items.splice(+btn.dataset.i, 1);
    renderTypeItems();
  });
  setupDropzone('type', async ([f]) => {
    try {
      typeState.file = f;
      typeState.items = [];
      hideResult('type');
      setStatus('type', 'Loading preview…');
      typeState.doc = await loadPdfJs(await f.arrayBuffer());
      typeState.pageNum = 1;
      $('#page-type').value = 1;
      $('#page-type').max = typeState.doc.numPages;
      $('#pages-type').textContent = `/ ${typeState.doc.numPages} pages`;
      $('#picked-type').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      $('#work-type').classList.remove('hidden');
      await renderPreview(typeState, '#preview-type', '#wrap-type');
      renderTypeItems();
      setStatus('type', 'Type your text above, then click on the page to place it. Repeat as needed.');
    } catch (err) {
      setStatus('type',
        `❌ ${err?.name === 'PasswordException' ? 'This PDF is password-protected — unlock it first.' : err.message || err}`,
        'error');
    }
  });
  $('#page-type').addEventListener('change', async () => {
    if (!typeState.doc) return;
    typeState.pageNum = Math.min(Math.max(1, +$('#page-type').value || 1), typeState.doc.numPages);
    $('#page-type').value = typeState.pageNum;
    await renderPreview(typeState, '#preview-type', '#wrap-type');
    redrawTypeMarkers();
  });
  $('#preview-type').addEventListener('click', async (e) => {
    if (!typeState.doc) return;
    const text = $('#text-input').value.trim();
    if (!text) {
      setStatus('type', 'Type some text in the box first, then click the page.', 'error');
      return;
    }
    const { nx, ny } = clickToNorm(e, $('#preview-type'));
    const page = await typeState.doc.getPage(typeState.pageNum);
    typeState.items.push({
      text,
      nx,
      ny,
      page: typeState.pageNum,
      size: Math.min(72, Math.max(6, +$('#text-size').value || 14)),
      colorHex: $('#text-color').value,
      pageW: page.getViewport({ scale: 1 }).width,
    });
    setStatus('type', '');
    renderTypeItems();
  });
  $('#btn-type').addEventListener('click', async () => {
    const btn = $('#btn-type');
    btn.disabled = true;
    hideResult('type');
    try {
      setStatus('type', 'Writing text into PDF…');
      const doc = await loadPdfForEdit(await typeState.file.arrayBuffer());
      const needsUnicode = typeState.items.some((it) => hasUnicode(it.text));
      const font = needsUnicode ? await getUnicodeFont(doc, typeState.items.map(i=>i.text).join("")) : await doc.embedFont(StandardFonts.Helvetica);
      for (const it of typeState.items) {
        const page = doc.getPage(it.page - 1);
        const { width: pw, height: ph } = page.getSize();
        const angle = page.getRotation().angle || 0;
        const vw = (angle === 90 || angle === 270) ? ph : pw;
        const vh = (angle === 90 || angle === 270) ? pw : ph;
        
        const textToDraw = (needsUnicode ? adjustThai(it.text) : toWinAnsi(it.text)) || ' ';
        const textWidth = font.widthOfTextAtSize(textToDraw, it.size);
        const Vx = it.nx * vw + textWidth / 2;
        const Vy = (vh - it.ny * vh - it.size * 0.78) + it.size / 2;
        const pos = getRotatedOrigin(Vx, Vy, textWidth, it.size, page);

        page.drawText(textToDraw, {
          x: pos.x,
          y: pos.y,
          rotate: pos.rotate,
          size: it.size,
          font,
          color: hexToRgb(it.colorHex),
        });
      }
      const bytes = await doc.save();
      showResult('type', bytes, `${baseName(typeState.file.name)}_edited.pdf`, 'application/pdf');
    } catch (err) {
      setStatus('type', `❌ ${err.message || err}`, 'error');
    } finally {
      btn.disabled = typeState.items.length === 0;
    }
  });
  } catch (e) { if (window.console) console.warn('[upmypdf] tool module skipped on this page:', e && e.message); }
  try {
  // ============================================================ WORD -> PDF
  const w2pState = { file: null };
  setupDropzone('word2pdf', ([f]) => {
    if (!/\.docx$/i.test(f.name)) {
      setStatus('word2pdf', '❌ Please choose a .docx file (legacy .doc is not supported).', 'error');
      return;
    }
    w2pState.file = f;
    $('#picked-word2pdf').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
    $('#btn-word2pdf').disabled = false;
    hideResult('word2pdf');
    setStatus('word2pdf', '');
  });

  // Removed local wrapText (moved to global helper section)

  $('#btn-word2pdf').addEventListener('click', async () => {
    const f = w2pState.file;
    if (!f) return;
    const btn = $('#btn-word2pdf');
    btn.disabled = true;
    hideResult('word2pdf');
    try {
      setStatus('word2pdf', 'Reading document…');
      const { value: html } = await mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() });
      const dom = new DOMParser().parseFromString(html, 'text/html');

      const blocks = [];
      const walk = (node, inList) => {
        for (const el of node.children) {
          const tag = el.tagName.toLowerCase();
          if (tag === 'ul' || tag === 'ol') {
            walk(el, true);
          } else if (tag === 'li') {
            blocks.push({ text: `• ${el.textContent.trim()}`, size: 11.5, bold: false, indent: 16 });
            walk(el, true);
          } else if (/^h[1-6]$/.test(tag)) {
            const level = +tag[1];
            blocks.push({ text: el.textContent.trim(), size: [22, 17, 14.5, 13, 12, 11.5][level - 1], bold: true, indent: 0 });
          } else if (tag === 'table') {
            for (const tr of el.querySelectorAll('tr')) {
              const cells = [...tr.children].map((td) => td.textContent.trim()).filter(Boolean);
              if (cells.length) blocks.push({ text: cells.join('  |  '), size: 10.5, bold: false, indent: 8 });
            }
          } else if (tag === 'p' || tag === 'div' || tag === 'blockquote') {
            const t = el.textContent.trim();
            if (t) blocks.push({ text: t, size: 11.5, bold: false, indent: inList ? 16 : 0 });
            else blocks.push({ text: '', size: 11.5, bold: false, indent: 0 });
          }
        }
      };
      walk(dom.body, false);
      if (!blocks.some((b) => b.text)) throw new Error('No readable text found in this document.');

      setStatus('word2pdf', 'Laying out PDF…');
      const doc = await PDFDocument.create();
      const needsUnicode = blocks.some((b) => hasUnicode(b.text));
      const fontReg = needsUnicode ? await getUnicodeFont(doc, blocks.map(b=>b.text).join("")) : await doc.embedFont(StandardFonts.Helvetica);
      const fontBold = needsUnicode ? fontReg : await doc.embedFont(StandardFonts.HelveticaBold);
      const PAGE_W = 595.28, PAGE_H = 841.89, MARGIN = 56; // A4
      let page = doc.addPage([PAGE_W, PAGE_H]);
      let y = PAGE_H - MARGIN;
      for (const b of blocks) {
        const font = b.bold ? fontBold : fontReg;
        const text = needsUnicode ? adjustThai(b.text) : toWinAnsi(b.text);
        const maxW = PAGE_W - MARGIN * 2 - b.indent;
        const lineH = b.size * 1.45;
        if (!text) { y -= lineH * 0.7; continue; }
        for (const line of wrapText(text, font, b.size, maxW)) {
          if (y < MARGIN + b.size) {
            page = doc.addPage([PAGE_W, PAGE_H]);
            y = PAGE_H - MARGIN;
          }
          page.drawText(line, { x: MARGIN + b.indent, y: y - b.size, size: b.size, font, color: rgb(0.07, 0.09, 0.15) });
          y -= lineH;
        }
        y -= b.size * 0.35; // paragraph spacing
      }
      const bytes = await doc.save({ useObjectStreams: true });
      showResult('word2pdf', bytes, `${baseName(f.name)}.pdf`, 'application/pdf',
        `${baseName(f.name)}.pdf · ${doc.getPageCount()} pages · ${fmtBytes(bytes.length)}`);
    } catch (err) {
      setStatus('word2pdf', `❌ ${err.message || err}`, 'error');
    } finally {
      btn.disabled = false;
    }
  });
  } catch (e) { if (window.console) console.warn('[upmypdf] tool module skipped on this page:', e && e.message); }
  try {
  // ============================================================ PDF -> WORD
  const p2wState = { file: null };
  setupDropzone('pdf2word', ([f]) => {
    p2wState.file = f;
    $('#picked-pdf2word').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
    $('#btn-pdf2word').disabled = false;
    hideResult('pdf2word');
    setStatus('pdf2word', '');
  });
  $('#btn-pdf2word').addEventListener('click', async () => {
    const f = p2wState.file;
    if (!f) return;
    const btn = $('#btn-pdf2word');
    btn.disabled = true;
    hideResult('pdf2word');
    try {
      const office = window.appOffice;
      const src = await loadPdfJs(await f.arrayBuffer());
      const pages = await office.analyzeDocument(src, (i, n) => setStatus('pdf2word', `Reading page ${i} of ${n}…`));
      if (!pages.some((pg) => pg.blocks.some((bk) => bk.type === 'para' || bk.type === 'table'))) {
        throw new Error('No selectable text found — this looks like a scanned PDF. Run it through OCR first, then convert.');
      }
      setStatus('pdf2word', 'Building the Word document…');
      const blob = await office.buildDocx(pages, baseName(f.name));
      const nTables = pages.reduce((a, pg) => a + pg.blocks.filter((bk) => bk.type === 'table').length, 0);
      const nImgs = pages.reduce((a, pg) => a + pg.blocks.filter((bk) => bk.type === 'image').length, 0);
      const nBad = pages.reduce((a, pg) => a + (pg.damaged || 0), 0);
      showResult('pdf2word', blob, `${baseName(f.name)}.docx`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        `${baseName(f.name)}.docx · ${src.numPages} page${src.numPages > 1 ? 's' : ''}${nTables ? ` · ${nTables} table${nTables > 1 ? 's' : ''}` : ''}${nImgs ? ` · ${nImgs} image${nImgs > 1 ? 's' : ''}` : ''} · ${fmtBytes(blob.size)}${nBad ? ` · ⚠️ ${nBad} character${nBad > 1 ? 's' : ''} (for example Thai tone marks) could not be read from this PDF's text layer and are missing — run OCR first if you need every character exact` : ''}`);
    } catch (err) {
      setStatus('pdf2word',
        `❌ ${err?.name === 'PasswordException' ? 'This PDF is password-protected — unlock it first.' : err.message || err}`,
        'error');
    } finally {
      btn.disabled = false;
    }
  });
  } catch (e) { if (window.console) console.warn('[upmypdf] tool module skipped on this page:', e && e.message); }
  try {
  // ============================================================ JPG TO PDF
  const i2pState = { files: [] };
  const renderI2pList = () => {
    const ul = $('#files-img2pdf');
    ul.innerHTML = '';
    i2pState.files.forEach((f, i) => {
      const li = document.createElement('li');
      li.className = 'flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-sm';
      li.innerHTML = `<span class="font-medium truncate">${escapeHtml(f.name)}</span>
        <span class="text-slate-400 whitespace-nowrap">${fmtBytes(f.size)}</span>
        <span class="ml-auto flex gap-1">
          <button data-act="up" data-i="${i}" class="border border-slate-300 rounded-lg px-2.5 py-0.5 hover:bg-white" title="Move up">↑</button>
          <button data-act="down" data-i="${i}" class="border border-slate-300 rounded-lg px-2.5 py-0.5 hover:bg-white" title="Move down">↓</button>
          <button data-act="rm" data-i="${i}" class="border border-red-200 text-red-700 rounded-lg px-2.5 py-0.5 hover:bg-red-50" title="Remove">✕</button>
        </span>`;
      ul.appendChild(li);
    });
    $('#btn-img2pdf').disabled = i2pState.files.length === 0;
  };
  $('#files-img2pdf').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const i = +btn.dataset.i;
    const act = btn.dataset.act;
    if (act === 'rm') i2pState.files.splice(i, 1);
    if (act === 'up' && i > 0) [i2pState.files[i - 1], i2pState.files[i]] = [i2pState.files[i], i2pState.files[i - 1]];
    if (act === 'down' && i < i2pState.files.length - 1)
      [i2pState.files[i + 1], i2pState.files[i]] = [i2pState.files[i], i2pState.files[i + 1]];
    renderI2pList();
  });
  setupDropzone('img2pdf', (files) => {
    const imgs = files.filter((f) => /\.(jpe?g|png)$/i.test(f.name) || ['image/jpeg', 'image/png'].includes(f.type));
    if (!imgs.length) {
      setStatus('img2pdf', '❌ Please choose JPG or PNG images.', 'error');
      return;
    }
    i2pState.files.push(...imgs);
    hideResult('img2pdf');
    setStatus('img2pdf', '');
    renderI2pList();
  });
  $('#btn-img2pdf').addEventListener('click', async () => {
    const btn = $('#btn-img2pdf');
    btn.disabled = true;
    hideResult('img2pdf');
    try {
      const mode = $('#size-img2pdf').value;
      const A4 = [595.28, 841.89];
      const MARGIN = 36;
      const out = await PDFDocument.create();
      for (let i = 0; i < i2pState.files.length; i++) {
        const f = i2pState.files[i];
        setStatus('img2pdf', `Adding image ${i + 1} of ${i2pState.files.length}: ${f.name}…`);
        const data = await f.arrayBuffer();
        const isPng = f.type === 'image/png' || /\.png$/i.test(f.name);
        let img;
        try {
          img = isPng ? await out.embedPng(data) : await out.embedJpg(data);
        } catch {
          throw new Error(`"${f.name}" could not be read — please use standard JPG or PNG images.`);
        }
        if (mode === 'fit') {
          const page = out.addPage([img.width, img.height]);
          page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
        } else {
          const page = out.addPage(A4);
          const scale = Math.min((A4[0] - MARGIN * 2) / img.width, (A4[1] - MARGIN * 2) / img.height);
          const w = img.width * scale;
          const h = img.height * scale;
          page.drawImage(img, { x: (A4[0] - w) / 2, y: (A4[1] - h) / 2, width: w, height: h });
        }
      }
      const bytes = await out.save({ useObjectStreams: true });
      showResult('img2pdf', bytes, 'images.pdf', 'application/pdf',
        `images.pdf · ${i2pState.files.length} page${i2pState.files.length > 1 ? 's' : ''} · ${fmtBytes(bytes.length)}`);
    } catch (err) {
      setStatus('img2pdf', `❌ ${err.message || err}`, 'error');
    } finally {
      btn.disabled = i2pState.files.length === 0;
    }
  });
  } catch (e) { if (window.console) console.warn('[upmypdf] tool module skipped on this page:', e && e.message); }
  try {
  // ============================================================ PDF TO JPG
  const p2jState = { file: null };
  setupDropzone('pdf2jpg', ([f]) => {
    p2jState.file = f;
    $('#picked-pdf2jpg').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
    $('#btn-pdf2jpg').disabled = false;
    hideResult('pdf2jpg');
    setStatus('pdf2jpg', '');
  });
  $('#btn-pdf2jpg').addEventListener('click', async () => {
    const f = p2jState.file;
    if (!f) return;
    const btn = $('#btn-pdf2jpg');
    btn.disabled = true;
    hideResult('pdf2jpg');
    try {
      const hi = $('#quality-pdf2jpg').value === 'high';
      const scale = hi ? 2 : 1.5;
      const quality = hi ? 0.92 : 0.8;
      const src = await loadPdfJs(await f.arrayBuffer());
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const images = [];
      for (let i = 1; i <= src.numPages; i++) {
        setStatus('pdf2jpg', `Rendering page ${i} of ${src.numPages}…`);
        const page = await src.getPage(i);
        const vp = page.getViewport({ scale });
        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
setTimeout(() => { try { page.cleanup(); } catch(e){} }, 0);
        images.push(await canvasToJpeg(canvas, quality));
      }
      if (images.length === 1) {
        showResult('pdf2jpg', new Blob([images[0]], { type: 'image/jpeg' }), `${baseName(f.name)}.jpg`, 'image/jpeg');
      } else {
        setStatus('pdf2jpg', 'Packing images into a ZIP…');
        const zip = new JSZip();
        const pad = String(images.length).length;
        images.forEach((img, i) =>
          zip.file(`${baseName(f.name)}_page_${String(i + 1).padStart(pad, '0')}.jpg`, img));
        const blob = await zip.generateAsync({ type: 'blob' });
        showResult('pdf2jpg', blob, `${baseName(f.name)}_images.zip`, 'application/zip',
          `${images.length} images · ${fmtBytes(blob.size)}`);
      }
    } catch (err) {
      setStatus('pdf2jpg',
        `❌ ${err?.name === 'PasswordException' ? 'This PDF is password-protected — unlock it first.' : err.message || err}`,
        'error');
    } finally {
      btn.disabled = !p2jState.file;
    }
  });
  } catch (e) { if (window.console) console.warn('[upmypdf] tool module skipped on this page:', e && e.message); }
  try {
  // ======================================================== PAGE NUMBERS
  const pnState = { file: null };
  setupDropzone('pagenum', ([f]) => {
    pnState.file = f;
    $('#picked-pagenum').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
    $('#btn-pagenum').disabled = false;
    hideResult('pagenum');
    setStatus('pagenum', '');
  });
  $('#btn-pagenum').addEventListener('click', async () => {
    const f = pnState.file;
    if (!f) return;
    const btn = $('#btn-pagenum');
    btn.disabled = true;
    hideResult('pagenum');
    try {
      setStatus('pagenum', 'Adding page numbers…');
      const doc = await loadPdfForEdit(await f.arrayBuffer());
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const total = doc.getPageCount();
      const fmt = $('#fmt-pagenum').value;
      const pos = $('#pos-pagenum').value;
      const SIZE = 10;
      const MARGIN = 28;
      for (let i = 0; i < total; i++) {
        const page = doc.getPage(i);
        const { width: pw, height: ph } = page.getSize();
        const angle = page.getRotation().angle || 0;
        const vw = (angle === 90 || angle === 270) ? ph : pw;
        const vh = (angle === 90 || angle === 270) ? pw : ph;
        
        const label = fmt === 'pageofn' ? `Page ${i + 1} of ${total}` : String(i + 1);
        const tw = font.widthOfTextAtSize(label, SIZE);
        
        const Vx = pos.endsWith('left') ? MARGIN : pos.endsWith('right') ? vw - MARGIN - tw : (vw - tw) / 2;
        const Vy = pos.startsWith('top') ? vh - MARGIN : 18;
        
        const VxCenter = Vx + tw / 2;
        const VyCenter = Vy + SIZE / 2;
        const origin = getRotatedOrigin(VxCenter, VyCenter, tw, SIZE, page);
        
        page.drawText(label, { x: origin.x, y: origin.y, rotate: origin.rotate, size: SIZE, font, color: rgb(0.3, 0.3, 0.3) });
      }
      const bytes = await doc.save();
      showResult('pagenum', bytes, `${baseName(f.name)}_numbered.pdf`, 'application/pdf',
        `${total} pages numbered · ${fmtBytes(bytes.length)}`);
    } catch (err) {
      setStatus('pagenum',
        `❌ ${/encrypt/i.test(String(err)) ? 'This PDF is password-protected — unlock it first.' : err.message || err}`,
        'error');
    } finally {
      btn.disabled = !pnState.file;
    }
  });
  } catch (e) { if (window.console) console.warn('[upmypdf] tool module skipped on this page:', e && e.message); }
  try {
  // ============================================================ WATERMARK
  const wmState = { file: null };
  $('#opacity-watermark').addEventListener('input', () => {
    $('#opacity-val').textContent = `${$('#opacity-watermark').value}%`;
  });
  setupDropzone('watermark', ([f]) => {
    wmState.file = f;
    $('#picked-watermark').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
    $('#btn-watermark').disabled = false;
    hideResult('watermark');
    setStatus('watermark', '');
  });
  $('#btn-watermark').addEventListener('click', async () => {
    const f = wmState.file;
    if (!f) return;
    const raw = $('#text-watermark').value.trim();
    if (!raw) {
      setStatus('watermark', 'Type the watermark text first — e.g. CONFIDENTIAL or DRAFT.', 'error');
      return;
    }
    const btn = $('#btn-watermark');
    btn.disabled = true;
    hideResult('watermark');
    try {
      setStatus('watermark', 'Stamping watermark…');
      const doc = await loadPdfForEdit(await f.arrayBuffer());
      const thai = hasUnicode(raw);
      const font = thai ? await getUnicodeFont(doc, raw) : await doc.embedFont(StandardFonts.HelveticaBold);
      const text = thai ? adjustThai(raw) : toWinAnsi(raw);
      const opacity = +$('#opacity-watermark').value / 100;
      const pos = ($('#pos-watermark') && $('#pos-watermark').value) || 'diagonal';
      const color = rgb(0.55, 0.55, 0.55);
      const cos45 = Math.cos(Math.PI / 4);
      for (const page of doc.getPages()) {
        const { width: pw, height: ph } = page.getSize();
        const angle = page.getRotation().angle || 0;
        const vw = (angle === 90 || angle === 270) ? ph : pw;
        const vh = (angle === 90 || angle === 270) ? pw : ph;
        
        // Auto-fit: scale a 60pt probe so the text spans a target width in points,
        // so the watermark always fits the page regardless of its dimensions.
        const w60 = font.widthOfTextAtSize(text, 60) || 1;
        const fit = (targetW, max) => Math.max(12, Math.min(max, (60 * targetW) / w60));
        if (pos === 'tile') {
          const size = fit(vw * 0.30, 46);
          const tw = font.widthOfTextAtSize(text, size);
          const stepX = tw + size * 2.2;
          const stepY = size * 3.2;
          for (let yy = -size; yy < vh + stepY; yy += stepY) {
            for (let xx = -tw; xx < vw + tw; xx += stepX) {
              const VxCenter = xx + tw / 2;
              const VyCenter = yy + size / 2;
              const center = getRotatedOrigin(VxCenter, VyCenter, 0, 0, page);
              const rad = (angle + 45) * Math.PI / 180;
              const dx = (tw/2) * Math.cos(rad) - (size/2) * Math.sin(rad);
              const dy = (tw/2) * Math.sin(rad) + (size/2) * Math.cos(rad);
              page.drawText(text, { x: center.x - dx, y: center.y - dy, size, font, color, opacity, rotate: degrees(angle + 45) });
            }
          }
        } else if (pos === 'diagonal') {
          const diag = Math.sqrt(vw * vw + vh * vh);
          const size = fit(diag * 0.6, 110);
          const tw = font.widthOfTextAtSize(text, size);
          const VxCenter = vw / 2;
          const VyCenter = vh / 2;
          const center = getRotatedOrigin(VxCenter, VyCenter, 0, 0, page);
          const rad = (angle + 45) * Math.PI / 180;
          const dx = (tw/2) * Math.cos(rad) - (size/2) * Math.sin(rad);
          const dy = (tw/2) * Math.sin(rad) + (size/2) * Math.cos(rad);
          page.drawText(text, {
            x: center.x - dx,
            y: center.y - dy,
            size, font, color, opacity, rotate: degrees(angle + 45),
          });
        } else {
          // horizontal placements: center / top / bottom
          const size = fit(vw * 0.7, 84);
          const tw = font.widthOfTextAtSize(text, size);
          const VxCenter = vw / 2;
          let Vy = pos === 'top' ? vh - 44 - size * 0.2
                 : pos === 'bottom' ? 40
                 : vh / 2 - size * 0.35;
          const VyCenter = Vy + size / 2;
          const origin = getRotatedOrigin(VxCenter, VyCenter, tw, size, page);
          page.drawText(text, { x: origin.x, y: origin.y, size, font, color, opacity, rotate: origin.rotate });
        }
      }
      const bytes = await doc.save();
      showResult('watermark', bytes, `${baseName(f.name)}_watermarked.pdf`, 'application/pdf');
    } catch (err) {
      setStatus('watermark',
        `❌ ${/encrypt/i.test(String(err)) ? 'This PDF is password-protected — unlock it first.' : err.message || err}`,
        'error');
    } finally {
      btn.disabled = !wmState.file;
    }
  });
  } catch (e) { if (window.console) console.warn('[upmypdf] tool module skipped on this page:', e && e.message); }
  try {
  // ============================================================== PROTECT
  // pdf-lib cannot write encrypted PDFs, so this tool lazily loads the
  // @cantoo/pdf-lib fork (which adds AES encryption) only when used. The fork's
  // UMD bundle also sets window.PDFLib, so we swap the global back immediately.
  const protState = { file: null };
  let encryptLibPromise = null;
  const getEncryptLib = () => {
    if (!encryptLibPromise) {
      encryptLibPromise = new Promise((resolve, reject) => {
        const orig = window.PDFLib;
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/@cantoo/pdf-lib/dist/pdf-lib.min.js';
        s.onload = () => {
          const lib = window.PDFLib;
          window.PDFLib = orig;
          lib && lib !== orig ? resolve(lib) : reject(new Error('Encryption library failed to initialize.'));
        };
        s.onerror = () => {
          window.PDFLib = orig;
          encryptLibPromise = null;
          reject(new Error('Could not load the encryption library — check your connection and try again.'));
        };
        document.head.appendChild(s);
      });
    }
    return encryptLibPromise;
  };
  setupDropzone('protect', ([f]) => {
    protState.file = f;
    $('#picked-protect').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
    $('#btn-protect').disabled = false;
    hideResult('protect');
    setStatus('protect', '');
  });
  $('#btn-protect').addEventListener('click', async () => {
    const f = protState.file;
    if (!f) return;
    const pw = $('#pw-protect').value;
    // Optional permission restrictions (print / copy / edit / annotate / fill).
    // When the panel has no permission checkboxes (older markup) behave as before.
    const permBox = (id) => { const el = $(`#perm-${id}`); return el ? el.checked : true; };
    const allow = { print: permBox('print'), copy: permBox('copy'), edit: permBox('edit'), annotate: permBox('annotate'), fill: permBox('fill'), assemble: permBox('assemble') };
    const restricted = Object.values(allow).some((v) => !v);
    if (pw.length < 4 && !(restricted && pw.length === 0)) {
      setStatus('protect', restricted ? 'Leave the open password empty, or make it at least 4 characters.' : 'Choose a password of at least 4 characters.', 'error');
      return;
    }
    const btn = $('#btn-protect');
    btn.disabled = true;
    hideResult('protect');
    try {
      setStatus('protect', 'Loading encryption engine…');
      const lib = await getEncryptLib();
      setStatus('protect', 'Encrypting PDF…');
      const doc = await lib.PDFDocument.load(await f.arrayBuffer());
      // The owner password is what lifts the restrictions again, so it must
      // differ from the open password (anyone who opens with the open password
      // would otherwise get full rights). Generate one if the user left it blank.
      let owner = ($('#owner-protect') ? $('#owner-protect').value : '') || '';
      let generated = false;
      if (restricted && (!owner || owner === pw)) {
        const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const rnd = crypto.getRandomValues(new Uint8Array(14));
        owner = Array.from(rnd, (v) => abc[v % abc.length]).join('');
        generated = true;
      }
      if (!restricted) owner = owner && owner !== pw ? owner : pw;
      const opts = { userPassword: pw, ownerPassword: owner };
      if (restricted) {
        opts.permissions = {
          printing: allow.print ? 'highResolution' : false,
          copying: allow.copy,
          modifying: allow.edit,
          annotating: allow.annotate,
          fillingForms: allow.fill,
          documentAssembly: allow.assemble,
          contentAccessibility: true,
        };
      }
      let bytes;
      if (typeof doc.encrypt === 'function') {
        await doc.encrypt(opts);
        bytes = await doc.save();
      } else {
        bytes = await doc.save(opts);
      }
      const note = restricted
        ? `Restricted${pw ? ' + password to open' : ' (opens without a password)'}. ${generated ? `Owner password (needed to change the restrictions — save it now): ${owner}` : 'Use your owner password to change the restrictions later.'}`
        : '';
      showResult('protect', bytes, `${baseName(f.name)}_protected.pdf`, 'application/pdf', note);
    } catch (err) {
      setStatus('protect',
        `❌ ${/encrypt/i.test(String(err)) && /load/i.test(String(err)) ? 'This PDF is already password-protected.' : err.message || err}`,
        'error');
    } finally {
      btn.disabled = !protState.file;
    }
  });
  } catch (e) { if (window.console) console.warn('[upmypdf] tool module skipped on this page:', e && e.message); }


  // ========================================================== DELETE PAGES
  // Self-guarded: only initializes on pages that contain its panel.
  if ($('#dz-delete')) {
    const delState = { file: null, pageCount: 0 };
    setupDropzone('delete', async ([f]) => {
      hideResult('delete');
      try {
        setStatus('delete', 'Reading PDF…');
        delState.pageCount = await readPageCount(await f.arrayBuffer());
        delState.file = f;
        $('#picked-delete').textContent = `Selected: ${f.name} (${fmtBytes(f.size)}) — ${delState.pageCount} pages`;
        $('#btn-delete').disabled = false;
        setStatus('delete', '');
      } catch (err) {
        delState.file = null;
        $('#btn-delete').disabled = true;
        setStatus('delete', `❌ ${/encrypt/i.test(String(err)) ? 'This PDF is password-protected — unlock it first.' : err.message || err}`, 'error');
      }
    });
    $('#btn-delete').addEventListener('click', async () => {
      const f = delState.file;
      if (!f) return;
      const btn = $('#btn-delete');
      btn.disabled = true;
      hideResult('delete');
      try {
        const picked = parseRanges($('#range-delete').value, delState.pageCount);
        if (!picked) throw new Error(`Enter valid pages between 1 and ${delState.pageCount}, e.g. 2, 5-7.`);
        const keep = Array.from({ length: delState.pageCount }, (_, i) => i + 1).filter((p) => !picked.includes(p));
        if (!keep.length) throw new Error('That would delete every page — nothing would be left to save.');
        setStatus('delete', `Removing ${picked.length} page${picked.length > 1 ? 's' : ''}…`);
        const src = await loadPdfForEdit(await f.arrayBuffer());
        const out = await PDFDocument.create();
        (await out.copyPages(src, keep.map((p) => p - 1))).forEach((p) => out.addPage(p));
        const bytes = await out.save({ useObjectStreams: true });
        showResult('delete', bytes, `${baseName(f.name)}_pages_removed.pdf`, 'application/pdf',
          `${picked.length} removed · ${keep.length} of ${delState.pageCount} pages kept · ${fmtBytes(bytes.length)}`);
      } catch (err) {
        setStatus('delete', `❌ ${err.message || err}`, 'error');
      } finally {
        btn.disabled = !delState.file;
      }
    });
  }

  // ====================================================== ORGANIZE / REORDER
  // Thumbnails of every page: drag (or use the arrows on phones) to reorder, rotate a
  // single page, duplicate it, remove it, insert pages from other PDFs or pictures, or
  // add a blank page. The toolbar is built here so every page that carries this panel
  // gets it without changing its markup.
  if ($('#dz-organize')) {
    const orgState = { file: null, sources: [], size: [595, 842] };
    const wrap = $('#thumbs-organize');
    const updateOrgReady = () => {
      $('#btn-organize').disabled = !(orgState.file && wrap.querySelectorAll('.thumb').length > 0);
      const n = wrap.querySelectorAll('.thumb').length;
      const cnt = $('#org-count'); if (cnt) cnt.textContent = n ? `${n} page${n > 1 ? 's' : ''}` : '';
    };
    const BTN = 'w-6 h-6 flex items-center justify-center text-[11px] bg-white/95 border border-slate-300 text-slate-700 rounded-full hover:bg-brand-50 shadow-sm';
    const renumber = () => { [...wrap.querySelectorAll('.thumb')].forEach((t, i) => { const tag = t.querySelector('.org-num'); if (tag) tag.textContent = i + 1; }); updateOrgReady(); };
    const makeThumb = (canvas, data) => {
      const div = document.createElement('div');
      div.className = 'thumb relative border border-slate-200 rounded-lg bg-white p-1 cursor-move select-none';
      div.draggable = true;
      Object.entries(data).forEach(([k, v]) => { div.dataset[k] = v; });
      div.dataset.rot = data.rot || 0;
      const box = document.createElement('div');
      box.className = 'flex items-center justify-center overflow-hidden';
      canvas.className = 'w-full h-auto rounded pointer-events-none transition-transform';
      canvas.style.transform = `rotate(${div.dataset.rot}deg)`;
      box.appendChild(canvas);
      div.appendChild(box);
      const tag = document.createElement('div');
      tag.className = 'org-num absolute bottom-1 left-1 text-[10px] font-bold text-white bg-slate-900/70 rounded px-1.5 py-0.5 pointer-events-none';
      div.appendChild(tag);
      const bar = document.createElement('div');
      bar.className = 'absolute top-1 right-1 flex gap-1';
      const mk = (label, title, fn, extra = '') => { const b = document.createElement('button'); b.type = 'button'; b.className = BTN + extra; b.textContent = label; b.title = title; b.setAttribute('aria-label', title); b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); return b; };
      bar.append(
        mk('⟳', 'Rotate this page', () => { div.dataset.rot = (+div.dataset.rot + 90) % 360; canvas.style.transform = `rotate(${div.dataset.rot}deg)`; }),
        mk('⧉', 'Duplicate this page', () => {
          const c2 = document.createElement('canvas'); c2.width = canvas.width; c2.height = canvas.height; c2.getContext('2d').drawImage(canvas, 0, 0);
          const copy = makeThumb(c2, { src: div.dataset.src, page: div.dataset.page, blank: div.dataset.blank || '', rot: div.dataset.rot });
          div.after(copy); renumber();
        }),
        mk('✕', 'Remove this page', () => {
          if (wrap.querySelectorAll('.thumb').length > 1) { div.remove(); renumber(); }
          else setStatus('organize', 'At least one page must remain.', 'error');
        }, ' text-red-600 border-red-200'),
      );
      div.appendChild(bar);
      // arrows: reordering by touch, where drag and drop is not available
      const nav = document.createElement('div');
      nav.className = 'absolute bottom-1 right-1 flex gap-1';
      nav.append(
        mk('◀', 'Move earlier', () => { const p = div.previousElementSibling; if (p) { wrap.insertBefore(div, p); renumber(); } }),
        mk('▶', 'Move later', () => { const n = div.nextElementSibling; if (n) { wrap.insertBefore(n, div); renumber(); } }),
      );
      div.appendChild(nav);
      return div;
    };
    const addPdf = async (buf, label) => {
      const srcIdx = orgState.sources.push(buf.slice(0)) - 1;
      const src = await loadPdfJs(buf.slice(0));
      for (let i = 1; i <= src.numPages; i++) {
        setStatus('organize', `Rendering ${label ? `${label}, ` : ''}page ${i} of ${src.numPages}…`);
        const page = await src.getPage(i);
        if (!orgState.sources.length || (srcIdx === 0 && i === 1)) { const v1 = page.getViewport({ scale: 1 }); orgState.size = [v1.width, v1.height]; }
        const vp = page.getViewport({ scale: 0.4 });
        const c = document.createElement('canvas');
        c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        setTimeout(() => { try { page.cleanup(); } catch (e) { /* ignore */ } }, 0);
        wrap.appendChild(makeThumb(c, { src: srcIdx, page: i - 1 }));
      }
      renumber();
      return src.numPages;
    };
    // a picture becomes a page of its own (sized like the picture, fitted to A4 width)
    const imageToPdf = async (file) => {
      const doc = await PDFDocument.create();
      let bytes = new Uint8Array(await file.arrayBuffer()); let isPng = /png/i.test(file.type);
      if (!/jpe?g|png/i.test(file.type)) {
        const bmp = await createImageBitmap(file); const cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height; cv.getContext('2d').drawImage(bmp, 0, 0);
        bytes = new Uint8Array(await (await new Promise((r) => cv.toBlob(r, 'image/png'))).arrayBuffer()); isPng = true;
      }
      const img = isPng ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      const w = 595, h = (img.height / img.width) * 595;
      const p = doc.addPage([w, h]);
      p.drawImage(img, { x: 0, y: 0, width: w, height: h });
      return (await doc.save()).buffer;
    };
    // toolbar, inserted once above the thumbnails
    const tools = document.createElement('div');
    tools.className = 'mb-3 flex flex-wrap items-center gap-2 text-sm';
    tools.innerHTML = '<label class="btn cursor-pointer rounded-lg px-3 py-1.5 border border-brand-600 text-brand-700 font-semibold hover:bg-brand-50">➕ Insert PDF or pictures<input type="file" id="org-insert" accept="application/pdf,.pdf,image/*" multiple class="hidden" /></label>'
      + '<button type="button" id="org-blank" class="btn rounded-lg px-3 py-1.5 border border-slate-300">⬜ Add blank page</button>'
      + '<button type="button" id="org-rotall" class="btn rounded-lg px-3 py-1.5 border border-slate-300">⟳ Rotate all</button>'
      + '<span id="org-count" class="text-xs font-semibold text-slate-500"></span>'
      + '<span class="w-full text-xs text-slate-500">Drag pages to reorder (or use ◀ ▶). ⟳ rotates, ⧉ duplicates, ✕ removes a page.</span>';
    wrap.parentNode.insertBefore(tools, wrap);
    $('#org-insert').addEventListener('change', async () => {
      const files = [...$('#org-insert').files]; $('#org-insert').value = '';
      if (!orgState.file || !files.length) return;
      try {
        for (const f of files) {
          if (/pdf/i.test(f.type) || /\.pdf$/i.test(f.name)) await addPdf(await f.arrayBuffer(), f.name);
          else await addPdf(await imageToPdf(f), f.name);
        }
        setStatus('organize', `✅ Added ${files.length} file${files.length > 1 ? 's' : ''} at the end. Drag the new pages where you want them.`, 'success');
      } catch (err) { setStatus('organize', `❌ ${err?.name === 'PasswordException' ? 'That PDF is password-protected — unlock it first.' : err.message || err}`, 'error'); }
    });
    $('#org-blank').addEventListener('click', () => {
      if (!orgState.file) return;
      const [w, h] = orgState.size;
      const c = document.createElement('canvas'); c.width = Math.ceil(w * 0.4); c.height = Math.ceil(h * 0.4);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      wrap.appendChild(makeThumb(c, { src: -1, page: -1, blank: `${w}x${h}` }));
      renumber();
    });
    $('#org-rotall').addEventListener('click', () => {
      wrap.querySelectorAll('.thumb').forEach((t) => { t.dataset.rot = (+t.dataset.rot + 90) % 360; const c = t.querySelector('canvas'); if (c) c.style.transform = `rotate(${t.dataset.rot}deg)`; });
    });
    setupDropzone('organize', async ([f]) => {
      hideResult('organize');
      try {
        setStatus('organize', 'Rendering page thumbnails…');
        orgState.file = f; orgState.sources = [];
        wrap.innerHTML = '';
        const n = await addPdf(await f.arrayBuffer());
        $('#work-organize').classList.remove('hidden');
        $('#picked-organize').textContent = `Selected: ${f.name} (${fmtBytes(f.size)}) — ${n} pages.`;
        setStatus('organize', '');
        updateOrgReady();
      } catch (err) {
        setStatus('organize', `❌ ${err?.name === 'PasswordException' ? 'This PDF is password-protected — unlock it first.' : err.message || err}`, 'error');
      }
    });
    // HTML5 drag-and-drop reordering (mouse)
    let dragEl = null;
    wrap.addEventListener('dragstart', (e) => {
      const t = e.target.closest('.thumb');
      if (!t) return;
      dragEl = t;
      t.classList.add('opacity-40');
    });
    wrap.addEventListener('dragend', () => {
      if (dragEl) dragEl.classList.remove('opacity-40');
      dragEl = null;
      renumber();
    });
    wrap.addEventListener('dragover', (e) => {
      e.preventDefault();
      const t = e.target.closest('.thumb');
      if (!t || !dragEl || t === dragEl) return;
      const r = t.getBoundingClientRect();
      const afterX = (e.clientX - r.left) > r.width / 2;
      wrap.insertBefore(dragEl, afterX ? t.nextSibling : t);
    });
    $('#btn-organize').addEventListener('click', async () => {
      const f = orgState.file;
      if (!f) return;
      const btn = $('#btn-organize');
      btn.disabled = true;
      hideResult('organize');
      try {
        const thumbs = [...wrap.querySelectorAll('.thumb')];
        if (!thumbs.length) throw new Error('No pages left to save.');
        setStatus('organize', 'Rebuilding PDF in the new order…');
        const docs = [];
        for (const buf of orgState.sources) docs.push(await loadPdfForEdit(buf.slice(0)));
        const out = await PDFDocument.create();
        for (const t of thumbs) {
          let p;
          if (t.dataset.blank) { const [w, h] = t.dataset.blank.split('x').map(Number); p = out.addPage([w, h]); }
          else { [p] = await out.copyPages(docs[+t.dataset.src], [+t.dataset.page]); out.addPage(p); }
          const r = +t.dataset.rot || 0;
          if (r) p.setRotation(degrees(((p.getRotation().angle || 0) + r) % 360));
        }
        const bytes = await out.save({ useObjectStreams: true });
        showResult('organize', bytes, `${baseName(f.name)}_organized.pdf`, 'application/pdf',
          `${thumbs.length} pages · ${fmtBytes(bytes.length)}`);
      } catch (err) {
        setStatus('organize', `❌ ${err.message || err}`, 'error');
      } finally {
        updateOrgReady();
      }
    });
  }

  // ============================================================== CROP PDF
  if ($('#dz-crop')) {
    const cropState = { file: null };
    setupDropzone('crop', ([f]) => {
      cropState.file = f;
      $('#picked-crop').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-crop').disabled = false;
      hideResult('crop');
      setStatus('crop', '');
    });
    $('#btn-crop').addEventListener('click', async () => {
      const f = cropState.file;
      if (!f) return;
      const btn = $('#btn-crop');
      btn.disabled = true;
      hideResult('crop');
      try {
        const clamp = (v) => Math.min(45, Math.max(0, +v || 0));
        const T = clamp($('#crop-top').value), R = clamp($('#crop-right').value),
          B = clamp($('#crop-bottom').value), L = clamp($('#crop-left').value);
        if (T + B >= 90 || L + R >= 90) throw new Error('Those margins remove too much of the page — reduce them.');
        if (!T && !R && !B && !L) throw new Error('Enter how much to trim from at least one edge (in %).');
        setStatus('crop', 'Cropping pages…');
        const doc = await loadPdfForEdit(await f.arrayBuffer());
        for (const page of doc.getPages()) {
          const mb = page.getMediaBox();
          const nx = mb.x + (mb.width * L) / 100;
          const ny = mb.y + (mb.height * B) / 100;
          const nw = mb.width * (1 - (L + R) / 100);
          const nh = mb.height * (1 - (T + B) / 100);
          page.setCropBox(nx, ny, nw, nh);
        }
        const bytes = await doc.save();
        showResult('crop', bytes, `${baseName(f.name)}_cropped.pdf`, 'application/pdf');
      } catch (err) {
        setStatus('crop', `❌ ${/encrypt/i.test(String(err)) ? 'This PDF is password-protected — unlock it first.' : err.message || err}`, 'error');
      } finally {
        btn.disabled = !cropState.file;
      }
    });
  }

  // ===================================================== N-UP (PAGES/SHEET)
  if ($('#dz-nup')) {
    const nupState = { file: null };
    setupDropzone('nup', ([f]) => {
      nupState.file = f;
      $('#picked-nup').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-nup').disabled = false;
      hideResult('nup');
      setStatus('nup', '');
    });
    $('#btn-nup').addEventListener('click', async () => {
      const f = nupState.file;
      if (!f) return;
      const btn = $('#btn-nup');
      btn.disabled = true;
      hideResult('nup');
      try {
        const per = +$('#per-nup').value; // 2 or 4
        const A4P = [595.28, 841.89], A4L = [841.89, 595.28];
        const size = per === 2 ? A4L : A4P;
        const cols = 2, rows = per === 2 ? 1 : 2;
        const M = 18, GAP = 10;
        setStatus('nup', 'Arranging pages…');
        const src = await loadPdfForEdit(await f.arrayBuffer());
        const out = await PDFDocument.create();
        const n = src.getPageCount();
        const cellW = (size[0] - 2 * M - (cols - 1) * GAP) / cols;
        const cellH = (size[1] - 2 * M - (rows - 1) * GAP) / rows;
        for (let i = 0; i < n; i += per) {
          const sheet = out.addPage(size);
          for (let k = 0; k < per && i + k < n; k++) {
            const sp = src.getPage(i + k);
            let emb;
            try { emb = await out.embedPage(sp); } catch { continue; } // skip blank/contentless pages
            const sw = sp.getWidth(), sh = sp.getHeight();
            const scale = Math.min(cellW / sw, cellH / sh);
            const w = sw * scale, h = sh * scale;
            const col = k % cols, row = Math.floor(k / cols);
            const cx = M + col * (cellW + GAP) + (cellW - w) / 2;
            const cy = size[1] - M - row * (cellH + GAP) - cellH + (cellH - h) / 2;
            sheet.drawPage(emb, { x: cx, y: cy, width: w, height: h });
          }
        }
        const bytes = await out.save({ useObjectStreams: true });
        showResult('nup', bytes, `${baseName(f.name)}_${per}up.pdf`, 'application/pdf',
          `${Math.ceil(n / per)} sheets · ${fmtBytes(bytes.length)}`);
      } catch (err) {
        setStatus('nup', `❌ ${/encrypt/i.test(String(err)) ? 'This PDF is password-protected — unlock it first.' : err.message || err}`, 'error');
      } finally {
        btn.disabled = !nupState.file;
      }
    });
  }

  // ================================================================== OCR
  // Extracts text from scanned PDFs with Tesseract.js, loaded on demand and run
  // through a dedicated Web Worker that is explicitly terminated after the job.
  if ($('#dz-ocr')) {
    const ocrState = { file: null };
    let tessPromise = null;
    let ocrWorker = null;
    const loadTesseract = () => {
      if (window.Tesseract) return Promise.resolve(window.Tesseract);
      if (!tessPromise) {
        tessPromise = new Promise((resolve, reject) => {
          const sc = document.createElement('script');
          sc.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
          sc.onload = () => (window.Tesseract ? resolve(window.Tesseract) : reject(new Error('OCR engine failed to initialize.')));
          sc.onerror = () => { tessPromise = null; reject(new Error('Could not load the OCR engine — check your connection and try again.')); };
          document.head.appendChild(sc);
        });
      }
      return tessPromise;
    };
    const killWorker = () => {
      if (ocrWorker) { try { ocrWorker.terminate(); } catch (_) {} ocrWorker = null; }
    };
    // Terminate the worker if the user navigates away mid-job (prevents leaks).
    window.addEventListener('pagehide', killWorker);

    setupDropzone('ocr', ([f]) => {
      ocrState.file = f;
      $('#picked-ocr').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-ocr').disabled = false;
      hideResult('ocr');
      setStatus('ocr', '');
    });
    if ($('#copy-ocr')) {
      $('#copy-ocr').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText($('#ocr-text').value);
          const b = $('#copy-ocr'); const old = b.textContent;
          b.textContent = '✓ Copied'; setTimeout(() => (b.textContent = old), 1500);
        } catch (_) {
          $('#ocr-text').select(); document.execCommand('copy');
        }
      });
    }
    $('#btn-ocr').addEventListener('click', async () => {
      const f = ocrState.file;
      if (!f) return;
      const btn = $('#btn-ocr');
      btn.disabled = true;
      hideResult('ocr');
      try {
        const lang = $('#lang-ocr').value;             // eng | tha | eng+tha
        const dpi = +($('#dpi-ocr') ? $('#dpi-ocr').value : 2) || 2;  // 2x or 3x
        setStatus('ocr', 'Initializing OCR worker (first run downloads language data, ~10–20 MB)…');
        const Tesseract = await loadTesseract();
        const src = await loadPdfJs(await f.arrayBuffer());
        const total = src.numPages;
        killWorker();
        // Dedicated worker with a logger mapping the lifecycle to readable progress.
        ocrWorker = await Tesseract.createWorker(lang, 1, {
          logger: (m) => {
            if (m.status === 'recognizing text') {
              setStatus('ocr', `Recognizing text ${Math.round((m.progress || 0) * 100)}% — page ${ocrState._page || 1} of ${total}…`);
            } else if (m.status) {
              setStatus('ocr', m.status.charAt(0).toUpperCase() + m.status.slice(1) + '…');
            }
          },
        });
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        const wantPdf = ($('#out-ocr') ? $('#out-ocr').value : 'text') === 'pdf';
        const pagePdfs = [];   // searchable output: one Tesseract page-PDF per page
        let out = '';
        for (let i = 1; i <= total; i++) {
          ocrState._page = i;
          const page = await src.getPage(i);
          const vp = page.getViewport({ scale: dpi });
          const vp1 = page.getViewport({ scale: 1 });
          canvas.width = Math.ceil(vp.width);
          canvas.height = Math.ceil(vp.height);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
setTimeout(() => { try { page.cleanup(); } catch(e){} }, 0);
          const { data } = await ocrWorker.recognize(canvas, {}, wantPdf ? { pdf: true } : undefined);
          out += `--- Page ${i} ---\n${(data.text || '').trim()}\n\n`;
          if (wantPdf && data.pdf) pagePdfs.push({ bytes: new Uint8Array(data.pdf), w: vp1.width, h: vp1.height });
        }
        if (!out.replace(/--- Page \d+ ---/g, '').trim()) {
          throw new Error('No readable text was found. If this is a photo-only scan, try the 3× accuracy setting or a clearer, higher-resolution file.');
        }
        if ($('#ocr-text')) $('#ocr-text').value = out.trim();
        if (wantPdf && pagePdfs.length) {
          // Stitch the per-page searchable PDFs together and restore each page
          // to the original page size (Tesseract sizes pages by pixel count).
          setStatus('ocr', 'Building searchable PDF…');
          const merged = await PDFDocument.create();
          for (const pp of pagePdfs) {
            const d = await PDFDocument.load(pp.bytes);
            const [pg] = await merged.copyPages(d, [0]);
            const { width, height } = pg.getSize();
            pg.scaleContent(pp.w / width, pp.h / height);
            pg.setSize(pp.w, pp.h);
            merged.addPage(pg);
          }
          merged.setTitle(baseName(f.name));
          const bytes = await merged.save({ useObjectStreams: true });
          if ($('#dl-ocr')) $('#dl-ocr').textContent = '⬇️ Download Searchable PDF';
          showResult('ocr', bytes, `${baseName(f.name)}_searchable.pdf`, 'application/pdf',
            `${total} page${total > 1 ? 's' : ''} · ${fmtBytes(bytes.length)} · text is selectable and searchable`);
        } else {
          const blob = new Blob([out], { type: 'text/plain;charset=utf-8' });
          if ($('#dl-ocr')) $('#dl-ocr').textContent = '⬇️ Download Text';
          showResult('ocr', blob, `${baseName(f.name)}_text.txt`, 'text/plain',
            `${total} page${total > 1 ? 's' : ''} read · ${fmtBytes(blob.size)} of text`);
        }
      } catch (err) {
        setStatus('ocr', `❌ ${err?.name === 'PasswordException' ? 'This PDF is password-protected — unlock it first.' : err.message || err}`, 'error');
      } finally {
        killWorker();   // always release the worker — no lingering background memory
        btn.disabled = !ocrState.file;
      }
    });
  }

  // ===================================================== ADAPTIVE TARGET-SIZE
  // "Compress to under X MB": iterative rasterize → JPEG re-embed, capped passes.
  if ($('#dz-targetsize')) {
    const tsState = { file: null };
    setupDropzone('targetsize', ([f]) => {
      tsState.file = f;
      $('#picked-targetsize').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-targetsize').disabled = false;
      hideResult('targetsize');
      setStatus('targetsize', '');
    });
    // Up to 3 passes of decreasing scale/quality (spec: cap at 3 loops).
    const PASSES = [
      { scale: 2.0, quality: 0.72 },
      { scale: 1.5, quality: 0.58 },
      { scale: 1.1, quality: 0.42 },
    ];
    const rasterize = async (file, scale, quality) => {
      const src = await loadPdfJs(await file.arrayBuffer());
      const out = await PDFDocument.create();
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      for (let i = 1; i <= src.numPages; i++) {
        const page = await src.getPage(i);
        const vp1 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale });
        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
setTimeout(() => { try { page.cleanup(); } catch(e){} }, 0);
        const jpg = await out.embedJpg(await canvasToJpeg(canvas, quality));
        const p = out.addPage([vp1.width, vp1.height]);
        p.drawImage(jpg, { x: 0, y: 0, width: vp1.width, height: vp1.height });
      }
      return out.save({ useObjectStreams: true });
    };
    $('#btn-targetsize').addEventListener('click', async () => {
      const f = tsState.file;
      if (!f) return;
      const btn = $('#btn-targetsize');
      btn.disabled = true;
      hideResult('targetsize');
      try {
        const targetMB = parseFloat($('#mb-targetsize').value);
        if (!(targetMB > 0)) throw new Error('Enter a target size in MB, e.g. 2.');
        const targetBytes = targetMB * 1024 * 1024;
        if (f.size <= targetBytes) {
          showResult('targetsize', f, f.name, 'application/pdf',
            `Already ${fmtBytes(f.size)} — under your ${targetMB} MB target. No compression needed.`);
          return;
        }
        let best = null;
        for (let i = 0; i < PASSES.length; i++) {
          setStatus('targetsize', `Compressing — pass ${i + 1} of ${PASSES.length}…`);
          const bytes = await rasterize(f, PASSES[i].scale, PASSES[i].quality);
          if (!best || bytes.length < best.length) best = bytes;
          if (bytes.length <= targetBytes) { best = bytes; break; }
        }
        const met = best.length <= targetBytes;
        showResult('targetsize', best, `${baseName(f.name)}_under_${targetMB}MB.pdf`, 'application/pdf',
          met
            ? `${fmtBytes(f.size)} → ${fmtBytes(best.length)} ✓ under your ${targetMB} MB target.`
            : `${fmtBytes(f.size)} → ${fmtBytes(best.length)} — smallest achievable in 3 passes (just over ${targetMB} MB).`);
        if (!met) setStatus('targetsize', `Couldn't reach ${targetMB} MB without heavier quality loss — here is the smallest version.`, 'info');
      } catch (err) {
        setStatus('targetsize',
          `❌ ${err?.name === 'PasswordException' ? 'This PDF is password-protected — unlock it first.' : err.message || err}`, 'error');
      } finally {
        btn.disabled = !tsState.file;
      }
    });
  }

  // ========================================================== COMPANY SEAL
  // Stamp a corporate seal / stamp image onto a chosen page at a chosen spot.
  // Modeled on the Sign tool: render a page preview, click to place, size to fit.
  if ($('#dz-seal')) {
    const sealState = { file: null, doc: null, pageNum: 1, placement: null, dataUrl: null, natW: 1, natH: 1 };
    const updateSealReady = () => {
      $('#btn-seal').disabled = !(sealState.file && sealState.dataUrl && sealState.placement);
    };
    const redrawSealMarker = () => {
      const wrap = $('#wrap-seal');
      if (!wrap) return;
      $$('.place-marker', wrap).forEach((m) => m.remove());
      if (!sealState.placement || !sealState.dataUrl) return;
      const canvas = $('#preview-seal');
      const dispW = (+$('#seal-size').value / 100) * canvas.clientWidth;
      const dispH = dispW * (sealState.natH / sealState.natW);
      const m = document.createElement('img');
      m.src = sealState.dataUrl;
      m.className = 'place-marker';
      m.style.width = `${dispW}px`;
      m.style.height = `${dispH}px`;
      m.style.left = `${sealState.placement.nx * 100}%`;
      m.style.top = `${sealState.placement.ny * 100}%`;
      m.style.opacity = '0.92';
      wrap.appendChild(m);
    };
    $('#seal-size').addEventListener('input', () => {
      $('#seal-size-val').textContent = `${$('#seal-size').value}%`;
      redrawSealMarker();
    });
    $('#seal-img-input').addEventListener('change', () => {
      const f = $('#seal-img-input').files[0];
      if (!f) return;
      if (!/image\/(png|jpeg)/.test(f.type) && !/\.(png|jpe?g)$/i.test(f.name)) {
        setStatus('seal', '❌ Please choose a PNG or JPG seal image.', 'error');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        sealState.dataUrl = reader.result;
        const img = new Image();
        img.onload = () => { sealState.natW = img.naturalWidth || 1; sealState.natH = img.naturalHeight || 1; redrawSealMarker(); };
        img.src = reader.result;
        $('#seal-img-preview').innerHTML = `<img src="${reader.result}" alt="Seal preview" class="max-h-20 inline-block" />`;
        updateSealReady();
      };
      reader.readAsDataURL(f);
    });
    setupDropzone('seal', async ([f]) => {
      try {
        sealState.file = f;
        sealState.placement = null;
        hideResult('seal');
        setStatus('seal', 'Loading preview…');
        sealState.doc = await loadPdfJs(await f.arrayBuffer());
        sealState.pageNum = 1;
        $('#page-seal').value = 1;
        $('#page-seal').max = sealState.doc.numPages;
        $('#pages-seal').textContent = `/ ${sealState.doc.numPages}`;
        $('#picked-seal').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
        $('#work-seal').classList.remove('hidden');
        await renderPreview(sealState, '#preview-seal', '#wrap-seal');
        redrawSealMarker();
        setStatus('seal', 'Upload your seal image, then click on the page where it should go.');
      } catch (err) {
        setStatus('seal', `❌ ${err?.name === 'PasswordException' ? PW_NEEDED_MSG : err.message || err}`, 'error');
      }
      updateSealReady();
    });
    $('#page-seal').addEventListener('change', async () => {
      if (!sealState.doc) return;
      sealState.pageNum = Math.min(Math.max(1, +$('#page-seal').value || 1), sealState.doc.numPages);
      $('#page-seal').value = sealState.pageNum;
      sealState.placement = null;
      await renderPreview(sealState, '#preview-seal', '#wrap-seal');
      updateSealReady();
    });
    $('#preview-seal').addEventListener('click', (e) => {
      if (!sealState.doc) return;
      sealState.placement = clickToNorm(e, $('#preview-seal'));
      redrawSealMarker();
      updateSealReady();
    });
    $('#btn-seal').addEventListener('click', async () => {
      const btn = $('#btn-seal');
      btn.disabled = true;
      hideResult('seal');
      try {
        setStatus('seal', 'Stamping seal…');
        const doc = await loadPdfForEdit(await sealState.file.arrayBuffer());
        const pageIdx = Math.min(sealState.pageNum, doc.getPageCount()) - 1;
        const page = doc.getPage(pageIdx);
        const { width: pw, height: ph } = page.getSize();
        const angle = page.getRotation().angle || 0;
        const vw = (angle === 90 || angle === 270) ? ph : pw;
        const vh = (angle === 90 || angle === 270) ? pw : ph;
        const bytes = sealState.dataUrl.startsWith('data:') ? decodeDataUrlBytes(sealState.dataUrl) : await (await fetch(sealState.dataUrl)).arrayBuffer();
        const img = /^data:image\/png/i.test(sealState.dataUrl) ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
        const w = (vw * +$('#seal-size').value) / 100;
        const h = (w * img.height) / img.width;

        const Vx = sealState.placement.nx * vw;
        const Vy = vh - sealState.placement.ny * vh;
        const pos = getRotatedOrigin(Vx, Vy, w, h, page);

        page.drawImage(img, {
          ...pos,
          width: w,
          height: h,
        });
        const outBytes = await doc.save();
        showResult('seal', outBytes, `${baseName(sealState.file.name)}_sealed.pdf`, 'application/pdf');
      } catch (err) {
        setStatus('seal', `❌ ${err.message || err}`, 'error');
      } finally {
        updateSealReady();
      }
    });
  }

  // ============================================================ PDF TO PNG
  if ($('#dz-pdf2png')) {
    const p2pngState = { file: null };
    setupDropzone('pdf2png', ([f]) => {
      p2pngState.file = f;
      $('#picked-pdf2png').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-pdf2png').disabled = false;
      hideResult('pdf2png');
      setStatus('pdf2png', '');
    });
    const canvasToPng = (canvas) => new Promise((res, rej) =>
      canvas.toBlob((b) => (b ? b.arrayBuffer().then(res, rej) : rej(new Error('Canvas export failed'))), 'image/png'));
    $('#btn-pdf2png').addEventListener('click', async () => {
      const f = p2pngState.file;
      if (!f) return;
      const btn = $('#btn-pdf2png');
      btn.disabled = true;
      hideResult('pdf2png');
      try {
        const hi = $('#quality-pdf2png') && $('#quality-pdf2png').value === 'high';
        const scale = hi ? 2.5 : 1.5;
        const src = await loadPdfJs(await f.arrayBuffer());
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        const images = [];
        for (let i = 1; i <= src.numPages; i++) {
          setStatus('pdf2png', `Rendering page ${i} of ${src.numPages}…`);
          const page = await src.getPage(i);
          const vp = page.getViewport({ scale });
          canvas.width = Math.ceil(vp.width);
          canvas.height = Math.ceil(vp.height);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
setTimeout(() => { try { page.cleanup(); } catch(e){} }, 0);
          images.push(await canvasToPng(canvas));
        }
        if (images.length === 1) {
          showResult('pdf2png', new Blob([images[0]], { type: 'image/png' }), `${baseName(f.name)}.png`, 'image/png');
        } else {
          setStatus('pdf2png', 'Packing images into a ZIP…');
          const zip = new JSZip();
          const pad = String(images.length).length;
          images.forEach((img, i) => zip.file(`${baseName(f.name)}_page_${String(i + 1).padStart(pad, '0')}.png`, img));
          const blob = await zip.generateAsync({ type: 'blob' });
          showResult('pdf2png', blob, `${baseName(f.name)}_images.zip`, 'application/zip', `${images.length} images · ${fmtBytes(blob.size)}`);
        }
      } catch (err) {
        setStatus('pdf2png', `❌ ${err?.name === 'PasswordException' ? PW_NEEDED_MSG : err.message || err}`, 'error');
      } finally {
        btn.disabled = !p2pngState.file;
      }
    });
  }

  // ============================================================ GRAYSCALE
  if ($('#dz-grayscale')) {
    const gsState = { file: null };
    setupDropzone('grayscale', ([f]) => {
      gsState.file = f;
      $('#picked-grayscale').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-grayscale').disabled = false;
      hideResult('grayscale');
      setStatus('grayscale', '');
    });
    $('#btn-grayscale').addEventListener('click', async () => {
      const f = gsState.file;
      if (!f) return;
      const btn = $('#btn-grayscale');
      btn.disabled = true;
      hideResult('grayscale');
      try {
        const src = await loadPdfJs(await f.arrayBuffer());
        const out = await PDFDocument.create();
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        for (let i = 1; i <= src.numPages; i++) {
          setStatus('grayscale', `Converting page ${i} of ${src.numPages}…`);
          const page = await src.getPage(i);
          const vp1 = page.getViewport({ scale: 1 });
          const vp = page.getViewport({ scale: 2 });
          canvas.width = Math.ceil(vp.width);
          canvas.height = Math.ceil(vp.height);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
setTimeout(() => { try { page.cleanup(); } catch(e){} }, 0);
          const im = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const d = im.data;
          for (let p = 0; p < d.length; p += 4) {
            const g = (d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114) | 0;
            d[p] = d[p + 1] = d[p + 2] = g;
          }
          ctx.putImageData(im, 0, 0);
          const jpg = await out.embedJpg(await canvasToJpeg(canvas, 0.82));
          out.addPage([vp1.width, vp1.height]).drawImage(jpg, { x: 0, y: 0, width: vp1.width, height: vp1.height });
        }
        const bytes = await out.save({ useObjectStreams: true });
        showResult('grayscale', bytes, `${baseName(f.name)}_grayscale.pdf`, 'application/pdf',
          `${src.numPages} page${src.numPages > 1 ? 's' : ''} · ${fmtBytes(bytes.length)}`);
      } catch (err) {
        setStatus('grayscale', `❌ ${err?.name === 'PasswordException' ? PW_NEEDED_MSG : err.message || err}`, 'error');
      } finally {
        btn.disabled = !gsState.file;
      }
    });
  }

  // ============================================================== REDACT
  // True redaction: marked areas are painted solid black and the whole page is
  // flattened to an image, so nothing survives underneath the marks.
  if ($('#dz-redact')) {
    const redState = { file: null, doc: null, pageNum: 1, rects: {} };
    const redWrap = () => $('#wrap-redact');
    const countRects = () => Object.values(redState.rects).reduce((a, r) => a + r.length, 0);
    const updateRedactReady = () => {
      const n = countRects();
      $('#btn-redact').disabled = !(redState.file && n > 0);
      if ($('#redact-count')) $('#redact-count').textContent = n ? `${n} box${n > 1 ? 'es' : ''} marked` : '';
    };
    const drawRedactBoxes = () => {
      $$('.redact-box', redWrap()).forEach((m) => m.remove());
      (redState.rects[redState.pageNum] || []).forEach((r, idx) => {
        const d = document.createElement('div');
        d.className = 'redact-box';
        d.style.cssText = `position:absolute;left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%;background:rgba(15,23,42,0.85);border:1px solid #000;cursor:pointer;`;
        d.title = 'Click to remove this box';
        d.addEventListener('click', (e) => { e.stopPropagation(); redState.rects[redState.pageNum].splice(idx, 1); drawRedactBoxes(); updateRedactReady(); });
        redWrap().appendChild(d);
      });
    };
    setupDropzone('redact', async ([f]) => {
      try {
        redState.file = f; redState.rects = {}; hideResult('redact');
        setStatus('redact', 'Loading preview…');
        redState.doc = await loadPdfJs(await f.arrayBuffer());
        redState.pageNum = 1;
        $('#page-redact').value = 1;
        $('#page-redact').max = redState.doc.numPages;
        $('#pages-redact').textContent = `/ ${redState.doc.numPages}`;
        $('#picked-redact').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
        $('#work-redact').classList.remove('hidden');
        await renderPreview(redState, '#preview-redact', '#wrap-redact');
        drawRedactBoxes();
        setStatus('redact', 'Drag across the page to mark areas to hide. Click a box to remove it.');
      } catch (err) {
        setStatus('redact', `❌ ${err?.name === 'PasswordException' ? PW_NEEDED_MSG : err.message || err}`, 'error');
      }
      updateRedactReady();
    });
    $('#page-redact').addEventListener('change', async () => {
      if (!redState.doc) return;
      redState.pageNum = Math.min(Math.max(1, +$('#page-redact').value || 1), redState.doc.numPages);
      $('#page-redact').value = redState.pageNum;
      await renderPreview(redState, '#preview-redact', '#wrap-redact');
      drawRedactBoxes();
    });
    let dragStart = null, ghost = null;
    const relPos = (e) => {
      const rect = $('#preview-redact').getBoundingClientRect();
      return { x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)), y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)) };
    };
    $('#preview-redact').addEventListener('pointerdown', (e) => {
      if (!redState.doc) return;
      dragStart = relPos(e);
      $('#preview-redact').setPointerCapture(e.pointerId);
      ghost = document.createElement('div');
      ghost.className = 'redact-box';
      ghost.style.cssText = 'position:absolute;background:rgba(15,23,42,0.5);border:1px dashed #000;';
      redWrap().appendChild(ghost);
    });
    $('#preview-redact').addEventListener('pointermove', (e) => {
      if (!dragStart || !ghost) return;
      const p = relPos(e);
      const x = Math.min(dragStart.x, p.x), y = Math.min(dragStart.y, p.y);
      const w = Math.abs(p.x - dragStart.x), h = Math.abs(p.y - dragStart.y);
      ghost.style.left = `${x * 100}%`; ghost.style.top = `${y * 100}%`;
      ghost.style.width = `${w * 100}%`; ghost.style.height = `${h * 100}%`;
    });
    const finishDrag = (e) => {
      if (!dragStart) return;
      const p = relPos(e);
      const x = Math.min(dragStart.x, p.x), y = Math.min(dragStart.y, p.y);
      const w = Math.abs(p.x - dragStart.x), h = Math.abs(p.y - dragStart.y);
      if (ghost) { ghost.remove(); ghost = null; }
      dragStart = null;
      if (w > 0.01 && h > 0.01) {
        (redState.rects[redState.pageNum] = redState.rects[redState.pageNum] || []).push({ x, y, w, h });
        drawRedactBoxes();
        updateRedactReady();
        setStatus('redact', '');
      }
    };
    $('#preview-redact').addEventListener('pointerup', finishDrag);
    $('#preview-redact').addEventListener('pointercancel', finishDrag);
    $('#btn-redact').addEventListener('click', async () => {
      const f = redState.file;
      if (!f) return;
      const btn = $('#btn-redact');
      btn.disabled = true;
      hideResult('redact');
      try {
        setStatus('redact', 'Applying redactions…');
        const src = await loadPdfJs(await f.arrayBuffer());
        const out = await PDFDocument.create();
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        for (let i = 1; i <= src.numPages; i++) {
          const page = await src.getPage(i);
          const vp1 = page.getViewport({ scale: 1 });
          const vp = page.getViewport({ scale: 2 });
          canvas.width = Math.ceil(vp.width);
          canvas.height = Math.ceil(vp.height);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
setTimeout(() => { try { page.cleanup(); } catch(e){} }, 0);
          (redState.rects[i] || []).forEach((r) => {
            ctx.fillStyle = '#000000';
            ctx.fillRect(r.x * canvas.width, r.y * canvas.height, r.w * canvas.width, r.h * canvas.height);
          });
          const jpg = await out.embedJpg(await canvasToJpeg(canvas, 0.85));
          out.addPage([vp1.width, vp1.height]).drawImage(jpg, { x: 0, y: 0, width: vp1.width, height: vp1.height });
        }
        const bytes = await out.save({ useObjectStreams: true });
        const n = countRects();
        showResult('redact', bytes, `${baseName(f.name)}_redacted.pdf`, 'application/pdf',
          `${n} area${n > 1 ? 's' : ''} redacted · flattened · ${fmtBytes(bytes.length)}`);
      } catch (err) {
        setStatus('redact', `❌ ${err?.name === 'PasswordException' ? PW_NEEDED_MSG : err.message || err}`, 'error');
      } finally {
        updateRedactReady();
      }
    });
  }

  // ===================================================== EXTRACT IMAGES
  // Pulls embedded raster images out via pdf.js. Best-effort: RGB/RGBA/gray
  // bitmaps are recovered; exotic colorspaces and soft masks are skipped.
  if ($('#dz-extractimg')) {
    const exState = { file: null };
    setupDropzone('extractimg', ([f]) => {
      exState.file = f;
      $('#picked-extractimg').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-extractimg').disabled = false;
      hideResult('extractimg');
      setStatus('extractimg', '');
    });
    const imgObjToBuf = (img) => new Promise((resolve) => {
      try {
        const w = img.width, h = img.height;
        if (!w || !h) return resolve(null);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const cx = c.getContext('2d');
        if (img.bitmap) { // pdf.js 3.x: decoded image arrives as an ImageBitmap
          cx.drawImage(img.bitmap, 0, 0);
          c.toBlob((b) => (b ? b.arrayBuffer().then(resolve, () => resolve(null)) : resolve(null)), 'image/png');
          return;
        }
        const id = cx.createImageData(w, h);
        const data = img.data;
        if (img.kind === 3 && data.length >= w * h * 4) {
          id.data.set(data.subarray(0, w * h * 4));
        } else if (img.kind === 2 && data.length >= w * h * 3) {
          for (let i = 0, j = 0; i < w * h; i++) { id.data[j++] = data[i * 3]; id.data[j++] = data[i * 3 + 1]; id.data[j++] = data[i * 3 + 2]; id.data[j++] = 255; }
        } else if (img.kind === 1 && data.length >= w * h) {
          for (let i = 0, j = 0; i < w * h; i++) { const g = data[i]; id.data[j++] = g; id.data[j++] = g; id.data[j++] = g; id.data[j++] = 255; }
        } else if (data && data.length >= w * h * 4) {
          id.data.set(data.subarray(0, w * h * 4));
        } else { return resolve(null); }
        cx.putImageData(id, 0, 0);
        c.toBlob((b) => (b ? b.arrayBuffer().then(resolve, () => resolve(null)) : resolve(null)), 'image/png');
      } catch (_) { resolve(null); }
    });
    $('#btn-extractimg').addEventListener('click', async () => {
      const f = exState.file;
      if (!f) return;
      const btn = $('#btn-extractimg');
      btn.disabled = true;
      hideResult('extractimg');
      try {
        const src = await loadPdfJs(await f.arrayBuffer());
        const found = [];
        const seen = new Set();
        const throwaway = document.createElement('canvas');
        const tctx = throwaway.getContext('2d');
        for (let i = 1; i <= src.numPages; i++) {
          setStatus('extractimg', `Scanning page ${i} of ${src.numPages}…`);
          const page = await src.getPage(i);
          const vp = page.getViewport({ scale: 1 });
          throwaway.width = Math.ceil(vp.width); throwaway.height = Math.ceil(vp.height);
          await page.render({ canvasContext: tctx, viewport: vp }).promise; // forces image objs to resolve
          const ops = await page.getOperatorList();
          for (let k = 0; k < ops.fnArray.length; k++) {
            const fn = ops.fnArray[k];
            if (fn === pdfjsLib.OPS.paintImageXObject || fn === pdfjsLib.OPS.paintJpegXObject) {
              const name = ops.argsArray[k][0];
              if (typeof name !== 'string' || seen.has(i + ':' + name)) continue;
              seen.add(i + ':' + name);
              let img = null;
              try { img = (name.startsWith('g_') ? page.commonObjs : page.objs).get(name); } catch (_) {}
              if (!img) continue;
              const buf = await imgObjToBuf(img);
              if (buf) found.push({ page: i, buf });
            }
          }
          if (page.cleanup) page.cleanup();
        }
        if (!found.length) throw new Error('No extractable embedded images were found. Vector graphics and some compressed image types can’t be pulled out — use PDF to PNG to save whole pages as images instead.');
        if (found.length === 1) {
          showResult('extractimg', new Blob([found[0].buf], { type: 'image/png' }), `${baseName(f.name)}_image.png`, 'image/png', `1 image · ${fmtBytes(found[0].buf.byteLength)}`);
        } else {
          setStatus('extractimg', 'Packing images into a ZIP…');
          const zip = new JSZip();
          const pad = String(found.length).length;
          found.forEach((it, idx) => zip.file(`${baseName(f.name)}_p${it.page}_${String(idx + 1).padStart(pad, '0')}.png`, it.buf));
          const blob = await zip.generateAsync({ type: 'blob' });
          showResult('extractimg', blob, `${baseName(f.name)}_images.zip`, 'application/zip', `${found.length} images · ${fmtBytes(blob.size)}`);
        }
      } catch (err) {
        setStatus('extractimg', `❌ ${err?.name === 'PasswordException' ? PW_NEEDED_MSG : err.message || err}`, 'error');
      } finally {
        btn.disabled = !exState.file;
      }
    });
  }

  // ============================================================ ADD PAGES
  if ($('#dz-addpage')) {
    const apState = { file: null, pageCount: 0 };
    setupDropzone('addpage', async ([f]) => {
      hideResult('addpage');
      try {
        setStatus('addpage', 'Reading PDF…');
        apState.pageCount = await readPageCount(await f.arrayBuffer());
        apState.file = f;
        $('#picked-addpage').textContent = `Selected: ${f.name} (${fmtBytes(f.size)}) — ${apState.pageCount} pages`;
        if ($('#after-addpage')) $('#after-addpage').max = apState.pageCount;
        $('#btn-addpage').disabled = false;
        setStatus('addpage', '');
      } catch (err) {
        apState.file = null;
        $('#btn-addpage').disabled = true;
        setStatus('addpage', `❌ ${/password/i.test(String(err)) ? PW_NEEDED_MSG : err.message || err}`, 'error');
      }
    });
    $('#btn-addpage').addEventListener('click', async () => {
      const f = apState.file;
      if (!f) return;
      const btn = $('#btn-addpage');
      btn.disabled = true;
      hideResult('addpage');
      try {
        const where = $('#pos-addpage').value;
        const count = Math.min(50, Math.max(1, +$('#count-addpage').value || 1));
        const sizeOpt = $('#size-addpage').value;
        const doc = await loadPdfForEdit(await f.arrayBuffer());
        const total = doc.getPageCount();
        const first = doc.getPage(0).getSize();
        const SIZES = { a4: [595.28, 841.89], letter: [612, 792] };
        const dims = sizeOpt === 'match' ? [first.width, first.height] : SIZES[sizeOpt];
        const at = where === 'start' ? 0 : where === 'end' ? total : Math.min(total, Math.max(0, +$('#after-addpage').value || total));
        for (let i = 0; i < count; i++) doc.insertPage(at + i, dims);
        const bytes = await doc.save();
        showResult('addpage', bytes, `${baseName(f.name)}_added.pdf`, 'application/pdf',
          `${count} blank page${count > 1 ? 's' : ''} added · ${total + count} total · ${fmtBytes(bytes.length)}`);
      } catch (err) {
        setStatus('addpage', `❌ ${err.message || err}`, 'error');
      } finally {
        btn.disabled = !apState.file;
      }
    });
  }

  // ====================================================== PDF TO POWERPOINT
  // Each page becomes a full-bleed image on its own slide (PptxGenJS, lazy).
  if ($('#dz-pdf2ppt')) {
    const ppState = { file: null };
    setupDropzone('pdf2ppt', ([f]) => {
      ppState.file = f;
      $('#picked-pdf2ppt').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-pdf2ppt').disabled = false;
      hideResult('pdf2ppt');
      setStatus('pdf2ppt', '');
    });
    $('#btn-pdf2ppt').addEventListener('click', async () => {
      const f = ppState.file;
      if (!f) return;
      const btn = $('#btn-pdf2ppt');
      btn.disabled = true;
      hideResult('pdf2ppt');
      try {
        setStatus('pdf2ppt', 'Loading PowerPoint engine…');
        await loadScriptOnce('https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js', 'PptxGenJS');
        const Pptx = window.PptxGenJS || window.pptxgen;
        if (!Pptx) throw new Error('PowerPoint engine failed to initialize.');
        const src = await loadPdfJs(await f.arrayBuffer());
        const pptx = new Pptx();
        const a1 = (await src.getPage(1)).getViewport({ scale: 1 });
        const ar1 = a1.width / a1.height;
        const LW = ar1 >= 1 ? 10 : 7.5 * ar1;
        const LH = ar1 >= 1 ? 10 / ar1 : 7.5;
        pptx.defineLayout({ name: 'PDFPAGE', width: LW, height: LH });
        pptx.layout = 'PDFPAGE';
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        for (let i = 1; i <= src.numPages; i++) {
          setStatus('pdf2ppt', `Adding slide ${i} of ${src.numPages}…`);
          const page = await src.getPage(i);
          const vp = page.getViewport({ scale: 1.7 });
          canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
setTimeout(() => { try { page.cleanup(); } catch(e){} }, 0);
          const ar = canvas.width / canvas.height;
          let w = LW, h = LW / ar;
          if (h > LH) { h = LH; w = LH * ar; }
          const slide = pptx.addSlide();
          slide.addImage({ data: canvas.toDataURL('image/jpeg', 0.85), x: (LW - w) / 2, y: (LH - h) / 2, w, h });
          try { // the slide's text as speaker notes, so it stays searchable and copyable
            const pg = await window.appOffice.analyzePage(page, { images: false });
            const t = window.appOffice.pageToText(pg).join('\n');
            if (t.trim()) slide.addNotes(t);
          } catch (_) {}
        }
        setStatus('pdf2ppt', 'Building .pptx…');
        const blob = await pptx.write('blob');
        showResult('pdf2ppt', blob, `${baseName(f.name)}.pptx`, 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          `${src.numPages} slide${src.numPages > 1 ? 's' : ''} · ${fmtBytes(blob.size)}`);
      } catch (err) {
        setStatus('pdf2ppt', `❌ ${err?.name === 'PasswordException' ? PW_NEEDED_MSG : err.message || err}`, 'error');
      } finally {
        btn.disabled = !ppState.file;
      }
    });
  }

  // ========================================================= PDF TO EXCEL
  // Best-effort: rebuilds rows/columns from the text layer (SheetJS, lazy).
  // Digital tables convert well; scanned PDFs need OCR first.
  if ($('#dz-pdf2excel')) {
    const peState = { file: null };
    setupDropzone('pdf2excel', ([f]) => {
      peState.file = f;
      $('#picked-pdf2excel').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-pdf2excel').disabled = false;
      hideResult('pdf2excel');
      setStatus('pdf2excel', '');
    });
    $('#btn-pdf2excel').addEventListener('click', async () => {
      const f = peState.file;
      if (!f) return;
      const btn = $('#btn-pdf2excel');
      btn.disabled = true;
      hideResult('pdf2excel');
      try {
        setStatus('pdf2excel', 'Loading spreadsheet engine…');
        const XLSX = await loadScriptOnce('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js', 'XLSX');
        const src = await loadPdfJs(await f.arrayBuffer());
        const wb = XLSX.utils.book_new();
        let anyText = false;
        const office = window.appOffice;
        for (let i = 1; i <= src.numPages; i++) {
          setStatus('pdf2excel', `Extracting page ${i} of ${src.numPages}…`);
          const pg = await office.analyzePage(await src.getPage(i), { images: false });
          const aoa = office.pageToRows(pg);
          if (aoa.length) anyText = true;
          const ws = XLSX.utils.aoa_to_sheet(aoa.length ? aoa : [['']]);
          XLSX.utils.book_append_sheet(wb, ws, `Page ${i}`.slice(0, 31));
        }
        if (!anyText) throw new Error('No selectable text found — this looks like a scanned PDF. Run it through OCR first, then convert.');
        const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        showResult('pdf2excel', new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
          `${baseName(f.name)}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          `${src.numPages} sheet${src.numPages > 1 ? 's' : ''} · ${fmtBytes(wbout.byteLength || wbout.length)}`);
      } catch (err) {
        setStatus('pdf2excel', `❌ ${err?.name === 'PasswordException' ? PW_NEEDED_MSG : err.message || err}`, 'error');
      } finally {
        btn.disabled = !peState.file;
      }
    });
  }

  // ========================================================= EXCEL TO PDF
  if ($('#dz-excel2pdf')) {
    const epState = { file: null };
    setupDropzone('excel2pdf', ([f]) => {
      if (!/\.(xlsx|xls|csv)$/i.test(f.name)) { setStatus('excel2pdf', '❌ Please choose an .xlsx, .xls or .csv file.', 'error'); return; }
      epState.file = f;
      $('#picked-excel2pdf').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-excel2pdf').disabled = false;
      hideResult('excel2pdf');
      setStatus('excel2pdf', '');
    });
    $('#btn-excel2pdf').addEventListener('click', async () => {
      const f = epState.file;
      if (!f) return;
      const btn = $('#btn-excel2pdf');
      btn.disabled = true;
      hideResult('excel2pdf');
      try {
        setStatus('excel2pdf', 'Loading spreadsheet engine…');
        const XLSX = await loadScriptOnce('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js', 'XLSX');
        const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
        const doc = await PDFDocument.create();
        const jsonStr = JSON.stringify(wb.SheetNames) + JSON.stringify(wb.Sheets);
        const needsUnicode = hasUnicode(jsonStr);
        const font = needsUnicode ? await getUnicodeFont(doc, jsonStr) : await doc.embedFont(StandardFonts.Helvetica);
        const fontB = needsUnicode ? font : await doc.embedFont(StandardFonts.HelveticaBold);
        const PW = 841.89, PH = 595.28, M = 36, size = 8.5, lineH = 13;
        for (const name of wb.SheetNames) {
          const aoa = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, blankrows: false, defval: '' });
          if (!aoa.length) continue;
          const cols = Math.max(...aoa.map((r) => r.length), 1);
          const colW = (PW - 2 * M) / cols;
          let page = doc.addPage([PW, PH]);
          let y = PH - M;
          const titleText = (needsUnicode ? adjustThai(name) : toWinAnsi(name)).slice(0, 90) || ' ';
          page.drawText(titleText, { x: M, y: y - 10, size: 12, font: fontB, color: rgb(0.1, 0.1, 0.1) });
          y -= 28;
          aoa.forEach((row, ri) => {
            if (y < M + lineH) { page = doc.addPage([PW, PH]); y = PH - M; }
            for (let c = 0; c < cols; c++) {
              const rawVal = row[c] == null ? '' : String(row[c]);
              let s = needsUnicode ? adjustThai(rawVal) : toWinAnsi(rawVal);
              const useFont = ri === 0 ? fontB : font;
              while (s && useFont.widthOfTextAtSize(s, size) > colW - 4) s = s.slice(0, -1);
              if (s) page.drawText(s, { x: M + c * colW + 2, y: y - 10, size, font: useFont, color: rgb(0.15, 0.15, 0.15) });
            }
            y -= lineH;
          });
        }
        if (doc.getPageCount() === 0) throw new Error('The spreadsheet appears to be empty.');
        const bytes = await doc.save({ useObjectStreams: true });
        showResult('excel2pdf', bytes, `${baseName(f.name)}.pdf`, 'application/pdf',
          `${doc.getPageCount()} page${doc.getPageCount() > 1 ? 's' : ''} · ${fmtBytes(bytes.length)}`);
      } catch (err) {
        setStatus('excel2pdf', `❌ ${err.message || err}`, 'error');
      } finally {
        btn.disabled = !epState.file;
      }
    });
  }

  // ============================================ TEXT EXTRACTION HELPERS
  // Shared by the text-export tools. Groups the text layer back into lines.
  const extractPdfLines = async (src) => {
    const pages = [];
    for (let i = 1; i <= src.numPages; i++) {
      const pg = await window.appOffice.analyzePage(await src.getPage(i), { images: false });
      pages.push(window.appOffice.pageToText(pg));
    }
    return pages;
  };

  // ============================================================ PDF TO TEXT
  if ($('#dz-pdf2text')) {
    const st = { file: null };
    setupDropzone('pdf2text', ([f]) => { st.file = f; $('#picked-pdf2text').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-pdf2text').disabled = false; hideResult('pdf2text'); setStatus('pdf2text', ''); });
    $('#btn-pdf2text').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-pdf2text'); btn.disabled = true; hideResult('pdf2text');
      try {
        setStatus('pdf2text', 'Extracting text…');
        const src = await loadPdfJs(await f.arrayBuffer());
        const out = (await extractPdfLines(src)).map((l) => l.join('\n')).join('\n\n');
        if (!out.trim()) throw new Error('No selectable text found — this looks like a scanned PDF. Run it through OCR first.');
        if ($('#out-pdf2text')) $('#out-pdf2text').value = out;
        const blob = new Blob([out], { type: 'text/plain;charset=utf-8' });
        showResult('pdf2text', blob, `${baseName(f.name)}.txt`, 'text/plain', `${src.numPages} page${src.numPages > 1 ? 's' : ''} · ${fmtBytes(blob.size)} of text`);
      } catch (err) { setStatus('pdf2text', `❌ ${err?.name === 'PasswordException' ? PW_NEEDED_MSG : err.message || err}`, 'error'); } finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ PDF TO MARKDOWN
  if ($('#dz-pdf2md')) {
    const st = { file: null };
    setupDropzone('pdf2md', ([f]) => { st.file = f; $('#picked-pdf2md').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-pdf2md').disabled = false; hideResult('pdf2md'); setStatus('pdf2md', ''); });
    $('#btn-pdf2md').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-pdf2md'); btn.disabled = true; hideResult('pdf2md');
      try {
        setStatus('pdf2md', 'Converting to Markdown…');
        const src = await loadPdfJs(await f.arrayBuffer());
        const pages = await extractPdfLines(src);
        let md = '';
        pages.forEach((lines, i) => { md += `\n\n## Page ${i + 1}\n\n` + lines.map((l) => l.trim()).filter(Boolean).join('\n\n'); });
        md = md.trim();
        if (!md) throw new Error('No selectable text found — this looks like a scanned PDF. Run it through OCR first.');
        if ($('#out-pdf2md')) $('#out-pdf2md').value = md;
        const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
        showResult('pdf2md', blob, `${baseName(f.name)}.md`, 'text/markdown', `${src.numPages} page${src.numPages > 1 ? 's' : ''} · ${fmtBytes(blob.size)}`);
      } catch (err) { setStatus('pdf2md', `❌ ${err?.name === 'PasswordException' ? PW_NEEDED_MSG : err.message || err}`, 'error'); } finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ PDF TO HTML
  if ($('#dz-pdf2html')) {
    const st = { file: null };
    setupDropzone('pdf2html', ([f]) => { st.file = f; $('#picked-pdf2html').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-pdf2html').disabled = false; hideResult('pdf2html'); setStatus('pdf2html', ''); });
    $('#btn-pdf2html').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-pdf2html'); btn.disabled = true; hideResult('pdf2html');
      try {
        setStatus('pdf2html', 'Converting to HTML…');
        const src = await loadPdfJs(await f.arrayBuffer());
        const pages = await extractPdfLines(src);
        if (!pages.some((p) => p.some((l) => l.trim()))) throw new Error('No selectable text found — this looks like a scanned PDF. Run it through OCR first.');
        const body = pages.map((lines, i) => `<section>\n<h2>Page ${i + 1}</h2>\n` + lines.map((l) => `<p>${escapeHtml(l.trim()) || '&nbsp;'}</p>`).join('\n') + `\n</section>`).join('\n');
        const html = `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(baseName(f.name))}</title>\n<style>body{font-family:system-ui,Arial,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;line-height:1.6;color:#1e293b}h2{margin-top:2rem;color:#2563eb}p{margin:.4rem 0}</style></head>\n<body>\n${body}\n</body></html>`;
        const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
        showResult('pdf2html', blob, `${baseName(f.name)}.html`, 'text/html', `${src.numPages} page${src.numPages > 1 ? 's' : ''} · ${fmtBytes(blob.size)}`);
      } catch (err) { setStatus('pdf2html', `❌ ${err?.name === 'PasswordException' ? PW_NEEDED_MSG : err.message || err}`, 'error'); } finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ TEXT TO PDF
  if ($('#dz-text2pdf')) {
    const st = { file: null };
    const ta = () => $('#text-text2pdf');
    const ready = () => { $('#btn-text2pdf').disabled = !(ta() && ta().value.trim()); };
    if (ta()) ta().addEventListener('input', ready);
    setupDropzone('text2pdf', async ([f]) => { st.file = f; if (ta()) ta().value = await f.text(); $('#picked-text2pdf').textContent = `Loaded: ${f.name}`; hideResult('text2pdf'); setStatus('text2pdf', ''); ready(); });
    $('#btn-text2pdf').addEventListener('click', async () => {
      const raw = ta() ? ta().value : ''; if (!raw.trim()) { setStatus('text2pdf', 'Paste or type some text first.', 'error'); return; }
      const btn = $('#btn-text2pdf'); btn.disabled = true; hideResult('text2pdf');
      try {
        setStatus('text2pdf', 'Building PDF…');
        const doc = await PDFDocument.create();
        const thai = hasUnicode(raw);
        const font = thai ? await getUnicodeFont(doc, raw) : await doc.embedFont(StandardFonts.Helvetica);
        const PW = 595.28, PH = 841.89, M = 56, size = 11.5, lineH = size * 1.5;
        let page = doc.addPage([PW, PH]); let y = PH - M;
        for (const para of raw.split('\n')) {
          const text = thai ? adjustThai(para) : toWinAnsi(para);
          if (!text.trim()) { y -= lineH * 0.7; if (y < M) { page = doc.addPage([PW, PH]); y = PH - M; } continue; }
          for (const ln of wrapText(text, font, size, PW - 2 * M)) {
            if (y < M + size) { page = doc.addPage([PW, PH]); y = PH - M; }
            page.drawText(ln, { x: M, y: y - size, size, font, color: rgb(0.1, 0.1, 0.15) });
            y -= lineH;
          }
        }
        const bytes = await doc.save({ useObjectStreams: true });
        showResult('text2pdf', bytes, 'text.pdf', 'application/pdf', `${doc.getPageCount()} page${doc.getPageCount() > 1 ? 's' : ''} · ${fmtBytes(bytes.length)}`);
      } catch (err) { setStatus('text2pdf', `❌ ${err.message || err}`, 'error'); } finally { ready(); }
    });
  }

  // ============================================================ WORD COUNTER
  if ($('#dz-wordcount')) {
    const st = { file: null };
    setupDropzone('wordcount', ([f]) => { st.file = f; $('#picked-wordcount').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-wordcount').disabled = false; hideResult('wordcount'); setStatus('wordcount', ''); });
    $('#btn-wordcount').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-wordcount'); btn.disabled = true; hideResult('wordcount');
      try {
        const src = await loadPdfJs(await f.arrayBuffer());
        let txt = '';
        for (let i = 1; i <= src.numPages; i++) { setStatus('wordcount', `Reading page ${i} of ${src.numPages}…`); const c = await (await src.getPage(i)).getTextContent(); txt += c.items.map((it) => it.str).join(' ') + ' '; }
        const words = (txt.match(/\S+/g) || []).length;
        const chars = txt.replace(/\s/g, '').length;
        const report = `Words: ${words}\nCharacters (no spaces): ${chars}\nCharacters (with spaces): ${txt.length}\nPages: ${src.numPages}\nAverage words per page: ${Math.round(words / src.numPages)}`;
        if ($('#out-wordcount')) $('#out-wordcount').value = report;
        const blob = new Blob([report], { type: 'text/plain' });
        showResult('wordcount', blob, `${baseName(f.name)}_wordcount.txt`, 'text/plain', `${words.toLocaleString()} words · ${src.numPages} pages`);
      } catch (err) { setStatus('wordcount', `❌ ${err?.name === 'PasswordException' ? PW_NEEDED_MSG : err.message || err}`, 'error'); } finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ VIEW METADATA
  if ($('#dz-metaview')) {
    const st = { file: null };
    setupDropzone('metaview', ([f]) => { st.file = f; $('#picked-metaview').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-metaview').disabled = false; hideResult('metaview'); setStatus('metaview', ''); });
    $('#btn-metaview').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-metaview'); btn.disabled = true; hideResult('metaview');
      try {
        const doc = await loadPdfForEdit(await f.arrayBuffer());
        const g = (fn) => { try { const v = fn(); return v == null || v === '' ? '—' : v; } catch (_) { return '—'; } };
        const d = (fn) => { try { const v = fn(); return v ? v.toISOString().slice(0, 10) : '—'; } catch (_) { return '—'; } };
        const report = [
          `Title: ${g(() => doc.getTitle())}`, `Author: ${g(() => doc.getAuthor())}`, `Subject: ${g(() => doc.getSubject())}`,
          `Keywords: ${g(() => doc.getKeywords())}`, `Creator: ${g(() => doc.getCreator())}`, `Producer: ${g(() => doc.getProducer())}`,
          `Created: ${d(() => doc.getCreationDate())}`, `Modified: ${d(() => doc.getModificationDate())}`, `Pages: ${doc.getPageCount()}`,
        ].join('\n');
        if ($('#out-metaview')) $('#out-metaview').value = report;
        const blob = new Blob([report], { type: 'text/plain' });
        showResult('metaview', blob, `${baseName(f.name)}_metadata.txt`, 'text/plain', `${doc.getPageCount()} pages`);
      } catch (err) { setStatus('metaview', `❌ ${err.message || err}`, 'error'); } finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ EDIT METADATA
  if ($('#dz-metaedit')) {
    const st = { file: null };
    setupDropzone('metaedit', async ([f]) => {
      st.file = f; $('#picked-metaedit').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-metaedit').disabled = false; hideResult('metaedit'); setStatus('metaedit', '');
      try { const doc = await loadPdfForEdit(await f.arrayBuffer()); const s = (id, v) => { if ($(id)) $(id).value = v || ''; }; s('#meta-title', doc.getTitle()); s('#meta-author', doc.getAuthor()); s('#meta-subject', doc.getSubject()); s('#meta-keywords', doc.getKeywords()); } catch (_) {}
    });
    $('#btn-metaedit').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-metaedit'); btn.disabled = true; hideResult('metaedit');
      try {
        setStatus('metaedit', 'Updating metadata…');
        const doc = await loadPdfForEdit(await f.arrayBuffer());
        doc.setTitle($('#meta-title').value || ''); doc.setAuthor($('#meta-author').value || ''); doc.setSubject($('#meta-subject').value || '');
        doc.setKeywords(($('#meta-keywords').value || '').split(',').map((s) => s.trim()).filter(Boolean));
        const bytes = await doc.save();
        showResult('metaedit', bytes, `${baseName(f.name)}_metadata.pdf`, 'application/pdf', 'Metadata updated');
      } catch (err) { setStatus('metaedit', `❌ ${err.message || err}`, 'error'); } finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ REMOVE METADATA
  if ($('#dz-metaremove')) {
    const st = { file: null };
    setupDropzone('metaremove', ([f]) => { st.file = f; $('#picked-metaremove').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-metaremove').disabled = false; hideResult('metaremove'); setStatus('metaremove', ''); });
    $('#btn-metaremove').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-metaremove'); btn.disabled = true; hideResult('metaremove');
      try {
        setStatus('metaremove', 'Stripping metadata…');
        const doc = await loadPdfForEdit(await f.arrayBuffer());
        doc.setTitle(''); doc.setAuthor(''); doc.setSubject(''); doc.setKeywords([]); doc.setProducer(''); doc.setCreator('');
        const bytes = await doc.save();
        showResult('metaremove', bytes, `${baseName(f.name)}_clean.pdf`, 'application/pdf', 'Metadata removed');
      } catch (err) { setStatus('metaremove', `❌ ${err.message || err}`, 'error'); } finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ FLATTEN PDF
  if ($('#dz-flatten')) {
    const st = { file: null };
    setupDropzone('flatten', ([f]) => { st.file = f; $('#picked-flatten').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-flatten').disabled = false; hideResult('flatten'); setStatus('flatten', ''); });
    $('#btn-flatten').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-flatten'); btn.disabled = true; hideResult('flatten');
      try {
        setStatus('flatten', 'Flattening form fields…');
        const doc = await loadPdfForEdit(await f.arrayBuffer());
        let fields = 0;
        try { const form = doc.getForm(); fields = form.getFields().length; form.flatten(); } catch (_) {}
        const bytes = await doc.save();
        showResult('flatten', bytes, `${baseName(f.name)}_flattened.pdf`, 'application/pdf', fields ? `${fields} form field${fields > 1 ? 's' : ''} flattened` : 'Saved (no form fields found)');
      } catch (err) { setStatus('flatten', `❌ ${err.message || err}`, 'error'); } finally { btn.disabled = !st.file; }
    });
  }

  // ===================================================== REMOVE ANNOTATIONS
  if ($('#dz-unannotate')) {
    const { PDFName } = PDFLib;
    const st = { file: null };
    setupDropzone('unannotate', ([f]) => { st.file = f; $('#picked-unannotate').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-unannotate').disabled = false; hideResult('unannotate'); setStatus('unannotate', ''); });
    $('#btn-unannotate').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-unannotate'); btn.disabled = true; hideResult('unannotate');
      try {
        setStatus('unannotate', 'Removing comments & annotations…');
        const doc = await loadPdfForEdit(await f.arrayBuffer());
        let n = 0;
        doc.getPages().forEach((p) => { if (p.node.get(PDFName.of('Annots'))) { p.node.delete(PDFName.of('Annots')); n++; } });
        const bytes = await doc.save();
        showResult('unannotate', bytes, `${baseName(f.name)}_no_annotations.pdf`, 'application/pdf', n ? `Cleared annotations on ${n} page${n > 1 ? 's' : ''}` : 'No annotations found');
      } catch (err) { setStatus('unannotate', `❌ ${err.message || err}`, 'error'); } finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ REVERSE PAGES
  if ($('#dz-reverse')) {
    const st = { file: null };
    setupDropzone('reverse', ([f]) => { st.file = f; $('#picked-reverse').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-reverse').disabled = false; hideResult('reverse'); setStatus('reverse', ''); });
    $('#btn-reverse').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-reverse'); btn.disabled = true; hideResult('reverse');
      try {
        setStatus('reverse', 'Reversing page order…');
        const src = await loadPdfForEdit(await f.arrayBuffer());
        const out = await PDFDocument.create();
        (await out.copyPages(src, src.getPageIndices().reverse())).forEach((p) => out.addPage(p));
        const bytes = await out.save({ useObjectStreams: true });
        showResult('reverse', bytes, `${baseName(f.name)}_reversed.pdf`, 'application/pdf', `${out.getPageCount()} pages reversed`);
      } catch (err) { setStatus('reverse', `❌ ${err.message || err}`, 'error'); } finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ DUPLICATE PAGES
  if ($('#dz-duplicate')) {
    const st = { file: null };
    setupDropzone('duplicate', ([f]) => { st.file = f; $('#picked-duplicate').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-duplicate').disabled = false; hideResult('duplicate'); setStatus('duplicate', ''); });
    $('#btn-duplicate').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-duplicate'); btn.disabled = true; hideResult('duplicate');
      try {
        const copies = Math.min(10, Math.max(2, +$('#copies-duplicate').value || 2));
        setStatus('duplicate', 'Duplicating pages…');
        const src = await loadPdfForEdit(await f.arrayBuffer());
        const out = await PDFDocument.create();
        for (let i = 0; i < src.getPageCount(); i++) (await out.copyPages(src, Array(copies).fill(i))).forEach((p) => out.addPage(p));
        const bytes = await out.save({ useObjectStreams: true });
        showResult('duplicate', bytes, `${baseName(f.name)}_duplicated.pdf`, 'application/pdf', `Each page ×${copies} · ${out.getPageCount()} pages`);
      } catch (err) { setStatus('duplicate', `❌ ${err.message || err}`, 'error'); } finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ INTERLEAVE PDF
  if ($('#dz-interleave')) {
    const st = { files: [] };
    setupDropzone('interleave', (files) => {
      st.files = files.filter((f) => /pdf$/i.test(f.name) || f.type === 'application/pdf').slice(0, 2);
      $('#picked-interleave').textContent = st.files.length ? `Selected: ${st.files.map((f) => f.name).join(', ')}` : '';
      $('#btn-interleave').disabled = st.files.length !== 2; hideResult('interleave'); setStatus('interleave', st.files.length === 1 ? 'Add one more PDF (drop both, or click to add the second).' : '');
    });
    $('#btn-interleave').addEventListener('click', async () => {
      if (st.files.length !== 2) return; const btn = $('#btn-interleave'); btn.disabled = true; hideResult('interleave');
      try {
        setStatus('interleave', 'Interleaving pages…');
        const a = await loadPdfForEdit(await st.files[0].arrayBuffer());
        const b = await loadPdfForEdit(await st.files[1].arrayBuffer());
        const out = await PDFDocument.create();
        const na = a.getPageCount(), nb = b.getPageCount();
        for (let i = 0; i < Math.max(na, nb); i++) {
          if (i < na) (await out.copyPages(a, [i])).forEach((p) => out.addPage(p));
          if (i < nb) (await out.copyPages(b, [i])).forEach((p) => out.addPage(p));
        }
        const bytes = await out.save({ useObjectStreams: true });
        showResult('interleave', bytes, 'interleaved.pdf', 'application/pdf', `${out.getPageCount()} pages`);
      } catch (err) { setStatus('interleave', `❌ ${err.message || err}`, 'error'); } finally { btn.disabled = st.files.length !== 2; }
    });
  }

  // ============================================================ ZIP PDF FILES
  if ($('#dz-zippdf')) {
    const st = { files: [] };
    setupDropzone('zippdf', (files) => {
      st.files = files.filter((f) => /pdf$/i.test(f.name) || f.type === 'application/pdf');
      $('#picked-zippdf').textContent = st.files.length ? `${st.files.length} PDF${st.files.length > 1 ? 's' : ''} selected` : '';
      $('#btn-zippdf').disabled = st.files.length < 2; hideResult('zippdf'); setStatus('zippdf', '');
    });
    $('#btn-zippdf').addEventListener('click', async () => {
      if (st.files.length < 2) return; const btn = $('#btn-zippdf'); btn.disabled = true; hideResult('zippdf');
      try {
        setStatus('zippdf', 'Zipping files…');
        const zip = new JSZip();
        for (const f of st.files) zip.file(f.name.replace(/[\/\\]/g, '_'), await f.arrayBuffer());
        const blob = await zip.generateAsync({ type: 'blob' });
        showResult('zippdf', blob, 'pdfs.zip', 'application/zip', `${st.files.length} files · ${fmtBytes(blob.size)}`);
      } catch (err) { setStatus('zippdf', `❌ ${err.message || err}`, 'error'); } finally { btn.disabled = st.files.length < 2; }
    });
  }

  // ============================================================ RESIZE PDF
  if ($('#dz-resize')) {
    const st = { file: null };
    setupDropzone('resize', ([f]) => { st.file = f; $('#picked-resize').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-resize').disabled = false; hideResult('resize'); setStatus('resize', ''); });
    $('#btn-resize').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-resize'); btn.disabled = true; hideResult('resize');
      try {
        const SIZES = { a4: [595.28, 841.89], letter: [612, 792], legal: [612, 1008], a3: [841.89, 1190.55], a5: [419.53, 595.28] };
        const key = $('#size-resize').value; const [TW, TH] = SIZES[key] || SIZES.a4;
        setStatus('resize', 'Resizing pages…');
        const src = await loadPdfForEdit(await f.arrayBuffer());
        const out = await PDFDocument.create();
        for (let i = 0; i < src.getPageCount(); i++) {
          const sp = src.getPage(i); const emb = await out.embedPage(sp);
          const sw = sp.getWidth(), sh = sp.getHeight(); const portrait = sh >= sw;
          const [pw, ph] = portrait ? [TW, TH] : [TH, TW];
          const scale = Math.min(pw / sw, ph / sh); const w = sw * scale, h = sh * scale;
          const page = out.addPage([pw, ph]);
          page.drawPage(emb, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
        }
        const bytes = await out.save({ useObjectStreams: true });
        showResult('resize', bytes, `${baseName(f.name)}_${key}.pdf`, 'application/pdf', `Resized to ${key.toUpperCase()} · ${out.getPageCount()} pages`);
      } catch (err) { setStatus('resize', `❌ ${err.message || err}`, 'error'); } finally { btn.disabled = !st.file; }
    });
  }

  // ===================================================== INVERT COLORS / DARK MODE
  if ($('#dz-invert')) {
    const st = { file: null };
    setupDropzone('invert', ([f]) => { st.file = f; $('#picked-invert').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-invert').disabled = false; hideResult('invert'); setStatus('invert', ''); });
    $('#btn-invert').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-invert'); btn.disabled = true; hideResult('invert');
      try {
        const src = await loadPdfJs(await f.arrayBuffer());
        const out = await PDFDocument.create();
        const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d');
        for (let i = 1; i <= src.numPages; i++) {
          setStatus('invert', `Inverting page ${i} of ${src.numPages}…`);
          const page = await src.getPage(i); const vp1 = page.getViewport({ scale: 1 }); const vp = page.getViewport({ scale: 2 });
          canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
setTimeout(() => { try { page.cleanup(); } catch(e){} }, 0);
          const im = ctx.getImageData(0, 0, canvas.width, canvas.height); const dd = im.data;
          for (let p = 0; p < dd.length; p += 4) { dd[p] = 255 - dd[p]; dd[p + 1] = 255 - dd[p + 1]; dd[p + 2] = 255 - dd[p + 2]; }
          ctx.putImageData(im, 0, 0);
          const jpg = await out.embedJpg(await canvasToJpeg(canvas, 0.85));
          out.addPage([vp1.width, vp1.height]).drawImage(jpg, { x: 0, y: 0, width: vp1.width, height: vp1.height });
        }
        const bytes = await out.save({ useObjectStreams: true });
        showResult('invert', bytes, `${baseName(f.name)}_inverted.pdf`, 'application/pdf', `${src.numPages} page${src.numPages > 1 ? 's' : ''} · dark mode`);
      } catch (err) { setStatus('invert', `❌ ${err?.name === 'PasswordException' ? PW_NEEDED_MSG : err.message || err}`, 'error'); } finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ FLIP / MIRROR
  if ($('#dz-flip')) {
    const st = { file: null, pageCount: 0 };
    setupDropzone('flip', async ([f]) => {
      hideResult('flip');
      try {
        setStatus('flip', 'Reading PDF…');
        st.pageCount = await readPageCount(await f.arrayBuffer());
        st.file = f;
        $('#picked-flip').textContent = `Selected: ${f.name} (${fmtBytes(f.size)}) — ${st.pageCount} pages`;
        $('#btn-flip').disabled = false;
        setStatus('flip', '');
      } catch (err) {
        st.file = null; $('#btn-flip').disabled = true;
        setStatus('flip', `❌ ${err.message || err}`, 'error');
      }
    });
    $('#btn-flip').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-flip'); btn.disabled = true; hideResult('flip');
      try {
        const dir = $('#dir-flip').value;
        const rangeStr = $('#range-flip').value;
        const targets = rangeStr.trim()
          ? parseRanges(rangeStr, st.pageCount)
          : Array.from({ length: st.pageCount }, (_, i) => i + 1);
        if (!targets) throw new Error(`Enter a valid page range between 1 and ${st.pageCount}.`);
        setStatus('flip', 'Flipping pages…');
        const src = await loadPdfForEdit(await f.arrayBuffer());
        const out = await PDFDocument.create();
        const embeddedPages = await out.embedPages(src.getPages());
        const mirrorH = dir === 'horizontal' || dir === 'both';
        const mirrorV = dir === 'vertical' || dir === 'both';
        for (let i = 0; i < st.pageCount; i++) {
          const srcPage = src.getPage(i);
          const { width, height } = srcPage.getSize();
          const page = out.addPage([width, height]);
          const shouldFlip = targets.includes(i + 1);
          page.drawPage(embeddedPages[i], {
            x: (shouldFlip && mirrorH) ? width : 0,
            y: (shouldFlip && mirrorV) ? height : 0,
            width: width,
            height: height,
            xScale: (shouldFlip && mirrorH) ? -1 : 1,
            yScale: (shouldFlip && mirrorV) ? -1 : 1,
          });
        }
        const bytes = await out.save({ useObjectStreams: true });
        showResult('flip', bytes, `${baseName(f.name)}_flipped.pdf`, 'application/pdf', `Mirrored ${targets.length} pages`);
      } catch (err) { setStatus('flip', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ PDF TO SCANNED LOOK
  if ($('#dz-scanned')) {
    const st = { file: null };
    setupDropzone('scanned', ([f]) => {
      st.file = f; $('#picked-scanned').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-scanned').disabled = false; hideResult('scanned'); setStatus('scanned', '');
    });
    $('#btn-scanned').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-scanned'); btn.disabled = true; hideResult('scanned');
      try {
        setStatus('scanned', 'Initializing scan emulator…');
        const dpi = +$('#dpi-scanned')?.value || 150;
        const scale = dpi === 72 ? 1.0 : dpi === 150 ? 2.0 : 2.7;
        const skew = $('#skew-scanned').value;
        const noise = $('#noise-scanned').value;
        const isGrayscale = $('#color-scanned').value === 'grayscale';
        const src = await loadPdfJs(await f.arrayBuffer());
        const out = await PDFDocument.create();
        const renderCanvas = document.createElement('canvas');
        const renderCtx = renderCanvas.getContext('2d');
        for (let i = 1; i <= src.numPages; i++) {
          setStatus('scanned', `Processing page ${i} of ${src.numPages}…`);
          const page = await src.getPage(i);
          const vp1 = page.getViewport({ scale: 1 });
          const vp = page.getViewport({ scale });
          renderCanvas.width = Math.ceil(vp.width);
          renderCanvas.height = Math.ceil(vp.height);
          renderCtx.fillStyle = '#ffffff';
          renderCtx.fillRect(0, 0, renderCanvas.width, renderCanvas.height);
          await page.render({ canvasContext: renderCtx, viewport: vp }).promise;
setTimeout(() => { try { page.cleanup(); } catch(e){} }, 0);
          let canvas = renderCanvas;
          let ctx = renderCtx;
          if (skew !== 'none') {
            const skewCanvas = document.createElement('canvas');
            skewCanvas.width = renderCanvas.width;
            skewCanvas.height = renderCanvas.height;
            const skewCtx = skewCanvas.getContext('2d');
            skewCtx.fillStyle = '#ffffff';
            skewCtx.fillRect(0, 0, skewCanvas.width, skewCanvas.height);
            const angleDeg = skew === 'slight' ? (Math.random() * 0.6 - 0.3) : (Math.random() * 1.6 - 0.8);
            skewCtx.translate(skewCanvas.width / 2, skewCanvas.height / 2);
            skewCtx.rotate((angleDeg * Math.PI) / 180);
            skewCtx.drawImage(renderCanvas, -renderCanvas.width / 2, -renderCanvas.height / 2);
            canvas = skewCanvas;
            ctx = skewCtx;
          }
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const d = imgData.data;
          const len = d.length;
          const contrastFactor = noise === 'none' ? 1.0 : noise === 'slight' ? 1.3 : noise === 'medium' ? 1.6 : 2.0;
          for (let j = 0; j < len; j += 4) {
            let r = d[j], g = d[j+1], b = d[j+2];
            if (isGrayscale) {
              const gray = 0.299 * r + 0.587 * g + 0.114 * b;
              r = g = b = gray;
            }
            if (contrastFactor !== 1.0) {
              r = Math.min(255, Math.max(0, contrastFactor * (r - 128) + 128));
              g = Math.min(255, Math.max(0, contrastFactor * (g - 128) + 128));
              b = Math.min(255, Math.max(0, contrastFactor * (b - 128) + 128));
            }
            d[j] = r; d[j+1] = g; d[j+2] = b;
          }
          ctx.putImageData(imgData, 0, 0);
          if (noise !== 'none') {
            const specks = noise === 'slight' ? 600 : noise === 'medium' ? 2500 : 8000;
            ctx.fillStyle = 'rgba(50, 50, 50, 0.2)';
            for (let s = 0; s < specks; s++) {
               const sx = Math.random() * canvas.width;
               const sy = Math.random() * canvas.height;
               const sr = Math.random() * (noise === 'heavy' ? 2.0 : 1.2);
               ctx.beginPath();
               ctx.arc(sx, sy, sr, 0, 2 * Math.PI);
               ctx.fill();
            }
          }
          const jpg = await out.embedJpg(await canvasToJpeg(canvas, 0.70));
          const p = out.addPage([vp1.width, vp1.height]);
          p.drawImage(jpg, { x: 0, y: 0, width: vp1.width, height: vp1.height });
        }
        const bytes = await out.save({ useObjectStreams: true });
        showResult('scanned', bytes, `${baseName(f.name)}_scanned.pdf`, 'application/pdf', `Scanned look · ${src.numPages} pages`);
      } catch (err) { setStatus('scanned', `❌ ${err?.name === 'PasswordException' ? PW_NEEDED_MSG : err.message || err}`, 'error'); }
      finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ SINGLE LONG PAGE
  if ($('#dz-longpage')) {
    const st = { file: null };
    setupDropzone('longpage', ([f]) => {
      st.file = f; $('#picked-longpage').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-longpage').disabled = false; hideResult('longpage'); setStatus('longpage', '');
    });
    $('#btn-longpage').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-longpage'); btn.disabled = true; hideResult('longpage');
      try {
        const spacing = +$('#gap-longpage').value || 0;
        setStatus('longpage', 'Stitching pages vertically…');
        const src = await loadPdfForEdit(await f.arrayBuffer());
        const out = await PDFDocument.create();
        const numPages = src.getPageCount();
        if (numPages === 0) throw new Error('PDF has no pages.');
        const embeddedPages = await out.embedPages(src.getPages());
        let totalHeight = 0;
        let maxWidth = 0;
        for (let i = 0; i < numPages; i++) {
          const { width, height } = src.getPage(i).getSize();
          totalHeight += height;
          if (width > maxWidth) maxWidth = width;
        }
        totalHeight += spacing * (numPages - 1);
        const page = out.addPage([maxWidth, totalHeight]);
        let curY = totalHeight;
        for (let i = 0; i < numPages; i++) {
          const pSize = src.getPage(i).getSize();
          curY -= pSize.height;
          const curX = (maxWidth - pSize.width) / 2;
          page.drawPage(embeddedPages[i], {
            x: curX,
            y: curY,
            width: pSize.width,
            height: pSize.height
          });
          curY -= spacing;
        }
        const bytes = await out.save({ useObjectStreams: true });
        showResult('longpage', bytes, `${baseName(f.name)}_longpage.pdf`, 'application/pdf', `Continuous sheet · ${numPages} source pages`);
      } catch (err) { setStatus('longpage', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ SPLIT HORIZONTALLY / VERTICALLY
  if ($('#dz-split-horiz')) {
    const st = { file: null, pageCount: 0 };
    setupDropzone('split-horiz', async ([f]) => {
      hideResult('split-horiz');
      try {
        setStatus('split-horiz', 'Reading PDF…');
        st.pageCount = await readPageCount(await f.arrayBuffer());
        st.file = f;
        $('#picked-split-horiz').textContent = `Selected: ${f.name} (${fmtBytes(f.size)}) — ${st.pageCount} pages`;
        $('#btn-split-horiz').disabled = false;
        setStatus('split-horiz', '');
      } catch (err) {
        st.file = null; $('#btn-split-horiz').disabled = true;
        setStatus('split-horiz', `❌ ${err.message || err}`, 'error');
      }
    });
    $('#btn-split-horiz').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-split-horiz'); btn.disabled = true; hideResult('split-horiz');
      try {
        const mode = $('#mode-split-horiz').value;
        setStatus('split-horiz', 'Splitting page sheets…');
        const src = await loadPdfForEdit(await f.arrayBuffer());
        const out = await PDFDocument.create();
        for (let i = 0; i < st.pageCount; i++) {
          const [leftPage, rightPage] = await out.copyPages(src, [i, i]);
          const mb = src.getPage(i).getMediaBox();
          if (mode === 'horizontal') {
            leftPage.setCropBox(mb.x, mb.y + mb.height / 2, mb.width, mb.height / 2);
            rightPage.setCropBox(mb.x, mb.y, mb.width, mb.height / 2);
          } else {
            leftPage.setCropBox(mb.x, mb.y, mb.width / 2, mb.height);
            rightPage.setCropBox(mb.x + mb.width / 2, mb.y, mb.width / 2, mb.height);
          }
          out.addPage(leftPage);
          out.addPage(rightPage);
        }
        const bytes = await out.save({ useObjectStreams: true });
        showResult('split-horiz', bytes, `${baseName(f.name)}_split_${mode}.pdf`, 'application/pdf', `Split into ${out.getPageCount()} pages`);
      } catch (err) { setStatus('split-horiz', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ ADD COVER PAGE
  if ($('#dz-addcover')) {
    const st = { file: null, coverImgDataUrl: null };
    setupDropzone('addcover', ([f]) => {
      st.file = f; $('#picked-addcover').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-addcover').disabled = false; hideResult('addcover'); setStatus('addcover', '');
    });
    $('#style-addcover').addEventListener('change', () => {
      const isImage = $('#style-addcover').value === 'image';
      $('#cover-img-box').classList.toggle('hidden', !isImage);
    });
    $('#cover-img-input').addEventListener('change', () => {
      const f = $('#cover-img-input').files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        st.coverImgDataUrl = r.result;
        $('#cover-img-preview').textContent = `Selected cover: ${f.name}`;
      };
      r.readAsDataURL(f);
    });
    $('#btn-addcover').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-addcover'); btn.disabled = true; hideResult('addcover');
      try {
        const title = $('#title-addcover').value.trim() || 'My Presentation';
        const subtitle = $('#sub-addcover').value.trim();
        const author = $('#author-addcover').value.trim();
        const date = $('#date-addcover').value.trim();
        const coverStyle = $('#style-addcover').value;
        setStatus('addcover', 'Generating cover page…');
        const src = await loadPdfForEdit(await f.arrayBuffer());
        const out = await PDFDocument.create();
        const firstPage = src.getPage(0);
        const { width: W, height: H } = firstPage.getSize();
        const cover = out.addPage([W, H]);
        if (coverStyle === 'image' && st.coverImgDataUrl) {
          const imgBytes = await (await fetch(st.coverImgDataUrl)).arrayBuffer();
          const img = st.coverImgDataUrl.includes('png') ? await out.embedPng(imgBytes) : await out.embedJpg(imgBytes);
          cover.drawImage(img, { x: 0, y: 0, width: W, height: H });
        } else {
          let fillBg = rgb(1, 1, 1);
          let fillText = rgb(0.07, 0.09, 0.15);
          let fillSub = rgb(0.4, 0.45, 0.55);
          if (coverStyle === 'navy') {
            fillBg = rgb(0.09, 0.17, 0.36); fillText = rgb(1, 1, 1); fillSub = rgb(0.7, 0.75, 0.85);
          } else if (coverStyle === 'forest') {
            fillBg = rgb(0.02, 0.3, 0.2); fillText = rgb(1, 1, 1); fillSub = rgb(0.75, 0.85, 0.8);
          } else if (coverStyle === 'sunset') {
            fillBg = rgb(0.49, 0.11, 0.11); fillText = rgb(1, 1, 1); fillSub = rgb(0.9, 0.75, 0.75);
          }
          cover.drawRectangle({ x: 0, y: 0, width: W, height: H, color: fillBg });
          const combinedStr = [title, subtitle, author, date].join('');
          const needsUnicode = hasUnicode(combinedStr);
          const fontReg = needsUnicode ? await getUnicodeFont(out, combinedStr) : await out.embedFont(StandardFonts.Helvetica);
          const fontBold = needsUnicode ? fontReg : await out.embedFont(StandardFonts.HelveticaBold);
          
          cover.drawText(needsUnicode ? adjustThai(title) : toWinAnsi(title), { x: 50, y: H * 0.55, size: 32, font: fontBold, color: fillText });
          if (subtitle) cover.drawText(needsUnicode ? adjustThai(subtitle) : toWinAnsi(subtitle), { x: 50, y: H * 0.48, size: 16, font: fontReg, color: fillSub });
          let footerY = 70;
          if (author) {
            cover.drawText(`By ${needsUnicode ? adjustThai(author) : toWinAnsi(author)}`, { x: 50, y: footerY, size: 12, font: fontBold, color: fillSub });
            footerY -= 20;
          }
          if (date) cover.drawText(needsUnicode ? adjustThai(date) : toWinAnsi(date), { x: 50, y: footerY, size: 11, font: fontReg, color: fillSub });
        }
        const copiedPages = await out.copyPages(src, src.getPageIndices());
        copiedPages.forEach((p) => out.addPage(p));
        const bytes = await out.save({ useObjectStreams: true });
        showResult('addcover', bytes, `${baseName(f.name)}_with_cover.pdf`, 'application/pdf', `${out.getPageCount()} pages total`);
      } catch (err) { setStatus('addcover', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ REMOVE BLANK PAGES
  if ($('#dz-removeblank')) {
    const st = { file: null, pageCount: 0, checkedPages: [] };
    setupDropzone('removeblank', async ([f]) => {
      hideResult('removeblank');
      try {
        setStatus('removeblank', 'Scanning pages for empty space…');
        st.file = f;
        const src = await loadPdfJs(await f.arrayBuffer());
        st.pageCount = src.numPages;
        st.checkedPages = Array(st.pageCount).fill(true);
        const thumbs = $('#thumbs-removeblank');
        thumbs.innerHTML = '';
        $('#work-removeblank').classList.remove('hidden');
        for (let i = 1; i <= src.numPages; i++) {
          setStatus('removeblank', `Analyzing page ${i} of ${src.numPages}…`);
          const page = await src.getPage(i);
          const vp = page.getViewport({ scale: 0.25 });
          const c = document.createElement('canvas');
          c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
setTimeout(() => { try { page.cleanup(); } catch(e){} }, 0);
          const im = ctx.getImageData(0, 0, c.width, c.height);
          const d = im.data;
          let nonWhitePixels = 0;
          for (let p = 0; p < d.length; p += 4) {
            const r = d[p], g = d[p+1], b = d[p+2];
            if (r < 240 || g < 240 || b < 240) nonWhitePixels++;
          }
          const ratio = nonWhitePixels / (c.width * c.height);
          const isBlank = ratio < 0.003;
          st.checkedPages[i-1] = !isBlank;
          const div = document.createElement('div');
          div.className = 'relative border border-slate-200 rounded-lg p-1 bg-white flex flex-col items-center';
          c.className = 'w-full h-auto rounded';
          div.appendChild(c);
          const lbl = document.createElement('label');
          lbl.className = 'mt-1 flex items-center gap-1.5 text-xs font-semibold cursor-pointer';
          const chk = document.createElement('input');
          chk.type = 'checkbox';
          chk.checked = !isBlank;
          chk.className = 'accent-brand-600';
          chk.addEventListener('change', () => { st.checkedPages[i-1] = chk.checked; });
          lbl.appendChild(chk);
          lbl.appendChild(document.createTextNode(`Page ${i}${isBlank ? ' (Blank)' : ''}`));
          div.appendChild(lbl);
          thumbs.appendChild(div);
        }
        $('#picked-removeblank').textContent = `Selected: ${f.name} (${fmtBytes(f.size)}) — blank pages unchecked by default`;
        $('#btn-removeblank').disabled = false;
        setStatus('removeblank', '');
      } catch (err) {
        setStatus('removeblank', `❌ ${err.message || err}`, 'error');
      }
    });
    $('#btn-removeblank').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-removeblank'); btn.disabled = true; hideResult('removeblank');
      try {
        const keep = [];
        for (let i = 0; i < st.pageCount; i++) if (st.checkedPages[i]) keep.push(i);
        if (keep.length === 0) throw new Error('You must keep at least one page.');
        setStatus('removeblank', `Saving PDF with ${keep.length} page(s)…`);
        const src = await loadPdfForEdit(await f.arrayBuffer());
        const out = await PDFDocument.create();
        (await out.copyPages(src, keep)).forEach((p) => out.addPage(p));
        const bytes = await out.save({ useObjectStreams: true });
        showResult('removeblank', bytes, `${baseName(f.name)}_cleaned.pdf`, 'application/pdf', `${st.pageCount - keep.length} blank page(s) removed`);
      } catch (err) { setStatus('removeblank', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ PDF TO WEBP
  if ($('#dz-pdf2webp')) {
    const st = { file: null };
    setupDropzone('pdf2webp', ([f]) => {
      st.file = f; $('#picked-pdf2webp').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`; $('#btn-pdf2webp').disabled = false; hideResult('pdf2webp'); setStatus('pdf2webp', '');
    });
    $('#quality-pdf2webp').addEventListener('input', () => {
      $('#quality-pdf2webp-val').textContent = `${$('#quality-pdf2webp').value}%`;
    });
    $('#btn-pdf2webp').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-pdf2webp'); btn.disabled = true; hideResult('pdf2webp');
      try {
        const quality = (+$('#quality-pdf2webp').value || 80) / 100;
        setStatus('pdf2webp', 'Rendering pages to WebP…');
        const src = await loadPdfJs(await f.arrayBuffer());
        const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d');
        const blobs = [];
        for (let i = 1; i <= src.numPages; i++) {
          setStatus('pdf2webp', `Rendering page ${i} of ${src.numPages}…`);
          const page = await src.getPage(i);
          const vp = page.getViewport({ scale: 2 });
          canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
setTimeout(() => { try { page.cleanup(); } catch(e){} }, 0);
          const blob = await new Promise((res) => canvas.toBlob(res, 'image/webp', quality));
          blobs.push(blob);
        }
        if (blobs.length === 1) {
          showResult('pdf2webp', blobs[0], `${baseName(f.name)}.webp`, 'image/webp');
        } else {
          setStatus('pdf2webp', 'Packing WebP images into a ZIP…');
          const zip = new JSZip();
          const pad = String(blobs.length).length;
          blobs.forEach((b, i) => zip.file(`${baseName(f.name)}_page_${String(i+1).padStart(pad, '0')}.webp`, b));
          const zipBlob = await zip.generateAsync({ type: 'blob' });
          showResult('pdf2webp', zipBlob, `${baseName(f.name)}_webp.zip`, 'application/zip', `${blobs.length} WebP images · ${fmtBytes(zipBlob.size)}`);
        }
      } catch (err) { setStatus('pdf2webp', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ SVG TO PDF
  if ($('#dz-svg2pdf')) {
    const st = { files: [] };
    const renderSvgList = () => {
      const ul = $('#files-svg2pdf'); ul.innerHTML = '';
      st.files.forEach((f, i) => {
        const li = document.createElement('li');
        li.className = 'flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-sm';
        li.innerHTML = `<span class="font-medium truncate">${escapeHtml(f.name)}</span>
          <span class="text-slate-400 whitespace-nowrap">${fmtBytes(f.size)}</span>
          <button data-act="rm" data-i="${i}" class="ml-auto border border-red-200 text-red-700 rounded-lg px-2.5 py-0.5 hover:bg-red-50">✕</button>`;
        ul.appendChild(li);
      });
      $('#btn-svg2pdf').disabled = st.files.length === 0;
    };
    $('#files-svg2pdf').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act="rm"]'); if (!btn) return;
      st.files.splice(+btn.dataset.i, 1); renderSvgList();
    });
    setupDropzone('svg2pdf', (files) => {
      const svgs = files.filter((f) => /\.svg$/i.test(f.name) || f.type === 'image/svg+xml');
      if (!svgs.length) { setStatus('svg2pdf', '❌ Please choose standard SVG files.', 'error'); return; }
      st.files.push(...svgs); hideResult('svg2pdf'); setStatus('svg2pdf', ''); renderSvgList();
    });
    $('#btn-svg2pdf').addEventListener('click', async () => {
      const btn = $('#btn-svg2pdf'); btn.disabled = true; hideResult('svg2pdf');
      try {
        const mode = $('#layout-svg2pdf').value;
        const out = await PDFDocument.create();
        const A4 = [595.28, 841.89];
        for (let i = 0; i < st.files.length; i++) {
          const f = st.files[i];
          setStatus('svg2pdf', `Converting SVG ${i + 1} of ${st.files.length}…`);
          const text = await f.text();
          const blob = new Blob([text], { type: 'image/svg+xml' });
          const url = URL.createObjectURL(blob);
          const img = new Image();
          await new Promise((res, rej) => {
            img.onload = res; img.onerror = () => rej(new Error(`Failed to load SVG "${f.name}".`));
            img.src = url;
          });
          const width = img.naturalWidth || 600;
          const height = img.naturalHeight || 800;
          const canvas = document.createElement('canvas');
          const scaleFactor = 2000 / Math.max(width, height);
          canvas.width = Math.ceil(width * scaleFactor);
          canvas.height = Math.ceil(height * scaleFactor);
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = 'rgba(255,255,255,0)';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          URL.revokeObjectURL(url);
          const pngBytes = await new Promise((res) => canvas.toBlob(res, 'image/png'));
          const embeddedImg = await out.embedPng(await pngBytes.arrayBuffer());
          if (mode === 'fit') {
            const page = out.addPage([width, height]);
            page.drawImage(embeddedImg, { x: 0, y: 0, width, height });
          } else {
            const page = out.addPage(A4);
            const scale = Math.min((A4[0] - 72) / width, (A4[1] - 72) / height);
            const w = width * scale, h = height * scale;
            page.drawImage(embeddedImg, { x: (A4[0] - w) / 2, y: (A4[1] - h) / 2, width: w, height: h });
          }
        }
        const bytes = await out.save({ useObjectStreams: true });
        showResult('svg2pdf', bytes, 'svg_converted.pdf', 'application/pdf', `${st.files.length} SVG(s) compiled`);
      } catch (err) { setStatus('svg2pdf', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = st.files.length === 0; }
    });
  }

  // ============================================================ MARKDOWN TO PDF
  if ($('#panel-md2pdf')) {
    const st = { file: null };
    setupDropzone('md2pdf', async ([f]) => {
      st.file = f;
      $('#picked-md2pdf').textContent = `File selected: ${f.name} (${fmtBytes(f.size)})`;
      setStatus('md2pdf', 'Reading file…');
      const text = await f.text();
      $('#text-md2pdf').value = text;
      setStatus('md2pdf', '');
    });
    $('#btn-md2pdf').addEventListener('click', async () => {
      const btn = $('#btn-md2pdf'); btn.disabled = true; hideResult('md2pdf');
      try {
        const markdown = $('#text-md2pdf').value.trim();
        if (!markdown) throw new Error('Markdown text box is empty.');
        setStatus('md2pdf', 'Parsing markdown text…');
        if (typeof marked === 'undefined') throw new Error('Markdown parser still loading — check your connection.');
        const html = marked.parse(markdown);
        const dom = new DOMParser().parseFromString(html, 'text/html');
        const blocks = [];
        const walk = (node, inList) => {
          for (const el of node.children) {
            const tag = el.tagName.toLowerCase();
            if (tag === 'ul' || tag === 'ol') {
              walk(el, true);
            } else if (tag === 'li') {
              blocks.push({ text: `• ${el.textContent.trim()}`, size: 11, bold: false, indent: 16 });
              walk(el, true);
            } else if (/^h[1-6]$/.test(tag)) {
              const level = +tag[1];
              blocks.push({ text: el.textContent.trim(), size: [22, 17, 14.5, 13, 12, 11][level - 1], bold: true, indent: 0 });
            } else if (tag === 'p' || tag === 'div' || tag === 'blockquote') {
              const t = el.textContent.trim();
              if (t) blocks.push({ text: t, size: 11, bold: false, indent: inList ? 16 : 0 });
            }
          }
        };
        walk(dom.body, false);
        if (!blocks.length) throw new Error('No readable markdown headings or paragraphs found.');
        setStatus('md2pdf', 'Generating PDF pages…');
        const doc = await PDFDocument.create();
        const needsUnicode = blocks.some((b) => hasUnicode(b.text));
        const fontReg = needsUnicode ? await getUnicodeFont(doc, blocks.map(b=>b.text).join("")) : await doc.embedFont(StandardFonts.Helvetica);
        const fontBold = needsUnicode ? fontReg : await doc.embedFont(StandardFonts.HelveticaBold);
        const PAGE_W = 595.28, PAGE_H = 841.89;
        const MARGIN = +$('#margins-md2pdf').value || 56;
        const baseFontSize = +$('#size-md2pdf').value || 11.5;
        let page = doc.addPage([PAGE_W, PAGE_H]);
        let y = PAGE_H - MARGIN;
        for (const b of blocks) {
          const font = b.bold ? fontBold : fontReg;
          const size = b.bold ? b.size : baseFontSize;
          const text = needsUnicode ? adjustThai(b.text) : toWinAnsi(b.text);
          const maxW = PAGE_W - MARGIN * 2 - b.indent;
          const lineH = size * 1.45;
          for (const line of wrapText(text, font, size, maxW)) {
            if (y < MARGIN + size) {
              page = doc.addPage([PAGE_W, PAGE_H]);
               y = PAGE_H - MARGIN;
            }
            page.drawText(line, { x: MARGIN + b.indent, y: y - size, size, font, color: rgb(0.08, 0.08, 0.12) });
            y -= lineH;
          }
          y -= size * 0.4;
        }
        const bytes = await doc.save({ useObjectStreams: true });
        showResult('md2pdf', bytes, 'document.pdf', 'application/pdf', `${doc.getPageCount()} page(s) · ${fmtBytes(bytes.length)}`);
      } catch (err) { setStatus('md2pdf', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = false; }
    });
  }

  // ============================================================ CHANGE BACKGROUND COLOR
  if ($('#dz-bgcolor')) {
    const st = { file: null, pageCount: 0 };
    setupDropzone('bgcolor', async ([f]) => {
      hideResult('bgcolor');
      try {
        setStatus('bgcolor', 'Reading PDF…');
        st.pageCount = await readPageCount(await f.arrayBuffer());
        st.file = f;
        $('#picked-bgcolor').textContent = `Selected: ${f.name} (${fmtBytes(f.size)}) — ${st.pageCount} pages`;
        $('#btn-bgcolor').disabled = false; setStatus('bgcolor', '');
      } catch (err) {
        st.file = null; $('#btn-bgcolor').disabled = true;
        setStatus('bgcolor', `❌ ${err.message || err}`, 'error');
      }
    });
    $('#color-bgcolor').addEventListener('input', () => {
      $('#hex-bgcolor').value = $('#color-bgcolor').value;
    });
    $('#hex-bgcolor').addEventListener('input', () => {
      const hex = $('#hex-bgcolor').value;
      if (/^#[0-9a-f]{6}$/i.test(hex)) $('#color-bgcolor').value = hex;
    });
    $('#btn-bgcolor').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-bgcolor'); btn.disabled = true; hideResult('bgcolor');
      try {
        const colorHex = $('#hex-bgcolor').value.trim();
        if (!/^#[0-9a-f]{6}$/i.test(colorHex)) throw new Error('Enter a valid hex color e.g. #FEF08A.');
        const rangeStr = $('#range-bgcolor').value;
        const targets = rangeStr.trim()
          ? parseRanges(rangeStr, st.pageCount)
          : Array.from({ length: st.pageCount }, (_, i) => i + 1);
        if (!targets) throw new Error(`Enter valid pages between 1 and ${st.pageCount}.`);
        setStatus('bgcolor', 'Applying background canvas color…');
        const src = await loadPdfForEdit(await f.arrayBuffer());
        const out = await PDFDocument.create();
        const embeddedPages = await out.embedPages(src.getPages());
        const bgCol = hexToRgb(colorHex);
        for (let i = 0; i < st.pageCount; i++) {
          const srcPage = src.getPage(i);
          const { width, height } = srcPage.getSize();
          const page = out.addPage([width, height]);
          if (targets.includes(i + 1)) {
            page.drawRectangle({ x: 0, y: 0, width, height, color: bgCol });
          }
          page.drawPage(embeddedPages[i], { x: 0, y: 0, width, height });
        }
        const bytes = await out.save();
        showResult('bgcolor', bytes, `${baseName(f.name)}_colored_bg.pdf`, 'application/pdf', `Modified ${targets.length} pages`);
      } catch (err) { setStatus('bgcolor', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ PAGE DIMENSIONS
  if ($('#dz-dimensions')) {
    const st = { file: null, pageCount: 0, sizes: [] };
    setupDropzone('dimensions', async ([f]) => {
      hideResult('dimensions');
      try {
        setStatus('dimensions', 'Reading PDF page dimensions…');
        const data = await f.arrayBuffer();
        const doc = await PDFDocument.load(data.slice(0));
        st.pageCount = doc.getPageCount();
        st.sizes = [];
        const list = $('#list-dimensions');
        list.innerHTML = '';
        for (let i = 0; i < st.pageCount; i++) {
          const page = doc.getPage(i);
          const w = page.getWidth(), h = page.getHeight();
          const wMm = Math.round(w * 0.3528);
          const hMm = Math.round(h * 0.3528);
          st.sizes.push({ w, h });
          const li = document.createElement('li');
          li.textContent = `Page ${i + 1}: ${w.toFixed(1)} x ${h.toFixed(1)} pt (${wMm} x ${hMm} mm)`;
          list.appendChild(li);
        }
        st.file = f;
        $('#picked-dimensions').textContent = `Selected: ${f.name} (${fmtBytes(f.size)}) — ${st.pageCount} pages`;
        $('#work-dimensions').classList.remove('hidden');
        $('#btn-dimensions').disabled = false;
        setStatus('dimensions', '');
      } catch (err) {
        st.file = null; $('#btn-dimensions').disabled = true;
        setStatus('dimensions', `❌ ${err.message || err}`, 'error');
      }
    });
    $('#btn-dimensions').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-dimensions'); btn.disabled = true; hideResult('dimensions');
      try {
        const SIZES = { a4: [595.28, 841.89], letter: [612, 792], legal: [612, 1008], a3: [841.89, 1190.55], a5: [419.53, 595.28] };
        const key = $('#size-dimensions').value; const [TW, TH] = SIZES[key] || SIZES.a4;
        const scaling = $('#scale-dimensions').value;
        const orient = $('#orient-dimensions').value;
        setStatus('dimensions', 'Resizing PDF page canvases…');
        const src = await loadPdfForEdit(await f.arrayBuffer());
        const out = await PDFDocument.create();
        for (let i = 0; i < src.getPageCount(); i++) {
          const sp = src.getPage(i); const emb = await out.embedPage(sp);
          const sw = sp.getWidth(), sh = sp.getHeight();
          const [pw, ph] = orient === 'portrait' ? [TW, TH] : [TH, TW];
          const page = out.addPage([pw, ph]);
          if (scaling === 'none') {
            page.drawPage(emb, { x: 0, y: 0, width: sw, height: sh });
          } else if (scaling === 'stretch') {
            page.drawPage(emb, { x: 0, y: 0, width: pw, height: ph });
          } else {
            const scale = Math.min(pw / sw, ph / sh);
            const w = sw * scale, h = sh * scale;
            page.drawPage(emb, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
          }
        }
        const bytes = await out.save({ useObjectStreams: true });
        showResult('dimensions', bytes, `${baseName(f.name)}_resized_${key}.pdf`, 'application/pdf', `Resized all pages to ${key.toUpperCase()}`);
      } catch (err) { setStatus('dimensions', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ LINK INSPECTOR
  if ($('#dz-links')) {
    const st = { file: null, links: [] };
    setupDropzone('links', async ([f]) => {
      hideResult('links');
      try {
        setStatus('links', 'Scanning for links…');
        st.file = f;
        const data = await f.arrayBuffer();
        const doc = await PDFDocument.load(data.slice(0));
        st.links = [];
        const list = $('#list-links');
        list.innerHTML = '';
        const PDFName = PDFLib.PDFName;
        const PDFArray = PDFLib.PDFArray;
        const PDFDict = PDFLib.PDFDict;
        for (let i = 0; i < doc.getPageCount(); i++) {
          const page = doc.getPage(i);
          const annots = page.node.get(PDFName.of('Annots'));
          if (annots instanceof PDFArray) {
            for (let j = 0; j < annots.size(); j++) {
              const annot = doc.context.lookup(annots.get(j));
              if (annot instanceof PDFDict && annot.get(PDFName.of('Subtype')) === PDFName.of('Link')) {
                const action = doc.context.lookup(annot.get(PDFName.of('A')));
                if (action instanceof PDFDict && action.get(PDFName.of('S')) === PDFName.of('URI')) {
                  const uriObj = action.get(PDFName.of('URI'));
                  const uri = uriObj ? uriObj.asString() : '';
                  st.links.push({ pageIndex: i, annotIndex: j, uri });
                }
              }
            }
          }
        }
        if (st.links.length === 0) {
          list.innerHTML = '<li class="text-slate-500 text-sm">No links found in this document.</li>';
          $('#btn-links').disabled = true;
        } else {
          st.links.forEach((link, idx) => {
            const li = document.createElement('li');
            li.className = 'flex flex-col sm:flex-row gap-2 items-start sm:items-center text-xs bg-white border border-slate-200 rounded-xl px-4 py-2';
            li.innerHTML = `
              <span class="font-bold text-slate-500 whitespace-nowrap">Page ${link.pageIndex + 1}:</span>
              <input type="text" data-idx="${idx}" class="link-input w-full border border-slate-300 rounded-lg px-2 py-1 font-mono" value="${escapeHtml(link.uri)}" />
              <button data-idx="${idx}" class="link-del-btn text-red-600 hover:text-red-800 ml-auto font-semibold">Remove</button>
            `;
            list.appendChild(li);
          });
          $('#btn-links').disabled = false;
        }
        $('#picked-links').textContent = `Selected: ${f.name} (${fmtBytes(f.size)}) — ${st.links.length} link(s) found`;
        $('#work-links').classList.remove('hidden');
        setStatus('links', '');
      } catch (err) {
        setStatus('links', `❌ ${err.message || err}`, 'error');
      }
    });
    $('#list-links').addEventListener('click', (e) => {
      if (e.target.classList.contains('link-del-btn')) {
        const idx = +e.target.dataset.idx;
        const linkEl = e.target.closest('li');
        st.links[idx].deleted = true;
        linkEl.classList.add('opacity-40', 'bg-red-50');
        e.target.disabled = true;
        e.target.textContent = 'Removed';
      }
    });
    $('#btn-links').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-links'); btn.disabled = true; hideResult('links');
      try {
        setStatus('links', 'Saving updated links…');
        const doc = await loadPdfForEdit(await f.arrayBuffer());
        const PDFName = PDFLib.PDFName;
        const PDFArray = PDFLib.PDFArray;
        const PDFDict = PDFLib.PDFDict;
        const inputs = $$('.link-input', $('#list-links'));
        inputs.forEach((inp) => {
          const idx = +inp.dataset.idx;
          st.links[idx].newUri = inp.value.trim();
        });
        const pageOps = {};
        st.links.forEach((link) => {
          if (!pageOps[link.pageIndex]) pageOps[link.pageIndex] = [];
          pageOps[link.pageIndex].push(link);
        });
        for (const pageIdx of Object.keys(pageOps).map(Number)) {
          const page = doc.getPage(pageIdx);
          const annots = page.node.get(PDFName.of('Annots'));
          if (annots instanceof PDFArray) {
            const ops = pageOps[pageIdx].sort((a, b) => b.annotIndex - a.annotIndex);
            for (const op of ops) {
              if (op.deleted) {
                annots.remove(op.annotIndex);
              } else {
                const annot = doc.context.lookup(annots.get(op.annotIndex));
                if (annot instanceof PDFDict) {
                  const action = doc.context.lookup(annot.get(PDFName.of('A')));
                  if (action instanceof PDFDict) {
                    action.set(PDFName.of('URI'), PDFLib.PDFString.of(op.newUri));
                  }
                }
              }
            }
          }
        }
        const bytes = await doc.save();
        showResult('links', bytes, `${baseName(f.name)}_updated_links.pdf`, 'application/pdf', 'Links updated successfully');
      } catch (err) { setStatus('links', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ COMPARE PDFS
  if ($('#panel-compare')) {
    const st = { fileA: null, fileB: null };
    setupDropzone('compare-a', ([f]) => {
      st.fileA = f; $('#picked-compare-a').textContent = `PDF A: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-compare').disabled = !(st.fileA && st.fileB); hideResult('compare'); setStatus('compare', '');
    });
    setupDropzone('compare-b', ([f]) => {
      st.fileB = f; $('#picked-compare-b').textContent = `PDF B: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-compare').disabled = !(st.fileA && st.fileB); hideResult('compare'); setStatus('compare', '');
    });
    $('#btn-compare').addEventListener('click', async () => {
      if (!st.fileA || !st.fileB) return; const btn = $('#btn-compare'); btn.disabled = true; hideResult('compare');
      try {
        setStatus('compare', 'Rendering pages for comparison…');
        const docA = await loadPdfJs(await st.fileA.arrayBuffer());
        const docB = await loadPdfJs(await st.fileB.arrayBuffer());
        const maxPages = Math.min(docA.numPages, docB.numPages);
        const container = $('#compare-diff-view');
        container.innerHTML = '';
        $('div#res-compare').classList.remove('hidden');
        for (let i = 1; i <= maxPages; i++) {
          setStatus('compare', `Comparing page ${i} of ${maxPages}…`);
          const pageA = await docA.getPage(i);
          const pageB = await docB.getPage(i);
          const vpA = pageA.getViewport({ scale: 1.5 });
          const vpB = pageB.getViewport({ scale: 1.5 });
          const cA = document.createElement('canvas'); cA.width = vpA.width; cA.height = vpA.height;
          const cB = document.createElement('canvas'); cB.width = vpB.width; cB.height = vpB.height;
          const ctxA = cA.getContext('2d'); const ctxB = cB.getContext('2d');
          ctxA.fillStyle = '#fff'; ctxA.fillRect(0,0,vpA.width,vpA.height);
          ctxB.fillStyle = '#fff'; ctxB.fillRect(0,0,vpB.width,vpB.height);
          await pageA.render({ canvasContext: ctxA, viewport: vpA }).promise;
          await pageB.render({ canvasContext: ctxB, viewport: vpB }).promise;
          const cDiff = document.createElement('canvas');
          cDiff.width = Math.max(cA.width, cB.width);
          cDiff.height = Math.max(cA.height, cB.height);
          const ctxDiff = cDiff.getContext('2d');
          ctxDiff.fillStyle = '#fff'; ctxDiff.fillRect(0,0,cDiff.width,cDiff.height);
          const imgA = ctxA.getImageData(0, 0, cA.width, cA.height);
          const imgB = ctxB.getImageData(0, 0, cB.width, cB.height);
          const imgDiff = ctxDiff.createImageData(cDiff.width, cDiff.height);
          const dA = imgA.data; const dB = imgB.data; const dDiff = imgDiff.data;
          const wDiff = cDiff.width;
          const hDiff = cDiff.height;
          const wA = cA.width;
          const hA = cA.height;
          const wB = cB.width;
          const hB = cB.height;
          
          for (let y = 0; y < hDiff; y++) {
            for (let x = 0; x < wDiff; x++) {
              const diffIdx = (y * wDiff + x) * 4;
              
              let rA = 255, gA = 255, bA = 255, aA = 255;
              if (x < wA && y < hA) {
                const idxA = (y * wA + x) * 4;
                rA = dA[idxA] !== undefined ? dA[idxA] : 255;
                gA = dA[idxA + 1] !== undefined ? dA[idxA + 1] : 255;
                bA = dA[idxA + 2] !== undefined ? dA[idxA + 2] : 255;
                aA = dA[idxA + 3] !== undefined ? dA[idxA + 3] : 255;
              }
              
              let rB = 255, gB = 255, bB = 255, aB = 255;
              if (x < wB && y < hB) {
                const idxB = (y * wB + x) * 4;
                rB = dB[idxB] !== undefined ? dB[idxB] : 255;
                gB = dB[idxB + 1] !== undefined ? dB[idxB + 1] : 255;
                bB = dB[idxB + 2] !== undefined ? dB[idxB + 2] : 255;
                aB = dB[idxB + 3] !== undefined ? dB[idxB + 3] : 255;
              }
              
              if (Math.abs(rA - rB) > 15 || Math.abs(gA - gB) > 15 || Math.abs(bA - bB) > 15) {
                dDiff[diffIdx] = 239; dDiff[diffIdx+1] = 68; dDiff[diffIdx+2] = 68; dDiff[diffIdx+3] = 255;
              } else {
                const avg = 0.5 * (rA + rB);
                dDiff[diffIdx] = avg; dDiff[diffIdx+1] = avg; dDiff[diffIdx+2] = avg; dDiff[diffIdx+3] = 60;
              }
            }
          }
          ctxDiff.putImageData(imgDiff, 0, 0);
          const pageDiv = document.createElement('div');
          pageDiv.className = 'w-full mb-8 border border-slate-200 rounded-xl bg-white p-4';
          pageDiv.innerHTML = `
            <div class="text-xs font-bold text-slate-500 mb-2">Page ${i} Visual Difference (Changes highlighted in red):</div>
            <div class="flex flex-col md:flex-row gap-4 items-center justify-center">
              <div class="flex flex-col items-center">
                <span class="text-[10px] text-slate-400 font-semibold mb-1">Document A</span>
                <div class="border border-slate-200 rounded overflow-hidden max-w-[280px] bg-white"><img src="${cA.toDataURL()}" class="w-full" /></div>
              </div>
              <div class="flex flex-col items-center">
                <span class="text-[10px] text-slate-400 font-semibold mb-1">Document B</span>
                <div class="border border-slate-200 rounded overflow-hidden max-w-[280px] bg-white"><img src="${cB.toDataURL()}" class="w-full" /></div>
              </div>
              <div class="flex flex-col items-center">
                <span class="text-[10px] text-brand-600 font-semibold mb-1">Comparison Diff</span>
                <div class="border border-brand-200 rounded overflow-hidden max-w-[280px] bg-white"><img src="${cDiff.toDataURL()}" class="w-full" /></div>
              </div>
            </div>
          `;
          container.appendChild(pageDiv);
        }
        setStatus('compare', '✅ Done! Visual comparison generated below.', 'success');
      } catch (err) { setStatus('compare', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !(st.fileA && st.fileB); }
    });
  }

  // ============================================================ CREATE BOOKLET
  if ($('#dz-booklet')) {
    const st = { file: null, pageCount: 0 };
    setupDropzone('booklet', async ([f]) => {
      hideResult('booklet');
      try {
        setStatus('booklet', 'Reading PDF…');
        st.pageCount = await readPageCount(await f.arrayBuffer());
        st.file = f;
        $('#picked-booklet').textContent = `Selected: ${f.name} (${fmtBytes(f.size)}) — ${st.pageCount} pages`;
        $('#btn-booklet').disabled = false; setStatus('booklet', '');
      } catch (err) {
        st.file = null; $('#btn-booklet').disabled = true;
        setStatus('booklet', `❌ ${err.message || err}`, 'error');
      }
    });
    $('#btn-booklet').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-booklet'); btn.disabled = true; hideResult('booklet');
      try {
        const bindMargin = +$('#margin-booklet').value || 0;
        setStatus('booklet', 'Imposing pages for booklet layout…');
        const src = await loadPdfForEdit(await f.arrayBuffer());
        const out = await PDFDocument.create();
        const n = src.getPageCount();
        const targetN = Math.ceil(n / 4) * 4;
        const size = src.getPage(0).getSize();
        // Embed only real source pages; padding slots are simply left blank
        // (blank pages have no /Contents and cannot be embedded).
        const embedded = await out.embedPages(src.getPages());
        const emb = (idx) => (idx < n ? embedded[idx] : null);
        const sheetW = size.width * 2, sheetH = size.height;
        const numSheets = targetN / 4;
        for (let j = 0; j < numSheets; j++) {
          const front = out.addPage([sheetW, sheetH]);
          const eLF = emb(targetN - 1 - 2 * j), eRF = emb(2 * j);
          if (eLF) front.drawPage(eLF, { x: 0, y: 0, width: size.width, height: size.height });
          if (eRF) front.drawPage(eRF, { x: size.width + bindMargin, y: 0, width: size.width - bindMargin, height: size.height });
          const back = out.addPage([sheetW, sheetH]);
          const eLB = emb(2 * j + 1), eRB = emb(targetN - 2 - 2 * j);
          if (eLB) back.drawPage(eLB, { x: 0, y: 0, width: size.width - bindMargin, height: size.height });
          if (eRB) back.drawPage(eRB, { x: size.width, y: 0, width: size.width, height: size.height });
        }
        const bytes = await out.save({ useObjectStreams: true });
        showResult('booklet', bytes, `${baseName(f.name)}_booklet.pdf`, 'application/pdf', `${out.getPageCount()} sheets · landscape`);
      } catch (err) { setStatus('booklet', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ PDF FORM FILLER
  if ($('#dz-formfiller')) {
    const st = { file: null, fieldsInfo: [] };
    setupDropzone('formfiller', async ([f]) => {
      hideResult('formfiller');
      try {
        setStatus('formfiller', 'Scanning form fields…');
        st.file = f;
        const data = await f.arrayBuffer();
        const doc = await PDFDocument.load(data.slice(0));
        const form = doc.getForm();
        const fields = form.getFields();
        st.fieldsInfo = [];
        const formContainer = $('#form-formfiller');
        formContainer.innerHTML = '';
        if (fields.length === 0) {
          formContainer.innerHTML = '<p class="text-slate-500 text-sm">No interactive form fields found in this PDF.</p>';
          $('#btn-formfiller').disabled = true;
        } else {
          fields.forEach((field) => {
            const name = field.getName();
            const div = document.createElement('div');
            div.className = 'flex flex-col gap-1.5 text-xs';
            const label = document.createElement('label');
            label.className = 'font-semibold text-slate-700';
            label.textContent = name;
            div.appendChild(label);
            const type = field.constructor.name;
            let inputEl = null;
            if (type === 'PDFTextField' || field.constructor.name.includes('TextField')) {
              inputEl = document.createElement('input');
              inputEl.type = 'text';
              inputEl.className = 'border border-slate-300 rounded-lg px-3 py-2 w-full';
              inputEl.placeholder = 'Text value';
              inputEl.value = field.getText() || '';
            } else if (type === 'PDFCheckBox' || field.constructor.name.includes('CheckBox')) {
              inputEl = document.createElement('input');
              inputEl.type = 'checkbox';
              inputEl.checked = field.isChecked();
              inputEl.className = 'accent-brand-600 self-start';
            } else if (type === 'PDFDropdown' || field.constructor.name.includes('Dropdown')) {
              inputEl = document.createElement('select');
              inputEl.className = 'border border-slate-300 rounded-lg px-3 py-2 bg-white w-full';
              const opts = field.getOptions() || [];
              opts.forEach((opt) => {
                const o = document.createElement('option');
                o.value = opt; o.textContent = opt;
                if (field.getSelected().includes(opt)) o.selected = true;
                inputEl.appendChild(o);
              });
            } else if (type === 'PDFRadioGroup' || field.constructor.name.includes('Radio')) {
              inputEl = document.createElement('div');
              inputEl.className = 'flex gap-4';
              const opts = field.getOptions() || [];
              opts.forEach((opt) => {
                const lbl = document.createElement('label');
                lbl.className = 'flex items-center gap-1.5 cursor-pointer font-normal';
                const rad = document.createElement('input');
                rad.type = 'radio';
                rad.name = `radio-${name}`;
                rad.value = opt;
                rad.checked = field.getSelected() === opt;
                rad.className = 'accent-brand-600';
                lbl.appendChild(rad);
                lbl.appendChild(document.createTextNode(opt));
                inputEl.appendChild(lbl);
              });
            }
            if (inputEl) {
              div.appendChild(inputEl);
              formContainer.appendChild(div);
              st.fieldsInfo.push({ name, type, inputEl });
            }
          });
          $('#work-formfiller').classList.remove('hidden');
          $('#btn-formfiller').disabled = false;
        }
        $('#picked-formfiller').textContent = `Selected: ${f.name} (${fmtBytes(f.size)}) — ${fields.length} field(s) found`;
        setStatus('formfiller', '');
      } catch (err) {
        setStatus('formfiller', `❌ ${err.message || err}`, 'error');
      }
    });
    $('#btn-formfiller').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-formfiller'); btn.disabled = true; hideResult('formfiller');
      try {
        setStatus('formfiller', 'Filling PDF form fields…');
        const doc = await loadPdfForEdit(await f.arrayBuffer());
        const form = doc.getForm();
        st.fieldsInfo.forEach((info) => {
          const field = form.getField(info.name);
          if (info.type === 'PDFTextField' || info.type.includes('TextField')) {
            field.setText(info.inputEl.value);
          } else if (info.type === 'PDFCheckBox' || info.type.includes('CheckBox')) {
            if (info.inputEl.checked) field.check(); else field.uncheck();
          } else if (info.type === 'PDFDropdown' || info.type.includes('Dropdown')) {
            field.select(info.inputEl.value);
          } else if (info.type === 'PDFRadioGroup' || info.type.includes('Radio')) {
            const checkedRad = info.inputEl.querySelector('input[type="radio"]:checked');
            if (checkedRad) field.select(checkedRad.value);
          }
        });
        const bytes = await doc.save();
        showResult('formfiller', bytes, `${baseName(f.name)}_filled.pdf`, 'application/pdf', 'Form filled successfully');
      } catch (err) { setStatus('formfiller', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !st.file; }
    });
  }

  // ============================================================ PNG TO PDF
  if ($('#dz-png2pdf')) setupImageToPdfTool('png2pdf', ['png'], ['image/png']);

  // ============================================================ WEBP TO PDF
  if ($('#dz-webp2pdf')) setupImageToPdfTool('webp2pdf', ['webp'], ['image/webp']);

  // ============================================================ BMP TO PDF
  if ($('#dz-bmp2pdf')) setupImageToPdfTool('bmp2pdf', ['bmp'], ['image/bmp', 'image/x-ms-bmp']);

  // ============================================================ GIF TO PDF
  if ($('#dz-gif2pdf')) setupImageToPdfTool('gif2pdf', ['gif'], ['image/gif']);

  // ============================================================ TIFF TO PDF
  if ($('#dz-tiff2pdf')) setupImageToPdfTool('tiff2pdf', ['tiff', 'tif'], ['image/tiff', 'image/x-tiff']);

  function setupImageToPdfTool(slug, allowedExts, mimeTypes) {
    const st = { files: [] };
    const renderList = () => {
      const ul = $(`#files-${slug}`); ul.innerHTML = '';
      st.files.forEach((f, i) => {
        const li = document.createElement('li');
        li.className = 'flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-sm';
        li.innerHTML = `<span class="font-medium truncate">${escapeHtml(f.name)}</span>
          <span class="text-slate-400 whitespace-nowrap">${fmtBytes(f.size)}</span>
          <span class="ml-auto flex gap-1">
            <button type="button" data-act="up" data-i="${i}" class="border border-slate-300 rounded-lg px-2.5 py-0.5 hover:bg-white" title="Move up">↑</button>
            <button type="button" data-act="down" data-i="${i}" class="border border-slate-300 rounded-lg px-2.5 py-0.5 hover:bg-white" title="Move down">↓</button>
            <button type="button" data-act="rm" data-i="${i}" class="border border-red-200 text-red-700 rounded-lg px-2.5 py-0.5 hover:bg-red-50" title="Remove">✕</button>
          </span>`;
        ul.appendChild(li);
      });
      $(`#btn-${slug}`).disabled = st.files.length === 0;
    };

    $(`#files-${slug}`).addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const i = +btn.dataset.i;
      const act = btn.dataset.act;
      if (act === 'rm') st.files.splice(i, 1);
      if (act === 'up' && i > 0) [st.files[i - 1], st.files[i]] = [st.files[i], st.files[i - 1]];
      if (act === 'down' && i < st.files.length - 1) [st.files[i + 1], st.files[i]] = [st.files[i], st.files[i + 1]];
      renderList();
    });

    setupDropzone(slug, (files) => {
      const matched = files.filter(f => {
        const ext = f.name.split('.').pop().toLowerCase();
        return allowedExts.includes(ext) || mimeTypes.includes(f.type);
      });
      if (!matched.length) {
        setStatus(slug, `❌ Please choose files with extensions: ${allowedExts.join(', ')}`, 'error');
        return;
      }
      st.files.push(...matched);
      hideResult(slug);
      setStatus(slug, '');
      renderList();
    });

    $(`#btn-${slug}`).addEventListener('click', async () => {
      const btn = $(`#btn-${slug}`); btn.disabled = true; hideResult(slug);
      try {
        setStatus(slug, 'Converting images…');
        const mode = $(`#size-${slug}`).value;
        const A4 = [595.28, 841.89];
        const MARGIN = 36;
        const out = await PDFDocument.create();
        
        for (let i = 0; i < st.files.length; i++) {
          const f = st.files[i];
          setStatus(slug, `Processing image ${i + 1} of ${st.files.length}…`);
          const data = await f.arrayBuffer();
          
          let embeddedImage;
          const ext = f.name.split('.').pop().toLowerCase();
          if (slug === 'png2pdf') {
            embeddedImage = await out.embedPng(data);
          } else if (ext === 'tiff' || ext === 'tif') {
            // Browsers can't decode TIFF via <img>; use the UTIF decoder (lazy).
            const UTIF = await loadScriptOnce('https://cdn.jsdelivr.net/npm/utif@3.1.0/UTIF.js', 'UTIF');
            const ifds = UTIF.decode(data);
            UTIF.decodeImage(data, ifds[0]);
            const rgba = UTIF.toRGBA8(ifds[0]);
            const canvas = document.createElement('canvas');
            canvas.width = ifds[0].width; canvas.height = ifds[0].height;
            const ctx = canvas.getContext('2d');
            const imgData = ctx.createImageData(canvas.width, canvas.height);
            imgData.data.set(rgba);
            ctx.putImageData(imgData, 0, 0);
            const pngData = await new Promise((res) => canvas.toBlob((b) => { const r = new FileReader(); r.onloadend = () => res(r.result); r.readAsArrayBuffer(b); }, 'image/png'));
            embeddedImage = await out.embedPng(pngData);
          } else {
            const imgEl = new Image();
            const url = URL.createObjectURL(f);
            imgEl.src = url;
            await new Promise((res, rej) => {
              imgEl.onload = res;
              imgEl.onerror = rej;
            });
            URL.revokeObjectURL(url);
            
            const canvas = document.createElement('canvas');
            canvas.width = imgEl.naturalWidth || imgEl.width;
            canvas.height = imgEl.naturalHeight || imgEl.height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(imgEl, 0, 0);
            
            const pngData = await new Promise(res => canvas.toBlob(b => {
              const reader = new FileReader();
              reader.onloadend = () => res(reader.result);
              reader.readAsArrayBuffer(b);
            }, 'image/png'));
            embeddedImage = await out.embedPng(pngData);
          }

          if (mode === 'fit') {
            const page = out.addPage([embeddedImage.width, embeddedImage.height]);
            page.drawImage(embeddedImage, { x: 0, y: 0, width: embeddedImage.width, height: embeddedImage.height });
          } else {
            const page = out.addPage(A4);
            const scale = Math.min((A4[0] - MARGIN * 2) / embeddedImage.width, (A4[1] - MARGIN * 2) / embeddedImage.height);
            const w = embeddedImage.width * scale;
            const h = embeddedImage.height * scale;
            page.drawImage(embeddedImage, { x: (A4[0] - w) / 2, y: (A4[1] - h) / 2, width: w, height: h });
          }
        }
        const bytes = await out.save({ useObjectStreams: true });
        showResult(slug, bytes, `${slug}_output.pdf`, 'application/pdf', `${st.files.length} images converted`);
      } catch (err) {
        setStatus(slug, `❌ ${err.message || err}`, 'error');
      } finally {
        btn.disabled = st.files.length === 0;
      }
    });
  }

  // ============================================================ DIVIDE PAGES
  if ($('#dz-divide')) {
    const st = { file: null, pageCount: 0 };
    const modeSelect = $('#mode-divide');
    const lblVal = $('#lbl-val-divide');
    
    modeSelect.addEventListener('change', () => {
      const mode = modeSelect.value;
      if (mode === 'single') {
        lblVal.classList.add('hidden');
      } else {
        lblVal.classList.remove('hidden');
        if (mode === 'every') {
          lblVal.innerHTML = 'Split every X pages <input type="number" id="val-divide" min="1" value="2" class="mt-1.5 w-full border border-slate-300 rounded-xl px-4 py-2.5" />';
        } else {
          lblVal.innerHTML = 'Split into N equal parts <input type="number" id="val-divide" min="1" value="2" class="mt-1.5 w-full border border-slate-300 rounded-xl px-4 py-2.5" />';
        }
      }
    });

    setupDropzone('divide', async ([f]) => {
      hideResult('divide');
      try {
        setStatus('divide', 'Reading PDF…');
        st.pageCount = await readPageCount(await f.arrayBuffer());
        st.file = f;
        $('#picked-divide').textContent = `Selected: ${f.name} (${fmtBytes(f.size)}) — ${st.pageCount} pages`;
        $('#btn-divide').disabled = false;
        setStatus('divide', '');
      } catch (err) {
        st.file = null; $('#btn-divide').disabled = true;
        setStatus('divide', `❌ ${err.message || err}`, 'error');
      }
    });

    $('#btn-divide').addEventListener('click', async () => {
      const f = st.file; if (!f) return; const btn = $('#btn-divide'); btn.disabled = true; hideResult('divide');
      try {
        setStatus('divide', 'Dividing PDF…');
        const mode = modeSelect.value;
        const val = +document.getElementById('val-divide')?.value || 1;
        const src = await loadPdfForEdit(await f.arrayBuffer());
        const total = st.pageCount;
        
        let groups = [];
        if (mode === 'single') {
          for (let i = 0; i < total; i++) groups.push([i]);
        } else if (mode === 'every') {
          if (val <= 0) throw new Error('Value must be 1 or greater.');
          for (let i = 0; i < total; i += val) {
            const grp = [];
            for (let j = i; j < i + val && j < total; j++) grp.push(j);
            groups.push(grp);
          }
        } else if (mode === 'equal') {
          if (val <= 0) throw new Error('Value must be 1 or greater.');
          const size = Math.ceil(total / val);
          for (let i = 0; i < total; i += size) {
            const grp = [];
            for (let j = i; j < i + size && j < total; j++) grp.push(j);
            groups.push(grp);
          }
        }

        if (!groups.length) throw new Error('Could not partition pages.');

        const zip = new JSZip();
        for (let idx = 0; idx < groups.length; idx++) {
          setStatus('divide', `Creating part ${idx + 1} of ${groups.length}…`);
          const out = await PDFDocument.create();
          const cop = await out.copyPages(src, groups[idx]);
          cop.forEach(p => out.addPage(p));
          const pdfBytes = await out.save({ useObjectStreams: true });
          const partName = `${baseName(f.name)}_part_${idx + 1}.pdf`;
          zip.file(partName, pdfBytes);
        }
        
        setStatus('divide', 'Generating ZIP package…');
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        showResult('divide', zipBlob, `${baseName(f.name)}_divided.zip`, 'application/zip', `${groups.length} parts created`);
      } catch (err) {
        setStatus('divide', `❌ ${err.message || err}`, 'error');
      } finally {
        btn.disabled = !st.file;
      }
    });
  }

  // ============================================================ ADD IMAGE
  if ($('#dz-addimage')) {
    const st = { pdf: null, img: null };
    
    setupDropzone('addimage', async ([f]) => {
      st.pdf = f;
      $('#picked-addimage').textContent = `Selected PDF: ${f.name} (${fmtBytes(f.size)})`;
      checkAddImageReady();
    });

    setupDropzone('addimage-img', async ([f]) => {
      st.img = f;
      $('#picked-addimage-img').textContent = `Selected Image: ${f.name} (${fmtBytes(f.size)})`;
      checkAddImageReady();
    });

    const checkAddImageReady = () => {
      $('#btn-addimage').disabled = !(st.pdf && st.img);
    };

    $('#pos-addimage').addEventListener('change', (e) => {
      const custom = e.target.value === 'custom';
      $('#lbl-x-addimage').classList.toggle('hidden', !custom);
      $('#lbl-y-addimage').classList.toggle('hidden', !custom);
    });

    $('#btn-addimage').addEventListener('click', async () => {
      const btn = $('#btn-addimage'); btn.disabled = true; hideResult('addimage');
      try {
        setStatus('addimage', 'Loading files…');
        const docBytes = await st.pdf.arrayBuffer();
        const imgBytes = await st.img.arrayBuffer();
        
        setStatus('addimage', 'Embedding image…');
        const out = await loadPdfForEdit(docBytes);
        
        let embeddedImage;
        const isPng = st.img.type === 'image/png' || /\.png$/i.test(st.img.name);
        const isJpg = st.img.type === 'image/jpeg' || /\.jpe?g$/i.test(st.img.name);
        
        if (isPng) {
          embeddedImage = await out.embedPng(imgBytes);
        } else if (isJpg) {
          embeddedImage = await out.embedJpg(imgBytes);
        } else {
          const imgEl = new Image();
          const url = URL.createObjectURL(st.img);
          imgEl.src = url;
          await new Promise((res, rej) => {
            imgEl.onload = res;
            imgEl.onerror = rej;
          });
          URL.revokeObjectURL(url);
          const canvas = document.createElement('canvas');
          canvas.width = imgEl.naturalWidth || imgEl.width;
          canvas.height = imgEl.naturalHeight || imgEl.height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(imgEl, 0, 0);
          
          const pngData = await new Promise(res => canvas.toBlob(b => {
            const r = new FileReader();
            r.onloadend = () => res(r.result);
            r.readAsArrayBuffer(b);
          }, 'image/png'));
          embeddedImage = await out.embedPng(pngData);
        }

        const scale = (+$('#scale-addimage').value || 50) / 100;
        const opacity = +$('#opacity-addimage').value || 1.0;
        const pos = $('#pos-addimage').value;
        const pageRangeStr = $('#range-addimage').value.trim();
        
        const w = embeddedImage.width * scale;
        const h = embeddedImage.height * scale;
        
        const count = out.getPageCount();
        const targets = pageRangeStr ? parseRanges(pageRangeStr, count) : Array.from({ length: count }, (_, i) => i + 1);
        if (!targets) throw new Error('Invalid page range.');

        targets.forEach(pageNum => {
          if (pageNum < 1 || pageNum > count) return;
          const page = out.getPage(pageNum - 1);
          const pageSize = page.getSize();
          
          const angle = page.getRotation().angle || 0;
          const vw = (angle === 90 || angle === 270) ? pageSize.height : pageSize.width;
          const vh = (angle === 90 || angle === 270) ? pageSize.width : pageSize.height;
          
          let Vx = 0, Vy = 0;
          const margin = 20;
          if (pos === 'center') {
            Vx = (vw - w) / 2;
            Vy = (vh - h) / 2;
          } else if (pos === 'top-left') {
            Vx = margin;
            Vy = vh - h - margin;
          } else if (pos === 'top-right') {
            Vx = vw - w - margin;
            Vy = vh - h - margin;
          } else if (pos === 'bottom-left') {
            Vx = margin;
            Vy = margin;
          } else if (pos === 'bottom-right') {
            Vx = vw - w - margin;
            Vy = margin;
          } else if (pos === 'custom') {
            Vx = +$('#x-addimage').value || 0;
            Vy = +$('#y-addimage').value || 0;
          }
          
          const origin = getRotatedOrigin(Vx + w / 2, Vy + h / 2, w, h, page);
          page.drawImage(embeddedImage, { ...origin, width: w, height: h, opacity });
        });

        const bytes = await out.save({ useObjectStreams: true });
        showResult('addimage', bytes, `${baseName(st.pdf.name)}_modified.pdf`, 'application/pdf', 'Image overlayed successfully');
      } catch (err) {
        setStatus('addimage', `❌ ${err.message || err}`, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  }

  // ============================================================ EMBED FILES
  if ($('#dz-embedfile')) {
    const st = { pdf: null, attachments: [] };
    
    setupDropzone('embedfile', async ([f]) => {
      st.pdf = f;
      $('#picked-embedfile').textContent = `Selected PDF: ${f.name} (${fmtBytes(f.size)})`;
      checkEmbedReady();
    });

    setupDropzone('embedfile-att', async (files) => {
      st.attachments.push(...files);
      $('#picked-embedfile-att').textContent = `Selected ${st.attachments.length} attachment(s)`;
      checkEmbedReady();
    });

    const checkEmbedReady = () => {
      $('#btn-embedfile').disabled = !(st.pdf && st.attachments.length > 0);
    };

    $('#btn-embedfile').addEventListener('click', async () => {
      const btn = $('#btn-embedfile'); btn.disabled = true; hideResult('embedfile');
      try {
        setStatus('embedfile', 'Loading PDF…');
        const out = await loadPdfForEdit(await st.pdf.arrayBuffer());
        
        for (let i = 0; i < st.attachments.length; i++) {
          const att = st.attachments[i];
          setStatus('embedfile', `Embedding ${att.name}…`);
          const data = await att.arrayBuffer();
          await out.attach(data, att.name, {
            mimeType: att.type || 'application/octet-stream',
            description: `Embedded file: ${att.name}`
          });
        }
        
        setStatus('embedfile', 'Saving document…');
        const bytes = await out.save({ useObjectStreams: true });
        showResult('embedfile', bytes, `${baseName(st.pdf.name)}_attached.pdf`, 'application/pdf', `${st.attachments.length} attachments embedded`);
      } catch (err) {
        setStatus('embedfile', `❌ ${err.message || err}`, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  }

  // ============================================================ EXTRACT EMBEDDED FILES
  if ($('#dz-extractfiles')) {
    const st = { file: null, attachments: [] };
    
    setupDropzone('extractfiles', async ([f]) => {
      hideResult('extractfiles');
      st.file = f;
      $('#picked-extractfiles').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-extractfiles').disabled = false;
      setStatus('extractfiles', '');
    });

    const downloadBlob = (blob, filename) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    };

    $('#btn-extractfiles').addEventListener('click', async () => {
      const btn = $('#btn-extractfiles'); btn.disabled = true; hideResult('extractfiles');
      try {
        setStatus('extractfiles', 'Scanning PDF structure for attachments…');
        const docBytes = await st.file.arrayBuffer();
        const doc = await PDFDocument.load(docBytes);
        
        const attachments = [];
        const { PDFName, PDFDict, PDFArray, PDFStream } = PDFLib;
        const catalog = doc.catalog;
        
        if (catalog.has(PDFName.of('Names'))) {
          const namesDict = catalog.lookup(PDFName.of('Names'), PDFDict);
          if (namesDict.has(PDFName.of('EmbeddedFiles'))) {
            const embeddedFilesDict = namesDict.lookup(PDFName.of('EmbeddedFiles'), PDFDict);
            
            const processNode = (node) => {
              if (node.has(PDFName.of('Names'))) {
                const namesArray = node.lookup(PDFName.of('Names'), PDFArray);
                for (let idx = 0; idx < namesArray.size(); idx += 2) {
                  const nameStr = namesArray.get(idx).asString();
                  const fileSpec = namesArray.lookup(idx + 1, PDFDict);
                  if (fileSpec.has(PDFName.of('EF'))) {
                    const efDict = fileSpec.lookup(PDFName.of('EF'), PDFDict);
                    const streamKey = efDict.has(PDFName.of('UF')) ? PDFName.of('UF') : (efDict.has(PDFName.of('F')) ? PDFName.of('F') : null);
                    if (streamKey) {
                      const stream = efDict.lookup(streamKey, PDFStream);
                      const content = stream.getContents();
                      attachments.push({ name: nameStr, bytes: content });
                    }
                  }
                }
              }
              if (node.has(PDFName.of('Kids'))) {
                const kids = node.lookup(PDFName.of('Kids'), PDFArray);
                for (let idx = 0; idx < kids.size(); idx++) {
                  processNode(kids.lookup(idx, PDFDict));
                }
              }
            };
            processNode(embeddedFilesDict);
          }
        }

        st.attachments = attachments;
        
        if (attachments.length === 0) {
          setStatus('extractfiles', 'ℹ️ No attachments or embedded files found in this PDF.');
          return;
        }

        const ul = $('#list-extractfiles'); ul.innerHTML = '';
        attachments.forEach((att, idx) => {
          const li = document.createElement('li');
          li.className = 'flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-sm';
          li.innerHTML = `<span class="font-medium truncate">${escapeHtml(att.name)}</span>
            <span class="text-slate-400 whitespace-nowrap">${fmtBytes(att.bytes.length)}</span>
            <button type="button" data-idx="${idx}" class="ml-auto bg-brand-600 hover:bg-brand-700 text-white font-bold px-3 py-1 rounded-lg">Download</button>`;
          ul.appendChild(li);
        });

        ul.addEventListener('click', (e) => {
          const b = e.target.closest('button');
          if (b) {
            const idx = +b.dataset.idx;
            const att = st.attachments[idx];
            downloadBlob(new Blob([att.bytes]), att.name);
          }
        });

        $('div#res-extractfiles').classList.remove('hidden');
        setStatus('extractfiles', `Found ${attachments.length} attachments.`);
      } catch (err) {
        setStatus('extractfiles', `❌ ${err.message || err}`, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    $('#btn-extractfiles-zip').addEventListener('click', async () => {
      if (st.attachments.length === 0) return;
      const zip = new JSZip();
      st.attachments.forEach(att => zip.file(att.name, att.bytes));
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(zipBlob, `${baseName(st.file.name)}_attachments.zip`);
    });
  }

  // ============================================================ XML TO PDF
  if ($('#btn-xml2pdf')) {
    setupDropzone('xml2pdf', async ([f]) => {
      try {
        const text = await f.text();
        $('#code-xml2pdf').value = text;
        setStatus('xml2pdf', 'XML file loaded.');
      } catch (err) {
        setStatus('xml2pdf', `❌ ${err.message || err}`, 'error');
      }
    });

    $('#btn-xml2pdf').addEventListener('click', async () => {
      const btn = $('#btn-xml2pdf'); btn.disabled = true; hideResult('xml2pdf');
      try {
        setStatus('xml2pdf', 'Parsing XML structure…');
        const xmlText = $('#code-xml2pdf').value;
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(xmlText, 'text/xml');
        
        const parseError = xmlDoc.getElementsByTagName('parsererror');
        if (parseError.length) throw new Error('XML parsing error: ' + parseError[0].textContent);

        setStatus('xml2pdf', 'Generating PDF report…');
        const out = await PDFDocument.create();
        out.registerFontkit(fontkit);
        
        const fontReg = await out.embedFont(StandardFonts.Helvetica);
        const fontBold = await out.embedFont(StandardFonts.HelveticaBold);
        
        const orient = $('#orient-xml2pdf').value;
        const margin = +$('#margin-xml2pdf').value || 50;
        const size = orient === 'portrait' ? [595.28, 841.89] : [841.89, 595.28];
        
        let page = out.addPage(size);
        let currY = size[1] - margin;
        const widthLimit = size[0] - margin * 2;

        const checkNewPage = (neededHeight) => {
          if (currY - neededHeight < margin) {
            page = out.addPage(size);
            currY = size[1] - margin;
          }
        };

        const wrapText = (text, fontSize, font, maxWidth) => {
          const words = text.split(/\s+/);
          const lines = [];
          let currentLine = '';
          words.forEach(w => {
            const testLine = currentLine ? `${currentLine} ${w}` : w;
            const wWidth = font.widthOfTextAtSize(testLine, fontSize);
            if (wWidth > maxWidth) {
              if (currentLine) lines.push(currentLine);
              currentLine = w;
            } else {
              currentLine = testLine;
            }
          });
          if (currentLine) lines.push(currentLine);
          return lines;
        };

        const drawParagraph = (text, sizeOpt, fontOpt, spacingOpt) => {
          const lines = wrapText(text, sizeOpt, fontOpt, widthLimit);
          lines.forEach(l => {
            checkNewPage(sizeOpt + spacingOpt);
            page.drawText(l, {
              x: margin,
              y: currY - sizeOpt,
              size: sizeOpt,
              font: fontOpt,
              color: rgb(0.1, 0.1, 0.1)
            });
            currY -= (sizeOpt + spacingOpt);
          });
        };

        const root = xmlDoc.documentElement;
        
        const processNode = (node) => {
          if (node.nodeType !== 1) return;
          const tagName = node.tagName.toLowerCase();
          
          if (tagName === 'title') {
            const text = node.textContent.trim();
            checkNewPage(40);
            const sizeTitle = 24;
            const lines = wrapText(text, sizeTitle, fontBold, widthLimit);
            lines.forEach(l => {
              page.drawText(l, {
                x: margin,
                y: currY - sizeTitle,
                size: sizeTitle,
                font: fontBold,
                color: rgb(0.1, 0.2, 0.5)
              });
              currY -= (sizeTitle + 10);
            });
            currY -= 15;
          }
          else if (tagName === 'section') {
            const title = node.getAttribute('title') || '';
            if (title) {
              checkNewPage(30);
              page.drawText(title, {
                x: margin,
                y: currY - 16,
                size: 16,
                font: fontBold,
                color: rgb(0.2, 0.2, 0.2)
              });
              currY -= 30;
            }
            Array.from(node.childNodes).forEach(processNode);
            currY -= 10;
          }
          else if (tagName === 'paragraph' || tagName === 'p') {
            const text = node.textContent.trim();
            if (text) {
              drawParagraph(text, 10, fontReg, 4);
              currY -= 8;
            }
          }
          else if (tagName === 'table') {
            const rows = node.getElementsByTagName('row');
            if (rows.length > 0) {
              checkNewPage(rows.length * 25 + 10);
              const firstRowCells = rows[0].getElementsByTagName('cell');
              const colCount = firstRowCells.length;
              const colWidth = widthLimit / colCount;
              
              Array.from(rows).forEach(row => {
                const cells = row.getElementsByTagName('cell');
                let maxCellHeight = 20;
                const cellLines = [];
                for (let c = 0; c < colCount; c++) {
                  const cell = cells[c];
                  const cText = cell ? cell.textContent.trim() : '';
                  const isHeader = cell ? (cell.getAttribute('header') === 'true') : false;
                  const font = isHeader ? fontBold : fontReg;
                  const lines = wrapText(cText, 9, font, colWidth - 8);
                  cellLines.push(lines);
                  const h = lines.length * 11 + 8;
                  if (h > maxCellHeight) maxCellHeight = h;
                }
                
                checkNewPage(maxCellHeight);
                
                for (let c = 0; c < colCount; c++) {
                  const cell = cells[c];
                  const isHeader = cell ? (cell.getAttribute('header') === 'true') : false;
                  const x = margin + c * colWidth;
                  
                  page.drawRectangle({
                    x,
                    y: currY - maxCellHeight,
                    width: colWidth,
                    height: maxCellHeight,
                    color: isHeader ? rgb(0.9, 0.9, 0.95) : rgb(0.98, 0.98, 0.98),
                    borderColor: rgb(0.8, 0.8, 0.8),
                    borderWidth: 0.5
                  });
                  
                  const lines = cellLines[c];
                  const font = isHeader ? fontBold : fontReg;
                  lines.forEach((l, lIdx) => {
                    page.drawText(l, {
                      x: x + 4,
                      y: currY - 12 - (lIdx * 11),
                      size: 9,
                      font: font,
                      color: rgb(0.1, 0.1, 0.1)
                    });
                  });
                }
                currY -= maxCellHeight;
              });
              currY -= 15;
            }
          }
          else {
            Array.from(node.childNodes).forEach(processNode);
          }
        };

        Array.from(root.childNodes).forEach(processNode);
        
        const pdfBytes = await out.save({ useObjectStreams: true });
        showResult('xml2pdf', pdfBytes, 'report.pdf', 'application/pdf', 'XML generated report successfully');
      } catch (err) {
        setStatus('xml2pdf', `❌ ${err.message || err}`, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  }

  // ============================================================ PDF INSPECTOR
  if ($('#dz-inspect')) {
    const st = { file: null, metadata: null, overview: null, fonts: null, forms: null };
    
    const tabs = document.getElementById('inspect-tabs');
    if (tabs) {
      tabs.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-tab]');
        if (!btn) return;
        const targetTab = btn.dataset.tab;
        
        tabs.querySelectorAll('button').forEach(b => {
          const isAct = b.dataset.tab === targetTab;
          b.classList.toggle('border-brand-500', isAct);
          b.classList.toggle('text-brand-600', isAct);
          b.classList.toggle('font-bold', isAct);
          b.classList.toggle('border-transparent', !isAct);
          b.classList.toggle('text-slate-500', !isAct);
        });

        $$('.inspect-tab-content').forEach(c => {
          c.classList.toggle('hidden', c.id !== `inspect-content-${targetTab}`);
        });
      });
    }

    setupDropzone('inspect', async ([f]) => {
      hideResult('inspect');
      st.file = f;
      $('#picked-inspect').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-inspect').disabled = false;
      setStatus('inspect', '');
    });

    $('#btn-inspect').addEventListener('click', async () => {
      const btn = $('#btn-inspect'); btn.disabled = true; hideResult('inspect');
      try {
        setStatus('inspect', 'Inspecting PDF document…');
        const buf = await st.file.arrayBuffer();
        
        const pdfjsDoc = await loadPdfJs(buf);
        const metadataObj = await pdfjsDoc.getMetadata();
        
        const fontSet = new Set();
        for (let i = 1; i <= pdfjsDoc.numPages; i++) {
          const page = await pdfjsDoc.getPage(i);
          await page.getOperatorList(); // Ensure operator list is loaded and commonObjs is populated
          const fontList = typeof page.commonObjs.keys === 'function' ? page.commonObjs.keys() : (page.commonObjs.keys || []);
          fontList.forEach(f => {
            if (f.startsWith('g_d')) {
              fontSet.add(f.substring(4));
            } else {
              fontSet.add(f);
            }
          });
        }
        
        const fields = [];
        const formFields = await pdfjsDoc.getFieldObjects();
        if (formFields) {
          Object.keys(formFields).forEach(k => {
            const f = formFields[k];
            fields.push({ name: k, type: f.type, value: f.value || '' });
          });
        }

        const pdfLibDoc = await PDFDocument.load(buf);
        const pages = pdfLibDoc.getPages();
        const pSize = pages[0]?.getSize();
        
        let attachmentCount = 0;
        const catalog = pdfLibDoc.catalog;
        const { PDFName, PDFDict, PDFArray } = PDFLib;
        if (catalog.has(PDFName.of('Names'))) {
          const namesDict = catalog.lookup(PDFName.of('Names'), PDFDict);
          if (namesDict.has(PDFName.of('EmbeddedFiles'))) {
            const embeddedFilesDict = namesDict.lookup(PDFName.of('EmbeddedFiles'), PDFDict);
            const countNodes = (node) => {
              if (node.has(PDFName.of('Names'))) attachmentCount += node.lookup(PDFName.of('Names'), PDFArray).size() / 2;
              if (node.has(PDFName.of('Kids'))) {
                const kids = node.lookup(PDFName.of('Kids'), PDFArray);
                for (let idx = 0; idx < kids.size(); idx++) countNodes(kids.lookup(idx, PDFDict));
              }
            };
            countNodes(embeddedFilesDict);
          }
        }

        const overviewDiv = $('#inspect-content-overview');
        overviewDiv.innerHTML = `
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-4 grid grid-cols-2 gap-4">
            <div><span class="text-slate-500 text-xs uppercase font-semibold">Total Pages</span><div class="text-xl font-bold mt-0.5">${pdfjsDoc.numPages}</div></div>
            <div><span class="text-slate-500 text-xs uppercase font-semibold">Default Dimensions</span><div class="text-xl font-bold mt-0.5">${pSize ? `${Math.round(pSize.width)} x ${Math.round(pSize.height)} pt` : 'Unknown'}</div></div>
            <div><span class="text-slate-500 text-xs uppercase font-semibold">PDF Version</span><div class="text-xl font-bold mt-0.5">${metadataObj?.info?.PDFFormatVersion || 'Unknown'}</div></div>
            <div><span class="text-slate-500 text-xs uppercase font-semibold">Encrypted</span><div class="text-xl font-bold mt-0.5">${pdfLibDoc.isEncrypted ? '🔒 Yes' : '🔓 No'}</div></div>
            <div><span class="text-slate-500 text-xs uppercase font-semibold">Attachments Count</span><div class="text-xl font-bold mt-0.5">${attachmentCount}</div></div>
            <div><span class="text-slate-500 text-xs uppercase font-semibold">Form Fields Count</span><div class="text-xl font-bold mt-0.5">${fields.length}</div></div>
          </div>
        `;

        const metadataDiv = $('#inspect-content-metadata');
        const info = metadataObj?.info || {};
        metadataDiv.innerHTML = `
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col gap-2">
            <div><span class="text-slate-400 text-xs">Title</span><div class="font-medium">${escapeHtml(info.Title || 'None')}</div></div>
            <div><span class="text-slate-400 text-xs">Author</span><div class="font-medium">${escapeHtml(info.Author || 'None')}</div></div>
            <div><span class="text-slate-400 text-xs">Subject</span><div class="font-medium">${escapeHtml(info.Subject || 'None')}</div></div>
            <div><span class="text-slate-400 text-xs">Keywords</span><div class="font-medium">${escapeHtml(info.Keywords || 'None')}</div></div>
            <div><span class="text-slate-400 text-xs">Creator</span><div class="font-medium">${escapeHtml(info.Creator || 'None')}</div></div>
            <div><span class="text-slate-400 text-xs">Producer</span><div class="font-medium">${escapeHtml(info.Producer || 'None')}</div></div>
          </div>
        `;

        const fontsDiv = $('#inspect-content-fonts');
        const fontArr = Array.from(fontSet);
        if (fontArr.length > 0) {
          fontsDiv.innerHTML = `
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col gap-1.5 font-mono text-xs text-slate-800">
              ${fontArr.map(fName => `<div class="flex items-center gap-2"><span>🔤</span><span>${escapeHtml(fName)}</span></div>`).join('')}
            </div>
          `;
        } else {
          fontsDiv.innerHTML = `<div class="text-slate-500 italic p-4 text-xs">No embedded fonts found or identified.</div>`;
        }

        const formsDiv = $('#inspect-content-forms');
        if (fields.length > 0) {
          formsDiv.innerHTML = `
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col gap-2 text-xs">
              ${fields.map(f => `<div class="border-b border-slate-100 pb-1.5 last:border-b-0"><span class="text-slate-400 font-semibold">Name:</span> <span class="font-mono text-brand-700 font-semibold">${escapeHtml(f.name)}</span> &middot; <span class="text-slate-400 font-semibold">Type:</span> <span class="font-medium">${escapeHtml(f.type)}</span></div>`).join('')}
            </div>
          `;
        } else {
          formsDiv.innerHTML = `<div class="text-slate-500 italic p-4 text-xs">No interactive fields found in this PDF.</div>`;
        }

        if (tabs) {
          tabs.querySelector('button[data-tab="overview"]').dispatchEvent(new Event('click'));
        }
        
        $('div#res-inspect').classList.remove('hidden');
        setStatus('inspect', '');
      } catch (err) {
        setStatus('inspect', `❌ ${err.message || err}`, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  }

  // ============================================================ HTML TO PDF
  if ($('#btn-html2pdf')) {
    setupDropzone('html2pdf', async ([f]) => {
      try {
        const text = await f.text();
        $('#code-html2pdf').value = text;
        setStatus('html2pdf', 'HTML file loaded.');
      } catch (err) {
        setStatus('html2pdf', `❌ ${err.message || err}`, 'error');
      }
    });

    $('#btn-html2pdf').addEventListener('click', async () => {
      const btn = $('#btn-html2pdf'); btn.disabled = true; hideResult('html2pdf');
      try {
        setStatus('html2pdf', 'Rendering HTML content…');
        const htmlText = $('#code-html2pdf').value;
        const orient = $('#orient-html2pdf').value;
        const margin = +$('#margin-html2pdf').value || 30;
        
        const width = orient === 'portrait' ? 595.28 : 841.89;
        const height = orient === 'portrait' ? 841.89 : 595.28;
        
        // a hosted font goes inside the picture, so the page looks the same on every device
        const face = async (bold) => {
          const u = new Uint8Array(await siteFontBytes('Sarabun', bold)); let q = '';
          for (let i = 0; i < u.length; i += 32768) q += String.fromCharCode(...u.subarray(i, i + 32768));
          return `@font-face{font-family:"UPM Sarabun";font-weight:${bold ? 700 : 400};src:url(data:font/ttf;base64,${btoa(q)})}`;
        };
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><style>${await face(false)}${await face(true)}</style>
          <foreignObject width="100%" height="100%">
            <div xmlns="http://www.w3.org/1999/xhtml" style="box-sizing:border-box;width:100%;height:100%;padding:${margin}px;background:#ffffff;font-family:'UPM Sarabun',sans-serif;font-size:12px;line-height:1.5;">
              ${htmlText}
            </div>
          </foreignObject>
        </svg>`;
        
        const img = new Image();
        const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        img.src = url;
        
        await new Promise((res, rej) => {
          img.onload = res;
          img.onerror = () => rej(new Error('Failed to render HTML content. Ensure HTML structure is valid and contains no external resources.'));
        });
        
        const canvas = document.createElement('canvas');
        const dpiScale = 2.0;
        canvas.width = Math.ceil(width * dpiScale);
        canvas.height = Math.ceil(height * dpiScale);
        
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(dpiScale, dpiScale);
        ctx.drawImage(img, 0, 0);
        
        setStatus('html2pdf', 'Generating PDF output…');
        const pngBytes = await new Promise(res => canvas.toBlob(blob => {
          const r = new FileReader();
          r.onloadend = () => res(r.result);
          r.readAsArrayBuffer(blob);
        }, 'image/png'));
        
        const out = await PDFDocument.create();
        const embedImg = await out.embedPng(pngBytes);
        const page = out.addPage([width, height]);
        page.drawImage(embedImg, { x: 0, y: 0, width, height });
        
        const pdfBytes = await out.save({ useObjectStreams: true });
        showResult('html2pdf', pdfBytes, 'html_document.pdf', 'application/pdf', 'HTML document converted successfully');
      } catch (err) {
        setStatus('html2pdf', `❌ ${err.message || err}`, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  }

  // ============================================================ IMAGE TOOLS
  // 100% client-side image utilities built on the Canvas API. The only
  // non-core dependency is a HEIC decoder, lazily loaded the first time an
  // .heic/.heif file is opened. Nothing is ever uploaded — every pixel is
  // processed in this browser tab, matching the rest of the suite.
  const HEIC_LIB = 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js';
  const isHeicFile = (f) => /\.(heic|heif)$/i.test(f.name) || /image\/(heic|heif)/i.test(f.type);
  const isImageFile = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(f.name);

  // Decode an image file into a ready HTMLImageElement (HEIC routed through
  // heic2any first, since browsers cannot decode HEIC natively).
  const loadImageEl = async (file) => {
    let blob = file;
    if (isHeicFile(file)) {
      const heic2any = await loadScriptOnce(HEIC_LIB, 'heic2any');
      blob = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.92 });
      if (Array.isArray(blob)) blob = blob[0];
    }
    const url = URL.createObjectURL(blob);
    try {
      return await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Could not read this image — try a standard JPG, PNG, WebP or HEIC file.'));
        img.src = url;
      });
    } finally {
      // The decoded bitmap stays valid after the URL is revoked, so it is safe
      // to release the object URL once the element has loaded.
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    }
  };
  window.appHelpers.loadImageEl = loadImageEl;


  // Draw an image onto a fresh canvas, optionally resized, with an optional flat
  // background (needed when flattening transparency for JPEG, which has no alpha)
  // and an optional source crop rectangle (sx,sy,sw,sh in natural pixels).
  const drawImageCanvas = (img, w, h, bg, sx, sy, sw, sh) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    const ctx = c.getContext('2d');
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    if (sw != null) ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    else ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  };

  const canvasBlob = (canvas, type, quality) =>
    new Promise((resolve, reject) =>
      canvas.toBlob((b) => b ? resolve(b) : reject(new Error('Image export failed — please try again.')), type, quality));

  // Binary-search JPEG/WebP quality to land at or just under a byte target.
  const encodeToTarget = async (canvas, type, targetBytes) => {
    let best = await canvasBlob(canvas, type, 0.92);
    if (best.size <= targetBytes) return best;
    let lo = 0.3, hi = 0.92; best = null;
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2;
      const b = await canvasBlob(canvas, type, mid);
      if (b.size <= targetBytes) { best = b; lo = mid; } else { hi = mid; }
    }
    return best;
  };

  const extFor = (type) => (type === 'image/png' ? '.png' : type === 'image/webp' ? '.webp' : '.jpg');

  // Deliver one or many produced images: a single image downloads directly (with
  // an inline preview); several are bundled into a ZIP.
  const deliverImages = async (tool, items, zipName) => {
    if (!items.length) { setStatus(tool, '❌ Nothing to export.', 'error'); return; }
    let blob, filename, info;
    if (items.length === 1) {
      blob = items[0].blob; filename = items[0].name; info = `${filename} · ${fmtBytes(blob.size)}`;
    } else {
      const zip = new JSZip();
      items.forEach((it) => zip.file(it.name, it.blob));
      blob = await zip.generateAsync({ type: 'blob' });
      filename = zipName; info = `${zipName} · ${items.length} images · ${fmtBytes(blob.size)}`;
    }
    showResult(tool, blob, filename, blob.type, info);
    const host = $(`#preview-result-${tool}`);
    if (host && items.length === 1 && /^image\//.test(blob.type)) {
      const u = URL.createObjectURL(blob);
      host.classList.remove('hidden');
      host.innerHTML = '<div class="text-xs font-semibold text-slate-500 mb-2">👁️ Preview — your result</div>' +
        '<img src="' + u + '" alt="Result preview" style="max-width:100%;max-height:420px;border:1px solid #e2e8f0;border-radius:12px;display:block" />';
      setTimeout(() => URL.revokeObjectURL(u), 120000);
    }
  };

  // ---- Compress JPG / PNG / WebP (quality slider, multi-file) ----
  if ($('#dz-imgcompress')) {
    let files = [];
    const q = $('#q-imgcompress'), qv = $('#qv-imgcompress');
    if (q && qv) { qv.textContent = q.value + '%'; q.addEventListener('input', () => qv.textContent = q.value + '%'); }
    setupDropzone('imgcompress', (fs) => {
      files = fs.filter(isImageFile);
      if (!files.length) { setStatus('imgcompress', '❌ Please choose JPG, PNG or WebP images.', 'error'); return; }
      $('#picked-imgcompress').textContent = files.length === 1 ? `Selected: ${files[0].name} (${fmtBytes(files[0].size)})` : `Selected: ${files.length} images`;
      $('#btn-imgcompress').disabled = false; hideResult('imgcompress'); setStatus('imgcompress', '');
    });
    $('#btn-imgcompress').addEventListener('click', async () => {
      const btn = $('#btn-imgcompress'); btn.disabled = true; hideResult('imgcompress');
      try {
        const quality = Math.min(0.95, Math.max(0.3, (+q.value || 80) / 100));
        const forceJpeg = $('#tojpeg-imgcompress') && $('#tojpeg-imgcompress').checked;
        const out = []; let origTotal = 0;
        for (let i = 0; i < files.length; i++) {
          const f = files[i]; origTotal += f.size;
          setStatus('imgcompress', `Compressing ${i + 1} of ${files.length}…`);
          const img = await loadImageEl(f);
          const isPng = /png$/i.test(f.type) || /\.png$/i.test(f.name);
          const asJpeg = forceJpeg || !isPng;
          const type = asJpeg ? 'image/jpeg' : 'image/png';
          const canvas = drawImageCanvas(img, img.naturalWidth, img.naturalHeight, asJpeg ? '#ffffff' : null);
          const blob = await canvasBlob(canvas, type, asJpeg ? quality : undefined);
          out.push({ blob, name: baseName(f.name) + extFor(type) });
        }
        await deliverImages('imgcompress', out, 'compressed-images.zip');
        const newTotal = out.reduce((s, o) => s + o.blob.size, 0);
        const saved = origTotal > 0 ? Math.max(0, Math.round((1 - newTotal / origTotal) * 100)) : 0;
        setStatus('imgcompress', `✅ Done — about ${saved}% smaller (${fmtBytes(origTotal)} → ${fmtBytes(newTotal)}).`, 'success');
      } catch (err) { setStatus('imgcompress', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = files.length === 0; }
    });
  }

  // ---- Resize image (percent / width / height / exact, multi-file) ----
  if ($('#dz-imgresize')) {
    let files = [];
    setupDropzone('imgresize', (fs) => {
      files = fs.filter(isImageFile);
      if (!files.length) { setStatus('imgresize', '❌ Please choose image files.', 'error'); return; }
      $('#picked-imgresize').textContent = files.length === 1 ? `Selected: ${files[0].name}` : `Selected: ${files.length} images`;
      $('#btn-imgresize').disabled = false; hideResult('imgresize'); setStatus('imgresize', '');
    });
    const syncFields = () => {
      const m = $('#mode-imgresize').value;
      $('#pct-wrap-imgresize').classList.toggle('hidden', m !== 'percent');
      $('#w-wrap-imgresize').classList.toggle('hidden', m === 'percent' || m === 'height');
      $('#h-wrap-imgresize').classList.toggle('hidden', m === 'percent' || m === 'width');
    };
    $('#mode-imgresize').addEventListener('change', syncFields); syncFields();
    $('#btn-imgresize').addEventListener('click', async () => {
      const btn = $('#btn-imgresize'); btn.disabled = true; hideResult('imgresize');
      try {
        const mode = $('#mode-imgresize').value;
        const pct = +$('#pct-imgresize').value, W = +$('#w-imgresize').value, H = +$('#h-imgresize').value;
        const out = [];
        for (let i = 0; i < files.length; i++) {
          const f = files[i]; setStatus('imgresize', `Resizing ${i + 1} of ${files.length}…`);
          const img = await loadImageEl(f);
          const nw = img.naturalWidth, nh = img.naturalHeight;
          let tw, th;
          if (mode === 'percent') { const p = Math.max(1, pct || 50) / 100; tw = nw * p; th = nh * p; }
          else if (mode === 'width') { tw = W || nw; th = nh * (tw / nw); }
          else if (mode === 'height') { th = H || nh; tw = nw * (th / nh); }
          else { tw = W || nw; th = H || nh; }
          const isPng = /png$/i.test(f.type) || /\.png$/i.test(f.name);
          const isWebp = /webp$/i.test(f.type) || /\.webp$/i.test(f.name);
          const type = isPng ? 'image/png' : isWebp ? 'image/webp' : 'image/jpeg';
          const canvas = drawImageCanvas(img, tw, th, type === 'image/jpeg' ? '#ffffff' : null);
          const blob = await canvasBlob(canvas, type, type === 'image/png' ? undefined : 0.92);
          out.push({ blob, name: baseName(f.name) + '_resized' + extFor(type) });
        }
        await deliverImages('imgresize', out, 'resized-images.zip');
      } catch (err) { setStatus('imgresize', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = files.length === 0; }
    });
  }

  // ---- Convert image (PNG / JPG / WebP, multi-file) ----
  if ($('#dz-imgconvert')) {
    let files = [];
    setupDropzone('imgconvert', (fs) => {
      files = fs.filter(isImageFile);
      if (!files.length) { setStatus('imgconvert', '❌ Please choose image files.', 'error'); return; }
      $('#picked-imgconvert').textContent = files.length === 1 ? `Selected: ${files[0].name}` : `Selected: ${files.length} images`;
      $('#btn-imgconvert').disabled = false; hideResult('imgconvert'); setStatus('imgconvert', '');
    });
    $('#btn-imgconvert').addEventListener('click', async () => {
      const btn = $('#btn-imgconvert'); btn.disabled = true; hideResult('imgconvert');
      try {
        const fmt = $('#fmt-imgconvert').value;
        const type = fmt === 'png' ? 'image/png' : fmt === 'webp' ? 'image/webp' : 'image/jpeg';
        const out = [];
        for (let i = 0; i < files.length; i++) {
          const f = files[i]; setStatus('imgconvert', `Converting ${i + 1} of ${files.length}…`);
          const img = await loadImageEl(f);
          const canvas = drawImageCanvas(img, img.naturalWidth, img.naturalHeight, type === 'image/jpeg' ? '#ffffff' : null);
          const blob = await canvasBlob(canvas, type, type === 'image/png' ? undefined : 0.92);
          out.push({ blob, name: baseName(f.name) + extFor(type) });
        }
        await deliverImages('imgconvert', out, 'converted-images.zip');
      } catch (err) { setStatus('imgconvert', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = files.length === 0; }
    });
  }

  // ---- HEIC / HEIF / WebP → JPG (multi-file) ----
  if ($('#dz-heic2jpg')) {
    let files = [];
    setupDropzone('heic2jpg', (fs) => {
      files = fs.filter((f) => isImageFile(f));
      if (!files.length) { setStatus('heic2jpg', '❌ Please choose HEIC, HEIF or WebP images.', 'error'); return; }
      $('#picked-heic2jpg').textContent = files.length === 1 ? `Selected: ${files[0].name}` : `Selected: ${files.length} images`;
      $('#btn-heic2jpg').disabled = false; hideResult('heic2jpg'); setStatus('heic2jpg', '');
    });
    $('#btn-heic2jpg').addEventListener('click', async () => {
      const btn = $('#btn-heic2jpg'); btn.disabled = true; hideResult('heic2jpg');
      try {
        const out = [];
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          setStatus('heic2jpg', isHeicFile(f) ? `Converting ${i + 1} of ${files.length} (decoding HEIC…)` : `Converting ${i + 1} of ${files.length}…`);
          const img = await loadImageEl(f);
          const canvas = drawImageCanvas(img, img.naturalWidth, img.naturalHeight, '#ffffff');
          const blob = await canvasBlob(canvas, 'image/jpeg', 0.92);
          out.push({ blob, name: baseName(f.name) + '.jpg' });
        }
        await deliverImages('heic2jpg', out, 'converted-jpgs.zip');
      } catch (err) { setStatus('heic2jpg', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = files.length === 0; }
    });
  }

  // ---- Compress image to a target file size in KB/MB (single file) ----
  if ($('#dz-imgtargetsize')) {
    let file = null;
    setupDropzone('imgtargetsize', ([f]) => {
      if (!f || !isImageFile(f)) { setStatus('imgtargetsize', '❌ Please choose an image file.', 'error'); return; }
      file = f; $('#picked-imgtargetsize').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-imgtargetsize').disabled = false; hideResult('imgtargetsize'); setStatus('imgtargetsize', '');
    });
    $('#btn-imgtargetsize').addEventListener('click', async () => {
      const btn = $('#btn-imgtargetsize'); btn.disabled = true; hideResult('imgtargetsize');
      try {
        const val = +$('#target-imgtargetsize').value;
        if (!val || val <= 0) { setStatus('imgtargetsize', '❌ Enter a target size greater than 0.', 'error'); btn.disabled = false; return; }
        const targetBytes = $('#unit-imgtargetsize').value === 'mb' ? val * 1024 * 1024 : val * 1024;
        const type = $('#fmt-imgtargetsize').value === 'webp' ? 'image/webp' : 'image/jpeg';
        const img = await loadImageEl(file);
        let scale = 1, blob = null;
        for (let attempt = 0; attempt < 7; attempt++) {
          setStatus('imgtargetsize', `Optimizing… (pass ${attempt + 1})`);
          const canvas = drawImageCanvas(img, img.naturalWidth * scale, img.naturalHeight * scale, '#ffffff');
          const b = await encodeToTarget(canvas, type, targetBytes);
          if (b) { blob = b; if (b.size <= targetBytes) break; }
          if (img.naturalWidth * scale <= 320) break;
          scale *= 0.8;
        }
        if (!blob) blob = await canvasBlob(drawImageCanvas(img, img.naturalWidth, img.naturalHeight, '#ffffff'), type, 0.3);
        await deliverImages('imgtargetsize', [{ blob, name: baseName(file.name) + extFor(type) }], '');
        const within = blob.size <= targetBytes;
        setStatus('imgtargetsize', `${within ? '✅' : '⚠️'} Final size ${fmtBytes(blob.size)} (target ${fmtBytes(targetBytes)})${within ? '' : ' — smallest achievable at readable quality.'}`, within ? 'success' : 'info');
      } catch (err) { setStatus('imgtargetsize', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !file; }
    });
  }

  // ---- Passport / Visa photo (preset dimensions + background + target KB) ----
  if ($('#dz-photoid')) {
    let file = null;
    const PRESETS = {
      'us-visa': { w: 600, h: 600 },
      'schengen': { w: 413, h: 531 },
      'india': { w: 413, h: 413 },
      'china': { w: 390, h: 567 },
      'canada': { w: 590, h: 826 },
    };
    setupDropzone('photoid', ([f]) => {
      if (!f || !isImageFile(f)) { setStatus('photoid', '❌ Please choose a clear head-and-shoulders photo.', 'error'); return; }
      file = f; $('#picked-photoid').textContent = `Selected: ${f.name}`;
      $('#btn-photoid').disabled = false; hideResult('photoid'); setStatus('photoid', '');
    });
    const sync = () => $('#custom-photoid').classList.toggle('hidden', $('#preset-photoid').value !== 'custom');
    $('#preset-photoid').addEventListener('change', sync); sync();
    $('#btn-photoid').addEventListener('click', async () => {
      const btn = $('#btn-photoid'); btn.disabled = true; hideResult('photoid');
      try {
        const key = $('#preset-photoid').value;
        let W, H;
        if (key === 'custom') { W = +$('#cw-photoid').value; H = +$('#ch-photoid').value; if (!W || !H) throw new Error('Enter custom width and height in pixels.'); }
        else { W = PRESETS[key].w; H = PRESETS[key].h; }
        const bg = $('#bg-photoid').value || '#ffffff';
        const img = await loadImageEl(file);
        const nw = img.naturalWidth, nh = img.naturalHeight;
        // "Cover" fit: scale up so the photo fills the target, cropping overflow, centered.
        const s = Math.max(W / nw, H / nh);
        const sw = W / s, sh = H / s, sx = (nw - sw) / 2, sy = (nh - sh) / 2;
        const canvas = drawImageCanvas(img, W, H, bg, sx, sy, sw, sh);
        const tval = +$('#target-photoid').value;
        let blob;
        if (tval > 0) blob = (await encodeToTarget(canvas, 'image/jpeg', tval * 1024)) || (await canvasBlob(canvas, 'image/jpeg', 0.6));
        else blob = await canvasBlob(canvas, 'image/jpeg', 0.92);
        await deliverImages('photoid', [{ blob, name: baseName(file.name) + `_${W}x${H}.jpg` }], '');
        setStatus('photoid', `✅ ${W}×${H}px · ${fmtBytes(blob.size)}${tval > 0 ? ` (target ${tval} KB)` : ''}. Always check your portal's exact rules.`, 'success');
      } catch (err) { setStatus('photoid', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !file; }
    });
  }

  // ---- Crop image (interactive drag-select, single file) ----
  if ($('#dz-imgcrop')) {
    const state = { img: null, file: null, type: 'image/jpeg', sel: null, drag: null };
    const canvas = $('#canvas-imgcrop');
    const ctx = canvas ? canvas.getContext('2d') : null;
    let viewScale = 1;
    const ratio = () => { const v = $('#ratio-imgcrop').value; if (v === 'free') return null; const p = v.split(':').map(Number); return p[0] / p[1]; };
    const clampSel = (s) => {
      s.w = Math.max(10, Math.min(s.w, canvas.width));
      s.h = Math.max(10, Math.min(s.h, canvas.height));
      s.x = Math.max(0, Math.min(s.x, canvas.width - s.w));
      s.y = Math.max(0, Math.min(s.y, canvas.height - s.h));
      return s;
    };
    const redraw = () => {
      if (!state.img || !ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(state.img, 0, 0, canvas.width, canvas.height);
      if (state.sel) {
        ctx.fillStyle = 'rgba(15,23,42,0.45)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const { x, y, w, h } = state.sel;
        ctx.drawImage(state.img, x / viewScale, y / viewScale, w / viewScale, h / viewScale, x, y, w, h);
        ctx.strokeStyle = '#2563EB'; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h);
      }
    };
    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      const cx = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
      const cy = (e.touches ? e.touches[0].clientY : e.clientY) - r.top;
      return { x: cx * (canvas.width / r.width), y: cy * (canvas.height / r.height) };
    };
    const onDown = (e) => { if (!state.img) return; e.preventDefault(); state.drag = pos(e); state.sel = { x: state.drag.x, y: state.drag.y, w: 0, h: 0 }; };
    const onMove = (e) => {
      if (!state.drag) return; e.preventDefault();
      const p = pos(e);
      let w = p.x - state.drag.x, h = p.y - state.drag.y;
      const rr = ratio();
      if (rr) { const aw = Math.abs(w); w = (w < 0 ? -1 : 1) * aw; h = (h < 0 ? -1 : 1) * (aw / rr); }
      state.sel = clampSel({ x: w < 0 ? state.drag.x + w : state.drag.x, y: h < 0 ? state.drag.y + h : state.drag.y, w: Math.abs(w), h: Math.abs(h) });
      redraw();
    };
    const onUp = () => { state.drag = null; };
    if (canvas) {
      canvas.addEventListener('mousedown', onDown);
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      canvas.addEventListener('touchstart', onDown, { passive: false });
      canvas.addEventListener('touchmove', onMove, { passive: false });
      canvas.addEventListener('touchend', onUp);
    }
    $('#ratio-imgcrop').addEventListener('change', () => { if (state.sel) { const rr = ratio(); if (rr) { state.sel.h = state.sel.w / rr; state.sel = clampSel(state.sel); redraw(); } } });
    setupDropzone('imgcrop', async ([f]) => {
      if (!f || !isImageFile(f)) { setStatus('imgcrop', '❌ Please choose an image file.', 'error'); return; }
      try {
        const img = await loadImageEl(f);
        state.img = img; state.file = f; state.sel = null;
        const isPng = /png$/i.test(f.type) || /\.png$/i.test(f.name);
        const isWebp = /webp$/i.test(f.type) || /\.webp$/i.test(f.name);
        state.type = isPng ? 'image/png' : isWebp ? 'image/webp' : 'image/jpeg';
        viewScale = Math.min(1, 460 / img.naturalWidth);
        canvas.width = Math.round(img.naturalWidth * viewScale);
        canvas.height = Math.round(img.naturalHeight * viewScale);
        canvas.style.width = canvas.width + 'px';
        $('#work-imgcrop').classList.remove('hidden');
        redraw();
        $('#picked-imgcrop').textContent = `Selected: ${f.name} (${img.naturalWidth}×${img.naturalHeight}px) — drag on the image to choose the crop area.`;
        $('#btn-imgcrop').disabled = false; hideResult('imgcrop'); setStatus('imgcrop', '');
      } catch (err) { setStatus('imgcrop', `❌ ${err.message || err}`, 'error'); }
    });
    $('#btn-imgcrop').addEventListener('click', async () => {
      const btn = $('#btn-imgcrop'); btn.disabled = true; hideResult('imgcrop');
      try {
        if (!state.sel || state.sel.w < 5 || state.sel.h < 5) throw new Error('Drag a box on the image to choose what to keep.');
        const inv = 1 / viewScale;
        const sx = state.sel.x * inv, sy = state.sel.y * inv, sw = state.sel.w * inv, sh = state.sel.h * inv;
        const out = drawImageCanvas(state.img, sw, sh, state.type === 'image/jpeg' ? '#ffffff' : null, sx, sy, sw, sh);
        const blob = await canvasBlob(out, state.type, state.type === 'image/png' ? undefined : 0.92);
        await deliverImages('imgcrop', [{ blob, name: baseName(state.file.name) + '_cropped' + extFor(state.type) }], '');
        setStatus('imgcrop', `✅ Cropped to ${Math.round(sw)}×${Math.round(sh)}px.`, 'success');
      } catch (err) { setStatus('imgcrop', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !state.img; }
    });
  }

  // ---- Remove image background (lazy in-browser AI model) ----
  if ($('#dz-imgbgremove')) {
    let file = null;
    setupDropzone('imgbgremove', ([f]) => {
      if (!f || !isImageFile(f)) { setStatus('imgbgremove', '❌ Please choose an image file.', 'error'); return; }
      file = f; $('#picked-imgbgremove').textContent = `Selected: ${f.name}`;
      $('#btn-imgbgremove').disabled = false; hideResult('imgbgremove'); setStatus('imgbgremove', '');
    });
    $('#btn-imgbgremove').addEventListener('click', async () => {
      const btn = $('#btn-imgbgremove'); btn.disabled = true; hideResult('imgbgremove');
      try {
        setStatus('imgbgremove', 'Loading the background-removal model… the first run downloads it (tens of MB) and may take a minute. It then runs entirely on your device.');
        const mod = await import('https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.5.8/+esm');
        const removeBackground = mod.removeBackground || (mod.default && mod.default.removeBackground);
        if (typeof removeBackground !== 'function') throw new Error('Background-removal library failed to load.');
        setStatus('imgbgremove', 'Removing background… this runs locally and can take a moment.');
        const out = await removeBackground(file);
        await deliverImages('imgbgremove', [{ blob: out, name: baseName(file.name) + '_no-bg.png' }], '');
        setStatus('imgbgremove', '✅ Background removed — download your transparent PNG below.', 'success');
      } catch (err) { setStatus('imgbgremove', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !file; }
    });
  }

  // ---- Image to text (OCR via Tesseract.js) ----
  if ($('#dz-imgocr')) {
    let file = null;
    const loadTesseract = () => window.Tesseract ? Promise.resolve(window.Tesseract)
      : loadScriptOnce('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js', 'Tesseract');
    setupDropzone('imgocr', ([f]) => {
      if (!f || !isImageFile(f)) { setStatus('imgocr', '❌ Please choose an image file.', 'error'); return; }
      file = f; $('#picked-imgocr').textContent = `Selected: ${f.name}`;
      $('#btn-imgocr').disabled = false; setStatus('imgocr', '');
    });
    $('#btn-imgocr').addEventListener('click', async () => {
      const btn = $('#btn-imgocr'); btn.disabled = true;
      try {
        setStatus('imgocr', 'Loading OCR engine…');
        const Tesseract = await loadTesseract();
        const lang = ($('#lang-imgocr') && $('#lang-imgocr').value) || 'eng';
        const worker = await Tesseract.createWorker(lang, 1, {
          logger: (m) => { if (m.status === 'recognizing text') setStatus('imgocr', `Recognizing text ${Math.round((m.progress || 0) * 100)}%…`); }
        });
        const img = await loadImageEl(file);
        const canvas = drawImageCanvas(img, img.naturalWidth, img.naturalHeight, '#ffffff');
        const { data } = await worker.recognize(canvas);
        await worker.terminate();
        const text = (data.text || '').trim();
        $('#out-imgocr').value = text;
        $('div#res-imgocr').classList.remove('hidden');
        setStatus('imgocr', text ? `✅ Extracted ${text.length} characters.` : 'No readable text found in this image.', text ? 'success' : 'info');
      } catch (err) { setStatus('imgocr', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !file; }
    });
    if ($('#copy-imgocr')) $('#copy-imgocr').addEventListener('click', () => {
      const t = $('#out-imgocr'); if (!t.value) return; t.select();
      try { document.execCommand('copy'); } catch (_) {}
      setStatus('imgocr', '✅ Copied to clipboard.', 'success');
    });
  }

  // ---- Rotate / flip image ----
  if ($('#dz-imgrotate')) {
    let file = null;
    setupDropzone('imgrotate', ([f]) => {
      if (!f || !isImageFile(f)) { setStatus('imgrotate', '❌ Please choose an image file.', 'error'); return; }
      file = f; $('#picked-imgrotate').textContent = `Selected: ${f.name}`;
      $('#btn-imgrotate').disabled = false; hideResult('imgrotate'); setStatus('imgrotate', '');
    });
    $('#btn-imgrotate').addEventListener('click', async () => {
      const btn = $('#btn-imgrotate'); btn.disabled = true; hideResult('imgrotate');
      try {
        const op = $('#op-imgrotate').value;
        const img = await loadImageEl(file);
        const nw = img.naturalWidth, nh = img.naturalHeight;
        const isPng = /png$/i.test(file.type) || /\.png$/i.test(file.name);
        const isWebp = /webp$/i.test(file.type) || /\.webp$/i.test(file.name);
        const type = isPng ? 'image/png' : isWebp ? 'image/webp' : 'image/jpeg';
        const c = document.createElement('canvas');
        const swap = (op === 'r90' || op === 'r270');
        c.width = swap ? nh : nw; c.height = swap ? nw : nh;
        const ctx = c.getContext('2d');
        if (type === 'image/jpeg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); }
        ctx.save();
        if (op === 'r90') { ctx.translate(nh, 0); ctx.rotate(Math.PI / 2); }
        else if (op === 'r180') { ctx.translate(nw, nh); ctx.rotate(Math.PI); }
        else if (op === 'r270') { ctx.translate(0, nw); ctx.rotate(-Math.PI / 2); }
        else if (op === 'fliph') { ctx.translate(nw, 0); ctx.scale(-1, 1); }
        else if (op === 'flipv') { ctx.translate(0, nh); ctx.scale(1, -1); }
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0);
        ctx.restore();
        const blob = await canvasBlob(c, type, type === 'image/png' ? undefined : 0.92);
        await deliverImages('imgrotate', [{ blob, name: baseName(file.name) + '_rotated' + extFor(type) }], '');
      } catch (err) { setStatus('imgrotate', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !file; }
    });
  }

  // ---- Watermark an image (text overlay) ----
  if ($('#dz-imgwatermark')) {
    let file = null;
    setupDropzone('imgwatermark', ([f]) => {
      if (!f || !isImageFile(f)) { setStatus('imgwatermark', '❌ Please choose an image file.', 'error'); return; }
      file = f; $('#picked-imgwatermark').textContent = `Selected: ${f.name}`;
      $('#btn-imgwatermark').disabled = false; hideResult('imgwatermark'); setStatus('imgwatermark', '');
    });
    $('#btn-imgwatermark').addEventListener('click', async () => {
      const btn = $('#btn-imgwatermark'); btn.disabled = true; hideResult('imgwatermark');
      try {
        const text = ($('#text-imgwatermark').value || '').trim() || 'WATERMARK';
        const pos = $('#pos-imgwatermark').value;
        const sizePct = Math.max(2, Math.min(40, +$('#size-imgwatermark').value || 10));
        const opacity = Math.max(0.05, Math.min(1, (+$('#opacity-imgwatermark').value || 35) / 100));
        const color = $('#color-imgwatermark').value || '#ffffff';
        const img = await loadImageEl(file);
        const nw = img.naturalWidth, nh = img.naturalHeight;
        const isPng = /png$/i.test(file.type) || /\.png$/i.test(file.name);
        const isWebp = /webp$/i.test(file.type) || /\.webp$/i.test(file.name);
        const type = isPng ? 'image/png' : isWebp ? 'image/webp' : 'image/jpeg';
        const c = drawImageCanvas(img, nw, nh, type === 'image/jpeg' ? '#ffffff' : null);
        const ctx = c.getContext('2d');
        const fs = Math.max(8, Math.round(nw * sizePct / 100));
        await loadSiteFont('Inter', 'UPM Inter'); // English in Inter, Thai in Sarabun, on every device
        ctx.font = `700 ${fs}px "UPM Inter"`;
        ctx.fillStyle = color; ctx.globalAlpha = opacity;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        if (pos === 'tiled') {
          ctx.translate(nw / 2, nh / 2); ctx.rotate(-Math.PI / 6); ctx.translate(-nw / 2, -nh / 2);
          const stepX = ctx.measureText(text).width + fs * 2, stepY = fs * 3;
          for (let y = -nh; y < nh * 2; y += stepY) for (let x = -nw; x < nw * 2; x += stepX) ctx.fillText(text, x, y);
        } else if (pos === 'br') {
          ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
          ctx.fillText(text, nw - fs * 0.4, nh - fs * 0.4);
        } else {
          ctx.translate(nw / 2, nh / 2); ctx.rotate(-Math.PI / 6);
          ctx.fillText(text, 0, 0);
        }
        ctx.globalAlpha = 1;
        const blob = await canvasBlob(c, type, type === 'image/png' ? undefined : 0.92);
        await deliverImages('imgwatermark', [{ blob, name: baseName(file.name) + '_watermarked' + extFor(type) }], '');
      } catch (err) { setStatus('imgwatermark', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !file; }
    });
  }

  // ---- Circle crop / avatar (transparent PNG) ----
  if ($('#dz-imground')) {
    let file = null;
    setupDropzone('imground', ([f]) => {
      if (!f || !isImageFile(f)) { setStatus('imground', '❌ Please choose an image file.', 'error'); return; }
      file = f; $('#picked-imground').textContent = `Selected: ${f.name}`;
      $('#btn-imground').disabled = false; hideResult('imground'); setStatus('imground', '');
    });
    $('#btn-imground').addEventListener('click', async () => {
      const btn = $('#btn-imground'); btn.disabled = true; hideResult('imground');
      try {
        const img = await loadImageEl(file);
        const nw = img.naturalWidth, nh = img.naturalHeight, side = Math.min(nw, nh);
        const c = document.createElement('canvas'); c.width = side; c.height = side;
        const ctx = c.getContext('2d');
        ctx.beginPath(); ctx.arc(side / 2, side / 2, side / 2, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, (nw - side) / 2, (nh - side) / 2, side, side, 0, 0, side, side);
        const blob = await canvasBlob(c, 'image/png');
        await deliverImages('imground', [{ blob, name: baseName(file.name) + '_circle.png' }], '');
        setStatus('imground', `✅ Circular ${side}×${side}px PNG with transparent corners.`, 'success');
      } catch (err) { setStatus('imground', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !file; }
    });
  }

  // ---- Favicon generator (one image -> all sizes, zipped) ----
  if ($('#dz-faviconmk')) {
    let file = null;
    setupDropzone('faviconmk', ([f]) => {
      if (!f || !isImageFile(f)) { setStatus('faviconmk', '❌ Please choose an image (a square logo works best).', 'error'); return; }
      file = f; $('#picked-faviconmk').textContent = `Selected: ${f.name}`;
      $('#btn-faviconmk').disabled = false; hideResult('faviconmk'); setStatus('faviconmk', '');
    });
    $('#btn-faviconmk').addEventListener('click', async () => {
      const btn = $('#btn-faviconmk'); btn.disabled = true; hideResult('faviconmk');
      try {
        const img = await loadImageEl(file);
        const nw = img.naturalWidth, nh = img.naturalHeight, sq = Math.min(nw, nh);
        const sx = (nw - sq) / 2, sy = (nh - sq) / 2;
        const sizes = [16, 32, 48, 64, 180, 192, 512];
        const items = [];
        for (const s of sizes) {
          const c = drawImageCanvas(img, s, s, null, sx, sy, sq, sq);
          items.push({ blob: await canvasBlob(c, 'image/png'), name: `favicon-${s}x${s}.png` });
        }
        await deliverImages('faviconmk', items, 'favicons.zip');
        setStatus('faviconmk', `✅ ${sizes.length} icon sizes generated (16–512px) — download the ZIP below.`, 'success');
      } catch (err) { setStatus('faviconmk', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !file; }
    });
  }

  // ---- Color palette from an image ----
  if ($('#dz-imgpalette')) {
    let file = null;
    setupDropzone('imgpalette', ([f]) => {
      if (!f || !isImageFile(f)) { setStatus('imgpalette', '❌ Please choose an image file.', 'error'); return; }
      file = f; $('#picked-imgpalette').textContent = `Selected: ${f.name}`;
      $('#btn-imgpalette').disabled = false; setStatus('imgpalette', '');
    });
    $('#btn-imgpalette').addEventListener('click', async () => {
      const btn = $('#btn-imgpalette'); btn.disabled = true;
      try {
        setStatus('imgpalette', 'Analyzing colors…');
        const img = await loadImageEl(file);
        const W = 120, H = Math.max(1, Math.round(120 * img.naturalHeight / Math.max(1, img.naturalWidth)));
        const c = drawImageCanvas(img, W, H, null);
        const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        const map = {};
        for (let i = 0; i < px.length; i += 4) {
          if (px[i + 3] < 128) continue;
          const k = ((px[i] & 0xF0) << 16) | ((px[i + 1] & 0xF0) << 8) | (px[i + 2] & 0xF0);
          map[k] = (map[k] || 0) + 1;
        }
        const top = Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 8);
        if (!top.length) throw new Error('Could not read colors from this image.');
        const hex = (n) => '#' + (n & 0xFFFFFF).toString(16).padStart(6, '0');
        const host = $('#swatches-imgpalette');
        host.innerHTML = top.map(([k]) => {
          const h = hex(+k);
          return `<button type="button" data-hex="${h}" class="btn flex flex-col items-center gap-1 text-xs font-mono" title="Click to copy"><span style="background:${h};width:64px;height:64px;border:1px solid #e2e8f0;border-radius:10px;display:block"></span>${h}</button>`;
        }).join('');
        host.querySelectorAll('[data-hex]').forEach((b) => b.addEventListener('click', () => {
          const h = b.dataset.hex;
          (navigator.clipboard ? navigator.clipboard.writeText(h) : Promise.reject()).then(
            () => setStatus('imgpalette', `✅ Copied ${h}`, 'success'),
            () => setStatus('imgpalette', `Selected ${h}`, 'info'));
        }));
        $('div#res-imgpalette').classList.remove('hidden');
        setStatus('imgpalette', `✅ Top ${top.length} colors — click any swatch to copy its hex.`, 'success');
      } catch (err) { setStatus('imgpalette', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = !file; }
    });
  }

  // ============================================================ PDF LETTERHEAD OVERLAY
  if ($('#dz-letterhead')) {
    const lhState = { pdf: null, template: null };
    setupDropzone('letterhead', ([f]) => {
      lhState.pdf = f;
      $('#picked-letterhead').textContent = `Target PDF: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-letterhead').disabled = !(lhState.pdf && lhState.template);
      hideResult('letterhead'); setStatus('letterhead', '');
    });
    setupDropzone('letterhead-tpl', ([f]) => {
      lhState.template = f;
      $('#picked-letterhead-tpl').textContent = `Template: ${f.name} (${fmtBytes(f.size)})`;
      $('#btn-letterhead').disabled = !(lhState.pdf && lhState.template);
      hideResult('letterhead'); setStatus('letterhead', '');
    });
    $('#btn-letterhead').addEventListener('click', async () => {
      if (!lhState.pdf || !lhState.template) return;
      const btn = $('#btn-letterhead'); btn.disabled = true; hideResult('letterhead');
      try {
        setStatus('letterhead', 'Loading files…');
        const doc = await loadPdfForEdit(await lhState.pdf.arrayBuffer());
        const layer = $('#layer-letterhead')?.value || 'on-top';

        const tplFile = lhState.template;
        const tplBuf = await tplFile.arrayBuffer();
        const isPdf = /\.pdf$/i.test(tplFile.name) || tplFile.type === 'application/pdf';

        let embeddedTemplate;
        if (isPdf) {
          const tplDoc = await loadPdfForEdit(tplBuf);
          embeddedTemplate = await doc.embedPage(tplDoc.getPage(0));
        } else {
          const imgBytes = new Uint8Array(tplBuf);
          if (/\.png$/i.test(tplFile.name) || tplFile.type === 'image/png') {
            embeddedTemplate = await doc.embedPng(imgBytes);
          } else {
            embeddedTemplate = await doc.embedJpg(imgBytes);
          }
        }

        const pages = doc.getPages();
        for (let i = 0; i < pages.length; i++) {
          setStatus('letterhead', `Overlaying page ${i + 1} of ${pages.length}…`);
          const page = pages[i];
          const { width: pw, height: ph } = page.getSize();

          const drawOpts = { x: 0, y: 0, width: pw, height: ph };
          if (isPdf) {
            page.drawPage(embeddedTemplate, drawOpts);
          } else {
            // For images placed on top, use slight transparency so content shows through;
            // for behind, draw at full opacity (content was already rendered over it).
            const opacity = layer === 'on-top' ? 0.15 : 1.0;
            page.drawImage(embeddedTemplate, { ...drawOpts, opacity });
          }
        }

        const bytes = await doc.save({ useObjectStreams: true });
        showResult('letterhead', bytes, `${baseName(lhState.pdf.name)}_letterhead.pdf`, 'application/pdf',
          `${pages.length} page${pages.length > 1 ? 's' : ''} · ${fmtBytes(bytes.length)}`);
      } catch (err) {
        setStatus('letterhead', `❌ ${err?.name === 'PasswordException' ? PW_NEEDED_MSG : err.message || err}`, 'error');
      } finally { btn.disabled = !(lhState.pdf && lhState.template); }
    });
  }

    // Removed pdfgrid tool (moved to src/tools/pdfgrid.js)

  // ---- Merge images into one image (side-by-side / stacked / grid) ----
  // Distinct from JPG-to-PDF and the PDF collage: the output here is a single
  // combined IMAGE file, not a PDF.
  if ($('#dz-imgmerge')) {
    let files = [];
    const refresh = () => {
      $('#picked-imgmerge').textContent = files.length
        ? `${files.length} image${files.length > 1 ? 's' : ''} selected — merged in the order added.`
        : '';
      $('#btn-imgmerge').disabled = files.length < 2;
    };
    setupDropzone('imgmerge', (fs) => {
      const imgs = fs.filter(isImageFile);
      if (!imgs.length) { setStatus('imgmerge', '❌ Please choose JPG, PNG or WebP images.', 'error'); return; }
      files.push(...imgs);
      hideResult('imgmerge'); setStatus('imgmerge', '');
      refresh();
    });
    if ($('#clear-imgmerge')) $('#clear-imgmerge').addEventListener('click', () => {
      files = []; hideResult('imgmerge'); setStatus('imgmerge', 'Cleared — add images again.'); refresh();
    });
    const syncMerge = () => $('#cols-wrap-imgmerge').classList.toggle('hidden', $('#dir-imgmerge').value !== 'grid');
    $('#dir-imgmerge').addEventListener('change', syncMerge); syncMerge();
    $('#btn-imgmerge').addEventListener('click', async () => {
      const btn = $('#btn-imgmerge'); btn.disabled = true; hideResult('imgmerge');
      try {
        if (files.length < 2) throw new Error('Add at least two images to merge.');
        const dir = $('#dir-imgmerge').value;
        const gap = Math.max(0, +$('#gap-imgmerge').value || 0);
        const bg = $('#bg-imgmerge').value || '#ffffff';
        const type = $('#fmt-imgmerge').value === 'png' ? 'image/png' : 'image/jpeg';
        const transparent = type === 'image/png' && $('#transparent-imgmerge') && $('#transparent-imgmerge').checked;
        const imgs = [];
        for (let i = 0; i < files.length; i++) {
          setStatus('imgmerge', `Loading image ${i + 1} of ${files.length}…`);
          imgs.push(await loadImageEl(files[i]));
        }
        // Vertical matches every image to the widest, horizontal to the tallest,
        // grid fits each image inside a uniform centred cell.
        let W = 0, H = 0; const place = [];
        if (dir === 'horizontal') {
          H = Math.max(...imgs.map((i) => i.naturalHeight));
          let x = 0;
          imgs.forEach((im, idx) => {
            const w = im.naturalWidth * (H / im.naturalHeight);
            place.push({ im, x, y: 0, w, h: H });
            x += w + (idx < imgs.length - 1 ? gap : 0);
          });
          W = x;
        } else if (dir === 'vertical') {
          W = Math.max(...imgs.map((i) => i.naturalWidth));
          let y = 0;
          imgs.forEach((im, idx) => {
            const h = im.naturalHeight * (W / im.naturalWidth);
            place.push({ im, x: 0, y, w: W, h });
            y += h + (idx < imgs.length - 1 ? gap : 0);
          });
          H = y;
        } else {
          const cols = Math.max(1, Math.min(10, +$('#cols-imgmerge').value || 2));
          const cw = Math.max(...imgs.map((i) => i.naturalWidth));
          const ch = Math.max(...imgs.map((i) => i.naturalHeight));
          const rows = Math.ceil(imgs.length / cols);
          W = cols * cw + (cols - 1) * gap;
          H = rows * ch + (rows - 1) * gap;
          imgs.forEach((im, idx) => {
            const c = idx % cols, r = Math.floor(idx / cols);
            const s = Math.min(cw / im.naturalWidth, ch / im.naturalHeight);
            const w = im.naturalWidth * s, h = im.naturalHeight * s;
            place.push({ im, x: c * (cw + gap) + (cw - w) / 2, y: r * (ch + gap) + (ch - h) / 2, w, h });
          });
        }
        // Browsers refuse to allocate absurd canvases — fail with a clear message.
        if (W * H > 80000000) throw new Error('The combined image would be too large. Use fewer images, or resize them smaller first.');
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(W)); c.height = Math.max(1, Math.round(H));
        const ctx = c.getContext('2d');
        if (!transparent) { ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height); }
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        setStatus('imgmerge', 'Merging…');
        place.forEach((p) => ctx.drawImage(p.im, p.x, p.y, p.w, p.h));
        const blob = await canvasBlob(c, type, type === 'image/png' ? undefined : 0.92);
        await deliverImages('imgmerge', [{ blob, name: 'merged' + extFor(type) }], '');
        setStatus('imgmerge', `✅ Merged ${imgs.length} images into ${c.width}×${c.height}px.`, 'success');
      } catch (err) { setStatus('imgmerge', `❌ ${err.message || err}`, 'error'); }
      finally { btn.disabled = files.length < 2; }
    });
  }

  // ---- Scan to PDF: phone camera or photos -> deskewed, cleaned, multi-page PDF ----
  // Everything (camera frames included) stays in this tab; nothing is uploaded.
  // Replaced by src/tools/scanner.js (corner editor, shadow removal, OCR). Kept for one
  // release as a fallback: open /scan-to-pdf/?legacy=1 to use the previous version.
  if ($('#dz-scan') && /[?&]legacy=1\b/.test(location.search)) {
    const st = { pages: [], stream: null };
    const MAXDIM = 2000; // cap the working size so the pixel loops stay fast

    const fileToCanvas = async (f) => {
      const img = await loadImageEl(f);
      const s = Math.min(1, MAXDIM / Math.max(img.naturalWidth, img.naturalHeight));
      return drawImageCanvas(img, img.naturalWidth * s, img.naturalHeight * s, null);
    };

    // Perspective-correct a quad (TL,TR,BR,BL, in source pixels) into an upright
    // image, using Heckbert's projective map from the unit square to the quad and
    // inverse-sampling each destination pixel (bilinear).
    const warpQuad = (src, q, outW, outH) => {
      const sd = src.getContext('2d').getImageData(0, 0, src.width, src.height);
      const sp = sd.data, sw = src.width, sh = src.height;
      const out = document.createElement('canvas');
      out.width = Math.max(1, Math.round(outW));
      out.height = Math.max(1, Math.round(outH));
      const octx = out.getContext('2d');
      const od = octx.createImageData(out.width, out.height);
      const op = od.data;
      const x0 = q[0].x, y0 = q[0].y, x1 = q[1].x, y1 = q[1].y;
      const x2 = q[2].x, y2 = q[2].y, x3 = q[3].x, y3 = q[3].y;
      const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
      let a, b, c, d, e, f, g, h;
      if (Math.abs(sx) < 1e-9 && Math.abs(sy) < 1e-9) {
        a = x1 - x0; b = x3 - x0; c = x0;
        d = y1 - y0; e = y3 - y0; f = y0; g = 0; h = 0;
      } else {
        const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
        const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
        g = (sx * dy2 - dx2 * sy) / den;
        h = (dx1 * sy - sx * dy1) / den;
        a = x1 - x0 + g * x1; b = x3 - x0 + h * x3; c = x0;
        d = y1 - y0 + g * y1; e = y3 - y0 + h * y3; f = y0;
      }
      for (let py = 0; py < out.height; py++) {
        const v = (py + 0.5) / out.height;
        for (let px = 0; px < out.width; px++) {
          const u = (px + 0.5) / out.width;
          const w = g * u + h * v + 1;
          const X = (a * u + b * v + c) / w, Y = (d * u + e * v + f) / w;
          const o = (py * out.width + px) * 4;
          if (X < 0 || Y < 0 || X > sw - 1 || Y > sh - 1) { op[o] = op[o + 1] = op[o + 2] = 255; op[o + 3] = 255; continue; }
          const ix = X | 0, iy = Y | 0, fx = X - ix, fy = Y - iy;
          const ix2 = Math.min(ix + 1, sw - 1), iy2 = Math.min(iy + 1, sh - 1);
          const i00 = (iy * sw + ix) * 4, i10 = (iy * sw + ix2) * 4;
          const i01 = (iy2 * sw + ix) * 4, i11 = (iy2 * sw + ix2) * 4;
          for (let k = 0; k < 3; k++) {
            const top = sp[i00 + k] + (sp[i10 + k] - sp[i00 + k]) * fx;
            const bot = sp[i01 + k] + (sp[i11 + k] - sp[i01 + k]) * fx;
            op[o + k] = top + (bot - top) * fy;
          }
          op[o + 3] = 255;
        }
      }
      octx.putImageData(od, 0, 0);
      return out;
    };

    // Rough auto-crop: a page is normally brighter than the surface under it, so
    // Otsu-threshold a small copy and take the bright region's bounding box. If the
    // result looks implausible we keep the whole frame rather than cropping wrongly.
    const autoCorners = (cv) => {
      const full = [{ x: 0, y: 0 }, { x: cv.width, y: 0 }, { x: cv.width, y: cv.height }, { x: 0, y: cv.height }];
      const W = 240, H = Math.max(1, Math.round(cv.height * W / cv.width));
      const small = drawImageCanvas(cv, W, H, null);
      const d = small.getContext('2d').getImageData(0, 0, W, H).data;
      const g = new Uint8Array(W * H), hist = new Array(256).fill(0);
      for (let i = 0, j = 0; i < d.length; i += 4, j++) {
        const v = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0;
        g[j] = v; hist[v]++;
      }
      let total = 0; for (let i = 0; i < 256; i++) total += i * hist[i];
      let sumB = 0, wB = 0, best = -1, thr = 128;
      for (let i = 0; i < 256; i++) {
        wB += hist[i]; if (!wB) continue;
        const wF = W * H - wB; if (!wF) break;
        sumB += i * hist[i];
        const mB = sumB / wB, mF = (total - sumB) / wF;
        const between = wB * wF * (mB - mF) * (mB - mF);
        if (between > best) { best = between; thr = i; }
      }
      // Corner extraction, not a bounding box: for a convex page the extremes of
      // (x+y) and (x-y) land on the four corners, which is what lets us actually
      // deskew the perspective instead of merely cropping a tilted page.
      let tl = null, br = null, tr = null, bl = null;
      let sMin = 1e9, sMax = -1e9, dMin = 1e9, dMax = -1e9, count = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (g[y * W + x] <= thr) continue;
        count++;
        const sum = x + y, dif = x - y;
        if (sum < sMin) { sMin = sum; tl = { x, y }; }
        if (sum > sMax) { sMax = sum; br = { x, y }; }
        if (dif > dMax) { dMax = dif; tr = { x, y }; }
        if (dif < dMin) { dMin = dif; bl = { x, y }; }
      }
      if (!tl || !tr || !br || !bl) return full;
      const frac = count / (W * H);
      if (frac > 0.97 || frac < 0.12) return full; // implausible -> keep the frame
      // Reject a degenerate quad (any edge too short to be a page).
      const edge = (p1, p2) => Math.hypot(p1.x - p2.x, p1.y - p2.y);
      const minEdge = Math.min(edge(tl, tr), edge(tr, br), edge(br, bl), edge(bl, tl));
      if (minEdge < Math.min(W, H) * 0.15) return full;
      const kx = cv.width / W, ky = cv.height / H;
      return [tl, tr, br, bl].map((pt) => ({ x: pt.x * kx, y: pt.y * ky }));
    };

    // 'bw' uses an adaptive (local-mean) threshold via an integral image, which is
    // what gives the crisp flatbed-scanner look on an unevenly lit phone photo.
    const enhanceCanvas = (cv, mode) => {
      if (mode === 'color') return cv;
      const ctx = cv.getContext('2d');
      const im = ctx.getImageData(0, 0, cv.width, cv.height), p = im.data;
      const w = cv.width, hh = cv.height;
      const gray = new Float32Array(w * hh);
      for (let i = 0, j = 0; i < p.length; i += 4, j++) gray[j] = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
      if (mode === 'gray') {
        for (let i = 0, j = 0; i < p.length; i += 4, j++) { const v = gray[j]; p[i] = p[i + 1] = p[i + 2] = v; }
      } else {
        const ii = new Float64Array((w + 1) * (hh + 1));
        for (let y = 0; y < hh; y++) {
          let rs = 0;
          for (let x = 0; x < w; x++) { rs += gray[y * w + x]; ii[(y + 1) * (w + 1) + x + 1] = ii[y * (w + 1) + x + 1] + rs; }
        }
        const r = Math.max(8, Math.round(Math.min(w, hh) / 40));
        for (let y = 0; y < hh; y++) {
          const y0 = Math.max(0, y - r), y1 = Math.min(hh - 1, y + r);
          for (let x = 0; x < w; x++) {
            const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
            const cnt = (x1 - x0 + 1) * (y1 - y0 + 1);
            const s = ii[(y1 + 1) * (w + 1) + x1 + 1] - ii[y0 * (w + 1) + x1 + 1]
                    - ii[(y1 + 1) * (w + 1) + x0] + ii[y0 * (w + 1) + x0];
            const idx = (y * w + x) * 4;
            const val = gray[y * w + x] > (s / cnt) * 0.92 ? 255 : 0;
            p[idx] = p[idx + 1] = p[idx + 2] = val;
          }
        }
      }
      ctx.putImageData(im, 0, 0);
      return cv;
    };

    const rotateCanvas = (cv, deg) => {
      const d = ((deg % 360) + 360) % 360;
      if (!d) return cv;
      const swap = d === 90 || d === 270;
      const out = document.createElement('canvas');
      out.width = swap ? cv.height : cv.width;
      out.height = swap ? cv.width : cv.height;
      const c = out.getContext('2d');
      c.translate(out.width / 2, out.height / 2);
      c.rotate(d * Math.PI / 180);
      c.drawImage(cv, -cv.width / 2, -cv.height / 2);
      return out;
    };

    // Build the finished page image (crop -> rotate -> clean).
    const renderPage = (pg) => {
      let cv = pg.canvas;
      if ($('#auto-scan').checked) {
        const q = autoCorners(cv);
        const wTop = Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y);
        const wBot = Math.hypot(q[2].x - q[3].x, q[2].y - q[3].y);
        const hL = Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y);
        const hR = Math.hypot(q[2].x - q[1].x, q[2].y - q[1].y);
        cv = warpQuad(cv, q, Math.max(wTop, wBot), Math.max(hL, hR));
      }
      cv = rotateCanvas(cv, pg.rot);
      return enhanceCanvas(cv, $('#enh-scan').value);
    };

    const renderList = () => {
      const wrap = $('#pages-scan');
      wrap.innerHTML = '';
      st.pages.forEach((pg, i) => {
        const li = document.createElement('div');
        li.className = 'flex items-center gap-3 bg-slate-50 border border-slate-200 rounded-xl p-2';
        const th = document.createElement('canvas');
        const s = 64 / Math.max(pg.canvas.width, pg.canvas.height);
        th.width = Math.max(1, pg.canvas.width * s); th.height = Math.max(1, pg.canvas.height * s);
        th.getContext('2d').drawImage(pg.canvas, 0, 0, th.width, th.height);
        th.className = 'border border-slate-300 rounded';
        li.appendChild(th);
        const label = document.createElement('span');
        label.className = 'text-sm font-medium';
        label.textContent = `Page ${i + 1}`;
        li.appendChild(label);
        const btns = document.createElement('span');
        btns.className = 'ml-auto flex gap-1';
        btns.innerHTML = `<button data-act="up" data-i="${i}" class="border border-slate-300 rounded-lg px-2.5 py-0.5 hover:bg-white" title="Move up">&uarr;</button>
          <button data-act="down" data-i="${i}" class="border border-slate-300 rounded-lg px-2.5 py-0.5 hover:bg-white" title="Move down">&darr;</button>
          <button data-act="rot" data-i="${i}" class="border border-slate-300 rounded-lg px-2.5 py-0.5 hover:bg-white" title="Rotate">&#8635;</button>
          <button data-act="rm" data-i="${i}" class="border border-red-200 text-red-700 rounded-lg px-2.5 py-0.5 hover:bg-red-50" title="Remove">&times;</button>`;
        li.appendChild(btns);
        wrap.appendChild(li);
      });
      $('#btn-scan').disabled = st.pages.length === 0;
      $('#count-scan').textContent = st.pages.length ? `${st.pages.length} page${st.pages.length > 1 ? 's' : ''} ready` : '';
    };

    $('#pages-scan').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      const i = +b.dataset.i, act = b.dataset.act;
      if (act === 'rm') st.pages.splice(i, 1);
      if (act === 'rot') st.pages[i].rot = (st.pages[i].rot + 90) % 360;
      if (act === 'up' && i > 0) { const t = st.pages[i - 1]; st.pages[i - 1] = st.pages[i]; st.pages[i] = t; }
      if (act === 'down' && i < st.pages.length - 1) { const t = st.pages[i + 1]; st.pages[i + 1] = st.pages[i]; st.pages[i] = t; }
      hideResult('scan');
      renderList();
    });

    const addFiles = async (files) => {
      const imgs = files.filter(isImageFile);
      if (!imgs.length) { setStatus('scan', '❌ Please choose photos (JPG, PNG or HEIC).', 'error'); return; }
      for (let i = 0; i < imgs.length; i++) {
        setStatus('scan', `Reading photo ${i + 1} of ${imgs.length}…`);
        st.pages.push({ canvas: await fileToCanvas(imgs[i]), rot: 0 });
      }
      setStatus('scan', '');
      hideResult('scan');
      renderList();
    };
    setupDropzone('scan', addFiles);

    // ---- camera capture (optional; falls back to the dropzone when unavailable) ----
    const camWrap = $('#camwrap-scan'), video = $('#video-scan');
    const stopCam = () => {
      if (st.stream) { st.stream.getTracks().forEach((t) => t.stop()); st.stream = null; }
      camWrap.classList.add('hidden');
    };
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) {
      $('#cam-scan').disabled = true;
      $('#cam-scan').title = 'This browser has no camera access';
    }
    $('#cam-scan').addEventListener('click', async () => {
      try {
        setStatus('scan', 'Starting camera…');
        st.stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        video.srcObject = st.stream;
        await video.play();
        camWrap.classList.remove('hidden');
        setStatus('scan', 'Camera ready — line up the page and tap Capture.');
      } catch (err) {
        stopCam();
        setStatus('scan', `❌ Could not open the camera (${err.name || err.message}). You can still add photos from your device below.`, 'error');
      }
    });
    $('#shoot-scan').addEventListener('click', () => {
      if (!st.stream) return;
      const vw = video.videoWidth, vh = video.videoHeight;
      if (!vw || !vh) { setStatus('scan', 'Camera is still warming up — try again in a second.', 'info'); return; }
      const s = Math.min(1, MAXDIM / Math.max(vw, vh));
      const cv = document.createElement('canvas');
      cv.width = Math.round(vw * s); cv.height = Math.round(vh * s);
      cv.getContext('2d').drawImage(video, 0, 0, cv.width, cv.height);
      st.pages.push({ canvas: cv, rot: 0 });
      hideResult('scan');
      renderList();
      setStatus('scan', `Captured page ${st.pages.length}. Capture more, or create the PDF below.`, 'success');
    });
    $('#stopcam-scan').addEventListener('click', () => { stopCam(); setStatus('scan', ''); });
    window.addEventListener('pagehide', stopCam);

    $('#btn-scan').addEventListener('click', async () => {
      const btn = $('#btn-scan'); btn.disabled = true; hideResult('scan');
      try {
        if (!st.pages.length) throw new Error('Add at least one photo or capture a page first.');
        const doc = await PDFDocument.create();
        const A4 = [595.28, 841.89];
        const fit = $('#size-scan').value === 'fit';
        for (let i = 0; i < st.pages.length; i++) {
          setStatus('scan', `Processing page ${i + 1} of ${st.pages.length}…`);
          const cv = renderPage(st.pages[i]);
          const jpg = await doc.embedJpg(await canvasToJpeg(cv, 0.85));
          if (fit) {
            doc.addPage([jpg.width, jpg.height]).drawImage(jpg, { x: 0, y: 0, width: jpg.width, height: jpg.height });
          } else {
            const page = doc.addPage(A4);
            const k = Math.min(A4[0] / jpg.width, A4[1] / jpg.height);
            const w = jpg.width * k, h = jpg.height * k;
            page.drawImage(jpg, { x: (A4[0] - w) / 2, y: (A4[1] - h) / 2, width: w, height: h });
          }
        }
        const bytes = await doc.save({ useObjectStreams: true });
        showResult('scan', bytes, 'scan.pdf', 'application/pdf',
          `scan.pdf · ${st.pages.length} page${st.pages.length > 1 ? 's' : ''} · ${fmtBytes(bytes.length)}`);
      } catch (err) {
        setStatus('scan', `❌ ${err.message || err}`, 'error');
      } finally {
        btn.disabled = st.pages.length === 0;
      }
    });
  }

  // ---------------------------------------------- presets + tool chaining
  // Both are deliberately GENERIC: they read and write the standard panel markup
  // (#panel-KEY, #file-KEY, #res-KEY) rather than touching any tool module, so
  // every existing tool gains them without being modified.

  // Base href for cross-tool links. Derived from the header logo link so it works
  // at the site root in production and under a sub-path in local preview.
  const baseHref = () => {
    const a = document.querySelector('header a[href]');
    const h = a && a.getAttribute('href');
    let base = h && /\.\.\/$|^\.\/$|^\/$/.test(h) ? h : '../';
    // Localised pages live one level deeper (/th/<slug>/). Chain to the English
    // tools, which always exist, rather than guessing at a translated page.
    const lang = document.documentElement.getAttribute('lang') || 'en';
    if (lang !== 'en') base += '../';
    return base;
  };

  const CHAIN_PDF = [
    { key: 'compress', url: 'compress-pdf', label: 'Compress' },
    { key: 'ocr', url: 'ocr-pdf', label: 'OCR text' },
    { key: 'watermark', url: 'watermark-pdf', label: 'Watermark' },
    { key: 'sign', url: 'sign-pdf', label: 'Sign' },
  ];
  const CHAIN_IMG = [
    { key: 'imgcompress', url: 'compress-image', label: 'Compress' },
    { key: 'imgresize', url: 'resize-image', label: 'Resize' },
    { key: 'img2pdf', url: 'jpg-to-pdf', label: 'To PDF' },
  ];

  // A produced file is handed to the next tool through IndexedDB: blob URLs die
  // with the page, so the bytes have to outlive the navigation.
  const idbReq = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const idbOpen = () => new Promise((res, rej) => {
    const r = indexedDB.open('upmypdf', 1);
    r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains('handoff')) db.createObjectStore('handoff'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const handoffPut = async (rec) => {
    const db = await idbOpen();
    const t = db.transaction('handoff', 'readwrite');
    t.objectStore('handoff').put(rec, 'pending');
    return new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); });
  };
  const handoffTake = async () => {
    const db = await idbOpen();
    const v = await idbReq(db.transaction('handoff', 'readonly').objectStore('handoff').get('pending'));
    const t = db.transaction('handoff', 'readwrite');
    t.objectStore('handoff').delete('pending');
    await new Promise((res) => { t.oncomplete = res; t.onerror = res; });
    return v || null;
  };

  // Offer "keep going" buttons on a finished result, so the output can move
  // straight into the next tool without a download/re-upload round trip.
  function chainButtons(tool) {
    try {
      const res = document.getElementById(`res-${tool}`);
      const r = results[tool];
      if (!res || !r || !r.blob || res.querySelector('.chain-row')) return;
      if (!('indexedDB' in window)) return;
      const type = r.blob.type || '';
      const list = (type === 'application/pdf' ? CHAIN_PDF : /^image\//.test(type) ? CHAIN_IMG : [])
        .filter((t) => !location.pathname.includes('/' + t.url + '/'));
      // the studios: open the result there through the shared shelf (kept in this browser)
      const sh = window.upmypdfShelf;
      const studios = !sh ? [] : type === 'application/pdf' ? [['pdf', 'Open in PDF Studio'], ['batch', 'Batch']]
        : /^image\//.test(type) ? [['photo', 'Open in Photo Studio'], ['batch', 'Batch']] : [];
      const here = (k) => location.pathname.includes('/' + sh.STUDIOS[k].url);
      const studioList = studios.filter(([k]) => !here(k));
      if (!list.length && !studioList.length) return;
      const row = document.createElement('div');
      row.className = 'chain-row mt-4 flex flex-wrap items-center gap-2 text-sm';
      const cap = document.createElement('span');
      cap.className = 'text-slate-500 font-medium';
      cap.textContent = 'Keep going:';
      row.appendChild(cap);
      list.slice(0, 4).forEach((t) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn border border-brand-600 text-brand-700 rounded-lg px-3 py-1.5 font-semibold hover:bg-brand-50';
        b.textContent = t.label + ' →';
        b.addEventListener('click', async () => {
          const original = b.textContent;
          try {
            b.disabled = true; b.textContent = 'Sending…';
            const buf = await r.blob.arrayBuffer();
            await handoffPut({ name: r.filename, type: r.blob.type, buf, target: t.key });
            location.href = baseHref() + t.url + '/';
          } catch (e) {
            b.disabled = false; b.textContent = original;
            setStatus(tool, `❌ Could not pass the file on: ${e.message || e}`, 'error');
          }
        });
        row.appendChild(b);
      });
      studioList.forEach(([k, label]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.studio = k;
        b.className = 'btn border border-slate-300 text-slate-800 rounded-lg px-3 py-1.5 font-semibold hover:bg-slate-100';
        b.textContent = label + ' →';
        b.addEventListener('click', async () => {
          const original = b.textContent;
          try {
            b.disabled = true; b.textContent = 'Opening…';
            await sh.openInStudio(k, new File([r.blob], r.filename || 'file', { type: r.blob.type }), { source: tool });
          } catch (e) {
            b.disabled = false; b.textContent = original;
            setStatus(tool, `❌ ${e.message || e}`, 'error');
          }
        });
        row.appendChild(b);
      });
      res.appendChild(row);
    } catch (_) {}
  }

  // Home page start cards: a file dropped (or chosen) on a card opens straight in the PDF
  // Editor / Image Workspace. The bytes travel through IndexedDB - nothing is uploaded.
  $$('[data-handoff]').forEach((box) => {
    const input = box.querySelector('input[type=file]');
    const go = async (file) => {
      if (!file) return;
      box.classList.add('opacity-70', 'pointer-events-none');
      try {
        if ('indexedDB' in window) await handoffPut({ name: file.name, type: file.type, buf: box.dataset.handoff === 'studio' && file.size > 2e8 ? file : await file.arrayBuffer(), target: box.dataset.handoff });
      } catch (_) { /* open the tool empty; the person can choose the file there */ }
      location.href = box.dataset.url;
    };
    if (input) input.addEventListener('change', () => go(input.files[0]));
    box.addEventListener('dragover', (e) => { e.preventDefault(); box.classList.add('bg-white/10'); });
    box.addEventListener('dragleave', () => box.classList.remove('bg-white/10'));
    box.addEventListener('drop', (e) => { e.preventDefault(); box.classList.remove('bg-white/10'); go(e.dataTransfer.files[0]); });
  });

  // On load, if a file was handed over, drop it straight into this tool.
  (async () => {
    try {
      if (!('indexedDB' in window)) return;
      const rec = await handoffTake();
      if (!rec || !rec.target) return;
      const input = document.getElementById(rec.target === 'pdfeditor' ? 'pe-file' : `file-${rec.target}`);
      if (!input) return; // not this page's tool - the record is simply discarded
      const file = new File([rec.buf], rec.name || 'file', { type: rec.type || '' });
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      setStatus(rec.target, `✅ Opened ${rec.name} — nothing was uploaded.`, 'success');
    } catch (_) {}
  })();

  // ---- saved presets, for every tool panel ----
  // Serialises the panel's own inputs (never file or password inputs) to localStorage, so
  // recurring jobs - a company watermark, a passport size, a target file size -
  // are one click instead of retyping.
  (() => {
    const KEY = 'upmypdf_presets';
    const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (_) { return {}; } };
    const write = (o) => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (_) {} };
    const fieldsOf = (panel) => [...panel.querySelectorAll('input,select,textarea')]
      .filter((el) => el.id && el.type !== 'file' && el.type !== 'hidden' && el.type !== 'password'); // never persist passwords

    $$('.panel[id^="panel-"]').forEach((panel) => {
      const tool = panel.id.replace('panel-', '');
      const fields = fieldsOf(panel);
      if (fields.length < 2) return; // nothing worth saving
      const bar = document.createElement('div');
      bar.className = 'preset-bar mt-4 flex flex-wrap items-center gap-2 text-sm';
      bar.innerHTML =
        '<span class="text-slate-500 font-medium">Presets:</span>' +
        `<select id="preset-sel-${tool}" class="border border-slate-300 rounded-lg px-2 py-1 bg-white text-sm"><option value="">(none saved)</option></select>` +
        `<button type="button" id="preset-save-${tool}" class="btn border border-slate-300 rounded-lg px-3 py-1 font-semibold hover:bg-slate-100">Save current</button>` +
        `<button type="button" id="preset-del-${tool}" class="btn border border-slate-300 rounded-lg px-3 py-1 hover:bg-slate-100">Delete</button>`;
      const header = panel.querySelector(':scope > div.flex.items-center.gap-3');
      if (header) header.insertAdjacentElement('afterend', bar); else panel.prepend(bar);

      const sel = bar.querySelector(`#preset-sel-${tool}`);
      const refresh = () => {
        const all = read()[tool] || {};
        const names = Object.keys(all);
        sel.innerHTML = names.length
          ? '<option value="">Choose a preset…</option>' + names.map((n) => `<option>${escapeHtml(n)}</option>`).join('')
          : '<option value="">(none saved)</option>';
      };
      refresh();

      sel.addEventListener('change', () => {
        const data = (read()[tool] || {})[sel.value];
        if (!data) return;
        fieldsOf(panel).forEach((el) => {
          if (!(el.id in data)) return;
          if (el.type === 'checkbox' || el.type === 'radio') el.checked = !!data[el.id];
          else el.value = data[el.id];
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        });
        setStatus(tool, `✅ Loaded preset "${sel.value}".`, 'success');
      });

      bar.querySelector(`#preset-save-${tool}`).addEventListener('click', () => {
        const name = (prompt('Name this preset', sel.value || 'My settings') || '').trim();
        if (!name) return;
        const snap = {};
        fieldsOf(panel).forEach((el) => { snap[el.id] = (el.type === 'checkbox' || el.type === 'radio') ? el.checked : el.value; });
        const all = read();
        all[tool] = all[tool] || {};
        all[tool][name] = snap;
        write(all);
        refresh();
        sel.value = name;
        setStatus(tool, `✅ Saved preset "${name}" on this device.`, 'success');
      });

      bar.querySelector(`#preset-del-${tool}`).addEventListener('click', () => {
        const all = read();
        if (!sel.value || !all[tool] || !all[tool][sel.value]) return;
        const gone = sel.value;
        delete all[tool][gone];
        write(all);
        refresh();
        setStatus(tool, `Deleted preset "${gone}".`);
      });
    });
  })();

  // ------------------------------------------------------ recently used tools
  // On hub pages, surface the tools this visitor used most recently (stored
  // locally on their device) for faster repeat access.
  (() => {
    const cards = document.querySelectorAll('.toolcard');
    if (!cards.length) return;
    let list = [];
    try { list = JSON.parse(localStorage.getItem('upmypdf_recent') || '[]'); } catch (_) {}
    list = list.filter((r) => r && r.url && r.name);
    if (!list.length) return;
    const firstGrid = cards[0].parentElement;
    const anchor = (firstGrid.previousElementSibling && firstGrid.previousElementSibling.tagName === 'H2') ? firstGrid.previousElementSibling : firstGrid;
    const wrap = document.createElement('div');
    wrap.className = 'mb-8';
    wrap.innerHTML = '<h2 class="text-xs font-bold uppercase tracking-widest text-slate-400 mb-3">🕑 Recently used</h2>'
      + '<div class="flex flex-wrap gap-2">'
      + list.map((r) => `<a href="${r.url}" class="text-sm border border-slate-200 rounded-xl px-3.5 py-2 hover:bg-slate-100 font-medium text-slate-700">${(r.name || '').replace(/[<>&]/g, '')}</a>`).join('')
      + '</div>';
    anchor.parentElement.insertBefore(wrap, anchor);
  })();

  // ------------------------------------------------------ homepage tool search
  // Live-filter the tool grid on hub pages so the growing catalogue stays
  // browsable. Hides category headings whose tools are all filtered out.
  (() => {
    const cards = [...document.querySelectorAll('.toolcard')];
    if (cards.length <= 8) return;
    let input = document.getElementById('search-tools');
    let empty = document.getElementById('search-empty');
    const clearBtn = document.getElementById('search-clear');
    // Hub pages without a static search box (e.g. locale homepages): inject one.
    if (!input) {
      const firstGrid = cards[0].parentElement;
      const anchor = (firstGrid.previousElementSibling && firstGrid.previousElementSibling.tagName === 'H2') ? firstGrid.previousElementSibling : firstGrid;
      const box = document.createElement('div');
      box.className = 'max-w-2xl mx-auto relative mb-8';
      box.innerHTML = '<span class="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-lg">🔍</span>'
        + '<input type="search" id="search-tools" autocomplete="off" style="padding-left:2.9rem;font-size:1.05rem" class="w-full py-4 bg-white border border-slate-300 rounded-2xl shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500 text-slate-900" />';
      anchor.parentElement.insertBefore(box, anchor);
      input = box.querySelector('#search-tools');
    }
    if (!empty) {
      empty = document.createElement('p');
      empty.id = 'search-empty';
      empty.className = 'hidden mt-4 text-slate-500';
      (input.closest('div') || input).insertAdjacentElement('afterend', empty);
    }
    input.setAttribute('placeholder', `Search ${cards.length} PDF tools — merge, compress, sign, convert…`);
    const grids = [...new Set(cards.map((c) => c.parentElement))];
    const apply = () => {
      const raw = input.value.trim();
      const q = raw.toLowerCase();
      let anyVisible = false;
      cards.forEach((c) => { const hit = !q || c.textContent.toLowerCase().includes(q); c.style.display = hit ? '' : 'none'; if (hit) anyVisible = true; });
      grids.forEach((g) => {
        const vis = [...g.querySelectorAll('.toolcard')].some((c) => c.style.display !== 'none');
        g.style.display = vis ? '' : 'none';
        const h = g.previousElementSibling;
        if (h && h.tagName === 'H2') h.style.display = vis ? '' : 'none';
      });
      if (clearBtn) clearBtn.classList.toggle('hidden', !raw);
      const noHits = !!raw && !anyVisible;
      empty.classList.toggle('hidden', !noHits);
      if (noHits) empty.textContent = `No tools match “${raw}”. Try “merge”, “compress”, or “convert”.`;
    };
    input.addEventListener('input', apply);
    if (clearBtn) clearBtn.addEventListener('click', () => { input.value = ''; apply(); input.focus(); });
    // Press "/" anywhere to jump to search (unless already typing in a field).
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '')) { e.preventDefault(); input.focus(); }
    });
  })();

  // ----------------------------------------------------------------- DARK MODE
  // The prebuilt Tailwind has no dark: variants, so dark mode is a hand-written
  // override sheet injected once, toggled via a header button + localStorage.
  (() => {
    const css = `
html.dark{color-scheme:dark;}
html.dark body{background-color:#0b1220!important;color:#e2e8f0;}
html.dark .bg-slate-50{background-color:#0b1220!important;}
html.dark .bg-white{background-color:#1e293b!important;}
html.dark .bg-slate-100{background-color:#334155!important;}
html.dark header{background-color:rgba(15,23,42,.92)!important;border-color:#1e293b!important;}
html.dark footer{background-color:#0e1626!important;}
html.dark .text-slate-900{color:#f1f5f9!important;}
html.dark .text-slate-800{color:#e2e8f0!important;}
html.dark .text-slate-700{color:#cbd5e1!important;}
html.dark .text-slate-600{color:#aab6c8!important;}
html.dark .text-slate-500{color:#93a1b5!important;}
html.dark .text-slate-400{color:#7c8aa0!important;}
html.dark .border-slate-200{border-color:#283548!important;}
html.dark .border-slate-300{border-color:#3a4a61!important;}
html.dark .border-b,html.dark .border-t{border-color:#283548!important;}
html.dark input,html.dark textarea,html.dark select{background-color:#0b1220!important;color:#e2e8f0!important;border-color:#3a4a61!important;}
html.dark .dropzone{background-color:#0b1220!important;border-color:#475569!important;}
html.dark .dropzone:hover{background-color:#162234!important;}
html.dark .toolcard:hover{background-color:#243044!important;border-color:#3b82f6!important;}
html.dark .shadow-sm,html.dark .shadow{box-shadow:0 1px 3px rgba(0,0,0,.45)!important;}
html.dark .bg-emerald-50{background-color:#0d3b2e!important;}
html.dark .text-emerald-700,html.dark .text-emerald-800{color:#6ee7b7!important;}
html.dark .border-emerald-200{border-color:#15503c!important;}
html.dark .bg-brand-50{background-color:#1e3a8a!important;}
html.dark .bg-rose-50{background-color:#2a1621!important;}
html.dark .border-t-brand-600{border-top-color:#3b82f6!important;}
html.dark .border-t-rose-500{border-top-color:#f43f5e!important;}
html.dark .border-brand-300{border-color:#3b5bdb!important;}
html.dark .border-rose-300{border-color:#7a2a44!important;}
html.dark .text-rose-600{color:#fda4af!important;}
html.dark .text-brand-600{color:#93c5fd!important;}
html.dark .text-brand-700{color:#93c5fd!important;}
html.dark .faq summary{color:#e2e8f0;}`;
    const s = document.createElement('style'); s.id = 'dark-css'; s.textContent = css; document.head.appendChild(s);
    let dark;
    try { const v = localStorage.getItem('upmypdf_theme'); dark = v ? v === 'dark' : (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); } catch (_) { dark = false; }
    const host = document.querySelector('header .ml-auto') || document.querySelector('header > div') || document.querySelector('header');
    let btn = null;
    if (host) {
      btn = document.createElement('button');
      btn.type = 'button'; btn.id = 'theme-toggle'; btn.setAttribute('aria-label', 'Toggle dark mode');
      btn.className = 'btn border border-slate-200 rounded-full hover:bg-slate-100';
      btn.style.cssText = 'width:2.25rem;height:2.25rem;display:inline-flex;align-items:center;justify-content:center;font-size:1.1rem;line-height:1;flex:none;';
      btn.addEventListener('click', () => { dark = !dark; try { localStorage.setItem('upmypdf_theme', dark ? 'dark' : 'light'); } catch (_) {} apply(); });
      host.insertBefore(btn, host.firstChild);
    }
    const apply = () => { document.documentElement.classList.toggle('dark', dark); if (btn) btn.textContent = dark ? '☀️' : '🌙'; };
    apply();
  })();

  // ------------------------------------------------------- report a problem
  (() => {
    const nav = document.querySelector('footer nav') || document.querySelector('footer');
    if (!nav || document.getElementById('report-link')) return;
    const a = document.createElement('a');
    a.id = 'report-link';
    a.className = 'hover:text-slate-900';
    a.href = 'mailto:skubacool@gmail.com?subject=' + encodeURIComponent('upmypdf — problem report') + '&body=' + encodeURIComponent('Page: ' + location.href + '\n\nWhat went wrong?\n');
    a.textContent = 'Report a problem';
    nav.appendChild(a);
  })();

  // ----------------------------------------------------------------- PWA
  // Register the service worker (offline + installable) and surface an
  // "Install app" button when the browser offers one — a path to repeat daily
  // use without keeping a browser tab open.
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
  let deferredInstall = null;
  const showInstallButton = () => {
    if (document.getElementById('pwa-install')) return;
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return;
    const b = document.createElement('button');
    b.id = 'pwa-install';
    b.type = 'button';
    b.textContent = '⤓ Install app';
    b.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:60;background:#2563EB;color:#fff;font-weight:700;padding:10px 18px;border:0;border-radius:9999px;cursor:pointer;box-shadow:0 8px 24px rgba(37,99,235,.45);font-size:14px;';
    b.addEventListener('click', async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      try { await deferredInstall.userChoice; } catch (_) {}
      deferredInstall = null;
      b.remove();
    });
    document.body.appendChild(b);
  };
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    showInstallButton();
  });
  window.addEventListener('appinstalled', () => {
    const b = document.getElementById('pwa-install');
    if (b) b.remove();
  });
});
