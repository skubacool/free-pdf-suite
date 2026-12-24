// Thai words for tool pages whose scripts speak English (PDF Editor, Sign PDF, PDF to Excel, Compress to Size, Scan to PDF).
// The page itself is already in Thai; this turns messages and menus made while working into Thai.
// It must never touch the person's own document: page content, typed text, comments and file names are skipped.
import raw from '../../tools/thai_words.txt?raw';
const D = new Map(), R = [];
raw.split(/\r?\n/).forEach((l) => { const i = l.lastIndexOf('|'); if (i < 1) return; const en = l.slice(0, i), th = l.slice(i + 1); en.startsWith('re:') ? R.push([new RegExp(en.slice(3), 's'), th]) : D.set(en, th); });
const SKIP = '[contenteditable],textarea,script,style,svg,canvas,.pe-ov,.pe-dt-name,.pe-docname,.pe-ctext,.pe-olink,.pe-rname,.pe-sig dd,.pe-pdpa-row .t,.pe-author,#pe-docname,[data-no-th]';
export function th(s) {
  const t = s.replace(/\s+/g, ' ').trim(); if (!t || !/[A-Za-z]{2}/.test(t)) return null;
  let v = D.get(t); if (v === undefined) for (const [re, to] of R) if (re.test(t)) { v = t.replace(re, to); break; }
  return v === undefined || v === t ? null : s.match(/^\s*/)[0] + v + s.match(/\s*$/)[0];
}
const inSkip = (el) => !el || !!el.closest(SKIP);
function text(n) { if (inSkip(n.parentElement)) return; const v = th(n.data); if (v === null) return; const o = n.parentElement; if (o.tagName === 'OPTION' && !o.hasAttribute('value')) o.setAttribute('value', o.value); n.data = v; }
const ATTR = ['title', 'aria-label', 'placeholder'];
function attrs(el) { ATTR.forEach((a) => { const s = el.getAttribute(a); if (s && !el.closest('.pe-ov')) { const v = th(s); if (v !== null) el.setAttribute(a, v); } }); }
function walk(root) {
  if (root.nodeType === 3) return text(root); if (root.nodeType !== 1) return; attrs(root); root.querySelectorAll('[title],[aria-label],[placeholder]').forEach(attrs);
  const w = document.createTreeWalker(root, 4); const l = []; while (w.nextNode()) l.push(w.currentNode); l.forEach(text);
}
if (document.documentElement.lang === 'th') {
  ['alert', 'confirm', 'prompt'].forEach((k) => { const f = window[k].bind(window); window[k] = (m, ...a) => f(typeof m === 'string' ? th(m) ?? m : m, ...a); });
  const go = () => { walk(document.body); new MutationObserver((ms) => ms.forEach((m) => { if (m.type === 'childList') m.addedNodes.forEach(walk); else if (m.type === 'characterData') text(m.target); else attrs(m.target); })).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTR }); };
  document.body ? go() : addEventListener('DOMContentLoaded', go);
}
