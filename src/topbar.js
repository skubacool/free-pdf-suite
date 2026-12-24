// On every page with the shared script: a search button that opens any tool (Ctrl+K or /), and "Save to my tools" on tool pages.
import { T, tools, favs, setFav, recents, used, slugOf, icon, esc } from './toolstore.js';
import { ranked } from './search.js';
let box = null, back = null;
const row = (t, tag) => `<a href="${t.u}" class="tb-row" role="option"><span class="tb-ic g-${t.g}">${icon(t.i)}</span><span><b>${esc(t.n)}</b><small>${esc(t.d)}</small></span>${tag ? `<em>${tag}</em>` : ''}</a>`;
export async function openSearch() {
  if (box) return; back = document.activeElement;
  box = document.createElement('dialog'); box.className = 'tb-dialog'; box.setAttribute('aria-label', T('Find a tool', 'ค้นหาเครื่องมือ'));
  box.innerHTML = `<div class="tb-top">${icon('search')}<input type="search" id="tb-q" autocomplete="off" aria-label="${T('What do you want to do?', 'อยากทำอะไร')}" placeholder="${T('What do you want to do?', 'อยากทำอะไร')}"><button type="button" class="tb-x" aria-label="${T('Close', 'ปิด')}">✕</button></div><div class="tb-list" role="listbox" aria-label="${T('Tools', 'เครื่องมือ')}"></div>`;
  document.body.append(box); const q = box.querySelector('input'), out = box.querySelector('.tb-list'); let all = [], at = 0;
  const mark = () => { const l = [...out.querySelectorAll('.tb-row')]; l.forEach((a, i) => { a.classList.toggle('on', i === at); a.setAttribute('aria-selected', i === at); }); if (l[at]) l[at].scrollIntoView({ block: 'nearest' }); };
  const show = () => { const v = q.value.trim(); at = 0; let h = ''; if (v) { const r = ranked(all.map((t) => ({ slug: t.s, title: t.n, body: t.d, t })), v); h = r.list.map((x) => row(x.t)).join('') || `<p>${T('Nothing found. Try other words, such as "join", "smaller" or "convert".', 'ไม่พบ ลองใช้คำอื่น เช่น "รวม" "ลดขนาด" หรือ "แปลง"')}</p>`; } else { const by = (s) => all.find((t) => t.s === s), f = favs(), mine = [...new Set([...f, ...recents()])].map(by).filter(Boolean).slice(0, 10), rest = ['compress-pdf', 'merge-pdf', 'pdf-to-word', 'sign-pdf', 'compress-image', 'jpg-to-pdf'].filter((s) => !mine.some((t) => t.s === s)).map(by).filter(Boolean); h = (mine.length ? `<h3>${T('Your tools', 'เครื่องมือของคุณ')}</h3>${mine.map((t) => row(t, f.includes(t.s) ? '★' : '')).join('')}` : '') + `<h3>${T('Popular', 'ยอดนิยม')}</h3>${rest.map((t) => row(t)).join('')}`; } out.innerHTML = h; mark(); };
  const shut = () => { if (!box) return; const b = box; box = null; b.remove(); if (back && back.focus) back.focus(); };
  q.addEventListener('input', show); box.addEventListener('keydown', (e) => { const n = out.querySelectorAll('.tb-row').length; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = n ? (at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n : 0; mark(); } else if (e.key === 'Enter' && e.target === q) { e.preventDefault(); const a = out.querySelector('.tb-row.on'); if (a) a.click(); } });
  box.addEventListener('close', shut); box.addEventListener('click', (e) => { if (e.target === box || e.target.closest('.tb-x')) shut(); }); if (box.showModal) box.showModal(); else box.setAttribute('open', ''); q.focus();
  try { all = await tools(); if (box) show(); } catch (_) { out.innerHTML = `<p>${T('The list could not be loaded. Check your connection.', 'โหลดรายการไม่ได้ กรุณาตรวจการเชื่อมต่อ')}</p>`; }
}
/** A star that saves a tool. */
export function star(slug, name, cls, text) {
  const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.dataset.star = slug;
  const draw = () => { const on = favs().includes(slug); b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', `${on ? T('Remove from my tools', 'นำออกจากเครื่องมือของฉัน') : T('Save to my tools', 'บันทึกเป็นเครื่องมือของฉัน')}: ${name}`); b.title = on ? T('Saved. Press to remove.', 'บันทึกแล้ว กดเพื่อนำออก') : T('Save to my tools', 'บันทึกเป็นเครื่องมือของฉัน'); b.innerHTML = `<span aria-hidden="true">${on ? '★' : '☆'}</span>${text ? `<span>${on ? T('Saved', 'บันทึกแล้ว') : T('Save to my tools', 'บันทึกเครื่องมือนี้')}</span>` : ''}`; };
  b.addEventListener('click', () => { setFav(slug, !favs().includes(slug)); document.querySelectorAll(`[data-star="${slug}"]`).forEach((x) => x.dispatchEvent(new Event('redraw'))); document.dispatchEvent(new Event('mytools')); }); b.addEventListener('redraw', draw); draw(); return b;
}
/** Ask the service worker to keep the small tools on this device, once per version, unless the person saves data. */
function keepOffline() {
  const K = 'upmypdf_offline', v = `6${T('en', 'th')}`, c = navigator.serviceWorker, n = navigator.connection; if (!c || (n && (n.saveData || /2g/.test(n.effectiveType || '')))) return;
  try { if ((localStorage.getItem(K) || '').includes(v)) return; } catch (_) { return; }
  setTimeout(() => c.ready.then((r) => { r.active.postMessage({ keep: T('en', 'th') }); localStorage.setItem(K, `${localStorage.getItem(K) || ''} ${v}`.slice(-12)); }).catch(() => {}), 4000);
}
export function initTopbar() {
  keepOffline();
  const host = document.querySelector('header .ml-auto') || document.querySelector('header > div'); if (!host || document.getElementById('tb-open')) return;
  const b = document.createElement('button'); b.type = 'button'; b.id = 'tb-open'; b.className = 'tb-open'; b.title = T('Find a tool (Ctrl+K)', 'ค้นหาเครื่องมือ (Ctrl+K)'); b.setAttribute('aria-label', T('Find a tool', 'ค้นหาเครื่องมือ')); b.innerHTML = `${icon('search')}<span>${T('Find a tool', 'ค้นหา')}</span>`; b.addEventListener('click', openSearch); host.insertBefore(b, host.firstChild);
  const home = !!document.getElementById('hm-main'), typing = () => { const a = document.activeElement || {}; return /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName || '') || a.isContentEditable; };
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k' && !typing()) { e.preventDefault(); openSearch(); } else if (e.key === '/' && !home && !typing() && !document.querySelector('dialog[open]')) { e.preventDefault(); openSearch(); } });
  const slug = slugOf(location.pathname), h1 = document.querySelector('main h1, h1'); if (home || !h1 || !document.body.dataset.defaultTool) return;
  const crumb = document.querySelector('nav[aria-label="Breadcrumb"]'), name = ((crumb && crumb.lastElementChild) || h1).textContent.trim();
  if (crumb) { const wrap = document.createElement('div'); wrap.className = 'tb-save'; wrap.innerHTML = `<span class="tb-safe">${icon('shield-check')}${T('Files never leave your device', 'ไฟล์ไม่ออกจากเครื่องของคุณ')}</span>`; wrap.prepend(star(slug, name, 'tb-star', true)); h1.insertAdjacentElement('afterend', wrap); }
  // remember the tool once a file is opened in it
  const once = (e) => { if (e.type === 'drop' || (e.target && e.target.type === 'file')) { used(slug, name); document.removeEventListener('change', once, true); document.removeEventListener('drop', once, true); } }; document.addEventListener('change', once, true); document.addEventListener('drop', once, true);
}
