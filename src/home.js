// The home page: open any file and see what can be done with it, saved and recent tools, and groups of tools.
import { T, tools, favs, recents, icon, esc } from './toolstore.js';
import { star } from './topbar.js';
import { kvSet } from './studios/appkit.js';
const ACT = {
  pdf: [['pdf-editor', 'Edit it', 'แก้ไข'], ['compress-pdf', 'Make it smaller', 'ลดขนาดไฟล์'], ['sign-pdf', 'Sign it', 'เซ็นชื่อ'], ['pdf-to-word', 'Turn into Word', 'แปลงเป็น Word'], ['pdf-to-excel', 'Turn into Excel', 'แปลงเป็น Excel'], ['pdf-to-jpg', 'Turn into pictures', 'แปลงเป็นรูป'], ['split-pdf', 'Take out some pages', 'แยกบางหน้า'], ['organize-pdf', 'Reorder pages', 'จัดลำดับหน้า'], ['ocr-pdf', 'Copy text from a scan', 'คัดลอกข้อความจากสแกน'], ['protect-pdf', 'Add a password', 'ใส่รหัสผ่าน'], ['unlock-pdf', 'Remove a password', 'ปลดรหัสผ่าน'], ['redact-pdf', 'Hide private details', 'ปิดทับข้อมูลส่วนตัว']],
  pdfs: [['merge-pdf', 'Join into one PDF', 'รวมเป็นไฟล์เดียว'], ['compress-pdf', 'Make them smaller', 'ลดขนาดทุกไฟล์'], ['pdf-to-word', 'Turn into Word', 'แปลงเป็น Word'], ['pdf-to-jpg', 'Turn into pictures', 'แปลงเป็นรูป'], ['protect-pdf', 'Add a password', 'ใส่รหัสผ่าน']],
  image: [['compress-image', 'Make it smaller', 'ลดขนาดรูป'], ['image-workspace', 'Edit it', 'แต่งรูป'], ['jpg-to-pdf', 'Turn into a PDF', 'แปลงเป็น PDF'], ['remove-image-background', 'Remove the background', 'ลบพื้นหลัง'], ['resize-image', 'Change its size', 'ปรับขนาด'], ['passport-photo', 'Make a passport photo', 'ทำรูปติดบัตร'], ['image-to-text', 'Copy text from it', 'คัดลอกข้อความในรูป'], ['convert-image', 'Change its format', 'เปลี่ยนชนิดไฟล์'], ['qr-code-reader', 'Read its QR code', 'อ่านคิวอาร์ในรูป'], ['design-studio', 'Use it in a poster', 'นำไปทำโปสเตอร์']],
  heic: [['heic-to-jpg', 'Turn into a normal photo (JPG)', 'แปลงเป็นรูป JPG'], ['compress-image', 'Make it smaller', 'ลดขนาดรูป'], ['image-workspace', 'Edit it', 'แต่งรูป']],
  images: [['jpg-to-pdf', 'Put them in one PDF', 'รวมเป็น PDF เดียว'], ['compress-image', 'Make them smaller', 'ลดขนาดทุกรูป'], ['zip-files', 'Pack into a ZIP', 'รวมเป็นไฟล์ ZIP']],
  word: [['word-to-pdf', 'Turn into a PDF', 'แปลงเป็น PDF']],
  sheet: [['excel-to-pdf', 'Turn into a PDF', 'แปลงเป็น PDF'], ['excel-tools', 'Join, split or clean it', 'รวม แยก หรือลบแถวซ้ำ']],
  video: [['video-studio', 'Cut or edit it', 'ตัดต่อ'], ['subtitle-maker', 'Make subtitles', 'ทำคำบรรยาย'], ['audio-studio', 'Work on its sound', 'ปรับเสียง']],
  audio: [['audio-studio', 'Cut or clean the sound', 'ตัดและปรับเสียง'], ['subtitle-maker', 'Turn speech into text', 'ถอดเสียงเป็นข้อความ']],
  zip: [['zip-files', 'Open the ZIP', 'แตกไฟล์ ZIP']],
  other: [['zip-files', 'Pack into a ZIP', 'รวมเป็นไฟล์ ZIP']],
};
const SENT = new Set(['compress-image', 'design-studio', 'video-studio', 'audio-studio', 'subtitle-maker', 'qr-code-reader', 'excel-tools', 'zip-files']); // these take files through the studios' store
const kind = (f) => { const n = f.name.toLowerCase(), t = f.type || ''; return t === 'application/pdf' || n.endsWith('.pdf') ? 'pdf' : /\.(heic|heif)$/.test(n) ? 'heic' : t.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|tiff?|avif|svg)$/.test(n) ? 'image' : /\.docx?$/.test(n) ? 'word' : /\.(xlsx?|csv)$/.test(n) ? 'sheet' : t.startsWith('video/') || /\.(mp4|mov|mkv|webm|avi)$/.test(n) ? 'video' : t.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac)$/.test(n) ? 'audio' : n.endsWith('.zip') ? 'zip' : 'other'; };
export const kindOfAll = (l) => { const k = [...new Set(l.map(kind))]; return l.length === 1 ? k[0] : k.length === 1 && k[0] === 'pdf' ? 'pdfs' : k.every((x) => x === 'image' || x === 'heic') ? 'images' : k.length === 1 && ['sheet', 'word'].includes(k[0]) ? k[0] : 'other'; };
const size = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export function initHome({ handoffPut }) {
  const main = document.getElementById('hm-main'); if (!main) return;
  const old = location.hash.slice(1); if (/^[a-z0-9-]+$/.test(old)) tools().then((l) => { const t = l.find((x) => x.k === old); if (t) location.replace(t.u); }).catch(() => {}); // links from before every tool had its own page
  // ---- any file ----
  const drop = document.getElementById('hm-drop'), input = drop.querySelector('input'), acts = document.getElementById('hm-acts'); let files = [];
  const send = async (slug, b) => {
    const list = await tools().catch(() => []), t = list.find((x) => x.s === slug); if (!t) { location.href = `/${slug}/`; return; } b.classList.add('busy'); let url = t.u;
    try {
      if (SENT.has(slug)) { const rec = { file: files[0], name: files[0].name, type: files[0].type, more: files.slice(1), at: Date.now() }; await kvSet(`handoff:${slug}`, rec).catch(async () => kvSet(`handoff:${slug}`, { ...rec, file: await files[0].arrayBuffer(), more: await Promise.all(files.slice(1).map(async (f) => ({ name: f.name, type: f.type, buf: await f.arrayBuffer() }))) })); url += '?take=1'; }
      else if (t.k) { const all = await Promise.all(files.map(async (f) => ({ name: f.name, type: f.type, buf: await f.arrayBuffer() }))); await handoffPut({ ...all[0], more: all.slice(1), target: t.k }); }
    } catch (_) { /* the tool opens empty and the file can be chosen there */ }
    location.href = url;
  };
  const choose = (l) => {
    files = [...l].slice(0, 50); if (!files.length) return; const k = kindOfAll(files), a = ACT[k];
    acts.innerHTML = `<div class="hm-file"><span class="tb-ic g-convert">${icon(k.startsWith('pdf') ? 'file-text' : /image|heic/.test(k) ? 'image' : k === 'video' ? 'clapperboard' : k === 'audio' ? 'audio-lines' : k === 'sheet' ? 'sheet' : 'file-text')}</span><div><b>${esc(files.length === 1 ? files[0].name : T(`${files.length} files`, `${files.length} ไฟล์`))}</b><small>${size(files.reduce((s, f) => s + f.size, 0))} · ${T('still on your device', 'ยังอยู่ในเครื่องของคุณ')}</small></div><button type="button" class="tb-x" aria-label="${T('Choose another file', 'เลือกไฟล์อื่น')}">✕</button></div><h2 tabindex="-1">${files.length > 1 ? T('What do you want to do with them?', 'อยากทำอะไรกับไฟล์เหล่านี้') : T('What do you want to do with it?', 'อยากทำอะไรกับไฟล์นี้')}</h2><div class="hm-actions"></div>`;
    const g = acts.querySelector('.hm-actions'); a.forEach(([slug, en, th], i) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.act = slug; b.className = i ? 'hm-act' : 'hm-act first'; b.textContent = T(en, th); b.addEventListener('click', () => send(slug, b)); g.append(b); });
    acts.querySelector('.tb-x').addEventListener('click', () => { acts.hidden = true; drop.hidden = false; files = []; input.value = ''; input.focus(); }); acts.hidden = false; drop.hidden = true; acts.querySelector('h2').focus({ preventScroll: true });
  };
  input.addEventListener('change', () => choose(input.files));
  const inside = (e) => e.target.closest && e.target.closest('[data-handoff]'), hasFile = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  document.addEventListener('dragover', (e) => { if (hasFile(e) && !inside(e)) { e.preventDefault(); drop.classList.add('over'); } }); document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) drop.classList.remove('over'); });
  document.addEventListener('drop', (e) => { if (!hasFile(e) || inside(e)) return; e.preventDefault(); drop.classList.remove('over'); choose(e.dataTransfer.files); scrollTo({ top: 0, behavior: 'smooth' }); });
  document.addEventListener('paste', (e) => { const f = e.clipboardData && e.clipboardData.files; if (f && f.length) { e.preventDefault(); choose(f); } });

  // ---- saved and recent tools ----
  const mine = document.getElementById('hm-mine'), card = (s) => main.querySelector(`.hm-groups [data-slug="${s}"]`);
  const drawMine = () => { const f = favs(), l = [...new Set([...f, ...recents()])].filter(card).slice(0, 12); mine.hidden = !l.length; mine.querySelector('ul').replaceChildren(...l.map((s) => { const c = card(s).cloneNode(true), old = c.querySelector('[data-star]'), n = c.querySelector('b').textContent; c.hidden = false; c.classList.remove('more'); if (old) old.remove(); c.append(star(s, n, 'hm-star')); return c; })); };
  main.querySelectorAll('.tc').forEach((c) => c.append(star(c.dataset.slug, c.querySelector('b').textContent, 'hm-star'))); drawMine(); document.addEventListener('mytools', drawMine); addEventListener('pageshow', (e) => { if (e.persisted) drawMine(); });

  // ---- groups ----
  const tabs = [...main.querySelectorAll('.hm-tabs button')], secs = [...main.querySelectorAll('.hm-group')];
  const pick = (id, move) => { tabs.forEach((b) => b.setAttribute('aria-pressed', b.dataset.area === id)); secs.forEach((s) => { s.hidden = id !== 'all' && s.dataset.area !== id; }); if (move) { const top = main.querySelector('.hm-tabs').getBoundingClientRect().top; if (top < 70) scrollBy({ top: top - 72 }); } };
  tabs.forEach((b) => b.addEventListener('click', () => { pick(b.dataset.area, true); try { sessionStorage.setItem('upmypdf_area', b.dataset.area); } catch (_) { /* private window */ } })); let was = ''; try { was = sessionStorage.getItem('upmypdf_area') || ''; } catch (_) { /* private window */ } if (tabs.some((b) => b.dataset.area === was)) pick(was);
  main.querySelectorAll('.hm-all').forEach((b) => b.addEventListener('click', () => { const s = b.closest('.hm-group'), on = s.classList.toggle('open'); b.setAttribute('aria-expanded', on); b.textContent = on ? T('Show fewer', 'แสดงน้อยลง') : b.dataset.label; if (on) { const f = s.querySelector('.tc.more a'); if (f) f.focus({ preventScroll: true }); } }));
}
