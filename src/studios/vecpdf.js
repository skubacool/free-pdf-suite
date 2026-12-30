// Fabric canvas -> PDF with real vector shapes and selectable text (fonts embedded).
// Anything PDF drawing cannot express here (shadows, gradients, clips) is placed as a sharp picture.
import { pdflib, fontBytes, canvasBlob, fontOf, THAI_FALLBACK } from './appkit.js';

const n = (v) => (Math.abs(v) < 1e-6 ? '0' : (+v.toFixed(4)).toString());
function rgba(c) {
  if (!c || c === 'transparent') return null;
  const k = new window.fabric.Color(c).getSource(); return k && k[3] > 0 ? k : null;
}
const rgb = (k) => k.slice(0, 3).map((v) => n(v / 255)).join(' ');

/** Tell the PDF font the width and the letters of alternate glyphs (raised tone marks and so on). */
function known(f, bytes) {
  // A copy used only for layout: listing a font's letters first makes its glyphs forget which letter they came from.
  f.shape = window.fontkit.create(new Uint8Array(bytes));
  const list = f.embedder.glyphCache.access(), have = new Set(list.map((g) => g.id));
  f.note = (g, codePoints) => {
    if (!codePoints.length) return;
    if (have.has(g.id)) { // government fonts file raised tone marks under private codes: name the real letter
      const at = list.findIndex((x) => x.id === g.id), old = list[at].codePoints || [];
      if (!old.some((c) => c >= 0xe000 && c <= 0xf8ff) || codePoints.some((c) => c >= 0xe000 && c <= 0xf8ff)) return;
      list.splice(at, 1);
    }
    have.add(g.id); list.push(Object.create(g, { id: { value: g.id }, codePoints: { value: codePoints }, advanceWidth: { value: g.advanceWidth } })); list.sort((a, b) => a.id - b.id);
  };
  return f;
}

const TH_CH = /[\u0E00-\u0E7F]/;
/** pages: [{ canvas: StaticCanvas (rendered), w, h, bg }], size in CSS pixels; scale: points per pixel. */
export async function toPdf(pages, { title = '', bleed = 0, scale = 0.75 } = {}) {
  const PL = await pdflib(), F = window.fabric, doc = await PL.PDFDocument.create(); doc.registerFontkit(window.fontkit);
  doc.setTitle(title || 'Design'); doc.setCreator('upmypdf.com'); doc.setProducer('upmypdf.com');
  const op = (s) => PL.PDFOperator.of(s), fonts = {}, images = new Map();
  const font = async (fam, bold) => { const k = `${fam}|${bold}`; return fonts[k] || (fonts[k] = known(await doc.embedFont(await fontBytes(fam, bold), { subset: false }), await fontBytes(fam, bold))); };
  // emoji and other letters the font does not have
  const strange = async (o) => { const fk = (await font(o.fontFamily, false)).embedder.font, latin = !fontOf(o.fontFamily).thai; return [...o.text].some((c) => !/\s/.test(c) && !(latin && TH_CH.test(c)) && !fk.hasGlyphForCodePoint(c.codePointAt(0))); };
  const image = async (src, el) => {
    if (images.has(src)) return images.get(src);
    let im;
    try {
      const b = await (await fetch(src)).arrayBuffer(), u = new Uint8Array(b, 0, 4);
      if (u[0] === 0xff && u[1] === 0xd8) im = await doc.embedJpg(b); else if (u[0] === 0x89 && u[1] === 0x50) im = await doc.embedPng(b);
    } catch (_) { /* drawn below */ }
    if (!im) { const c = document.createElement('canvas'); c.width = el.naturalWidth || el.width; c.height = el.naturalHeight || el.height; c.getContext('2d').drawImage(el, 0, 0, c.width, c.height); im = await doc.embedPng(await (await canvasBlob(c)).arrayBuffer()); }
    images.set(src, im); return im;
  };

  for await (const pg of pages) {
    const page = doc.addPage([(pg.w + bleed * 2) * scale, (pg.h + bleed * 2) * scale]);
    if (bleed) page.setTrimBox(bleed * scale, bleed * scale, pg.w * scale, pg.h * scale);
    const H = page.getHeight(), put = (...s) => page.pushOperators(...s.map(op)), base = [scale, 0, 0, -scale, bleed * scale, H - bleed * scale];
    let gs = 0;
    const alpha = (a) => { if (a >= 0.999) return; const key = `GS${gs++}`; page.node.setExtGState(PL.PDFName.of(key), doc.context.obj({ Type: 'ExtGState', ca: a, CA: a })); put(`/${key} gs`); };
    const bg = rgba(pg.bg); if (bg) put('q', `${rgb(bg)} rg`, `0 0 ${n(page.getWidth())} ${n(H)} re`, 'f', 'Q');

    const picture = async (o) => { // rasterised part, placed at its own bounding box
      const r = o.getBoundingRect(), pad = 40, c = document.createElement('canvas'), q = Math.min(4, 4000 / Math.max(r.width + pad * 2, r.height + pad * 2));
      c.width = Math.ceil((r.width + pad * 2) * q); c.height = Math.ceil((r.height + pad * 2) * q);
      const g = c.getContext('2d'); g.setTransform(q, 0, 0, q, (pad - r.left) * q, (pad - r.top) * q);
      if (o.group) g.transform(...o.group.calcTransformMatrix());
      o.render(g);
      const im = await doc.embedPng(await (await canvasBlob(c)).arrayBuffer());
      page.drawImage(im, { x: (r.left - pad + bleed) * scale, y: H - (r.top + r.height + pad + bleed) * scale, width: (r.width + pad * 2) * scale, height: (r.height + pad * 2) * scale });
    };

    const text = async (o, w, h, fill) => {
      if (!fill) return;
      const bold = o.fontWeight === 'bold' || +o.fontWeight >= 600, own = await font(o.fontFamily, bold), thai = !fontOf(o.fontFamily).thai && TH_CH.test(o.text) ? await font(THAI_FALLBACK, bold) : null;
      const keys = new Map(), keyOf = (f) => { if (!keys.has(f)) keys.set(f, page.node.newFontDictionary('F', f.ref)); return keys.get(f); };
      const fs = o.fontSize, cs = ((o.charSpacing || 0) / 1000) * fs, slant = o.fontStyle === 'italic' ? 0.21 : 0;
      put(`${rgb(fill)} rg`); let top = -h / 2;
      o.textLines.forEach((s, i) => {
        const lh = o.getHeightOfLine(i), max = lh / o.lineHeight, x = -w / 2 + o._getLineLeftOffset(i), y = top + max - max * o._fontSizeFraction;
        top += lh; if (!s.trim()) return; let at = x;
        // Thai typed in an English font is written in the Thai fallback font, as on the screen.
        (thai ? s.match(/[\u0E00-\u0E7F]+|[^\u0E00-\u0E7F]+/g) : [s]).forEach((part) => {
        const f = thai && TH_CH.test(part) ? thai : own, fk = f.shape, u = 1000 / fk.unitsPerEm, key = keyOf(f), run = fk.layout(part.replace(/([\u0E48-\u0E4B]*)\u0E33/g, '\u0E4D$1\u0E32')), G = run.glyphs; // sara am: the ring goes under the tone mark, as browsers do
        let out = '', rise = 0, seg = '', pen = 0, amEnd = -1;
        const flush = () => { if (seg) { out += `\n[${seg}] TJ`; seg = ''; } };
        // Every glyph at the exact place the font asks for: Thai vowels and tone marks stack correctly.
        G.forEach((g, j) => {
          const q = run.positions[j], dx = q.xOffset * u, adv = q.xAdvance * u + (q.xAdvance ? (cs / fs) * 1000 : 0), k = dx + g.advanceWidth * u - adv, from = [...(g.codePoints || [])];
          // Name those glyphs together, so copying and searching give tone mark + sara am back.
          f.note(g, from);
          if (from.includes(0xe4d)) {
            const all = []; let m = j; do { all.push(...(G[m].codePoints || [])); } while (!(G[m].codePoints || []).includes(0xe32) && ++m < G.length && m < j + 4);
            if (all.includes(0xe32)) { flush(); amEnd = m; out += `\n/Span <</ActualText <FEFF${all.filter((c) => c !== 0xe4d).map((c) => (c === 0xe32 ? 0xe33 : c).toString(16).padStart(4, '0')).join('')}>>> BDC`; }
          }
          if (q.yOffset !== rise) { flush(); rise = q.yOffset; out += `\n${n((rise / fk.unitsPerEm) * fs)} Ts`; }
          if (Math.abs(dx) > 0.01) seg += `${n(-dx)} `;
          seg += `<${g.id.toString(16).padStart(4, '0')}> `; if (Math.abs(k) > 0.01) seg += `${n(k)} `; pen += adv;
          if (j === amEnd) { flush(); out += '\nEMC'; amEnd = -1; }
        });
        flush();
        put('BT', '0 Ts', `${key} ${n(fs)} Tf`, `1 0 ${n(slant)} -1 ${n(at)} ${n(y)} Tm`, out.trim(), '0 Ts', 'ET');
        if (o.underline) put(`${n(at)} ${n(y + fs * 0.1)} ${n((pen / 1000) * fs)} ${n(fs * 0.06)} re`, 'f');
        at += (pen / 1000) * fs;
        });
      });
    };

    const draw = async (o, parentAlpha) => {
      if (!o.visible) return;
      const a = parentAlpha * (o.opacity ?? 1), type = o.type.toLowerCase();
      if (type === 'group' && !o.shadow && !o.clipPath) { for (const c of o.getObjects()) await draw(c, a); return; }
      const grad = (typeof o.fill === 'object' && o.fill) || (typeof o.stroke === 'object' && o.stroke);
      const known = ['rect', 'ellipse', 'circle', 'triangle', 'polygon', 'polyline', 'path', 'line', 'image', 'textbox', 'i-text', 'text'].includes(type);
      if (type.includes('text') && (await strange(o))) { await picture(o); return; }
      if (!known || o.shadow || o.clipPath || grad || o.skewX || o.skewY || (type === 'image' && (o.filters || []).length)) { await picture(o); return; }
      put('q', `${base.map(n).join(' ')} cm`, `${o.calcTransformMatrix().map(n).join(' ')} cm`); alpha(a);
      const w = o.width, h = o.height, fill = rgba(o.fill), stroke = o.strokeWidth > 0 ? rgba(o.stroke) : null;
      if (type === 'image') {
        const el = o.getElement(), im = await image(o.getSrc(), el), key = page.node.newXObject('Im', im.ref), iw = el.naturalWidth || el.width, ih = el.naturalHeight || el.height;
        if (o.cropX || o.cropY || Math.abs(w - iw) > 1 || Math.abs(h - ih) > 1) put(`${n(-w / 2)} ${n(-h / 2)} ${n(w)} ${n(h)} re`, 'W n');
        put(`${n(iw)} 0 0 ${n(-ih)} ${n(-w / 2 - (o.cropX || 0))} ${n(-h / 2 - (o.cropY || 0) + ih)} cm`, `${key} Do`);
      } else if (['textbox', 'i-text', 'text'].includes(type)) await text(o, w, h, fill);
      else {
        if (fill) put(`${rgb(fill)} rg`);
        if (stroke) {
          put(`${rgb(stroke)} RG`, `${n(o.strokeWidth)} w`, `${{ butt: 0, round: 1, square: 2 }[o.strokeLineCap] || 0} J`, `${{ miter: 0, round: 1, bevel: 2 }[o.strokeLineJoin] || 0} j`);
          if (o.strokeDashArray && o.strokeDashArray.length) put(`[${o.strokeDashArray.map(n).join(' ')}] 0 d`);
        }
        put(...outline(o, type, w, h), fill && stroke && type !== 'line' ? 'B' : stroke ? 'S' : fill && type !== 'line' ? 'f' : 'n');
      }
      put('Q');
    };
    for (const o of pg.canvas.getObjects()) await draw(o, 1);
  }
  return doc.save();
}

const K = 0.5522847498;
function outline(o, type, w, h) {
  const x = -w / 2, y = -h / 2;
  if (type === 'rect') {
    const rx = Math.min(o.rx || 0, w / 2), ry = Math.min(o.ry || 0, h / 2);
    if (!rx && !ry) return [`${n(x)} ${n(y)} ${n(w)} ${n(h)} re`];
    const X = x + w, Y = y + h, a = rx * (1 - K), b = ry * (1 - K);
    return [`${n(x + rx)} ${n(y)} m`, `${n(X - rx)} ${n(y)} l`, `${n(X - a)} ${n(y)} ${n(X)} ${n(y + b)} ${n(X)} ${n(y + ry)} c`, `${n(X)} ${n(Y - ry)} l`, `${n(X)} ${n(Y - b)} ${n(X - a)} ${n(Y)} ${n(X - rx)} ${n(Y)} c`,
      `${n(x + rx)} ${n(Y)} l`, `${n(x + a)} ${n(Y)} ${n(x)} ${n(Y - b)} ${n(x)} ${n(Y - ry)} c`, `${n(x)} ${n(y + ry)} l`, `${n(x)} ${n(y + b)} ${n(x + a)} ${n(y)} ${n(x + rx)} ${n(y)} c`, 'h'];
  }
  if (type === 'ellipse' || type === 'circle') {
    const a = w / 2, b = h / 2, p = a * K, q = b * K;
    return [`${n(-a)} 0 m`, `${n(-a)} ${n(-q)} ${n(-p)} ${n(-b)} 0 ${n(-b)} c`, `${n(p)} ${n(-b)} ${n(a)} ${n(-q)} ${n(a)} 0 c`, `${n(a)} ${n(q)} ${n(p)} ${n(b)} 0 ${n(b)} c`, `${n(-p)} ${n(b)} ${n(-a)} ${n(q)} ${n(-a)} 0 c`, 'h'];
  }
  if (type === 'triangle') return [`${n(x)} ${n(-y)} m`, `0 ${n(y)} l`, `${n(-x)} ${n(-y)} l`, 'h'];
  if (type === 'line') { const p = o.calcLinePoints(); return [`${n(p.x1)} ${n(p.y1)} m`, `${n(p.x2)} ${n(p.y2)} l`]; }
  const ox = o.pathOffset.x, oy = o.pathOffset.y;
  if (type === 'polygon' || type === 'polyline') return [...o.points.map((p, i) => `${n(p.x - ox)} ${n(p.y - oy)} ${i ? 'l' : 'm'}`), ...(type === 'polygon' ? ['h'] : [])];
  let cx = 0, cy = 0; const out = []; // path: fabric keeps only M L C Q Z, all absolute
  for (const [c, ...v] of o.path) {
    if (c === 'M' || c === 'L') { [cx, cy] = v; out.push(`${n(cx - ox)} ${n(cy - oy)} ${c === 'M' ? 'm' : 'l'}`); }
    else if (c === 'C') { out.push(`${v.map((q, i) => n(q - (i % 2 ? oy : ox))).join(' ')} c`); cx = v[4]; cy = v[5]; }
    else if (c === 'Q') { const [a, b, e, f] = v; out.push(`${[cx + (2 / 3) * (a - cx) - ox, cy + (2 / 3) * (b - cy) - oy, e + (2 / 3) * (a - e) - ox, f + (2 / 3) * (b - f) - oy, e - ox, f - oy].map(n).join(' ')} c`); cx = e; cy = f; }
    else out.push('h');
  }
  return out;
}
