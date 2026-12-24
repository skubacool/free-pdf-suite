import './fastsave.js'; // first: faster pdf-lib saving for every tool
import { installThaiMarks } from './thaitext.js';
import './shelf.js'; // the shared file shelf (window.upmypdfShelf) for every page
import { initTextSize } from './textsize.js';
import { initSearch } from './search.js';
import { initTopbar } from './topbar.js';
import { initHome } from './home.js';
import './app_monolith.js';
import { initPdfGrid } from './tools/pdfgrid.js';
import { initHeadFoot } from './tools/headfoot.js';
import { initBates } from './tools/bates.js';
import { initQRCode } from './tools/qrcode.js';
import { initTextDiff } from './tools/textdiff.js';
import { initBatchRename } from './tools/batchrename.js';
import { initHighlighter } from './tools/highlighter.js';
import { initBookmark } from './tools/bookmark.js';
import { initTableExtract } from './tools/tableextract.js';
import { initInvoice } from './tools/invoice.js';
import { initImageCollage } from './tools/imagecollage.js';
import { initMerge } from './tools/merge.js';
import { initSplit } from './tools/split.js';
import { initRotate } from './tools/rotate.js';
import { initSignTool } from './tools/sign.js';
import { initWorkspace } from './tools/workspace.js';
import { initHouseAds } from './tools/houseads.js';
import { initErase } from './tools/erase.js';
import { initEditText } from './tools/edittext.js';
import { initAnnotate } from './tools/annotate.js';
import { initFormCreate } from './tools/formcreate.js';
import { initCertSign } from './tools/certsign.js';
import { initFindRedact } from './tools/findredact.js';
import { initRmWatermark } from './tools/rmwatermark.js';
import { initEditImages } from './tools/editimages.js';
import { initPdfEditor } from './tools/pdfeditor.js';
import { initPdfA } from './tools/pdfa.js';
import { initScanner } from './tools/scanner.js';
import * as officeExport from './tools/officeexport.js';
window.appOffice = officeExport;
import * as embeddedFont from './tools/embeddedfont.js';
window.appEmb = embeddedFont;
installThaiMarks(window.PDFLib); // Thai marks sit where the font wants them, in every tool

// Each tool module is isolated: one broken panel must not stop the rest.
const safe = (fn) => { try { fn(); } catch (e) { console.warn('[upmypdf] module skipped:', e && e.message); } };

document.addEventListener('DOMContentLoaded', () => {
  safe(() => initHouseAds());
  safe(() => initTextSize());
  safe(() => initTopbar());
  safe(() => initHome({ handoffPut: window.appHandoffPut }));
  safe(() => initSearch());
  safe(() => initPdfGrid());
  safe(() => initHeadFoot());
  safe(() => initBates());
  safe(() => initQRCode());
  safe(() => initTextDiff());
  safe(() => initBatchRename());
  safe(() => initHighlighter());
  safe(() => initBookmark());
  safe(() => initTableExtract());
  safe(() => initInvoice());
  safe(() => initImageCollage());
  safe(() => initMerge());
  safe(() => initSplit());
  safe(() => initRotate());
  if (window.appHelpers) {
    safe(() => initSignTool(window.appHelpers));
    safe(() => initErase());
    safe(() => initEditText());
    safe(() => initAnnotate());
    safe(() => initFormCreate());
    safe(() => initCertSign());
    safe(() => initFindRedact());
    safe(() => initRmWatermark());
    safe(() => initEditImages());
    safe(() => initPdfEditor());
    safe(() => initPdfA());
    if (!/[?&]legacy=1\b/.test(location.search)) safe(() => initScanner());
    safe(() => initWorkspace()); // after every tool has registered its dropzone
  }
});

// Thai text typed into a field must come from the same font as the rest of the
// page. The Thai part of IBM Plex Sans Thai only downloads when a Thai letter is first
// drawn, so fetch it as soon as someone focuses a text box (before they type).
// Done on focus, not on load, so visitors who never type Thai don't pay for it.
document.addEventListener('focusin', (e) => {
  const t = e.target;
  if (!t || !/^(INPUT|TEXTAREA)$/.test(t.tagName) || !document.fonts || !document.fonts.load) return;
  try { [400, 500, 600, 700].forEach((w) => document.fonts.load(`${w} 16px "IBM Plex Sans Thai"`, '\u0e01\u0e17')); } catch (_) { /* font preloading is optional */ }
}, { once: true });
