// "Share" on phones and tablets: hands the finished file to the phone's own share sheet (LINE, email, Drive…).
// Nothing goes through this site. Shown only where the browser says it can share this very file.
const TH = () => (document.documentElement.lang || '').startsWith('th');
const T = (en, th) => (TH() ? th : en);
const asFile = (blob, name) => new File([blob], name, { type: blob.type || 'application/octet-stream' });
export function canShare(blob, name) {
  try { return matchMedia('(pointer: coarse)').matches && !!navigator.canShare && navigator.canShare({ files: [asFile(blob, name)] }); } catch (_) { return false; }
}
export async function share(blob, name) {
  try { await navigator.share({ files: [asFile(blob, name)] }); return true; } catch (e) {
    if (e && e.name !== 'AbortError') alert(T('This phone could not share the file. Download it, then send it from your files.', 'มือถือเครื่องนี้แชร์ไฟล์ไม่ได้ กรุณาดาวน์โหลด แล้วส่งจากแอปไฟล์'));
    return false;
  }
}
/** A share button for a finished file, or null where sharing is not possible. */
export function shareButton(blob, name, cls = '') {
  if (!canShare(blob, name)) return null;
  const b = document.createElement('button'); b.type = 'button'; b.className = `up-share ${cls}`.trim();
  b.textContent = T('Share', 'แชร์'); b.setAttribute('aria-label', T(`Share ${name}`, `แชร์ ${name}`));
  b.addEventListener('click', () => share(blob, name)); return b;
}
let bar = null, timer = 0;
/** After a download in a studio: a small bar at the bottom that offers to share the same file. */
export function offerShare(blob, name) {
  const b = shareButton(blob, name); if (!b) return;
  if (bar) bar.remove(); clearTimeout(timer);
  bar = document.createElement('div'); bar.id = 'up-sharebar'; bar.setAttribute('role', 'status');
  bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:9999;display:flex;gap:10px;align-items:center;background:#fff;color:#12233F;border:1px solid #C9D2DE;border-top:3px solid #1F5FBF;border-radius:12px;padding:10px 12px;box-shadow:0 8px 24px rgba(18,35,63,.18);font-size:15px';
  const s = document.createElement('span'); s.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'; s.textContent = T('File saved. Send it to someone?', 'บันทึกไฟล์แล้ว ส่งต่อเลยไหม');
  b.style.cssText = 'min-height:44px;padding:0 18px;border:0;border-radius:10px;background:#1F5FBF;color:#fff;font:inherit;font-weight:700';
  const x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', T('Close', 'ปิด')); x.style.cssText = 'min-width:44px;min-height:44px;border:0;background:none;color:#4F5B6B;font:inherit';
  const close = () => { if (bar) bar.remove(); bar = null; clearTimeout(timer); }; x.addEventListener('click', close); b.addEventListener('click', close);
  bar.append(s, b, x); document.body.append(bar);
  const ck = document.getElementById('ck'), r = ck && ck.getBoundingClientRect(); if (r && r.height) bar.style.bottom = `${Math.round(innerHeight - r.top + 8)}px`; // above the cookie question
  timer = setTimeout(close, 15000);
}
