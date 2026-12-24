// ZIP files; Excel and CSV: merge, split, remove repeated rows, repair Thai text.
import { TH, T, h, btn, field, select, check, toast, input, card, row, grid, tabs, xlsx, num } from './kit.js';
import { dropArea, download, jszip, fmtBytes, fail, progress, aborted, baseName, safeName } from '../appkit.js';
import * as L from './logic.js';

export const unique = (set, name) => { let n = name, i = 2; while (set.has(n.toLowerCase())) n = name.replace(/(\.[^./]*)?$/, (e) => ` (${i})${e}`), i++; set.add(n.toLowerCase()); return n; };
export function zip() {
  const pack = () => {
    let files = []; const list = h('ul', { class: 'o-list' }), nm = input({ id: 'e-zname', value: 'files' }), go = btn(T('Make ZIP', 'สร้าง ZIP'), async () => {
      const p = progress(T('Making the ZIP file', 'กำลังสร้างไฟล์ ZIP'));
      try { const Z = new (await jszip())(), used = new Set(); for (const f of files) Z.file(unique(used, f.webkitRelativePath || f.name), f, { compression: /\.(jpe?g|png|webp|avif|mp4|mp3|zip|docx|xlsx|pptx|7z|rar|gz)$/i.test(f.name) ? 'STORE' : 'DEFLATE' }); const b = await Z.generateAsync({ type: 'blob', streamFiles: true }, (m) => { p.set(m.percent / 100); aborted(p.signal); }); download(b, `${safeName(nm.value)}.zip`); toast(`${fmtBytes(files.reduce((s, f) => s + f.size, 0))} → ${fmtBytes(b.size)}`); } catch (e) { fail(e); } finally { p.close(); }
    }, 'st-primary', { id: 'e-zip', disabled: true });
    const show = () => { list.replaceChildren(...files.slice(0, 300).map((f) => h('li', { class: 'o-row' }, h('div', { class: 'o-info' }, h('strong', {}, f.webkitRelativePath || f.name), fmtBytes(f.size)), h('button', { type: 'button', class: 'c-x', 'aria-label': `${T('Remove', 'นำออก')} ${f.name}`, onclick: () => { files = files.filter((x) => x !== f); show(); } }, '×')))); go.disabled = !files.length; };
    const add = (fs) => { const all = [...files, ...fs]; if (all.reduce((s, f) => s + f.size, 0) > 1.8e9) { toast(T('That is more than this browser can pack at once (about 1.8 GB).', 'ขนาดรวมเกินกว่าที่เบราว์เซอร์รวมได้ในครั้งเดียว (ประมาณ 1.8 GB)'), true); return; } files = all; show(); };
    const dir = h('input', { type: 'file', webkitdirectory: true, hidden: true, onchange: (e) => { add([...e.target.files]); e.target.value = ''; } });
    return [dropArea(T('Choose the files to put together', 'เลือกไฟล์ที่ต้องการรวม'), T('Any kind of file', 'ไฟล์ชนิดใดก็ได้'), '', true, add, 'e-zfiles'), row(btn(T('Add a folder', 'เพิ่มทั้งโฟลเดอร์'), () => dir.click()), dir), list, row(field(T('ZIP file name', 'ชื่อไฟล์ ZIP'), nm), go)];
  };
  const unpack = () => {
    const out = h('div', { class: 'k-stack', id: 'e-unz' });
    const open = async ([f]) => {
      out.replaceChildren(h('p', { class: 'k-note' }, T('Opening…', 'กำลังเปิด…')));
      try {
        const J = await jszip(); let Z;
        try { Z = await J.loadAsync(f, { decodeFileName: (b) => { const u = b instanceof Uint8Array ? b : Uint8Array.from(b, (c) => (typeof c === 'string' ? c.charCodeAt(0) : c)); try { return new TextDecoder('utf-8', { fatal: true }).decode(u); } catch (_) { return new TextDecoder('windows-874').decode(u); } } }); } catch (e) { throw new Error(/encrypt/i.test(e.message) ? T('This ZIP has a password, which this tool cannot open.', 'ไฟล์ ZIP นี้มีรหัสผ่าน เครื่องมือนี้เปิดไม่ได้') : T('This is not a ZIP file, or it is damaged.', 'ไฟล์นี้ไม่ใช่ ZIP หรือไฟล์เสียหาย')); }
        const es = Object.values(Z.files).filter((e) => !e.dir && !/^__MACOSX\//.test(e.name)), short = (n) => n.split(/[\\/]/).pop();
        const save = async (e) => { try { download(await e.async('blob'), safeName(short(e.name))); } catch (_) { toast(T('This file is damaged.', 'ไฟล์นี้เสียหาย'), true); } };
        out.replaceChildren(row(h('strong', {}, f.name), h('span', { class: 'st-chip ok' }, `${num(es.length)} ${T('files', 'ไฟล์')}`), es.length > 1 && es.length <= 30 ? btn(T('Download each file', 'ดาวน์โหลดทุกไฟล์แยกกัน'), async () => { for (const e of es) { await save(e); await new Promise((r) => setTimeout(r, 350)); } }) : null), h('ul', { class: 'o-list' }, es.slice(0, 1000).map((e) => h('li', { class: 'o-row' }, h('div', { class: 'o-info' }, h('strong', {}, short(e.name)), e.name.includes('/') ? e.name.slice(0, e.name.lastIndexOf('/')) : ''), btn(T('Download', 'ดาวน์โหลด'), () => save(e), 'st-sm')))));
      } catch (e) { out.replaceChildren(); fail(e); }
    };
    return [dropArea(T('Choose a ZIP file to open', 'เลือกไฟล์ ZIP ที่ต้องการเปิด'), T('Thai file names from older programs are read correctly', 'อ่านชื่อไฟล์ภาษาไทยจากโปรแกรมเก่าได้ถูกต้อง'), '.zip,application/zip', false, open, 'e-unzip'), out];
  };
  return [card(tabs([['make', T('Make a ZIP', 'สร้าง ZIP'), pack], ['open', T('Open a ZIP', 'เปิด ZIP'), unpack]]))];
}

// ---- tables: rows of cells { v, w, t, z } so numbers, dates and leading zeros survive ----
async function readTable(file) { // -> [{ sheet, rows }]
  const buf = await file.arrayBuffer(); if (file.size > 60e6) throw new Error(T('This file is too large. The limit is 60 MB.', 'ไฟล์ใหญ่เกินไป จำกัด 60 MB'));
  if (/\.(csv|tsv|txt)$/i.test(file.name)) return [{ sheet: '', rows: L.parseCsv(L.readText(buf).text).map((r) => r.map((v) => ({ t: 's', v, w: v }))) }];
  const X = await xlsx(); let wb; try { wb = X.read(buf, { cellNF: true }); } catch (e) { throw new Error(`${file.name}: ${/password/i.test(e.message) ? T('this file has a password. Save a copy without it first.', 'ไฟล์มีรหัสผ่าน กรุณาบันทึกสำเนาแบบไม่มีรหัสผ่านก่อน') : T('this file could not be read.', 'อ่านไฟล์นี้ไม่ได้')}`); }
  return wb.SheetNames.map((n) => { const ws = wb.Sheets[n]; if (!ws || !ws['!ref']) return null; const r = X.utils.decode_range(ws['!ref']), rows = []; for (let y = r.s.r; y <= r.e.r; y++) { const line = []; for (let x = r.s.c; x <= r.e.c; x++) { const c = ws[X.utils.encode_cell({ r: y, c: x })]; line.push(c && c.v != null ? { t: c.t, v: c.v, z: c.z, w: c.w ?? String(c.v) } : null); } if (line.some((c) => c && String(c.v).trim() !== '')) rows.push(line); } return rows.length ? { sheet: n, rows } : null; }).filter(Boolean);
}
const txt = (c) => (c ? String(c.w ?? c.v).trim() : '');
async function save(rows, name, kind) {
  if (kind === 'csv') { const b = new Blob([L.toCsv(rows.map((r) => r.map((c) => (c ? c.w ?? c.v : ''))))], { type: 'text/csv;charset=utf-8' }); return [b, `${name}.csv`]; }
  const X = await xlsx(), ws = {}; let cols = 1; rows.forEach((r, y) => r.forEach((c, x) => { if (!c) return; cols = Math.max(cols, x + 1); const o = { t: c.t, v: c.v }; if (c.z && c.t !== 's') o.z = c.z; ws[X.utils.encode_cell({ r: y, c: x })] = o; })); ws['!ref'] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, rows.length - 1), c: cols - 1 } });
  ws['!cols'] = [...Array(cols)].map((_, x) => ({ wch: Math.min(50, 2 + Math.max(6, ...rows.slice(0, 200).map((r) => txt(r[x]).length))) })); const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Sheet1');
  return [new Blob([X.write(wb, { type: 'array', bookType: 'xlsx', compression: true })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${name}.xlsx`];
}
const cut = (rows) => (rows.length > 1048576 ? (() => { throw new Error(T('The result has more rows than Excel can open (1,048,576).', 'ผลลัพธ์มีแถวมากกว่าที่ Excel เปิดได้ (1,048,576)')); })() : rows);
const kindSel = (st) => field(T('Save as', 'บันทึกเป็น'), select([['xlsx', 'Excel (.xlsx)'], ['csv', T('CSV that opens in Excel with Thai', 'CSV ที่เปิดภาษาไทยใน Excel ได้')]], 'xlsx', (v) => { st.kind = v; }, { 'data-e': 'kind' }));
const preview = (rows) => h('div', { class: 'e-scroll' }, h('table', { class: 'st-table' }, h('tbody', {}, rows.slice(0, 8).map((r, i) => h('tr', {}, r.slice(0, 12).map((c) => h(i ? 'td' : 'th', {}, txt(c))))))));
const ACC = '.xlsx,.xls,.xlsm,.ods,.csv,.tsv,.txt';
export function sheets() {
  const run = (f) => async (...a) => { try { await f(...a); } catch (e) { fail(e); } };
  const mergeUi = () => {
    let files = []; const st = { kind: 'xlsx', head: true, src: true, all: false }, list = h('ul', { class: 'o-list' }), res = h('div', { class: 'k-stack', id: 'e-mres' }), go = btn(T('Merge', 'รวมไฟล์'), run(async () => {
      const heads = [], at = new Map(), body = []; let parts = 0;
      for (const f of files) for (const [k, s] of (await readTable(f)).entries()) {
        if (k && !st.all) break; parts++; const from = { t: 's', v: baseName(f.name) + (st.all && s.sheet ? ` / ${s.sheet}` : '') };
        if (st.head) { const seen = {}, map = s.rows[0].map((c, i) => { const n = txt(c), key = n ? `${n.toLowerCase()}#${(seen[n.toLowerCase()] = (seen[n.toLowerCase()] || 0) + 1)}` : `~${i}`; if (!at.has(key)) { at.set(key, heads.length); heads.push(c || { t: 's', v: '' }); } return at.get(key); }); for (const r of s.rows.slice(1)) { const o = []; r.forEach((c, i) => { o[map[i]] = c; }); body.push([o, from]); } } else for (const r of s.rows) body.push([r, from]);
      }
      const width = st.head ? heads.length : Math.max(...body.map(([r]) => r.length)), rows = cut([...(st.head ? [[...heads, ...(st.src ? [{ t: 's', v: T('From file', 'จากไฟล์') }] : [])]] : []), ...body.map(([r, f]) => { const o = Array.from({ length: width }, (_, i) => r[i] || null); if (st.src) o.push(f); return o; })]);
      const [b, n] = await save(rows, 'merged', st.kind); res.replaceChildren(row(h('strong', {}, `${num(body.length)} ${T('rows', 'แถว')}, ${num(width)} ${T('columns', 'คอลัมน์')}, ${parts} ${T('tables', 'ตาราง')}`), btn(T('Download', 'ดาวน์โหลด'), () => download(b, n), 'st-primary', { 'data-e': 'dl' })), preview(rows)); window.__sheet = { rows: body.length, width };
    }), 'st-primary', { id: 'e-merge', disabled: true });
    const show = () => { list.replaceChildren(...files.map((f) => h('li', { class: 'o-row' }, h('div', { class: 'o-info' }, h('strong', {}, f.name), fmtBytes(f.size)), h('button', { type: 'button', class: 'c-x', 'aria-label': `${T('Remove', 'นำออก')} ${f.name}`, onclick: () => { files = files.filter((x) => x !== f); show(); } }, '×')))); go.disabled = files.length < 1; res.replaceChildren(); };
    return [dropArea(T('Choose the Excel or CSV files to merge', 'เลือกไฟล์ Excel หรือ CSV ที่ต้องการรวม'), T('Columns with the same heading are put together, even in a different order', 'คอลัมน์ที่หัวตารางเหมือนกันจะอยู่ด้วยกัน แม้เรียงลำดับต่างกัน'), ACC, true, (f) => { files.push(...f); show(); }, 'e-mfiles'), list, check(T('The first row of each table is a heading', 'แถวแรกของแต่ละตารางเป็นหัวตาราง'), true, (v) => { st.head = v; }), check(T('Add a column with the file name', 'เพิ่มคอลัมน์ชื่อไฟล์'), true, (v) => { st.src = v; }), check(T('Use every sheet, not only the first', 'ใช้ทุกชีต ไม่ใช่แค่ชีตแรก'), false, (v) => { st.all = v; }), row(kindSel(st), go), res];
  };
  /** Open one table, then show its options. */
  const one = (id, build) => () => { const box = h('div', { class: 'k-stack' }); return [dropArea(T('Choose an Excel or CSV file', 'เลือกไฟล์ Excel หรือ CSV'), '', ACC, false, run(async ([f]) => { const t = await readTable(f); if (!t.length) throw new Error(T('This file has no rows.', 'ไฟล์นี้ไม่มีข้อมูล')); const show = (i) => box.replaceChildren(...[h('strong', {}, f.name), t.length > 1 ? field(T('Sheet', 'ชีต'), select(t.map((s, k) => [String(k), s.sheet]), String(i), (v) => show(+v))) : null, preview(t[i].rows), h('div', { class: 'k-stack' }, build(t[i].rows, baseName(f.name)))].filter(Boolean)); show(0); }), id), box]; };
  const colNames = (rows) => Array.from({ length: Math.max(...rows.map((r) => r.length)) }, (_, i) => txt(rows[0][i]) || `${T('Column', 'คอลัมน์')} ${i + 1}`);
  const split = one('e-sfile', (rows, name) => {
    const st = { kind: 'xlsx', by: 'col', col: '0', n: 1000 }, cs = field(T('Column', 'คอลัมน์'), select(colNames(rows).map((c, i) => [String(i), c]), '0', (v) => { st.col = v; }, { id: 'e-scol' })), ns = field(T('Rows in each file', 'จำนวนแถวต่อไฟล์'), input({ type: 'number', min: 1, value: 1000, id: 'e-srows' }, (v) => { st.n = Math.round(+v); })); ns.hidden = true;
    return [grid(field(T('Make one file for', 'แยกหนึ่งไฟล์ต่อ'), select([['col', T('each value in a column', 'แต่ละค่าในคอลัมน์')], ['n', T('a number of rows', 'จำนวนแถวที่กำหนด')]], 'col', (v) => { st.by = v; cs.hidden = v === 'n'; ns.hidden = v !== 'n'; }, { id: 'e-sby' })), cs, ns, kindSel(st)), row(btn(T('Split', 'แยกไฟล์'), run(async () => {
      const body = rows.slice(1), g = new Map(); if (st.by === 'n') { if (!(st.n >= 1)) throw new Error(T('Type how many rows go in each file.', 'พิมพ์จำนวนแถวต่อไฟล์')); for (let i = 0; i < body.length; i += st.n) g.set(`${name}-${i / st.n + 1}`, body.slice(i, i + st.n)); } else for (const r of body) { const k = txt(r[+st.col]) || T('empty', 'ว่าง'); if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
      if (!g.size) throw new Error(T('There are no rows under the heading.', 'ไม่มีข้อมูลใต้หัวตาราง')); if (g.size > 500) throw new Error(T(`That would make ${g.size} files. Choose a column with fewer different values.`, `จะได้ ${g.size} ไฟล์ กรุณาเลือกคอลัมน์ที่มีค่าต่างกันน้อยกว่านี้`));
      const p = progress(T('Splitting', 'กำลังแยกไฟล์')); try { const Z = new (await jszip())(), used = new Set(); let i = 0; for (const [k, r] of g) { aborted(p.signal); const [b, n] = await save([rows[0], ...r], safeName(k), st.kind); Z.file(unique(used, n), b); p.set(++i / g.size); } download(await Z.generateAsync({ type: 'blob' }), `${name}-split.zip`); toast(`${g.size} ${T('files', 'ไฟล์')}`); } finally { p.close(); }
    }), 'st-primary', { id: 'e-split' }))];
  });
  const dedupe = one('e-dfile', (rows, name) => {
    const st = { kind: 'xlsx', cols: new Set(colNames(rows).map((_, i) => i)) }, res = h('div', { id: 'e-dres' });
    return [h('p', { class: 'k-note' }, T('Rows are repeated when all the ticked columns are the same. The first one is kept.', 'แถวซ้ำคือแถวที่ค่าในคอลัมน์ที่เลือกเหมือนกันทั้งหมด ระบบจะเก็บแถวแรกไว้')), row(colNames(rows).map((c, i) => check(c, true, (v) => { if (v) st.cols.add(i); else st.cols.delete(i); }, { 'data-col': i }))), row(kindSel(st), btn(T('Remove repeated rows', 'ลบแถวซ้ำ'), run(async () => {
      if (!st.cols.size) throw new Error(T('Tick at least one column.', 'เลือกอย่างน้อยหนึ่งคอลัมน์')); const seen = new Set(), keep = rows.slice(1).filter((r) => { const k = JSON.stringify([...st.cols].sort((a, b) => a - b).map((i) => txt(r[i]))); if (seen.has(k)) return false; seen.add(k); return true; }), gone = rows.length - 1 - keep.length, [b, n] = await save([rows[0], ...keep], `${name}-clean`, st.kind);
      res.replaceChildren(row(h('strong', {}, `${num(gone)} ${T('repeated rows removed', 'แถวซ้ำถูกลบ')}, ${num(keep.length)} ${T('kept', 'แถวที่เหลือ')}`), btn(T('Download', 'ดาวน์โหลด'), () => download(b, n), 'st-primary', { 'data-e': 'dl' })));
    }), 'st-primary', { id: 'e-dedupe' })), res];
  });
  const repair = () => { const box = h('div', { class: 'k-stack', id: 'e-rres' }); return [dropArea(T('Choose a CSV file whose Thai text looks wrong', 'เลือกไฟล์ CSV ที่ภาษาไทยเพี้ยน'), T('For example ÊÇÑÊ´Õ or เธชเธงเธฑ instead of Thai words', 'เช่น แสดงเป็น ÊÇÑÊ´Õ หรือ เธชเธงเธฑ แทนคำไทย'), '.csv,.txt,.tsv', false, run(async ([f]) => { const r = L.readText(await f.arrayBuffer()), rows = L.parseCsv(r.text).map((x) => x.map((v) => ({ t: 's', v }))); if (!rows.length) throw new Error(T('This file has no rows.', 'ไฟล์นี้ไม่มีข้อมูล')); const n = `${baseName(f.name)}-fixed`, dl = (k) => run(async () => { const [b, m] = await save(rows, n, k); download(b, m); }); box.replaceChildren(h('strong', {}, f.name), h('p', { class: 'k-note' }, T('Check that the words below are right, then download.', 'ตรวจว่าคำด้านล่างถูกต้อง แล้วดาวน์โหลด')), preview(rows), row(btn(T('Download CSV for Excel', 'ดาวน์โหลด CSV สำหรับ Excel'), dl('csv'), 'st-primary', { id: 'e-rcsv' }), btn(T('Download Excel', 'ดาวน์โหลด Excel'), dl('xlsx')))); }), 'e-rfile'), box]; };
  return [card(tabs([['merge', T('Merge files', 'รวมไฟล์'), mergeUi], ['split', T('Split a file', 'แยกไฟล์'), split], ['repeat', T('Remove repeated rows', 'ลบแถวซ้ำ'), dedupe], ['thai', T('Repair Thai text', 'ซ่อมภาษาไทย'), repair]])), h('p', { class: 'k-note' }, T('Values, dates and number formats are kept. Colours, charts and formulas are not: a formula is saved as its result. Your original files are never changed.', 'เก็บค่า วันที่ และรูปแบบตัวเลขไว้ แต่ไม่เก็บสี กราฟ และสูตร โดยสูตรจะถูกบันทึกเป็นผลลัพธ์ ไฟล์ต้นฉบับของคุณไม่ถูกแก้ไข'))];
}
