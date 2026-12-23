// The catalogue of tools, the person's saved tools and the tools used lately. All kept on this device.
export const TH = (document.documentElement.getAttribute('lang') || 'en') === 'th', T = (en, th) => (TH ? th : en);
const get = (k) => { try { const v = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(v) ? v : []; } catch (_) { return []; } };
const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* private window */ } };
export const slugOf = (url) => (String(url || '').match(/([a-z0-9-]+)\/(?:index\.html)?(?:[?#].*)?$/) || [])[1] || '';
export const favs = () => get('upmypdf_favs').filter((x) => typeof x === 'string');
export const setFav = (slug, on) => { const l = favs().filter((x) => x !== slug); if (on) l.push(slug); put('upmypdf_favs', l.slice(-24)); };
export const recents = () => get('upmypdf_recent').map((r) => slugOf(r && r.url)).filter(Boolean);
export const used = (slug, name) => { const url = location.pathname, l = get('upmypdf_recent').filter((r) => r && slugOf(r.url) !== slug); l.unshift({ name, url }); put('upmypdf_recent', l.slice(0, 8)); };
let list = null;
/** [{ s: slug, n: name, d: what it does, i: icon, g: group, u: address, k: key for passing a file }] */
export const tools = () => list || (list = fetch(`/assets/tools-${TH ? 'th' : 'en'}.json?v=1`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).catch((e) => { list = null; throw e; }));
export const icon = (n, cls = 'ic') => `<svg class="${cls}" aria-hidden="true"><use href="/assets/icons.svg?v=1#${n}"/></svg>`;
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
