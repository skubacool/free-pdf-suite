import { referenceMarks, identifyMark } from './thaimarks.js';
import { withPositions } from '../thaitext.js';
// Reuse the fonts that are embedded INSIDE a PDF to write new text in exactly the
// same typeface. A PDF normally embeds only a subset of each font (the glyphs the
// document uses), so this works for every character the document already
// contains; anything else is reported as `missing` so the caller can supply a
// substitute (or a full font file chosen by the user).
//
// What it reads from the PDF, per font: the font program (FontFile2/3), the
// ToUnicode CMap (character -> glyph code), the width table, and the font dict
// itself so it can be copied into the edited file and used with plain PDF text
// operators. Type0/Identity-H (CID TrueType) and simple TrueType/WinAnsi fonts
// are supported.
const THAI_ABOVE = new Set([0x0E31, 0x0E34, 0x0E35, 0x0E36, 0x0E37, 0x0E47, 0x0E48, 0x0E49, 0x0E4A, 0x0E4B, 0x0E4C, 0x0E4D, 0x0E4E]);
const THAI_BELOW = new Set([0x0E38, 0x0E39, 0x0E3A]);
const WIN1252 = { 0x80: 0x20AC, 0x82: 0x201A, 0x83: 0x0192, 0x84: 0x201E, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02C6, 0x89: 0x2030, 0x8A: 0x0160, 0x8B: 0x2039, 0x8C: 0x0152, 0x8E: 0x017D, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201C, 0x94: 0x201D, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02DC, 0x99: 0x2122, 0x9A: 0x0161, 0x9B: 0x203A, 0x9C: 0x0153, 0x9E: 0x017E, 0x9F: 0x0178 };

const hexToCp = (h) => {
  // UTF-16BE hex -> array of code points
  const out = [];
  for (let i = 0; i < h.length; i += 4) {
    let u = parseInt(h.slice(i, i + 4), 16);
    if (u >= 0xD800 && u < 0xDC00 && i + 8 <= h.length) { const lo = parseInt(h.slice(i + 4, i + 8), 16); u = 0x10000 + ((u - 0xD800) << 10) + (lo - 0xDC00); i += 4; }
    out.push(u);
  }
  return out;
};

function parseToUnicode(text) {
  const map = new Map(); // code -> [cp...]
  const bfchar = /beginbfchar([\s\S]*?)endbfchar/g;
  const bfrange = /beginbfrange([\s\S]*?)endbfrange/g;
  let m;
  while ((m = bfchar.exec(text))) {
    for (const r of m[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) map.set(parseInt(r[1], 16), hexToCp(r[2]));
  }
  while ((m = bfrange.exec(text))) {
    for (const r of m[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(\[[^\]]*\]|<[0-9a-fA-F]+>)/g)) {
      const lo = parseInt(r[1], 16), hi = parseInt(r[2], 16);
      if (r[3][0] === '[') {
        const items = [...r[3].matchAll(/<([0-9a-fA-F]+)>/g)].map((x) => x[1]);
        for (let c = lo; c <= hi && c - lo < items.length; c++) map.set(c, hexToCp(items[c - lo]));
      } else {
        const base = hexToCp(r[3].slice(1, -1));
        for (let c = lo; c <= hi; c++) map.set(c, [base[0] + (c - lo), ...base.slice(1)]);
      }
    }
  }
  return map;
}

// glyph names used by /Differences encodings -> Unicode (the common ones)
const GLYPH_NAMES = { space: 32, exclam: 33, quotedbl: 34, numbersign: 35, dollar: 36, percent: 37, ampersand: 38, quotesingle: 39, quoteright: 0x2019, parenleft: 40, parenright: 41, asterisk: 42, plus: 43, comma: 44, hyphen: 45, minus: 0x2212, period: 46, slash: 47, zero: 48, one: 49, two: 50, three: 51, four: 52, five: 53, six: 54, seven: 55, eight: 56, nine: 57, colon: 58, semicolon: 59, less: 60, equal: 61, greater: 62, question: 63, at: 64, bracketleft: 91, backslash: 92, bracketright: 93, asciicircum: 94, underscore: 95, grave: 96, quoteleft: 0x2018, braceleft: 123, bar: 124, braceright: 125, asciitilde: 126, quotedblleft: 0x201C, quotedblright: 0x201D, endash: 0x2013, emdash: 0x2014, bullet: 0x2022, degree: 0xB0, copyright: 0xA9, registered: 0xAE, trademark: 0x2122, ellipsis: 0x2026, plusminus: 0xB1, multiply: 0xD7, divide: 0xF7, mu: 0xB5, section: 0xA7, paragraph: 0xB6, nbspace: 0xA0, sterling: 0xA3, yen: 0xA5, Euro: 0x20AC, cent: 0xA2, fi: 0xFB01, fl: 0xFB02 };
export const glyphNameToUni = (name) => {
  const n = String(name).replace(/^\//, '').replace(/\..*$/, '');
  if (/^[A-Za-z]$/.test(n)) return n.charCodeAt(0);
  let m = /^uni([0-9A-Fa-f]{4})$/.exec(n); if (m) return parseInt(m[1], 16);
  m = /^u([0-9A-Fa-f]{4,6})$/.exec(n); if (m) return parseInt(m[1], 16);
  return GLYPH_NAMES[n] || 0;
};

export class EmbFont {
  constructor(o) { Object.assign(this, o); }
  // glyph for a code
  glyph(code) { try { return this.fk.getGlyph(this.kind === 'cid' ? (this.cidToGid ? (this.cidToGid.get(code) || 0) : code) : this.simpleGid(code)); } catch (_) { return null; } }
  simpleGid(code) {
    // a simple font's own character map may be by Unicode, by "symbol" code (0xF000 + code),
    // or by the raw code; take the first that finds a glyph
    const cps = this.codeToUni.get(code);
    // a symbol-style (3,0) or Mac (1,0) map is keyed by the byte code itself: try that first,
    // otherwise a Unicode value can land on an unrelated glyph
    let symbolic = false;
    if (this.symbolic === undefined) {
      // symbol-style fonts list their characters at 0xF000 + code (or only by byte code)
      try { const set = this.fk.characterSet || []; this.symbolic = set.length > 0 && (set.filter((c) => c >= 0xF000 && c <= 0xF0FF).length >= set.length * 0.6 || set.every((c) => c < 256)); /* 0xF0xx symbol map, or a map by byte code */ } catch (_) { this.symbolic = false; }
      if (!this.symbolic) { try { const g = this.fk.glyphForCodePoint(0x0E01); this.symbolic = !(g && g.id) && !!(this.fk.glyphForCodePoint(0xF0A1) || {}).id; } catch (_) { /* keep */ } }
    }
    symbolic = this.symbolic;
    const order = symbolic ? [code, 0xF000 + code, cps && cps[0]] : [cps && cps[0], 0xF000 + code, code];
    for (const cp of order) {
      if (cp == null) continue;
      try { const g = this.fk.glyphForCodePoint(cp); if (g && g.id) return g.id; } catch (_) { /* next */ }
    }
    return 0;
  }
  widthOf(code) { // thousandths of an em
    const w = this.widths.get(code);
    return w != null ? w : this.defaultWidth;
  }
  hasInk(code, cp) {
    const g = this.glyph(code);
    if (!g) return false;
    // glyph 0 is the "missing letter" box; a simple font's width of 0 marks a code the
    // subset left out (PowerPoint keeps the whole glyph table but only the used outlines)
    if (!g.id && !(this.kind === 'cid' && code === 0)) return false;
    if (this.kind === 'simple' && cp !== 0x20 && cp !== 0xA0 && this.widths.size && this.widths.get(code) === 0) return false;
    if (cp === 0x20 || cp === 0xA0 || cp === 0x200B) return true;
    try { return g.path.commands.length > 0 || g.bbox.maxX > g.bbox.minX; } catch (_) { return true; }
  }
  has(cp) {
    const codes = this.uni2codes.get(cp);
    return !!(codes && codes.some((c) => this.hasInk(c, cp)));
  }
  // Pick the glyph variant of a combining Thai mark that best fits the cluster so
  // far (fonts keep several: raised over a vowel, shifted left over a tall letter...)
  pickVariant(cp, codes, cluster) {
    if (codes.length === 1 || !cluster || !cluster.base) return codes[0];
    const up = this.upem;
    const above = THAI_ABOVE.has(cp), below = THAI_BELOW.has(cp);
    if (!above && !below) return codes[0];
    const target = above ? cluster.top + 0.04 * up : cluster.bottom - 0.04 * up;
    const baseMid = cluster.baseMid;
    let best = codes[0], bs = Infinity;
    codes.forEach((c) => {
      const g = this.glyph(c);
      if (!g || !g.bbox) return;
      const bb = g.bbox;
      const cx = (bb.minX + bb.maxX) / 2;
      const v = above ? Math.abs(bb.minY - target) : Math.abs(bb.maxY - target);
      const s = v + 0.7 * Math.abs(cx - baseMid);
      if (s < bs) { bs = s; best = c; }
    });
    return best;
  }
  // text -> { hex, width (pt), missing: [chars], codes: [code] }
  compose(text, size) {
    let cps = [...String(text)].map((c) => c.codePointAt(0));
    // SARA AM is stored as NIKHAHIT + SARA AA; a tone mark typed before it goes above the nikhahit
    const expanded = [];
    for (let i = 0; i < cps.length; i++) {
      const cp = cps[i];
      if (cp === 0x0E33 && !this.has(0x0E33)) {
        const prev = expanded[expanded.length - 1];
        if (prev >= 0x0E48 && prev <= 0x0E4B) { expanded.pop(); expanded.push(0x0E4D, prev, 0x0E32); } else expanded.push(0x0E4D, 0x0E32);
      } else expanded.push(cp);
    }
    cps = expanded;
    const codes = [], missing = [], items = [];
    let cluster = null;
    let width = 0;
    const up = this.upem;
    cps.forEach((cp) => {
      const cands = (this.uni2codes.get(cp) || []).filter((c) => this.hasInk(c, cp));
      if (!cands.length) { missing.push(String.fromCodePoint(cp)); cluster = null; return; }
      const isMark = THAI_ABOVE.has(cp) || THAI_BELOW.has(cp);
      const code = isMark ? this.pickVariant(cp, cands, cluster) : cands[0];
      codes.push(code);
      width += this.widthOf(code);
      const g = this.glyph(code);
      // The PDF often holds only the low form of a mark (the ์ of น์). Over a vowel (ธิ์) that form would
      // land on the vowel, so it is raised to sit just above it.
      let dy = 0;
      if (isMark && THAI_ABOVE.has(cp) && cluster && cluster.markTop != null && g && g.bbox && g.bbox.minY < cluster.markTop - 0.03 * up) dy = cluster.markTop + 0.03 * up - g.bbox.minY;
      items.push({ hex: code.toString(16).padStart(this.kind === 'cid' ? 4 : 2, '0'), dx: 0, dy: (dy / up) * 1000 });
      if (!isMark) {
        const bb = g && g.bbox ? g.bbox : { minX: 0, maxX: 0, minY: 0, maxY: 0 };
        const adv = g ? g.advanceWidth : 0;
        cluster = { base: code, top: bb.maxY, bottom: Math.min(0, bb.minY), baseMid: (bb.minX + bb.maxX) / 2 - adv };
      } else if (cluster && g && g.bbox) {
        if (THAI_ABOVE.has(cp)) { cluster.top = Math.max(cluster.top, g.bbox.maxY + dy); cluster.markTop = Math.max(cluster.markTop ?? -Infinity, g.bbox.maxY + dy); }
        else cluster.bottom = Math.min(cluster.bottom, g.bbox.minY);
      }
    });
    const hex = items.some((i) => i.dy) ? withPositions(items, size) : items.map((i) => i.hex).join('');
    return { hex, width: (width / 1000) * size, missing, codes };
  }
}

export async function loadEmbeddedFonts(bytes) {
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFNumber, PDFRef, decodePDFRawStream } = window.PDFLib;
  // an already-parsed document can be passed instead of bytes (it is only read)
  const doc = bytes instanceof PDFDocument ? bytes : await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const ctx = doc.context;
  const L = (o) => (o instanceof PDFRef ? ctx.lookup(o) : o);
  const nm = (o) => { const v = L(o); return v && v.decodeText ? v.decodeText() : v && v.asString ? v.asString() : ''; };
  const num = (o, d = 0) => { const v = L(o); return v && v.asNumber ? v.asNumber() : d; };
  const streamBytes = (o) => { const s = L(o); try { return decodePDFRawStream(s).decode(); } catch (_) { return null; } };
  const fonts = [];
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue;
    const type = nm(obj.get(PDFName.of('Type')));
    if (type !== 'Font') continue;
    const sub = nm(obj.get(PDFName.of('Subtype')));
    const baseFont = nm(obj.get(PDFName.of('BaseFont')));
    try {
      let fdDict, widths = new Map(), defaultWidth = 1000, kind, cidToGid = null;
      const toUniStream = obj.get(PDFName.of('ToUnicode'));
      const toUni = toUniStream ? streamBytes(toUniStream) : null;
      const toUniMap = toUni ? parseToUnicode(new TextDecoder('latin1').decode(toUni)) : new Map();
      if (sub === 'Type0') {
        let enc = nm(obj.get(PDFName.of('Encoding')));
        if (!enc) { // an embedded CMap that maps every 2-byte code to the same CID works like Identity-H
          const cm = streamBytes(obj.get(PDFName.of('Encoding')));
          const t = cm ? new TextDecoder('latin1').decode(cm) : '';
          if (!/\/WMode\s+1/.test(t) && /begincidrange\s*<0000>\s*<ffff>\s*0\s*endcidrange/i.test(t)) enc = 'Identity-H';
        }
        if (enc !== 'Identity-H') continue;
        const desc = L(L(obj.get(PDFName.of('DescendantFonts'))).get(0));
        fdDict = L(desc.get(PDFName.of('FontDescriptor')));
        kind = 'cid';
        defaultWidth = num(desc.get(PDFName.of('DW')), 1000);
        const W = L(desc.get(PDFName.of('W')));
        if (W instanceof PDFArray) {
          const arr = W.asArray();
          for (let i = 0; i < arr.length;) {
            const first = num(arr[i]);
            const nxt = L(arr[i + 1]);
            if (nxt instanceof PDFArray) { nxt.asArray().forEach((w, k) => widths.set(first + k, num(w))); i += 2; }
            else { const last = num(arr[i + 1]), w = num(arr[i + 2]); for (let c = first; c <= last; c++) widths.set(c, w); i += 3; }
          }
        }
        const map = L(desc.get(PDFName.of('CIDToGIDMap')));
        if (map && !(map.decodeText && map.decodeText() === 'Identity')) {
          // an explicit CID -> glyph table (Word often writes one): two bytes per CID
          const mb = streamBytes(map);
          if (!mb) continue;
          cidToGid = new Map();
          for (let c = 0; c * 2 + 1 < mb.length; c++) { const g = (mb[c * 2] << 8) | mb[c * 2 + 1]; if (g) cidToGid.set(c, g); }
        }
      } else if (sub === 'TrueType' || sub === 'Type1') {
        fdDict = L(obj.get(PDFName.of('FontDescriptor')));
        kind = 'simple';
        const first = num(obj.get(PDFName.of('FirstChar')));
        const W = L(obj.get(PDFName.of('Widths')));
        if (W instanceof PDFArray) W.asArray().forEach((w, k) => widths.set(first + k, num(w)));
        defaultWidth = num(fdDict && fdDict.get(PDFName.of('MissingWidth')), 0);
      } else continue;
      if (!fdDict) continue;
      const ff = fdDict.get(PDFName.of('FontFile2')) || fdDict.get(PDFName.of('FontFile3'));
      if (!ff) continue;
      const fbytes = streamBytes(ff);
      if (!fbytes) continue;
      const fk = window.fontkit.create(fbytes);
      const upem = fk.unitsPerEm;
      const uni2codes = new Map(), codeToUni = new Map();
      const msPrint = /^(CIDFont\+)?F\d+$/.test(baseFont.replace(/^[A-Z]{6}\+/, '')); // Microsoft "Print to PDF" names
      const add = (code, cps) => { codeToUni.set(code, cps); (uni2codes.get(cps[0]) || uni2codes.set(cps[0], []).get(cps[0])).push(code); };
      if (kind === 'cid') {
        toUniMap.forEach((cps, code) => {
          if (cps.length !== 1) return; // ligatures are not rebuilt
          // Microsoft Print to PDF: a glyph number written as the character (see textlayer fixMsThai)
          if (msPrint && cps[0] === code && code >= 0xC3 && code <= 0xCF) cps = [0x0E42 + code - 0xC3];
          else if (msPrint && cps[0] === code && code >= 0x158 && code <= 0x161) cps = [0x30 + code - 0x158];
          if (cps[0] === 0) return; // no character given: identified by shape below
          add(code, cps);
        });
        // Microsoft Print to PDF leaves its raised tone marks and digits with no entry at
        // all (readers then show the glyph number, "É" ...): give them their characters
        if (msPrint) {
          const has = (c) => { try { const g = fk.getGlyph(c); return g && g.id && g.path.commands.length; } catch (_) { return false; } };
          for (let c = 0xC3; c <= 0xCF; c++) if (!codeToUni.has(c) && !toUniMap.has(c) && has(c)) add(c, [0x0E42 + c - 0xC3]);
          for (let c = 0x158; c <= 0x161; c++) if (!codeToUni.has(c) && !toUniMap.has(c) && has(c)) add(c, [0x30 + c - 0x158]);
        }
      } else if (!toUniMap.size && (() => { const e = L(obj.get(PDFName.of('Encoding'))); return e instanceof PDFDict && e.get(PDFName.of('Differences')); })()) {
        // a font re-numbered through a /Differences list of glyph names (common in subset
        // TrueType fonts): code -> glyph name -> character; other codes keep WinAnsi
        const e = L(obj.get(PDFName.of('Encoding')));
        const d = L(e.get(PDFName.of('Differences')));
        let code = 0;
        (d instanceof PDFArray ? d.asArray() : []).forEach((v) => { const o = L(v); if (o && o.asNumber) code = o.asNumber(); else { const u = glyphNameToUni(o && o.asString ? o.asString() : String(o)); if (u) add(code, [u]); code++; } });
        for (let c = 32; c < 256; c++) if (!codeToUni.has(c)) add(c, [WIN1252[c] || c]);
      } else if (toUniMap.size) {
        // a simple font that says what each code means (Thai Word documents in Angsana,
        // Browallia ... store Thai this way): trust that over the WinAnsi default
        toUniMap.forEach((cps, code) => { if (code < 256 && cps.length === 1 && cps[0] !== 0) add(code, cps); });
        for (let code = 32; code < 256; code++) if (!codeToUni.has(code) && !toUniMap.has(code)) add(code, [WIN1252[code] || code]);
      } else {
        // WinAnsi: code -> unicode, kept only where the embedded glyph has an outline
        for (let code = 32; code < 256; code++) add(code, [WIN1252[code] || code]);
      }
      // Thai fonts often keep raised / shifted copies of vowel and tone marks with no
      // character, or with a stray one ("." "Y" "=" ...). Such a glyph has no width;
      // name it by its shape (thaimarks.js) so it reads and edits as the real mark.
      const remapped = [];
      if ([...uni2codes.keys()].some((u) => u >= 0x0E01 && u <= 0x0E2E)) {
        const refs = await referenceMarks();
        const codes = new Set([...toUniMap.keys(), ...codeToUni.keys()]);
        for (const code of codes) {
          const cps = codeToUni.get(code) || toUniMap.get(code) || [0];
          const cp = cps.length === 1 ? cps[0] : -1;
          if (cp < 0 || (cp >= 0x0E31 && cp <= 0x0E4E) || cp > 0x7E) continue; // only unnamed or stray ASCII labels
          if (!widths.has(code) || widths.get(code) !== 0) continue; // a real letter or punctuation has width
          let g = null;
          try {
            if (kind === 'cid') g = fk.getGlyph(cidToGid ? (cidToGid.get(code) || 0) : code);
            else { const t = fk.glyphForCodePoint(0xF000 + code); g = t && t.id ? t : fk.glyphForCodePoint(code); }
          } catch (_) { g = null; }
          if (!g || !g.id) continue;
          const u = identifyMark(g, refs, upem);
          if (!u) continue;
          if (cp && uni2codes.has(cp)) { const l = uni2codes.get(cp).filter((c) => c !== code); if (l.length) uni2codes.set(cp, l); else uni2codes.delete(cp); }
          add(code, [u]);
          remapped.push(code);
        }
        // a mark the PDF labels as one character but is clearly drawn as another (some
        // fonts label the small nikhahit circle as a tone mark): file it under what it is,
        // so typing that tone mark never picks the wrong glyph
        if (kind === 'cid') for (const [cp, list] of [...uni2codes.entries()]) {
          if (!((cp >= 0x0E31 && cp <= 0x0E3A && cp !== 0x0E32 && cp !== 0x0E33) || (cp >= 0x0E47 && cp <= 0x0E4D))) continue;
          for (const code of list.slice()) {
            if (remapped.includes(code)) continue;
            let g = null;
            try { g = kind === 'cid' ? fk.getGlyph(cidToGid ? (cidToGid.get(code) || 0) : code) : null; } catch (_) { g = null; }
            if (!g || !g.id) continue;
            const u = identifyMark(g, refs, upem);
            if (!u || u === cp) continue;
            const rest = uni2codes.get(cp).filter((c) => c !== code);
            if (rest.length) uni2codes.set(cp, rest); else uni2codes.delete(cp);
            add(code, [u]);
            remapped.push(code);
          }
        }
      }
      fonts.push(new EmbFont({ cidToGid, remapped, bytes: fbytes, ref, dict: obj, ctx, rawName: baseFont, name: baseFont.replace(/^[A-Z]{6}\+/, ''), kind, fk, upem, widths, defaultWidth, uni2codes, codeToUni }));
    } catch (_) { /* a font we cannot read is simply skipped */ }
  }
  return {
    fonts,
    // PDF names may spell a space as #20; compare the decoded names
    byRawName: (raw) => { const dec = (t) => String(t || '').replace(/#([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))); const r = dec(raw); return fonts.find((f) => dec(f.rawName) === r) || null; },
  };
}

// deep-copy a font dictionary (with its descriptor, font file, widths, ToUnicode)
// from the source PDF into another pdf-lib document; returns the new reference
export function copyFontInto(outDoc, emb) {
  const { PDFDict, PDFArray, PDFRef, PDFRawStream, PDFName } = window.PDFLib;
  const dst = outDoc.context, src = emb.ctx;
  const map = new Map();
  const cp = (o) => {
    if (o instanceof PDFRef) {
      const key = o.toString();
      if (map.has(key)) return map.get(key);
      const nref = dst.nextRef();
      map.set(key, nref);
      dst.assign(nref, cp(src.lookup(o)));
      return nref;
    }
    if (o instanceof PDFRawStream) return PDFRawStream.of(cp(o.dict), o.contents);
    if (o instanceof PDFDict) { const d = PDFDict.withContext(dst); o.entries().forEach(([k, v]) => d.set(k, cp(v))); return d; }
    if (o instanceof PDFArray) { const a = PDFArray.withContext(dst); o.asArray().forEach((v) => a.push(cp(v))); return a; }
    return o;
  };
  return cp(emb.ref);
}
