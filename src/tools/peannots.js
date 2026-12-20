// Real PDF comments (annotations) for the PDF Editor: highlights, boxes, ink, sticky notes,
// replies and review status, written the way desktop PDF readers write them, so any reader
// shows them in its own comments list and can reply to them.
//   * every comment has an appearance stream, so it looks the same in every reader
//   * replies are /Text annotations with /IRT pointing at the comment (and /RT /R)
//   * status is a /Text annotation with /IRT, /StateModel /Review and /State
// Nothing here touches the page content: comments sit on top of the page.

const MARKUP = new Set(['Text', 'Highlight', 'Underline', 'StrikeOut', 'Squiggly', 'Square', 'Circle', 'Ink', 'FreeText', 'Line', 'Polygon', 'PolyLine', 'Stamp', 'Caret', 'FileAttachment']);
export const STATES = ['None', 'Accepted', 'Rejected', 'Cancelled', 'Completed'];
const AUTHOR_KEY = 'upmypdf-author';
export const getAuthor = () => { try { return localStorage.getItem(AUTHOR_KEY) || ''; } catch (_) { return ''; } };
export const setAuthor = (a) => { try { localStorage.setItem(AUTHOR_KEY, a || ''); } catch (_) { /* private mode */ } };

const pad = (n) => String(n).padStart(2, '0');
// PDF date string in local time with the offset, e.g. D:20261216143000+07'00'
export function pdfDate(d = new Date()) {
  const off = -d.getTimezoneOffset(); const s = off >= 0 ? '+' : '-'; const a = Math.abs(off);
  return `D:${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}${s}${pad(Math.floor(a / 60))}'${pad(a % 60)}'`;
}
export function parsePdfDate(s) {
  const m = /D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Z+-])?(\d{2})?'?(\d{2})?/.exec(s || '');
  if (!m) return null;
  const [, Y, Mo = '01', D = '01', H = '00', Mi = '00', S = '00', z, oh = '00', om = '00'] = m;
  let t = Date.UTC(+Y, +Mo - 1, +D, +H, +Mi, +S);
  if (z === '+' || z === '-') t -= (z === '+' ? 1 : -1) * ((+oh) * 60 + (+om)) * 60000;
  else if (!z) t += new Date().getTimezoneOffset() * 60000; // no zone: local time
  return new Date(t);
}
const uid = () => `upm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const f = (x) => (Math.round(x * 100) / 100).toString();

// read a text value (PDFString / PDFHexString) as JS text
function txt(PL, v) {
  if (!v) return '';
  try { if (v instanceof PL.PDFString || v instanceof PL.PDFHexString) return v.decodeText(); } catch (_) { /* fall through */ }
  return '';
}
const num = (PL, v) => (v instanceof PL.PDFNumber ? v.asNumber() : 0);
const arr = (PL, v) => (v instanceof PL.PDFArray ? v.asArray().map((x) => num(PL, x)) : []);
const nm = (PL, v) => (v instanceof PL.PDFName ? v.decodeText() : '');

// ---------------------------------------------------------------- reading
// Every comment in the document, with its replies and status, page by page.
export function listAnnots(PL, doc) {
  const out = []; const byRef = new Map();
  const ctx = doc.context;
  doc.getPages().forEach((page, pi) => {
    const annots = page.node.lookup(PL.PDFName.of('Annots'));
    if (!(annots instanceof PL.PDFArray)) return;
    annots.asArray().forEach((ref) => {
      const d = ctx.lookup(ref);
      if (!(d instanceof PL.PDFDict)) return;
      const sub = nm(PL, d.get(PL.PDFName.of('Subtype')));
      if (!MARKUP.has(sub)) return;
      const g = (k) => d.lookup(PL.PDFName.of(k));
      const a = {
        ref, key: ref instanceof PL.PDFRef ? ref.toString() : `${pi}:${out.length}`, page: pi + 1, subtype: sub,
        rect: arr(PL, g('Rect')), color: arr(PL, g('C')),
        contents: txt(PL, g('Contents')), author: txt(PL, g('T')), subject: txt(PL, g('Subj')),
        date: parsePdfDate(txt(PL, g('M')) || txt(PL, g('CreationDate'))),
        irt: d.get(PL.PDFName.of('IRT')), stateModel: txt(PL, g('StateModel')), state: txt(PL, g('State')),
        hidden: (num(PL, g('F')) & 2) === 2, replies: [], status: null, statusBy: '',
      };
      out.push(a); byRef.set(a.key, a);
    });
  });
  // hang replies and status changes under the comment they answer
  const top = [];
  for (const a of out) {
    const parent = a.irt instanceof PL.PDFRef ? byRef.get(a.irt.toString()) : null;
    if (!parent) { top.push(a); continue; }
    if (a.stateModel || a.state) {
      if (!parent.statusDate || (a.date && a.date > parent.statusDate)) { parent.status = a.state || 'None'; parent.statusBy = a.author; parent.statusDate = a.date; }
      a.isStatus = true;
    } else parent.replies.push(a);
  }
  for (const a of top) a.replies.sort((x, y) => (x.date || 0) - (y.date || 0));
  return { all: out, top };
}

// ---------------------------------------------------------------- writing
function rgbOp(c) { return c && c.length >= 3 ? `${f(c[0])} ${f(c[1])} ${f(c[2])}` : '0 0 0'; }
function form(PL, ctx, content, bbox, resources) {
  // drawn in page coordinates: BBox = the comment's Rect, so it maps onto itself
  const dict = { Type: 'XObject', Subtype: 'Form', BBox: bbox.map((v) => +f(v)) };
  if (resources) dict.Resources = resources;
  return ctx.register(ctx.flateStream(content, dict));
}
function base(PL, ctx, subtype, rect, extra) {
  const T = PL.PDFHexString.fromText;
  const now = pdfDate();
  return {
    Type: 'Annot', Subtype: subtype, Rect: rect.map((x) => +f(x)), F: 4,
    NM: PL.PDFString.of(uid()), M: PL.PDFString.of(now), CreationDate: PL.PDFString.of(now),
    T: T(extra.author || getAuthor() || 'Guest'), Contents: T(extra.contents || ''),
    ...(extra.subject ? { Subj: T(extra.subject) } : {}),
  };
}
function addToPage(PL, page, ref) { page.node.addAnnot(ref); return ref; }

// Highlight over a box (x, y, w, h in PDF points), yellow, multiplied so the text stays readable
export function addHighlight(PL, doc, pageIdx, box, { color = [1, 0.85, 0.1], contents = '', author } = {}) {
  const ctx = doc.context; const { x, y, width: w, height: h } = box;
  const rect = [x, y, x + w, y + h];
  const gs = ctx.obj({ Type: 'ExtGState', BM: 'Multiply', CA: 1, ca: 1 });
  const ap = form(PL, ctx, `/G0 gs ${rgbOp(color)} rg ${f(x)} ${f(y)} ${f(w)} ${f(h)} re f`, rect, ctx.obj({ ExtGState: { G0: gs } }));
  const d = ctx.obj({ ...base(PL, ctx, 'Highlight', rect, { contents, author, subject: 'Highlight' }), C: color, CA: 1,
    QuadPoints: [x, y + h, x + w, y + h, x, y, x + w, y].map((v) => +f(v)), AP: { N: ap } });
  return addToPage(PL, doc.getPage(pageIdx), ctx.register(d));
}
// Rectangle outline
export function addSquare(PL, doc, pageIdx, box, { color = [0.88, 0.11, 0.28], width = 2, contents = '', author } = {}) {
  const ctx = doc.context; const { x, y, width: w, height: h } = box; const hw = width / 2;
  const rect = [x - hw, y - hw, x + w + hw, y + h + hw];
  const ap = form(PL, ctx, `${rgbOp(color)} RG ${f(width)} w ${f(x)} ${f(y)} ${f(w)} ${f(h)} re S`, rect);
  const d = ctx.obj({ ...base(PL, ctx, 'Square', rect, { contents, author, subject: 'Rectangle' }), C: color,
    BS: { Type: 'Border', W: width, S: 'S' }, RD: [hw, hw, hw, hw], AP: { N: ap } });
  return addToPage(PL, doc.getPage(pageIdx), ctx.register(d));
}
// Free-hand pen line through points [[x, y], ...]
export function addInk(PL, doc, pageIdx, pts, { color = [0.88, 0.11, 0.28], width = 2, contents = '', author } = {}) {
  const ctx = doc.context; const hw = width / 2 + 1;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const rect = [Math.min(...xs) - hw, Math.min(...ys) - hw, Math.max(...xs) + hw, Math.max(...ys) + hw];
  const path = `${f(pts[0][0])} ${f(pts[0][1])} m ${pts.slice(1).map((p) => `${f(p[0])} ${f(p[1])} l`).join(' ')}`;
  const ap = form(PL, ctx, `${rgbOp(color)} RG ${f(width)} w 1 J 1 j ${path} S`, rect);
  const d = ctx.obj({ ...base(PL, ctx, 'Ink', rect, { contents, author, subject: 'Pencil' }), C: color,
    BS: { Type: 'Border', W: width, S: 'S' }, InkList: [pts.flat().map((v) => +f(v))], AP: { N: ap } });
  return addToPage(PL, doc.getPage(pageIdx), ctx.register(d));
}
// Sticky note: a small speech-bubble icon at (x, y) = its top-left corner, holding the text
export function addNote(PL, doc, pageIdx, x, y, contents, { color = [1, 0.82, 0.2], author } = {}) {
  const ctx = doc.context; const S = 20;
  const rect = [x, y - S, x + S, y];
  const icon = `${rgbOp(color)} rg 0.45 0.35 0 RG 0.8 w ${f(x + 1)} ${f(y - 15)} 18 14 re B `
    + `${f(x + 5)} ${f(y - 15)} m ${f(x + 4)} ${f(y - 19)} l ${f(x + 9)} ${f(y - 15)} l b `
    + `0.45 0.35 0 RG 0.9 w ${f(x + 4)} ${f(y - 5)} m ${f(x + 16)} ${f(y - 5)} l S ${f(x + 4)} ${f(y - 8.5)} m ${f(x + 16)} ${f(y - 8.5)} l S ${f(x + 4)} ${f(y - 12)} m ${f(x + 12)} ${f(y - 12)} l S`;
  const ap = form(PL, ctx, icon, rect);
  const d = ctx.obj({ ...base(PL, ctx, 'Text', rect, { contents, author, subject: 'Sticky Note' }), C: color,
    Name: 'Comment', Open: false, F: 28, AP: { N: ap } });
  return addToPage(PL, doc.getPage(pageIdx), ctx.register(d));
}

// find a comment again in a freshly loaded copy of the document (refs survive pdf-lib saves)
function findRef(PL, doc, key) {
  for (const page of doc.getPages()) {
    const annots = page.node.lookup(PL.PDFName.of('Annots'));
    if (!(annots instanceof PL.PDFArray)) continue;
    for (const r of annots.asArray()) if (r instanceof PL.PDFRef && r.toString() === key) return { page, ref: r, dict: doc.context.lookup(r) };
  }
  return null;
}
// a hidden reply (/Text with /IRT), the way readers store replies and status changes
function addChild(PL, doc, parentKey, fields) {
  const hit = findRef(PL, doc, parentKey); if (!hit) throw new Error('That comment is no longer in the document.');
  const ctx = doc.context; const r = hit.dict.lookup(PL.PDFName.of('Rect'));
  const rect = r instanceof PL.PDFArray ? r.asArray().map((v) => num(PL, v)) : [0, 0, 20, 20];
  const d = ctx.obj({ ...base(PL, ctx, 'Text', [rect[0], rect[3] - 20, rect[0] + 20, rect[3]], fields),
    F: 30, Open: false, Name: 'Comment', IRT: hit.ref, ...(fields.extra || {}) });
  return addToPage(PL, hit.page, ctx.register(d));
}
export function addReply(PL, doc, parentKey, contents, author) {
  return addChild(PL, doc, parentKey, { contents, author, extra: { RT: 'R' } });
}
export function setStatus(PL, doc, parentKey, state, author) {
  const who = author || getAuthor() || 'Guest';
  return addChild(PL, doc, parentKey, { contents: `${state} set by ${who}`, author: who,
    extra: { StateModel: PL.PDFHexString.fromText('Review'), State: PL.PDFHexString.fromText(state) } });
}
export function editContents(PL, doc, key, contents) {
  const hit = findRef(PL, doc, key); if (!hit) throw new Error('That comment is no longer in the document.');
  hit.dict.set(PL.PDFName.of('Contents'), PL.PDFHexString.fromText(contents));
  hit.dict.set(PL.PDFName.of('M'), PL.PDFString.of(pdfDate()));
}
// delete a comment together with its replies, status changes and pop-up
export function deleteAnnot(PL, doc, key) {
  const kill = new Set([key]);
  // replies of replies too
  let grew = true;
  while (grew) {
    grew = false;
    for (const page of doc.getPages()) {
      const annots = page.node.lookup(PL.PDFName.of('Annots'));
      if (!(annots instanceof PL.PDFArray)) continue;
      for (const r of annots.asArray()) {
        const d = doc.context.lookup(r); if (!(d instanceof PL.PDFDict) || !(r instanceof PL.PDFRef)) continue;
        const irt = d.get(PL.PDFName.of('IRT')); const par = d.get(PL.PDFName.of('Parent'));
        if (((irt instanceof PL.PDFRef && kill.has(irt.toString())) || (par instanceof PL.PDFRef && kill.has(par.toString()))) && !kill.has(r.toString())) { kill.add(r.toString()); grew = true; }
      }
    }
  }
  let n = 0;
  for (const page of doc.getPages()) {
    const annots = page.node.lookup(PL.PDFName.of('Annots'));
    if (!(annots instanceof PL.PDFArray)) continue;
    for (let i = annots.size() - 1; i >= 0; i--) {
      const r = annots.get(i);
      if (r instanceof PL.PDFRef && kill.has(r.toString())) {
        annots.remove(i); n++;
        // the pop-up it points to goes too
        const d = doc.context.lookup(r);
        const pop = d instanceof PL.PDFDict ? d.get(PL.PDFName.of('Popup')) : null;
        if (pop instanceof PL.PDFRef) { for (let j = annots.size() - 1; j >= 0; j--) { const q = annots.get(j); if (q instanceof PL.PDFRef && q.toString() === pop.toString()) annots.remove(j); } }
        try { doc.context.delete(r); } catch (_) { /* still referenced elsewhere */ }
      }
    }
  }
  return n;
}

// ---- measurements: a dimension line, or an area / perimeter outline, with its label ----
// Labels use Helvetica (every PDF reader has it); rot = the page's /Rotate, so the label
// reads upright on screen.
const HW = { ' ': 0.278, '.': 0.278, ',': 0.278, '-': 0.333, '\u00b2': 0.333, m: 0.833, c: 0.5, i: 0.222, n: 0.556, f: 0.278, t: 0.278, k: 0.5, '(': 0.333, ')': 0.333, '=': 0.584, ':': 0.278, '"': 0.355, "'": 0.191 };
const hwidth = (s, size) => [...s].reduce((a, ch) => a + (HW[ch] !== undefined ? HW[ch] : /\d/.test(ch) ? 0.556 : 0.6), 0) * size;
const pdfStr = (s) => `(${[...s].map((ch) => (ch === '(' || ch === ')' || ch === '\\' ? `\\${ch}` : ch.charCodeAt(0) > 126 ? `\\${ch.charCodeAt(0).toString(8)}` : ch)).join('')})`;
function labelOps(label, x, y, size, rot, color) {
  const w = hwidth(label, size) + size * 0.6, h = size * 1.35;
  const a = (rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return `q ${f(c)} ${f(s)} ${f(-s)} ${f(c)} ${f(x)} ${f(y)} cm 1 1 1 rg ${f(-w / 2)} ${f(-h / 2)} ${f(w)} ${f(h)} re f `
    + `${rgbOp(color)} RG 0.6 w ${f(-w / 2)} ${f(-h / 2)} ${f(w)} ${f(h)} re S `
    + `BT /Helv ${f(size)} Tf ${rgbOp(color)} rg ${f(-w / 2 + size * 0.3)} ${f(-size * 0.35)} Td ${pdfStr(label)} Tj ET Q`;
}
const helv = (ctx) => ({ Font: { Helv: ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }) }, ExtGState: { GS0: ctx.obj({ Type: 'ExtGState', CA: 1, ca: 0.14 }) } });
const grow = (r, d) => [r[0] - d, r[1] - d, r[2] + d, r[3] + d];
export function addMeasureLine(PL, doc, pageIdx, a, b, label, { color = [0.86, 0.15, 0.15], rot = 0, size = 9, author } = {}) {
  const ctx = doc.context;
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L * 4, ny = dx / L * 4;
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  const lw = hwidth(label, size) + size * 1.2;
  const rect = grow([Math.min(a[0], b[0], mx - lw / 2), Math.min(a[1], b[1], my - lw / 2), Math.max(a[0], b[0], mx + lw / 2), Math.max(a[1], b[1], my + lw / 2)], 6);
  const ops = `${rgbOp(color)} RG 1 w 1 J ${f(a[0])} ${f(a[1])} m ${f(b[0])} ${f(b[1])} l S `
    + `${f(a[0] - nx)} ${f(a[1] - ny)} m ${f(a[0] + nx)} ${f(a[1] + ny)} l S ${f(b[0] - nx)} ${f(b[1] - ny)} m ${f(b[0] + nx)} ${f(b[1] + ny)} l S `
    + labelOps(label, mx, my, size, rot, color);
  const ap = form(PL, ctx, ops, rect, ctx.obj(helv(ctx)));
  const d = ctx.obj({ ...base(PL, ctx, 'Line', rect, { contents: label, author, subject: 'Distance' }), C: color,
    L: [a[0], a[1], b[0], b[1]].map((v) => +f(v)), LE: [PL.PDFName.of('None'), PL.PDFName.of('None')], IT: 'LineDimension', Cap: true,
    BS: { Type: 'Border', W: 1, S: 'S' }, AP: { N: ap } });
  return addToPage(PL, doc.getPage(pageIdx), ctx.register(d));
}
export function addMeasureShape(PL, doc, pageIdx, pts, label, { closed = true, color = [0.86, 0.15, 0.15], rot = 0, size = 9, author } = {}) {
  const ctx = doc.context;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  let cx = xs.reduce((s, v) => s + v, 0) / pts.length, cy = ys.reduce((s, v) => s + v, 0) / pts.length;
  if (!closed) { const k = Math.floor((pts.length - 1) / 2); cx = (pts[k][0] + pts[k + 1][0]) / 2; cy = (pts[k][1] + pts[k + 1][1]) / 2; }
  const lw = hwidth(label, size) + size;
  const rect = grow([Math.min(...xs, cx - lw / 2), Math.min(...ys, cy - lw / 2), Math.max(...xs, cx + lw / 2), Math.max(...ys, cy + lw / 2)], 4);
  const path = `${f(pts[0][0])} ${f(pts[0][1])} m ${pts.slice(1).map((p) => `${f(p[0])} ${f(p[1])} l`).join(' ')}${closed ? ' h' : ''}`;
  const ops = (closed ? `q /GS0 gs ${rgbOp(color)} rg ${path} f Q ` : '') + `${rgbOp(color)} RG 1 w 1 j ${path} S ` + labelOps(label, cx, cy, size, rot, color);
  const ap = form(PL, ctx, ops, rect, ctx.obj(helv(ctx)));
  const d = ctx.obj({ ...base(PL, ctx, closed ? 'Polygon' : 'PolyLine', rect, { contents: label, author, subject: closed ? 'Area' : 'Perimeter' }), C: color,
    ...(closed ? { IC: color } : {}), Vertices: pts.flat().map((v) => +f(v)), IT: closed ? 'PolygonDimension' : 'PolyLineDimension',
    BS: { Type: 'Border', W: 1, S: 'S' }, AP: { N: ap } });
  return addToPage(PL, doc.getPage(pageIdx), ctx.register(d));
}

// ---- stamps: a picture of the stamp (drawn in the browser, so Thai text is shaped right) ----
// corners: PDF points of the stamp's bottom-left, bottom-right and top-left as seen on screen
export function addStampAnnot(PL, doc, pageIdx, img, corners, { name = 'Approved', contents = '', author } = {}) {
  const ctx = doc.context; const [p0, p1, p2] = corners;
  const p3 = [p1[0] + p2[0] - p0[0], p1[1] + p2[1] - p0[1]];
  const xs = [p0[0], p1[0], p2[0], p3[0]], ys = [p0[1], p1[1], p2[1], p3[1]];
  const rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const ops = `q ${f(p1[0] - p0[0])} ${f(p1[1] - p0[1])} ${f(p2[0] - p0[0])} ${f(p2[1] - p0[1])} ${f(p0[0])} ${f(p0[1])} cm /Im0 Do Q`;
  const ap = form(PL, ctx, ops, rect, ctx.obj({ XObject: { Im0: img.ref } }));
  const d = ctx.obj({ ...base(PL, ctx, 'Stamp', rect, { contents, author, subject: 'Stamp' }), Name: name, AP: { N: ap } });
  return addToPage(PL, doc.getPage(pageIdx), ctx.register(d));
}

// ---- text markup on one or more line boxes: underline / strike-out ----
// boxes: [{x, y, width, height}] in PDF points, one per line of text
export function addTextMarkup(PL, doc, pageIdx, boxes, kind, { color = [0.88, 0.11, 0.28], contents = '', author } = {}) {
  const ctx = doc.context;
  const xs = boxes.flatMap((b) => [b.x, b.x + b.width]), ys = boxes.flatMap((b) => [b.y, b.y + b.height]);
  const rect = grow([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], 1);
  const ops = boxes.map((b) => {
    const w = Math.max(0.6, b.height * 0.07); const y = kind === 'StrikeOut' ? b.y + b.height * 0.45 : b.y + b.height * 0.08;
    return `${f(w)} w ${f(b.x)} ${f(y)} m ${f(b.x + b.width)} ${f(y)} l S`;
  }).join(' ');
  const ap = form(PL, ctx, `${rgbOp(color)} RG ${ops}`, rect);
  const quads = boxes.flatMap((b) => [b.x, b.y + b.height, b.x + b.width, b.y + b.height, b.x, b.y, b.x + b.width, b.y]).map((v) => +f(v));
  const d = ctx.obj({ ...base(PL, ctx, kind, rect, { contents, author, subject: kind === 'StrikeOut' ? 'Strike-out' : 'Underline' }), C: color, CA: 1, QuadPoints: quads, AP: { N: ap } });
  return addToPage(PL, doc.getPage(pageIdx), ctx.register(d));
}
// ellipse outline inside a box
export function addCircle(PL, doc, pageIdx, box, { color = [0.88, 0.11, 0.28], width = 2, contents = '', author } = {}) {
  const ctx = doc.context; const { x, y, width: w, height: h } = box; const hw = width / 2;
  const rect = [x - hw, y - hw, x + w + hw, y + h + hw];
  const k = 0.5523, cx = x + w / 2, cy = y + h / 2, rx = w / 2, ry = h / 2;
  const path = `${f(cx + rx)} ${f(cy)} m ${f(cx + rx)} ${f(cy + ry * k)} ${f(cx + rx * k)} ${f(cy + ry)} ${f(cx)} ${f(cy + ry)} c `
    + `${f(cx - rx * k)} ${f(cy + ry)} ${f(cx - rx)} ${f(cy + ry * k)} ${f(cx - rx)} ${f(cy)} c `
    + `${f(cx - rx)} ${f(cy - ry * k)} ${f(cx - rx * k)} ${f(cy - ry)} ${f(cx)} ${f(cy - ry)} c `
    + `${f(cx + rx * k)} ${f(cy - ry)} ${f(cx + rx)} ${f(cy - ry * k)} ${f(cx + rx)} ${f(cy)} c S`;
  const ap = form(PL, ctx, `${rgbOp(color)} RG ${f(width)} w ${path}`, rect);
  const d = ctx.obj({ ...base(PL, ctx, 'Circle', rect, { contents, author, subject: 'Oval' }), C: color,
    BS: { Type: 'Border', W: width, S: 'S' }, RD: [hw, hw, hw, hw], AP: { N: ap } });
  return addToPage(PL, doc.getPage(pageIdx), ctx.register(d));
}
// arrow from a to b (a Line comment with an open arrow head at b)
export function addArrow(PL, doc, pageIdx, a, b, { color = [0.88, 0.11, 0.28], width = 2, contents = '', author } = {}) {
  const ctx = doc.context;
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]); const hl = Math.max(8, width * 4);
  const h1 = [b[0] - hl * Math.cos(ang - 0.45), b[1] - hl * Math.sin(ang - 0.45)], h2 = [b[0] - hl * Math.cos(ang + 0.45), b[1] - hl * Math.sin(ang + 0.45)];
  const rect = grow([Math.min(a[0], b[0], h1[0], h2[0]), Math.min(a[1], b[1], h1[1], h2[1]), Math.max(a[0], b[0], h1[0], h2[0]), Math.max(a[1], b[1], h1[1], h2[1])], width + 1);
  const ops = `${rgbOp(color)} RG ${f(width)} w 1 J 1 j ${f(a[0])} ${f(a[1])} m ${f(b[0])} ${f(b[1])} l S ${f(h1[0])} ${f(h1[1])} m ${f(b[0])} ${f(b[1])} l ${f(h2[0])} ${f(h2[1])} l S`;
  const ap = form(PL, ctx, ops, rect);
  const d = ctx.obj({ ...base(PL, ctx, 'Line', rect, { contents, author, subject: 'Arrow' }), C: color,
    L: [a[0], a[1], b[0], b[1]].map((v) => +f(v)), LE: [PL.PDFName.of('None'), PL.PDFName.of('OpenArrow')],
    BS: { Type: 'Border', W: width, S: 'S' }, AP: { N: ap } });
  return addToPage(PL, doc.getPage(pageIdx), ctx.register(d));
}
// clickable link over a box: to a web address, or to a page of this document (0-based)
export function addLink(PL, doc, pageIdx, box, target) {
  const ctx = doc.context; const { x, y, width: w, height: h } = box;
  const rect = [x, y, x + w, y + h].map((v) => +f(v));
  const d = { Type: 'Annot', Subtype: 'Link', Rect: rect, Border: [0, 0, 0], F: 4, NM: PL.PDFString.of(uid()) };
  if (typeof target === 'number') d.Dest = [doc.getPage(target).ref, PL.PDFName.of('XYZ'), PL.PDFNull, PL.PDFNull, PL.PDFNull];
  else d.A = { Type: 'Action', S: 'URI', URI: PL.PDFString.of(target) };
  return addToPage(PL, doc.getPage(pageIdx), ctx.register(ctx.obj(d)));
}
