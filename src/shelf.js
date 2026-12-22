// The shared file shelf: files opened or produced in any studio are kept in THIS browser
// (IndexedDB 'upmypdf-shelf'), so the PDF Studio, Photo Studio, Scanner and Batch pages can
// pass a file between them without picking it again. Nothing is uploaded. The person can see
// and clear everything on /my-data/, and switch the shelf off there.
const DB = 'upmypdf-shelf';
const STORE = 'files';
const OFF_KEY = 'upmypdf-shelf-off';
export const SHELF_MAX_ITEMS = 40;
export const SHELF_MAX_ITEM_BYTES = 60 * 1024 * 1024;
export const SHELF_MAX_TOTAL = 600 * 1024 * 1024;

let dbp = null;
const open = () => dbp || (dbp = new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => {
    const s = r.result.createObjectStore(STORE, { keyPath: 'id' });
    s.createIndex('updated', 'updated');
  };
  r.onsuccess = () => { const db = r.result; db.onversionchange = () => { db.close(); dbp = null; }; res(db); };
  r.onerror = () => { dbp = null; rej(r.error); };
  r.onblocked = () => { dbp = null; rej(new Error('Storage is busy in another tab')); };
}));
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const run = async (mode, fn) => {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode); const s = t.objectStore(STORE);
    let out; Promise.resolve(fn(s)).then((v) => { out = v; }, rej);
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('Storage aborted'));
  });
};

export const shelfEnabled = () => { try { return localStorage.getItem(OFF_KEY) !== '1'; } catch (_) { return true; } };
export const setShelfEnabled = (on) => { try { if (on) localStorage.removeItem(OFF_KEY); else localStorage.setItem(OFF_KEY, '1'); } catch (_) { /* private mode */ } };

const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const kindOf = (type, name) => {
  const t = (type || '').toLowerCase(), n = (name || '').toLowerCase();
  if (t === 'application/pdf' || n.endsWith('.pdf')) return 'pdf';
  if (t.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|tiff?|heic|heif|avif|svg)$/.test(n)) return 'image';
  if (n.endsWith('.upphoto')) return 'project';
  return 'other';
};

// A small JPEG data URL for lists. PDFs get one only when pdf.js is already on the page.
async function makeThumb(blob, kind) {
  try {
    let src = null;
    if (kind === 'image' && typeof createImageBitmap === 'function') src = await createImageBitmap(blob);
    else if (kind === 'pdf' && window.pdfjsLib) {
      const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
      const page = await doc.getPage(1);
      const vp = page.getViewport({ scale: 1 });
      const s = 96 / Math.max(vp.width, vp.height);
      const c = document.createElement('canvas');
      const v2 = page.getViewport({ scale: s });
      c.width = Math.ceil(v2.width); c.height = Math.ceil(v2.height);
      await page.render({ canvasContext: c.getContext('2d'), viewport: v2 }).promise;
      doc.destroy();
      return c.toDataURL('image/jpeg', 0.7);
    }
    if (!src) return '';
    const s = 96 / Math.max(src.width, src.height);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(src.width * s)); c.height = Math.max(1, Math.round(src.height * s));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(src, 0, 0, c.width, c.height);
    if (src.close) src.close();
    return c.toDataURL('image/jpeg', 0.7);
  } catch (_) { return ''; }
}

export async function shelfList() {
  try { return ((await run('readonly', (s) => req(s.getAll()))) || []).sort((a, b) => b.updated - a.updated); } catch (_) { return []; }
}
export async function shelfGet(id) { try { return await run('readonly', (s) => req(s.get(id))); } catch (_) { return null; } }
export async function shelfRemove(id) { await run('readwrite', (s) => req(s.delete(id))); notify(); }
export async function shelfClear() { await run('readwrite', (s) => req(s.clear())); notify(); }
export async function shelfUsage() {
  const all = await shelfList();
  return { count: all.length, bytes: all.reduce((n, it) => n + (it.size || 0), 0) };
}

// Drop the oldest unpinned items until the shelf is inside its limits.
async function trim() {
  const all = await shelfList();
  let total = all.reduce((n, it) => n + (it.size || 0), 0);
  let count = all.length;
  for (let i = all.length - 1; i >= 0 && (count > SHELF_MAX_ITEMS || total > SHELF_MAX_TOTAL); i--) {
    if (all[i].pinned) continue;
    await run('readwrite', (s) => req(s.delete(all[i].id)));
    total -= all[i].size || 0; count--;
  }
}

/** Put a file (or Blob + name) on the shelf. Returns its id, or '' when the shelf is off
 *  or the file is too big. The same name + size already on the shelf is updated in place. */
export async function shelfAdd(file, opts = {}) {
  if (!file || (!opts.force && !shelfEnabled())) return '';
  const name = opts.name || file.name || 'file';
  const type = file.type || opts.type || '';
  const size = file.size || 0;
  if (size > SHELF_MAX_ITEM_BYTES) return '';
  try {
    const kind = kindOf(type, name);
    const all = await shelfList();
    const same = opts.id ? all.find((it) => it.id === opts.id) : all.find((it) => it.name === name && it.size === size);
    const now = Date.now();
    const item = {
      id: same ? same.id : newId(),
      name, type, size, kind,
      blob: file instanceof Blob ? file : new Blob([file], { type }),
      thumb: opts.thumb || (same && same.size === size ? same.thumb : '') || await makeThumb(file, kind),
      source: opts.source || (same && same.source) || '',
      pinned: same ? !!same.pinned : !!opts.pinned,
      added: same ? same.added : now,
      updated: now,
    };
    await run('readwrite', (s) => req(s.put(item)));
    await trim();
    notify();
    return item.id;
  } catch (_) { return ''; }
}
export async function shelfPin(id, pinned) {
  const it = await shelfGet(id); if (!it) return;
  it.pinned = !!pinned; await run('readwrite', (s) => req(s.put(it))); notify();
}
export async function shelfFile(id) {
  const it = await shelfGet(id);
  return it ? new File([it.blob], it.name, { type: it.type || it.blob.type || '' }) : null;
}

// Ask the browser not to clear the shelf under storage pressure. Granted silently in most
// browsers for sites used often; harmless if refused.
export async function askPersist() {
  try { if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) return await navigator.storage.persist(); } catch (_) { /* optional */ }
  return false;
}

// Other tabs and pages hear about changes, so lists stay current.
let bc = null;
try { bc = new BroadcastChannel('upmypdf-shelf'); } catch (_) { /* old browser */ }
const listeners = new Set();
function notify() { listeners.forEach((f) => { try { f(); } catch (_) {} }); try { bc && bc.postMessage('changed'); } catch (_) {} }
if (bc) bc.onmessage = () => listeners.forEach((f) => { try { f(); } catch (_) {} });
export const onShelfChange = (f) => { listeners.add(f); return () => listeners.delete(f); };

// ---- opening a file in another studio ----
// Studio pages read ?shelf=<id> on load (see takeShelfParam). The id travels in the URL;
// the bytes never leave IndexedDB.
export const STUDIOS = {
  pdf: { url: 'pdf-editor/', label: 'PDF Studio', th: 'PDF Studio' },
  photo: { url: 'image-workspace/', label: 'Photo Studio', th: 'Photo Studio' },
  scan: { url: 'scan-to-pdf/', label: 'Document Scanner', th: 'สแกนเอกสาร' },
  batch: { url: 'batch/', label: 'Batch', th: 'ทำทีละหลายไฟล์' },
};
export function siteBase() {
  const a = document.querySelector('header a[href$="../"], header a.st-logo, header a[href="./"], header a[href="/"]');
  let base = a ? a.getAttribute('href') : '/';
  if (!base || base === '#') base = '/';
  if (!base.endsWith('/')) base += '/';
  if ((document.documentElement.getAttribute('lang') || 'en') !== 'en' && !base.endsWith('../')) base += '../';
  return base;
}
export async function openInStudio(studio, fileOrId, opts = {}) {
  const st = STUDIOS[studio]; if (!st) return;
  let id = typeof fileOrId === 'string' ? fileOrId : await shelfAdd(fileOrId, { ...opts, force: true });
  if (!id) throw new Error('This file could not be stored in the browser (too big or storage full).');
  const url = `${siteBase()}${st.url}?shelf=${encodeURIComponent(id)}`;
  if (opts.go) opts.go(url); else location.href = url;
}
/** On a studio page: returns the File named by ?shelf=, and removes the parameter. */
export async function takeShelfParam() {
  try {
    const u = new URL(location.href);
    const id = u.searchParams.get('shelf');
    if (!id) return null;
    u.searchParams.delete('shelf');
    history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
    return await shelfFile(id);
  } catch (_) { return null; }
}

export const fmtBytes = (n) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;

const api = { shelfAdd, shelfList, shelfGet, shelfFile, shelfRemove, shelfClear, shelfPin, shelfUsage, shelfEnabled, setShelfEnabled, openInStudio, takeShelfParam, onShelfChange, askPersist, kindOf, fmtBytes, STUDIOS };
if (typeof window !== 'undefined') window.upmypdfShelf = Object.assign(window.upmypdfShelf || {}, api);
export default api;
