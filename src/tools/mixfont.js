// Text in several scripts at once (say Chinese, Thai and Arabic): no one font has them all, so each
// stretch of text is drawn in a font that has its letters. Used only when a single font cannot.
// ranges as codes: some of these characters change form when a file is saved, which silently widens a range
const SCRIPTS = {
  hangul: /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7FF]/,
  cjk: /[\u1100-\u11FF\u2E80-\u9FFF\uA960-\uA97F\uAC00-\uD7FF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]/,
  thai: /[\u0E00-\u0E7F]/,
  arabic: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/,
  hebrew: /[\u0590-\u05FF\uFB1D-\uFB4F]/,
  devanagari: /[\u0900-\u097F\uA8E0-\uA8FF]/,
};
const RTL = new Set(['arabic', 'hebrew']);
const split = (text, granularity) => (typeof Intl !== 'undefined' && Intl.Segmenter
  ? Array.from(new Intl.Segmenter('th', { granularity }).segment(text), (x) => x.segment)
  : (granularity === 'word' ? text.match(/\s+|[^\s]+/g) || [] : Array.from(text)));
const scriptOf = (s) => Object.keys(SCRIPTS).find((k) => SCRIPTS[k].test(s)) || 'latin';

// pdf-lib lines shaped letters up one after another and ignores where the font says dots and vowel marks
// go (the two dots of an Arabic letter landed under its neighbour). Put each one where the font puts it.
function placed(page, font, text, x, y, size, color, rotate, opacity) {
  const L = globalThis.PDFLib;
  const run = font.embedder.font.layout(text, font.embedder.fontFeatures);
  const hex = font.encodeText(text).asString();          // four digits for each shaped letter, same order
  const unit = size / font.embedder.font.unitsPerEm;
  const name = page.node.newFontDictionary(font.name, font.ref);
  const turn = radians(rotate), cos = Math.cos(turn), sin = Math.sin(turn);
  const ops = [L.pushGraphicsState()];
  if (opacity !== undefined) ops.push(L.setGraphicsState(page.node.newExtGState('GS', page.doc.context.obj({ Type: 'ExtGState', ca: opacity }))));
  ops.push(L.beginText(), L.setFillingColor(color || L.rgb(0, 0, 0)), L.setFontAndSize(name, size));
  run.positions.forEach((p, i) => {
    const dx = p.xOffset * unit, dy = p.yOffset * unit;
    ops.push(L.setTextMatrix(cos, sin, -sin, cos, x + dx * cos - dy * sin, y + dx * sin + dy * cos), L.showText(L.PDFHexString.of(hex.substr(i * 4, 4))));
    x += p.xAdvance * unit * cos; y += p.xAdvance * unit * sin;
  });
  page.pushOperators(...ops, L.endText(), L.popGraphicsState());
}

const radians = (a) => (!a ? 0 : a.type === 'degrees' ? a.angle * Math.PI / 180 : a.angle);

// Every tool writes with page.drawText. Teach it that one of these fonts may stand for several.
function hook() {
  const proto = globalThis.PDFLib.PDFPage.prototype;
  if (proto.drawText.mixed) return;
  const one = proto.drawText;
  proto.drawText = function (text, options = {}) {
    const mix = options.font && options.font.__mix;
    if (!mix) return one.call(this, text, options);
    const turn = radians(options.rotate), high = options.lineHeight || options.size * 1.2;
    String(text).split(/\r\n|\n|\r/).forEach((line, i) => mix.draw(this, line, {
      ...options, x: options.x + i * high * Math.sin(turn), y: options.y - i * high * Math.cos(turn),
    }, one));
  };
  proto.drawText.mixed = true;
}

/** getFont(sample) embeds the font for the script of `sample`. `first` is the one already embedded for the whole
    text: it must be used, not embedded again (an unused Chinese font stops the PDF from ever saving). */
export async function mixedFonts(text, getFont, first) {
  const firstScript = Object.keys(SCRIPTS).find((k) => SCRIPTS[k].test(text)) || 'latin';
  const fonts = {}, has = {};
  const sample = { latin: 'Aé' };
  for (const ch of text) { const k = scriptOf(ch); if (k !== 'latin') sample[k] = (sample[k] || '') + ch; }
  for (const [k, s] of Object.entries(sample)) { fonts[k] = k === firstScript && first ? first : await getFont(s); has[k] = new Set(fonts[k].getCharacterSet()); }
  const covers = (k, g) => Array.from(g).every((c) => c.codePointAt(0) <= 0x20 || has[k].has(c.codePointAt(0)));

  // Stretches of one font. A letter with its marks is never split between two.
  function runs(line) {
    const out = [];
    for (const g of split(line, 'grapheme')) {
      let k = scriptOf(g);
      if (k === 'latin') {
        // spaces and punctuation stay with what came before; inside right-to-left text only spaces do,
        // so numbers and Latin words are not turned back to front
        const prev = out.length ? out[out.length - 1].k : null;
        k = prev && covers(prev, g) && (!RTL.has(prev) || /^\s+$/.test(g)) && !(prev === 'hangul' && /^\s+$/.test(g)) ? prev
          : ['latin', ...Object.keys(fonts)].find((f) => covers(f, g)) || 'latin';
      }
      if (out.length && out[out.length - 1].k === k) out[out.length - 1].s += g; else out.push({ k, s: g });
    }
    // a space at the edge of right-to-left text belongs between the words, not inside the reversed stretch
    for (let i = out.length - 1; i >= 0; i--) {
      if (!RTL.has(out[i].k)) continue;
      const [, lead, body, tail] = /^(\s*)([^]*?)(\s*)$/.exec(out[i].s);
      out.splice(i, 1, ...[lead, body, tail].map((s, n) => ({ k: n === 1 ? out[i].k : 'latin', s })).filter((r) => r.s));
    }
    const first = out.find((r) => r.k !== 'latin' || /\p{L}/u.test(r.s));
    return first && RTL.has(first.k) ? out.reverse() : out;   // a right-to-left line reads from the right
  }
  // the width as it will be drawn
  const span = (r, size) => {
    const font = fonts[r.k];
    if (!RTL.has(r.k) && r.k !== 'devanagari') return font.widthOfTextAtSize(r.s, size);
    return font.embedder.font.layout(r.s, font.embedder.fontFeatures).positions.reduce((n, p) => n + p.xAdvance, 0) * size / font.embedder.font.unitsPerEm;
  };
  const width = (line, size) => runs(line).reduce((n, r) => n + span(r, size), 0);

  hook();
  const api = {
    width,
    // stands in for a pdf-lib font: measures across the fonts, and drawText knows what to do with it
    asFont() {
      const font = Object.create(first);
      font.__mix = api;
      font.widthOfTextAtSize = width;
      return font;
    },
    wrap(para, max, size) {
      const out = []; let line = '';
      for (const word of split(para, 'word')) {
        if (width(line + word, size) <= max) { line += word; continue; }
        if (line.trim()) out.push(line.trimEnd());
        line = /^\s+$/.test(word) ? '' : word;
        while (width(line, size) > max) {   // one unbroken stretch longer than the page
          const g = split(line, 'grapheme'); let n = 1;
          while (n < g.length && width(g.slice(0, n + 1).join(''), size) <= max) n++;
          out.push(g.slice(0, n).join('')); line = g.slice(n).join('');
        }
      }
      if (line.trim()) out.push(line.trimEnd());
      return out;
    },
    draw(page, line, options, drawOne) {
      const { size, color, rotate, opacity } = options;
      let { x, y } = options;
      for (const r of runs(line)) {
        if (RTL.has(r.k) || r.k === 'devanagari') placed(page, fonts[r.k], r.s, x, y, size, color, rotate, opacity);
        else drawOne.call(page, r.s, { ...options, x, y, font: fonts[r.k] });
        const w = span(r, size), turn = radians(rotate);
        x += w * Math.cos(turn); y += w * Math.sin(turn);
      }
    },
  };
  return api;
}
