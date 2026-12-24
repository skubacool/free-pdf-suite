// Details a person writes on many forms (name, position, phone ...), kept in this browser only and offered while typing.
import { T, TH } from '../toolstore.js';

const KEY = 'upmypdf-details'; // listed and removable on the My data page
// the order matters: "company name" is a company, "e-mail address" is an e-mail
const FIELDS = [
  ['email', T('E-mail', 'อีเมล'), /e-?mail|อีเมล/i, 'email'],
  ['company', T('Company', 'บริษัท / หน่วยงาน'), /company|organi[sz]ation|บริษัท|หน่วยงาน/i, 'organization'],
  ['department', T('Department', 'แผนก / ฝ่าย'), /department|division|แผนก|ฝ่าย|สังกัด/i, 'off'],
  ['position', T('Position', 'ตำแหน่ง'), /position|job title|ตำแหน่ง/i, 'organization-title'],
  ['address', T('Address', 'ที่อยู่'), /address|ที่อยู่/i, 'street-address'],
  ['phone', T('Phone', 'โทรศัพท์'), /phone|mobile|\btel\b|โทร|มือถือ/i, 'tel'],
  ['date', '', /\bdate\b|วันที่/i, ''],
  ['name', T('Full name', 'ชื่อ-นามสกุล'), /\bname\b|ชื่อ|นามสกุล|ลงนาม/i, 'name'],
];
const ORDER = ['name', 'position', 'department', 'company', 'phone', 'email', 'address'];
const field = (k) => FIELDS.find((f) => f[0] === k);

const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } };
const today = () => new Date().toLocaleDateString(TH ? 'th-TH' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** [{ key, label, value }]: what is saved, with the one that fits the words in front of the line first. */
export function detailsFor(label) {
  const v = read(); const words = String(label || '').replace(/ํา/g, 'ำ');
  const hit = words && FIELDS.find((f) => f[2].test(words));
  const list = ORDER.filter((k) => typeof v[k] === 'string' && v[k].trim()).map((k) => ({ key: k, label: field(k)[1], value: v[k].trim() }));
  list.push({ key: 'date', label: T('Today', 'วันนี้'), value: today() });
  list.forEach((d) => { d.fits = !!hit && hit[0] === d.key; });
  return list.sort((a, b) => b.fits - a.fits);
}

let box = null;
export function openDetails(done) {
  if (!box) {
    box = document.createElement('div'); box.id = 'pe-mydetails'; box.className = 'pe-modal'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', T('My details', 'ข้อมูลของฉัน'));
    box.innerHTML = `<form class="pe-modalcard pe-mecard"><h2>${T('My details', 'ข้อมูลของฉัน')}</h2>
      <p class="pe-small">${T('Fill these in once, then add them to any form with one click. They are kept only in this browser. Do not save them on a shared computer.', 'กรอกครั้งเดียว แล้วใส่ลงแบบฟอร์มได้ในคลิกเดียว เก็บไว้ในเบราว์เซอร์นี้เท่านั้น ไม่ควรบันทึกบนเครื่องที่ใช้ร่วมกัน')}</p>
      ${ORDER.map((k) => `<label><span>${field(k)[1]}</span>${k === 'address' ? '<textarea rows="2"' : `<input type="${k === 'email' ? 'email' : k === 'phone' ? 'tel' : 'text'}"`} name="${k}" maxlength="300" autocomplete="${field(k)[3]}">${k === 'address' ? '</textarea>' : ''}</label>`).join('')}
      <div class="pe-signrow end"><button type="button" class="pe-btn ghost sm" data-me="clear">${T('Clear all', 'ล้างทั้งหมด')}</button><span style="flex:1"></span><button type="button" class="pe-btn ghost sm" data-me="cancel">${T('Cancel', 'ยกเลิก')}</button><button type="submit" class="pe-btn primary sm">${T('Save', 'บันทึก')}</button></div></form>`;
    document.body.appendChild(box);
    const f = box.querySelector('form'); const shut = () => { box.classList.remove('show'); if (box.done) box.done(); };
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(); } });
    box.addEventListener('pointerdown', (e) => { if (e.target === box) shut(); });
    box.querySelector('[data-me=cancel]').addEventListener('click', shut);
    box.querySelector('[data-me=clear]').addEventListener('click', () => { try { localStorage.removeItem(KEY); } catch (_) { /* private window */ } f.querySelectorAll('input,textarea').forEach((i) => { i.value = ''; }); });
    f.addEventListener('submit', (e) => {
      e.preventDefault(); const v = {}; ORDER.forEach((k) => { const t = f.elements[k].value.trim(); if (t) v[k] = t; });
      try { if (Object.keys(v).length) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch (_) { /* private window */ }
      shut();
    });
  }
  const f = box.querySelector('form'), v = read(); ORDER.forEach((k) => { f.elements[k].value = v[k] || ''; });
  box.done = done; box.classList.add('show'); f.elements.name.focus();
}
