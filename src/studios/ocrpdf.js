// Searchable PDF from page pictures, in the browser: Tesseract.js reads each picture and
// writes a one-page PDF (picture + invisible text); the pages are joined with pdf-lib and
// put back to their real page size. Used by the Scanner and by Batch. No upload: Tesseract
// and its Thai/English language data come from this site, like on the OCR tool page.
import { TESS as TESS_FILES } from '../tools/tess.js';
const TESS = '/assets/vendor/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

function loadScript(src, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  return new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.async = true;
    s.onload = () => (window[globalName] ? res(window[globalName]) : rej(new Error(`${globalName} did not load`)));
    s.onerror = () => rej(new Error('Could not load the text-reading engine. Check the internet connection (it is downloaded once, then cached).'));
    document.head.appendChild(s);
  });
}

/** A reusable reader: const r = await ocrReader('tha+eng', onLog); await r.read(canvas); r.end(); */
export async function ocrReader(lang = 'tha+eng', onLog) {
  const Tesseract = await loadScript(TESS, 'Tesseract');
  const worker = await Tesseract.createWorker(lang, 1, { ...TESS_FILES, logger: (m) => { if (onLog) onLog(m); } });
  return {
    async read(canvas, wantPdf = true) {
      const { data } = await worker.recognize(canvas, {}, wantPdf ? { pdf: true } : undefined);
      return { text: data.text || '', confidence: data.confidence || 0, pdf: data.pdf ? new Uint8Array(data.pdf) : null };
    },
    async confidence(canvas) {
      const { data } = await worker.recognize(canvas);
      // letters in confidently read real words: upside-down or sideways text gives few
      const good = (data.words || []).filter((w) => w.confidence >= 70 && (/[\p{L}\p{M}\p{N}]{2,}/u.test(w.text) || /[\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/.test(w.text))).reduce((n, w) => n + w.text.length, 0);
      return { confidence: data.confidence || 0, words: (data.words || []).length, good };
    },
    end() { try { worker.terminate(); } catch (_) { /* already gone */ } },
  };
}

/** pages: [{ canvas, w, h }] where w,h are the wanted PDF page size in points. */
export async function pagesToSearchablePdf(pages, { lang = 'tha+eng', title = '', onProgress } = {}) {
  const { PDFDocument } = window.PDFLib;
  const reader = await ocrReader(lang, (m) => { if (onProgress && m.status === 'recognizing text') onProgress(m.progress || 0); });
  const out = await PDFDocument.create();
  let text = '';
  try {
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      if (onProgress) onProgress(0, i + 1, pages.length);
      const r = await reader.read(p.canvas, true);
      text += r.text + '\n';
      const d = await PDFDocument.load(r.pdf);
      const [pg] = await out.copyPages(d, [0]);
      const { width, height } = pg.getSize();
      pg.scaleContent(p.w / width, p.h / height);
      pg.setSize(p.w, p.h);
      out.addPage(pg);
    }
  } finally { reader.end(); }
  if (title) out.setTitle(title);
  return { bytes: await out.save({ useObjectStreams: true }), text };
}
