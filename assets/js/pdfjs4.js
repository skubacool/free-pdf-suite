// pdf.js 4 is module-only; this shim exposes it as the global the pages expect (window.pdfjsLib).
import * as lib from '/assets/vendor/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
window.pdfjsLib = lib;
lib.GlobalWorkerOptions.workerSrc = '/assets/vendor/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
window.dispatchEvent(new Event('pdfjs-ready'));
