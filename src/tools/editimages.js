// Edit PDF Images — click a picture on the page and move it, resize it, flip it,
// rotate it, swap it for another picture, or delete it. Like Edit Text, the page is
// not re-drawn: only the one instruction that draws the picture is changed, so the
// rest of the page (text, vector art, links, forms) stays exactly as it was.
import { parseContent } from './rmwatermark.js';
import { pageContentText, setPageContent } from './vectoredit.js';

const mul = (A, B) => [A[0] * B[0] + A[1] * B[2], A[0] * B[1] + A[1] * B[3], A[2] * B[0] + A[3] * B[2], A[2] * B[1] + A[3] * B[3], A[4] * B[0] + A[5] * B[2] + B[4], A[4] * B[1] + A[5] * B[3] + B[5]];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const inv = (m) => { const d = m[0] * m[3] - m[1] * m[2]; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
const ID = [1, 0, 0, 1, 0, 0];
const T = (x, y) => [1, 0, 0, 1, x, y];
const S = (x, y) => [x, 0, 0, y, 0, 0];
const num = (a, i) => (typeof a[i] === 'number' ? a[i] : 0);
const toStr = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return s; };
const fmt = (v) => (Math.abs(v) < 1e-9 ? '0' : Number(v.toFixed(5)).toString());

// every picture drawn on the page (also inside form objects, up to 3 deep)
export function scanImages(PL, pdfDoc, page) {
  const { PDFName, PDFDict, PDFArray, PDFRef } = PL;
  const ctx = pdfDoc.context;
  const out = [];
  const walk = (text, res, owner, ctm0, lvl) => {
    let xo = null;
    try { xo = res ? res.lookupMaybe(PDFName.of('XObject'), PDFDict) : null; } catch (_) { xo = null; }
    let ctm = ctm0; const stack = [];
    // page level: remember where the enclosing top-level group ends, so an edited picture can be
    // drawn again there, outside any clipping box its creator wrapped it in
    let depth = 0; let pending = [];
    for (const op of parseContent(text)) {
      const a = op.args;
      if (op.op === 'q') { stack.push(ctm); depth++; }
      else if (op.op === 'Q') { if (stack.length) ctm = stack.pop(); depth--; }
      else if (op.op === 'cm') ctm = mul([num(a, 0), num(a, 1), num(a, 2), num(a, 3), num(a, 4), num(a, 5)], ctm);
      else if (op.op === 'Do' && xo) {
        const name = a[0] && a[0].name;
        let ref = null, obj = null;
        try { ref = xo.get(PDFName.of(name)); obj = ref instanceof PDFRef ? ctx.lookup(ref) : ref; } catch (_) { obj = null; }
        if (!obj || !obj.dict) continue;
        const sub = String(obj.dict.get(PDFName.of('Subtype')));
        if (sub === '/Image') {
          const pts = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => apply(ctm, x, y));
          const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
          const bbox = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
          if (bbox[2] - bbox[0] < 2 || bbox[3] - bbox[1] < 2) continue; // hairline images are decoration
          // the picture's own pixel size (PowerPoint uses 2 x 2 images stretched behind text as fills)
          const px = (k) => { try { const v = obj.dict.lookup(PDFName.of(k)); return v && v.asNumber ? v.asNumber() : 0; } catch (_) { return 0; } };
          const rec = { op, owner, res, name, ref, ctm, bbox, pw: px('Width'), ph: px('Height'), afterTop: null, topCtm: null };
          out.push(rec);
          if (!owner) pending.push(rec);
        } else if (sub === '/Form' && lvl < 3) {
          const mt = obj.dict.lookupMaybe(PDFName.of('Matrix'), PDFArray);
          const m = mt ? mt.asArray().map((v) => (v.asNumber ? v.asNumber() : 0)) : ID;
          const fres = obj.dict.lookupMaybe(PDFName.of('Resources'), PDFDict) || res;
          let ftext = '';
          try { ftext = toStr(PL.decodePDFRawStream(obj).decode()); } catch (_) { continue; }
          walk(ftext, fres, { ref, stream: obj, text: ftext }, mul(m, ctm), lvl + 1);
        }
      }
      if (!owner && depth <= 0 && pending.length) { pending.forEach((r) => { r.afterTop = op.e; r.topCtm = ctm; }); pending = []; }
    }
  };
  walk(pageContentText(PL, pdfDoc, page), page.node.Resources(), null, ID, 0);
  return out;
}

// A "text picture": PowerPoint / Canva sometimes draw a line of text as a tiny one-colour
// image (2 x 2 pixels) stretched over the line, with a sharp transparency mask that holds the
// letter shapes. The real text sits on top, fully transparent. Returns the picture's colour
// [r, g, b] (0..1), or null when the picture is not like that.
export function textPictureColor(PL, pdfDoc, img) {
  const { PDFName, PDFArray, PDFRef } = PL;
  try {
    if (!img.pw || !img.ph || img.pw * img.ph > 16) return null;
    const obj = img.ref instanceof PDFRef ? pdfDoc.context.lookup(img.ref) : img.ref;
    if (!obj || !obj.dict || !obj.dict.get(PDFName.of('SMask'))) return null;
    const sm = obj.dict.lookup(PDFName.of('SMask'));
    const smW = sm && sm.dict ? sm.dict.lookup(PDFName.of('Width')) : null;
    if (!smW || !smW.asNumber || smW.asNumber() < 40) return null; // the mask must carry real shapes
    const bpcV = obj.dict.lookup(PDFName.of('BitsPerComponent'));
    const bpc = bpcV && bpcV.asNumber ? bpcV.asNumber() : 8;
    let data;
    try { data = PL.decodePDFRawStream(obj).decode(); } catch (_) { data = obj.getContents ? obj.getContents() : new Uint8Array(); }
    const cs = obj.dict.lookup(PDFName.of('ColorSpace'));
    const fromBase = (base, bytes) => {
      const b = String(base);
      if (b.includes('Gray')) return [bytes[0] / 255, bytes[0] / 255, bytes[0] / 255];
      if (b.includes('CMYK')) { const [c, m, y, k] = bytes.slice(0, 4).map((v) => v / 255); return [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]; }
      return [bytes[0] / 255, bytes[1] / 255, bytes[2] / 255];
    };
    if (cs instanceof PDFArray && String(cs.get(0)) === '/Indexed') {
      const base = cs.lookup(1);
      const n = String(base).includes('Gray') ? 1 : String(base).includes('CMYK') ? 4 : 3;
      const lk = cs.lookup(3);
      let tbl;
      if (lk && lk.asBytes) tbl = lk.asBytes();
      else if (lk && lk.dict) tbl = PL.decodePDFRawStream(lk).decode();
      else return null;
      const idx = bpc >= 8 ? data[0] : (data[0] >> (8 - bpc)) & ((1 << bpc) - 1);
      return fromBase(base, Array.from(tbl.slice(idx * n, idx * n + n)));
    }
    if (bpc !== 8 || !cs) return null;
    return fromBase(cs, Array.from(data.slice(0, 4)));
  } catch (_) { return null; }
}

// the page-space change for one picture's edit state
function editMatrix(img, e) {
  const [x0, y0, x1, y1] = img.bbox;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  let M = T(-cx, -cy);
  if (e.fit) M = mul(M, S(e.fit[0], e.fit[1]));
  if (e.flipH) M = mul(M, S(-1, 1));
  if (e.flipV) M = mul(M, S(1, -1));
  if (e.rot) { const r = (-e.rot * Math.PI) / 180; M = mul(M, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]); }
  M = mul(M, S(e.scale || 1, e.scale || 1));
  M = mul(M, T(cx + (e.dx || 0), cy + (e.dy || 0)));
  return M;
}
// where the picture ends up (page space bbox), for the overlay
export function editedBox(img, e) {
  const M = mul(img.ctm, editMatrix(img, e));
  const pts = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => apply(M, x, y));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

// apply all edits to a loaded pdf-lib document (in place)
export async function applyImageEdits(PL, pdfDoc, edits) {
  const { PDFName, PDFDict } = PL;
  let changed = 0;
  const pages = pdfDoc.getPages();
  for (const [pnum, list] of Object.entries(edits)) {
    const idxs = Object.keys(list).filter((k) => isActive(list[k]));
    if (!idxs.length) continue;
    const page = pages[+pnum - 1];
    const imgs = scanImages(PL, pdfDoc, page);
    const groups = new Map(); // stream key -> {owner, cuts:[]}
    for (const k of idxs) {
      const img = imgs[+k]; const e = list[k];
      if (!img) continue;
      let rep;
      if (e.del) rep = '';
      else {
        let name = img.name;
        let fitScale = null;
        if (e.replace) {
          const embedded = e.replace.type === 'png' ? await pdfDoc.embedPng(e.replace.bytes) : await pdfDoc.embedJpg(e.replace.bytes);
          let xo = img.res.lookupMaybe(PDFName.of('XObject'), PDFDict);
          if (!xo) { xo = pdfDoc.context.obj({}); img.res.set(PDFName.of('XObject'), xo); }
          let n = 1; while (xo.get(PDFName.of(`UPMI${n}`))) n++;
          name = `UPMI${n}`;
          xo.set(PDFName.of(name), embedded.ref);
          // keep the new picture's proportions inside the old box
          const bw = img.bbox[2] - img.bbox[0], bh = img.bbox[3] - img.bbox[1];
          const ar = embedded.width / embedded.height;
          if (e.replace.mode !== 'stretch' && bw > 0 && bh > 0) fitScale = ar > bw / bh ? [1, (bw / ar) / bh] : [(bh * ar) / bw, 1];
        }
        const C = img.ctm;
        const target = mul(C, editMatrix(img, { ...e, fit: fitScale })); // where the picture should end up
        const moved = e.flipH || e.flipV || (e.rot || 0) % 360 || (e.scale && Math.abs(e.scale - 1) > 1e-3) || Math.abs(e.dx || 0) > 0.01 || Math.abs(e.dy || 0) > 0.01;
        if (moved && !img.owner && img.afterTop != null) {
          // draw it again right after its own group, outside the clipping box that group may set,
          // so a moved or bigger picture is not cut off; the original drawing is removed
          const X = mul(target, inv(img.topCtm || ID));
          const key = 'page';
          if (!groups.has(key)) groups.set(key, { owner: null, cuts: [] });
          groups.get(key).cuts.push({ s: img.op.s, e: img.op.e, rep: '' });
          groups.get(key).cuts.push({ s: img.afterTop, e: img.afterTop, rep: `\nq ${X.map(fmt).join(' ')} cm /${name} Do Q\n` });
          changed++;
          continue;
        }
        const X = mul(target, inv(C));
        rep = `q ${X.map(fmt).join(' ')} cm /${name} Do Q`;
      }
      const key = img.owner ? img.owner.ref.tag : 'page';
      if (!groups.has(key)) groups.set(key, { owner: img.owner, cuts: [] });
      groups.get(key).cuts.push({ s: img.op.s, e: img.op.e, rep });
      changed++;
    }
    for (const g of groups.values()) {
      const base = g.owner ? g.owner.text : pageContentText(PL, pdfDoc, page);
      let text = base;
      g.cuts.sort((a, b) => b.s - a.s).forEach((c) => { text = text.slice(0, c.s) + c.rep + text.slice(c.e); });
      if (!g.owner) setPageContent(PL, pdfDoc, page, text);
      else {
        const bytes = new Uint8Array(text.length); for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 255;
        const ns = pdfDoc.context.flateStream(bytes);
        g.owner.stream.dict.entries().forEach(([k, v]) => { const n = k.asString(); if (n !== '/Length' && n !== '/Filter' && n !== '/DecodeParms') ns.dict.set(k, v); });
        pdfDoc.context.assign(g.owner.ref, ns);
      }
    }
  }
  return changed;
}
const isActive = (e) => e && (e.del || e.replace || e.flipH || e.flipV || (e.rot || 0) % 360 || (e.scale && Math.abs(e.scale - 1) > 1e-3) || Math.abs(e.dx || 0) > 0.01 || Math.abs(e.dy || 0) > 0.01);

// ------------------------------------------------------------------ the tool
export function initEditImages() {
  const { $, $$, setupDropzone, hideResult, showResult, setStatus, fmtBytes, baseName, loadPdfJs, renderPreview, PDFLib } = window.appHelpers;
  if (!$('#dz-editimages')) return;
  const PL = PDFLib;
  const st = { file: null, bytes: null, doc: null, lib: null, pageNum: 1, imgs: {}, edits: {}, sel: null, view: null, previewSeq: 0 };
  const wrap = () => $('#wrap-editimages');
  const count = () => Object.values(st.edits).reduce((n, m) => n + Object.values(m).filter(isActive).length, 0);
  const updateReady = () => {
    const n = count();
    $('#btn-editimages').disabled = !n;
    $('#ei-count').textContent = n ? `${n} picture${n > 1 ? 's' : ''} changed` : '';
    $('#ei-tools').classList.toggle('hidden', st.sel === null);
  };
  const cur = () => { const m = (st.edits[st.pageNum] = st.edits[st.pageNum] || {}); return st.sel === null ? null : (m[st.sel] = m[st.sel] || {}); };

  const loadImgs = async (n) => {
    if (!st.imgs[n]) st.imgs[n] = scanImages(PL, st.lib, st.lib.getPage(n - 1));
    return st.imgs[n];
  };

  // re-render the current page WITH the edits so what you see is the result
  const refresh = async () => {
    const seq = ++st.previewSeq;
    const has = Object.values(st.edits[st.pageNum] || {}).some(isActive);
    try {
      if (has) {
        const doc = await PL.PDFDocument.load(st.bytes.slice(0), { updateMetadata: false });
        await applyImageEdits(PL, doc, { [st.pageNum]: st.edits[st.pageNum] });
        const one = await PL.PDFDocument.create();
        const [p] = await one.copyPages(doc, [st.pageNum - 1]); one.addPage(p);
        const pdf = await loadPdfJs((await one.save()).buffer);
        if (seq !== st.previewSeq) return;
        await renderPreview({ doc: pdf, pageNum: 1 }, '#preview-editimages', '#wrap-editimages');
      } else await renderPreview(st, '#preview-editimages', '#wrap-editimages');
    } catch (err) { setStatus('editimages', `❌ ${err.message || err}`, 'error'); }
    if (seq === st.previewSeq) drawBoxes();
  };

  const drawBoxes = async () => {
    const imgs = await loadImgs(st.pageNum);
    const pg = await st.doc.getPage(st.pageNum);
    const vp = pg.getViewport({ scale: 1 });
    st.vp = vp;
    $$('.ei-box', wrap()).forEach((b) => b.remove());
    const ed = st.edits[st.pageNum] || {};
    imgs.forEach((img, i) => {
      const e = ed[i] || {};
      if (e.del) return;
      const bb = editedBox(img, e);
      const r = vp.convertToViewportRectangle(bb);
      const x = Math.min(r[0], r[2]), y = Math.min(r[1], r[3]), w = Math.abs(r[2] - r[0]), h = Math.abs(r[3] - r[1]);
      const d = document.createElement('div');
      d.className = 'ei-box' + (st.sel === i ? ' sel' : '') + (isActive(e) ? ' changed' : '');
      // smaller pictures sit on top, so a full-page background never hides the logo on it
      d.style.cssText = `position:absolute;left:${(x / vp.width) * 100}%;top:${(y / vp.height) * 100}%;width:${(w / vp.width) * 100}%;height:${(h / vp.height) * 100}%;z-index:${st.sel === i ? 100000 : Math.max(1, Math.round(90000 - (w * h) / ((vp.width * vp.height) / 90000)))};`;
      d.title = 'Click to select; drag to move; drag the corner to resize';
      if (st.sel === i) { const hd = document.createElement('div'); hd.className = 'ei-handle'; d.appendChild(hd); }
      // drag: move, or resize from the corner handle (keeps proportions)
      d.addEventListener('pointerdown', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        if (st.sel !== i) { st.sel = i; updateReady(); drawBoxes(); return; }
        const rect = wrap().getBoundingClientRect();
        const k = vp.width / rect.width; // page units per screen pixel
        const sx = ev.clientX, sy = ev.clientY;
        const e0 = { ...(cur() || {}) };
        const resizing = ev.target.classList.contains('ei-handle');
        const bw = bb[2] - bb[0], bh = bb[3] - bb[1];
        const move = (mv) => {
          const ddx = (mv.clientX - sx) * k, ddy = (mv.clientY - sy) * k;
          const c = cur();
          if (resizing) {
            const f = Math.max(0.05, ((bw + ddx) / bw + (bh + ddy) / bh) / 2);
            c.scale = (e0.scale || 1) * f;
            // grow from the top-left corner: keep that corner where it is
            c.dx = (e0.dx || 0) + (bw * (f - 1)) / 2; c.dy = (e0.dy || 0) - (bh * (f - 1)) / 2;
          } else { c.dx = (e0.dx || 0) + ddx; c.dy = (e0.dy || 0) - ddy; }
          const nb = editedBox(img, c); const rr = vp.convertToViewportRectangle(nb);
          d.style.left = `${(Math.min(rr[0], rr[2]) / vp.width) * 100}%`; d.style.top = `${(Math.min(rr[1], rr[3]) / vp.height) * 100}%`;
          d.style.width = `${(Math.abs(rr[2] - rr[0]) / vp.width) * 100}%`; d.style.height = `${(Math.abs(rr[3] - rr[1]) / vp.height) * 100}%`;
        };
        const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); updateReady(); refresh(); };
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
      });
      wrap().appendChild(d);
    });
    if (!imgs.length) setStatus('editimages', 'No pictures found on this page. Try another page with the page box above.');
    else setStatus('editimages', st.sel === null ? `${imgs.length} picture${imgs.length > 1 ? 's' : ''} on this page. Click one to edit it.` : 'Drag to move, drag the corner to resize, or use the buttons below.');
  };

  const act = (fn) => () => { const c = cur(); if (!c) return; fn(c); updateReady(); refresh(); };
  $('#ei-fliph').addEventListener('click', act((c) => { c.flipH = !c.flipH; }));
  $('#ei-flipv').addEventListener('click', act((c) => { c.flipV = !c.flipV; }));
  $('#ei-rotate').addEventListener('click', act((c) => { c.rot = ((c.rot || 0) + 90) % 360; }));
  $('#ei-delete').addEventListener('click', act((c) => { c.del = true; st.sel = null; }));
  $('#ei-reset').addEventListener('click', act((c) => { Object.keys(c).forEach((k) => delete c[k]); }));
  $('#ei-replace').addEventListener('change', async () => {
    const f = $('#ei-replace').files[0]; $('#ei-replace').value = '';
    const c = cur(); if (!f || !c) return;
    try {
      let bytes = new Uint8Array(await f.arrayBuffer()); let type = /png/i.test(f.type) ? 'png' : 'jpg';
      if (!/jpe?g|png/i.test(f.type)) { // webp, gif, heic preview ... -> PNG through a canvas
        const bmp = await createImageBitmap(f); const cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height; cv.getContext('2d').drawImage(bmp, 0, 0);
        bytes = new Uint8Array(await (await new Promise((r) => cv.toBlob(r, 'image/png'))).arrayBuffer()); type = 'png';
      }
      c.replace = { bytes, type, mode: $('#ei-stretch').checked ? 'stretch' : 'fit' };
      updateReady(); refresh();
    } catch (_) { setStatus('editimages', '❌ That file is not a picture this browser can read.', 'error'); }
  });
  wrap().addEventListener('pointerdown', (ev) => { if (!ev.target.closest('.ei-box') && st.sel !== null) { st.sel = null; updateReady(); drawBoxes(); } });

  const style = document.createElement('style');
  style.textContent = '.ei-box{outline:1.5px dashed rgba(37,99,235,.7);cursor:pointer;touch-action:none}.ei-box:hover{background:rgba(37,99,235,.08)}.ei-box.changed{outline-color:#10b981}.ei-box.sel{outline:2px solid #2563eb;background:rgba(37,99,235,.06);cursor:move}.ei-handle{position:absolute;right:-7px;bottom:-7px;width:14px;height:14px;background:#2563eb;border:2px solid #fff;border-radius:3px;cursor:nwse-resize}';
  document.head.appendChild(style);

  setupDropzone('editimages', async ([f]) => {
    try {
      st.file = f; st.imgs = {}; st.edits = {}; st.sel = null; hideResult('editimages');
      setStatus('editimages', 'Loading…');
      st.bytes = new Uint8Array(await f.arrayBuffer());
      st.doc = await loadPdfJs(st.bytes.slice(0).buffer);
      st.lib = await PL.PDFDocument.load(st.bytes.slice(0), { updateMetadata: false });
      st.pageNum = 1;
      $('#page-editimages').value = 1; $('#page-editimages').max = st.doc.numPages;
      $('#pages-editimages').textContent = `/ ${st.doc.numPages}`;
      $('#picked-editimages').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
      $('#work-editimages').classList.remove('hidden');
      // open on the first page that has pictures
      for (let n = 1; n <= Math.min(st.doc.numPages, 30); n++) if ((await loadImgs(n)).length) { st.pageNum = n; break; }
      $('#page-editimages').value = st.pageNum;
      await refresh();
    } catch (err) {
      setStatus('editimages', `❌ ${/encrypt|password/i.test(String(err && (err.message || err.name))) ? 'This PDF is password-protected — unlock it first.' : err.message || err}`, 'error');
    }
    updateReady();
  });
  $('#page-editimages').addEventListener('change', async () => {
    if (!st.doc) return;
    st.pageNum = Math.min(Math.max(1, +$('#page-editimages').value || 1), st.doc.numPages);
    $('#page-editimages').value = st.pageNum; st.sel = null; updateReady();
    await refresh();
  });
  $('#btn-editimages').addEventListener('click', async () => {
    const btn = $('#btn-editimages'); btn.disabled = true; hideResult('editimages');
    try {
      setStatus('editimages', 'Saving…');
      const doc = await PL.PDFDocument.load(st.bytes.slice(0), { updateMetadata: false });
      const n = await applyImageEdits(PL, doc, st.edits);
      const bytes = await doc.save({ useObjectStreams: true });
      showResult('editimages', bytes, `${baseName(st.file.name)}_edited.pdf`, 'application/pdf', `${n} picture${n > 1 ? 's' : ''} changed · page kept as it was otherwise · ${fmtBytes(bytes.length)}`);
      setStatus('editimages', '');
    } catch (err) { setStatus('editimages', `❌ ${err.message || err}`, 'error'); }
    updateReady();
  });
}
