// Text recognition (Tesseract): every file it needs comes from this site. Full addresses, because it runs in a blob worker.
const at = (p) => `${location.origin}/assets/vendor/${p}`;
export const TESS = {
  workerPath: at('npm/tesseract.js@5.1.1/dist/worker.min.js'),
  corePath: at('npm/tesseract.js-core@5.1.1'),
  langPath: at('tessdata'),
};

// Every language offered must have its data in assets/vendor/tessdata (tools/vendor_libs.py): tests/test_selfhost.py checks.
export const MORE_LANGS = [
  ['chi_sim', 'Chinese, simplified (简体中文)', 'จีนตัวย่อ (简体中文)'], ['chi_tra', 'Chinese, traditional (繁體中文)', 'จีนตัวเต็ม (繁體中文)'],
  ['jpn', 'Japanese (日本語)', 'ญี่ปุ่น (日本語)'], ['kor', 'Korean (한국어)', 'เกาหลี (한국어)'], ['vie', 'Vietnamese (Tiếng Việt)', 'เวียดนาม (Tiếng Việt)'],
  ['ind', 'Indonesian (Bahasa Indonesia)', 'อินโดนีเซีย (Bahasa Indonesia)'], ['spa', 'Spanish (Español)', 'สเปน (Español)'], ['fra', 'French (Français)', 'ฝรั่งเศส (Français)'],
  ['deu', 'German (Deutsch)', 'เยอรมัน (Deutsch)'], ['por', 'Portuguese (Português)', 'โปรตุเกส (Português)'],
];
const th = () => (document.documentElement.lang || '').startsWith('th');
/** [[value, words]] for menus made by scripts. */
export const moreLangs = () => MORE_LANGS.map(([v, en, t]) => [v, th() ? t : en]);
/** Puts the rest of the languages into a menu written in the page. */
export function fillLangs(select) {
  if (!select) return;
  moreLangs().forEach(([v, words]) => {
    let o = [...select.options].find((x) => x.value === v);
    if (!o) { o = document.createElement('option'); o.value = v; }
    o.textContent = words; select.appendChild(o);
  });
}
