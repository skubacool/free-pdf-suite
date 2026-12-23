// pdf-lib's save() hands control back to the browser after every 50 objects by default, and
// each pause costs a timer tick: saving a 400-page PDF took ~3 s instead of ~50 ms. Every tool
// saves with pdf-lib, so the default is changed once here (a caller can still pass its own).
const L = typeof window !== 'undefined' ? window.PDFLib : null;
if (L && L.PDFDocument && !L.PDFDocument.prototype.__upmFastSave) {
  const save = L.PDFDocument.prototype.save;
  L.PDFDocument.prototype.save = function fastSave(options) { return save.call(this, { objectsPerTick: Infinity, ...(options || {}) }); };
  // pdf-lib refuses to place a completely empty page ("Can't embed page with missing Contents"), which stopped
  // Booklet, Single Long Page and others on files with a blank page. Give such a page empty contents first.
  const embed = L.PDFDocument.prototype.embedPages;
  L.PDFDocument.prototype.embedPages = function embedAll(pages, ...rest) {
    (pages || []).forEach((p) => { try { if (!p.node.Contents()) p.node.set(L.PDFName.of('Contents'), p.node.context.register(p.node.context.flateStream(''))); } catch (_) { /* pdf-lib reports it */ } });
    return embed.call(this, pages, ...rest);
  };
  L.PDFDocument.prototype.__upmFastSave = true;
}
