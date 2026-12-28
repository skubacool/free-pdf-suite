// Text recognition (Tesseract): every file it needs comes from this site. Full addresses, because it runs in a blob worker.
const at = (p) => `${location.origin}/assets/vendor/${p}`;
export const TESS = {
  workerPath: at('npm/tesseract.js@5.1.1/dist/worker.min.js'),
  corePath: at('npm/tesseract.js-core@5.1.1'),
  langPath: at('tessdata'),
};
