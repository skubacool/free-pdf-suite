// Security check for the PDF Editor: what a PDF can do or hide besides showing pages.
// Reads the file's own objects (nothing is uploaded) and lists, from most to least serious:
// scripts and automatic actions, programs or files it can launch, hidden attached files,
// links to outside servers, forms that send data, hidden layers, changes made after the
// file was created or signed, unapplied redaction marks and hidden information (metadata).
// clean() removes the risky parts on request.

const N = (PL, s) => PL.PDFName.of(s);
const nameOf = (PL, v) => (v instanceof PL.PDFName ? v.decodeText() : '');
function text(PL, v) {
  try { if (v instanceof PL.PDFString || v instanceof PL.PDFHexString) return v.decodeText(); } catch (_) { /* fall through */ }
  return '';
}
const hostOf = (u) => { try { return new URL(u).hostname || u; } catch (_) { return u.slice(0, 60); } };

// every action dictionary in the file (incl. chained /Next actions), with where it was found
function* allDicts(PL, doc) {
  // indirect objects, plus dictionaries written inline inside them (link actions usually are)
  function* inner(d, depth) {
    yield d;
    if (depth > 6) return;
    for (const [, v] of d.entries()) {
      if (v instanceof PL.PDFDict) yield* inner(v, depth + 1);
      else if (v instanceof PL.PDFArray) for (const x of v.asArray()) if (x instanceof PL.PDFDict) yield* inner(x, depth + 1);
    }
  }
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PL.PDFDict) for (const d of inner(obj, 0)) yield [ref, d];
    else if (obj instanceof PL.PDFStream) for (const d of inner(obj.dict, 0)) yield [ref, d];
  }
}

export function inspectPdf(PL, doc, bytes, extra = {}) {
  const F = []; // { level: 'danger'|'warn'|'info'|'ok', key, title, detail, items? }
  const add = (level, key, title, detail, items) => F.push({ level, key, title, detail, items });
  const ctx = doc.context;
  const cat = doc.catalog;

  // ---- actions anywhere in the file
  const scripts = [], launches = [], submits = [], remote = [], uris = new Map(), media = [];
  let autoOpen = '', autoActions = 0;
  for (const [, d] of allDicts(PL, doc)) {
    const s = nameOf(PL, d.get(N(PL, 'S')));
    if (s === 'JavaScript' || d.has(N(PL, 'JS'))) {
      let js = '';
      const v = d.lookup(N(PL, 'JS'));
      if (v instanceof PL.PDFStream) { try { js = new TextDecoder('latin1').decode(PL.decodePDFRawStream(v).decode()); } catch (_) { js = '(compressed script)'; } } else js = text(PL, v);
      scripts.push(js.replace(/\s+/g, ' ').slice(0, 140));
    }
    if (s === 'Launch') { const f = d.lookup(N(PL, 'F')); launches.push(text(PL, f) || (f instanceof PL.PDFDict ? text(PL, f.lookup(N(PL, 'F'))) || text(PL, f.lookup(N(PL, 'UF'))) : '') || '(a program or file)'); }
    if (s === 'SubmitForm') { const f = d.lookup(N(PL, 'F')); submits.push(text(PL, f) || (f instanceof PL.PDFDict ? text(PL, f.lookup(N(PL, 'F'))) : '') || '(address not readable)'); }
    if (s === 'ImportData') submits.push('(imports data from a file)');
    if (s === 'GoToR' || s === 'GoToE') { const f = d.lookup(N(PL, 'F')); remote.push(text(PL, f) || (f instanceof PL.PDFDict ? text(PL, f.lookup(N(PL, 'F'))) : '') || '(another file)'); }
    if (s === 'URI') { const u = text(PL, d.lookup(N(PL, 'URI'))); if (u) { const h = hostOf(u); uris.set(h, (uris.get(h) || 0) + 1); } }
    if (s === 'Sound' || s === 'Movie' || s === 'Rendition' || s === 'RichMediaExecute') media.push(s);
    const sub = nameOf(PL, d.get(N(PL, 'Subtype')));
    if (sub === 'RichMedia' || sub === '3D' || sub === 'Screen' || sub === 'Movie' || sub === 'Sound') media.push(sub);
    if (d.has(N(PL, 'AA'))) autoActions++;
  }
  const oa = cat.lookup(N(PL, 'OpenAction'));
  if (oa instanceof PL.PDFDict) autoOpen = nameOf(PL, oa.get(N(PL, 'S'))) || 'action';
  const names = cat.lookup(N(PL, 'Names'));
  const jsTree = names instanceof PL.PDFDict && names.has(N(PL, 'JavaScript'));

  if (scripts.length || jsTree) add('danger', 'js', `Scripts (JavaScript): ${scripts.length || 'yes'}`, 'Scripts can run when the file is opened or clicked in readers that allow them. Ordinary documents rarely need them; remove them unless you know why they are there.', scripts.filter(Boolean).slice(0, 8));
  if (launches.length) add('danger', 'launch', `Can start programs or open files: ${launches.length}`, 'A “launch” action asks the reader to run a program or open a file on the computer. This is a common trick in harmful PDFs.', launches.slice(0, 8));
  if (autoOpen && autoOpen !== 'GoTo') add(autoOpen === 'JavaScript' || autoOpen === 'Launch' ? 'danger' : 'warn', 'open', `Does something automatically when opened (${autoOpen})`, 'The file asks the reader to perform an action as soon as it opens.');
  if (autoActions) add('warn', 'aa', `Automatic actions on pages or fields: ${autoActions}`, 'Actions that run when a page opens or closes, or when a field is touched.');
  if (submits.length) add('warn', 'submit', `Forms that send data: ${submits.length}`, 'A button in this file can send what you type to this address. Check it before filling in personal data.', [...new Set(submits)].slice(0, 8));
  if (remote.length) add('warn', 'remote', `Links that open other files: ${remote.length}`, 'Clicking can open another document from the computer or network.', [...new Set(remote)].slice(0, 8));
  if (media.length) add('warn', 'media', `Embedded media or 3D: ${media.length}`, 'Video, sound or 3D content that some readers play with their own plug-ins.');

  // ---- attached files
  const files = [];
  const ef = names instanceof PL.PDFDict ? names.lookup(N(PL, 'EmbeddedFiles')) : null;
  const walk = (node) => {
    if (!(node instanceof PL.PDFDict)) return;
    const arr = node.lookup(N(PL, 'Names'));
    if (arr instanceof PL.PDFArray) for (let i = 0; i + 1 < arr.size(); i += 2) {
      const spec = arr.lookup(i + 1); let nm = text(PL, arr.lookup(i)); let size = 0;
      if (spec instanceof PL.PDFDict) { nm = text(PL, spec.lookup(N(PL, 'UF'))) || text(PL, spec.lookup(N(PL, 'F'))) || nm; const e = spec.lookup(N(PL, 'EF')); const s = e instanceof PL.PDFDict ? e.lookup(N(PL, 'F')) : null; if (s instanceof PL.PDFStream) { const p = s.dict.lookup(N(PL, 'Params')); const z = p instanceof PL.PDFDict ? p.lookup(N(PL, 'Size')) : null; size = z instanceof PL.PDFNumber ? z.asNumber() : s.getContentsSize(); } }
      files.push(`${nm || '(no name)'}${size ? ` — ${Math.max(1, Math.round(size / 1024))} KB` : ''}`);
    }
    const kids = node.lookup(N(PL, 'Kids')); if (kids instanceof PL.PDFArray) for (let i = 0; i < kids.size(); i++) walk(kids.lookup(i));
  };
  walk(ef);
  let attachAnnots = 0, redacts = 0, comments = 0, links = 0;
  doc.getPages().forEach((pg) => {
    const an = pg.node.lookup(N(PL, 'Annots')); if (!(an instanceof PL.PDFArray)) return;
    for (let i = 0; i < an.size(); i++) { const a = an.lookup(i); if (!(a instanceof PL.PDFDict)) continue; const sub = nameOf(PL, a.get(N(PL, 'Subtype'))); if (sub === 'FileAttachment') attachAnnots++; else if (sub === 'Redact') redacts++; else if (sub === 'Link') links++; else if (sub !== 'Widget' && sub !== 'Popup') comments++; }
  });
  if (files.length || attachAnnots) add(/\.(exe|js|vbs|bat|cmd|scr|ps1|jar|msi|hta|lnk|docm|xlsm)\b/i.test(files.join(' ')) ? 'danger' : 'warn', 'files', `Attached files: ${files.length + attachAnnots}`, 'Files hidden inside the PDF. Only open them if you trust the sender.', files.slice(0, 12));
  if (uris.size) add('info', 'uri', `Web links: ${[...uris.values()].reduce((a, b) => a + b, 0)} to ${uris.size} site${uris.size > 1 ? 's' : ''}`, 'Check that the sites are the ones you expect before clicking.', [...uris.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([h, c]) => `${h}${c > 1 ? ` (${c})` : ''}`));
  if (redacts) add('danger', 'redact', `Redaction marks not applied: ${redacts}`, 'These marks only cover the text on screen: the text underneath is still in the file and can be copied. Apply the redaction (Redact tool) before sharing.');

  // ---- forms
  const acro = cat.lookup(N(PL, 'AcroForm'));
  if (acro instanceof PL.PDFDict) {
    if (acro.has(N(PL, 'XFA'))) add('warn', 'xfa', 'XFA form (older dynamic form type)', 'Some readers show a different form from the one most readers show, and it can contain scripts.');
    const fl = acro.lookup(N(PL, 'Fields')); const nf = fl instanceof PL.PDFArray ? fl.size() : 0;
    if (nf) add('info', 'fields', `Form fields: ${nf}`, 'Fill them in with the Edit tool.');
  }

  // ---- hidden layers
  const oc = cat.lookup(N(PL, 'OCProperties'));
  if (oc instanceof PL.PDFDict) {
    const d = oc.lookup(N(PL, 'D')); const off = d instanceof PL.PDFDict ? d.lookup(N(PL, 'OFF')) : null; const ocgs = oc.lookup(N(PL, 'OCGs'));
    const hidden = off instanceof PL.PDFArray ? off.size() : 0;
    add(hidden ? 'warn' : 'info', 'layers', `Layers: ${ocgs instanceof PL.PDFArray ? ocgs.size() : '?'}${hidden ? `, ${hidden} hidden` : ''}`, hidden ? 'Hidden layers are not shown on screen but are still in the file and may print or be copied.' : 'The document uses layers.');
  }

  // ---- changes after creation / signing
  const raw = new TextDecoder('latin1').decode(bytes);
  const eofs = (raw.match(/%%EOF/g) || []).length;
  if (extra.signed) add(eofs > (extra.sigCount || 1) ? 'warn' : 'ok', 'sig', `Digital signatures: ${extra.sigCount || 1}`, eofs > (extra.sigCount || 1) ? 'The file was changed after the last signature. Open the Signatures tab to see whether the changes are allowed.' : 'See the Signatures tab for who signed and whether the file is unchanged.');
  else if (eofs > 1) add('info', 'updates', `Saved in ${eofs} steps`, 'The file was changed after it was first made; earlier versions of the content can still be inside it.');

  // ---- encryption and permissions
  if (extra.encrypted) add('info', 'enc', 'Protected with a password or permissions', extra.permissions && extra.permissions.length ? `The owner limited: ${extra.permissions.join(', ')}.` : 'The file is encrypted.');

  // ---- hidden information
  const info = [];
  const g = (k) => { try { return doc[`get${k}`]() || ''; } catch (_) { return ''; } };
  [['Author', 'Author'], ['Creator', 'Made with'], ['Producer', 'Converted with'], ['Title', 'Title'], ['Subject', 'Subject'], ['Keywords', 'Keywords']].forEach(([k, l]) => { const v = g(k); if (v && String(v).trim()) info.push(`${l}: ${String(v).slice(0, 80)}`); });
  if (cat.has(N(PL, 'Metadata'))) info.push('XMP metadata block (can hold editing history)');
  if (comments) info.push(`Comments: ${comments}`);
  if (info.length) add('info', 'meta', 'Hidden information', 'Details stored in the file that are not on the pages. Remove them before sending outside the company if they should stay private.', info);
  if (links) { /* counted under web links */ }

  if (!F.some((f) => f.level === 'danger' || f.level === 'warn')) add('ok', 'clean', 'Nothing risky found', 'No scripts, automatic actions, launch actions, attached files or data-sending forms.');
  const order = { danger: 0, warn: 1, info: 2, ok: 3 };
  return F.sort((a, b) => order[a.level] - order[b.level]);
}

// remove what the user ticked: 'scripts' (scripts, automatic and launch actions), 'files'
// (attached files), 'meta' (document information + XMP)
export function cleanPdf(PL, doc, what) {
  const ctx = doc.context; const cat = doc.catalog; let n = 0;
  if (what.scripts) {
    if (cat.has(N(PL, 'OpenAction'))) { const oa = cat.lookup(N(PL, 'OpenAction')); if (oa instanceof PL.PDFDict) { cat.delete(N(PL, 'OpenAction')); n++; } }
    const names = cat.lookup(N(PL, 'Names')); if (names instanceof PL.PDFDict && names.has(N(PL, 'JavaScript'))) { names.delete(N(PL, 'JavaScript')); n++; }
    for (const [, d] of allDicts(PL, doc)) {
      if (d.has(N(PL, 'AA'))) { d.delete(N(PL, 'AA')); n++; }
      const a = d.lookup(N(PL, 'A'));
      if (a instanceof PL.PDFDict) { const s = nameOf(PL, a.get(N(PL, 'S'))); if (['JavaScript', 'Launch', 'SubmitForm', 'ImportData', 'RichMediaExecute'].includes(s)) { d.delete(N(PL, 'A')); n++; } }
    }
    const acro = cat.lookup(N(PL, 'AcroForm')); if (acro instanceof PL.PDFDict && acro.has(N(PL, 'XFA'))) { acro.delete(N(PL, 'XFA')); n++; }
    // script objects left behind (no longer referenced) are taken out of the file too
    for (const [ref, obj] of [...ctx.enumerateIndirectObjects()]) {
      const d = obj instanceof PL.PDFDict ? obj : null;
      if (d && (nameOf(PL, d.get(N(PL, 'S'))) === 'JavaScript' || d.has(N(PL, 'JS')))) { ctx.delete(ref); n++; }
    }
  }
  if (what.files) {
    const names = cat.lookup(N(PL, 'Names')); if (names instanceof PL.PDFDict && names.has(N(PL, 'EmbeddedFiles'))) { names.delete(N(PL, 'EmbeddedFiles')); n++; }
    doc.getPages().forEach((pg) => {
      const an = pg.node.lookup(N(PL, 'Annots')); if (!(an instanceof PL.PDFArray)) return;
      for (let i = an.size() - 1; i >= 0; i--) { const a = an.lookup(i); if (a instanceof PL.PDFDict && nameOf(PL, a.get(N(PL, 'Subtype'))) === 'FileAttachment') { an.remove(i); n++; } }
    });
    if (cat.has(N(PL, 'AF'))) cat.delete(N(PL, 'AF'));
  }
  if (what.meta) {
    ['Author', 'Creator', 'Producer', 'Title', 'Subject', 'Keywords'].forEach((k) => { try { doc[`set${k}`](k === 'Keywords' ? [] : ''); } catch (_) { /* */ } });
    const tr = ctx.trailerInfo; if (tr && tr.Info) { const info = ctx.lookup(tr.Info); if (info instanceof PL.PDFDict) for (const k of info.keys()) { const s = k.decodeText(); if (!['CreationDate', 'ModDate'].includes(s)) info.delete(k); } }
    if (cat.has(N(PL, 'Metadata'))) cat.delete(N(PL, 'Metadata'));
    n++;
  }
  return n;
}

// a readable HTML report (opens in any browser, prints well, Thai-safe)
export function reportHtml(name, findings) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const label = { danger: 'High risk', warn: 'Check', info: 'Info', ok: 'OK' };
  const col = { danger: '#B42318', warn: '#B54708', info: '#1F5FBF', ok: '#0E7C66' };
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Security check — ${esc(name)}</title>
<style>body{font-family:system-ui,'IBM Plex Sans Thai',sans-serif;color:#12233F;max-width:760px;margin:32px auto;padding:0 16px}h1{font-size:22px}.f{border:1px solid #D7DDE6;border-left:4px solid;border-radius:6px;padding:10px 14px;margin:10px 0}.t{font-weight:600}.l{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em}ul{margin:6px 0 0 18px;padding:0;font-size:14px;color:#4F5B6B;word-break:break-all}p{margin:4px 0;color:#4F5B6B}</style></head><body>
<h1>Security check</h1><p><b>${esc(name)}</b> · ${esc(new Date().toLocaleString())} · checked on this device by upmypdf.com (the file was not uploaded)</p>
${findings.map((f) => `<div class="f" style="border-left-color:${col[f.level]}"><div class="l" style="color:${col[f.level]}">${label[f.level]}</div><div class="t">${esc(f.title)}</div><p>${esc(f.detail)}</p>${f.items && f.items.length ? `<ul>${f.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}</div>`).join('')}
</body></html>`;
}
