// Builds the studio bundles that only their own page loads (app.js stays the shared bundle).
// Usage: node build-studios.mjs [name ...]   (no names = all)
import { build } from 'vite';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const ENTRIES = {
  'batch': 'src/studios/batch.js',
  'batch-worker': 'src/studios/batch-worker.js',
  'mydata': 'src/studios/mydata.js',
  'photostudio': 'src/studios/photostudio.js',
  'compare': 'src/studios/compare.js',
  'a11y': 'src/studios/a11y.js',
  'design': 'src/studios/design.js',
  'video': 'src/studios/video.js',
  'audio': 'src/studios/audio.js',
  'recorder': 'src/studios/recorder.js',
  'subtitles': 'src/studios/subtitles.js',
  'vector': 'src/studios/vector.js',
  'photodev': 'src/studios/photodev.js',
  'brandkit': 'src/studios/brandkit.js',
  'hub': 'src/studios/hub.js',
  'thaiui': 'src/studios/thaiui.js',
  'everyday': 'src/studios/everyday.js',
  'everyday-files': 'src/studios/everyday-files.js',
  'forms': 'src/studios/forms.js',
  'imgopt': 'src/studios/imgopt.js',
  'imgopt-worker': 'src/studios/imgopt-worker.js',
};
const want = process.argv.slice(2);
for (const [name, entry] of Object.entries(ENTRIES)) {
  if (want.length && !want.includes(name)) continue;
  await build({
    configFile: false,
    logLevel: 'warn',
    build: {
      outDir: resolve(here, 'assets/js'),
      emptyOutDir: false,
      lib: { entry: resolve(here, entry), name: name.replace(/-(\w)/g, (_, c) => c.toUpperCase()), formats: ['iife'], fileName: () => `${name}.js` },
      rollupOptions: { external: ['pdfLib', 'pdfjsLib', 'JSZip'], output: { globals: { pdfLib: 'PDFLib', pdfjsLib: 'pdfjsLib', JSZip: 'JSZip' }, extend: true } },
      minify: 'terser',
      sourcemap: false,
    },
  });
  console.log(`built assets/js/${name}.js`);
}
