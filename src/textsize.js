// "Larger text" button in the header. The choice is remembered on this device.
const TH = (document.documentElement.getAttribute('lang') || 'en') === 'th', KEY = 'upmypdf_textsize', SIZES = [100, 115, 130];
let at = 0; try { at = Math.max(0, SIZES.indexOf(+localStorage.getItem(KEY))); } catch (_) { /* private window */ }
const apply = () => { document.documentElement.style.fontSize = at ? `${SIZES[at]}%` : ''; };
apply(); // at once, so the page does not jump
export function initTextSize() {
  const host = document.querySelector('header .ml-auto') || document.querySelector('header > div'); if (!host || document.getElementById('ui-text-size')) return;
  const b = document.createElement('button'), label = () => { const s = TH ? `ขนาดตัวอักษร ${SIZES[at]}% กดเพื่อเปลี่ยน` : `Text size ${SIZES[at]}%. Press to change.`; b.title = s; b.setAttribute('aria-label', s); };
  b.type = 'button'; b.id = 'ui-text-size'; b.className = 'btn border border-slate-200 rounded-full hover:bg-slate-100 text-slate-700'; b.style.cssText = 'width:2.25rem;height:2.25rem;display:inline-flex;align-items:center;justify-content:center;font-size:1rem;font-weight:700;line-height:1;flex:none;'; b.innerHTML = TH ? 'ก<sup style="font-size:.7em">+</sup>' : 'A<sup style="font-size:.7em">+</sup>';
  b.addEventListener('click', () => { at = (at + 1) % SIZES.length; try { localStorage.setItem(KEY, String(SIZES[at])); } catch (_) { /* private window */ } apply(); label(); }); label(); host.insertBefore(b, host.firstChild);
}
