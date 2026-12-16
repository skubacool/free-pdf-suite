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
