/* Batch engine worker: runs one step on one file, off the page's main thread, so a long
   queue never freezes the tab. Messages in:  { id, op, params, file: {name,type,buf} }
   Messages out: { id, ok:true, files:[{name,type,buf}], note } | { id, ok:false, error }
   Everything stays on this device: the only network use is loading the same libraries
   and fonts the site always uses (pdf-lib, fontkit, @cantoo/pdf-lib, a Thai font). */
/* global PDFLib, fontkit */
import { installThaiMarks } from '../thaitext.js';
import { loadSiteFont } from '../sitefonts.js';
const CDN = 'https://cdn.jsdelivr.net/npm/';
const SITE = new URL('../../', self.location.href).href;
let encLib = null;

function need(name) {
  if (name === 'pdf' && !self.PDFLib) importScripts(`${CDN}pdf-lib@1.17.1/dist/pdf-lib.min.js`);
  if (name === 'pdf') installThaiMarks(self.PDFLib);
  if (name === 'fontkit' && !self.fontkit) importScripts(`${CDN}@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js`);
  if (name === 'enc' && !encLib) {
    need('pdf');
    const std = self.PDFLib;
    self.PDFLib = undefined;
    importScripts(`${CDN}@cantoo/pdf-lib/dist/pdf-lib.min.js`);
    encLib = self.PDFLib; self.PDFLib = std;
  }
}

const fontCache = {};
async function fetchBytes(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
// A font that can draw the text: Helvetica for plain Latin, else Noto Sans Thai / Noto Sans.
async function fontFor(doc, text) {
  const latin1 = /^[\u0000-\u00ff]*$/.test(text);
  if (latin1) return doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
  need('fontkit'); doc.registerFontkit(self.fontkit);
  const thai = /[\u0e00-\u0e7f]/.test(text);
  const key = thai ? 'thai' : 'noto';
  if (!fontCache[key]) {
    const local = thai ? 'fonts/g/NotoSansThai_700Bold.ttf' : 'fonts/g/NotoSans_700Bold.ttf';
    const cdn = thai ? `${CDN}@expo-google-fonts/noto-sans-thai/NotoSansThai_700Bold.ttf` : `${CDN}@expo-google-fonts/noto-sans/NotoSans_700Bold.ttf`;
    try { fontCache[key] = await fetchBytes(SITE + local); } catch (_) { fontCache[key] = await fetchBytes(cdn); }
  }
  return doc.embedFont(fontCache[key], { subset: thai });
}

const baseName = (n) => (n || 'file').replace(/\.[^./\\]+$/, '');
const hexRgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); const v = m ? parseInt(m[1], 16) : 0x777777; return PDFLib.rgb(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255); };

async function loadPdf(buf) {
  need('pdf');
  let doc;
  try {
    doc = await PDFLib.PDFDocument.load(buf, { updateMetadata: false });
    if (!doc.getPageCount()) throw new Error('no pages');
  } catch (e) {
    if (/encrypt/i.test(String(e && e.message))) throw new Error('This PDF is password-protected. Unlock it first.');
    throw new Error('This file is not a readable PDF.');
  }
  return doc;
}
const saveAll = (doc) => doc.save({ useObjectStreams: true, objectsPerTick: Infinity });

// "1-3, 5, 8-" -> [0,1,2,4,7..n-1]
function parseRange(spec, n) {
  const out = [];
  for (const part of String(spec || '').split(/[,\s]+/).filter(Boolean)) {
    const m = /^(\d*)\s*-\s*(\d*)$/.exec(part);
    if (m) { const a = m[1] ? +m[1] : 1, b = m[2] ? +m[2] : n; for (let i = Math.max(1, a); i <= Math.min(n, b); i++) out.push(i - 1); }
    else if (/^\d+$/.test(part) && +part >= 1 && +part <= n) out.push(+part - 1);
  }
  return [...new Set(out)];
}

const PDF_OPS = {
  async rotate(file, p) {
    const doc = await loadPdf(file.buf);
    const by = +p.angle || 90;
    doc.getPages().forEach((pg) => pg.setRotation(PDFLib.degrees((pg.getRotation().angle + by + 360) % 360)));
    return [{ name: file.name, type: 'application/pdf', buf: await saveAll(doc) }];
  },
  async pagenumbers(file, p) {
    const doc = await loadPdf(file.buf);
    const pages = doc.getPages(); const total = pages.length;
    const fmt = p.format || '{n} / {total}';
    const sample = fmt.replace('{n}', '8').replace('{total}', '88');
    const font = await fontFor(doc, sample);
    const size = +p.size || 10;
    const start = Math.max(1, +p.start || 1);
    pages.forEach((pg, i) => {
      const t = fmt.replace('{n}', String(i + start)).replace('{total}', String(total + start - 1));
      const { width, height } = pg.getSize();
      const w = font.widthOfTextAtSize(t, size);
      const pos = p.position || 'bottom-center';
      const x = pos.endsWith('left') ? 36 : pos.endsWith('right') ? width - 36 - w : (width - w) / 2;
      const y = pos.startsWith('top') ? height - 28 - size : 24;
      pg.drawText(t, { x, y, size, font, color: PDFLib.rgb(0.2, 0.2, 0.25) });
    });
    return [{ name: file.name, type: 'application/pdf', buf: await saveAll(doc) }];
  },
  async watermark(file, p) {
    const doc = await loadPdf(file.buf);
    const text = String(p.text || 'CONFIDENTIAL');
    const font = await fontFor(doc, text);
    const opacity = Math.min(1, Math.max(0.05, +p.opacity || 0.18));
    const color = hexRgb(p.color || '#B42318');
    doc.getPages().forEach((pg) => {
      const { width, height } = pg.getSize();
      const size = +p.size || Math.min(width, height) / Math.max(4, text.length * 0.62);
      const w = font.widthOfTextAtSize(text, size);
      const ang = p.angle === undefined ? 45 : +p.angle;
      const r = ang * Math.PI / 180;
      const x = width / 2 - (Math.cos(r) * w) / 2 + (Math.sin(r) * size) / 3;
      const y = height / 2 - (Math.sin(r) * w) / 2 - (Math.cos(r) * size) / 3;
      pg.drawText(text, { x, y, size, font, color, opacity, rotate: PDFLib.degrees(ang) });
    });
    return [{ name: file.name, type: 'application/pdf', buf: await saveAll(doc) }];
  },
  async cleanmeta(file) {
    const doc = await loadPdf(file.buf);
    doc.setTitle(''); doc.setAuthor(''); doc.setSubject(''); doc.setKeywords([]); doc.setCreator(''); doc.setProducer('');
    const info = doc.context.trailerInfo.Info; if (info) doc.context.trailerInfo.Info = undefined;
    doc.catalog.delete(PDFLib.PDFName.of('Metadata'));
    doc.catalog.delete(PDFLib.PDFName.of('PieceInfo'));
    return [{ name: file.name, type: 'application/pdf', buf: await doc.save({ useObjectStreams: true, objectsPerTick: Infinity, updateFieldAppearances: false }) }];
  },
  async setmeta(file, p) {
    const doc = await loadPdf(file.buf);
    if (p.title !== undefined && p.title !== '') doc.setTitle(String(p.title).replace('{name}', baseName(file.name)));
    if (p.author) doc.setAuthor(String(p.author));
    if (p.subject) doc.setSubject(String(p.subject));
    if (p.keywords) doc.setKeywords(String(p.keywords).split(',').map((s) => s.trim()).filter(Boolean));
    return [{ name: file.name, type: 'application/pdf', buf: await saveAll(doc) }];
  },
  async removeannots(file, p) {
    const doc = await loadPdf(file.buf);
    const keepLinks = p.keepLinks !== false;
    for (const pg of doc.getPages()) {
      const annots = pg.node.Annots && pg.node.Annots();
      if (!annots) continue;
      const keep = [];
      for (let i = 0; i < annots.size(); i++) {
        const ref = annots.get(i); const a = doc.context.lookup(ref);
        const sub = a && a.get && a.get(PDFLib.PDFName.of('Subtype'));
        const s = sub ? sub.toString() : '';
        if ((keepLinks && s === '/Link') || s === '/Widget') keep.push(ref);
      }
      if (keep.length) pg.node.set(PDFLib.PDFName.of('Annots'), doc.context.obj(keep)); else pg.node.delete(PDFLib.PDFName.of('Annots'));
    }
    return [{ name: file.name, type: 'application/pdf', buf: await saveAll(doc) }];
  },
  async protect(file, p) {
    need('enc');
    if (!p.user && !p.owner) throw new Error('Type a password for the Protect step.');
    let doc;
    try { doc = await encLib.PDFDocument.load(file.buf); } catch (_) { throw new Error('This PDF is already protected or cannot be read.'); }
    const owner = p.owner || `${p.user}-${Math.random().toString(36).slice(2, 10)}`;
    await doc.encrypt({ userPassword: p.user || '', ownerPassword: owner, permissions: { printing: p.allowPrint === false ? undefined : 'highResolution', copying: p.allowCopy !== false, modifying: false, annotating: p.allowCopy !== false, fillingForms: true, contentAccessibility: true, documentAssembly: false } });
    return [{ name: file.name, type: 'application/pdf', buf: await doc.save({ useObjectStreams: false }) }];
  },
  async split(file) {
    const src = await loadPdf(file.buf);
    const out = [];
    const n = src.getPageCount();
    const pad = String(n).length;
    for (let i = 0; i < n; i++) {
      const d = await PDFLib.PDFDocument.create();
      const [pg] = await d.copyPages(src, [i]); d.addPage(pg);
      out.push({ name: `${baseName(file.name)}-p${String(i + 1).padStart(pad, '0')}.pdf`, type: 'application/pdf', buf: await saveAll(d) });
      if (i % 10 === 9) post({ progress: (i + 1) / n });
    }
    return out;
  },
  async extract(file, p) {
    const src = await loadPdf(file.buf);
    const idx = parseRange(p.range, src.getPageCount());
    if (!idx.length) throw new Error(`No pages match “${p.range || ''}” (this file has ${src.getPageCount()} pages).`);
    const d = await PDFLib.PDFDocument.create();
    (await d.copyPages(src, idx)).forEach((pg) => d.addPage(pg));
    return [{ name: file.name, type: 'application/pdf', buf: await saveAll(d) }];
  },
  // Make pictures inside the PDF smaller without touching text or vector drawings:
  // JPEG pictures and plain 8-bit RGB/grey pictures are downscaled to the chosen DPI
  // (measured at the largest size they are drawn) and saved again as JPEG.
  async shrink(file, p) {
    const doc = await loadPdf(file.buf);
    const { PDFName, PDFRawStream, PDFNumber, decodePDFRawStream } = PDFLib;
    const maxDpi = +p.dpi || 150, q = Math.min(0.95, Math.max(0.3, +p.quality || 0.72));
    // largest drawn size of each image, in points: from "a b c d e f cm /Name Do" in the
    // page's content, else the page size (a safe upper bound)
    const drawn = new Map();
    const dec = new TextDecoder('latin1');
    for (const pg of doc.getPages()) {
      const { width, height } = pg.getSize();
      const xo = pg.node.Resources() && pg.node.Resources().lookup(PDFName.of('XObject'));
      if (!xo || !xo.keys) continue;
      let content = '';
      try {
        const c = pg.node.Contents();
        const parts = !c ? [] : c.asArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
        content = parts.map((st) => { try { return dec.decode(decodePDFRawStream(st).decode()); } catch (_) { return ''; } }).join('\n');
      } catch (_) { content = ''; }
      const sizes = {};
      const re = /([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+[-\d.]+\s+[-\d.]+\s+cm\s*\/(\S+)\s+Do/g;
      let m;
      while ((m = re.exec(content))) { const z = Math.max(Math.hypot(+m[1], +m[2]), Math.hypot(+m[3], +m[4])); sizes[m[5]] = Math.max(sizes[m[5]] || 0, z); }
      for (const k of xo.keys()) {
        const ref = xo.get(k);
        const key = ref && ref.toString();
        const name = k.toString().slice(1);
        const z = sizes[name] && sizes[name] > 4 ? Math.min(sizes[name], Math.max(width, height)) : Math.max(width, height);
        drawn.set(key, Math.max(drawn.get(key) || 0, z));
      }
    }
    let changed = 0, before = 0, after = 0;
    for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFRawStream)) continue;
      const d = obj.dict;
      if (!d.get(PDFName.of('Subtype')) || d.get(PDFName.of('Subtype')).toString() !== '/Image') continue;
      if (d.get(PDFName.of('ImageMask')) || d.get(PDFName.of('Mask'))) continue;
      const w = d.get(PDFName.of('Width')) && d.get(PDFName.of('Width')).asNumber();
      const h = d.get(PDFName.of('Height')) && d.get(PDFName.of('Height')).asNumber();
      if (!w || !h || w * h < 40000) continue;
      const pts = drawn.get(ref.toString()) || 842;
      const targetLong = Math.round((pts / 72) * maxDpi);
      const scale = Math.min(1, targetLong / Math.max(w, h));
      const filter = d.get(PDFName.of('Filter'));
      const fs = filter ? filter.toString() : '';
      // colour space: DeviceRGB/Gray or an ICC profile with 1 or 3 components (CMYK is left alone)
      let cs = d.get(PDFName.of('ColorSpace')); if (cs instanceof PDFLib.PDFRef) cs = doc.context.lookup(cs);
      let css = cs ? cs.toString() : '', keepCs = null;
      if (cs && cs.asArray && cs.size() === 2 && cs.get(0).toString() === '/ICCBased') {
        const icc = doc.context.lookup(cs.get(1)); const n = icc && icc.dict && icc.dict.get(PDFName.of('N'));
        const nn = n ? n.asNumber() : 0;
        css = nn === 3 ? '/DeviceRGB' : nn === 1 ? '/DeviceGray' : css;
        if (nn === 3) keepCs = d.get(PDFName.of('ColorSpace'));
      }
      const bpc = d.get(PDFName.of('BitsPerComponent')) && d.get(PDFName.of('BitsPerComponent')).asNumber();
      let bmp = null;
      try {
        if (fs === '/DCTDecode' && (css === '/DeviceRGB' || css === '/DeviceGray')) {
          bmp = await createImageBitmap(new Blob([obj.contents], { type: 'image/jpeg' }));
        } else if (fs === '/FlateDecode' && bpc === 8 && (css === '/DeviceRGB' || css === '/DeviceGray') && !d.get(PDFName.of('DecodeParms'))) {
          if (scale > 0.85) continue; // lossless pictures only when the saving is worth turning them into JPEG
          const raw = decodePDFRawStream(obj).decode();
          const ch = css === '/DeviceRGB' ? 3 : 1;
          if (raw.length < w * h * ch) continue;
          const id = new ImageData(w, h);
          for (let i = 0, j = 0; i < w * h; i++, j += ch) { const o = i * 4; id.data[o] = raw[j]; id.data[o + 1] = raw[j + (ch === 3 ? 1 : 0)]; id.data[o + 2] = raw[j + (ch === 3 ? 2 : 0)]; id.data[o + 3] = 255; }
          bmp = await createImageBitmap(id);
        } else continue;
      } catch (_) { continue; }
      const nw = Math.max(1, Math.round(w * scale)), nh = Math.max(1, Math.round(h * scale));
      const oc = new OffscreenCanvas(nw, nh); const g = oc.getContext('2d');
      g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, nw, nh); bmp.close();
      const jpg = new Uint8Array(await (await oc.convertToBlob({ type: 'image/jpeg', quality: q })).arrayBuffer());
      if (jpg.length >= obj.contents.length * 0.95) continue;
      before += obj.contents.length; after += jpg.length;
      const nd = doc.context.obj({ Type: 'XObject', Subtype: 'Image', Width: nw, Height: nh, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode', Length: jpg.length });
      if (keepCs) nd.set(PDFName.of('ColorSpace'), keepCs);
      const sm = d.get(PDFName.of('SMask')); if (sm) nd.set(PDFName.of('SMask'), sm);
      const intent = d.get(PDFName.of('Intent')); if (intent) nd.set(PDFName.of('Intent'), intent);
      doc.context.assign(ref, PDFRawStream.of(nd, jpg));
      changed++;
    }
    const buf = await saveAll(doc);
    // never hand back a bigger file than the one that came in
    if (buf.length >= file.buf.byteLength) return [{ name: file.name, type: 'application/pdf', buf: new Uint8Array(file.buf), note: 'already small: kept as it was' }];
    return [{ name: file.name, type: 'application/pdf', buf, note: changed ? `${changed} picture${changed > 1 ? 's' : ''} made smaller` : 'saved more compactly' }];
  },
};

// ---------------- images (OffscreenCanvas)
const IMG_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
async function decodeImage(file) {
  try { return await createImageBitmap(new Blob([file.buf], { type: file.type || '' })); } catch (_) { throw new Error('This image format cannot be read here. Use JPG, PNG, WebP, GIF or BMP (HEIC and TIFF are converted on the page first).'); }
}
async function encode(canvas, type, quality) {
  const blob = await canvas.convertToBlob({ type, quality: type === 'image/png' ? undefined : quality });
  return new Uint8Array(await blob.arrayBuffer());
}
const keepType = (t) => (t === 'image/png' || t === 'image/webp' ? t : 'image/jpeg');
function drawTo(bmp, w, h, type, transform) {
  const oc = new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  const g = oc.getContext('2d');
  if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, oc.width, oc.height); }
  g.imageSmoothingQuality = 'high';
  if (transform) transform(g, oc); else g.drawImage(bmp, 0, 0, oc.width, oc.height);
  return oc;
}
const renameExt = (name, type) => baseName(name) + (EXT[type] || '.jpg');

const IMG_OPS = {
  async resize(file, p) {
    const bmp = await decodeImage(file); const type = keepType(file.type);
    let w = bmp.width, h = bmp.height;
    if (p.mode === 'percent') { const s = Math.max(1, +p.percent || 50) / 100; w *= s; h *= s; }
    else {
      const mw = +p.width || Infinity, mh = +p.height || Infinity;
      const s = Math.min(1, mw / w, mh / h); if (p.enlarge) { const s2 = Math.min(mw / w, mh / h); if (isFinite(s2)) { w *= s2; h *= s2; } } else { w *= s; h *= s; }
    }
    const oc = drawTo(bmp, w, h, type); bmp.close();
    return [{ name: renameExt(file.name, type), type, buf: await encode(oc, type, 0.9) }];
  },
  async convert(file, p) {
    const bmp = await decodeImage(file); const type = IMG_TYPES[p.format] || 'image/jpeg';
    const oc = drawTo(bmp, bmp.width, bmp.height, type); bmp.close();
    return [{ name: renameExt(file.name, type), type, buf: await encode(oc, type, Math.min(1, Math.max(0.3, +p.quality || 0.88))) }];
  },
  async target(file, p) {
    const bmp = await decodeImage(file);
    const type = p.format === 'webp' ? 'image/webp' : 'image/jpeg';
    const limit = Math.max(5, +p.kb || 200) * 1024;
    let scale = 1, best = null;
    for (let round = 0; round < 6 && !best; round++) {
      const oc = drawTo(bmp, bmp.width * scale, bmp.height * scale, type);
      let lo = 0.3, hi = 0.95, found = null;
      for (let i = 0; i < 7; i++) {
        const q = (lo + hi) / 2; const b = await encode(oc, type, q);
        if (b.length <= limit) { found = b; lo = q; } else hi = q;
      }
      if (!found) { const b = await encode(oc, type, 0.3); if (b.length <= limit) found = b; }
      if (found) best = found; else scale *= 0.75;
    }
    bmp.close();
    if (!best) throw new Error(`Could not get this image under ${p.kb} KB.`);
    return [{ name: renameExt(file.name, type), type, buf: best, note: `${Math.round(best.length / 1024)} KB` }];
  },
  async rotate(file, p) {
    const bmp = await decodeImage(file); const type = keepType(file.type);
    const a = ((+p.angle || 0) % 360 + 360) % 360; const swap = a === 90 || a === 270;
    const oc = drawTo(bmp, swap ? bmp.height : bmp.width, swap ? bmp.width : bmp.height, type, (g, c) => {
      g.translate(c.width / 2, c.height / 2); g.rotate(a * Math.PI / 180);
      g.scale(p.flip === 'h' ? -1 : 1, p.flip === 'v' ? -1 : 1);
      g.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
    });
    bmp.close();
    return [{ name: renameExt(file.name, type), type, buf: await encode(oc, type, 0.92) }];
  },
  async watermark(file, p) {
    const bmp = await decodeImage(file); const type = keepType(file.type);
    const text = String(p.text || '© Company');
    await loadSiteFont('IBMPlexSansThai', 'IBM Plex Sans Thai');
    const oc = drawTo(bmp, bmp.width, bmp.height, type, (g, c) => {
      g.drawImage(bmp, 0, 0);
      const size = Math.max(12, Math.round((+p.size || 5) / 100 * Math.min(c.width, c.height) * 1.6));
      g.font = `700 ${size}px "IBM Plex Sans Thai", "Noto Sans Thai", system-ui, sans-serif`;
      g.globalAlpha = Math.min(1, Math.max(0.05, +p.opacity || 0.35));
      g.fillStyle = p.color || '#ffffff';
      g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = Math.max(1, size / 18);
      const pos = p.position || 'bottom-right';
      const m = size * 0.8; const w = g.measureText(text).width;
      let x = c.width / 2 - w / 2, y = c.height / 2 + size / 3;
      if (pos !== 'center') { x = pos.endsWith('left') ? m : c.width - m - w; y = pos.startsWith('top') ? m + size : c.height - m; }
      if (pos === 'tile') {
        g.translate(c.width / 2, c.height / 2); g.rotate(-Math.PI / 6);
        const step = w + size * 2;
        for (let yy = -c.height; yy < c.height; yy += size * 4) for (let xx = -c.width; xx < c.width; xx += step) { g.strokeText(text, xx, yy); g.fillText(text, xx, yy); }
      } else { g.strokeText(text, x, y); g.fillText(text, x, y); }
    });
    bmp.close();
    return [{ name: renameExt(file.name, type), type, buf: await encode(oc, type, 0.92) }];
  },
  async topdf(file, p) {
    need('pdf');
    const bmp = await decodeImage(file);
    const oc = drawTo(bmp, bmp.width, bmp.height, 'image/jpeg'); const W = bmp.width, H = bmp.height; bmp.close();
    const jpg = await encode(oc, 'image/jpeg', 0.9);
    const doc = await PDFLib.PDFDocument.create();
    const img = await doc.embedJpg(jpg);
    let pw = W * 0.75, ph = H * 0.75;
    if (p.page === 'a4') { pw = W > H ? 842 : 595; ph = W > H ? 595 : 842; }
    const m = p.page === 'a4' ? Math.max(0, +p.margin || 24) : 0;
    const pg = doc.addPage([pw, ph]);
    const s = Math.min((pw - 2 * m) / W, (ph - 2 * m) / H);
    pg.drawImage(img, { x: (pw - W * s) / 2, y: (ph - H * s) / 2, width: W * s, height: H * s });
    return [{ name: `${baseName(file.name)}.pdf`, type: 'application/pdf', buf: await saveAll(doc) }];
  },
};

// ---------------- steps that join every file into one
const AGG_OPS = {
  async merge(files, p) {
    need('pdf');
    const out = await PDFLib.PDFDocument.create();
    let i = 0;
    for (const f of files) {
      if (f.type !== 'application/pdf') continue;
      const src = await loadPdf(f.buf);
      (await out.copyPages(src, src.getPageIndices())).forEach((pg) => out.addPage(pg));
      post({ progress: ++i / files.length });
    }
    if (!out.getPageCount()) throw new Error('There were no PDFs to merge.');
    return [{ name: (p.name || 'merged') .replace(/\.pdf$/i, '') + '.pdf', type: 'application/pdf', buf: await saveAll(out) }];
  },
};

let current = null;
const post = (msg) => self.postMessage({ id: current, ...msg });

self.onmessage = async (e) => {
  const { id, op, params, file, files } = e.data || {};
  current = id;
  try {
    const [group, name] = String(op).split('.');
    const table = group === 'pdf' ? PDF_OPS : group === 'img' ? IMG_OPS : group === 'agg' ? AGG_OPS : null;
    const fn = table && table[name];
    if (!fn) throw new Error(`Unknown step ${op}`);
    const res = group === 'agg' ? await fn(files, params || {}) : await fn(file, params || {});
    const transfer = res.map((r) => (r.buf.buffer || r.buf)).filter((b, i, a) => b instanceof ArrayBuffer && a.indexOf(b) === i);
    self.postMessage({ id, ok: true, files: res.map((r) => ({ name: r.name, type: r.type, buf: r.buf, note: r.note || '' })) }, transfer);
  } catch (err) {
    self.postMessage({ id, ok: false, error: (err && err.message) || String(err) });
  }
};
