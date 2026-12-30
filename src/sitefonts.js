// The fonts every tool offers. All of them are hosted on this site (free licences, see
// fonts/LICENSE.txt and fonts/g/LICENSES.txt), so text looks the same on every computer and
// phone, whatever is installed there. Works in pages and in workers.
const G = (id, label, o = {}) => ({ id, label, thai: true, r: `g/${id}_400Regular.ttf`, b: o.one ? `g/${id}_400Regular.ttf` : `g/${id}_700Bold.ttf`, ...o });
const N = (id, label, ext = 'ttf') => ({ id, label, thai: true, group: 'gov', r: `${id}.${ext}`, b: `${id}-Bold.${ext}` });
const E = (id, label) => G(id, label, { thai: false, group: 'latin' });
export const SITE_FONTS = [
  G('Kanit', 'Kanit'), G('Prompt', 'Prompt'), G('Sarabun', 'Sarabun'), G('IBMPlexSansThai', 'IBM Plex Sans Thai'), G('NotoSansThai', 'Noto Sans Thai'), G('Mitr', 'Mitr'), G('Athiti', 'Athiti'), G('BaiJamjuree', 'Bai Jamjuree'),
  G('K2D', 'K2D'), G('Krub', 'Krub'), G('Niramit', 'Niramit'), G('Anuphan', 'Anuphan'), G('ChakraPetch', 'Chakra Petch'), G('KoHo', 'KoHo'), G('Kodchasan', 'Kodchasan'), G('Thasadith', 'Thasadith'), G('Fahkwang', 'Fahkwang'),
  G('IBMPlexSansThaiLooped', 'IBM Plex Sans Thai Looped'), G('NotoSansThaiLooped', 'Noto Sans Thai Looped'), G('NotoSerifThai', 'Noto Serif Thai'), G('Pridi', 'Pridi'), G('Taviraj', 'Taviraj'), G('Trirong', 'Trirong'), G('Maitree', 'Maitree'),
  G('Mali', 'Mali'), G('Itim', 'Itim', { one: true }), G('Sriracha', 'Sriracha', { one: true }), G('Pattaya', 'Pattaya', { one: true }), G('Chonburi', 'Chonburi', { one: true }), G('Charm', 'Charm'), G('Charmonman', 'Charmonman'), G('Srisakdi', 'Srisakdi'),
  N('THSarabunNew', 'TH Sarabun New'), N('THSarabunPSK', 'TH Sarabun PSK'), N('THSarabunIT9', 'TH SarabunIT๙'), N('THNiramitAS', 'TH Niramit AS'), N('THNiramitIT9', 'TH NiramitIT๙'), N('THKrub', 'TH Krub'), N('THKoHo', 'TH KoHo'), N('THK2DJuly8', 'TH K2D July8'),
  N('THKodchasal', 'TH Kodchasal'), N('THMaliGrade6', 'TH Mali Grade 6'), N('THChakraPetch', 'TH Chakra Petch'), N('THBaijam', 'TH Baijam'), N('THFahkwang', 'TH Fahkwang'), N('CSChatThai', 'CS ChatThai', 'otf'), N('CSChatThaiUI', 'CS ChatThai UI', 'otf'),
  E('Inter', 'Inter'), E('Roboto', 'Roboto'), E('RobotoCondensed', 'Roboto Condensed'), E('OpenSans', 'Open Sans'), E('NotoSans', 'Noto Sans'), E('Montserrat', 'Montserrat'), E('Poppins', 'Poppins'), E('Lato', 'Lato'), E('Nunito', 'Nunito'), E('Raleway', 'Raleway'),
  E('Rubik', 'Rubik'), E('WorkSans', 'Work Sans'), E('SourceSans3', 'Source Sans 3'), E('PTSans', 'PT Sans'), E('Oswald', 'Oswald'), E('PlayfairDisplay', 'Playfair Display'), E('Lora', 'Lora'),
  // Same letter widths as the usual office fonts, for files that name those fonts (PowerPoint to PDF). Not in any menu.
  ...['Carlito', 'Arimo', 'Tinos'].map((id) => G(id, id, { thai: false, group: 'match' })),
];
export const THAI_RANGE = 'U+0E00-0E7F';
export const THAI_FALLBACK = 'Sarabun'; // Thai typed in an English font is always drawn in this one
export const siteFont = (id) => SITE_FONTS.find((f) => f.id === id || f.label === id) || null;

let root = null;
const base = () => {
  if (root) return root;
  if (typeof document === 'undefined') return (root = `${self.location.origin}/fonts/`);
  const a = document.querySelector('script[src*="app.js"]'); // a preview may serve the site from a sub-folder
  return (root = a ? new URL('fonts/', a.src).href : `${location.origin}/fonts/`);
};
const cache = {};
/** The font file as an ArrayBuffer. A stalled or broken download is tried once more. */
export function siteFontBytes(id, bold) {
  const f = siteFont(id) || SITE_FONTS[0], file = bold ? f.b : f.r;
  const get = async (left) => {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 45000);
    try {
      const r = await fetch(base() + file, { signal: c.signal });
      if (!r.ok) throw new Error(String(r.status));
      return await r.arrayBuffer();
    } catch (e) {
      if (left) return get(left - 1);
      throw new Error(`The font ${f.label} could not be downloaded. Check the connection and try again.`);
    } finally { clearTimeout(t); }
  };
  return cache[file] || (cache[file] = get(1).catch((e) => { delete cache[file]; throw e; }));
}
const faces = {};
/** Make a hosted font usable for drawing under a family name (its id unless given). */
export function loadSiteFont(id, family) {
  if (family !== undefined && typeof family !== 'string') throw new TypeError('loadSiteFont: the second value is a family name'); // list.map(loadSiteFont) passes an index
  const f = siteFont(id) || SITE_FONTS[0], name = family || f.id, set = typeof document !== 'undefined' ? document.fonts : self.fonts;
  const add = async (from, bold, extra) => { const face = new FontFace(name, (await siteFontBytes(from, bold)).slice(0), { weight: bold ? '700' : '400', ...extra }); await face.load(); return face; };
  return faces[name] || (faces[name] = (async () => {
    const list = await Promise.all([add(f.id, false), add(f.id, true), ...(f.thai ? [] : [add(THAI_FALLBACK, false, { unicodeRange: THAI_RANGE }), add(THAI_FALLBACK, true, { unicodeRange: THAI_RANGE })])]);
    list.forEach((x) => set.add(x)); return name;
  })().catch((e) => { delete faces[name]; throw e; }));
}
/** <optgroup> list for a <select>. value: 'id' or 'label'. */
export function fontOptions(th, value = 'id') {
  const groups = [['', th ? 'ไทยและอังกฤษ' : 'Thai and English'], ['gov', th ? 'ฟอนต์ราชการและสำนักงาน' : 'Thai government and office'], ['latin', th ? 'อังกฤษ (ตัวไทยใช้ Sarabun)' : 'English (Thai letters use Sarabun)']];
  return groups.map(([k, label]) => {
    const g = document.createElement('optgroup'); g.label = label;
    SITE_FONTS.filter((f) => (f.group || '') === k).forEach((f) => { const o = document.createElement('option'); o.value = f[value]; o.textContent = f.label; g.append(o); });
    return g;
  });
}
