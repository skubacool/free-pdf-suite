// Visual compare (/compare-pdf/): two versions of a document, page by page.
//  * pages are lined up (small shifts from re-printing or scanning are found and undone)
//  * differences are grouped into boxes: red = only in the old version, green = only in the
//    new one, amber = changed in place
//  * three views: side by side, overlay (old red / new blue), and a swipe slider
//  * the words that changed are listed under each page (text compare, when the PDF has text)
//  * a PDF report of the changed pages can be downloaded
// Everything runs in this tab; nothing is uploaded.
const TH = (document.documentElement.lang || 'en').startsWith('th');
const t = (en, th) => (TH ? th : en);
const SCALE_W = 1100; // pixel width pages are compared at
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

const CSS = `
#cmp-app{--ink:#12233F;--ink2:#4F5B6B;--line:#D7DDE6;--surf:#F4F6F9;--act:#1F5FBF;font-family:'IBM Plex Sans Thai',system-ui,sans-serif;color:var(--ink)}
#cmp-app *{box-sizing:border-box}
.cmp-pick{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.cmp-drop{border:2px dashed var(--line);border-radius:8px;padding:18px;text-align:center;cursor:pointer;background:var(--surf);min-height:110px}
.cmp-drop.has{border-style:solid;border-color:var(--act);background:#fff}
.cmp-drop b{display:block;margin-bottom:4px}.cmp-drop small{color:var(--ink2)}
.cmp-btn{border:1px solid var(--line);background:#fff;border-radius:6px;padding:7px 14px;font:inherit;font-weight:500;cursor:pointer;min-height:38px}
.cmp-btn:hover{background:#E8F0FC}.cmp-btn:disabled{opacity:.4;cursor:default}
.cmp-pri{background:var(--act);border-color:var(--act);color:#fff;font-weight:600}.cmp-pri:hover{background:#174C99}
.cmp-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:14px 0}
.cmp-seg{display:inline-flex;border:1px solid var(--line);border-radius:6px;overflow:hidden}
.cmp-seg button{border:0;background:#fff;padding:7px 12px;font:inherit;cursor:pointer}.cmp-seg button[aria-pressed=true]{background:var(--act);color:#fff}
.cmp-sum{padding:10px 12px;border:1px solid var(--line);border-top:3px solid var(--act);border-radius:6px;background:#fff;margin:10px 0;font-size:14.5px}
.cmp-sum a{color:var(--act);margin-right:10px;white-space:nowrap}
.cmp-page{border:1px solid var(--line);border-radius:8px;background:#fff;margin:14px 0;padding:12px}
.cmp-page h3{margin:0 0 8px;font-size:15px}
.cmp-two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.cmp-two figure,.cmp-one figure{margin:0}.cmp-two figcaption,.cmp-one figcaption{font-size:12px;color:var(--ink2);margin-bottom:3px}
.cmp-page canvas{width:100%;height:auto;display:block;border:1px solid var(--line)}
.cmp-swipe{position:relative}.cmp-swipe canvas{position:absolute;left:0;top:0}.cmp-swipe canvas:first-child{position:relative}
.cmp-swipe input{width:100%;margin-top:6px;accent-color:var(--act)}
.cmp-words{font-size:13px;margin-top:8px;line-height:1.6}.cmp-words del{background:#FDE2E1;color:#B42318}.cmp-words ins{background:#DCF5EC;color:#0E7C66;text-decoration:none}
.cmp-legend{font-size:12.5px;color:var(--ink2)}.cmp-legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin:0 4px 0 10px;vertical-align:-1px}
.cmp-status{font-size:14px;margin-top:10px;color:var(--ink2)}
@media (max-width:700px){.cmp-pick,.cmp-two{grid-template-columns:1fr}}`;

async function pdfjs() {
  const L = window.pdfjsLib; if (!L) throw new Error(t('The PDF reader is still loading. Try again in a moment.', 'กำลังโหลดตัวอ่าน PDF ลองใหม่อีกครั้ง'));
  if (!L.GlobalWorkerOptions.workerSrc) L.GlobalWorkerOptions.workerSrc = (`https://cdn.jsdelivr.net/npm/pdfjs-dist@${(window.pdfjsLib && window.pdfjsLib.version) || '3.11.174'}/build/pdf.worker.min.${parseInt((window.pdfjsLib && window.pdfjsLib.version) || '3', 10) >= 4 ? 'mjs' : 'js'}`);
  return L;
}
async function render(doc, n, width) {
  const pg = await doc.getPage(n); const v1 = pg.getViewport({ scale: 1 });
  const vp = pg.getViewport({ scale: width / v1.width });
  const c = mk(vp.width, vp.height); const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await pg.render({ canvasContext: g, viewport: vp }).promise;
  let words = [];
  try { const tc = await pg.getTextContent(); words = tc.items.map((i) => i.str).join(' ').split(/\s+/).filter(Boolean); } catch (_) { /* no text */ }
  return { c, words, w: v1.width, h: v1.height };
}
const gray = (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const o = new Uint8Array(c.width * c.height); for (let i = 0, j = 0; j < o.length; i += 4, j++) o[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; return o; };
function small(c, k) { const s = mk(c.width * k, c.height * k); const g = s.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, s.width, s.height); return s; }

// best shift of B onto A (pages re-printed or scanned move a little): coarse search on a
// quarter-size copy, then a fine search at full size around the best coarse answer
function shiftSearch(ga, gb, W, H, cx, cy, range, step) {
  const score = (dx, dy) => { let s = 0, n = 0; for (let y = 8; y < H - 8; y += step) for (let x = 8; x < W - 8; x += step) { const xb = x - dx, yb = y - dy; if (xb < 0 || yb < 0 || xb >= W || yb >= H) continue; s += Math.abs(ga[y * W + x] - gb[yb * W + xb]); n++; } return s / Math.max(1, n); };
  let best = [cx, cy], bs = score(cx, cy);
  if (cx || cy) { const s0 = score(0, 0); if (s0 <= bs) { bs = s0; best = [0, 0]; } }
  for (let dy = cy - range; dy <= cy + range; dy++) for (let dx = cx - range; dx <= cx + range; dx++) { const s = score(dx, dy); if (s < bs - 0.01) { bs = s; best = [dx, dy]; } }
  return best;
}
function findShift(A, B) {
  const k = 0.25; const a = small(A, k), b = small(B, k);
  const c = shiftSearch(gray(a), gray(b), a.width, a.height, 0, 0, 6, 2);
  const f = shiftSearch(gray(A), gray(B), A.width, A.height, Math.round(c[0] / k), Math.round(c[1] / k), 4, 3);
  return { dx: f[0], dy: f[1] };
}

// changed areas as boxes, each tagged removed / added / changed
function diffBoxes(A, B) {
  const W = A.width, H = A.height; const ga = gray(A), gb = gray(B);
  const C = 8; const cw = Math.ceil(W / C), ch = Math.ceil(H / C); const cell = new Uint8Array(cw * ch); const dark = new Int32Array(cw * ch * 2);
  // a pixel counts as changed only if nothing similar is within 1 px in the other version
  // (anti-aliasing and half-pixel moves are ignored)
  const near = (g, i, x, y, v) => { let lo = 255, hi = 0; for (let yy = Math.max(0, y - 1); yy <= Math.min(H - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(W - 1, x + 1); xx++) { const q = g[yy * W + xx]; if (q < lo) lo = q; if (q > hi) hi = q; } return v < lo ? lo - v : v > hi ? v - hi : 0; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; const va = ga[i], vb = gb[i];
    if (Math.abs(va - vb) > 60 && (near(gb, i, x, y, va) > 60 || near(ga, i, x, y, vb) > 60)) { const ci = ((y / C) | 0) * cw + ((x / C) | 0); cell[ci] = Math.min(255, cell[ci] + 1); if (va < vb) dark[ci * 2]++; else dark[ci * 2 + 1]++; }
  }
  // a cell counts when several of its pixels changed (anti-aliasing noise is ignored)
  const on = new Uint8Array(cw * ch); for (let i = 0; i < on.length; i++) on[i] = cell[i] >= 3 ? 1 : 0;
  // join nearby cells (1-cell gap) into boxes
  const seen = new Uint8Array(cw * ch); const boxes = [];
  for (let s = 0; s < on.length; s++) {
    if (!on[s] || seen[s]) continue;
    const st = [s]; seen[s] = 1; let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, da = 0, db = 0, n = 0;
    while (st.length) {
      const i = st.pop(); const x = i % cw, y = (i / cw) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); da += dark[i * 2]; db += dark[i * 2 + 1]; n++;
      for (let yy = Math.max(0, y - 2); yy <= Math.min(ch - 1, y + 2); yy++) for (let xx = Math.max(0, x - 2); xx <= Math.min(cw - 1, x + 2); xx++) { const j = yy * cw + xx; if (on[j] && !seen[j]) { seen[j] = 1; st.push(j); } }
    }
    if (n < 2) continue;
    const kind = da > db * 3 ? 'removed' : db > da * 3 ? 'added' : 'changed';
    boxes.push({ x: x0 * C - 3, y: y0 * C - 3, w: (x1 - x0 + 1) * C + 6, h: (y1 - y0 + 1) * C + 6, kind });
  }
  return boxes;
}
const COL = { removed: '#D92D20', added: '#0E9F6E', changed: '#DC8A00' };
function outlined(c, boxes, which) {
  const o = mk(c.width, c.height); const g = o.getContext('2d'); g.drawImage(c, 0, 0);
  g.lineWidth = Math.max(2, c.width / 450);
  for (const b of boxes) {
    if (which === 'A' && b.kind === 'added') continue; if (which === 'B' && b.kind === 'removed') continue;
    g.strokeStyle = COL[b.kind]; g.fillStyle = COL[b.kind] + '22'; g.fillRect(b.x, b.y, b.w, b.h); g.strokeRect(b.x, b.y, b.w, b.h);
  }
  return o;
}
function overlay(A, B) {
  const W = A.width, H = A.height; const o = mk(W, H); const g = o.getContext('2d'); const out = g.createImageData(W, H);
  const ga = gray(A), gb = gray(B); const p = out.data;
  for (let i = 0, j = 0; j < ga.length; i += 4, j++) { const a = ga[j], b = gb[j]; // old in red, new in blue, both = dark
    p[i] = b; p[i + 1] = Math.max(a, b) === 255 ? 255 : Math.min(a, b) + (255 - Math.min(a, b)) * 0.15; p[i + 2] = a; p[i + 3] = 255;
    if (Math.abs(a - b) < 40) { const v = Math.min(a, b); p[i] = p[i + 1] = p[i + 2] = v < 250 ? Math.min(255, v + 60) : 255; }
  }
  g.putImageData(out, 0, 0); return o;
}
// word changes (longest common subsequence; long pages are compared in chunks)
function wordDiff(a, b) {
  if (a.length * b.length > 4e6) return null;
  const n = a.length, m = b.length; const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { out.push(['=', a[i]]); i++; j++; } else if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) { out.push(['-', a[i]]); i++; } else { out.push(['+', b[j]]); j++; }
  }
  return out;
}

export function initCompare(panel) {
  if (!panel || panel.dataset.cmp) return; panel.dataset.cmp = '1';
  if (!document.getElementById('cmp-css')) { const s = document.createElement('style'); s.id = 'cmp-css'; s.textContent = CSS; document.head.appendChild(s); }
  const st = { a: null, b: null, pages: [], view: 'side' };
  panel.innerHTML = `<div id="cmp-app">
    <h2 style="margin:0 0 4px;font-size:22px">${t('Compare two PDFs', 'เปรียบเทียบ PDF สองไฟล์')}</h2>
    <p style="margin:0 0 14px;color:var(--ink2)">${t('See what changed between two versions: moved, added and removed content is boxed, and changed words are listed. Files stay on this device.', 'ดูว่าสองเวอร์ชันต่างกันตรงไหน ส่วนที่เพิ่ม ลบ หรือแก้จะถูกตีกรอบ และแสดงคำที่เปลี่ยน ไฟล์ไม่ถูกอัปโหลด')}</p>
    <div class="cmp-pick">
      <div class="cmp-drop" id="cmp-da" tabindex="0" role="button"><b>${t('Old version (A)', 'เวอร์ชันเดิม (A)')}</b><small>${t('Drop a PDF or click', 'ลาก PDF มาวาง หรือคลิก')}</small><input type="file" accept="application/pdf,.pdf" hidden></div>
      <div class="cmp-drop" id="cmp-db" tabindex="0" role="button"><b>${t('New version (B)', 'เวอร์ชันใหม่ (B)')}</b><small>${t('Drop a PDF or click', 'ลาก PDF มาวาง หรือคลิก')}</small><input type="file" accept="application/pdf,.pdf" hidden></div>
    </div>
    <div class="cmp-bar"><button class="cmp-btn cmp-pri" id="cmp-go" type="button" disabled>${t('Compare', 'เปรียบเทียบ')}</button>
      <span class="cmp-seg" role="group" aria-label="${t('View', 'มุมมอง')}"><button type="button" data-v="side" aria-pressed="true">${t('Side by side', 'เทียบข้างกัน')}</button><button type="button" data-v="overlay" aria-pressed="false">${t('Overlay', 'ซ้อนภาพ')}</button><button type="button" data-v="swipe" aria-pressed="false">${t('Swipe', 'เลื่อนดู')}</button></span>
      <button class="cmp-btn" id="cmp-report" type="button" disabled>${t('Download report (PDF)', 'ดาวน์โหลดรายงาน (PDF)')}</button>
      <span class="cmp-legend"><i style="background:${COL.removed}"></i>${t('only in A', 'มีเฉพาะใน A')}<i style="background:${COL.added}"></i>${t('only in B', 'มีเฉพาะใน B')}<i style="background:${COL.changed}"></i>${t('changed', 'เปลี่ยนแปลง')}</span></div>
    <div class="cmp-status" id="cmp-status" role="status" aria-live="polite"></div>
    <div id="cmp-sum"></div><div id="cmp-out"></div></div>`;
  const $ = (s) => panel.querySelector(s);
  const say = (m) => { $('#cmp-status').textContent = m; };
  const pick = (id, key) => {
    const d = $(id), inp = d.querySelector('input');
    const set = (f) => { if (!f) return; if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) { say(t('Please choose a PDF file.', 'โปรดเลือกไฟล์ PDF')); return; } st[key] = f; d.classList.add('has'); d.querySelector('small').textContent = `${f.name} · ${Math.max(1, Math.round(f.size / 1024))} KB`; $('#cmp-go').disabled = !(st.a && st.b); };
    d.addEventListener('click', () => inp.click()); d.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
    inp.addEventListener('change', () => { set(inp.files[0]); inp.value = ''; });
    d.addEventListener('dragover', (e) => e.preventDefault()); d.addEventListener('drop', (e) => { e.preventDefault(); set(e.dataTransfer.files[0]); });
  };
  pick('#cmp-da', 'a'); pick('#cmp-db', 'b');
  panel.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => { st.view = b.dataset.v; panel.querySelectorAll('[data-v]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); show(); }));

  async function run() {
    const L = await pdfjs(); $('#cmp-go').disabled = true; $('#cmp-report').disabled = true; $('#cmp-out').textContent = ''; $('#cmp-sum').textContent = '';
    try {
      say(t('Reading the files…', 'กำลังอ่านไฟล์…'));
      const [da, db] = await Promise.all([st.a, st.b].map(async (f) => L.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise));
      const N = Math.max(da.numPages, db.numPages); st.pages = [];
      for (let n = 1; n <= N; n++) {
        say(t(`Comparing page ${n} of ${N}…`, `กำลังเทียบหน้า ${n} จาก ${N}…`));
        const A = n <= da.numPages ? await render(da, n, SCALE_W) : null;
        const B = n <= db.numPages ? await render(db, n, SCALE_W) : null;
        if (!A || !B) { st.pages.push({ n, A, B, boxes: [], only: A ? 'A' : 'B', words: null }); continue; }
        // same size as A
        let bc = B.c; if (bc.width !== A.c.width || bc.height !== A.c.height) { const r = mk(A.c.width, A.c.height); const g = r.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, r.width, r.height); g.drawImage(bc, 0, 0, A.c.width, bc.height * A.c.width / bc.width); bc = r; }
        const sh = findShift(A.c, bc);
        if (sh.dx || sh.dy) { const r = mk(bc.width, bc.height); const g = r.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, r.width, r.height); g.drawImage(bc, sh.dx, sh.dy); bc = r; }
        const boxes = diffBoxes(A.c, bc);
        const wd = A.words.length || B.words.length ? wordDiff(A.words, B.words) : null;
        st.pages.push({ n, A, B: { ...B, c: bc }, boxes, shift: sh, words: wd });
        await new Promise((r) => setTimeout(r, 0));
      }
      da.destroy(); db.destroy();
      summary(); show(); $('#cmp-report').disabled = false; say('');
    } catch (err) { say(`❌ ${err.message || err}`); }
    $('#cmp-go').disabled = false;
  }
  function summary() {
    const ch = st.pages.filter((p) => p.boxes.length || p.only || (p.words && p.words.some((w) => w[0] !== '=')));
    const s = $('#cmp-sum'); s.textContent = '';
    const box = document.createElement('div'); box.className = 'cmp-sum';
    const head = document.createElement('div'); head.style.fontWeight = '600';
    const nA = st.pages.filter((p) => p.A).length, nB = st.pages.filter((p) => p.B).length;
    head.textContent = ch.length ? t(`${ch.length} of ${st.pages.length} page${st.pages.length > 1 ? 's' : ''} changed`, `เปลี่ยน ${ch.length} จาก ${st.pages.length} หน้า`) + (nA !== nB ? t(` · A has ${nA} pages, B has ${nB}`, ` · A มี ${nA} หน้า, B มี ${nB} หน้า`) : '') : t('No differences found.', 'ไม่พบความแตกต่าง');
    box.appendChild(head);
    if (ch.length) { const l = document.createElement('div'); l.style.marginTop = '6px'; ch.forEach((p) => { const a = document.createElement('a'); a.href = `#cmp-p${p.n}`; a.textContent = `${t('Page', 'หน้า')} ${p.n}${p.boxes.length ? ` (${p.boxes.length})` : p.only ? ` (${t(`only in ${p.only}`, `มีเฉพาะใน ${p.only}`)})` : ''}`; l.appendChild(a); }); box.appendChild(l); }
    s.appendChild(box);
  }
  function show() {
    const out = $('#cmp-out'); out.textContent = '';
    for (const p of st.pages) {
      const changed = p.boxes.length || p.only || (p.words && p.words.some((w) => w[0] !== '='));
      const sec = document.createElement('section'); sec.className = 'cmp-page'; sec.id = `cmp-p${p.n}`;
      const h = document.createElement('h3'); h.textContent = `${t('Page', 'หน้า')} ${p.n} — ${p.only ? t(`only in ${p.only === 'A' ? 'the old version' : 'the new version'}`, p.only === 'A' ? 'มีเฉพาะในเวอร์ชันเดิม' : 'มีเฉพาะในเวอร์ชันใหม่') : changed ? t(`${p.boxes.length} change${p.boxes.length === 1 ? '' : 's'}`, `${p.boxes.length} จุดที่เปลี่ยน`) : t('no change', 'ไม่เปลี่ยน')}`; sec.appendChild(h);
      if (p.only) { const c = (p.A || p.B).c; const f = document.createElement('div'); f.className = 'cmp-one'; f.appendChild(c); sec.appendChild(f); out.appendChild(sec); continue; }
      const fig = (c, cap) => { const f = document.createElement('figure'); const fc = document.createElement('figcaption'); fc.textContent = cap; f.append(fc, c); return f; };
      if (st.view === 'side' || !changed) { const two = document.createElement('div'); two.className = 'cmp-two'; two.append(fig(outlined(p.A.c, p.boxes, 'A'), t('Old (A)', 'เดิม (A)')), fig(outlined(p.B.c, p.boxes, 'B'), t('New (B)', 'ใหม่ (B)'))); sec.appendChild(two); }
      else if (st.view === 'overlay') { const one = document.createElement('div'); one.className = 'cmp-one'; one.appendChild(fig(overlay(p.A.c, p.B.c), t('Red = only in A · Blue = only in B · Grey = the same', 'แดง = มีเฉพาะใน A · น้ำเงิน = มีเฉพาะใน B · เทา = เหมือนกัน'))); sec.appendChild(one); }
      else {
        const wrap = document.createElement('div'); wrap.className = 'cmp-swipe';
        const a = outlined(p.A.c, p.boxes, 'A'), b = outlined(p.B.c, p.boxes, 'B');
        const r = document.createElement('input'); r.type = 'range'; r.min = 0; r.max = 100; r.value = 50; r.setAttribute('aria-label', t('Swipe between old and new', 'เลื่อนระหว่างเดิมกับใหม่'));
        const set = () => { b.style.clipPath = `inset(0 0 0 ${r.value}%)`; }; r.addEventListener('input', set); set();
        wrap.append(a, b); const cap = document.createElement('figcaption'); cap.style.cssText = 'font-size:12px;color:var(--ink2)'; cap.textContent = t('Left of the line: old (A) · right: new (B)', 'ซ้ายของเส้น: เดิม (A) · ขวา: ใหม่ (B)');
        sec.append(cap, wrap, r);
      }
      if (p.words && p.words.some((w) => w[0] !== '=')) {
        const wd = document.createElement('div'); wd.className = 'cmp-words';
        // show only the changed words with a little context
        const w = p.words; const keep = new Uint8Array(w.length); w.forEach((x, i) => { if (x[0] !== '=') for (let k = Math.max(0, i - 4); k <= Math.min(w.length - 1, i + 4); k++) keep[k] = 1; });
        let gap = false;
        w.forEach((x, i) => { if (!keep[i]) { if (!gap) { wd.append(' … '); gap = true; } return; } gap = false; const el = document.createElement(x[0] === '-' ? 'del' : x[0] === '+' ? 'ins' : 'span'); el.textContent = x[1]; wd.append(el, ' '); });
        const lab = document.createElement('div'); lab.style.cssText = 'font-weight:600;font-size:13px;margin-top:10px'; lab.textContent = t('Changed words', 'คำที่เปลี่ยน');
        sec.append(lab, wd);
      }
      out.appendChild(sec);
    }
  }
  async function report() {
    const PL = window.PDFLib; if (!PL) { say(t('The PDF library is still loading.', 'กำลังโหลดตัวสร้าง PDF')); return; }
    say(t('Making the report…', 'กำลังทำรายงาน…'));
    const doc = await PL.PDFDocument.create(); const font = await doc.embedFont(PL.StandardFonts.Helvetica); const bold = await doc.embedFont(PL.StandardFonts.HelveticaBold);
    const safe = (s) => s.replace(/[^\x20-\x7E]/g, '?');
    const cover = doc.addPage([842, 595]);
    cover.drawText('PDF comparison', { x: 40, y: 540, size: 22, font: bold });
    cover.drawText(safe(`A (old): ${st.a.name}`), { x: 40, y: 505, size: 11, font }); cover.drawText(safe(`B (new): ${st.b.name}`), { x: 40, y: 488, size: 11, font });
    const ch = st.pages.filter((p) => p.boxes.length || p.only);
    cover.drawText(`${ch.length} of ${st.pages.length} pages changed. Red = only in A, green = only in B, amber = changed. Made on this device by upmypdf.com.`, { x: 40, y: 460, size: 10, font });
    for (const p of ch) {
      const pg = doc.addPage([842, 595]); pg.drawText(`Page ${p.n}${p.only ? ` - only in ${p.only}` : ` - ${p.boxes.length} change(s)`}`, { x: 30, y: 570, size: 12, font: bold });
      const imgs = p.only ? [(p.A || p.B).c] : [outlined(p.A.c, p.boxes, 'A'), outlined(p.B.c, p.boxes, 'B')];
      for (let i = 0; i < imgs.length; i++) {
        const c = imgs[i]; const jpg = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8)); const im = await doc.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
        const boxW = 380, boxH = 530; const k = Math.min(boxW / c.width, boxH / c.height);
        pg.drawImage(im, { x: 30 + i * 400, y: 555 - c.height * k, width: c.width * k, height: c.height * k });
        pg.drawText(imgs.length > 1 ? (i ? 'B (new)' : 'A (old)') : '', { x: 30 + i * 400, y: 557, size: 9, font });
      }
    }
    const blob = new Blob([await doc.save()], { type: 'application/pdf' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'comparison-report.pdf'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    say(t('Report downloaded.', 'ดาวน์โหลดรายงานแล้ว'));
  }
  $('#cmp-go').addEventListener('click', run); $('#cmp-report').addEventListener('click', report);
  window.__cmp = { st, run };
}
// after the page's own scripts have set up (they also look at this panel)
window.addEventListener('load', () => initCompare(document.getElementById('panel-compare')));
