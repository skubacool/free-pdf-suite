// Edit PDF Text — click an existing line of text on the page, retype it, and
// download. Nothing leaves the browser.
//
// How it works (seamless mode): the old words are taken out of the page's own
// drawing instructions and the new words are written in the typeface embedded in your
// PDF, at the same size, colour and position. The page stays a normal vector page:
// every other word, line, picture, link and form field is untouched.
// Fallback: when a page cannot be edited that way (rotated page, text inside a scan,
// a font without width data ...) that page is rendered to an image, the old words are
// erased by rebuilding the background, and the new words are written as real text.
// Characters the embedded copy of the font lacks use the closest matching font (or
// the font file you add).
import { blendFill } from './erase.js';
import { extractLines, addTextLayer, fixMsThai } from './textlayer.js';
import { parseFontName, appBase, siteFontList, siteFontUrl } from './fontmatch.js';
import { loadEmbeddedFonts } from './embeddedfont.js';
import { makeContext, planLine, emitLine } from './textwriter.js';
import { localFontBytes } from './ttc.js';
import { planVectorErase, pageContentText, setPageContent, setFormContent, makeStdFonts, scanShows } from './vectoredit.js';

// ---- user-supplied font files, remembered in this browser (never uploaded)
const idb = () => new Promise((res, rej) => {
  const r = indexedDB.open('upmypdf-fonts', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('fonts');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
export const idbGetAll = async () => {
  try {
    const db = await idb();
    return await new Promise((res) => {
      const out = new Map();
      const tx = db.transaction('fonts').objectStore('fonts').openCursor();
      tx.onsuccess = () => { const c = tx.result; if (c) { out.set(c.key, c.value); c.continue(); } else res(out); };
      tx.onerror = () => res(out);
    });
  } catch (_) { return new Map(); }
};
export const idbPut = async (k, v) => { try { const db = await idb(); db.transaction('fonts', 'readwrite').objectStore('fonts').put(v, k); } catch (_) {} };
// Thai digits count as digits ("THSarabunIT๙" = file THSarabunIT9.ttf); a PDF that lost the ๙
// ("THSarabunIT?") still means the IT๙ font
export const famKey = (family) => {
  const f = family.toLowerCase().replace(/[๐-๙]/g, (c) => String(c.charCodeAt(0) - 0x0E50)).replace(/[^a-z0-9฀-๿]/g, '');
  if (/^th(sarabun|niramit)it$/.test(f)) return f + '9';
  return /^th(charmonman|srisakdi)$/.test(f) ? f.slice(2) : f; // the 2006 government fonts are the same typefaces as the hosted OFL releases
};
const fontKey = (family, weight, italic) => `${famKey(family)}|${weight}|${italic ? 'i' : 'n'}`;
export const keyOfName = (raw, weightOverride) => { const p = parseFontName(raw); return fontKey(p.family, weightOverride || p.weight, p.italic); };
// Company fonts hosted on the site itself (fonts/manifest.json lists the files). When a PDF uses a
// family listed there, its full font is loaded automatically for every visitor on every device.
export { appBase };
// what a hosted file holds: "g/Kanit_600SemiBold_Italic.ttf" (Google) or a PostScript-named file
const siteFileInfo = (file) => {
  const m = /^g\/([A-Za-z0-9]+)_(\d{3})[A-Za-z]+(_Italic)?\.ttf$/.exec(file);
  if (m) return { fam: m[1].toLowerCase(), weight: +m[2], italic: !!m[3], google: true };
  const k = keyOfName(file.replace(/\.[^.]+$/, '')).split('|');
  return { fam: k[0], weight: +k[1], italic: k[2] === 'i', google: false };
};
// Load the hosted fonts for the families these PDF font names use into `fonts` (key -> bytes).
// A Google family can have 18 files, so only the weights the text can need are fetched:
// its own weight plus regular and bold (for the Bold button), in its own style.
export async function loadSiteFontsInto(rawNames, fonts, loaded, labels) {
  try {
    const list = await siteFontList();
    const want = [];
    for (const raw of new Set(rawNames)) {
      const [fam, w, it] = keyOfName(raw).split('|');
      if (!fam) continue;
      for (const file of list) {
        if (loaded.has(file)) continue;
        const f = siteFileInfo(file);
        if (f.fam !== fam || (f.google && (f.italic !== (it === 'i') || ![+w, 400, 700].includes(f.weight)))) continue;
        loaded.add(file); want.push(file);
      }
    }
    await Promise.all(want.map(async (file) => {
      try {
        const res = await fetch(siteFontUrl(file));
        if (!res.ok) return;
        const bytes = new Uint8Array(await res.arrayBuffer());
        const fk = window.fontkit.create(bytes);
        const key = keyOfName(fk.postscriptName || fk.fullName || file.replace(/\.[^.]+$/, ''));
        if (!fonts.has(key)) { fonts.set(key, bytes); if (labels) labels.set(key, fk.familyName || 'built-in font'); } // a font the user added themselves wins
      } catch (_) { /* skip an unreadable font */ }
    }));
  } catch (_) { /* no site fonts: nothing to do */ }
}
const NUMERIC = /^[\s\d,.\-+%()฿$]+(บาท|THB|Baht)?\s*$/i;

export function initEditText() {
  const { $, $$, setupDropzone, hideResult, showResult, setStatus, fmtBytes, baseName, loadPdfJs, renderPreview, PDFLib } = window.appHelpers;
  const { PDFDocument } = PDFLib;
  if (!$('#dz-edittext')) return;

  const st = { file: null, bytes: null, doc: null, pageNum: 1, segs: {}, edits: {}, sel: null, fonts: null, userFonts: new Map(), siteList: null, siteLoaded: new Set(), fontLabels: new Map() };
  const wrap = () => $('#wrap-edittext');
  const countEdits = () => Object.values(st.edits).reduce((a, m) => a + Object.keys(m).length, 0);
  const updateReady = () => {
    $('#btn-edittext').disabled = !(st.file && countEdits() > 0);
    $('#et-count').textContent = countEdits() ? `${countEdits()} line${countEdits() > 1 ? 's' : ''} changed` : '';
  };

  const loadSiteFonts = (rawNames) => loadSiteFontsInto(rawNames, st.userFonts, st.siteLoaded, st.fontLabels);

  // ---- find the editable lines on a page (merge neighbouring pdf.js runs)
  const rawNameOf = (page, fontName) => { try { return (page.commonObjs.get(fontName) || {}).name || ''; } catch (_) { return ''; } };
  const loadSegs = async (num) => {
    if (st.segs[num]) return st.segs[num];
    const page = await st.doc.getPage(num);
    const { width: W, height: H, lines } = await extractLines(page, { split: true });
    const segs = lines.map((l, id) => {
      const pdfName = rawNameOf(page, l.fontName);
      const emb0 = st.fonts ? st.fonts.byRawName(pdfName) : null;
      // "Microsoft Print to PDF" and some printers rename every font to CIDFont+F1, F2 ...;
      // the font file itself still carries the real name (Angsana New, Arial ...), so use that
      let rawName = pdfName;
      if (emb0 && emb0.fk && /^(CIDFont\+)?F\d+$|^TT\d+$|^Font\d*$/i.test(pdfName.replace(/^[A-Z]{6}\+/, ''))) rawName = emb0.fk.postscriptName || (emb0.fk.fullName || '').replace(/\s+/g, '-') || pdfName;
      return {
        id, text: l.str.replace(/\s+$/, '').replace(/ํา/g, 'ำ'), x: l.x / W, w: l.w / W, base: l.base / H, size: l.size, pageW: W, pageH: H, line: l,
        rawName, emb: emb0, bold: parseFontName(rawName).weight >= 600, family: 'orig',
      };
    });
    // Some makers (Canva, some printers) give glyphs no readable character, so pdf.js shows an
    // empty character; read those lines again from the page's own instructions and fonts
    if (segs.some((q) => q.line.str.includes('\u0000')) && st.fonts) {
      try {
        const PL = window.PDFLib;
        st.libDoc = st.libDoc || await PL.PDFDocument.load(st.bytes.slice(0), { updateMetadata: false });
        const lp = st.libDoc.getPage(num - 1);
        const byRef = new Map(st.fonts.fonts.filter((e) => e.ref).map((e) => [e.ref.tag, e]));
        const decode = (fref, code) => { const f = fref && byRef.get(fref.tag); const c = f && f.codeToUni.get(code); return c ? String.fromCodePoint(...c) : '\u0000'; };
        const view = page.view || [0, 0, W, H];
        const shows = scanShows(PL, st.libDoc, lp, pageContentText(PL, st.libDoc, lp), null, decode).filter((q) => q.horiz && q.text);
        segs.forEach((q) => {
          if (!q.line.str.includes('\u0000')) return;
          const y = view[3] - q.line.base, x0 = q.line.x + view[0], x1 = x0 + q.line.w;
          const on = shows.filter((h) => Math.abs(h.sy - y) <= Math.max(1, q.line.size * 0.3) && h.ex > x0 - 1 && h.sx < x1 + 1).sort((a, b) => a.sx - b.sx);
          const S = q.line.str; const D = on.map((h) => h.text).join('');
          // The instructions hold the same characters, but in drawing order (a mark may come after
          // the next letter). Whatever the instructions have beyond what pdf.js could read are the
          // missing characters; put them into the empty slots from left to right.
          const norm = (t) => t.replace(/\s/g, '').replace(/\u0E33/g, '\u0E4D\u0E32');
          const have = new Map();
          for (const ch of norm(S)) if (ch !== '\u0000') have.set(ch, (have.get(ch) || 0) + 1);
          const missing = [];
          for (const ch of norm(D)) { const n = have.get(ch) || 0; if (n) have.set(ch, n - 1); else if (ch !== '\u0000') missing.push(ch); }
          const holes = (S.match(/\u0000/g) || []).length;
          if (holes && missing.length === holes && [...have.values()].every((n) => n === 0)) {
            let k = 0;
            q.line.str = fixMsThai(S.replace(/\u0000/g, () => missing[k++]));
            q.text = q.line.str.replace(/\s+$/, '').replace(/\u0E4D\u0E32/g, '\u0E33');
          }
        });
      } catch (e) { console.warn('[upmypdf] could not repair unreadable characters:', e && e.message); }
    }
    // alignment: keep a right-aligned number column right-aligned, a centred title centred
    const L = (s) => s.line.x, R = (s) => s.line.x + s.line.w;
    segs.forEach((s) => {
      const o = segs.filter((q) => q !== s && Math.abs(q.line.base - s.line.base) > 3);
      const rightStrict = o.some((q) => Math.abs(R(q) - R(s)) < 1.5 && Math.abs(L(q) - L(s)) >= 1.5);
      const leftStrict = o.some((q) => Math.abs(L(q) - L(s)) < 1.5 && Math.abs(R(q) - R(s)) >= 1.5);
      const midStrict = o.some((q) => Math.abs((L(q) + R(q)) / 2 - (L(s) + R(s)) / 2) < 1.5 && Math.abs(L(q) - L(s)) >= 1.5 && Math.abs(R(q) - R(s)) >= 1.5);
      const numeric = NUMERIC.test(s.text) && R(s) > W * 0.5;
      s.autoAlign = rightStrict && !leftStrict ? 'right' : leftStrict && !rightStrict ? 'left' : midStrict && !leftStrict && !rightStrict ? 'center' : numeric ? 'right' : 'left';
    });
    st.dims = st.dims || {}; st.dims[num] = { W, H };
    st.segs[num] = segs;
    await loadSiteFonts(segs.map((q) => q.rawName));
    return segs;
  };

  const drawSegs = async () => {
    const segs = await loadSegs(st.pageNum);
    $$('.et-seg', wrap()).forEach((m) => m.remove()); // after the await so overlapping calls cannot stack duplicates
    const ed = st.edits[st.pageNum] || {};
    segs.forEach((s) => {
      const d = document.createElement('div');
      d.dataset.id = s.id;
      d.className = 'et-seg' + (ed[s.id] ? ' edited' : '') + (st.sel && st.sel.page === st.pageNum && st.sel.id === s.id ? ' sel' : '');
      const h = s.size * 1.25 / s.pageH;
      const shown = s.isNew && ed[s.id] ? Math.max(0.04, ed[s.id].text.length * s.size * 0.5 / s.pageW) : s.w;
      d.style.cssText = `position:absolute;left:${(s.x - 0.004) * 100}%;top:${(s.base - s.size * 0.95 / s.pageH) * 100}%;width:${(Math.max(shown, s.isNew ? 0.04 : 0) + 0.008) * 100}%;height:${h * 100}%;`;
      if (s.isNew) d.classList.add('new');
      d.title = ed[s.id] ? `Changed to: ${ed[s.id].text}` : 'Click to edit this text';
      d.addEventListener('click', (e) => { e.stopPropagation(); select(s); });
      wrap().appendChild(d);
    });
    if (!segs.length) setStatus('edittext', '⚠️ No editable text found on this page. If it is a scan, run it through OCR first (Make Searchable) and come back.', 'error');
    else setStatus('edittext', 'Click any line of text to change it, or click an empty spot to add new text in the same font.');
  };

  // Update highlight classes in place. Rebuilding the overlay boxes while the
  // pointer is mid-click would swallow the click on another line.
  const refreshMarks = () => {
    const ed = st.edits[st.pageNum] || {};
    $$('.et-seg', wrap()).forEach((d) => {
      const id = /^n/.test(d.dataset.id) ? d.dataset.id : +d.dataset.id;
      d.classList.toggle('edited', !!ed[id]);
      d.classList.toggle('sel', !!st.sel && st.sel.page === st.pageNum && st.sel.id === id);
      d.title = ed[id] ? `Changed to: ${ed[id].text}` : 'Click to edit this text';
    });
  };

  // ---- the little editor under the page
  const select = (s) => {
    st.sel = { page: st.pageNum, id: s.id };
    const e = (st.edits[st.pageNum] || {})[s.id];
    $('#et-editor').classList.remove('hidden');
    $('#et-text').value = e ? e.text : s.text.replace(/\u0000/g, '');
    $('#et-size').value = Math.round((e ? e.size : s.size) * 10) / 10;
    $('#et-bold').checked = e ? e.bold : s.bold;
    $('#et-family').value = e ? e.family : s.family;
    $('#et-align').value = e ? e.align : 'auto';
    $('#et-color').value = e && e.color ? e.color : '#000000';
    $('#et-usecolor').checked = !!(e && e.color);
    const hidden = (s.line.str.match(/\u0000/g) || []).length;
    $('#et-orig').textContent = s.isNew ? `New text · same font, size and colour as the nearest line${s.tplName ? ` (${s.tplName})` : ''}` : `Original: “${s.text.replace(/\u0000/g, '')}”` + (hidden ? ` · ⚠️ ${hidden} tone mark${hidden > 1 ? 's are' : ' is'} not named inside this PDF, so ${hidden > 1 ? 'they are' : 'it is'} missing above: please type ${hidden > 1 ? 'them' : 'it'} in` : '');
    refreshMarks();
    drawSample();
    $('#et-text').focus();
  };
  const currentSeg = () => st.sel && (st.segs[st.sel.page] || []).find((s) => s.id === st.sel.id);
  const readForm = (s) => ({ text: $('#et-text').value, size: Math.max(2, +$('#et-size').value || s.size), bold: $('#et-bold').checked, family: $('#et-family').value, align: $('#et-align').value, color: $('#et-usecolor').checked ? $('#et-color').value : null });
  const stage = () => {
    const s = currentSeg();
    if (!s) return;
    const m = (st.edits[st.sel.page] = st.edits[st.sel.page] || {});
    const f = readForm(s);
    if (s.isNew && !f.text.trim()) { delete m[s.id]; refreshMarks(); updateReady(); return; }
    if (f.text === s.text.replace(/\u0000/g, '') && !m[s.id]) return; // nothing changed yet
    m[s.id] = f;
    refreshMarks();
    updateReady();
  };

  // ---- build the plan for one edit (fonts, widths); shared by preview and download
  const hexColor = (c) => { const n = parseInt(c.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
  const lineOpts = (s, e, color, pageH) => {
    const align = e.align === 'auto' ? s.autoAlign : e.align;
    const x0 = s.line.x, x1 = s.line.x + s.line.w;
    // a font file the user added: same family, and the weight the line asks for
    const wantW = e.bold === s.bold ? parseFontName(s.rawName).weight : (e.bold ? 700 : 400);
    const userBytes = st.userFonts.get(keyOfName(s.rawName, wantW)) || null;
    return {
      text: e.text, size: e.size, base: s.line.base, x0, x1, align, color, emb: s.emb, rawName: s.rawName, userKey: keyOfName(s.rawName, wantW),
      userBytes, userLabel: userBytes ? (st.fontLabels.get(keyOfName(s.rawName, wantW)) || 'your font file') : '', family: e.family, bold: e.bold, forceSub: e.bold !== s.bold && !userBytes, pageH,
    };
  };

  // a live preview rendered through the same writer, so what you see is what you get
  let sampleTimer = null, sampleSeq = 0;
  const drawSample = () => {
    clearTimeout(sampleTimer);
    sampleTimer = setTimeout(async () => {
      const s = currentSeg(), cv = $('#et-sample');
      if (!s || !cv) return;
      const seq = ++sampleSeq;
      try {
        const e = readForm(s);
        const mini = await PDFDocument.create();
        const wctx = makeContext(mini);
        const H = Math.max(26, e.size * 1.9);
        const color = e.color ? hexColor(e.color) : [0.07, 0.09, 0.15];
        const opts = { ...lineOpts(s, { ...e, align: 'left' }, color, H), x0: 8, x1: 8, base: e.size * 1.35 };
        const plan = await planLine(wctx, opts);
        const W = Math.max(220, plan.width + 24);
        const page = mini.addPage([W, H]);
        emitLine(wctx, page, plan);
        const bytes = await mini.save();
        const pdf = await window.pdfjsLib.getDocument({ data: bytes }).promise;
        const pg = await pdf.getPage(1);
        const vp = pg.getViewport({ scale: 3.6 });
        cv.width = vp.width; cv.height = vp.height;
        cv.style.height = `${Math.round(H * 1.8)}px`; cv.style.width = `${Math.round(W * 1.8)}px`; cv.style.maxWidth = '100%';
        const g = cv.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
        await pg.render({ canvasContext: g, viewport: vp }).promise;
        if (seq !== sampleSeq) return;
        const miss = plan.missing;
        if (plan.dropped.length) $('#et-fontinfo').textContent = '';
        $('#et-fontinfo').textContent = `Font: ${plan.usedFont || 'closest match'}` + (miss.length ? ` · not in your PDF's copy of this font: ${miss.slice(0, 12).join(' ')}. A close match is used for those; add the font file below for an exact match.` : plan.fromFile || !plan.emb || e.bold !== s.bold ? '' : ' · exact glyphs from your PDF');
        $('#et-fontrow').classList.toggle('hidden', !(miss.length || !s.emb));
      } catch (err) { if (window.console) console.warn('[upmypdf] preview:', err && err.message); }
    }, 220);
  };
  ['et-text', 'et-size', 'et-bold', 'et-family', 'et-align', 'et-color', 'et-usecolor'].forEach((id) => {
    $(`#${id}`).addEventListener('input', () => { stage(); drawSample(); });
    $(`#${id}`).addEventListener('change', () => { stage(); drawSample(); });
  });
  $('#et-revert').addEventListener('click', () => {
    if (!st.sel) return;
    delete (st.edits[st.sel.page] || {})[st.sel.id];
    const s = currentSeg();
    if (s) select(s);
    updateReady();
  });
  // the user adds full font files (select the whole family at once); each is filed
  // under its own family + weight, so regular, bold and light lines each find theirs
  $('#et-fontfile').addEventListener('change', async () => {
    const files = [...$('#et-fontfile').files];
    let added = 0;
    for (const f of files) {
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const fk = window.fontkit.create(bytes); // throws if it is not a usable font
        const ps = fk.postscriptName || fk.fullName || f.name.replace(/\.[^.]+$/, '');
        const key = keyOfName(ps);
        st.userFonts.set(key, bytes);
        idbPut(key, bytes);
        added++;
      } catch (_) { /* skip files that are not fonts */ }
    }
    $('#et-fontfile').value = '';
    if (added) { setStatus('edittext', `✅ ${added} font file${added > 1 ? 's' : ''} added (kept in this browser only).`, 'success'); drawSample(); }
    else setStatus('edittext', '❌ Those files are not usable .ttf or .otf fonts.', 'error');
  });


  // Chrome / Edge on desktop can hand us the fonts installed on this computer (after the
  // user allows it): that covers Arial, Calibri, Tahoma, Angsana, Cordia ... which cannot be
  // hosted on a website, without anyone having to find the files.
  if ('queryLocalFonts' in window) $('#et-localfonts').classList.remove('hidden');
  $('#et-localfonts').addEventListener('click', async () => {
    const s = currentSeg();
    if (!s) return;
    try {
      const fam = keyOfName(s.rawName).split('|')[0];
      const list = await window.queryLocalFonts();
      let added = 0;
      for (const fd of list) {
        if (keyOfName(fd.postscriptName || fd.fullName || '').split('|')[0] !== fam) continue;
        try {
          const bytes = await localFontBytes(fd); // .ttc collections (Angsana, Cordia ...) are unpacked
          const fk = window.fontkit.create(bytes);
          const own = famKey(fk.familyName || '');
          if (!own || (own !== fam && !own.startsWith(fam) && !fam.startsWith(own))) continue; // a different family that merely shares a prefix
          if (own !== fam && fk.familyName && /black|narrow|rounded|condensed/i.test(fk.familyName)) continue;
          const key = keyOfName(fk.postscriptName || fd.postscriptName);
          if (!key.startsWith(fam)) continue;
          st.userFonts.set(key, bytes); st.fontLabels.set(key, fk.familyName || fd.family);
          idbPut(key, bytes);
          added++;
        } catch (_) { /* collections and unreadable faces are skipped */ }
      }
      setStatus('edittext', added ? `✅ Found ${added} installed font file${added > 1 ? 's' : ''} for “${parseFontName(s.rawName).family}”.` : `⚠️ “${parseFontName(s.rawName).family}” is not installed on this computer.`, added ? 'success' : 'error');
      drawSample();
    } catch (_) { setStatus('edittext', 'Access to installed fonts was not allowed.', 'error'); }
  });

  const style = document.createElement('style');
  style.textContent = '.et-seg{cursor:text;border-radius:3px;transition:background .12s}.et-seg:hover{background:rgba(37,99,235,.14);outline:1px solid rgba(37,99,235,.55)}.et-seg.edited{background:rgba(16,185,129,.22);outline:1px solid #10b981}.et-seg.sel{outline:2px solid #2563eb;background:rgba(37,99,235,.18)}.et-seg.new{outline:1px dashed #7c3aed;background:rgba(124,58,237,.08)}#wrap-edittext{cursor:copy}';
  document.head.appendChild(style);

  // click an empty spot on the page: new text in the font, size and colour of the nearest line
  let newSeq = 0;
  wrap().addEventListener('click', async (ev) => {
    if (!st.doc || ev.target.closest('.et-seg')) return;
    const segs = await loadSegs(st.pageNum);
    const { W, H } = (st.dims || {})[st.pageNum] || {};
    if (!W) return;
    const r = wrap().getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W, py = ((ev.clientY - r.top) / r.height) * H;
    const real = segs.filter((q) => !q.isNew);
    const tpl = real.slice().sort((a, b) => (Math.abs(a.line.base - a.size * 0.35 - py) + Math.abs(a.line.x - px) * 0.15) - (Math.abs(b.line.base - b.size * 0.35 - py) + Math.abs(b.line.x - px) * 0.15))[0];
    const size = tpl ? tpl.size : 12;
    const base = py + size * 0.35;
    const s = {
      id: `n${++newSeq}`, isNew: true, tpl, tplName: tpl ? parseFontName(tpl.rawName).family : '', text: '', x: px / W, w: 0, base: base / H, size, pageW: W, pageH: H,
      line: { x: px, w: 0, base, size, str: '' }, rawName: tpl ? tpl.rawName : '', emb: tpl ? tpl.emb : null, bold: tpl ? tpl.bold : false, family: 'orig', autoAlign: 'left',
    };
    segs.push(s);
    await drawSegs();
    select(s);
  });

  setupDropzone('edittext', async ([f]) => {
    try {
      st.file = f; st.segs = {}; st.edits = {}; st.sel = null; hideResult('edittext');
      $('#et-editor').classList.add('hidden');
      setStatus('edittext', 'Loading preview…');
      st.bytes = await f.arrayBuffer();
      st.doc = await loadPdfJs(st.bytes.slice(0));
      try { st.fonts = await loadEmbeddedFonts(new Uint8Array(st.bytes.slice(0))); } catch (_) { st.fonts = null; }
      st.userFonts = await idbGetAll();
      st.pageNum = 1;
      $('#page-edittext').value = 1;
      $('#page-edittext').max = st.doc.numPages;
      $('#pages-edittext').textContent = `/ ${st.doc.numPages}`;
      $('#picked-edittext').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      $('#work-edittext').classList.remove('hidden');
      await renderPreview(st, '#preview-edittext', '#wrap-edittext');
      await drawSegs();
    } catch (err) {
      setStatus('edittext', `❌ ${err?.name === 'PasswordException' ? 'This PDF is password-protected — unlock it first.' : err.message || err}`, 'error');
    }
    updateReady();
  });

  $('#page-edittext').addEventListener('change', async () => {
    if (!st.doc) return;
    st.pageNum = Math.min(Math.max(1, +$('#page-edittext').value || 1), st.doc.numPages);
    $('#page-edittext').value = st.pageNum;
    $('#et-editor').classList.add('hidden');
    await renderPreview(st, '#preview-edittext', '#wrap-edittext');
    await drawSegs();
  });

  // ---- apply: rasterize edited pages, erase the old words, write the new as real text
  // The text colour is the pixel furthest from the box's background colour
  // (median of the box), which also works for light text on a dark band.
  const sampleColor = (ctx, x, y, w, h) => {
    const cw = ctx.canvas.width, ch = ctx.canvas.height;
    x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
    w = Math.max(1, Math.min(cw - x, Math.ceil(w))); h = Math.max(1, Math.min(ch - y, Math.ceil(h)));
    const d = ctx.getImageData(x, y, w, h).data;
    const med = [0, 1, 2].map((k) => { const a = []; for (let i = k; i < d.length; i += 4) a.push(d[i]); a.sort((p, q) => p - q); return a[a.length >> 1]; });
    let best = -1, bi = 0;
    for (let i = 0; i < d.length; i += 4) {
      const dist = Math.abs(d[i] - med[0]) + Math.abs(d[i + 1] - med[1]) + Math.abs(d[i + 2] - med[2]);
      if (dist > best) { best = dist; bi = i; }
    }
    return [d[bi] / 255, d[bi + 1] / 255, d[bi + 2] / 255];
  };

  $('#btn-edittext').addEventListener('click', async () => {
    const f = st.file;
    if (!f) return;
    const btn = $('#btn-edittext');
    btn.disabled = true;
    hideResult('edittext');
    try {
      setStatus('edittext', 'Applying your edits…');
      const srcPdf = st.doc; // same document the lines were read from (its font names match)
      const PL = window.PDFLib;
      // we edit the original document in place, so bookmarks, links, forms and metadata survive
      const out = await PDFDocument.load(st.bytes.slice(0), { updateMetadata: false });
      const wctx = makeContext(out);
      const stdFont = await makeStdFonts(PL);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const notes = new Set(), drops = new Set();
      let vecPages = 0, rasterPages = 0; const why = new Set();
      for (let i = 1; i <= srcPdf.numPages; i++) {
        const edits = st.edits[i] && Object.keys(st.edits[i]).length ? st.edits[i] : null;
        if (!edits) continue;
        const page = await srcPdf.getPage(i);
        await loadSegs(i);
        const vp1 = page.getViewport({ scale: 1 });
        const segs = st.segs[i] || [];
        const edited = segs.filter((q) => edits[q.id]);
        // ---- 1) seamless: change the page's own instructions
        const view = page.view || [0, 0, vp1.width, vp1.height];
        const lp = out.getPage(i - 1);
        let vec = null;
        if (!((page.rotate || 0) % 360)) {
          try {
            const text = pageContentText(PL, out, lp);
            const targets = edited.filter((s) => !s.isNew).map((s) => ({ id: s.id, x0: s.line.x + view[0], x1: s.line.x + s.line.w + view[0], y: view[3] - s.line.base, size: s.line.size, text: s.line.str }));
            vec = targets.length ? planVectorErase(PL, out, lp, targets, text, stdFont) : { ok: true, content: null, forms: [], colors: {} };
            if (vec.ok && edited.some((s) => s.isNew)) {
              const shows = scanShows(PL, out, lp, text, stdFont).filter((h) => h.horiz);
              edited.filter((s) => s.isNew).forEach((s) => {
                const t = s.tpl; if (!t) return;
                const y = view[3] - t.line.base, x = t.line.x + view[0];
                const near = shows.slice().sort((a, b) => (Math.abs(a.sy - y) * 4 + Math.abs(a.sx - x)) - (Math.abs(b.sy - y) * 4 + Math.abs(b.sx - x)))[0];
                if (near) vec.colors[s.id] = near.color;
              });
            }
          } catch (e) { vec = { ok: false, reason: e && e.message }; }
        } else vec = { ok: false, reason: 'rotated page' };
        if (vec && vec.ok) {
          if (vec.content !== null) setPageContent(PL, out, lp, vec.content);
          (vec.forms || []).forEach((f) => setFormContent(PL, out, f.ref, f.stream, f.content));
          for (const s of edited) {
            const e = edits[s.id];
            const color = e.color ? hexColor(e.color) : (vec.colors[s.id] || [0, 0, 0]);
            const o = lineOpts(s, e, color, view[3]); o.x0 += view[0]; o.x1 += view[0]; // page box may not start at 0,0
            const plan = await planLine(wctx, o);
            emitLine(wctx, lp, plan);
            if (plan.missing.length) notes.add(plan.missing.join(''));
            plan.dropped.forEach((d) => drops.add(d));
          }
          vecPages++;
          continue;
        }
        why.add(vec && vec.reason);
        rasterPages++;
        // ---- 2) fallback: re-draw this page as an image with the old words erased
        // keep the page image under ~14 megapixels so phones and tablets do not run out of memory
        const SCALE = Math.max(1.5, Math.min(3, Math.sqrt(14e6 / (vp1.width * vp1.height))));
        const vp = page.getViewport({ scale: SCALE });
        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        // measure every colour first, then erase, then write (a later erase must not smear an earlier sample)
        const jobs = [];
        for (const s of edited) {
          const e = edits[s.id];
          const px = s.size * SCALE;
          const left = (s.x * canvas.width) - px * 0.04;
          const wpx = s.w * canvas.width + px * 0.08;
          const top = s.base * canvas.height - px * 1.0;
          const hpx = px * 1.35;
          const t = s.isNew ? s.tpl : s;
          const color = e.color ? hexColor(e.color) : t ? sampleColor(ctx, t.x * canvas.width - px * 0.04, t.base * canvas.height - t.size * SCALE, t.w * canvas.width + px * 0.08, t.size * SCALE * 1.35) : [0, 0, 0];
          jobs.push({ s, e, left, wpx, top, hpx, color });
        }
        jobs.filter((j) => !j.s.isNew).forEach((j) => blendFill(ctx, canvas.width, canvas.height, j.left, j.top, j.wpx, j.hpx, 'auto'));

        // PNG keeps flat documents (quotes, invoices) razor sharp and small; photos fall back to JPEG
        const png = await new Promise((r) => canvas.toBlob(r, 'image/png'));
        const img = png && png.size < 1600000 ? await out.embedPng(await png.arrayBuffer()) : await out.embedJpg(await window.appHelpers.canvasToJpeg(canvas, 0.93));
        const outPage = out.insertPage(i - 1, [vp1.width, vp1.height]);
        out.removePage(i);
        outPage.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });

        for (const j of jobs) {
          const plan = await planLine(wctx, lineOpts(j.s, j.e, j.color, vp1.height));
          emitLine(wctx, outPage, plan);
          if (plan.missing.length) notes.add(plan.missing.join(''));
          plan.dropped.forEach((d) => drops.add(d));
        }
        // lines that were not edited keep their real text, invisibly, so the page stays searchable
        const layer = segs.filter((s) => !edits[s.id] && !s.isNew).map((s) => ({ text: s.line.str, x: s.line.x, w: s.line.w, base: s.line.base, size: s.line.size }));
        try { await addTextLayer(out, outPage, vp1.height, layer); } catch (e) { console.warn('[upmypdf] text layer skipped:', e && e.message); }
      }
      if (why.size) console.info('[upmypdf] edit text: image fallback because', [...why].join('; '));
      const bytes = await out.save({ useObjectStreams: true });
      const n = countEdits();
      showResult('edittext', bytes, `${baseName(f.name)}_edited.pdf`, 'application/pdf', `${n} line${n > 1 ? 's' : ''} changed · ${fmtBytes(bytes.length)}${rasterPages ? ` · ${rasterPages} page${rasterPages > 1 ? 's' : ''} had to be re-drawn as an image` : ' · page kept as real text, nothing re-drawn'}${notes.size ? ` · some characters (${[...notes].join('').slice(0, 20)}) are not in the PDF's copy of the font, so a close match was used` : ''}${drops.size ? ` · ⚠️ could not load a matching font (${[...drops].join(' ').slice(0, 40)}) — check your internet connection and try again` : ''}`);
    } catch (err) {
      setStatus('edittext', `❌ ${err.message || err}`, 'error');
    } finally {
      btn.disabled = !(st.file && countEdits() > 0);
    }
  });
}
