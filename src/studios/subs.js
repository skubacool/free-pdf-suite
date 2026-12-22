// Subtitle files: read SRT/VTT, write SRT/VTT/text, and split recognised speech into readable lines.
import { words } from './appkit.js';

const sec = (s) => { const m = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/.exec(s); return m ? (+(m[1] || 0)) * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0') / 1000 : 0; };
export function parseSubs(text) {
  const out = [];
  for (const block of text.replace(/^\uFEFF/, '').replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n'), i = lines.findIndex((l) => l.includes('-->')); if (i < 0) continue;
    const [a, b] = lines[i].split('-->'), t = lines.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').trim();
    if (t) out.push({ start: sec(a), end: sec(b), text: t });
  }
  return out.sort((x, y) => x.start - y.start);
}
export const stamp = (t, c = ',') => { const ms = Math.max(0, Math.round(t * 1000)), z = (n, l = 2) => String(n).padStart(l, '0'); return `${z(Math.floor(ms / 3600000))}:${z(Math.floor(ms / 60000) % 60)}:${z(Math.floor(ms / 1000) % 60)}${c}${z(ms % 1000, 3)}`; };
export const toSrt = (s) => s.map((x, i) => `${i + 1}\n${stamp(x.start)} --> ${stamp(x.end)}\n${x.text}\n`).join('\n');
export const toVtt = (s) => `WEBVTT\n\n${s.map((x) => `${stamp(x.start, '.')} --> ${stamp(x.end, '.')}\n${x.text}\n`).join('\n')}`;
export const toTxt = (s) => s.map((x) => x.text).join('\n');

/** Letters a reader sees: Thai vowels and tone marks above or below take no width. */
export const seen = (s) => s.replace(/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g, '').length;
/** Break long recognised pieces at word ends; each part gets time in proportion to its length. */
export function splitLong(segs, max = 42) {
  const out = [];
  for (const s of segs) {
    const text = s.text.replace(/\s+/g, ' ').trim(); if (!text) continue;
    if (seen(text) <= max) { out.push({ ...s, text }); continue; }
    const parts = []; let line = ''; const goal = seen(text) / Math.ceil(seen(text) / max);
    for (const w of words(text)) { if (line && (seen(line + w) > max || (seen(line) >= goal * 0.9 && /\s$/.test(line)))) { parts.push(line.trim()); line = w.trimStart(); } else line += w; }
    if (line.trim()) parts.push(line.trim());
    const total = parts.reduce((n, x) => n + seen(x), 0) || 1; let t = s.start;
    for (const x of parts) { const d = (s.end - s.start) * (seen(x) / total); out.push({ start: t, end: t + d, text: x }); t += d; }
  }
  return out;
}
/** Speech recognisers can repeat one phrase over silence or noise: keep the first two only. */
export function dropLoops(segs) {
  const out = [];
  for (const s of segs) { const n = out.length; if (n > 1 && out[n - 1].text === s.text && out[n - 2].text === s.text) continue; out.push(s); }
  return out;
}
