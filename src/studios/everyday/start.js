import { takeSent } from '../appkit.js';
/** Puts the page's tool into #app. */
export function start(apps) {
  const app = document.getElementById('app'), build = app && apps[app.dataset.app]; if (!build) return;
  app.append(...build().flat().filter(Boolean)); app.dataset.ready = '1';
  // files sent from the home page go straight into the tool's own file box
  takeSent(app.dataset.app).then((s) => { const i = s && app.querySelector('input[type=file]'); if (!i) return; const d = new DataTransfer(); [s.file, ...s.more].slice(0, i.multiple ? 50 : 1).forEach((f) => d.items.add(f)); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); }).catch(() => {});
  // "Recently used" on the home page: remember this tool once it has really been used.
  app.addEventListener('input', () => {
    try { const K = 'upmypdf_recent', l = JSON.parse(localStorage.getItem(K) || '[]').filter((r) => r && r.url !== location.pathname); l.unshift({ name: app.dataset.name, url: location.pathname }); localStorage.setItem(K, JSON.stringify(l.slice(0, 6))); } catch (_) { /* private window */ }
  }, { once: true });
}
