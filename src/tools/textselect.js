// Selecting text in the PDF Editor. One click selects a line or box, a second click (or Enter) opens it for typing.
// Selected text can be moved, nudged, duplicated, copied, aligned and deleted, one or several at a time.
// What is selected is remembered by its box, or by its place, because every change re-reads the page.
import { T, icon } from '../toolstore.js';
import { showKey } from './vectoredit.js';
import { newBoxId, joinRows } from './textboxes.js';
import { leaderAt } from './formline.js';

export const ALIGN = [['left', T('Align left edges', 'จัดขอบซ้ายให้ตรงกัน')], ['center', T('Align centres', 'จัดกึ่งกลางให้ตรงกัน')], ['right', T('Align right edges', 'จัดขอบขวาให้ตรงกัน')], ['row', T('Put on the same line', 'จัดให้อยู่บรรทัดเดียวกัน')]];
const LINES = { left: 'M4 4v16M8 8h12M8 16h7', center: 'M12 4v16M6 8h12M8 16h8', right: 'M20 4v16M4 8h12M9 16h7', row: 'M4 18h16M6 8h4v6H6zM14 8h4v6h-4z' };

// ed: what the editor lends us (its state, page reading and writing, bars and typing box)
export function makeTextSelect(ed) {
  const { $, $$, st, phone, pageEl, view, commit, writeLines, getSegs, getFonts, inkColor, lineBox, beginEdit, endEdit, setZoom, setTool, placeBar, undock, keepInView, dropPicture, snap, clearGuides, menuOpen, toast, idle, writing } = ed;

  const refOf = (s) => (s.box ? { box: s.box } : { x: s.line.x, base: s.line.base, text: s.text });
  const isRef = (q, s) => (q.box || s.box ? q.box === s.box : Math.abs(q.x - s.line.x) < 0.6 && Math.abs(q.base - s.line.base) < 0.6 && q.text === s.text);
  const isSel = (n, s) => st.selN === n && st.selText.some((q) => isRef(q, s));
  const liveSegs = async (n) => joinRows(await getSegs(n));
  const liveSel = async () => (st.selText.length ? (await liveSegs(st.selN)).filter((s) => isSel(st.selN, s)) : []);
  const unread = (s) => s.hidden || /\u0000/.test(s.text);
  const cannotMove = () => toast('This line has characters the PDF does not name. Click it and retype them before moving it.', 'warn');

  // ---- the bar
  const bar = document.createElement('div'); bar.id = 'pe-selbar'; bar.className = 'pe-float'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', T('Selected text', 'ข้อความที่เลือก'));
  bar.innerHTML = `<span class="pe-count"></span><button type="button" data-sel="edit">${icon('pencil-line')}${T('Edit', 'แก้ไข')}</button><button type="button" data-sel="dup" title="Ctrl+D">${icon('copy')}${T('Duplicate', 'ทำสำเนา')}</button>${ALIGN.map(([k, l]) => `<button type="button" data-sel="${k}" data-many title="${l}" aria-label="${l}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${LINES[k]}"/></svg></button>`).join('')}<button type="button" class="danger" data-sel="del" title="Delete">${T('Delete', 'ลบ')}</button>`;
  document.body.appendChild(bar);
  bar.addEventListener('mousedown', (e) => e.preventDefault()); // keeps the cursor where it is; stopping pointerdown would also stop taps in Safari
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sel]'); if (!b) return; const k = b.dataset.sel;
    if (k === 'edit') editSel(); else if (k === 'dup') duplicateSel(); else if (k === 'del') deleteSel(); else alignSel(k);
  });
  function hideSelBar() { bar.classList.remove('show'); undock(); }
  function showSelBar() {
    const p = pageEl(st.selN); const on = p ? $$('.pe-line.sel', p.ov) : [];
    if (!on.length || document.body.classList.contains('pe-dragging')) { hideSelBar(); return; }
    const rs = on.map((d) => d.getBoundingClientRect()); const many = on.length > 1;
    $('.pe-count', bar).hidden = !many; $('.pe-count', bar).textContent = many ? T(`${on.length} selected`, `เลือก ${on.length} รายการ`) : '';
    $('[data-sel=edit]', bar).hidden = many; $$('[data-many]', bar).forEach((b) => { b.hidden = !many; });
    placeBar(bar, { left: Math.min(...rs.map((r) => r.left)), top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)) });
  }

  // ---- what is selected
  function paintSel() { $$('.pe-line').forEach((d) => d.classList.toggle('sel', isSel(d._n, d._seg))); if (st.selText.length) showSelBar(); else hideSelBar(); }
  function select(n, segs, add = false) { // add: true adds, 'toggle' also takes out what was selected
    dropPicture();
    const old = add && st.selN === n ? st.selText : [];
    const kept = old.filter((q) => !(add === 'toggle' && segs.some((s) => isRef(q, s))));
    st.selN = n; st.selText = [...kept, ...segs.filter((s) => !old.some((q) => isRef(q, s))).map(refOf)];
    const a = document.activeElement; if (a && a !== document.body && a.closest('#pe-app, .pe-float')) a.blur(); // Enter must reach the text, not a button
    paintSel();
  }
  function clearSel() { flushNudge(); if (!st.selText.length) return; st.selText = []; paintSel(); }

  // ---- typing
  // changes still being written move the page's text, so they finish first
  async function startEdit(n, s) {
    flushNudge();
    if (st.editing) await endEdit(true);
    if (writing()) { const ref = refOf(s); await idle(); s = (await liveSegs(n)).find((q) => isRef(ref, q)); if (!s || st.editing) return; }
    clearSel(); beginEdit(n, s);
  }
  async function editSel() { const n = st.selN; flushNudge(); if (writing()) await idle(); const l = await liveSel(); if (l.length === 1) startEdit(n, l[0]); }
  async function fillLine(n, x, y, s, touch) { // on a dotted line
    // a phone opens its keyboard only during the tap itself: a hidden field holds it until the box is ready
    let hold = null;
    if (touch) { hold = document.createElement('input'); hold.setAttribute('aria-hidden', 'true'); hold.style.cssText = 'position:fixed;top:40%;left:0;width:1px;height:1px;opacity:0;border:0;font-size:16px'; document.body.appendChild(hold); hold.focus({ preventScroll: true }); }
    try {
      if (st.editing) await endEdit(true);
      if (writing()) await idle();
      await zoomForTouch(n, s); await getSegs(n); clearSel(); beginEdit(n, null, [x, y]);
    } finally { if (hold) hold.remove(); }
  }
  // on a phone a whole page is too small to read or type in: come closer to the text first
  async function zoomForTouch(n, s) {
    if (!phone() || st.zoom * s.size >= 13) return;
    setZoom(16 / s.size); const p = pageEl(n), z = st.zoom;
    view().scrollTop = p.el.offsetTop + s.line.base * z - 140; view().scrollLeft = p.el.offsetLeft + s.line.x * z - 24;
    for (let i = 0; i < 60 && !(p.rendered && !p.task && Math.abs(p.cv.width - p.vp1.width * z * (p.dpr || 1)) < 3); i++) await new Promise((r) => setTimeout(r, 50));
  }

  // ---- changes: every selected line in one step, so one Undo takes it back
  // the lines are fixed now, even if the selection changes before the page is written
  async function change(label, make, gone = false) {
    const n = st.selN, refs = st.selText; let stop = false;
    if (!refs.length) return false;
    await idle();
    const list = (await liveSegs(n)).filter((s) => refs.some((q) => isRef(q, s))); if (!list.length) return false;
    if (!gone && list.some(unread)) { cannotMove(); stop = true; }
    if (stop) return false;
    const items = await make(list, n); items.forEach((it) => { it.box = it.box || it.s.box || newBoxId(); });
    const info = await commit(label, async (doc) => { const r = await writeLines(doc, n, items); if (st.selText === refs) st.selText = gone ? [] : items.map((it) => ({ box: it.box })); return r; }, [n]);
    if (!st.selText.length) hideSelBar();
    if (info && info.raster) toast('This page could not be edited as text, so it was re-drawn as a sharp image with searchable text.', 'warn');
    return !!info;
  }
  const same = (s, dx = 0, dy = 0) => ({ s, e: { text: s.text, size: s.size, bold: s.bold, align: 'auto', color: null, dx, dy } });
  const moveSel = (dx, dy) => change('Moving text…', (list) => list.map((s) => same(s, dx, dy)));
  function deleteSel() { flushNudge(); return change('Deleting text…', (list) => list.map((s) => ({ s, e: { text: '', size: s.size, bold: s.bold, align: 'auto', color: null } })), true); }
  function alignSel(k) {
    flushNudge();
    return change('Moving text…', (list) => {
      const L = Math.min(...list.map((s) => s.line.x)), R = Math.max(...list.map((s) => s.line.x + s.line.w)), top = Math.min(...list.map((s) => s.line.base));
      return list.map((s) => (k === 'row' ? same(s, 0, top - s.line.base) : same(s, k === 'left' ? L - s.line.x : k === 'right' ? R - s.line.x - s.line.w : (L + R - s.line.w) / 2 - s.line.x, 0)));
    });
  }
  // a copy of a line: a new box with the same words, font, size and colour
  const inkOf = async (n, s) => { const h = s.own && ((st.shows || {})[n] || []).find((q) => s.own.has(showKey(q))); return (h && h.color) || inkColor(n, s); };
  const twin = (s, color, dx, dy) => ({ s: { ...s, id: 'new', isNew: true, tpl: s, box: null, own: null, rows: null, row: 0 }, e: { text: s.text, size: s.size, bold: s.bold, align: s.autoAlign, color, dx, dy }, box: newBoxId() });
  function shiftFor(n, list) { // just under the original, or over it at the foot of the page
    const bs = list.map(lineBox); const top = Math.min(...bs.map((b) => b.y)), bottom = Math.max(...bs.map((b) => b.y + b.h)); const d = bottom - top + 2;
    return bottom + d < pageEl(n).vp1.height ? d : -d;
  }
  function duplicateSel() { flushNudge(); return change('Adding text…', async (list, n) => { const dy = shiftFor(n, list); const out = []; for (const s of list) out.push(twin(s, await inkOf(n, s), 0, dy)); return out; }); }

  // ---- copy and paste: the plain words also go to the computer's clipboard
  let clip = null;
  const wordsOf = (list) => list.map((s) => s.text.replace(/\u0000/g, '')).join('\n');
  async function copySel(button = false) {
    flushNudge(); await idle(); const n = st.selN; const list = await liveSel(); if (!list.length) return;
    const c = { n, doc: st.docId, text: wordsOf(list), times: 0, items: [] };
    for (const s of list) c.items.push({ s, color: await inkOf(n, s) });
    clip = c;
    if (button) navigator.clipboard.writeText(c.text).then(() => toast('Copied.'), () => toast('Copy was not allowed.', 'warn'));
  }
  async function pasteBoxes() {
    const c = clip; flushNudge(); await idle(); const n = st.cur; const fonts = await getFonts(); await getSegs(n); c.times++;
    const here = c.n === n && c.doc === st.docId; const dy = here ? shiftFor(n, c.items.map((i) => i.s)) * c.times : 0; const H = pageEl(n).vp1.height;
    const items = c.items.map(({ s, color }) => {
      // the font is looked up again: the page was written since, or this is another document
      const it = twin({ ...s, emb: fonts.byRawName(s.rawName) || null, fontRef: null }, color, 0, dy);
      const b = lineBox(s); it.e.dy = Math.max(-b.y, Math.min(H - b.h - 4 - b.y, dy)); return it;
    });
    setTool('edit');
    await commit('Adding text…', async (doc) => { const r = await writeLines(doc, n, items); st.selN = n; st.selText = items.map((it) => ({ box: it.box })); return r; }, [n]);
  }
  const inText = (e) => { const t = e.target; return !!(t && t.closest && t.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])')); };
  ['copy', 'cut'].forEach((ev) => document.addEventListener(ev, (e) => {
    const marked = window.getSelection(); if (!st.selText.length || inText(e) || (marked && !marked.isCollapsed)) return;
    const p = pageEl(st.selN); const words = p ? wordsOf($$('.pe-line.sel', p.ov).map((d) => d._seg)) : ''; if (!words) return;
    e.clipboardData.setData('text/plain', words); e.preventDefault();
    const job = copySel(); if (ev === 'cut') job.then(deleteSel); else toast('Copied.');
  }));
  document.addEventListener('paste', (e) => {
    if (!st.bytes || !clip || inText(e) || $('.pe-modal.show')) return;
    const words = (e.clipboardData.getData('text/plain') || '').replace(/\r\n?/g, '\n').trim();
    if (words ? words !== clip.text.trim() : e.clipboardData.files.length) return; // something newer was copied elsewhere
    e.preventDefault(); pasteBoxes();
  });

  // ---- keys. Arrow steps are collected and written once.
  const nud = { dx: 0, dy: 0, t: null };
  function flushNudge() { if (!nud.t) return; clearTimeout(nud.t); nud.t = null; const { dx, dy } = nud; nud.dx = 0; nud.dy = 0; if (dx || dy) moveSel(dx, dy); }
  document.addEventListener('keydown', (e) => {
    if (!st.bytes || !st.selText.length || st.editing || inText(e) || $('.pe-modal.show') || menuOpen()) return;
    const mod = e.ctrlKey || e.metaKey; let run = null;
    if (e.key === 'Escape') run = clearSel;
    else if (e.key === 'Delete' || e.key === 'Backspace') run = deleteSel;
    else if (mod && e.key.toLowerCase() === 'd') run = duplicateSel;
    else if ((e.key === 'Enter' || e.key === 'F2') && !mod && !(e.target.closest && e.target.closest('button,a'))) run = editSel;
    else if (/^Arrow/.test(e.key) && !mod && !e.altKey) {
      run = () => {
        const step = e.shiftKey ? 10 : 1; const k = e.key.slice(5);
        nud.dx += k === 'Left' ? -step : k === 'Right' ? step : 0; nud.dy += k === 'Up' ? -step : k === 'Down' ? step : 0;
        clearTimeout(nud.t); nud.t = setTimeout(flushNudge, 350);
        $$('.pe-line.sel').forEach((d) => { d.style.transform = `translate(${nud.dx * st.zoom}px, ${nud.dy * st.zoom}px)`; }); showSelBar();
      };
    }
    if (run) { e.preventDefault(); e.stopImmediatePropagation(); run(); }
  });

  // a click anywhere else on the page lets go of the selection (with a finger: a tap, not a scroll)
  const letGo = (e) => { if (st.selText.length && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.target.closest('.pe-line')) clearSel(); };
  view().addEventListener('pointerdown', (e) => { finger = e.pointerType === 'touch'; if (e.button === 0 && !finger) letGo(e); }, true);
  let finger = false; // Safari does not say on the click itself whether it was a finger
  let tapped = 0; // the click that follows a tap on text can land beside it, once the page has come closer
  view().addEventListener('click', (e) => { if (finger && Date.now() - tapped > 700) letGo(e); }, true);
  // the mouse press a phone sends after a tap would take the cursor out of the box that just opened
  view().addEventListener('mousedown', (e) => { if (Date.now() - tapped < 700 && !e.target.closest('.pe-edit')) e.preventDefault(); }, true);
  const track = (move, up, cancel) => {
    const off = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel); return off;
  };

  // drag over an empty part of the page: everything the frame touches is selected
  function marquee(e, n) {
    const p = pageEl(n), o = p.ov.getBoundingClientRect(), z = st.zoom; const x0 = e.clientX - o.left, y0 = e.clientY - o.top; const add = e.shiftKey || e.ctrlKey || e.metaKey; let d = null, b = null;
    const move = (m) => {
      const x1 = m.clientX - o.left, y1 = m.clientY - o.top; if (!d && Math.hypot(x1 - x0, y1 - y0) < 6) return;
      if (!d) { d = document.createElement('div'); d.className = 'pe-marq'; p.ov.appendChild(d); document.body.classList.add('pe-dragging'); }
      b = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }; d.style.cssText = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`;
    };
    const end = () => { off(); document.body.classList.remove('pe-dragging'); if (d) d.remove(); };
    const up = () => {
      end(); if (!d) return;
      const hit = $$('.pe-line', p.ov).map((q) => q._seg).filter((s) => { const q = lineBox(s); return q.x * z < b.x + b.w && (q.x + q.w) * z > b.x && q.y * z < b.y + b.h && (q.y + q.h) * z > b.y; });
      if (hit.length) select(n, hit, add);
    };
    const off = track(move, up, end);
  }

  // press on a line: a click selects, edits or fills in; a drag moves it, with the rest of the selection
  function linePointer(e, n, s, d) {
    if (e.button > 0 || st.tool !== 'edit') return;
    const was = isSel(n, s), add = e.shiftKey || e.ctrlKey || e.metaKey, touch = e.pointerType === 'touch';
    e.stopPropagation(); if (!touch || was) e.preventDefault();
    if (st.editing) endEdit(true);
    flushNudge();
    const p = pageEl(n), z = st.zoom, sx = e.clientX, sy = e.clientY, o = p.ov.getBoundingClientRect();
    const all = was ? $$('.pe-line.sel', p.ov).map((q) => q._seg) : [s];
    const box = lineBox(s), baseOff = s.line.base - box.y;
    let parts = null, far = false, dx = 0, dy = 0;
    const move = (mv) => {
      let mx = (mv.clientX - sx) / z, my = (mv.clientY - sy) / z;
      if (!parts) {
        if (Math.hypot(mv.clientX - sx, mv.clientY - sy) < (touch ? 9 : 5)) return;
        if (touch && !was) { far = true; return; } // a swipe over text scrolls the page; only selected text is dragged
        if (all.some(unread)) { end(); cannotMove(); return; }
        const k = p.dpr || 1;
        parts = all.map((q) => {
          const b = lineBox(q), W = Math.max(1, Math.ceil(b.w * z * k)), H = Math.max(1, Math.ceil(b.h * z * k));
          const g = document.createElement('canvas'); g.className = 'pe-ghost'; g.width = W; g.height = H;
          try { g.getContext('2d').drawImage(p.cv, b.x * z * k, b.y * z * k, W, H, 0, 0, W, H); } catch (_) { /* outline only */ }
          g.style.cssText = `left:${b.x * z}px;top:${b.y * z}px;width:${b.w * z}px;height:${b.h * z}px`;
          const c = document.createElement('div'); c.className = 'pe-ghostsrc'; c.style.cssText = g.style.cssText;
          p.ov.append(c, g); return { b, g, c };
        });
        d.classList.add('dim'); document.body.classList.add('pe-dragging'); hideSelBar();
      }
      if (mv.shiftKey) { if (Math.abs(mx) > Math.abs(my)) my = 0; else mx = 0; }
      const sn = snap(n, { x: box.x + mx, y: box.y + my, w: box.w, h: box.h, ys: [baseOff] }, all, mv.altKey);
      dx = sn.x - box.x; dy = sn.y - box.y;
      parts.forEach(({ b, g }) => { g.style.left = `${(b.x + dx) * z}px`; g.style.top = `${(b.y + dy) * z}px`; });
    };
    const end = () => { off(); if (!parts) return; parts.forEach(({ g, c }) => { g.remove(); c.remove(); }); clearGuides(); d.classList.remove('dim'); document.body.classList.remove('pe-dragging'); };
    const up = async () => {
      end();
      if (parts) {
        if (!was) select(n, [s]);
        if (Math.abs(dx) < 0.3 && Math.abs(dy) < 0.3) paintSel(); else await moveSel(dx, dy);
        return;
      }
      if (far) return;
      if (touch) tapped = Date.now();
      if (add) { select(n, [s], 'toggle'); return; }
      if (was && st.selText.length === 1) { startEdit(n, s); return; }
      const x = (sx - o.left) / z, y = (sy - o.top) / z;
      if (!was && leaderAt([s], x, y)) { fillLine(n, x, y, s, touch); return; } // the dots of a form: write on them
      select(n, [s]);
      if (touch) { await zoomForTouch(n, s); const q = $('.pe-line.sel', p.ov); if (q) keepInView(q, bar); }
    };
    const off = track(move, up, () => { end(); if (st.selText.length) showSelBar(); }); // cancelled: the browser took the finger for scrolling
  }
  return { isSel, select, clearSel, showSelBar, startEdit, duplicateSel, deleteSel, alignSel, copySel, marquee, linePointer };
}
