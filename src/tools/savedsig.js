// One saved signature, kept in this browser only and shared by the Sign tool and the PDF Editor.
import { T } from '../toolstore.js';

const KEY = 'upmypdf-signature'; // listed and removable on the My data page
export const savedSignature = () => { try { const v = localStorage.getItem(KEY) || ''; return v.startsWith('data:image/png') ? v : ''; } catch (_) { return ''; } };

// empty margins cut off and no larger than it needs to be
export async function tidy(url, w = 800, h = 400) {
  const img = new Image(); img.src = url; await img.decode();
  const s = Math.min(1, w / img.naturalWidth, h / img.naturalHeight);
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data; let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++) if (d[(j * c.width + i) * 4 + 3] > 10) { x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); }
  if (x1 < 0) return url;
  const t = document.createElement('canvas'); t.width = x1 - x0 + 9; t.height = y1 - y0 + 9;
  t.getContext('2d').drawImage(c, x0 - 4, y0 - 4, t.width, t.height, 0, 0, t.width, t.height);
  return t.toDataURL('image/png');
}

export const saveSignature = async (url) => { try { localStorage.setItem(KEY, await tidy(url)); return true; } catch (_) { return false; } };

/** Adds "use my saved signature" and "save this signature" just before `before`.
    `use(dataUrl)` puts the saved one to work; call `keep(dataUrl)` when a signature is applied. */
export function signatureSaver(before, use) {
  const box = document.createElement('div');
  box.className = 'sig-saver';
  box.style.cssText = 'margin:10px 0;font-size:13px';
  box.innerHTML = `<div data-saved style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px">
      <img alt="${T('Your saved signature', 'ลายเซ็นที่บันทึกไว้')}" style="height:40px;max-width:160px;object-fit:contain;background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:3px">
      <button type="button" data-use style="border:1px solid #1F5FBF;background:#1F5FBF;color:#fff;border-radius:8px;padding:7px 12px;font-weight:600">${T('Use saved signature', 'ใช้ลายเซ็นที่บันทึกไว้')}</button>
      <button type="button" data-forget style="border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:8px;padding:7px 12px">${T('Delete it', 'ลบ')}</button></div>
    <label style="display:flex;gap:8px;align-items:flex-start;cursor:pointer"><input type="checkbox" data-keep style="margin-top:3px">
      <span>${T('Save this signature in this browser for next time. Do not tick on a shared computer.', 'บันทึกลายเซ็นนี้ไว้ในเบราว์เซอร์นี้เพื่อใช้ครั้งต่อไป ไม่ควรเลือกบนเครื่องที่ใช้ร่วมกัน')}</span></label>`;
  before.parentNode.insertBefore(box, before);
  const row = box.querySelector('[data-saved]'), tick = box.querySelector('[data-keep]');
  const refresh = () => {
    const v = savedSignature(); row.style.display = v ? 'flex' : 'none';
    if (v) row.querySelector('img').src = v;
    tick.checked = false;
  };
  box.querySelector('[data-use]').addEventListener('click', () => { const v = savedSignature(); if (v) use(v); else refresh(); });
  box.querySelector('[data-forget]').addEventListener('click', () => { try { localStorage.removeItem(KEY); } catch (_) { /* private window */ } refresh(); });
  window.addEventListener('storage', (e) => { if (e.key === KEY) refresh(); });
  refresh();
  return {
    refresh,
    async keep(url) {
      if (!tick.checked || !url) return;
      try { localStorage.setItem(KEY, await tidy(url)); } catch (_) { /* storage full or private window */ }
      refresh();
    },
  };
}
