// Recent files for the PDF Editor, kept in this browser only (IndexedDB, never uploaded).
// Where the browser can hand over a file handle (Chrome / Edge), only the handle is kept and
// the file is read again from disk; otherwise the latest version of the document itself is
// kept, so it can be reopened (and unsaved work recovered) after the tab was closed.
const DB = 'upmypdf-recent';
const MAX_ITEMS = 10;
const MAX_BYTES = 30 * 1024 * 1024; // a bigger document is listed only when it has a handle
const OFF_KEY = 'upmypdf-recent-off';

const open = () => new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore('files', { keyPath: 'id' });
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const tx = async (mode, fn) => {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction('files', mode); const s = t.objectStore('files');
    let out; Promise.resolve(fn(s)).then((v) => { out = v; });
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  });
};
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const recentEnabled = () => { try { return localStorage.getItem(OFF_KEY) !== '1'; } catch (_) { return true; } };
export const setRecentEnabled = (on) => { try { if (on) localStorage.removeItem(OFF_KEY); else localStorage.setItem(OFF_KEY, '1'); } catch (_) { /* private mode */ } };

export async function listRecent() {
  try {
    const all = await tx('readonly', (s) => req(s.getAll()));
    return (all || []).sort((a, b) => b.when - a.when);
  } catch (_) { return []; }
}
export async function getRecent(id) { try { return await tx('readonly', (s) => req(s.get(id))); } catch (_) { return null; } }
export async function removeRecent(id) { try { await tx('readwrite', (s) => req(s.delete(id))); } catch (_) { /* nothing to do */ } }
export async function clearRecent() { try { await tx('readwrite', (s) => req(s.clear())); } catch (_) { /* nothing to do */ } }

// Save (or update) one entry. bytes are kept only when there is no handle to read the file again.
export async function putRecent({ id, name, bytes, handle, thumb, pages, unsaved }) {
  if (!recentEnabled()) return;
  try {
    const keepBytes = !handle && bytes && bytes.length <= MAX_BYTES;
    if (!handle && !keepBytes) return;
    const item = { id, name, when: Date.now(), size: bytes ? bytes.length : 0, pages: pages || 0, thumb: thumb || '', handle: handle || null, bytes: keepBytes ? new Blob([bytes], { type: 'application/pdf' }) : null, unsaved: !!unsaved };
    try { await tx('readwrite', (s) => req(s.put(item))); } catch (err) {
      // a handle some browsers cannot store: keep the document itself instead
      if (!handle) throw err;
      if (bytes && bytes.length <= MAX_BYTES) await tx('readwrite', (s) => req(s.put({ ...item, handle: null, bytes: new Blob([bytes], { type: 'application/pdf' }) })));
    }
    const all = await listRecent();
    for (const old of all.slice(MAX_ITEMS)) await removeRecent(old.id);
  } catch (_) { /* storage full or not allowed: recent files are a convenience only */ }
}

// The same file opened again (same handle, or same name and size) reuses its entry.
export async function findRecentId(name, handle, size) {
  const all = await listRecent();
  for (const it of all) {
    try { if (handle && it.handle && await it.handle.isSameEntry(handle)) return it.id; } catch (_) { /* not comparable */ }
  }
  const same = all.find((it) => !it.handle && !handle && it.name === name && it.size === size);
  return same ? same.id : `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
