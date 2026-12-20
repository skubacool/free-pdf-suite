// Fill-in forms inside the PDF Editor: the PDF's own form fields (text boxes, check boxes,
// radio buttons, lists) become real inputs on the page. Each change is written into the
// file's form (AcroForm) with a fresh appearance, so every PDF reader shows the same value.
// Thai (and any non-Latin) answers get their appearance drawn with a hosted Thai font.
import { siteBase } from '../shelf.js';

const THAI_FONT = 'fonts/g/Sarabun_400Regular.ttf';
const needsUnicode = (s) => /[^\u0000-\u00FF]/.test(s || '');

export function makeForms({ st, commit, PL, toast }) {
  const cache = new Map(); // page number -> widgets (for the current bytes)
  let cacheFor = null;
  let fontBytes = null;

  async function widgets(pg, n) {
    if (cacheFor !== st.bytes) { cache.clear(); cacheFor = st.bytes; }
    if (cache.has(n)) return cache.get(n);
    let list = [];
    try { list = (await (pg.__annP || (pg.__annP = pg.getAnnotations({ intent: 'display' }).catch(() => [])))).filter((a) => a.subtype === 'Widget' && a.fieldName && !a.hidden && (a.fieldType === 'Tx' || a.fieldType === 'Ch' || (a.fieldType === 'Btn' && !a.pushButton))); } catch (_) { list = []; }
    cache.set(n, list); return list;
  }
  const hasFields = async (pg, n) => (await widgets(pg, n)).length > 0;

  async function thaiFont(doc) {
    if (!window.fontkit) throw new Error('The font tools are still loading. Try again in a moment.');
    if (!fontBytes) {
      const r = await fetch(siteBase() + THAI_FONT);
      if (!r.ok) throw new Error('The Thai font could not be loaded (offline?).');
      fontBytes = new Uint8Array(await r.arrayBuffer());
    }
    doc.registerFontkit(window.fontkit);
    return doc.embedFont(fontBytes, { subset: false });
  }

  // write one answer into the file
  async function setValue(n, w, value) {
    const label = 'Filling in the form…';
    await commit(label, async (doc) => {
      const form = doc.getForm();
      let field;
      try { field = form.getField(w.fieldName); } catch (_) { throw new Error(`The field “${w.fieldName}” could not be found in the file.`); }
      if (field instanceof PL.PDFTextField) {
        field.setText(value || undefined);
        if (needsUnicode(value)) field.updateAppearances(await thaiFont(doc));
      } else if (field instanceof PL.PDFCheckBox) {
        if (value) field.check(); else field.uncheck();
      } else if (field instanceof PL.PDFRadioGroup) {
        if (value) field.select(value); else field.clear();
      } else if (field instanceof PL.PDFDropdown || field instanceof PL.PDFOptionList) {
        if (value) field.select(value); else field.clear();
        if (needsUnicode(value)) field.updateAppearances(await thaiFont(doc));
      } else throw new Error('This kind of field cannot be filled here.');
      // other readers should redraw from our appearance, not regenerate their own
      try { form.acroForm.dict.set(PL.PDFName.of('NeedAppearances'), PL.PDFBool.False); } catch (_) { /* no AcroForm dict */ }
    }, [n]);
  }

  // put the inputs on a page (called after the page is drawn)
  async function draw(p, pg, n) {
    const old = p.el.querySelector('.pe-forms'); if (old) old.remove();
    const list = await widgets(pg, n); if (!list.length) return;
    const vp = pg.getViewport({ scale: st.zoom });
    const layer = document.createElement('div'); layer.className = 'pe-forms';
    for (const w of list) {
      const r = vp.convertToViewportRectangle(w.rect);
      const x = Math.min(r[0], r[2]), y = Math.min(r[1], r[3]), wd = Math.abs(r[2] - r[0]), ht = Math.abs(r[3] - r[1]);
      let el;
      if (w.fieldType === 'Tx') {
        el = document.createElement(w.multiLine ? 'textarea' : 'input');
        if (!w.multiLine) el.type = 'text';
        el.value = w.fieldValue || '';
        if (w.maxLen) el.maxLength = w.maxLen;
        const da = w.defaultAppearanceData && w.defaultAppearanceData.fontSize; // 0 = auto size
        el.style.fontSize = `${Math.max(8, da ? Math.min(da * st.zoom, ht * 0.9) : Math.min(ht * 0.62, 14 * st.zoom))}px`;
        if (w.textAlignment === 1) el.style.textAlign = 'center'; else if (w.textAlignment === 2) el.style.textAlign = 'right';
        el.addEventListener('change', () => setValue(n, w, el.value));
      } else if (w.fieldType === 'Btn') {
        el = document.createElement('input'); el.type = w.radioButton ? 'radio' : 'checkbox';
        if (w.radioButton) { el.name = `pe-r-${w.fieldName}`; el.checked = w.fieldValue === w.buttonValue; el.addEventListener('change', () => { if (el.checked) setValue(n, w, w.buttonValue); }); }
        else { el.checked = !!w.fieldValue && w.fieldValue !== 'Off'; el.addEventListener('change', () => setValue(n, w, el.checked)); }
      } else {
        el = document.createElement('select');
        if (!w.combo) el.size = Math.max(2, Math.min(6, (w.options || []).length));
        const cur = Array.isArray(w.fieldValue) ? w.fieldValue[0] : w.fieldValue;
        el.appendChild(new Option('', ''));
        for (const o of w.options || []) { const op = new Option(o.displayValue || o.exportValue, o.exportValue); if (o.exportValue === cur || o.displayValue === cur) op.selected = true; el.appendChild(op); }
        el.style.fontSize = `${Math.max(8, Math.min(ht * 0.6, 14 * st.zoom))}px`;
        el.addEventListener('change', () => setValue(n, w, el.value));
      }
      el.className = 'pe-fld';
      el.dataset.field = w.fieldName;
      el.title = w.alternativeText || w.fieldName;
      el.setAttribute('aria-label', w.alternativeText || w.fieldName);
      if (w.readOnly) el.disabled = true;
      el.style.left = `${x}px`; el.style.top = `${y}px`; el.style.width = `${wd}px`; el.style.height = `${ht}px`;
      layer.appendChild(el);
    }
    p.el.appendChild(layer);
    if (!st.formHint) { st.formHint = true; toast('This PDF has form fields: click a field to fill it in (Edit tool).'); }
  }

  // an answer still being typed is saved before the file is saved, printed or changed
  function flush() {
    const a = document.activeElement;
    if (a && a.classList && a.classList.contains('pe-fld')) a.blur();
  }
  return { draw, flush, hasFields };
}
