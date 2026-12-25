// Remove a photo's background on this device. The heavy part runs in assets/js/bgremove-worker.js, so the page stays usable.
import { T } from '../toolstore.js';

const SIZE = { best: 1024, quick: 320 };
const NORM = { best: [[0, 0, 0], [1, 1, 1]], quick: [[0.485, 0.456, 0.406], [0.229, 0.224, 0.225]] };
const SMALL = () => matchMedia('(max-width: 820px) and (pointer: coarse)').matches;
let worker = null;

/** Adds the quality choice above the tool's button. */
export function qualityPicker(btn) {
  const l = document.createElement('label'); l.className = 'block mt-4 text-sm font-medium text-slate-700';
  l.append(T('Quality', 'คุณภาพ'));
  const s = document.createElement('select'); s.id = 'q-imgbgremove'; s.className = 'block mt-1 w-full max-w-sm border border-slate-300 rounded-lg px-3 py-2 bg-white';
  s.add(new Option(T('Best edges (44 MB model, first time only)', 'ขอบเนียนที่สุด (ดาวน์โหลด 44 MB ครั้งแรกครั้งเดียว)'), 'best'));
  s.add(new Option(T('Quick (5 MB model, good for phones)', 'เร็ว (ดาวน์โหลด 5 MB เหมาะกับมือถือ)'), 'quick'));
  s.value = SMALL() ? 'quick' : 'best'; l.append(s); btn.before(l);
  return s;
}

/** img: a loaded image or canvas. say(text) reports progress. Returns a canvas with a transparent background. */
export async function cutOut(img, model, say) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, n = SIZE[model], px = n * n;
  const small = document.createElement('canvas'); small.width = small.height = n;
  const x = small.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.fillRect(0, 0, n, n); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, n, n);
  const p = x.getImageData(0, 0, n, n).data, input = new Float32Array(3 * px), [mean, sd] = NORM[model];
  for (let k = 0; k < 3; k++) for (let i = 0; i < px; i++) input[k * px + i] = (p[i * 4 + k] / 255 - mean[k]) / sd[k];
  say(T('Getting the model ready…', 'กำลังเตรียมโมเดล…'));
  worker = worker || new Worker('/assets/js/bgremove-worker.js?v=1', { type: 'module' });
  let mask;
  try {
    mask = await new Promise((res, rej) => {
      worker.onmessage = ({ data }) => {
        if (data.type === 'load') say(T('Downloading the model (first time only)… ', 'กำลังดาวน์โหลดโมเดล (ครั้งแรกครั้งเดียว)… ') + Math.round(data.done * 100) + '%');
        if (data.type === 'work') say(T('Removing the background on your device…', 'กำลังลบพื้นหลังในเครื่องของคุณ…'));
        if (data.type === 'done') res(data.mask);
        if (data.type === 'error') rej(new Error(data.message));
      };
      worker.onerror = () => rej(new Error('worker'));
      worker.postMessage({ input, size: n, model }, [input.buffer]);
    });
  } catch (e) {
    worker.terminate(); worker = null; console.warn('[background]', e.message);
    throw new Error(e.message === 'no-subject' ? T('No clear subject was found in this photo.', 'ไม่พบวัตถุหลักที่ชัดเจนในรูปนี้')
      : e.message === 'download' || !navigator.onLine ? T('The model could not be downloaded. Check your connection and try again, or choose Quick.', 'ดาวน์โหลดโมเดลไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง หรือเลือกแบบเร็ว')
        : T('This device could not finish the job. Try the Quick quality.', 'เครื่องนี้ทำไม่สำเร็จ ลองเลือกคุณภาพแบบเร็ว'));
  }
  const m = x.createImageData(n, n); for (let i = 0; i < px; i++) m.data[i * 4 + 3] = mask[i];
  x.putImageData(m, 0, 0);
  const out = document.createElement('canvas'); out.width = w; out.height = h; const g = out.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(small, 0, 0, w, h); g.globalCompositeOperation = 'source-in'; g.drawImage(img, 0, 0, w, h);
  return out;
}
