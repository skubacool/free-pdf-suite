// Picture to vector: turns a logo or drawing into SVG or vector PDF.
import { T, $, h, btn, field, select, slider, check, toast, fail, progress, dropArea, pageDrop, receive, keep, sendTo, loadScript, VENDOR, imageFile, loadImg, pdflib, baseName, safeName, download, fmtBytes } from './appkit.js';

const host = $('#app');
const st = { img: null, file: null, colors: 6, detail: 0.6, smooth: 0.5, nobg: true, mode: 'color', svg: '', res: null };
const before = h('img', { alt: T('Original', 'ต้นฉบับ') }), after = h('img', { alt: T('Vector', 'เวกเตอร์'), id: 't-after' }), cap = h('figcaption', { id: 't-cap' }), work = h('div', { hidden: true });
let timer, run = 0;

async function open(files) {
  try { const f = await imageFile(files[0]); st.img = await loadImg(URL.createObjectURL(f)); st.file = files[0]; before.src = st.img.src; work.hidden = false; await go(); } catch (e) { fail(e); }
}
const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** Main colours, taken from flat areas only so soft edges do not become extra colours. */
function palette(p, w, hh, count) {
  const hist = new Map();
  for (let y = 1; y < hh - 1; y += 2) for (let x = 1; x < w - 1; x += 2) {
    const i = (y * w + x) * 4, j = i + 4, q = i + w * 4;
    if (Math.abs(p[i] - p[j]) + Math.abs(p[i + 1] - p[j + 1]) + Math.abs(p[i + 2] - p[j + 2]) + Math.abs(p[i] - p[q]) + Math.abs(p[i + 1] - p[q + 1]) + Math.abs(p[i + 2] - p[q + 2]) > 14) continue;
    const key = ((p[i] >> 3) << 10) | ((p[i + 1] >> 3) << 5) | (p[i + 2] >> 3), e = hist.get(key) || [0, 0, 0, 0];
    e[0] += p[i]; e[1] += p[i + 1]; e[2] += p[i + 2]; e[3]++; hist.set(key, e);
  }
  const pts = [...hist.values()].map((e) => [e[0] / e[3], e[1] / e[3], e[2] / e[3], e[3]]).sort((a, b) => b[3] - a[3]).slice(0, 4000);
  if (!pts.length) return [[255, 255, 255], [0, 0, 0]];
  let pal = [pts[0].slice(0, 3)];
  while (pal.length < count) {
    let best = null, bd = 0;
    for (const q of pts) { const v = Math.min(...pal.map((c) => dist(c, q))); if (v < 400) continue; const s = v * Math.sqrt(q[3]); if (s > bd) { bd = s; best = q; } }
    if (!best) break;
    pal.push(best.slice(0, 3));
  }
  for (let it = 0; it < 8; it++) {
    const s = pal.map(() => [0, 0, 0, 0]);
    for (const q of pts) { let b = 0, bd = Infinity; pal.forEach((c, i) => { const v = dist(c, q); if (v < bd) { bd = v; b = i; } }); s[b][0] += q[0] * q[3]; s[b][1] += q[1] * q[3]; s[b][2] += q[2] * q[3]; s[b][3] += q[3]; }
    pal = pal.map((c, i) => (s[i][3] ? s[i].slice(0, 3).map((v) => v / s[i][3]) : c));
  }
  return pal.map((q) => q.map(Math.round));
}
/** Pixels ready for tracing: enlarged when small, then reduced to a few flat colours. */
function prepare() {
  const w0 = st.img.naturalWidth || 600, h0 = st.img.naturalHeight || 600, k = Math.min(3, 1400 / Math.max(w0, h0)), w = Math.max(2, Math.round(w0 * k)), hh = Math.max(2, Math.round(h0 * k));
  const c = h('canvas', { width: w, height: hh }), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh);
  if (st.smooth > 0) g.filter = `blur(${(st.smooth * 1.6 * Math.max(1, k * 0.6)).toFixed(2)}px)`;
  g.drawImage(st.img, 0, 0, w, hh);
  const d = g.getImageData(0, 0, w, hh), p = d.data, n = w * hh, pal = st.mode === 'bw' ? [[0, 0, 0], [255, 255, 255]] : palette(p, w, hh, st.colors), ix = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    let b = 0, bd = Infinity; const q = [p[i * 4], p[i * 4 + 1], p[i * 4 + 2]];
    if (st.mode === 'bw') b = q[0] * 0.299 + q[1] * 0.587 + q[2] * 0.114 < 140 ? 0 : 1; else for (let j = 0; j < pal.length; j++) { const v = dist(q, pal[j]); if (v < bd) { bd = v; b = j; } }
    ix[i] = b;
  }
  // The background is the colour that covers most of the border.
  const edge = pal.map(() => 0);
  for (let x = 0; x < w; x++) { edge[ix[x]]++; edge[ix[n - 1 - x]]++; }
  for (let y = 0; y < hh; y++) { edge[ix[y * w]]++; edge[ix[y * w + w - 1]]++; }
  const bgI = edge.indexOf(Math.max(...edge)), share = edge[bgI] / (2 * (w + hh));
  for (let i = 0; i < n; i++) { const q = pal[ix[i]]; p[i * 4] = q[0]; p[i * 4 + 1] = q[1]; p[i * 4 + 2] = q[2]; p[i * 4 + 3] = 255; }
  return { d, pal, w, h: hh, bg: share > 0.5 ? pal[bgI] : null };
}
async function trace() {
  await loadScript(`${VENDOR}imagetracer.js`);
  const q = prepare(), rough = 2.4 - st.detail * 2.1, f = (v) => +v.toFixed(1), paths = [];
  const dt = window.ImageTracer.imagedataToTracedata(q.d, { pal: q.pal.map(([r, g, b]) => ({ r, g, b, a: 255 })), colorquantcycles: 1, ltres: rough, qtres: rough, pathomit: Math.round(4 + (1 - st.detail) * 40), rightangleenhance: true, blurradius: 0, layering: 0 });
  const one = (s) => { let o = `M${f(s.segments[0].x1)} ${f(s.segments[0].y1)}`; for (const x of s.segments) o += x.x3 != null ? `Q${f(x.x2)} ${f(x.y2)} ${f(x.x3)} ${f(x.y3)}` : `L${f(x.x2)} ${f(x.y2)}`; return `${o}Z`; };
  dt.layers.forEach((layer, i) => {
    const c = dt.palette[i]; if (st.nobg && q.bg && c.r === q.bg[0] && c.g === q.bg[1] && c.b === q.bg[2]) return;
    let d = ''; layer.forEach((p) => { if (p.isholepath || !p.segments.length) return; d += one(p); p.holechildren.forEach((k) => { if (layer[k].segments.length) d += one(layer[k]); }); });
    if (d) paths.push({ d, fill: `#${[c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('')}` });
  });
  return { ...q, paths };
}
async function go() {
  const me = ++run; cap.textContent = T('Working…', 'กำลังทำ…'); await new Promise((r) => setTimeout(r, 20));
  try {
    const r = await trace(); if (me !== run) return; st.res = r;
    st.svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r.w} ${r.h}" width="${r.w}" height="${r.h}">${r.paths.map((p) => `<path fill="${p.fill}" stroke="${p.fill}" stroke-width=".6" stroke-linejoin="round" fill-rule="evenodd" d="${p.d}"/>`).join('')}</svg>`;
    after.src = URL.createObjectURL(new Blob([st.svg], { type: 'image/svg+xml' }));
    cap.textContent = T(`Vector: ${r.paths.length} colours, ${fmtBytes(st.svg.length)}`, `เวกเตอร์: ${r.paths.length} สี, ${fmtBytes(st.svg.length)}`); cap.dataset.done = String(me);
    if (!r.paths.length) toast(T('Nothing left to draw. Turn off "Remove the background" or add colours.', 'ไม่เหลือรูปให้วาด ลองปิด "ลบพื้นหลัง" หรือเพิ่มจำนวนสี'), true);
  } catch (e) { fail(e); }
}
const later = () => { clearTimeout(timer); timer = setTimeout(go, 250); };
const name = () => safeName(baseName(st.file.name)), svgFile = () => new File([st.svg], `${name()}.svg`, { type: 'image/svg+xml' });
async function pdf() {
  const pr = progress(T('Making the PDF…', 'กำลังสร้าง PDF…')), n = (v) => +v.toFixed(3);
  try {
    const PL = await pdflib(), d = await PL.PDFDocument.create(), r = st.res, k = 500 / Math.max(r.w, r.h), pg = d.addPage([r.w * k, r.h * k]), put = (s) => pg.pushOperators(PL.PDFOperator.of(s));
    put(`q ${n(k)} 0 0 ${n(-k)} 0 ${n(r.h * k)} cm`);
    for (const p of r.paths) {
      let out = `${[1, 3, 5].map((i) => n(parseInt(p.fill.slice(i, i + 2), 16) / 255)).join(' ')} rg `, x = 0, y = 0;
      for (const [, op, a] of p.d.matchAll(/([MLQZ])([^MLQZ]*)/g)) {
        const v = a.trim().split(' ').map(Number);
        if (op === 'M' || op === 'L') { [x, y] = v; out += `${x} ${y} ${op === 'M' ? 'm' : 'l'} `; }
        else if (op === 'Q') { out += `${n(x + (2 / 3) * (v[0] - x))} ${n(y + (2 / 3) * (v[1] - y))} ${n(v[2] + (2 / 3) * (v[0] - v[2]))} ${n(v[3] + (2 / 3) * (v[1] - v[3]))} ${v[2]} ${v[3]} c `; [x, y] = [v[2], v[3]]; }
        else out += 'h ';
      }
      put(`${out}f*`);
    }
    put('Q'); const f = new File([await d.save()], `${name()}.pdf`, { type: 'application/pdf' }); window.__result = f; keep(f); download(f, f.name);
  } catch (e) { fail(e); } finally { pr.close(); }
}
work.append(h('div', { class: 'k-cols', style: { marginTop: '1rem' } },
  h('div', { class: 'k-stack' }, h('div', { class: 't-cmp' }, h('figure', {}, before, h('figcaption', {}, T('Original', 'ต้นฉบับ'))), h('figure', {}, after, cap)),
    h('div', { class: 'k-row' }, btn(T('Download SVG', 'ดาวน์โหลด SVG'), () => { const f = svgFile(); window.__result = f; keep(f); download(f, f.name); }, 'st-primary', { id: 't-svg' }), btn(T('Download PDF', 'ดาวน์โหลด PDF'), pdf, '', { id: 't-pdf' }), btn(T('Use in Design Studio', 'ใช้ใน Design Studio'), () => sendTo('design-studio', svgFile()).catch(fail)))),
  h('div', { class: 'st-card st-edge k-stack' },
    field(T('Kind', 'ชนิด'), select([['color', T('Colour logo or drawing', 'โลโก้หรือภาพวาดสี')], ['bw', T('Black and white (stamp, signature)', 'ขาวดำ (ตราประทับ ลายเซ็น)')]], 'color', (v) => { st.mode = v; later(); }, { id: 't-mode' })),
    slider(T('Colours', 'จำนวนสี'), 2, 24, 1, st.colors, (v) => { st.colors = v; later(); }), slider(T('Detail', 'รายละเอียด'), 0, 1, 0.05, st.detail, (v) => { st.detail = v; later(); }, (v) => `${Math.round(v * 100)}%`),
    slider(T('Smooth edges', 'ความเรียบของขอบ'), 0, 1, 0.1, st.smooth, (v) => { st.smooth = v; later(); }, (v) => `${Math.round(v * 100)}%`), check(T('Remove the background', 'ลบพื้นหลัง'), true, (v) => { st.nobg = v; later(); }, { id: 't-bg' }),
    h('p', { class: 'k-note' }, T('Works best on logos, icons, stamps and drawings with flat colours. A photograph becomes a poster-like picture.', 'เหมาะกับโลโก้ ไอคอน ตราประทับ และภาพวาดสีเรียบ ภาพถ่ายจะกลายเป็นภาพแนวโปสเตอร์')))));
host.append(dropArea(T('Drop a logo or drawing here, or click to choose', 'ลากโลโก้หรือภาพวาดมาวางที่นี่ หรือคลิกเพื่อเลือก'), 'PNG, JPG, WebP, HEIC', 'image/*,.heic,.heif', false, open), work);
pageDrop(open);
(async () => { await receive('image-to-vector', (s) => open([s.file])); host.dataset.ready = '1'; window.__vector = st; })();
