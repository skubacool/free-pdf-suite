// Checks the digital signatures in a PDF, in the browser: is the signature mathematically
// valid for the bytes it covers, was the file changed after signing, who signed, when.
// It does NOT decide whether the signer's certificate is trusted (no trusted root list is
// shipped): the panel says so and shows the certificate details instead.
// Supports CMS / PKCS#7 detached signatures (adbe.pkcs7.detached, ETSI.CAdES.detached) and
// adbe.pkcs7.sha1, with RSA (PKCS#1 v1.5 and PSS) and ECDSA keys.

import { parsePdfDate } from './peannots.js';

// ---------------------------------------------------------------- a small DER reader
function readNode(b, pos) {
  const start = pos; const t = b[pos++];
  let len = b[pos++];
  if (len & 0x80) { const n = len & 0x7f; len = 0; for (let i = 0; i < n; i++) len = len * 256 + b[pos++]; }
  const node = { cls: t >> 6, cons: !!(t & 0x20), tag: t & 0x1f, start, hs: pos - start, len, body: pos, end: pos + len };
  if (node.cons) { node.kids = []; let p = pos; while (p < node.end) { const k = readNode(b, p); node.kids.push(k); p = k.end; } }
  return node;
}
const bytesOf = (b, n) => b.subarray(n.body, n.end);
const rawOf = (b, n) => b.subarray(n.start, n.end);
function oidOf(b, n) {
  const v = bytesOf(b, n); const out = [Math.floor(v[0] / 40), v[0] % 40]; let x = 0;
  for (let i = 1; i < v.length; i++) { x = x * 128 + (v[i] & 0x7f); if (!(v[i] & 0x80)) { out.push(x); x = 0; } }
  return out.join('.');
}
const strOf = (b, n) => {
  const v = bytesOf(b, n);
  if (n.tag === 30) { let s = ''; for (let i = 0; i + 1 < v.length; i += 2) s += String.fromCharCode((v[i] << 8) | v[i + 1]); return s; } // BMPString
  try { return new TextDecoder('utf-8', { fatal: true }).decode(v); } catch (_) { return new TextDecoder('latin1').decode(v); }
};
function timeOf(b, n) {
  const s = new TextDecoder('latin1').decode(bytesOf(b, n));
  const m = n.tag === 23 ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z/.exec(s) : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?/.exec(s);
  if (!m) return null;
  let y = +m[1]; if (n.tag === 23) y += y < 50 ? 2000 : 1900;
  return new Date(Date.UTC(y, +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)));
}
const NAMES = { '2.5.4.3': 'CN', '2.5.4.10': 'O', '2.5.4.11': 'OU', '2.5.4.6': 'C', '2.5.4.7': 'L', '1.2.840.113549.1.9.1': 'E', '2.5.4.5': 'SN' };
function nameOf(b, n) {
  const o = {};
  for (const rdn of n.kids || []) for (const atv of rdn.kids || []) { const k = NAMES[oidOf(b, atv.kids[0])]; if (k && !o[k]) o[k] = strOf(b, atv.kids[1]); }
  return o;
}
const hex = (v) => Array.from(v, (x) => x.toString(16).padStart(2, '0')).join('');

const HASH = { '1.3.14.3.2.26': 'SHA-1', '2.16.840.1.101.3.4.2.1': 'SHA-256', '2.16.840.1.101.3.4.2.2': 'SHA-384', '2.16.840.1.101.3.4.2.3': 'SHA-512' };
const SIG_HASH = { '1.2.840.113549.1.1.5': 'SHA-1', '1.2.840.113549.1.1.11': 'SHA-256', '1.2.840.113549.1.1.12': 'SHA-384', '1.2.840.113549.1.1.13': 'SHA-512',
  '1.2.840.10045.4.1': 'SHA-1', '1.2.840.10045.4.3.2': 'SHA-256', '1.2.840.10045.4.3.3': 'SHA-384', '1.2.840.10045.4.3.4': 'SHA-512' };
const CURVES = { '1.2.840.10045.3.1.7': ['P-256', 32], '1.3.132.0.34': ['P-384', 48], '1.3.132.0.35': ['P-521', 66] };

function parseCert(b, c) {
  const tbs = c.kids[0]; const off = tbs.kids[0].cls === 2 ? 1 : 0;
  const k = tbs.kids;
  const validity = k[off + 3];
  return {
    node: c, serial: hex(bytesOf(b, k[off])).replace(/^0+/, ''), issuer: nameOf(b, k[off + 2]), subject: nameOf(b, k[off + 4]),
    from: timeOf(b, validity.kids[0]), to: timeOf(b, validity.kids[1]), spki: rawOf(b, k[off + 5]), spkiNode: k[off + 5],
    issuerRaw: hex(rawOf(b, k[off + 2])), subjectRaw: hex(rawOf(b, k[off + 4])),
  };
}
// DER ECDSA signature SEQUENCE { r, s } -> raw r || s
function ecRaw(b, size) {
  const n = readNode(b, 0); const out = new Uint8Array(size * 2);
  [0, 1].forEach((i) => { let v = bytesOf(b, n.kids[i]); while (v.length > size && v[0] === 0) v = v.subarray(1); out.set(v, size * (i + 1) - v.length); });
  return out;
}
async function verifyWith(cert, sigAlgOid, hashName, sig, data) {
  const b = cert.der; const algOid = oidOf(b, cert.spkiNode.kids[0].kids[0]);
  if (algOid === '1.2.840.10045.2.1') { // EC key
    const curve = CURVES[oidOf(b, cert.spkiNode.kids[0].kids[1])]; if (!curve) throw new Error('unsupported curve');
    const key = await crypto.subtle.importKey('spki', cert.spki, { name: 'ECDSA', namedCurve: curve[0] }, false, ['verify']);
    return crypto.subtle.verify({ name: 'ECDSA', hash: SIG_HASH[sigAlgOid] || hashName }, key, ecRaw(sig, curve[1]), data);
  }
  if (sigAlgOid === '1.2.840.113549.1.1.10') { // RSA-PSS, salt = hash length (the usual choice)
    const key = await crypto.subtle.importKey('spki', rsaSpki(cert), { name: 'RSA-PSS', hash: hashName }, false, ['verify']);
    const salt = { 'SHA-1': 20, 'SHA-256': 32, 'SHA-384': 48, 'SHA-512': 64 }[hashName];
    return crypto.subtle.verify({ name: 'RSA-PSS', saltLength: salt }, key, sig, data);
  }
  const key = await crypto.subtle.importKey('spki', rsaSpki(cert), { name: 'RSASSA-PKCS1-v1_5', hash: SIG_HASH[sigAlgOid] || hashName }, false, ['verify']);
  return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, data);
}
// WebCrypto wants rsaEncryption in the key info; certificates sometimes carry RSA-PSS there
function rsaSpki(cert) {
  const b = cert.der; const alg = cert.spkiNode.kids[0];
  if (oidOf(b, alg.kids[0]) === '1.2.840.113549.1.1.1') return cert.spki;
  const key = rawOf(b, cert.spkiNode.kids[1]);
  const algSeq = Uint8Array.from([0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]);
  const body = new Uint8Array(algSeq.length + key.length); body.set(algSeq); body.set(key, algSeq.length);
  return Uint8Array.from([...derLen(0x30, body.length), ...body]);
}
const derLen = (tag, n) => (n < 128 ? [tag, n] : n < 256 ? [tag, 0x81, n] : n < 65536 ? [tag, 0x82, n >> 8, n & 255] : [tag, 0x83, n >> 16, (n >> 8) & 255, n & 255]);

// ---------------------------------------------------------------- one signature
export async function checkCms(fileBytes, byteRange, contents) {
  const res = { ok: false, intact: false, coversWhole: false, signer: {}, issuer: {}, notes: [] };
  const [a, l1, c, l2] = byteRange;
  res.coversWhole = a === 0 && c + l2 === fileBytes.length;
  const signed = new Uint8Array(l1 + l2); signed.set(fileBytes.subarray(a, a + l1)); signed.set(fileBytes.subarray(c, c + l2), l1);
  const b = contents; const ci = readNode(b, 0);
  res.der = b;
  const sd = ci.kids[1].kids[0];
  const sdKids = sd.kids;
  const certsNode = sdKids.find((n) => n.cls === 2 && n.tag === 0);
  const certs = (certsNode ? certsNode.kids : []).filter((n) => n.tag === 16).map((n) => { const p = parseCert(b, n); p.der = b; return p; });
  const si = sdKids[sdKids.length - 1].kids[0];
  // SignerInfo: version, sid, digestAlgorithm, [0] signedAttrs, signatureAlgorithm, signature
  let i = 0; const sk = si.kids;
  const sid = sk[1]; i = 2;
  const hashName = HASH[oidOf(b, sk[i].kids[0])] || 'SHA-256'; i++;
  let attrs = null; if (sk[i].cls === 2 && sk[i].tag === 0) { attrs = sk[i]; i++; }
  const sigAlgOid = oidOf(b, sk[i].kids[0]); i++;
  const sig = bytesOf(b, sk[i]);
  res.hash = hashName;
  // the certificate that signed: by issuer + serial number, else the first one that verifies
  let cand = certs;
  if (sid.tag === 16 && sid.kids && sid.kids.length === 2) {
    const ser = hex(bytesOf(b, sid.kids[1])).replace(/^0+/, ''); const iss = hex(rawOf(b, sid.kids[0]));
    const m = certs.filter((x) => x.serial === ser && x.issuerRaw === iss); if (m.length) cand = m;
  }
  const digest = new Uint8Array(await crypto.subtle.digest(hashName, signed));
  let toVerify = signed; let digestOk = true;
  if (attrs) {
    for (const at of attrs.kids) {
      const oid = oidOf(b, at.kids[0]); const val = at.kids[1].kids[0];
      if (oid === '1.2.840.113549.1.9.4') digestOk = hex(bytesOf(b, val)) === hex(digest);
      if (oid === '1.2.840.113549.1.9.5') res.signTime = timeOf(b, val);
    }
    // the signed attributes are signed as a SET (tag 0x31), not as the [0] they are stored as
    toVerify = Uint8Array.from(rawOf(b, attrs)); toVerify[0] = 0x31;
  }
  let who = null; let verified = false;
  for (const cert of cand) {
    try { if (await verifyWith(cert, sigAlgOid, hashName, sig, toVerify)) { who = cert; verified = true; break; } } catch (err) { res.error = `This signature type cannot be checked here (${err.message || err}).`; }
  }
  if (!who && cand.length) [who] = cand;
  if (who) {
    res.signer = who.subject; res.issuer = who.issuer; res.from = who.from; res.to = who.to;
    res.selfSigned = who.subjectRaw === who.issuerRaw;
  }
  res.intact = digestOk;
  res.ok = digestOk && verified;
  if (verified) delete res.error;
  if (res.ok && res.signTime && res.from && res.to && (res.signTime < res.from || res.signTime > res.to)) res.notes.push('The certificate was not valid at the signing time.');
  delete res.der;
  return res;
}

// ---------------------------------------------------------------- every signature in a file
export async function checkSignatures(PL, doc, fileBytes) {
  const out = []; const ctx = doc.context; const seen = new Set();
  // signature fields first (names, page), then any signature dictionary they missed
  const fields = [];
  try {
    const form = doc.catalog.lookup(PL.PDFName.of('AcroForm'));
    const walk = (arr, parentName) => {
      if (!(arr instanceof PL.PDFArray)) return;
      for (const r of arr.asArray()) {
        const d = ctx.lookup(r); if (!(d instanceof PL.PDFDict)) continue;
        const t = d.lookup(PL.PDFName.of('T')); const name = [parentName, t && t.decodeText ? t.decodeText() : ''].filter(Boolean).join('.');
        const ft = d.lookup(PL.PDFName.of('FT'));
        const v = d.lookup(PL.PDFName.of('V'));
        if (ft && ft.decodeText && ft.decodeText() === 'Sig') fields.push({ name, field: d, ref: r, v: v instanceof PL.PDFDict ? v : null });
        walk(d.lookup(PL.PDFName.of('Kids')), name);
      }
    };
    if (form instanceof PL.PDFDict) walk(form.lookup(PL.PDFName.of('Fields')), '');
  } catch (_) { /* no form */ }
  const pageOf = (fieldRef) => {
    const pages = doc.getPages();
    for (let i = 0; i < pages.length; i++) {
      const an = pages[i].node.lookup(PL.PDFName.of('Annots'));
      if (an instanceof PL.PDFArray && an.asArray().some((x) => x instanceof PL.PDFRef && fieldRef instanceof PL.PDFRef && x.toString() === fieldRef.toString())) return i + 1;
    }
    return 0;
  };
  const textOf = (d, k) => { const v = d.lookup(PL.PDFName.of(k)); try { return v && v.decodeText ? v.decodeText() : ''; } catch (_) { return ''; } };
  const bytesOfHex = (v) => {
    if (v instanceof PL.PDFHexString) { const h = v.asString ? v.asString() : v.toString().slice(1, -1); const o = new Uint8Array(h.length >> 1); for (let i = 0; i < o.length; i++) o[i] = parseInt(h.substr(i * 2, 2), 16); return o; }
    if (v instanceof PL.PDFString) return v.asBytes();
    return null;
  };
  for (const f of fields) {
    if (!f.v) { out.push({ name: f.name, page: pageOf(f.ref), empty: true }); continue; }
    seen.add(f.v);
    out.push(await one(f.v, f.name, pageOf(f.ref)));
  }
  async function one(v, name, page) {
    const item = { name, page, signerName: textOf(v, 'Name'), reason: textOf(v, 'Reason'), location: textOf(v, 'Location'), contact: textOf(v, 'ContactInfo'),
      time: null, subFilter: '' };
    try {
      const sf = v.lookup(PL.PDFName.of('SubFilter')); item.subFilter = sf ? sf.decodeText() : '';
      const m = textOf(v, 'M'); if (m) item.time = parsePdfDate(m);
      const br = v.lookup(PL.PDFName.of('ByteRange')); const cont = bytesOfHex(v.lookup(PL.PDFName.of('Contents')));
      if (!(br instanceof PL.PDFArray) || !cont) throw new Error('This signature has no data to check.');
      if (/x509\.rsa_sha1/.test(item.subFilter)) throw new Error('This older signature type (x509.rsa_sha1) cannot be checked here.');
      Object.assign(item, await checkCms(fileBytes, br.asArray().map((x) => x.asNumber()), cont));
      if (item.signTime && !item.time) item.time = item.signTime;
    } catch (err) { item.error = err.message || String(err); }
    return item;
  }
  return out;
}
