// Speech to text on this device (module worker). The recording never leaves the computer:
// only the speech model is downloaded, once, and the browser keeps it.
import { pipeline, env, WhisperTextStreamer } from '/assets/vendor/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';

env.allowLocalModels = false;
// The engine's own files: the library names them on jsDelivr, so point the same names at the site's copy.
// Where the copy lacks them (the big file is left off the Cloudflare mirror) the library's own addresses stay.
let engine = null;
const findEngine = () => (engine ||= (async () => {
  const theirs = env.backends.onnx.wasm.wasmPaths;
  const ours = Object.fromEntries(Object.entries(theirs || {}).map(([k, u]) => [k, new URL(String(u).replace('https://cdn.jsdelivr.net/npm/', '/assets/vendor/npm/'), self.location.href).href]));
  if (ours.wasm && (await fetch(ours.wasm, { method: 'HEAD' }).catch(() => null))?.ok) env.backends.onnx.wasm.wasmPaths = ours;
})());
let pipe = null, loaded = '';
const MODELS = {
  quick: { id: 'onnx-community/whisper-base', cpu: 'q8', gpu: { encoder_model: 'fp32', decoder_model_merged: 'q4' } },
  better: { id: 'onnx-community/whisper-small', cpu: 'q8', gpu: { encoder_model: 'fp32', decoder_model_merged: 'q4' } },
  best: { id: 'onnx-community/whisper-large-v3-turbo', cpu: null, gpu: { encoder_model: 'q4f16', decoder_model_merged: 'q4f16' }, f16: true },
};

async function load(model, m, gpu) {
  const key = `${model}:${gpu}`;
  if (loaded === key) return;
  if (pipe) { const old = pipe; pipe = null; loaded = ''; try { await old.dispose(); } catch (_) { /* a failed graphics session may not close cleanly */ } }
  await findEngine();
  const files = {};
  pipe = await pipeline('automatic-speech-recognition', m.id, {
    device: gpu ? 'webgpu' : 'wasm', dtype: gpu ? m.gpu : m.cpu,
    progress_callback: (p) => { if (p.status === 'progress' && p.total) { files[p.file] = [p.loaded, p.total]; const v = Object.values(files); self.postMessage({ type: 'load', loaded: v.reduce((n, x) => n + x[0], 0), total: v.reduce((n, x) => n + x[1], 0) }); } },
  });
  loaded = key;
}

self.onmessage = async ({ data }) => {
  const { audio, model, language, task } = data;
  try {
    const m = MODELS[model], adapter = self.navigator.gpu ? await self.navigator.gpu.requestAdapter().catch(() => null) : null;
    const gpu = !!adapter && (!m.f16 || adapter.features.has('shader-f16'));
    if (!gpu && !m.cpu) throw new Error('needs-gpu');
    // The graphics chip can run out of memory; the processor is slower but always works.
    let onGpu = gpu;
    const toCpu = async (e) => { if (!onGpu || !m.cpu) throw e; console.warn('[speech] graphics chip failed, using the processor:', e && e.message); onGpu = false; await load(model, m, false); };
    try { await load(model, m, gpu); } catch (e) { await toCpu(e); }
    self.postMessage({ type: 'start', gpu: onGpu });
    // One 30-second window at a time: progress is real, and a bad stretch cannot spoil the rest.
    const SR = 16000, WIN = 30 * SR, total = audio.length; let at = 0, all = [];
    while (at < total) {
      const part = audio.subarray(at, Math.min(total, at + WIN)), off = at / SR, len = part.length / SR;
      let peak = 0; for (let i = 0; i < part.length; i += 7) { const a = Math.abs(part[i]); if (a > peak) peak = a; }
      let next = at + WIN;
      if (peak > 0.006 && part.length > SR / 4) {
        const opts = { language, task, return_timestamps: true, no_repeat_ngram_size: 0, repetition_penalty: 1.05 };
        let r; try { r = await pipe(part, opts); } catch (e) { await toCpu(e); r = await pipe(part, opts); }
        const got = (r.chunks || []).map((c) => ({ start: off + (c.timestamp[0] ?? 0), end: off + Math.min(len, c.timestamp[1] ?? len), text: (c.text || '').trim(), open: c.timestamp[1] == null })).filter((c) => c.text && c.end > c.start);
        // A sentence cut by the window edge is read again from its start in the next window.
        if (next < total && got.length > 1) { const l = got[got.length - 1]; if ((l.open || l.end > off + len - 0.4) && l.start > off + 5) { got.pop(); next = Math.floor(l.start * SR); } }
        all = all.concat(got); self.postMessage({ type: 'part', segs: got.map(({ start, end, text }) => ({ start, end, text })) });
      }
      at = next; self.postMessage({ type: 'progress', done: Math.min(1, at / total) });
    }
    self.postMessage({ type: 'done', segs: all.map(({ start, end, text }) => ({ start, end, text })) });
  } catch (e) { self.postMessage({ type: 'error', message: String((e && e.message) || e) }); }
};
