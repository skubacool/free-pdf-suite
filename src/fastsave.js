// pdf-lib's save() hands control back to the browser after every 50 objects by default, and
// each pause costs a timer tick: saving a 400-page PDF took ~3 s instead of ~50 ms. Every tool
// saves with pdf-lib, so the default is changed once here (a caller can still pass its own).
const L = typeof window !== 'undefined' ? window.PDFLib : null;
if (L && L.PDFDocument && !L.PDFDocument.prototype.__upmFastSave) {
  const save = L.PDFDocument.prototype.save;
  L.PDFDocument.prototype.save = function fastSave(options) { return save.call(this, { objectsPerTick: Infinity, ...(options || {}) }); };
  L.PDFDocument.prototype.__upmFastSave = true;
}
