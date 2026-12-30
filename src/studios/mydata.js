// "Your data on this device": lists and clears everything upmypdf keeps in this browser.
// Stores: the shelf (upmypdf-shelf), PDF Studio recent files (upmypdf-recent), user fonts
// (upmypdf-fonts), the tool hand-off record (upmypdf / handoff), localStorage settings and
// the offline copy of the site (Cache Storage, made by sw.js).
import { shelfList, shelfRemove, shelfClear, shelfPin, shelfEnabled, setShelfEnabled, openInStudio, fmtBytes, onShelfChange } from '../shelf.js';

const $ = (s, r = document) => r.querySelector(s);
const app = $('#md-app');
const S = app ? JSON.parse(app.dataset.strings || '{}') : {};
const TH = (document.documentElement.lang || 'en').startsWith('th');
const when = (t) => (t ? new Date(t).toLocaleDateString(TH ? 'th-TH' : undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : S.none);

const openDb = (name) => new Promise((res) => {
  let created = false;
  const r = indexedDB.open(name);
  r.onupgradeneeded = () => { created = true; };
  r.onsuccess = () => { const db = r.result; if (created) { db.close(); indexedDB.deleteDatabase(name); res(null); } else res(db); };
  r.onerror = () => res(null);
  r.onblocked = () => res(null);
});
async function all(dbName, store) {
  const db = await openDb(dbName); if (!db || !db.objectStoreNames.contains(store)) { if (db) db.close(); return []; }
  return new Promise((res) => {
    const out = []; const c = db.transaction(store).objectStore(store).openCursor();
    c.onsuccess = () => { const cur = c.result; if (cur) { out.push({ key: cur.key, value: cur.value }); cur.continue(); } else { db.close(); res(out); } };
    c.onerror = () => { db.close(); res(out); };
  });
}
async function del(dbName, store, key) {
  const db = await openDb(dbName); if (!db) return;
  await new Promise((res) => { const t = db.transaction(store, 'readwrite'); t.objectStore(store).delete(key); t.oncomplete = res; t.onerror = res; });
  db.close();
}
const wipeDb = (name) => new Promise((res) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => res(); });
const sizeOf = (v) => (v instanceof Blob ? v.size : v && v.byteLength !== undefined ? v.byteLength : v && v.bytes instanceof Blob ? v.bytes.size : v && v.size ? v.size : 0);

function row(tbody, cells, actions) {
  const tr = document.createElement('tr');
  cells.forEach((c, i) => {
    const td = document.createElement('td');
    if (c instanceof Node) td.appendChild(c); else td.textContent = c;
    if (i === 1) td.className = 'st-muted';
    tr.appendChild(td);
  });
  const td = document.createElement('td'); td.style.cssText = 'text-align:right;white-space:nowrap';
  actions.forEach(([label, fn, danger]) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = `st-btn st-sm${danger ? ' st-danger' : ''}`; b.textContent = label;
    b.onclick = async () => { b.disabled = true; try { await fn(); } finally { refresh(); } };
    td.appendChild(b); td.appendChild(document.createTextNode(' '));
  });
  tr.appendChild(td); tbody.appendChild(tr);
}
function emptyRow(tbody) { const tr = document.createElement('tr'); const td = document.createElement('td'); td.colSpan = 4; td.className = 'st-muted'; td.textContent = S.empty; tr.appendChild(td); tbody.appendChild(tr); }
function nameCell(name, thumb) {
  const w = document.createElement('span'); w.style.cssText = 'display:inline-flex;gap:.55rem;align-items:center;min-width:0';
  if (thumb) { const i = document.createElement('img'); i.src = thumb; i.alt = ''; i.style.cssText = 'width:34px;height:34px;object-fit:contain;background:var(--surface);border-radius:4px;flex:none'; w.appendChild(i); }
  const s = document.createElement('span'); s.textContent = name; s.style.cssText = 'overflow-wrap:anywhere'; w.appendChild(s);
  return w;
}

const LS_LABELS = {
  'upmypdf-consent': ['Your cookie choice', 'ตัวเลือกคุกกี้ของคุณ'],
  'upmypdf-details': ['My details for filling in forms', 'ข้อมูลของฉันสำหรับกรอกแบบฟอร์ม'], 'upmypdf-signature': ['My saved signature', 'ลายเซ็นที่บันทึกไว้'], 'upmypdf-menu-open': ['PDF Editor menu', 'เมนูของโปรแกรมแก้ไข PDF'],
  upmypdf_presets: ['Tool presets', 'ค่าที่บันทึกของเครื่องมือ'], 'upmypdf-pipelines': ['Batch pipelines', 'ชุดขั้นตอนทำทีละหลายไฟล์'],
  upmypdf_recent: ['Recently used tools', 'เครื่องมือที่ใช้ล่าสุด'], upmypdf_theme: ['Light or dark look', 'ธีมสว่าง/มืด'],
  'upmypdf-stamp': ['Stamp settings', 'การตั้งค่าตราประทับ'], 'upmypdf-measure': ['Measuring scale', 'มาตราส่วนการวัด'],
  'upmypdf-author': ['Your name on comments', 'ชื่อของคุณในคอมเมนต์'], 'upmypdf-recent-off': ['Recent files switched off', 'ปิดไฟล์ล่าสุด'],
  'upmypdf-shelf-off': ['Shelf switched off', 'ปิดชั้นเก็บไฟล์'], upmypdf_ad_turn: ['Which house ad was shown last (this tab)', 'โฆษณาที่แสดงล่าสุด (แท็บนี้)'],
};
const KV_LABELS = {
  brand: ['Brand kit', 'ชุดแบรนด์'], design: ['Unfinished design', 'งานออกแบบที่ยังไม่เสร็จ'], 'wht-draft': ['Withholding tax certificate draft', 'ร่างหนังสือรับรองหัก ณ ที่จ่าย'], 'forms-draft': ['Office form draft', 'ร่างแบบฟอร์มสำนักงาน'], 'resume-draft': ['Resume draft', 'ร่างเรซูเม่'], 'docs-draft': ['Document draft (invoice, receipt…)', 'ร่างเอกสาร (ใบแจ้งหนี้ ใบเสร็จ…)'],
  'parcel-from': ['Sender on parcel labels', 'ผู้ส่งบนใบปะหน้าพัสดุ'], imgopt: ['Image Optimizer settings', 'การตั้งค่าย่อรูปสำหรับเว็บ'],
};
const kvLabel = (k) => { const l = KV_LABELS[k] || (/design|auto/i.test(k) ? KV_LABELS.design : 0); return /^handoff:/.test(k) ? (TH ? 'ไฟล์ที่รอเปิด' : 'Waiting to open') : l ? l[TH ? 1 : 0] : k; };
const weigh = (v) => { if (v instanceof Blob) return v.size; if (v && v.byteLength !== undefined) return v.byteLength; if (Array.isArray(v)) return v.reduce((n, x) => n + weigh(x), 0); if (v && typeof v === 'object') return Object.values(v).reduce((n, x) => n + weigh(x), 0); return String(v ?? '').length; };
const lsKeys = () => { const out = []; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^upmypdf/.test(k)) out.push(k); } } catch (_) { /* blocked */ } return out; };

async function refresh() {
  // shelf
  const shelf = await shelfList();
  const tb = $('#md-shelf'); tb.textContent = '';
  $('#md-shelfon').checked = shelfEnabled();
  $('#md-n-shelf').textContent = shelf.length ? `${shelf.length} · ${fmtBytes(shelf.reduce((n, i) => n + i.size, 0))}` : '';
  if (!shelf.length) emptyRow(tb);
  shelf.forEach((it) => {
    const acts = [];
    if (it.kind === 'pdf' || it.kind === 'image') acts.push([S.open, () => openInStudio(it.kind === 'pdf' ? 'pdf' : 'photo', it.id)]);
    acts.push([it.pinned ? S.unpin : S.pin, () => shelfPin(it.id, !it.pinned)]);
    acts.push([S.remove, () => shelfRemove(it.id), true]);
    row(tb, [nameCell(it.name + (it.pinned ? ' ★' : ''), it.thumb), fmtBytes(it.size), when(it.added)], acts);
  });
  // recent files
  const rec = await all('upmypdf-recent', 'files');
  const tr = $('#md-recent'); tr.textContent = '';
  $('#md-n-recent').textContent = rec.length ? String(rec.length) : '';
  if (!rec.length) emptyRow(tr);
  rec.sort((a, b) => (b.value.when || 0) - (a.value.when || 0)).forEach(({ key, value: v }) => {
    row(tr, [nameCell(v.name, v.thumb), v.bytes ? fmtBytes(v.bytes.size) : (TH ? 'ลิงก์ไปยังไฟล์' : 'link to the file'), when(v.when)], [[S.remove, () => del('upmypdf-recent', 'files', key), true]]);
  });
  // fonts
  const fonts = await all('upmypdf-fonts', 'fonts');
  const tf = $('#md-fonts'); tf.textContent = '';
  $('#md-n-fonts').textContent = fonts.length ? `${fonts.length} · ${fmtBytes(fonts.reduce((n, f) => n + sizeOf(f.value), 0))}` : '';
  if (!fonts.length) emptyRow(tf);
  fonts.forEach(({ key, value }) => row(tf, [String(key).replace(/\|/g, ' · '), fmtBytes(sizeOf(value)), S.none], [[S.remove, () => del('upmypdf-fonts', 'fonts', key), true]]));
  // settings, hand-off, offline copy
  const to = $('#md-other'); to.textContent = '';
  const keys = lsKeys();
  const hand = await all('upmypdf', 'handoff');
  const work = await all('upmypdf-studio', 'kv');
  let caches_ = [];
  try { caches_ = (await caches.keys()).filter((k) => /^(upmypdf|transformers-cache)/.test(k)); } catch (_) { /* no Cache Storage */ }
  $('#md-n-other').textContent = String(keys.length + hand.length + work.length + caches_.length || '');
  if (!keys.length && !hand.length && !work.length && !caches_.length) emptyRow(to);
  keys.forEach((k) => { let v = ''; try { v = localStorage.getItem(k) || ''; } catch (_) {} const lab = LS_LABELS[k]; row(to, [lab ? (TH ? lab[1] : lab[0]) : k, fmtBytes(new Blob([v]).size), S.none], [[S.remove, () => { try { localStorage.removeItem(k); } catch (_) {} }, true]]); });
  try { if (sessionStorage.getItem('upmypdf_ad_turn')) row(to, [TH ? LS_LABELS.upmypdf_ad_turn[1] : LS_LABELS.upmypdf_ad_turn[0], '1 B', S.none], [[S.remove, () => sessionStorage.removeItem('upmypdf_ad_turn'), true]]); } catch (_) {}
  hand.forEach(({ key, value }) => row(to, [`${TH ? 'ไฟล์ที่รอเปิด' : 'Waiting to open'}: ${(value && value.name) || key}`, fmtBytes(sizeOf(value && value.buf)), S.none], [[S.remove, () => del('upmypdf', 'handoff', key), true]]));
  work.forEach(({ key, value }) => row(to, [kvLabel(String(key)), fmtBytes(weigh(value)), when(value && value.at)], [[S.remove, () => del('upmypdf-studio', 'kv', key), true]]));
  for (const c of caches_) {
    let n = 0; try { n = (await (await caches.open(c)).keys()).length; } catch (_) {}
    row(to, [`${/^upmypdf-v/.test(c) ? (TH ? 'สำเนาออฟไลน์ของเว็บ (โค้ดและฟอนต์)' : 'Offline copy of the site (code and fonts)') : (TH ? 'โมเดลที่ดาวน์โหลดไว้ (ลบพื้นหลังหรือคำบรรยาย)' : 'Downloaded models (background remover or subtitles)')} · ${n}`, S.none, S.none], [[S.remove, () => caches.delete(c), true]]);
  }
  // usage
  try {
    const e = await navigator.storage.estimate();
    $('#md-usage').textContent = fmtBytes(e.usage || 0);
    $('#md-usagebar').style.width = `${Math.min(100, ((e.usage || 0) / Math.max(1, e.quota || 1)) * 100 * 20)}%`;
  } catch (_) { $('#md-usage').textContent = S.none; }
  try { $('#md-persist').checked = await navigator.storage.persisted(); } catch (_) { $('#md-persist').disabled = true; }
}

async function clearSection(key) {
  if (key === 'shelf') await shelfClear();
  if (key === 'recent') await wipeDb('upmypdf-recent');
  if (key === 'fonts') await wipeDb('upmypdf-fonts');
  if (key === 'other') {
    lsKeys().forEach((k) => { try { localStorage.removeItem(k); } catch (_) {} });
    try { sessionStorage.removeItem('upmypdf_ad_turn'); } catch (_) {}
    await wipeDb('upmypdf'); await wipeDb('upmypdf-studio');
    try { for (const c of await caches.keys()) if (/^(upmypdf|transformers-cache)/.test(c)) await caches.delete(c); } catch (_) {}
  }
}

export function initMyData() {
  if (!app) return;
  document.querySelectorAll('[data-clear]').forEach((b) => b.addEventListener('click', async () => { b.disabled = true; await clearSection(b.dataset.clear); b.disabled = false; refresh(); }));
  $('#md-clearall').onclick = async () => {
    if (!window.confirm(S.confirm)) return;
    await shelfClear().catch(() => {});
    await wipeDb('upmypdf-shelf');
    for (const k of ['recent', 'fonts', 'other']) await clearSection(k);
    refresh();
  };
  $('#md-shelfon').onchange = async (e) => { setShelfEnabled(e.target.checked); refresh(); };
  $('#md-persist').onchange = async (e) => {
    if (e.target.checked) { let ok = false; try { ok = await navigator.storage.persist(); } catch (_) {} e.target.checked = ok; }
    else refresh(); // the browser decides when to drop persistence; there is no API to give it back
  };
  onShelfChange(refresh);
  refresh();
}
initMyData();
