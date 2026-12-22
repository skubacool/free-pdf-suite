// Brand kit: company name, contact line, colours, fonts and logos used by every studio.
// Kept in this browser; passed to colleagues as one .upbrand file.
import { T, $, h, btn, field, toast, fail, dropArea, download, safeName, getBrand, saveBrand, cleanBrand, DEFAULT_BRAND, fontSelect, loadFont, readData, imageFile, isImage, loadImg, dialog, appUrl } from './appkit.js';

const host = $('#app'); let b, timer;
const colors = h('div', { class: 'k-chips', id: 'b-colors' }), logos = h('div', { class: 'd-sizes', id: 'b-logos' }), card = h('div', { class: 'st-card k-stack', id: 'b-card' });
const name = h('input', { class: 'st-input', id: 'b-name', maxlength: 120, oninput: (e) => { b.name = e.target.value; keep(); } }), contact = h('input', { class: 'st-input', id: 'b-contact', maxlength: 300, oninput: (e) => { b.contact = e.target.value; keep(); } }), saved = h('span', { class: 'st-chip ok', id: 'b-saved', role: 'status', hidden: true }, T('Saved in this browser', 'บันทึกในเบราว์เซอร์นี้แล้ว'));
const fonts = h('div', { class: 'd-two' });
function keep() { saved.hidden = true; preview(); clearTimeout(timer); timer = setTimeout(() => saveBrand(b).then(() => { saved.hidden = false; }).catch(fail), 300); }
const lum = (c) => { const v = parseInt(c.slice(1), 16); return [v >> 16, (v >> 8) & 255, v & 255].map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }).reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0); };
const onWhite = (c) => 1.05 / (lum(c) + 0.05);
function preview() {
  const c = b.colors; Promise.all([loadFont(b.heading), loadFont(b.body)]).catch(fail);
  card.replaceChildren(...[h('div', { style: { height: '8px', background: c[0], borderRadius: '3px' } }), b.logos[0] ? h('img', { src: b.logos[0].src, alt: b.logos[0].name, style: { maxHeight: '56px', maxWidth: '180px' } }) : null,
    h('div', { style: { fontFamily: b.heading, fontWeight: 700, fontSize: '1.6rem', lineHeight: 1.25, color: c[0] } }, b.name || T('Company name', 'ชื่อบริษัท')), h('div', { style: { fontFamily: b.body } }, T('Body text looks like this: 0123456789', 'ข้อความทั่วไปจะเป็นแบบนี้: 0123456789')),
    h('div', { style: { fontFamily: b.body, fontSize: '.9rem', color: 'var(--ink-2)' } }, b.contact || T('Telephone · e-mail · website', 'โทรศัพท์ · อีเมล · เว็บไซต์')), h('div', { class: 'k-chips' }, c.map((x) => h('span', { style: { width: '34px', height: '20px', borderRadius: '3px', background: x, border: '1px solid var(--line)' } }))),
    onWhite(c[0]) < 4.5 ? h('p', { class: 'k-note', id: 'b-warn' }, T('The first colour is used for headings and is hard to read on white. A darker one works better.', 'สีแรกใช้กับหัวเรื่องและอ่านยากบนพื้นขาว ควรใช้สีเข้มกว่านี้')) : null].filter(Boolean));
}
function draw() {
  name.value = b.name; contact.value = b.contact;
  colors.replaceChildren(...b.colors.map((c, i) => h('span', { class: 'k-chips', style: { gap: '.1rem' } }, h('input', { type: 'color', class: 'k-sw', value: c, 'aria-label': T(`Colour ${i + 1}`, `สีที่ ${i + 1}`), oninput: (e) => { b.colors[i] = e.target.value; keep(); } }), b.colors.length > 1 && btn('×', () => { b.colors.splice(i, 1); draw(); keep(); }, 'st-sm', { 'aria-label': T(`Remove colour ${i + 1}`, `ลบสีที่ ${i + 1}`) }))), b.colors.length < 12 ? btn('+', () => { b.colors.push('#4F5B6B'); draw(); keep(); }, 'st-sm', { id: 'b-addcolor', 'aria-label': T('Add a colour', 'เพิ่มสี') }) : '');
  fonts.replaceChildren(field(T('Headings', 'หัวเรื่อง'), fontSelect(b.heading, (v) => { b.heading = v; keep(); }, { id: 'b-heading' })), field(T('Body text', 'ข้อความ'), fontSelect(b.body, (v) => { b.body = v; keep(); }, { id: 'b-body' })));
  logos.replaceChildren(...b.logos.map((l, i) => h('div', { class: 'v-item' }, h('img', { src: l.src, alt: l.name, style: { width: '100%', height: '5rem', objectFit: 'contain' } }), h('small', {}, l.name), h('div', { class: 'k-row' }, i > 0 && btn(T('Use first', 'ใช้เป็นหลัก'), () => { b.logos.unshift(...b.logos.splice(i, 1)); draw(); keep(); }, 'st-sm'), btn(T('Remove', 'ลบ'), () => { b.logos.splice(i, 1); draw(); keep(); }, 'st-sm st-danger')))));
  preview();
}
/** Main colours of a logo, so the palette can start from it. */
function coloursOf(im) {
  const c = h('canvas', { width: 80, height: 80 }), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, 80, 80); const p = g.getImageData(0, 0, 80, 80).data, m = new Map();
  for (let i = 0; i < p.length; i += 4) { if (p[i + 3] < 200) continue; const mx = Math.max(p[i], p[i + 1], p[i + 2]), mn = Math.min(p[i], p[i + 1], p[i + 2]); if (mn > 225 || (mx - mn < 24 && mx > 70)) continue; const k = `${p[i] >> 4},${p[i + 1] >> 4},${p[i + 2] >> 4}`, e = m.get(k) || [0, 0, 0, 0]; e[0] += p[i]; e[1] += p[i + 1]; e[2] += p[i + 2]; e[3]++; m.set(k, e); }
  const out = [];
  for (const e of [...m.values()].sort((a, z) => z[3] - a[3])) { const q = e.slice(0, 3).map((v) => Math.round(v / e[3])); if (e[3] > 25 && out.every((o) => Math.abs(o[0] - q[0]) + Math.abs(o[1] - q[1]) + Math.abs(o[2] - q[2]) > 90)) out.push(q); if (out.length === 4) break; }
  return out.map((q) => `#${q.map((v) => v.toString(16).padStart(2, '0')).join('')}`);
}
async function files(list) {
  for (const f of list) {
    try {
      if (/\.upbrand$|\.json$/i.test(f.name)) { await bring(f); continue; }
      if (!isImage(f)) throw new Error(T('Add a logo picture (PNG, SVG, JPG).', 'เพิ่มได้เฉพาะรูปโลโก้ (PNG, SVG, JPG)'));
      if (b.logos.length >= 12) throw new Error(T('Up to 12 logos.', 'ใส่ได้ไม่เกิน 12 โลโก้'));
      const svg = /\.svg$/i.test(f.name) || f.type === 'image/svg+xml'; let src = await readData(svg ? new Blob([f], { type: 'image/svg+xml' }) : await imageFile(f)); const im = await loadImg(src), big = Math.max(im.naturalWidth, im.naturalHeight);
      if (!svg && (big > 1600 || !/^data:image\/(png|jpeg|webp)/.test(src))) { const k = Math.min(1, 1600 / big), c = h('canvas', { width: Math.round(im.naturalWidth * k), height: Math.round(im.naturalHeight * k) }); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); src = c.toDataURL('image/png'); }
      const fresh = !b.logos.length && b.colors.join() === DEFAULT_BRAND.colors.join(); b.logos.push({ name: f.name.replace(/\.[^.]+$/, '').slice(0, 80), src });
      const found = fresh ? coloursOf(im) : [];
      if (found.length) { found.sort((x, y) => lum(x) - lum(y)); b.colors = [...found, ...DEFAULT_BRAND.colors.slice(found.length)].slice(0, 5); toast(T('Colours taken from the logo. Change them if you like.', 'ใช้สีจากโลโก้ให้แล้ว เปลี่ยนได้ตามต้องการ')); }
      draw(); keep();
    } catch (e) { fail(e); }
  }
}
async function bring(f) {
  let j; try { j = JSON.parse(await f.text()); } catch (_) { j = null; }
  if (!j || j.app !== 'upmypdf-brand') throw new Error(T('This is not a brand kit file.', 'ไฟล์นี้ไม่ใช่ไฟล์ชุดแบรนด์'));
  if ((b.name || b.logos.length) && !(await dialog(T('Replace your brand kit?', 'แทนที่ชุดแบรนด์เดิมหรือไม่'), h('p', {}, T('The kit in this browser will be replaced by the one in the file.', 'ชุดแบรนด์ในเบราว์เซอร์นี้จะถูกแทนที่ด้วยชุดในไฟล์')), [['ok', T('Replace', 'แทนที่')]]))) return;
  b = cleanBrand(j.brand); draw(); keep(); toast(T('Brand kit loaded', 'โหลดชุดแบรนด์แล้ว'));
}
const imp = h('input', { type: 'file', id: 'b-import', accept: '.upbrand,.json', hidden: true, onchange: (e) => { const f = [...e.target.files]; e.target.value = ''; files(f); } });
(async () => {
  b = await getBrand();
  host.append(h('div', { class: 'k-cols' },
    h('div', { class: 'k-stack' },
      h('div', { class: 'st-card st-edge k-stack' }, field(T('Company name', 'ชื่อบริษัท'), name), field(T('Contact line', 'บรรทัดติดต่อ'), contact), h('strong', { class: 'k-h' }, T('Colours', 'สี')), colors, h('p', { class: 'k-note' }, T('The first colour is the main one. The fourth is the accent.', 'สีแรกเป็นสีหลัก สีที่สี่เป็นสีเน้น')), h('strong', { class: 'k-h' }, T('Fonts', 'ฟอนต์')), fonts),
      h('div', { class: 'st-card k-stack' }, h('strong', { class: 'k-h' }, T('Logos', 'โลโก้')), dropArea(T('Drop a logo here, or click to choose', 'ลากโลโก้มาวางที่นี่ หรือคลิกเพื่อเลือก'), T('PNG with a clear background or SVG works best', 'แนะนำ PNG พื้นใส หรือ SVG'), 'image/*,.svg', true, files), logos)),
    h('div', { class: 'k-stack' }, h('strong', { class: 'k-h' }, T('How it looks', 'ตัวอย่าง')), card, h('div', { class: 'st-card k-stack' }, h('strong', { class: 'k-h' }, T('Share with colleagues', 'ส่งต่อให้เพื่อนร่วมงาน')), h('p', { class: 'k-note' }, T('Save the kit as a file, send it, and colleagues open it here. Everyone then uses the same logo, colours and fonts.', 'บันทึกชุดแบรนด์เป็นไฟล์แล้วส่งให้เพื่อนร่วมงานเปิดที่หน้านี้ ทุกคนจะใช้โลโก้ สี และฟอนต์เดียวกัน')),
      h('div', { class: 'k-row' }, btn(T('Save as a file', 'บันทึกเป็นไฟล์'), () => { const f = new File([JSON.stringify({ app: 'upmypdf-brand', brand: cleanBrand(b) })], `${safeName(b.name || 'brand')}.upbrand`, { type: 'application/json' }); window.__result = f; download(f, f.name); }, 'st-primary', { id: 'b-export' }), btn(T('Open a kit file', 'เปิดไฟล์ชุดแบรนด์'), () => imp.click()), imp)),
      h('div', { class: 'k-row' }, saved, h('a', { class: 'st-btn', href: appUrl('design-studio') }, T('Go to Design Studio', 'ไปที่ Design Studio'))))));
  draw(); window.__brand = () => b; host.dataset.ready = '1';
})().catch(fail);
