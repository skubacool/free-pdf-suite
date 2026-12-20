// Photo Studio (/image-workspace/): a layered photo editor that runs entirely in this tab.
// Layers (pixel, text, shape, adjustment) with masks, opacity and blend modes; live
// adjustments with curves, levels and a histogram (WebGL, CPU fallback); brush, eraser,
// clone, heal, selections (rectangle, ellipse, lasso, magic wand); crop, resize, rotate;
// undo/redo; export to PNG/JPG/WebP/PDF; projects saved as .upphoto files or to the shelf.
import { BLENDS, BLEND_NAMES, mk, clone, defaultAdjust, isIdentity, buildLuts, adjustPixels, histogram, magicWand, maskBounds, healDab, fitPixels, curveTable } from './photoengine.js';
import { glAdjust } from './photogl.js';
import { shrinkFile, pngSmall } from './photoshrink.js';
import { shelfAdd, takeShelfParam, openInStudio } from '../shelf.js';

const TH = (document.documentElement.lang || 'en').startsWith('th');
const t = (en, th) => (TH ? th : en);
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// iPhone/iPad Safari refuses canvases over 16.7 million pixels; elsewhere allow 24 MP
const MAX_PX = IOS ? 16777216 : 24000000;
const HISTORY_BYTES = IOS ? 160e6 : 480e6;
const FONTS = [
  ['IBM Plex Sans Thai', '/fonts/ui/IBMPlexSansThai-400.woff2', '/fonts/ui/IBMPlexSansThai-700.woff2'],
  ['Sarabun', '/fonts/g/Sarabun_400Regular.ttf', '/fonts/g/Sarabun_700Bold.ttf'],
  ['Kanit', '/fonts/g/Kanit_400Regular.ttf', '/fonts/g/Kanit_700Bold.ttf'],
  ['Prompt', '/fonts/g/Prompt_400Regular.ttf', '/fonts/g/Prompt_700Bold.ttf'],
  ['Mitr', '/fonts/g/Mitr_400Regular.ttf', '/fonts/g/Mitr_700Bold.ttf'],
  ['Bai Jamjuree', '/fonts/g/BaiJamjuree_400Regular.ttf', '/fonts/g/BaiJamjuree_700Bold.ttf'],
  ['Charm', '/fonts/g/Charm_400Regular.ttf', '/fonts/g/Charm_700Bold.ttf'],
  ['Roboto', '/fonts/g/Roboto_400Regular.ttf', '/fonts/g/Roboto_700Bold.ttf'],
];
const fontLoaded = new Set();
async function ensureFont(fam, bold) {
  const f = FONTS.find((x) => x[0] === fam); if (!f) return;
  const key = fam + (bold ? 'b' : '');
  if (fontLoaded.has(key)) return;
  try { const face = new FontFace(fam, `url(${bold ? f[2] : f[1]})`, { weight: bold ? '700' : '400' }); await face.load(); document.fonts.add(face); fontLoaded.add(key); } catch (_) { /* offline: browser falls back */ }
}

const CSS = `
#ps-app{--ink:#12233F;--ink2:#4F5B6B;--line:#D7DDE6;--surf:#F4F6F9;--card:#fff;--act:#1F5FBF;--acts:#E8F0FC;--ok:#0E7C66;--bad:#B42318;
 font-family:'IBM Plex Sans Thai',system-ui,sans-serif;color:var(--ink);background:var(--card);border:1px solid var(--line);border-top:3px solid var(--act);border-radius:6px;overflow:hidden;margin:18px 0}
#ps-app *{box-sizing:border-box}
#ps-app button,#ps-app select,#ps-app input{font:inherit;color:inherit}
.ps-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:8px 10px;border-bottom:1px solid var(--line);background:var(--surf)}
.ps-bar .ps-name{font-weight:600;margin-right:auto;min-width:8rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ps-btn{border:1px solid var(--line);background:#fff;border-radius:6px;padding:6px 11px;font-size:14px;font-weight:500;cursor:pointer;min-height:36px}
.ps-btn:hover{background:var(--acts)}.ps-btn:disabled{opacity:.4;cursor:default;background:#fff}
.ps-pri{background:var(--act);border-color:var(--act);color:#fff!important;font-weight:600}.ps-pri:hover{background:#174C99}
.ps-main{display:grid;grid-template-columns:52px 1fr 300px;min-height:560px;height:min(78vh,860px)}
.ps-tools{border-right:1px solid var(--line);background:var(--surf);display:flex;flex-direction:column;gap:2px;padding:6px 4px;overflow:auto}
.ps-tool{width:42px;height:42px;border:1px solid transparent;border-radius:6px;background:transparent;cursor:pointer;font-size:18px;display:flex;align-items:center;justify-content:center}
.ps-tool:hover{background:#fff;border-color:var(--line)}.ps-tool[aria-pressed=true]{background:var(--acts);border-color:var(--act);color:var(--act)}
.ps-view{position:relative;overflow:hidden;background:#E9EDF2;touch-action:none;cursor:crosshair}
.ps-view canvas{position:absolute;left:0;top:0}
.ps-empty{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;text-align:center;padding:20px;color:var(--ink2)}
#ps-app [hidden]{display:none!important}
.ps-empty.over{background:var(--acts);outline:2px dashed var(--act);outline-offset:-10px}
.ps-side{border-left:1px solid var(--line);overflow:auto;background:#fff}
.ps-sec{border-bottom:1px solid var(--line);padding:10px 12px}
.ps-sec h3{margin:0 0 8px;font-size:13px;font-weight:600;color:var(--ink2);text-transform:uppercase;letter-spacing:.04em}
.ps-row{display:flex;align-items:center;gap:8px;margin:6px 0;font-size:13px}
.ps-row label{flex:0 0 92px;color:var(--ink2)}.ps-row input[type=range]{flex:1;accent-color:var(--act)}
.ps-row output{width:36px;text-align:right;font-variant-numeric:tabular-nums;color:var(--ink2)}
.ps-row select,.ps-row input[type=number],.ps-row input[type=text]{flex:1;border:1px solid var(--line);border-radius:6px;padding:4px 6px;min-width:0;background:#fff}
.ps-layers{list-style:none;margin:0;padding:0;display:flex;flex-direction:column-reverse;gap:3px}
.ps-layer{display:flex;align-items:center;gap:6px;padding:4px;border:1px solid var(--line);border-radius:6px;cursor:pointer;font-size:13px;background:#fff}
.ps-layer[aria-selected=true]{border-color:var(--act);background:var(--acts)}
.ps-layer canvas{width:34px;height:34px;object-fit:contain;background:repeating-conic-gradient(#ddd 0 25%,#fff 0 50%) 0 0/10px 10px;border-radius:3px;flex:none;position:static}
.ps-layer .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ps-ico{border:0;background:transparent;cursor:pointer;padding:3px 5px;border-radius:4px;font-size:14px}.ps-ico:hover{background:var(--surf)}
.ps-mini{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}.ps-mini .ps-btn{padding:4px 8px;min-height:30px;font-size:12.5px}
.ps-hist{width:100%;height:70px;display:block;background:var(--surf);border-radius:4px}
.ps-curve{width:100%;aspect-ratio:1;display:block;background:var(--surf);border-radius:4px;touch-action:none;cursor:crosshair}
.ps-status{padding:5px 10px;font-size:12.5px;color:var(--ink2);border-top:1px solid var(--line);background:var(--surf);min-height:28px}
.ps-dlg{--ink:#12233F;--ink2:#4F5B6B;--line:#D7DDE6;--surf:#F4F6F9;--act:#1F5FBF;--acts:#E8F0FC;position:fixed;inset:0;background:rgba(18,35,63,.55);display:flex;align-items:center;justify-content:center;z-index:90;padding:12px}
.ps-dlg>div{background:#fff;border-radius:8px;padding:18px;max-width:420px;width:100%;box-shadow:0 10px 40px rgba(0,0,0,.25)}
.ps-dlg h2{margin:0 0 10px;font-size:18px}
.ps-quick{padding:10px 12px;border-top:1px solid var(--line);background:var(--surf);font-size:14px}
@media (max-width:820px){.ps-main{grid-template-columns:1fr;height:auto}.ps-tools{flex-direction:row;border-right:0;border-bottom:1px solid var(--line);overflow-x:auto}
 .ps-view{height:62vh}.ps-side{border-left:0;border-top:1px solid var(--line);max-height:none}}
@media (prefers-reduced-motion:reduce){#ps-app *{transition:none!important}}`;

const TOOLS = [
  ['move', '✥', t('Move layer (V)', 'ย้ายเลเยอร์ (V)'), 'v'],
  ['rect', '⬚', t('Rectangle selection (M)', 'เลือกแบบสี่เหลี่ยม (M)'), 'm'],
  ['ellipse', '◯', t('Ellipse selection', 'เลือกแบบวงรี'), ''],
  ['lasso', '➰', t('Lasso selection (L)', 'เลือกแบบอิสระ (L)'), 'l'],
  ['wand', '✨', t('Magic wand (W)', 'ไม้กายสิทธิ์ (W)'), 'w'],
  ['brush', '🖌', t('Brush (B)', 'แปรง (B)'), 'b'],
  ['eraser', '⌫', t('Eraser (E)', 'ยางลบ (E)'), 'e'],
  ['clone', '⎘', t('Clone (S) — Alt-click or “Pick source” to choose where to copy from', 'โคลน (S) — กด Alt แล้วคลิก หรือ “เลือกต้นทาง”'), 's'],
  ['heal', '✚', t('Heal (J) — like clone, blends into the surroundings', 'ซ่อมรอย (J) — คล้ายโคลน แต่กลืนกับรอบข้าง'), 'j'],
  ['text', 'T', t('Text (T)', 'ข้อความ (T)'), 't'],
  ['shape', '◆', t('Shape (U)', 'รูปทรง (U)'), 'u'],
  ['crop', '⌗', t('Crop (C)', 'ครอป (C)'), 'c'],
  ['picker', '💧', t('Colour picker (I)', 'ดูดสี (I)'), 'i'],
  ['hand', '✋', t('Pan (H, or hold Space)', 'เลื่อนภาพ (H หรือกด Space ค้าง)'), 'h'],
];

let seq = 0;
const newId = () => `L${Date.now().toString(36)}${(seq++).toString(36)}`;

export function initPhotoStudio(host) {
  if (!host || host.dataset.ready) return null;
  host.dataset.ready = '1';
  if (!document.getElementById('ps-css')) { const s = document.createElement('style'); s.id = 'ps-css'; s.textContent = CSS; document.head.appendChild(s); }
  ensureFont('IBM Plex Sans Thai', false); ensureFont('IBM Plex Sans Thai', true);

  // ------------------------------------------------------------------ state
  const st = {
    doc: null, // { w, h, name, layers: [], active }
    sel: null, // selection mask canvas (alpha = selected) or null
    tool: 'brush', zoom: 1, panX: 0, panY: 0,
    color: '#1F5FBF', size: 40, hardness: 0.6, opacity: 1, flow: 1,
    tol: 32, contiguous: true, shapeKind: 'rect', fill: '#1F5FBF', stroke: '#12233F', strokeW: 0,
    cloneSrc: null, pickSource: false, editMask: false,
    undo: [], redo: [], histBytes: 0, dirty: false,
  };

  host.innerHTML = `
  <div class="ps-bar">
    <span class="ps-name" id="ps-name">${t('Photo Studio', 'Photo Studio')}</span>
    <button class="ps-btn" id="ps-open" type="button">${t('Open', 'เปิด')}</button>
    <button class="ps-btn" id="ps-new" type="button">${t('New', 'ใหม่')}</button>
    <button class="ps-btn" id="ps-undo" type="button" disabled title="Ctrl+Z">↶ ${t('Undo', 'เลิกทำ')}</button>
    <button class="ps-btn" id="ps-redo" type="button" disabled title="Ctrl+Shift+Z">↷ ${t('Redo', 'ทำซ้ำ')}</button>
    <button class="ps-btn" id="ps-fit" type="button" title="${t('Fit to screen (0)', 'พอดีจอ (0)')}">⤢</button>
    <span id="ps-zoom" style="font-size:13px;color:var(--ink2);min-width:3.5em;text-align:center">100%</span>
    <button class="ps-btn" id="ps-image" type="button">${t('Image', 'ภาพ')} ▾</button>
    <button class="ps-btn" id="ps-shrink" type="button" title="${t('Make JPG, PNG and WebP files smaller', 'ลดขนาดไฟล์ JPG, PNG, WebP')}">🗜 ${t('Make smaller', 'ลดขนาดไฟล์')}</button>
    <button class="ps-btn" id="ps-saveproj" type="button" disabled>${t('Save project', 'บันทึกโปรเจกต์')}</button>
    <button class="ps-btn ps-pri" id="ps-export" type="button" disabled>${t('Export', 'ส่งออก')}</button>
    <input type="file" id="ps-file" accept="image/*,.upphoto,.heic,.heif" hidden>
  </div>
  <div class="ps-main">
    <div class="ps-tools" role="toolbar" aria-label="${t('Tools', 'เครื่องมือ')}">${TOOLS.map(([k, ic, lb]) => `<button type="button" class="ps-tool" data-pstool="${k}" title="${lb}" aria-label="${lb}" aria-pressed="false">${ic}</button>`).join('')}</div>
    <div class="ps-view" id="ps-view" tabindex="0" aria-label="${t('Picture', 'รูปภาพ')}">
      <canvas id="ps-cv"></canvas><canvas id="ps-ov" style="pointer-events:none"></canvas>
      <div class="ps-empty" id="ps-empty"><div style="font-size:38px">🖼</div>
        <div style="font-weight:600;font-size:17px;color:var(--ink)">${t('Drop a photo here, or open one', 'ลากรูปมาวางที่นี่ หรือเปิดไฟล์')}</div>
        <div>${t('JPG, PNG, WebP, HEIC or a saved .upphoto project. Nothing is uploaded.', 'JPG, PNG, WebP, HEIC หรือโปรเจกต์ .upphoto ที่บันทึกไว้ ไม่มีการอัปโหลด')}</div>
        <button class="ps-btn ps-pri" type="button" id="ps-open2">${t('Open a photo', 'เปิดรูปภาพ')}</button></div>
    </div>
    <div class="ps-side">
      <div class="ps-sec"><h3>${t('Histogram', 'ฮิสโตแกรม')}</h3><canvas class="ps-hist" id="ps-hist" width="256" height="70"></canvas></div>
      <div class="ps-sec" id="ps-props"></div>
      <div class="ps-sec" id="ps-adjsec" hidden></div>
      <div class="ps-sec"><h3>${t('Quick looks', 'ปรับเร็ว')}</h3><div class="ps-mini" id="ps-looks"></div></div>
      <div class="ps-sec"><h3>${t('Layers', 'เลเยอร์')}</h3>
        <div class="ps-row"><label for="ps-lblend">${t('Blend', 'การผสม')}</label><select id="ps-lblend">${BLENDS.map((b) => `<option value="${b}">${BLEND_NAMES[b][TH ? 1 : 0]}</option>`).join('')}</select></div>
        <div class="ps-row"><label for="ps-lop">${t('Opacity', 'ความทึบ')}</label><input type="range" id="ps-lop" min="0" max="100" value="100"><output id="ps-lopv">100</output></div>
        <ul class="ps-layers" id="ps-layers" role="listbox" aria-label="${t('Layers', 'เลเยอร์')}"></ul>
        <div class="ps-mini">
          <button class="ps-btn" type="button" data-l="add">＋ ${t('Layer', 'เลเยอร์')}</button>
          <button class="ps-btn" type="button" data-l="adjust">◐ ${t('Adjustment', 'ปรับแต่ง')}</button>
          <button class="ps-btn" type="button" data-l="dup">⧉ ${t('Duplicate', 'ทำสำเนา')}</button>
          <button class="ps-btn" type="button" data-l="up">↑</button><button class="ps-btn" type="button" data-l="down">↓</button>
          <button class="ps-btn" type="button" data-l="merge">${t('Merge down', 'รวมลง')}</button>
          <button class="ps-btn" type="button" data-l="mask">${t('Add mask', 'เพิ่มมาสก์')}</button>
          <button class="ps-btn" type="button" data-l="del">🗑 ${t('Delete', 'ลบ')}</button>
          <button class="ps-btn" type="button" data-l="flatten">${t('Flatten', 'รวมทั้งหมด')}</button>
        </div>
      </div>
      <div class="ps-sec"><h3>${t('Selection', 'การเลือก')}</h3><div class="ps-mini">
        <button class="ps-btn" type="button" data-s="all">${t('Select all', 'เลือกทั้งหมด')}</button>
        <button class="ps-btn" type="button" data-s="none">${t('Deselect', 'ยกเลิกการเลือก')}</button>
        <button class="ps-btn" type="button" data-s="invert">${t('Invert', 'กลับด้าน')}</button>
        <button class="ps-btn" type="button" data-s="delete">${t('Delete inside', 'ลบด้านใน')}</button>
        <button class="ps-btn" type="button" data-s="fill">${t('Fill', 'เติมสี')}</button>
        <button class="ps-btn" type="button" data-s="copy">${t('Copy to new layer', 'คัดลอกเป็นเลเยอร์ใหม่')}</button>
      </div></div>
      <div class="ps-sec"><h3>${t('Filters', 'ฟิลเตอร์')}</h3><div class="ps-mini" id="ps-filters"></div></div>
    </div>
  </div>
  <div class="ps-status" id="ps-status" role="status" aria-live="polite"></div>`;

  const $ = (s) => host.querySelector(s);
  const view = $('#ps-view'), cv = $('#ps-cv'), ov = $('#ps-ov'), g = cv.getContext('2d'), og = ov.getContext('2d');
  const say = (m) => { $('#ps-status').textContent = m || ''; };

  // ------------------------------------------------------------------ layers
  const L = () => st.doc && st.doc.layers.find((l) => l.id === st.doc.active);
  const mkLayer = (o) => ({ id: newId(), name: t('Layer', 'เลเยอร์'), kind: 'pixel', canvas: null, x: 0, y: 0, visible: true, opacity: 1, blend: 'source-over', mask: null, ...o });
  function renderVector(l) {
    // text and shape layers keep their own small canvas, drawn at (l.x, l.y)
    if (l.kind === 'text') {
      const s = l.text; const font = `${s.italic ? 'italic ' : ''}${s.bold ? 700 : 400} ${s.size}px "${s.font}", "IBM Plex Sans Thai", sans-serif`;
      const meas = mk(4, 4).getContext('2d'); meas.font = font;
      const lines = String(s.content || ' ').split('\n');
      const lh = s.size * 1.3; const w = Math.max(...lines.map((ln) => meas.measureText(ln).width), 4) + s.size * 0.4 + (s.outline || 0) * 2;
      const c = mk(w, lh * lines.length + s.size * 0.4); const x = c.getContext('2d');
      x.font = font; x.textBaseline = 'top'; x.textAlign = s.align;
      const ax = s.align === 'center' ? c.width / 2 : s.align === 'right' ? c.width - s.size * 0.2 : s.size * 0.2;
      if (s.shadow) { x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = s.size * 0.12; x.shadowOffsetY = s.size * 0.06; }
      lines.forEach((ln, i) => {
        if (s.outline) { x.lineWidth = s.outline * 2; x.strokeStyle = s.outlineColor; x.lineJoin = 'round'; x.strokeText(ln, ax, s.size * 0.2 + i * lh); }
        x.fillStyle = s.color; x.fillText(ln, ax, s.size * 0.2 + i * lh);
      });
      l.canvas = c;
    } else if (l.kind === 'shape') {
      const s = l.shape; const pad = Math.max(2, s.strokeW) + 2;
      const c = mk(Math.abs(s.w) + pad * 2, Math.abs(s.h) + pad * 2); const x = c.getContext('2d');
      x.fillStyle = s.fill; x.strokeStyle = s.stroke; x.lineWidth = s.strokeW; x.lineCap = 'round'; x.lineJoin = 'round';
      const W = Math.abs(s.w), H = Math.abs(s.h);
      x.beginPath();
      if (s.kind === 'rect') x.rect(pad, pad, W, H);
      else if (s.kind === 'ellipse') x.ellipse(pad + W / 2, pad + H / 2, W / 2, H / 2, 0, 0, Math.PI * 2);
      if (s.kind === 'rect' || s.kind === 'ellipse') { if (s.fillOn) x.fill(); if (s.strokeW) x.stroke(); }
      else {
        const x0 = s.w >= 0 ? pad : pad + W, y0 = s.h >= 0 ? pad : pad + H, x1 = s.w >= 0 ? pad + W : pad, y1 = s.h >= 0 ? pad + H : pad;
        x.lineWidth = Math.max(1, s.strokeW || 6); x.strokeStyle = s.stroke; x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke();
        if (s.kind === 'arrow') { const a = Math.atan2(y1 - y0, x1 - x0), hl = Math.max(12, x.lineWidth * 3.5); x.beginPath(); x.moveTo(x1, y1); x.lineTo(x1 - hl * Math.cos(a - 0.45), y1 - hl * Math.sin(a - 0.45)); x.lineTo(x1 - hl * Math.cos(a + 0.45), y1 - hl * Math.sin(a + 0.45)); x.closePath(); x.fillStyle = s.stroke; x.fill(); }
      }
      l.canvas = c; l.pad = pad;
    }
  }

  // ------------------------------------------------------------------ composite
  // Draw the stack into a canvas of size (W,H) at scale k (1 = full size).
  function composite(W, H, k, opts = {}) {
    const out = mk(W, H); const o = out.getContext('2d');
    const tmp = mk(W, H); const tg = tmp.getContext('2d');
    for (const l of st.doc.layers) {
      if (!l.visible || l.opacity <= 0) continue;
      if (l.kind === 'adjust') {
        if (isIdentity(l.adjust)) continue;
        let adj = glAdjust(out, l.adjust);
        if (!adj) { const c = clone(out); const cg = c.getContext('2d'); const id = cg.getImageData(0, 0, W, H); adjustPixels(id, l.adjust); cg.putImageData(id, 0, 0); adj = c; }
        tg.globalCompositeOperation = 'copy'; tg.globalAlpha = 1; tg.drawImage(adj, 0, 0);
        if (l.mask) { tg.globalCompositeOperation = 'destination-in'; tg.drawImage(l.mask, 0, 0, W, H); }
        o.globalAlpha = l.opacity; o.globalCompositeOperation = l.blend; o.drawImage(tmp, 0, 0);
        continue;
      }
      if (!l.canvas) continue;
      const live = opts.live && l === L() ? opts.live : null; // stroke in progress
      tg.globalCompositeOperation = 'copy'; tg.globalAlpha = 1;
      tg.clearRect(0, 0, W, H);
      const dx = (l.x - (l.pad || 0)) * k, dy = (l.y - (l.pad || 0)) * k;
      tg.globalCompositeOperation = 'source-over';
      tg.drawImage(l.canvas, dx, dy, l.canvas.width * k, l.canvas.height * k);
      if (live) { tg.globalCompositeOperation = live.op; tg.drawImage(live.canvas, dx, dy, live.canvas.width * k, live.canvas.height * k); }
      if (l.mask) { tg.globalCompositeOperation = 'destination-in'; tg.drawImage(l.mask, 0, 0, W, H); }
      o.globalAlpha = l.opacity; o.globalCompositeOperation = l.blend; o.drawImage(tmp, 0, 0);
    }
    o.globalAlpha = 1; o.globalCompositeOperation = 'source-over';
    return out;
  }

  // ------------------------------------------------------------------ view
  let raf = 0, liveStroke = null, lastComp = null;
  const fitZoom = () => { const r = view.getBoundingClientRect(); return Math.min((r.width - 40) / st.doc.w, (r.height - 40) / st.doc.h, 4); };
  function fit() { if (!st.doc) return; const r = view.getBoundingClientRect(); st.zoom = fitZoom(); st.panX = (r.width - st.doc.w * st.zoom) / 2; st.panY = (r.height - st.doc.h * st.zoom) / 2; draw(); }
  const draw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); };
  function paint() {
    const r = view.getBoundingClientRect(); const dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const c of [cv, ov]) { if (c.width !== Math.round(r.width * dpr) || c.height !== Math.round(r.height * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); c.style.width = `${r.width}px`; c.style.height = `${r.height}px`; } }
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
    og.setTransform(1, 0, 0, 1, 0, 0); og.clearRect(0, 0, ov.width, ov.height);
    if (!st.doc) return;
    $('#ps-zoom').textContent = `${Math.round(st.zoom * 100)}%`;
    // composite at screen resolution (fast), then place it
    const k = Math.min(1, st.zoom * dpr);
    const W = Math.max(1, Math.round(st.doc.w * k)), H = Math.max(1, Math.round(st.doc.h * k));
    const comp = composite(W, H, k, { live: liveStroke });
    lastComp = comp;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const x = st.panX, y = st.panY, w = st.doc.w * st.zoom, h = st.doc.h * st.zoom;
    // checkerboard = transparent
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    const s = 10; g.fillStyle = '#fff'; g.fillRect(x, y, w, h); g.fillStyle = '#E3E7EC';
    for (let yy = Math.floor(Math.max(0, -y) / s) * s; yy < Math.min(h, r.height - y); yy += s) for (let xx = Math.floor(Math.max(0, -x) / s) * s + ((yy / s) % 2) * s; xx < Math.min(w, r.width - x); xx += s * 2) g.fillRect(x + xx, y + yy, s, s);
    g.imageSmoothingEnabled = st.zoom < 2; g.imageSmoothingQuality = 'high';
    g.drawImage(comp, x, y, w, h); g.restore();
    g.strokeStyle = 'rgba(18,35,63,.25)'; g.lineWidth = 1; g.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
    // overlay: selection outline, mask tint, crop box, clone source, layer bounds
    og.setTransform(dpr, 0, 0, dpr, 0, 0);
    const a = L();
    if (st.editMask && a && a.mask) { const tint = mk(W, H); const tg = tint.getContext('2d'); tg.fillStyle = 'rgba(220,40,40,.45)'; tg.fillRect(0, 0, W, H); tg.globalCompositeOperation = 'destination-out'; tg.drawImage(a.mask, 0, 0, W, H); og.drawImage(tint, x, y, w, h); }
    if (st.sel) { if (!st.selEdge || st.selEdgeK !== k) { st.selEdge = edgeOf(st.sel, W, H); st.selEdgeK = k; } og.drawImage(st.selEdge, x, y, w, h); }
    if (a && (a.kind === 'text' || a.kind === 'shape') && a.canvas) { og.setLineDash([4, 3]); og.strokeStyle = '#1F5FBF'; og.strokeRect(x + (a.x - (a.pad || 0)) * st.zoom, y + (a.y - (a.pad || 0)) * st.zoom, a.canvas.width * st.zoom, a.canvas.height * st.zoom); og.setLineDash([]); }
    if (drag && drag.box) { const b = drag.box; og.setLineDash([5, 4]); og.strokeStyle = '#1F5FBF'; og.lineWidth = 1.5; const bx = x + b.x * st.zoom, by = y + b.y * st.zoom, bw = b.w * st.zoom, bh = b.h * st.zoom;
      if (drag.kind === 'ellipse') { og.beginPath(); og.ellipse(bx + bw / 2, by + bh / 2, Math.abs(bw / 2), Math.abs(bh / 2), 0, 0, Math.PI * 2); og.stroke(); } else og.strokeRect(bx, by, bw, bh); og.setLineDash([]);
      if (drag.kind === 'crop') { og.fillStyle = 'rgba(18,35,63,.45)'; og.beginPath(); og.rect(x, y, w, h); og.rect(bx + bw, by, -bw, bh); og.fill('evenodd'); } }
    if (drag && drag.kind === 'lasso' && drag.pts.length > 1) { og.strokeStyle = '#1F5FBF'; og.setLineDash([5, 4]); og.beginPath(); drag.pts.forEach((p, i) => (i ? og.lineTo : og.moveTo).call(og, x + p.x * st.zoom, y + p.y * st.zoom)); og.stroke(); og.setLineDash([]); }
    if (st.cloneSrc && (st.tool === 'clone' || st.tool === 'heal')) { const p = drag && drag.srcNow ? drag.srcNow : st.cloneSrc; og.strokeStyle = '#B42318'; og.lineWidth = 1.5; og.beginPath(); og.arc(x + p.x * st.zoom, y + p.y * st.zoom, (st.size / 2) * st.zoom, 0, Math.PI * 2); og.moveTo(x + p.x * st.zoom - 6, y + p.y * st.zoom); og.lineTo(x + p.x * st.zoom + 6, y + p.y * st.zoom); og.moveTo(x + p.x * st.zoom, y + p.y * st.zoom - 6); og.lineTo(x + p.x * st.zoom, y + p.y * st.zoom + 6); og.stroke(); }
    if (hover && ['brush', 'eraser', 'clone', 'heal'].includes(st.tool)) { og.strokeStyle = 'rgba(0,0,0,.6)'; og.lineWidth = 1; og.beginPath(); og.arc(hover.sx, hover.sy, Math.max(1, (st.size / 2) * st.zoom), 0, Math.PI * 2); og.stroke(); og.strokeStyle = 'rgba(255,255,255,.8)'; og.beginPath(); og.arc(hover.sx, hover.sy, Math.max(1, (st.size / 2) * st.zoom) + 1, 0, Math.PI * 2); og.stroke(); }
    scheduleHist();
  }
  // a thin outline of the selection, at view resolution
  function edgeOf(mask, W, H) {
    const s = mk(W, H); const sg = s.getContext('2d'); sg.drawImage(mask, 0, 0, W, H);
    const d = sg.getImageData(0, 0, W, H).data; const e = sg.createImageData(W, H); const p = e.data;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = (y * W + x) * 4 + 3; const on = d[i] > 127;
      if (on !== (d[i - 4] > 127) || on !== (d[i + 4] > 127) || on !== (d[i - W * 4] > 127) || on !== (d[i + W * 4] > 127)) { const dark = ((x + y) >> 2) & 1; p[i - 3] = p[i - 2] = p[i - 1] = dark ? 0 : 255; p[i] = 255; }
    }
    sg.putImageData(e, 0, 0); return s;
  }
  let histT = 0;
  function scheduleHist() { clearTimeout(histT); histT = setTimeout(() => { if (!lastComp) return; const H = histogram(lastComp); const hc = $('#ps-hist'); const x = hc.getContext('2d'); x.clearRect(0, 0, 256, 70);
    const max = Math.max(1, ...Array.from(H[3]).slice(2, 254)); const cols = ['rgba(220,38,38,.35)', 'rgba(22,163,74,.35)', 'rgba(37,99,235,.35)', 'rgba(18,35,63,.55)'];
    H.forEach((h, ci) => { x.fillStyle = cols[ci]; x.beginPath(); x.moveTo(0, 70); for (let i = 0; i < 256; i++) x.lineTo(i, 70 - Math.min(70, (h[i] / max) * 66)); x.lineTo(256, 70); x.fill(); }); }, 120); }

  // ------------------------------------------------------------------ history
  // Each entry holds what is needed to go back: a layer's pixels in a rectangle, a whole
  // layer stack (for size changes) or layer properties.
  const bytesOf = (e) => e.bytes || 0;
  function pushHistory(entry) {
    st.undo.push(entry); st.histBytes += bytesOf(entry);
    for (const r of st.redo) st.histBytes -= bytesOf(r); st.redo = [];
    while (st.undo.length > 1 && (st.histBytes > HISTORY_BYTES || st.undo.length > 60)) st.histBytes -= bytesOf(st.undo.shift());
    st.dirty = true; syncButtons();
  }
  function snapshotStack(label) {
    // whole document (size changes, merges, deletes): canvases are cloned
    let bytes = 0;
    const layers = st.doc.layers.map((l) => { const c = { ...l, canvas: l.canvas && l.kind === 'pixel' ? clone(l.canvas) : l.canvas, mask: l.mask ? clone(l.mask) : null, adjust: l.adjust ? JSON.parse(JSON.stringify(l.adjust)) : undefined, text: l.text ? { ...l.text } : undefined, shape: l.shape ? { ...l.shape } : undefined };
      if (c.canvas && l.kind === 'pixel') bytes += c.canvas.width * c.canvas.height * 4; if (c.mask) bytes += c.mask.width * c.mask.height * 4; return c; });
    return { type: 'stack', label, w: st.doc.w, h: st.doc.h, active: st.doc.active, layers, bytes };
  }
  function regionEntry(layer, target, rect, label) {
    const c = target === 'mask' ? layer.mask : layer.canvas;
    const x = Math.max(0, Math.floor(rect.x)), y = Math.max(0, Math.floor(rect.y));
    const w = Math.min(c.width - x, Math.ceil(rect.w + (rect.x - x))), h = Math.min(c.height - y, Math.ceil(rect.h + (rect.y - y)));
    if (w <= 0 || h <= 0) return null;
    return { type: 'region', label, id: layer.id, target, x, y, img: c.getContext('2d').getImageData(x, y, w, h), bytes: w * h * 4 };
  }
  function apply(entry) {
    // returns the inverse entry
    if (entry.type === 'sel') { const inv = { ...entry, sel: st.sel }; st.sel = entry.sel; st.selEdge = null; return inv; }
    if (entry.type === 'stack') { const inv = snapshotStack(entry.label); st.doc.w = entry.w; st.doc.h = entry.h; st.doc.layers = entry.layers; st.doc.active = entry.active; st.sel = null; return inv; }
    if (entry.type === 'region') {
      const l = st.doc.layers.find((q) => q.id === entry.id); if (!l) return null;
      const c = entry.target === 'mask' ? l.mask : l.canvas; if (!c) return null;
      const inv = { ...entry, img: c.getContext('2d').getImageData(entry.x, entry.y, entry.img.width, entry.img.height) };
      c.getContext('2d').putImageData(entry.img, entry.x, entry.y); return inv;
    }
    if (entry.type === 'props') {
      const l = st.doc.layers.find((q) => q.id === entry.id); if (!l) return null;
      const inv = { ...entry, props: Object.fromEntries(Object.keys(entry.props).map((k) => [k, structuredCloneSafe(l[k])])) };
      Object.assign(l, structuredCloneSafe(entry.props)); if (l.kind === 'text' || l.kind === 'shape') renderVector(l); return inv;
    }
    return null;
  }
  const structuredCloneSafe = (v) => (v && typeof v === 'object' && !(v instanceof HTMLCanvasElement) ? JSON.parse(JSON.stringify(v)) : v);
  function undo() { const e = st.undo.pop(); if (!e) return; st.histBytes -= bytesOf(e); const inv = apply(e); if (inv) { st.redo.push(inv); st.histBytes += bytesOf(inv); } after(t(`Undone: ${e.label}`, `เลิกทำ: ${e.label}`)); }
  function redo() { const e = st.redo.pop(); if (!e) return; st.histBytes -= bytesOf(e); const inv = apply(e); if (inv) { st.undo.push(inv); st.histBytes += bytesOf(inv); } after(t(`Redone: ${e.label}`, `ทำซ้ำ: ${e.label}`)); }
  function propsChange(l, props, label) { pushHistory({ type: 'props', label, id: l.id, props: Object.fromEntries(Object.keys(props).map((k) => [k, structuredCloneSafe(l[k])])) }); Object.assign(l, props); }
  function after(msg) { st.selEdge = null; renderLayers(); renderProps(); syncButtons(); draw(); if (msg) say(msg); }
  function syncButtons() { $('#ps-undo').disabled = !st.undo.length; $('#ps-redo').disabled = !st.redo.length; const on = !!st.doc; $('#ps-export').disabled = !on; $('#ps-saveproj').disabled = !on; }

  // ------------------------------------------------------------------ open / new
  async function decode(file) {
    if (/\.(heic|heif)$/i.test(file.name) || /heic|heif/i.test(file.type)) {
      if (!window.heic2any) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js'; s.onload = res; s.onerror = () => rej(new Error(t('Could not load the HEIC reader.', 'โหลดตัวอ่าน HEIC ไม่ได้'))); document.head.appendChild(s); });
      let b = await window.heic2any({ blob: file, toType: 'image/jpeg', quality: 0.95 }); if (Array.isArray(b)) b = b[0]; file = b;
    }
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (_) {
      const url = URL.createObjectURL(file);
      try { return await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error(t('This picture could not be read.', 'อ่านรูปนี้ไม่ได้'))); im.src = url; }); } finally { setTimeout(() => URL.revokeObjectURL(url), 30000); }
    }
  }
  function startDoc(w, h, name, base) {
    st.doc = { w, h, name, layers: [], active: null };
    const bg = mkLayer({ name: t('Background', 'พื้นหลัง'), canvas: base || mk(w, h) });
    st.doc.layers.push(bg); st.doc.active = bg.id; st.sel = null; st.undo = []; st.redo = []; st.histBytes = 0; st.cloneSrc = null; st.dirty = false;
    $('#ps-empty').hidden = true; $('#ps-name').textContent = name;
    fit(); after('');
  }
  async function openFile(file) {
    if (!file) return;
    if (/\.upphoto$/i.test(file.name)) return openProject(file);
    say(t('Opening…', 'กำลังเปิด…'));
    try {
      const im = await decode(file);
      const iw = im.width || im.naturalWidth, ih = im.height || im.naturalHeight;
      const f = fitPixels(iw, ih, MAX_PX);
      const c = mk(f.w, f.h); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, f.w, f.h);
      if (im.close) im.close();
      startDoc(f.w, f.h, file.name.replace(/\.[^.]+$/, ''), c);
      say(f.scaled ? t(`Opened at ${f.w}×${f.h} (${(f.w * f.h / 1e6).toFixed(1)} MP) — the largest size this device can edit; the original was ${iw}×${ih}.`, `เปิดที่ ${f.w}×${f.h} (${(f.w * f.h / 1e6).toFixed(1)} MP) ซึ่งเป็นขนาดใหญ่สุดที่อุปกรณ์นี้แก้ได้ ต้นฉบับ ${iw}×${ih}`) : t(`${iw}×${ih} · ${(iw * ih / 1e6).toFixed(1)} MP`, `${iw}×${ih} · ${(iw * ih / 1e6).toFixed(1)} MP`));
    } catch (e) { say(`❌ ${e.message || e}`); }
  }
  function canvasFromDataUrl(url) { return new Promise((res, rej) => { const im = new Image(); im.onload = () => { const c = mk(im.width, im.height); c.getContext('2d').drawImage(im, 0, 0); res(c); }; im.onerror = () => rej(new Error('bad image')); im.src = url; }); }
  async function openProject(file) {
    try {
      const p = JSON.parse(await file.text()); if (p.app !== 'upmypdf-photo') throw new Error(t('This is not a Photo Studio project.', 'ไฟล์นี้ไม่ใช่โปรเจกต์ Photo Studio'));
      st.doc = { w: p.w, h: p.h, name: p.name, layers: [], active: null };
      for (const q of p.layers) {
        const l = mkLayer({ ...q, canvas: null, mask: null });
        if (q.canvas) l.canvas = await canvasFromDataUrl(q.canvas);
        if (q.mask) l.mask = await canvasFromDataUrl(q.mask);
        if (l.kind === 'text') await ensureFont(l.text.font, l.text.bold);
        if (l.kind === 'text' || l.kind === 'shape') renderVector(l);
        st.doc.layers.push(l);
      }
      st.doc.active = st.doc.layers[st.doc.layers.length - 1].id; st.undo = []; st.redo = []; st.histBytes = 0; st.sel = null;
      $('#ps-empty').hidden = true; $('#ps-name').textContent = p.name; fit(); after(t('Project opened.', 'เปิดโปรเจกต์แล้ว'));
    } catch (e) { say(`❌ ${e.message || e}`); }
  }
  function projectBlob() {
    const p = { app: 'upmypdf-photo', version: 1, w: st.doc.w, h: st.doc.h, name: st.doc.name, layers: st.doc.layers.map((l) => ({
      id: l.id, name: l.name, kind: l.kind, x: l.x, y: l.y, visible: l.visible, opacity: l.opacity, blend: l.blend,
      canvas: l.kind === 'pixel' && l.canvas ? l.canvas.toDataURL('image/png') : null, mask: l.mask ? l.mask.toDataURL('image/png') : null,
      adjust: l.adjust, text: l.text, shape: l.shape })) };
    return new Blob([JSON.stringify(p)], { type: 'application/json' });
  }

  // ------------------------------------------------------------------ coordinates
  const toDoc = (e) => { const r = view.getBoundingClientRect(); const sx = e.clientX - r.left, sy = e.clientY - r.top; return { x: (sx - st.panX) / st.zoom, y: (sy - st.panY) / st.zoom, sx, sy }; };
  const inLayer = (l, p) => ({ x: p.x - l.x, y: p.y - l.y });

  // ------------------------------------------------------------------ painting
  function dabCanvas(size, hardness, color) {
    const d = mk(size, size); const x = d.getContext('2d'); const r = size / 2;
    const gr = x.createRadialGradient(r, r, 0, r, r, r); const c = color || '#000';
    gr.addColorStop(0, c); gr.addColorStop(Math.max(0.01, Math.min(0.99, hardness)), c); gr.addColorStop(1, hexA(c, 0));
    x.fillStyle = gr; x.fillRect(0, 0, size, size); return d;
  }
  const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
  function strokeTarget(l) {
    if (st.editMask) { if (!l.mask) { const m = mk(st.doc.w, st.doc.h); const mg = m.getContext('2d'); mg.fillStyle = '#fff'; mg.fillRect(0, 0, m.width, m.height); l.mask = m; } return { canvas: l.mask, off: { x: 0, y: 0 }, target: 'mask' }; }
    return { canvas: l.canvas, off: { x: l.x, y: l.y }, target: 'canvas' };
  }
  function beginPaint(p, e) {
    const l = L(); if (!l) return;
    if (l.kind !== 'pixel' && !st.editMask) { say(t('Pick a picture layer to paint on (or add a new layer).', 'เลือกเลเยอร์รูปภาพก่อนระบายสี (หรือเพิ่มเลเยอร์ใหม่)')); return; }
    if (!l.visible) { say(t('This layer is hidden.', 'เลเยอร์นี้ถูกซ่อนอยู่')); return; }
    if ((st.tool === 'clone' || st.tool === 'heal') && (e.altKey || st.pickSource)) { st.cloneSrc = { x: p.x, y: p.y }; st.pickSource = false; renderProps(); say(t('Source set. Now paint where you want to copy to.', 'ตั้งต้นทางแล้ว ระบายบริเวณที่ต้องการวางได้เลย')); draw(); return; }
    if ((st.tool === 'clone' || st.tool === 'heal') && !st.cloneSrc) { say(t('First choose a source: Alt-click, or press “Pick source” and tap.', 'เลือกต้นทางก่อน: กด Alt แล้วคลิก หรือกด “เลือกต้นทาง” แล้วแตะ')); return; }
    const tg = strokeTarget(l);
    const s = { tool: st.tool, l, tg, last: null, box: { x: 1e9, y: 1e9, x2: -1e9, y2: -1e9 }, before: clone(tg.canvas), off: tg.off };
    if (s.tool === 'clone' || s.tool === 'heal') { s.offset = { x: st.cloneSrc.x - p.x, y: st.cloneSrc.y - p.y }; s.snap = s.tool === 'clone' ? clone(tg.canvas) : null; }
    // with a selection, paint goes into a scratch layer that is clipped at the end
    if (st.sel && s.tool !== 'heal') { s.scratch = mk(tg.canvas.width, tg.canvas.height); }
    drag = { kind: 'paint', s }; dabTo(p); draw();
  }
  function dabTo(p) {
    const s = drag.s; const q = { x: p.x - s.off.x, y: p.y - s.off.y };
    const from = s.last || q; const dist = Math.hypot(q.x - from.x, q.y - from.y);
    const step = Math.max(1, st.size * 0.15); const n = s.last ? Math.max(1, Math.floor(dist / step)) : 1;
    const target = s.scratch || s.tg.canvas; const x = target.getContext('2d');
    const size = Math.max(1, Math.round(st.size));
    let col = st.color;
    if (s.tg.target === 'mask') col = st.tool === 'eraser' ? '#000' : '#fff';
    const dab = s.tool === 'brush' || s.tool === 'eraser' ? (s.dab || (s.dab = dabCanvas(size, st.hardness, s.tg.target === 'mask' ? '#fff' : col))) : null;
    for (let i = 1; i <= n; i++) {
      const tt = s.last ? i / n : 1; const cx = from.x + (q.x - from.x) * tt, cy = from.y + (q.y - from.y) * tt;
      const dx = cx - size / 2, dy = cy - size / 2;
      if (s.tool === 'brush' || s.tool === 'eraser') {
        x.globalAlpha = st.opacity * st.flow * 0.5;
        // on a mask, "brush" reveals and "eraser" hides; with a selection the scratch layer gets plain dabs
        x.globalCompositeOperation = s.scratch ? 'source-over' : (s.tool === 'eraser' && s.tg.target !== 'mask' ? 'destination-out' : (s.tg.target === 'mask' && s.tool === 'eraser' ? 'destination-out' : 'source-over'));
        x.drawImage(dab, dx, dy);
      } else if (s.tool === 'clone') {
        const pc = mk(size, size); const pg = pc.getContext('2d');
        pg.drawImage(s.snap, cx + s.offset.x - size / 2, cy + s.offset.y - size / 2, size, size, 0, 0, size, size);
        pg.globalCompositeOperation = 'destination-in'; pg.drawImage(dabCanvas(size, st.hardness, '#000'), 0, 0);
        x.globalAlpha = st.opacity; x.globalCompositeOperation = 'source-over'; x.drawImage(pc, dx, dy);
      } else if (s.tool === 'heal') {
        healDab(s.tg.canvas, cx + s.offset.x, cy + s.offset.y, cx, cy, size / 2, st.hardness * 0.7);
      }
      s.box.x = Math.min(s.box.x, dx); s.box.y = Math.min(s.box.y, dy); s.box.x2 = Math.max(s.box.x2, dx + size); s.box.y2 = Math.max(s.box.y2, dy + size);
    }
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    if (s.scratch) {
      // preview: scratch clipped by selection drawn as a live stroke
      const lv = mk(s.scratch.width, s.scratch.height); const lg = lv.getContext('2d'); lg.drawImage(s.scratch, 0, 0);
      lg.globalCompositeOperation = 'destination-in'; lg.drawImage(st.sel, -s.off.x, -s.off.y);
      liveStroke = s.tg.target === 'canvas' ? { canvas: lv, op: s.tool === 'eraser' ? 'destination-out' : 'source-over' } : null;
      s.clipped = lv;
    }
    if (s.tool === 'clone' || s.tool === 'heal') drag.srcNow = { x: p.x + s.offset.x, y: p.y + s.offset.y };
    s.last = q;
  }
  function endPaint() {
    const s = drag.s;
    if (s.scratch && s.clipped) {
      const x = s.tg.canvas.getContext('2d');
      if (s.tg.target === 'mask') { x.globalCompositeOperation = s.tool === 'eraser' ? 'destination-out' : 'source-over'; if (s.tool !== 'eraser') { const w = mk(s.clipped.width, s.clipped.height); const wg = w.getContext('2d'); wg.drawImage(s.clipped, 0, 0); wg.globalCompositeOperation = 'source-in'; wg.fillStyle = '#fff'; wg.fillRect(0, 0, w.width, w.height); x.drawImage(w, 0, 0); } else x.drawImage(s.clipped, 0, 0); }
      else { x.globalCompositeOperation = s.tool === 'eraser' ? 'destination-out' : 'source-over'; x.drawImage(s.clipped, 0, 0); }
      x.globalCompositeOperation = 'source-over';
    }
    liveStroke = null;
    const rect = { x: s.box.x, y: s.box.y, w: s.box.x2 - s.box.x, h: s.box.y2 - s.box.y };
    // history: the "before" pixels of the touched rectangle
    const fake = { id: s.l.id, mask: s.before, canvas: s.before };
    const e = regionEntry(fake, s.tg.target, rect, TOOLS.find((q) => q[0] === s.tool)[2].split(' (')[0]);
    if (e) { e.id = s.l.id; pushHistory(e); }
    renderLayers();
  }

  // ------------------------------------------------------------------ selections
  function setSelection(mask, label) {
    pushHistory({ type: 'sel', label, sel: st.sel, bytes: 0 });
    st.sel = mask; st.selEdge = null; draw();
  }
  function shapeMask(kind, box, pts) {
    const m = mk(st.doc.w, st.doc.h); const x = m.getContext('2d'); x.fillStyle = '#fff'; x.beginPath();
    if (kind === 'rect') x.rect(box.x, box.y, box.w, box.h);
    else if (kind === 'ellipse') x.ellipse(box.x + box.w / 2, box.y + box.h / 2, Math.abs(box.w / 2), Math.abs(box.h / 2), 0, 0, Math.PI * 2);
    else { pts.forEach((p, i) => (i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y))); x.closePath(); }
    x.fill(); return m;
  }
  const normBox = (b) => ({ x: Math.min(b.x, b.x + b.w), y: Math.min(b.y, b.y + b.h), w: Math.abs(b.w), h: Math.abs(b.h) });
  function selectionOp(op) {
    if (!st.doc) return; const l = L();
    if (op === 'all') { const m = mk(st.doc.w, st.doc.h); const x = m.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, m.width, m.height); setSelection(m, t('Select all', 'เลือกทั้งหมด')); return; }
    if (op === 'none') { if (st.sel) setSelection(null, t('Deselect', 'ยกเลิกการเลือก')); return; }
    if (!st.sel) { say(t('Make a selection first.', 'เลือกพื้นที่ก่อน')); return; }
    if (op === 'invert') { const m = mk(st.doc.w, st.doc.h); const x = m.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, m.width, m.height); x.globalCompositeOperation = 'destination-out'; x.drawImage(st.sel, 0, 0); setSelection(m, t('Invert selection', 'กลับด้านการเลือก')); return; }
    if (!l || l.kind !== 'pixel') { say(t('Pick a picture layer.', 'เลือกเลเยอร์รูปภาพ')); return; }
    const b = maskBounds(st.sel); if (!b) return;
    const lb = { x: b.x - l.x, y: b.y - l.y, w: b.w, h: b.h };
    if (op === 'copy') {
      const c = mk(st.doc.w, st.doc.h); const x = c.getContext('2d'); x.drawImage(l.canvas, l.x, l.y); x.globalCompositeOperation = 'destination-in'; x.drawImage(st.sel, 0, 0);
      addLayer(mkLayer({ name: t('Copied part', 'ส่วนที่คัดลอก'), canvas: c }), t('Copy to new layer', 'คัดลอกเป็นเลเยอร์ใหม่')); return;
    }
    const e = regionEntry(l, 'canvas', lb, op === 'delete' ? t('Delete inside', 'ลบด้านใน') : t('Fill', 'เติมสี'));
    const x = l.canvas.getContext('2d');
    if (op === 'delete') { x.globalCompositeOperation = 'destination-out'; x.drawImage(st.sel, -l.x, -l.y); }
    if (op === 'fill') { const f = mk(st.doc.w, st.doc.h); const fg = f.getContext('2d'); fg.fillStyle = st.color; fg.fillRect(0, 0, f.width, f.height); fg.globalCompositeOperation = 'destination-in'; fg.drawImage(st.sel, 0, 0); x.drawImage(f, -l.x, -l.y); }
    x.globalCompositeOperation = 'source-over';
    if (e) pushHistory(e); after('');
  }

  // ------------------------------------------------------------------ layer ops
  function addLayer(l, label, below) {
    pushHistory(snapshotStack(label));
    const i = st.doc.layers.findIndex((q) => q.id === st.doc.active);
    st.doc.layers.splice(below ? Math.max(0, i) : i + 1, 0, l); st.doc.active = l.id; after('');
  }
  function layerOp(op) {
    if (!st.doc) return; const l = L(); const i = st.doc.layers.indexOf(l);
    if (op === 'add') return addLayer(mkLayer({ name: `${t('Layer', 'เลเยอร์')} ${st.doc.layers.length + 1}`, canvas: mk(st.doc.w, st.doc.h) }), t('New layer', 'เลเยอร์ใหม่'));
    if (op === 'adjust') return addLayer(mkLayer({ name: t('Adjustment', 'ปรับแต่ง'), kind: 'adjust', adjust: defaultAdjust() }), t('New adjustment', 'เลเยอร์ปรับแต่งใหม่'));
    if (!l) return;
    if (op === 'dup') { const c = { ...l, id: newId(), name: `${l.name} ${t('copy', 'สำเนา')}`, canvas: l.canvas && l.kind === 'pixel' ? clone(l.canvas) : l.canvas, mask: l.mask ? clone(l.mask) : null, adjust: l.adjust && JSON.parse(JSON.stringify(l.adjust)), text: l.text && { ...l.text }, shape: l.shape && { ...l.shape } }; if (c.kind !== 'pixel' && c.kind !== 'adjust') renderVector(c); return addLayer(c, t('Duplicate layer', 'ทำสำเนาเลเยอร์')); }
    if (op === 'del') { if (st.doc.layers.length < 2) { say(t('A picture needs at least one layer.', 'ต้องมีอย่างน้อยหนึ่งเลเยอร์')); return; } pushHistory(snapshotStack(t('Delete layer', 'ลบเลเยอร์'))); st.doc.layers.splice(i, 1); st.doc.active = st.doc.layers[Math.max(0, i - 1)].id; return after(''); }
    if (op === 'up' || op === 'down') { const j = op === 'up' ? i + 1 : i - 1; if (j < 0 || j >= st.doc.layers.length) return; pushHistory(snapshotStack(t('Move layer', 'ย้ายลำดับเลเยอร์'))); [st.doc.layers[i], st.doc.layers[j]] = [st.doc.layers[j], st.doc.layers[i]]; return after(''); }
    if (op === 'mask') {
      if (l.mask) { pushHistory(snapshotStack(t('Delete mask', 'ลบมาสก์'))); l.mask = null; st.editMask = false; return after(''); }
      pushHistory(snapshotStack(t('Add mask', 'เพิ่มมาสก์')));
      const m = mk(st.doc.w, st.doc.h); const x = m.getContext('2d'); x.fillStyle = '#fff';
      if (st.sel) x.drawImage(st.sel, 0, 0); else x.fillRect(0, 0, m.width, m.height);
      l.mask = m; st.editMask = true; return after(t('Mask added. Paint with the brush to show, with the eraser to hide.', 'เพิ่มมาสก์แล้ว ระบายด้วยแปรงเพื่อแสดง ใช้ยางลบเพื่อซ่อน'));
    }
    if (op === 'merge' || op === 'flatten') {
      if (op === 'merge' && i < 1) return;
      pushHistory(snapshotStack(op === 'merge' ? t('Merge down', 'รวมลง') : t('Flatten', 'รวมทั้งหมด')));
      if (op === 'flatten') { const c = composite(st.doc.w, st.doc.h, 1); const bg = mkLayer({ name: t('Background', 'พื้นหลัง'), canvas: c }); st.doc.layers = [bg]; st.doc.active = bg.id; return after(''); }
      const keep = st.doc.layers; const below = keep[i - 1];
      st.doc.layers = [below, l]; const c = composite(st.doc.w, st.doc.h, 1); st.doc.layers = keep;
      const m = mkLayer({ name: below.name, canvas: c }); keep.splice(i - 1, 2, m); st.doc.active = m.id; return after('');
    }
  }

  // ------------------------------------------------------------------ image ops (whole document)
  function transformDoc(label, fn) {
    pushHistory(snapshotStack(label)); fn(); st.sel = null; st.selEdge = null; st.cloneSrc = null; fit(); after(label);
  }
  function rotateDoc(deg) {
    transformDoc(deg === 180 ? t('Rotate 180°', 'หมุน 180°') : deg === 90 ? t('Rotate right', 'หมุนขวา') : t('Rotate left', 'หมุนซ้าย'), () => {
      const W = st.doc.w, H = st.doc.h; const swap = deg !== 180;
      const rot = (c, w, h) => { const n = mk(swap ? h : w, swap ? w : h); const x = n.getContext('2d'); x.translate(n.width / 2, n.height / 2); x.rotate(deg * Math.PI / 180); x.drawImage(c, -w / 2, -h / 2); return n; };
      for (const l of st.doc.layers) {
        if (l.kind === 'pixel') { const full = mk(W, H); full.getContext('2d').drawImage(l.canvas, l.x, l.y); l.canvas = rot(full, W, H); l.x = 0; l.y = 0; }
        else if (l.kind === 'text' || l.kind === 'shape') { const cx = l.x - (l.pad || 0) + l.canvas.width / 2, cy = l.y - (l.pad || 0) + l.canvas.height / 2; const [nx, ny] = deg === 90 ? [H - cy, cx] : deg === -90 ? [cy, W - cx] : [W - cx, H - cy]; l.x = nx - l.canvas.width / 2 + (l.pad || 0); l.y = ny - l.canvas.height / 2 + (l.pad || 0); }
        if (l.mask) l.mask = rot(l.mask, W, H);
      }
      if (swap) { st.doc.w = H; st.doc.h = W; }
    });
  }
  function flipDoc(h) {
    transformDoc(h ? t('Flip horizontal', 'พลิกแนวนอน') : t('Flip vertical', 'พลิกแนวตั้ง'), () => {
      const W = st.doc.w, H = st.doc.h;
      const fl = (c) => { const n = mk(c.width, c.height); const x = n.getContext('2d'); x.translate(h ? n.width : 0, h ? 0 : n.height); x.scale(h ? -1 : 1, h ? 1 : -1); x.drawImage(c, 0, 0); return n; };
      for (const l of st.doc.layers) {
        if (l.kind === 'pixel') { const full = mk(W, H); full.getContext('2d').drawImage(l.canvas, l.x, l.y); l.canvas = fl(full); l.x = 0; l.y = 0; }
        else if (l.kind === 'text' || l.kind === 'shape') { if (h) l.x = W - (l.x - (l.pad || 0)) - l.canvas.width + (l.pad || 0); else l.y = H - (l.y - (l.pad || 0)) - l.canvas.height + (l.pad || 0); }
        if (l.mask) l.mask = fl(l.mask);
      }
    });
  }
  function cropDoc(b) {
    b = normBox(b); b.x = Math.max(0, Math.round(b.x)); b.y = Math.max(0, Math.round(b.y)); b.w = Math.min(st.doc.w - b.x, Math.round(b.w)); b.h = Math.min(st.doc.h - b.y, Math.round(b.h));
    if (b.w < 2 || b.h < 2) return;
    transformDoc(t('Crop', 'ครอป'), () => {
      for (const l of st.doc.layers) {
        if (l.kind === 'pixel') { const n = mk(b.w, b.h); n.getContext('2d').drawImage(l.canvas, l.x - b.x, l.y - b.y); l.canvas = n; l.x = 0; l.y = 0; }
        else if (l.kind === 'text' || l.kind === 'shape') { l.x -= b.x; l.y -= b.y; }
        if (l.mask) { const n = mk(b.w, b.h); n.getContext('2d').drawImage(l.mask, -b.x, -b.y); l.mask = n; }
      }
      st.doc.w = b.w; st.doc.h = b.h;
    });
  }
  function resizeDoc(w, h) {
    const f = fitPixels(w, h, MAX_PX); w = f.w; h = f.h;
    const kx = w / st.doc.w, ky = h / st.doc.h;
    transformDoc(t('Resize', 'ปรับขนาด'), () => {
      const rs = (c, cw, ch) => { const n = mk(cw, ch); const x = n.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, cw, ch); return n; };
      for (const l of st.doc.layers) {
        if (l.kind === 'pixel') { l.canvas = rs(l.canvas, l.canvas.width * kx, l.canvas.height * ky); l.x *= kx; l.y *= ky; }
        else if (l.kind === 'text') { l.text.size = Math.max(4, l.text.size * Math.min(kx, ky)); l.x *= kx; l.y *= ky; renderVector(l); }
        else if (l.kind === 'shape') { l.shape.w *= kx; l.shape.h *= ky; l.shape.strokeW *= Math.min(kx, ky); l.x *= kx; l.y *= ky; renderVector(l); }
        if (l.mask) l.mask = rs(l.mask, w, h);
      }
      st.doc.w = w; st.doc.h = h;
    });
  }

  // ------------------------------------------------------------------ filters (destructive, active pixel layer, inside selection)
  function filterLayer(label, fn) {
    const l = L(); if (!l || l.kind !== 'pixel') { say(t('Pick a picture layer.', 'เลือกเลเยอร์รูปภาพ')); return; }
    const e = regionEntry(l, 'canvas', { x: 0, y: 0, w: l.canvas.width, h: l.canvas.height }, label);
    const out = fn(l.canvas);
    const x = l.canvas.getContext('2d');
    if (st.sel) { const m = mk(out.width, out.height); const mg = m.getContext('2d'); mg.drawImage(out, 0, 0); mg.globalCompositeOperation = 'destination-in'; mg.drawImage(st.sel, -l.x, -l.y); x.drawImage(m, 0, 0); }
    else { x.globalCompositeOperation = 'copy'; x.drawImage(out, 0, 0); x.globalCompositeOperation = 'source-over'; }
    if (e) pushHistory(e); after(label);
  }
  const cssFilter = (f) => (c) => { const n = mk(c.width, c.height); const x = n.getContext('2d'); x.filter = f; x.drawImage(c, 0, 0); x.filter = 'none'; return n; };
  function pixelFilter(fn) { return (c) => { const n = clone(c); const x = n.getContext('2d'); const id = x.getImageData(0, 0, n.width, n.height); fn(id.data, n.width, n.height); x.putImageData(id, 0, 0); return n; }; }
  const sharpen = pixelFilter((p, W, H) => {
    const src = new Uint8ClampedArray(p);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) p[i + c] = 5 * src[i + c] - src[i - 4 + c] - src[i + 4 + c] - src[i - W * 4 + c] - src[i + W * 4 + c]; }
  });
  // CSS canvas filters are missing in older Safari: grey/sepia/invert also have pixel versions
  const gray = pixelFilter((p) => { for (let i = 0; i < p.length; i += 4) { const v = 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2]; p[i] = p[i + 1] = p[i + 2] = v; } });
  const sepia = pixelFilter((p) => { for (let i = 0; i < p.length; i += 4) { const r = p[i], g2 = p[i + 1], b = p[i + 2]; p[i] = 0.393 * r + 0.769 * g2 + 0.189 * b; p[i + 1] = 0.349 * r + 0.686 * g2 + 0.168 * b; p[i + 2] = 0.272 * r + 0.534 * g2 + 0.131 * b; } });
  const invert = pixelFilter((p) => { for (let i = 0; i < p.length; i += 4) { p[i] = 255 - p[i]; p[i + 1] = 255 - p[i + 1]; p[i + 2] = 255 - p[i + 2]; } });
  const vignette = (c) => { const n = clone(c); const x = n.getContext('2d'); const r = Math.hypot(n.width, n.height) / 2; const gr = x.createRadialGradient(n.width / 2, n.height / 2, r * 0.45, n.width / 2, n.height / 2, r); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.55)'); x.globalCompositeOperation = 'source-atop'; x.fillStyle = gr; x.fillRect(0, 0, n.width, n.height); return n; };
  const blurBy = (px) => { const f = cssFilter(`blur(${px}px)`); return (c) => { const probe = mk(1, 1).getContext('2d'); if (!('filter' in probe)) return boxBlurCanvas(c, px); return f(c); }; };
  function boxBlurCanvas(c, r) { const s = 1 / Math.max(1, r / 2); const sm = mk(c.width * s, c.height * s); sm.getContext('2d').drawImage(c, 0, 0, sm.width, sm.height); const n = mk(c.width, c.height); const x = n.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(sm, 0, 0, n.width, n.height); return n; }
  const FILTERS = [
    [t('Blur', 'เบลอ'), () => filterLayer(t('Blur', 'เบลอ'), blurBy(Math.max(2, Math.round(Math.max(st.doc.w, st.doc.h) / 400))))],
    [t('Sharpen', 'เพิ่มความคม'), () => filterLayer(t('Sharpen', 'เพิ่มความคม'), sharpen)],
    [t('Black & white', 'ขาวดำ'), () => filterLayer(t('Black & white', 'ขาวดำ'), gray)],
    [t('Sepia', 'ซีเปีย'), () => filterLayer(t('Sepia', 'ซีเปีย'), sepia)],
    [t('Invert', 'กลับสี'), () => filterLayer(t('Invert', 'กลับสี'), invert)],
    [t('Vignette', 'ขอบมืด'), () => filterLayer(t('Vignette', 'ขอบมืด'), vignette)],
  ];
  $('#ps-filters').innerHTML = FILTERS.map(([n], i) => `<button class="ps-btn" type="button" data-f="${i}">${n}</button>`).join('');
  $('#ps-filters').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b && st.doc) FILTERS[+b.dataset.f][1](); });

  // quick looks = a ready-made adjustment layer (still editable afterwards)
  function autoLevels() {
    const H = histogram(composite(Math.min(st.doc.w, 800), Math.round(Math.min(st.doc.w, 800) * st.doc.h / st.doc.w), Math.min(1, 800 / st.doc.w)))[3];
    const tot = H.reduce((a, b) => a + b, 0); let acc = 0, lo = 0, hi = 255;
    for (let i = 0; i < 256; i++) { acc += H[i]; if (acc > tot * 0.005) { lo = i; break; } }
    acc = 0; for (let i = 255; i >= 0; i--) { acc += H[i]; if (acc > tot * 0.005) { hi = i; break; } }
    const a = defaultAdjust(); a.levels = { black: Math.min(lo, 60), gamma: 1, white: Math.max(hi, 195) }; a.vibrance = 12; return a;
  }
  const LOOKS = [
    [t('Auto fix', 'ปรับอัตโนมัติ'), () => autoLevels()],
    [t('Brighter', 'สว่างขึ้น'), () => ({ ...defaultAdjust(), exposure: 18, shadows: 20 })],
    [t('Vivid', 'สีสด'), () => ({ ...defaultAdjust(), contrast: 15, vibrance: 35, saturation: 8 })],
    [t('Warm', 'โทนอุ่น'), () => ({ ...defaultAdjust(), temperature: 30, tint: -4 })],
    [t('Cool', 'โทนเย็น'), () => ({ ...defaultAdjust(), temperature: -30 })],
    [t('Black & white', 'ขาวดำ'), () => ({ ...defaultAdjust(), saturation: -100, contrast: 12 })],
    [t('Matte', 'ด้าน'), () => { const a = defaultAdjust(); a.curves.rgb = [[0, 28], [128, 124], [255, 236]]; a.saturation = -12; return a; }],
  ];
  $('#ps-looks').innerHTML = LOOKS.map(([n], i) => `<button class="ps-btn" type="button" data-k="${i}">${n}</button>`).join('');
  $('#ps-looks').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (!b || !st.doc) return; const [n, f] = LOOKS[+b.dataset.k]; const l = mkLayer({ name: n, kind: 'adjust', adjust: { ...defaultAdjust(), ...f() } }); const top = st.doc.layers[st.doc.layers.length - 1]; st.doc.active = top.id; addLayer(l, n); say(t(`${n} added as an adjustment layer — change it or hide it any time.`, `เพิ่ม “${n}” เป็นเลเยอร์ปรับแต่งแล้ว แก้หรือซ่อนได้ทุกเมื่อ`)); });

  // ------------------------------------------------------------------ layers panel
  function renderLayers() {
    const ul = $('#ps-layers'); ul.textContent = '';
    if (!st.doc) return;
    for (const l of st.doc.layers) {
      const li = document.createElement('li'); li.className = 'ps-layer'; li.setAttribute('role', 'option'); li.dataset.id = l.id; li.setAttribute('aria-selected', String(l.id === st.doc.active));
      const th = mk(34, 34); const tg = th.getContext('2d');
      if (l.kind === 'adjust') { tg.fillStyle = '#12233F'; tg.font = '20px sans-serif'; tg.textAlign = 'center'; tg.textBaseline = 'middle'; tg.fillText('◐', 17, 18); }
      else if (l.canvas) { const k = Math.min(34 / (l.kind === 'pixel' ? st.doc.w : l.canvas.width), 34 / (l.kind === 'pixel' ? st.doc.h : l.canvas.height)); if (l.kind === 'pixel') tg.drawImage(l.canvas, l.x * k, l.y * k, l.canvas.width * k, l.canvas.height * k); else tg.drawImage(l.canvas, 0, 0, l.canvas.width * k, l.canvas.height * k); }
      li.appendChild(th);
      if (l.mask) { const mt = mk(34, 34); mt.getContext('2d').fillStyle = '#000'; mt.getContext('2d').fillRect(0, 0, 34, 34); mt.getContext('2d').drawImage(l.mask, 0, 0, 34, 34); mt.title = t('Mask — click to paint on it', 'มาสก์ — คลิกเพื่อระบาย'); mt.dataset.mask = '1'; if (st.editMask && l.id === st.doc.active) mt.style.outline = '2px solid #1F5FBF'; li.appendChild(mt); }
      const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = l.name; nm.title = t('Double-click to rename', 'ดับเบิลคลิกเพื่อเปลี่ยนชื่อ'); li.appendChild(nm);
      const eye = document.createElement('button'); eye.type = 'button'; eye.className = 'ps-ico'; eye.dataset.eye = '1'; eye.textContent = l.visible ? '👁' : '◌'; eye.setAttribute('aria-label', l.visible ? t('Hide layer', 'ซ่อนเลเยอร์') : t('Show layer', 'แสดงเลเยอร์')); li.appendChild(eye);
      ul.appendChild(li);
    }
    const a = L(); if (a) { $('#ps-lblend').value = a.blend; $('#ps-lop').value = Math.round(a.opacity * 100); $('#ps-lopv').textContent = Math.round(a.opacity * 100); }
    $('#ps-adjsec').hidden = !(a && a.kind === 'adjust');
    if (a && a.kind === 'adjust') renderAdjust(a);
  }
  $('#ps-layers').addEventListener('click', (e) => {
    const li = e.target.closest('[data-id]'); if (!li) return; const l = st.doc.layers.find((q) => q.id === li.dataset.id);
    if (e.target.closest('[data-eye]')) { propsChange(l, { visible: !l.visible }, l.visible ? t('Hide layer', 'ซ่อนเลเยอร์') : t('Show layer', 'แสดงเลเยอร์')); return after(''); }
    st.editMask = !!e.target.closest('[data-mask]');
    st.doc.active = l.id;
    if (l.kind === 'text') setTool('text', true); else if (l.kind === 'shape') setTool('shape', true);
    after('');
  });
  $('#ps-layers').addEventListener('dblclick', (e) => { const li = e.target.closest('[data-id]'); if (!li) return; const l = st.doc.layers.find((q) => q.id === li.dataset.id); const n = prompt(t('Layer name', 'ชื่อเลเยอร์'), l.name); if (n && n.trim()) { propsChange(l, { name: n.trim() }, t('Rename layer', 'เปลี่ยนชื่อเลเยอร์')); after(''); } });
  host.querySelectorAll('[data-l]').forEach((b) => b.addEventListener('click', () => layerOp(b.dataset.l)));
  host.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', () => selectionOp(b.dataset.s)));
  $('#ps-lblend').addEventListener('change', (e) => { const l = L(); if (l) { propsChange(l, { blend: e.target.value }, t('Blend mode', 'โหมดผสม')); after(''); } });
  let opStart = null;
  $('#ps-lop').addEventListener('input', (e) => { const l = L(); if (!l) return; if (opStart === null) opStart = l.opacity; l.opacity = e.target.value / 100; $('#ps-lopv').textContent = e.target.value; draw(); });
  $('#ps-lop').addEventListener('change', () => { const l = L(); if (!l || opStart === null) return; const v = l.opacity; l.opacity = opStart; opStart = null; propsChange(l, { opacity: v }, t('Opacity', 'ความทึบ')); after(''); });

  // ------------------------------------------------------------------ adjustment panel
  let adjStart = null; let curveCh = 'rgb';
  const SL = [['exposure', t('Exposure', 'การรับแสง')], ['brightness', t('Brightness', 'ความสว่าง')], ['contrast', t('Contrast', 'คอนทราสต์')], ['highlights', t('Highlights', 'ส่วนสว่าง')], ['shadows', t('Shadows', 'ส่วนมืด')], ['whites', t('Whites', 'สีขาว')], ['blacks', t('Blacks', 'สีดำ')], ['saturation', t('Saturation', 'ความอิ่มสี')], ['vibrance', t('Vibrance', 'ความสดของสี')], ['temperature', t('Temperature', 'อุณหภูมิสี')], ['tint', t('Tint', 'โทนสี')]];
  function renderAdjust(l) {
    const a = l.adjust; const sec = $('#ps-adjsec');
    sec.innerHTML = `<h3>${t('Adjustments', 'การปรับแต่ง')}</h3>${SL.map(([k, n]) => `<div class="ps-row"><label for="ps-a-${k}">${n}</label><input type="range" id="ps-a-${k}" data-a="${k}" min="-100" max="100" value="${a[k]}"><output>${a[k]}</output></div>`).join('')}
      <h3 style="margin-top:12px">${t('Levels', 'เลเวล')}</h3>
      <div class="ps-row"><label for="ps-lv-b">${t('Black point', 'จุดดำ')}</label><input type="range" id="ps-lv-b" data-lv="black" min="0" max="250" value="${a.levels.black}"><output>${a.levels.black}</output></div>
      <div class="ps-row"><label for="ps-lv-g">${t('Midtones', 'โทนกลาง')}</label><input type="range" id="ps-lv-g" data-lv="gamma" min="10" max="300" value="${Math.round(a.levels.gamma * 100)}"><output>${a.levels.gamma.toFixed(2)}</output></div>
      <div class="ps-row"><label for="ps-lv-w">${t('White point', 'จุดขาว')}</label><input type="range" id="ps-lv-w" data-lv="white" min="5" max="255" value="${a.levels.white}"><output>${a.levels.white}</output></div>
      <h3 style="margin-top:12px">${t('Curves', 'เคิร์ฟ')}</h3>
      <div class="ps-row"><select id="ps-cch" aria-label="${t('Curve channel', 'ช่องสีของเคิร์ฟ')}"><option value="rgb">RGB</option><option value="r">${t('Red', 'แดง')}</option><option value="g">${t('Green', 'เขียว')}</option><option value="b">${t('Blue', 'น้ำเงิน')}</option></select><button class="ps-btn" type="button" id="ps-creset">${t('Reset', 'รีเซ็ต')}</button></div>
      <canvas class="ps-curve" id="ps-curve" width="256" height="256" aria-label="${t('Curve: click to add a point, drag to move, double-click to remove', 'เคิร์ฟ: คลิกเพิ่มจุด ลากเพื่อย้าย ดับเบิลคลิกเพื่อลบ')}"></canvas>
      <div class="ps-mini"><button class="ps-btn" type="button" id="ps-areset">${t('Reset all', 'รีเซ็ตทั้งหมด')}</button></div>`;
    $('#ps-cch').value = curveCh; drawCurve(l);
    sec.querySelectorAll('input[type=range]').forEach((r) => {
      r.addEventListener('input', () => { if (!adjStart) adjStart = JSON.parse(JSON.stringify(l.adjust));
        if (r.dataset.a) { l.adjust[r.dataset.a] = +r.value; r.nextElementSibling.textContent = r.value; }
        else { const k = r.dataset.lv; l.adjust.levels[k] = k === 'gamma' ? r.value / 100 : +r.value; r.nextElementSibling.textContent = k === 'gamma' ? (r.value / 100).toFixed(2) : r.value; }
        draw(); });
      r.addEventListener('change', commitAdjust);
    });
    $('#ps-cch').onchange = (e) => { curveCh = e.target.value; drawCurve(l); };
    $('#ps-creset').onclick = () => { adjStart = JSON.parse(JSON.stringify(l.adjust)); l.adjust.curves[curveCh] = [[0, 0], [255, 255]]; commitAdjust(); renderAdjust(l); };
    $('#ps-areset').onclick = () => { adjStart = JSON.parse(JSON.stringify(l.adjust)); l.adjust = defaultAdjust(); commitAdjust(); renderAdjust(l); };
    const cc = $('#ps-curve'); let dragPt = -1;
    const cpt = (e) => { const r = cc.getBoundingClientRect(); return [Math.max(0, Math.min(255, ((e.clientX - r.left) / r.width) * 255)), Math.max(0, Math.min(255, 255 - ((e.clientY - r.top) / r.height) * 255))]; };
    cc.onpointerdown = (e) => { const p = cpt(e); const pts = l.adjust.curves[curveCh]; adjStart = JSON.parse(JSON.stringify(l.adjust));
      dragPt = pts.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 14);
      if (dragPt < 0) { pts.push(p); pts.sort((a2, b) => a2[0] - b[0]); dragPt = pts.indexOf(p); }
      cc.setPointerCapture(e.pointerId); drawCurve(l); draw(); };
    cc.onpointermove = (e) => { if (dragPt < 0) return; const pts = l.adjust.curves[curveCh]; const p = cpt(e);
      const lo = dragPt > 0 ? pts[dragPt - 1][0] + 1 : 0, hi = dragPt < pts.length - 1 ? pts[dragPt + 1][0] - 1 : 255;
      pts[dragPt] = [dragPt === 0 ? Math.min(p[0], hi) : dragPt === pts.length - 1 ? Math.max(p[0], lo) : Math.max(lo, Math.min(hi, p[0])), p[1]]; drawCurve(l); draw(); };
    cc.onpointerup = () => { if (dragPt >= 0) { dragPt = -1; commitAdjust(); } };
    cc.ondblclick = (e) => { const p = cpt(e); const pts = l.adjust.curves[curveCh]; const i = pts.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 14); if (i > 0 && i < pts.length - 1) { adjStart = JSON.parse(JSON.stringify(l.adjust)); pts.splice(i, 1); commitAdjust(); drawCurve(l); } };
    function commitAdjust() { if (!adjStart) return; const now = l.adjust; l.adjust = adjStart; adjStart = null; propsChange(l, { adjust: JSON.parse(JSON.stringify(now)) }, t('Adjust', 'ปรับแต่ง')); draw(); }
  }
  function drawCurve(l) {
    const cc = $('#ps-curve'); if (!cc) return; const x = cc.getContext('2d'); x.clearRect(0, 0, 256, 256);
    x.strokeStyle = '#D7DDE6'; x.lineWidth = 1; for (let i = 64; i < 256; i += 64) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 256); x.moveTo(0, i); x.lineTo(256, i); x.stroke(); }
    if (lastComp) { const H = histogram(lastComp)[curveCh === 'rgb' ? 3 : 'rgb'.indexOf(curveCh)]; const m = Math.max(1, ...Array.from(H).slice(2, 254)); x.fillStyle = 'rgba(79,91,107,.18)'; for (let i = 0; i < 256; i++) { const h = Math.min(256, (H[i] / m) * 200); x.fillRect(i, 256 - h, 1, h); } }
    const pts = l.adjust.curves[curveCh]; const tb = curveTable(pts);
    x.strokeStyle = curveCh === 'r' ? '#DC2626' : curveCh === 'g' ? '#16A34A' : curveCh === 'b' ? '#2563EB' : '#12233F'; x.lineWidth = 2; x.beginPath();
    for (let i = 0; i < 256; i++) (i ? x.lineTo : x.moveTo).call(x, i, 255 - tb[i]); x.stroke();
    x.fillStyle = '#fff'; x.strokeStyle = '#1F5FBF'; for (const p of pts) { x.beginPath(); x.arc(p[0], 255 - p[1], 5, 0, Math.PI * 2); x.fill(); x.stroke(); }
  }

  // ------------------------------------------------------------------ tool properties panel
  function setTool(k, keepLayer) {
    st.tool = k; host.querySelectorAll('.ps-tool').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pstool === k)));
    view.style.cursor = k === 'hand' ? 'grab' : k === 'move' ? 'move' : k === 'text' ? 'text' : 'crosshair';
    if (!keepLayer && st.editMask && !['brush', 'eraser'].includes(k)) st.editMask = false;
    renderProps(); draw();
  }
  const rangeRow = (id, label, min, max, val, step = 1) => `<div class="ps-row"><label for="${id}">${label}</label><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"><output>${val}</output></div>`;
  function renderProps() {
    const p = $('#ps-props'); const k = st.tool; const l = L();
    const name = (TOOLS.find((q) => q[0] === k) || [])[2] || '';
    let h = `<h3>${name.split(' (')[0].split(' —')[0]}</h3>`;
    if (['brush', 'eraser', 'clone', 'heal'].includes(k)) {
      if (k === 'brush') h += `<div class="ps-row"><label for="ps-color">${t('Colour', 'สี')}</label><input type="color" id="ps-color" value="${st.color}"></div>`;
      h += rangeRow('ps-size', t('Size', 'ขนาด'), 1, 600, st.size) + rangeRow('ps-hard', t('Hardness', 'ความคมของขอบ'), 0, 100, Math.round(st.hardness * 100)) + (k !== 'heal' ? rangeRow('ps-opac', t('Opacity', 'ความทึบ'), 1, 100, Math.round(st.opacity * 100)) : '');
      if (k === 'clone' || k === 'heal') h += `<div class="ps-mini"><button class="ps-btn${st.pickSource ? ' ps-pri' : ''}" type="button" id="ps-pick">${st.pickSource ? t('Tap the source…', 'แตะจุดต้นทาง…') : t('Pick source', 'เลือกต้นทาง')}</button></div><p style="font-size:12.5px;color:var(--ink2);margin:6px 0 0">${st.cloneSrc ? t('Source set. Paint over what you want to cover.', 'ตั้งต้นทางแล้ว ระบายทับสิ่งที่ต้องการปิด') : t('No source yet: Alt-click (or Pick source) on the area to copy from.', 'ยังไม่มีต้นทาง: กด Alt แล้วคลิก (หรือ “เลือกต้นทาง”) บริเวณที่จะคัดลอก')}</p>`;
      if (l && l.mask) h += `<label class="ps-row" style="gap:6px"><input type="checkbox" id="ps-editmask" ${st.editMask ? 'checked' : ''}> ${t('Paint on the layer mask (brush shows, eraser hides)', 'ระบายบนมาสก์ (แปรง = แสดง, ยางลบ = ซ่อน)')}</label>`;
    } else if (k === 'wand') {
      h += rangeRow('ps-tol', t('Tolerance', 'ความต่างของสี'), 0, 255, st.tol) + `<label class="ps-row" style="gap:6px"><input type="checkbox" id="ps-contig" ${st.contiguous ? 'checked' : ''}> ${t('Only connected areas', 'เฉพาะพื้นที่ที่ติดกัน')}</label><p style="font-size:12.5px;color:var(--ink2);margin:4px 0 0">${t('Shift-click adds to the selection.', 'กด Shift แล้วคลิกเพื่อเพิ่มการเลือก')}</p>`;
    } else if (['rect', 'ellipse', 'lasso'].includes(k)) {
      h += `<p style="font-size:12.5px;color:var(--ink2);margin:0">${t('Drag on the picture. Shift adds to the selection. Brush, filters and Fill then work only inside it.', 'ลากบนภาพ กด Shift เพื่อเพิ่มการเลือก แปรง ฟิลเตอร์ และการเติมสีจะทำงานเฉพาะด้านใน')}</p>`;
    } else if (k === 'text') {
      const s = l && l.kind === 'text' ? l.text : null;
      h += s ? `<div class="ps-row"><textarea id="ps-tcontent" rows="3" style="flex:1;border:1px solid var(--line);border-radius:6px;padding:6px;font:inherit">${escapeHtml(s.content)}</textarea></div>
        <div class="ps-row"><label for="ps-tfont">${t('Font', 'ฟอนต์')}</label><select id="ps-tfont">${FONTS.map((f) => `<option${f[0] === s.font ? ' selected' : ''}>${f[0]}</option>`).join('')}</select></div>
        ${rangeRow('ps-tsize', t('Size', 'ขนาด'), 6, 600, Math.round(s.size))}
        <div class="ps-row"><label for="ps-tcolor">${t('Colour', 'สี')}</label><input type="color" id="ps-tcolor" value="${s.color}"><label style="flex:0 0 auto"><input type="checkbox" id="ps-tbold" ${s.bold ? 'checked' : ''}> ${t('Bold', 'ตัวหนา')}</label><label style="flex:0 0 auto"><input type="checkbox" id="ps-titalic" ${s.italic ? 'checked' : ''}> ${t('Italic', 'ตัวเอียง')}</label></div>
        <div class="ps-row"><label for="ps-talign">${t('Align', 'จัดแนว')}</label><select id="ps-talign"><option value="left">${t('Left', 'ซ้าย')}</option><option value="center">${t('Centre', 'กึ่งกลาง')}</option><option value="right">${t('Right', 'ขวา')}</option></select></div>
        ${rangeRow('ps-toutline', t('Outline', 'เส้นขอบ'), 0, 30, s.outline || 0)}
        <div class="ps-row"><label for="ps-tocolor">${t('Outline colour', 'สีเส้นขอบ')}</label><input type="color" id="ps-tocolor" value="${s.outlineColor || '#ffffff'}"><label style="flex:0 0 auto"><input type="checkbox" id="ps-tshadow" ${s.shadow ? 'checked' : ''}> ${t('Shadow', 'เงา')}</label></div>`
        : `<p style="font-size:12.5px;color:var(--ink2);margin:0">${t('Click on the picture to add text. Drag a text layer with the Move tool.', 'คลิกบนภาพเพื่อเพิ่มข้อความ ใช้เครื่องมือย้ายเพื่อลากข้อความ')}</p>`;
    } else if (k === 'shape') {
      const s = l && l.kind === 'shape' ? l.shape : { kind: st.shapeKind, fill: st.fill, fillOn: true, stroke: st.stroke, strokeW: st.strokeW };
      h += `<div class="ps-row"><label for="ps-skind">${t('Shape', 'รูปทรง')}</label><select id="ps-skind">${[['rect', t('Rectangle', 'สี่เหลี่ยม')], ['ellipse', t('Ellipse', 'วงรี')], ['line', t('Line', 'เส้น')], ['arrow', t('Arrow', 'ลูกศร')]].map(([v, n]) => `<option value="${v}"${v === s.kind ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
        <div class="ps-row"><label for="ps-sfill">${t('Fill', 'สีพื้น')}</label><input type="color" id="ps-sfill" value="${s.fill}"><label style="flex:0 0 auto"><input type="checkbox" id="ps-sfillon" ${s.fillOn !== false ? 'checked' : ''}> ${t('On', 'เปิด')}</label></div>
        <div class="ps-row"><label for="ps-sstroke">${t('Line colour', 'สีเส้น')}</label><input type="color" id="ps-sstroke" value="${s.stroke}"></div>
        ${rangeRow('ps-sw', t('Line width', 'ความหนาเส้น'), 0, 80, Math.round(s.strokeW))}
        <p style="font-size:12.5px;color:var(--ink2);margin:4px 0 0">${t('Drag on the picture to draw a new shape.', 'ลากบนภาพเพื่อวาดรูปทรงใหม่')}</p>`;
    } else if (k === 'crop') {
      h += `<p style="font-size:12.5px;color:var(--ink2);margin:0">${t('Drag the area to keep, then press Enter or Apply.', 'ลากพื้นที่ที่ต้องการเก็บไว้ แล้วกด Enter หรือ “ครอป”')}</p><div class="ps-mini"><button class="ps-btn ps-pri" type="button" id="ps-cropgo">${t('Apply crop', 'ครอป')}</button></div>`;
    } else if (k === 'picker') {
      h += `<div class="ps-row"><label>${t('Colour', 'สี')}</label><input type="color" id="ps-color" value="${st.color}"></div><p style="font-size:12.5px;color:var(--ink2);margin:0">${t('Click the picture to take a colour for the brush.', 'คลิกบนภาพเพื่อดูดสีไปใช้กับแปรง')}</p>`;
    } else if (k === 'move') {
      h += `<p style="font-size:12.5px;color:var(--ink2);margin:0">${t('Drag to move the selected layer. Arrow keys nudge by 1 px (Shift = 10).', 'ลากเพื่อย้ายเลเยอร์ที่เลือก ปุ่มลูกศรเลื่อนทีละ 1 px (Shift = 10)')}</p>`;
    } else h += `<p style="font-size:12.5px;color:var(--ink2);margin:0">${t('Drag to move around. Ctrl + wheel or pinch to zoom.', 'ลากเพื่อเลื่อนภาพ Ctrl + ล้อเมาส์ หรือถ่างนิ้วเพื่อซูม')}</p>`;
    p.innerHTML = h;
    const bind = (id, fn, ev = 'input') => { const el = p.querySelector(id); if (el) el.addEventListener(ev, (e) => { if (el.type === 'range' && el.nextElementSibling) el.nextElementSibling.textContent = el.value; fn(e.target); }); };
    bind('#ps-color', (el) => { st.color = el.value; });
    bind('#ps-size', (el) => { st.size = +el.value; draw(); }); bind('#ps-hard', (el) => { st.hardness = el.value / 100; }); bind('#ps-opac', (el) => { st.opacity = el.value / 100; });
    bind('#ps-tol', (el) => { st.tol = +el.value; }); bind('#ps-contig', (el) => { st.contiguous = el.checked; }, 'change');
    bind('#ps-editmask', (el) => { st.editMask = el.checked; renderLayers(); draw(); }, 'change');
    const pick = p.querySelector('#ps-pick'); if (pick) pick.onclick = () => { st.pickSource = !st.pickSource; renderProps(); };
    const cg = p.querySelector('#ps-cropgo'); if (cg) cg.onclick = () => { if (st.cropBox) { cropDoc(st.cropBox); st.cropBox = null; drag = null; } };
    if (l && l.kind === 'text' && k === 'text') {
      const upd = (patch, label) => { const before = { ...l.text }; Object.assign(l.text, patch); ensureFont(l.text.font, l.text.bold).then(() => { renderVector(l); draw(); renderLayers(); }); renderVector(l); draw(); clearTimeout(upd.tm); upd.tm = setTimeout(() => { pushHistory({ type: 'props', label, id: l.id, props: { text: before } }); }, 0); };
      // text edits are recorded once per change (not per keystroke): store start state on focus
      const ta = p.querySelector('#ps-tcontent'); let start = null;
      ta.addEventListener('focus', () => { start = { ...l.text }; });
      ta.addEventListener('input', () => { l.text.content = ta.value; renderVector(l); draw(); });
      ta.addEventListener('change', () => { if (start) pushHistory({ type: 'props', label: t('Edit text', 'แก้ข้อความ'), id: l.id, props: { text: start } }); start = null; renderLayers(); });
      p.querySelector('#ps-talign').value = l.text.align;
      bind('#ps-tfont', (el) => upd({ font: el.value }, t('Font', 'ฟอนต์')), 'change');
      bind('#ps-tsize', (el) => { l.text.size = +el.value; renderVector(l); draw(); });
      p.querySelector('#ps-tsize').addEventListener('change', () => { renderLayers(); });
      bind('#ps-tcolor', (el) => upd({ color: el.value }, t('Text colour', 'สีข้อความ')), 'change');
      bind('#ps-tbold', (el) => upd({ bold: el.checked }, t('Bold', 'ตัวหนา')), 'change');
      bind('#ps-titalic', (el) => upd({ italic: el.checked }, t('Italic', 'ตัวเอียง')), 'change');
      bind('#ps-talign', (el) => upd({ align: el.value }, t('Align', 'จัดแนว')), 'change');
      bind('#ps-toutline', (el) => { l.text.outline = +el.value; renderVector(l); draw(); });
      bind('#ps-tocolor', (el) => upd({ outlineColor: el.value }, t('Outline colour', 'สีเส้นขอบ')), 'change');
      bind('#ps-tshadow', (el) => upd({ shadow: el.checked }, t('Shadow', 'เงา')), 'change');
    }
    if (k === 'shape') {
      const sh = l && l.kind === 'shape' ? l : null;
      const upd = (patch) => { if (sh) { const before = { ...sh.shape }; Object.assign(sh.shape, patch); renderVector(sh); pushHistory({ type: 'props', label: t('Shape', 'รูปทรง'), id: sh.id, props: { shape: before } }); draw(); renderLayers(); } };
      bind('#ps-skind', (el) => { st.shapeKind = el.value; upd({ kind: el.value }); }, 'change');
      bind('#ps-sfill', (el) => { st.fill = el.value; upd({ fill: el.value }); }, 'change');
      bind('#ps-sfillon', (el) => upd({ fillOn: el.checked }), 'change');
      bind('#ps-sstroke', (el) => { st.stroke = el.value; upd({ stroke: el.value }); }, 'change');
      bind('#ps-sw', (el) => { st.strokeW = +el.value; if (sh) { sh.shape.strokeW = +el.value; renderVector(sh); draw(); } });
      const sw = p.querySelector('#ps-sw'); if (sw && sh) { let b0 = null; sw.addEventListener('pointerdown', () => { b0 = { ...sh.shape }; }); sw.addEventListener('change', () => { if (b0) pushHistory({ type: 'props', label: t('Line width', 'ความหนาเส้น'), id: sh.id, props: { shape: b0 } }); b0 = null; renderLayers(); }); }
    }
  }
  const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  // ------------------------------------------------------------------ pointer input
  let drag = null, hover = null, space = false; const pointers = new Map();
  view.addEventListener('pointerdown', async (e) => {
    if (!st.doc) return;
    view.focus({ preventScroll: true }); view.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) { // pinch zoom
      const [a, b] = [...pointers.values()]; drag = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), z0: st.zoom, px: st.panX, py: st.panY, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; liveStroke = null; return;
    }
    const p = toDoc(e); const l = L();
    if (st.tool === 'hand' || space || e.button === 1) { drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, px: st.panX, py: st.panY }; view.style.cursor = 'grabbing'; return; }
    switch (st.tool) {
      case 'brush': case 'eraser': case 'clone': case 'heal': beginPaint(p, e); break;
      case 'move': {
        if (!l || l.kind === 'adjust') return;
        // a click on a text/shape layer's box selects it
        const hit = [...st.doc.layers].reverse().find((q) => (q.kind === 'text' || q.kind === 'shape') && q.visible && p.x >= q.x - (q.pad || 0) && p.y >= q.y - (q.pad || 0) && p.x <= q.x - (q.pad || 0) + q.canvas.width && p.y <= q.y - (q.pad || 0) + q.canvas.height);
        const m = hit || l; st.doc.active = m.id; renderLayers();
        drag = { kind: 'move', l: m, sx: p.x, sy: p.y, x0: m.x, y0: m.y }; break;
      }
      case 'rect': case 'ellipse': case 'crop': drag = { kind: st.tool, start: p, box: { x: p.x, y: p.y, w: 0, h: 0 }, add: e.shiftKey }; break;
      case 'lasso': drag = { kind: 'lasso', pts: [p], add: e.shiftKey }; break;
      case 'wand': {
        const src = l && l.kind === 'pixel' && !e.altKey ? (() => { const c = mk(st.doc.w, st.doc.h); c.getContext('2d').drawImage(l.canvas, l.x, l.y); return c; })() : composite(st.doc.w, st.doc.h, 1);
        let m = magicWand(src, p.x, p.y, st.tol, st.contiguous);
        if (e.shiftKey && st.sel) { const u = clone(st.sel); u.getContext('2d').drawImage(m, 0, 0); m = u; }
        setSelection(m, t('Magic wand', 'ไม้กายสิทธิ์')); break;
      }
      case 'picker': {
        const c = composite(st.doc.w, st.doc.h, 1); const d = c.getContext('2d').getImageData(Math.max(0, Math.min(st.doc.w - 1, Math.round(p.x))), Math.max(0, Math.min(st.doc.h - 1, Math.round(p.y))), 1, 1).data;
        st.color = `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`; renderProps(); say(`${t('Colour', 'สี')} ${st.color}`); break;
      }
      case 'text': {
        const hit = [...st.doc.layers].reverse().find((q) => q.kind === 'text' && q.visible && p.x >= q.x && p.y >= q.y && p.x <= q.x + q.canvas.width && p.y <= q.y + q.canvas.height);
        if (hit) { st.doc.active = hit.id; after(''); return; }
        const size = Math.max(16, Math.round(Math.min(st.doc.w, st.doc.h) / 14));
        const nl = mkLayer({ name: t('Text', 'ข้อความ'), kind: 'text', x: p.x, y: p.y - size * 0.6, text: { content: t('Your text', 'ข้อความของคุณ'), font: TH ? 'Sarabun' : 'IBM Plex Sans Thai', size, color: st.color, bold: true, italic: false, align: 'left', outline: 0, outlineColor: '#ffffff', shadow: false } });
        await ensureFont(nl.text.font, true); renderVector(nl); addLayer(nl, t('Add text', 'เพิ่มข้อความ'));
        setTimeout(() => { const ta = host.querySelector('#ps-tcontent'); if (ta) { ta.focus(); ta.select(); } }, 30);
        break;
      }
      case 'shape': drag = { kind: 'shape', start: p, box: { x: p.x, y: p.y, w: 0, h: 0 } }; break;
      default:
    }
  });
  view.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = toDoc(e); hover = { sx: p.sx, sy: p.sy };
    if (!drag) { if (['brush', 'eraser', 'clone', 'heal'].includes(st.tool)) draw(); return; }
    if (drag.kind === 'pinch' && pointers.size === 2) {
      const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); const r = view.getBoundingClientRect();
      const z = Math.max(0.02, Math.min(32, drag.z0 * d / drag.d0)); const cx = drag.cx - r.left, cy = drag.cy - r.top;
      st.panX = cx - (cx - drag.px) * (z / drag.z0) + ((a.x + b.x) / 2 - drag.cx); st.panY = cy - (cy - drag.py) * (z / drag.z0) + ((a.y + b.y) / 2 - drag.cy); st.zoom = z; draw(); return;
    }
    if (drag.kind === 'pan') { st.panX = drag.px + e.clientX - drag.sx; st.panY = drag.py + e.clientY - drag.sy; draw(); return; }
    if (drag.kind === 'paint') { const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e]; for (const ce of evs) dabTo(toDoc(ce)); draw(); return; }
    if (drag.kind === 'move') { drag.l.x = Math.round(drag.x0 + p.x - drag.sx); drag.l.y = Math.round(drag.y0 + p.y - drag.sy); draw(); return; }
    if (drag.box) { drag.box.w = p.x - drag.start.x; drag.box.h = p.y - drag.start.y; if (e.shiftKey && drag.kind !== 'crop') { const m = Math.max(Math.abs(drag.box.w), Math.abs(drag.box.h)); drag.box.w = Math.sign(drag.box.w || 1) * m; drag.box.h = Math.sign(drag.box.h || 1) * m; } draw(); return; }
    if (drag.kind === 'lasso') { drag.pts.push(p); draw(); }
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    if (!drag) return;
    const d = drag;
    if (d.kind === 'pinch') { if (pointers.size < 2) drag = null; return; }
    if (d.kind === 'pan') { view.style.cursor = st.tool === 'hand' ? 'grab' : ''; drag = null; return; }
    if (d.kind === 'paint') { endPaint(); drag = null; draw(); return; }
    if (d.kind === 'move') { const nx = d.l.x, ny = d.l.y; if (nx !== d.x0 || ny !== d.y0) { d.l.x = d.x0; d.l.y = d.y0; propsChange(d.l, { x: nx, y: ny }, t('Move layer', 'ย้ายเลเยอร์')); } drag = null; after(''); return; }
    if (d.kind === 'crop') { st.cropBox = Math.abs(d.box.w) > 2 && Math.abs(d.box.h) > 2 ? d.box : null; draw(); return; } // stays until applied
    if (d.kind === 'rect' || d.kind === 'ellipse') {
      const b = normBox(d.box); drag = null;
      if (b.w < 2 || b.h < 2) { if (st.sel && !d.add) setSelection(null, t('Deselect', 'ยกเลิกการเลือก')); draw(); return; }
      let m = shapeMask(d.kind, b); if (d.add && st.sel) { const u = clone(st.sel); u.getContext('2d').drawImage(m, 0, 0); m = u; }
      setSelection(m, d.kind === 'rect' ? t('Rectangle selection', 'เลือกสี่เหลี่ยม') : t('Ellipse selection', 'เลือกวงรี')); return;
    }
    if (d.kind === 'lasso') { drag = null; if (d.pts.length < 3) { draw(); return; } let m = shapeMask('lasso', null, d.pts); if (d.add && st.sel) { const u = clone(st.sel); u.getContext('2d').drawImage(m, 0, 0); m = u; } setSelection(m, t('Lasso selection', 'เลือกแบบอิสระ')); return; }
    if (d.kind === 'shape') {
      drag = null; const b = d.box; if (Math.abs(b.w) < 3 && Math.abs(b.h) < 3) { draw(); return; }
      const kind = st.shapeKind; const line = kind === 'line' || kind === 'arrow';
      const sh = { kind, w: line ? b.w : Math.abs(b.w), h: line ? b.h : Math.abs(b.h), fill: st.fill, fillOn: true, stroke: st.stroke, strokeW: line ? Math.max(4, st.strokeW || 6) : st.strokeW };
      const nl = mkLayer({ name: t('Shape', 'รูปทรง'), kind: 'shape', x: Math.min(b.x, b.x + b.w), y: Math.min(b.y, b.y + b.h), shape: sh }); renderVector(nl); addLayer(nl, t('Add shape', 'เพิ่มรูปทรง'));
    }
  };
  view.addEventListener('pointerup', endPointer); view.addEventListener('pointercancel', endPointer);
  view.addEventListener('pointerleave', () => { hover = null; draw(); });
  view.addEventListener('wheel', (e) => {
    if (!st.doc) return; e.preventDefault();
    const r = view.getBoundingClientRect(); const cx = e.clientX - r.left, cy = e.clientY - r.top;
    if (e.ctrlKey || e.metaKey || !e.shiftKey && Math.abs(e.deltaY) > 0 && e.deltaMode === 0 && Math.abs(e.deltaY) < 50 && e.ctrlKey) { /* trackpad pinch arrives as ctrl+wheel */ }
    if (e.ctrlKey || e.metaKey) { const z = Math.max(0.02, Math.min(32, st.zoom * Math.exp(-e.deltaY * 0.0025))); st.panX = cx - (cx - st.panX) * (z / st.zoom); st.panY = cy - (cy - st.panY) * (z / st.zoom); st.zoom = z; }
    else { st.panX -= e.shiftKey ? e.deltaY : e.deltaX; st.panY -= e.shiftKey ? 0 : e.deltaY; }
    draw();
  }, { passive: false });
  window.addEventListener('resize', () => draw());

  // ------------------------------------------------------------------ keyboard
  // keys work while the focus is in the studio, or on the page itself (a clicked button may be re-drawn)
  document.addEventListener('keydown', (e) => {
    if (!st.doc || document.getElementById('ps-dlg')) return;
    if (!(host.contains(e.target) || e.target === document.body || e.target === document.documentElement)) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox';
    if (typing) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); selectionOp('all'); return; }
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); selectionOp('none'); return; }
    if (mod && e.key.toLowerCase() === 'j') { e.preventDefault(); if (st.sel) selectionOp('copy'); else layerOp('dup'); return; }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveProject(); return; }
    if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); zoomBy(1.25); return; }
    if (mod && e.key === '-') { e.preventDefault(); zoomBy(0.8); return; }
    if (e.key === '0' && !mod) { fit(); return; }
    if (e.key === ' ') { space = true; e.preventDefault(); return; }
    if (e.key === 'Enter' && st.tool === 'crop' && st.cropBox) { cropDoc(st.cropBox); st.cropBox = null; drag = null; return; }
    if (e.key === 'Escape') { drag = null; st.cropBox = null; draw(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && st.sel) { e.preventDefault(); selectionOp('delete'); return; }
    if (e.key === '[') { st.size = Math.max(1, Math.round(st.size / 1.2)); renderProps(); draw(); return; }
    if (e.key === ']') { st.size = Math.min(600, Math.round(st.size * 1.2)); renderProps(); draw(); return; }
    if (st.tool === 'move' && e.key.startsWith('Arrow') && L()) { e.preventDefault(); const l = L(); const s = e.shiftKey ? 10 : 1; const nx = l.x + (e.key === 'ArrowLeft' ? -s : e.key === 'ArrowRight' ? s : 0), ny = l.y + (e.key === 'ArrowUp' ? -s : e.key === 'ArrowDown' ? s : 0); propsChange(l, { x: nx, y: ny }, t('Nudge', 'เลื่อน')); draw(); return; }
    if (!mod && !e.altKey) { const tl = TOOLS.find((q) => q[3] === e.key.toLowerCase()); if (tl) { setTool(tl[0]); e.preventDefault(); } }
  });
  document.addEventListener('keyup', (e) => { if (e.key === ' ') space = false; });
  const zoomBy = (f) => { const r = view.getBoundingClientRect(); const cx = r.width / 2, cy = r.height / 2; const z = Math.max(0.02, Math.min(32, st.zoom * f)); st.panX = cx - (cx - st.panX) * (z / st.zoom); st.panY = cy - (cy - st.panY) * (z / st.zoom); st.zoom = z; draw(); };

  // ------------------------------------------------------------------ menus, dialogs, export
  function dialog(title, body, okLabel, onOk) {
    const d = document.createElement('div'); d.className = 'ps-dlg'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', title);
    d.innerHTML = `<div style="font-family:'IBM Plex Sans Thai',system-ui,sans-serif;color:#12233F"><h2>${title}</h2>${body}<div class="ps-mini" style="justify-content:flex-end;margin-top:14px"><button class="ps-btn" type="button" data-x="cancel">${t('Cancel', 'ยกเลิก')}</button>${okLabel ? `<button class="ps-btn ps-pri" type="button" data-x="ok">${okLabel}</button>` : ''}</div></div>`;
    // the dialog sits outside #ps-app: give it the same look
    document.body.appendChild(d);
    d.id = 'ps-dlg'; const close = () => d.parentNode && d.parentNode.removeChild(d);
    d.addEventListener('click', async (e) => { const b = e.target.closest('[data-x]'); if (!b) { if (e.target === d) close(); return; } if (b.dataset.x === 'ok') { const keep = await onOk(d); if (keep !== true) close(); } else close(); });
    d.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    setTimeout(() => { const f = d.querySelector('input,select,button[data-x=ok]'); if (f) f.focus(); }, 20);
    return d;
  }

  $('#ps-image').addEventListener('click', (e) => {
    if (!st.doc) return;
    const items = [[t('Resize image…', 'ปรับขนาดภาพ…'), resizeDialog], [t('Rotate right 90°', 'หมุนขวา 90°'), () => rotateDoc(90)], [t('Rotate left 90°', 'หมุนซ้าย 90°'), () => rotateDoc(-90)], [t('Rotate 180°', 'หมุน 180°'), () => rotateDoc(180)], [t('Flip horizontal', 'พลิกแนวนอน'), () => flipDoc(true)], [t('Flip vertical', 'พลิกแนวตั้ง'), () => flipDoc(false)]];
    const m = document.createElement('div'); m.setAttribute('role', 'menu'); const r = e.target.getBoundingClientRect();
    m.style.cssText = `position:fixed;left:${r.left}px;top:${r.bottom + 4}px;z-index:95;background:#fff;border:1px solid #D7DDE6;border-radius:6px;box-shadow:0 8px 24px rgba(0,0,0,.15);padding:4px;font-family:'IBM Plex Sans Thai',system-ui,sans-serif;min-width:200px`;
    items.forEach(([n, f]) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.textContent = n; b.style.cssText = 'display:block;width:100%;text-align:left;border:0;background:none;padding:8px 10px;border-radius:4px;cursor:pointer;font:inherit;color:#12233F'; b.onmouseenter = () => { b.style.background = '#E8F0FC'; }; b.onmouseleave = () => { b.style.background = 'none'; }; b.onclick = () => { close(); f(); }; m.appendChild(b); });
    const close = () => { if (m.parentNode) m.parentNode.removeChild(m); document.removeEventListener('pointerdown', out, true); };
    const out = (ev) => { if (!m.contains(ev.target)) close(); };
    document.body.appendChild(m); setTimeout(() => document.addEventListener('pointerdown', out, true), 0); m.querySelector('button').focus();
    m.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') close(); });
  });
  function resizeDialog() {
    const d = dialog(t('Resize image', 'ปรับขนาดภาพ'), `<div class="ps-row"><label for="ps-rw">${t('Width', 'กว้าง')}</label><input type="number" id="ps-rw" min="1" value="${st.doc.w}"> px</div><div class="ps-row"><label for="ps-rh">${t('Height', 'สูง')}</label><input type="number" id="ps-rh" min="1" value="${st.doc.h}"> px</div><label class="ps-row"><input type="checkbox" id="ps-rlock" checked> ${t('Keep proportions', 'คงสัดส่วน')}</label>`, t('Resize', 'ปรับขนาด'), (dd) => { resizeDoc(+dd.querySelector('#ps-rw').value || st.doc.w, +dd.querySelector('#ps-rh').value || st.doc.h); });
    const w = d.querySelector('#ps-rw'), h = d.querySelector('#ps-rh'), lk = d.querySelector('#ps-rlock'); const ar = st.doc.w / st.doc.h;
    w.oninput = () => { if (lk.checked) h.value = Math.max(1, Math.round(w.value / ar)); }; h.oninput = () => { if (lk.checked) w.value = Math.max(1, Math.round(h.value * ar)); };
  }
  const download = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.parentNode && a.parentNode.removeChild(a); }, 4000); };
  const toBlob = (c, type, q) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error(t('The picture could not be saved (too large for this device?).', 'บันทึกรูปไม่ได้ (อาจใหญ่เกินสำหรับอุปกรณ์นี้)')))), type, q));
  function fullComposite() {
    // full size: adjustments on the CPU when the picture is larger than the graphics chip allows
    return composite(st.doc.w, st.doc.h, 1);
  }
  $('#ps-export').addEventListener('click', () => {
    if (!st.doc) return;
    dialog(t('Export', 'ส่งออก'), `<div class="ps-row"><label for="ps-ef">${t('Format', 'รูปแบบ')}</label><select id="ps-ef"><option value="image/jpeg">JPG</option><option value="image/png">PNG (${t('keeps transparency', 'รักษาพื้นใส')})</option><option value="png-small">PNG ${t('— smaller file (256 colours)', '— ไฟล์เล็ก (256 สี)')}</option><option value="image/webp">WebP</option><option value="pdf">PDF</option></select></div>
      <div class="ps-row" id="ps-eqrow"><label for="ps-eq">${t('Quality', 'คุณภาพ')}</label><input type="range" id="ps-eq" min="40" max="100" value="90"><output>90</output></div>
      <div class="ps-row"><label for="ps-es">${t('Size', 'ขนาด')}</label><select id="ps-es"><option value="1">100% (${st.doc.w}×${st.doc.h})</option><option value="0.5">50%</option><option value="0.25">25%</option></select></div>
      <div class="ps-row"><label for="ps-en">${t('File name', 'ชื่อไฟล์')}</label><input type="text" id="ps-en" value="${escapeHtml(st.doc.name)}"></div>
      <label class="ps-row"><input type="checkbox" id="ps-eshelf"> ${t('Also keep a copy on this device’s shelf', 'เก็บสำเนาไว้บนชั้นเก็บไฟล์ของเครื่องนี้ด้วย')}</label>`, t('Download', 'ดาวน์โหลด'), async (d) => {
      const fmt = d.querySelector('#ps-ef').value, q = d.querySelector('#ps-eq').value / 100, sc = +d.querySelector('#ps-es').value, nm = d.querySelector('#ps-en').value.trim() || 'photo';
      say(t('Preparing…', 'กำลังเตรียม…')); await new Promise((r) => setTimeout(r, 20));
      try {
        let c = fullComposite();
        if (sc !== 1) { const n = mk(c.width * sc, c.height * sc); const x = n.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, n.width, n.height); c = n; }
        let blob, name;
        if (fmt === 'pdf') { blob = await toPdf(c, q); name = `${nm}.pdf`; }
        else if (fmt === 'png-small') { blob = await pngSmall(c, 256); name = `${nm}.png`; }
        else {
          if (fmt === 'image/jpeg') { const n = mk(c.width, c.height); const x = n.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, n.width, n.height); x.drawImage(c, 0, 0); c = n; }
          blob = await toBlob(c, fmt, q); name = `${nm}.${fmt === 'image/jpeg' ? 'jpg' : fmt === 'image/png' ? 'png' : 'webp'}`;
        }
        download(blob, name);
        if (d.querySelector('#ps-eshelf').checked) await shelfAdd(new File([blob], name, { type: blob.type }), { source: 'photo', force: true, pinned: true });
        st.lastExport = { blob, name };
        say(t(`Saved ${name} (${Math.round(blob.size / 1024)} KB).`, `บันทึก ${name} แล้ว (${Math.round(blob.size / 1024)} KB)`));
      } catch (err) { say(`❌ ${err.message || err}`); }
    });
    const f = document.querySelector('#ps-dlg #ps-ef'), qr = document.querySelector('#ps-dlg #ps-eqrow'), qi = document.querySelector('#ps-dlg #ps-eq');
    f.onchange = () => { qr.style.display = /png/.test(f.value) ? 'none' : ''; }; qi.oninput = () => { qi.nextElementSibling.textContent = qi.value; };
  });
  async function toPdf(c, q) {
    const PDFLib = window.PDFLib; if (!PDFLib) throw new Error(t('The PDF library is still loading — try again in a moment.', 'กำลังโหลดตัวสร้าง PDF ลองใหม่อีกครั้ง'));
    const n = mk(c.width, c.height); const x = n.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, n.width, n.height); x.drawImage(c, 0, 0);
    const jpg = new Uint8Array(await (await toBlob(n, 'image/jpeg', q)).arrayBuffer());
    const doc = await PDFLib.PDFDocument.create(); const im = await doc.embedJpg(jpg);
    const k = 72 / 150; const pg = doc.addPage([c.width * k, c.height * k]); pg.drawImage(im, { x: 0, y: 0, width: c.width * k, height: c.height * k });
    doc.setTitle(st.doc.name); return new Blob([await doc.save()], { type: 'application/pdf' });
  }
  async function saveProject() {
    if (!st.doc) return;
    say(t('Saving project…', 'กำลังบันทึกโปรเจกต์…'));
    const blob = projectBlob(); const name = `${st.doc.name}.upphoto`;
    download(blob, name);
    const id = await shelfAdd(new File([blob], name, { type: 'application/json' }), { source: 'photo', force: true });
    st.dirty = false;
    say(id ? t(`Project saved as ${name} and kept on this device’s shelf.`, `บันทึกโปรเจกต์เป็น ${name} และเก็บไว้บนชั้นเก็บไฟล์ของเครื่องนี้แล้ว`) : t(`Project saved as ${name}.`, `บันทึกโปรเจกต์เป็น ${name} แล้ว`));
  }
  $('#ps-saveproj').addEventListener('click', saveProject);
  // ------------------------------------------------------------------ make smaller (many files at once)
  const fmtKB = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);
  function shrinkDialog() {
    const results = [];
    const d = dialog(t('Make images smaller', 'ลดขนาดรูปภาพ'), `
      <p style="margin:0 0 10px;color:#4F5B6B;font-size:14px">${t('PNG files are reduced to at most 256 colours (transparency kept); JPG and WebP files get the best quality that still saves space. Pictures stay on this device.', 'PNG ลดเหลือไม่เกิน 256 สี (คงพื้นใส) ส่วน JPG และ WebP ใช้คุณภาพสูงสุดที่ยังลดขนาดได้ รูปไม่ถูกอัปโหลด')}</p>
      <div id="ps-sh-drop" tabindex="0" role="button" style="border:2px dashed #D7DDE6;border-radius:8px;padding:22px;text-align:center;cursor:pointer;background:#F4F6F9">
        <div style="font-size:26px">🗜</div><b>${t('Drop JPG, PNG or WebP files here', 'ลากไฟล์ JPG, PNG หรือ WebP มาวาง')}</b><div style="font-size:13px;color:#4F5B6B">${t('or click to choose — up to 50 at a time', 'หรือคลิกเพื่อเลือก ครั้งละไม่เกิน 50 ไฟล์')}</div>
        <input type="file" id="ps-sh-file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" multiple hidden></div>
      <div class="ps-row" style="margin-top:10px"><label for="ps-sh-fmt">${t('Format', 'รูปแบบ')}</label><select id="ps-sh-fmt"><option value="keep">${t('Keep each file’s format', 'คงรูปแบบเดิม')}</option><option value="webp">${t('Convert all to WebP (smallest)', 'แปลงเป็น WebP ทั้งหมด (เล็กที่สุด)')}</option></select></div>
      ${st.doc ? `<button class="ps-btn" type="button" id="ps-sh-cur" style="margin-top:4px">${t('Add the picture I am editing', 'เพิ่มรูปที่กำลังแก้อยู่')}</button>` : ''}
      <div id="ps-sh-list" style="margin-top:10px;max-height:260px;overflow:auto;font-size:13.5px"></div>
      <div id="ps-sh-sum" style="margin-top:8px;font-weight:600;font-size:14px"></div>`, t('Download all (ZIP)', 'ดาวน์โหลดทั้งหมด (ZIP)'), async () => {
      const ok = results.filter((r) => r.blob);
      if (!ok.length) { say(t('Add some pictures first.', 'เพิ่มรูปก่อน')); return true; }
      if (ok.length === 1) { download(ok[0].blob, ok[0].name); return true; }
      if (!window.JSZip) { ok.forEach((r) => download(r.blob, r.name)); return true; }
      const z = new window.JSZip(); const used = new Set();
      ok.forEach((r) => { let nm = r.name, i = 1; while (used.has(nm)) nm = r.name.replace(/(\.[^.]+)$/, ` (${++i})$1`); used.add(nm); z.file(nm, r.blob); });
      download(await z.generateAsync({ type: 'blob' }), 'smaller-images.zip'); return true;
    });
    d.firstElementChild.style.maxWidth = '620px';
    const list = d.querySelector('#ps-sh-list'), sum = d.querySelector('#ps-sh-sum'), drop = d.querySelector('#ps-sh-drop'), inp = d.querySelector('#ps-sh-file');
    const showSum = () => { const ok = results.filter((r) => r.blob); const b = ok.reduce((a, r) => a + r.before, 0), a = ok.reduce((x, r) => x + r.after, 0); sum.textContent = ok.length ? t(`${ok.length} file${ok.length > 1 ? 's' : ''}: ${fmtKB(b)} → ${fmtKB(a)} (saved ${Math.round((1 - a / b) * 100)}%)`, `${ok.length} ไฟล์: ${fmtKB(b)} → ${fmtKB(a)} (ลดลง ${Math.round((1 - a / b) * 100)}%)`) : ''; };
    async function addFiles(files) {
      files = [...files].filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name)).slice(0, Math.max(0, 50 - results.length));
      for (const f of files) {
        const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid #E6EAF0';
        const nm = document.createElement('span'); nm.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'; nm.textContent = f.name;
        const info = document.createElement('span'); info.style.cssText = 'color:#4F5B6B;white-space:nowrap'; info.textContent = t('Working…', 'กำลังทำ…');
        row.append(nm, info); list.appendChild(row);
        const r = { name: f.name }; results.push(r);
        try {
          const out = await shrinkFile(f, { toWebp: d.querySelector('#ps-sh-fmt').value === 'webp' });
          Object.assign(r, out);
          const pct = Math.round((1 - out.after / out.before) * 100);
          info.innerHTML = '';
          const tx = document.createElement('span'); tx.textContent = out.kept ? t(`${fmtKB(out.before)} · already small`, `${fmtKB(out.before)} · เล็กอยู่แล้ว`) : `${fmtKB(out.before)} → ${fmtKB(out.after)} `;
          info.appendChild(tx);
          if (!out.kept) { const b = document.createElement('b'); b.style.color = '#0E7C66'; b.textContent = `−${pct}%`; info.appendChild(b); }
          const dl = document.createElement('button'); dl.type = 'button'; dl.className = 'ps-btn'; dl.style.cssText = 'padding:3px 8px;min-height:28px;font-size:12.5px'; dl.textContent = t('Download', 'ดาวน์โหลด'); dl.onclick = () => download(out.blob, out.name);
          row.appendChild(dl);
        } catch (err) { info.textContent = `❌ ${err.message || err}`; info.style.color = '#B42318'; }
        showSum();
      }
    }
    drop.addEventListener('click', () => inp.click()); drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
    inp.addEventListener('change', () => { addFiles(inp.files); inp.value = ''; });
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.style.borderColor = '#1F5FBF'; });
    drop.addEventListener('dragleave', () => { drop.style.borderColor = '#D7DDE6'; });
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.style.borderColor = '#D7DDE6'; addFiles(e.dataTransfer.files); });
    const cur = d.querySelector('#ps-sh-cur');
    if (cur) cur.onclick = async () => { cur.disabled = true; const c = fullComposite(); const opaque = !c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v < 255); const b = await toBlob(c, opaque ? 'image/jpeg' : 'image/png', 0.95); addFiles([new File([b], `${st.doc.name}.${opaque ? 'jpg' : 'png'}`, { type: b.type })]); };
    return d;
  }
  $('#ps-shrink').addEventListener('click', shrinkDialog);
  $('#ps-undo').addEventListener('click', undo); $('#ps-redo').addEventListener('click', redo); $('#ps-fit').addEventListener('click', fit);
  $('#ps-new').addEventListener('click', () => {
    dialog(t('New picture', 'ภาพใหม่'), `<div class="ps-row"><label for="ps-nw">${t('Width', 'กว้าง')}</label><input type="number" id="ps-nw" value="1920" min="1"> px</div><div class="ps-row"><label for="ps-nh">${t('Height', 'สูง')}</label><input type="number" id="ps-nh" value="1080" min="1"> px</div><div class="ps-row"><label for="ps-nbg">${t('Background', 'พื้นหลัง')}</label><select id="ps-nbg"><option value="#ffffff">${t('White', 'ขาว')}</option><option value="">${t('Transparent', 'โปร่งใส')}</option><option value="#000000">${t('Black', 'ดำ')}</option></select></div>`, t('Create', 'สร้าง'), (d) => {
      if (st.dirty && !confirm(t('Discard the current picture?', 'ทิ้งภาพที่แก้อยู่?'))) return true;
      const f = fitPixels(+d.querySelector('#ps-nw').value || 1920, +d.querySelector('#ps-nh').value || 1080, MAX_PX); const c = mk(f.w, f.h); const bg = d.querySelector('#ps-nbg').value;
      if (bg) { const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, f.w, f.h); }
      startDoc(f.w, f.h, t('Untitled', 'ไม่มีชื่อ'), c);
    });
  });
  const fileIn = $('#ps-file');
  const askOpen = () => { if (st.dirty && !confirm(t('Discard the current picture?', 'ทิ้งภาพที่แก้อยู่?'))) return; fileIn.click(); };
  $('#ps-open').addEventListener('click', askOpen); $('#ps-open2').addEventListener('click', askOpen);
  fileIn.addEventListener('change', () => { const f = fileIn.files[0]; fileIn.value = ''; if (f) openFile(f); });
  host.querySelectorAll('.ps-tool').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.pstool)));
  // drag and drop a picture (on the picture area: as a new document; with Shift: as a layer)
  view.addEventListener('dragover', (e) => { e.preventDefault(); $('#ps-empty').classList.add('over'); });
  view.addEventListener('dragleave', () => $('#ps-empty').classList.remove('over'));
  view.addEventListener('drop', async (e) => {
    e.preventDefault(); $('#ps-empty').classList.remove('over');
    const f = [...(e.dataTransfer.files || [])][0]; if (!f) return;
    if (st.doc && !/\.upphoto$/i.test(f.name)) { // add as a layer, scaled to fit
      try { const im = await decode(f); const k = Math.min(1, st.doc.w / im.width, st.doc.h / im.height); const c = mk(st.doc.w, st.doc.h); c.getContext('2d').drawImage(im, (st.doc.w - im.width * k) / 2, (st.doc.h - im.height * k) / 2, im.width * k, im.height * k); addLayer(mkLayer({ name: f.name.replace(/\.[^.]+$/, ''), canvas: c }), t('Add picture as layer', 'เพิ่มรูปเป็นเลเยอร์')); say(t('Added as a new layer.', 'เพิ่มเป็นเลเยอร์ใหม่แล้ว')); } catch (err) { say(`❌ ${err.message}`); }
    } else openFile(f);
  });
  window.addEventListener('beforeunload', (e) => { if (st.dirty) { e.preventDefault(); e.returnValue = ''; } });

  setTool('brush'); syncButtons(); new ResizeObserver(() => draw()).observe(view);
  takeShelfParam().then((f) => { if (f) openFile(f); });
  // self-check used by the tests: the graphics-chip and plain-JS adjustments must agree
  const gpuCheck = () => {
    const c = mk(64, 64); const x = c.getContext('2d'); const gr = x.createLinearGradient(0, 0, 64, 64); gr.addColorStop(0, '#203040'); gr.addColorStop(0.5, '#a05030'); gr.addColorStop(1, '#f0e0a0'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    const a = { ...defaultAdjust(), exposure: 20, contrast: 25, shadows: 30, highlights: -20, saturation: 15, vibrance: 20, temperature: 25, tint: -10 }; a.curves.rgb = [[0, 10], [128, 140], [255, 245]]; a.levels = { black: 10, gamma: 1.2, white: 240 };
    const gpu = glAdjust(c, a); if (!gpu) return { gpu: false };
    const gd = mk(64, 64); gd.getContext('2d').drawImage(gpu, 0, 0); const G = gd.getContext('2d').getImageData(0, 0, 64, 64).data;
    const id = x.getImageData(0, 0, 64, 64); adjustPixels(id, a); let max = 0; for (let i = 0; i < G.length; i += 4) for (let k = 0; k < 3; k++) max = Math.max(max, Math.abs(G[i + k] - id.data[i + k]));
    return { gpu: true, max };
  };
  const api = { st, gpuCheck, shrinkDialog, openFile, openProject, composite: (k = 1) => composite(Math.round(st.doc.w * k), Math.round(st.doc.h * k), k), layerOp, selectionOp, setTool, undo, redo, rotateDoc, flipDoc, cropDoc, resizeDoc, addLayer, mkLayer, renderVector, projectBlob, fullComposite, after };
  window.__photo = api;
  return api;
}

const host = document.getElementById('ps-app');
if (host) initPhotoStudio(host);
