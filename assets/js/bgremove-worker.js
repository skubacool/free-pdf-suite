// Finds the subject of a photo on this device (module worker). The photo never leaves the computer:
// only the model is downloaded, once, and the browser keeps it. Models and engine are listed in /assets/vendor/README.txt.
import * as ort from 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.wasm.min.mjs';

ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
ort.env.wasm.numThreads = 1;
const HUB = 'https://huggingface.co/';
const MODELS = {
  best: { url: `${HUB}onnx-community/ormbg-ONNX/resolve/034e2d884afbab897e10e78fc5bb566b29533fd6/onnx/model_quantized.onnx` },
  quick: { url: '/assets/vendor/models/u2netp.onnx' },
};
let session = null, loaded = '';

async function bytes(url) {
  const store = self.caches ? await caches.open('upmypdf-models').catch(() => null) : null;
  const hit = store && await store.match(url); if (hit) return new Uint8Array(await hit.arrayBuffer());
  let r = null;
  for (const wait of [0, 1500, 4000]) { // the model host sometimes turns a request away
    if (wait) await new Promise((res) => { setTimeout(res, wait); });
    r = await fetch(url).catch(() => null); if (r && r.ok) break;
  }
  if (!r || !r.ok) throw new Error('download');
  const total = +r.headers.get('content-length') || 0, parts = []; let got = 0;
  for (const rd = r.body.getReader(); ;) { const { done, value } = await rd.read().catch(() => { throw new Error('download'); }); if (done) break; parts.push(value); got += value.length; if (total) self.postMessage({ type: 'load', done: Math.min(1, got / total) }); }
  const out = new Uint8Array(got); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  if (store) await store.put(url, new Response(out)).catch(() => {}); // no room left: it is downloaded again next time
  return out;
}

self.onmessage = async ({ data: { input, size, model } }) => {
  try {
    if (loaded !== model) {
      if (session) { await session.release(); session = null; loaded = ''; }
      const b = await bytes(MODELS[model].url); self.postMessage({ type: 'work' });
      session = await ort.InferenceSession.create(b, { executionProviders: ['wasm'] }); loaded = model;
    } else self.postMessage({ type: 'work' });
    const r = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, size, size]) });
    const a = r[session.outputNames[0]].data, n = size * size, mask = new Uint8ClampedArray(n); let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { if (a[i] < lo) lo = a[i]; if (a[i] > hi) hi = a[i]; }
    if (hi - lo < 1e-6) throw new Error('no-subject');
    for (let i = 0; i < n; i++) mask[i] = 255 * (a[i] - lo) / (hi - lo);
    self.postMessage({ type: 'done', mask }, [mask.buffer]);
  } catch (e) { self.postMessage({ type: 'error', message: String((e && e.message) || e) }); }
};
