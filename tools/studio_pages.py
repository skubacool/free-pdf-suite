"""Generates the Design A studio pages (Batch, My data) in English and Thai.
Run from the repo root:  python tools/studio_pages.py
The shared header/footer helpers are also used by tools/restyle.py."""
import os, json, html

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GA = """  <!-- Google tag (gtag.js) -->
  <script async src="https://www.googletagmanager.com/gtag/js?id=G-DYVHYVYNEK"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());

    gtag('config', 'G-DYVHYVYNEK');
  </script>"""
MARK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>'

TABS = {
    'en': [('pdf-editor/', 'PDF Studio'), ('image-workspace/', 'Photo Studio'), ('scan-to-pdf/', 'Scanner'), ('batch/', 'Batch'), ('', 'All tools')],
    'th': [('pdf-editor/', 'PDF Studio'), ('image-workspace/', 'Photo Studio'), ('scan-to-pdf/', 'สแกนเอกสาร'), ('batch/', 'ทำทีละหลายไฟล์'), ('', 'เครื่องมือทั้งหมด')],
}
PRIVATE = {'en': 'Files never leave your device', 'th': 'ไฟล์ไม่ออกจากเครื่องของคุณ'}


def header(lang, depth, current, other_href=None):
    """depth = how many folders below the site root this page is (batch/ = 1, th/batch/ = 2)."""
    up = '../' * depth
    home = up + ('th/' if lang == 'th' else '')
    tabs = []
    for href, label in TABS[lang]:
        # Thai pages link to the Thai home, the studios themselves are shared (English URLs)
        target = (home if href == '' else up + href)
        cur = ' aria-current="page"' if href == current else ''
        tabs.append(f'<a href="{target}"{cur}>{html.escape(label)}</a>')
    switch = ''
    if other_href:
        switch = f'<a class="st-btn st-sm" href="{other_href}" lang="{"en" if lang == "th" else "th"}">{"English" if lang == "th" else "ไทย"}</a>'
    return f"""<header class="st-header">
  <div class="st-in">
    <a class="st-logo" href="{home}"><span class="st-mark">{MARK}</span>upmypdf</a>
    <nav class="st-tabs" aria-label="{'สตูดิโอ' if lang == 'th' else 'Studios'}">{''.join(tabs)}</nav>
    <div class="st-right"><span class="st-private">{PRIVATE[lang]}</span>{switch}</div>
  </div>
</header>"""


FOOT = {
    'en': [('pdf-editor/', 'PDF Studio'), ('image-workspace/', 'Photo Studio'), ('scan-to-pdf/', 'Document Scanner'), ('batch/', 'Batch'), ('compare-pdf/', 'Compare PDFs'), ('my-data/', 'My data'), ('about/', 'About'), ('contact/', 'Contact'), ('privacy-policy/', 'Privacy Policy'), ('terms/', 'Terms')],
    'th': [('pdf-editor/', 'PDF Studio'), ('image-workspace/', 'Photo Studio'), ('scan-to-pdf/', 'สแกนเอกสาร'), ('th/batch/', 'ทำทีละหลายไฟล์'), ('compare-pdf/', 'เปรียบเทียบ PDF'), ('th/my-data/', 'ข้อมูลของฉัน'), ('about/', 'เกี่ยวกับเรา'), ('contact/', 'ติดต่อ'), ('privacy-policy/', 'นโยบายความเป็นส่วนตัว'), ('terms/', 'ข้อกำหนด')],
}


def footer(lang, depth):
    up = '../' * depth
    links = ''.join(f'<a href="{up}{h}">{html.escape(l)}</a>' for h, l in FOOT[lang])
    return f"""<footer class="st-footer"><div class="st-in"><span>© upmypdf — {'เครื่องมือ PDF และรูปภาพฟรี ทำงานในเบราว์เซอร์' if lang == 'th' else 'free PDF and photo tools that run in your browser'}</span>{links}</div></footer>"""


def head(lang, depth, title, desc, canonical, alternate=None, extra=''):
    up = '../' * depth
    alt = ''
    if alternate:
        alt = ''.join(f'\n  <link rel="alternate" hreflang="{l}" href="https://upmypdf.com/{p}" />' for l, p in alternate)
    return f"""<!DOCTYPE html>
<html lang="{lang}">
<head>
{GA}
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{html.escape(title)}</title>
  <meta name="description" content="{html.escape(desc)}" />
  <link rel="canonical" href="https://upmypdf.com/{canonical}" />{alt}
  <meta property="og:type" content="website" />
  <meta property="og:title" content="{html.escape(title)}" />
  <meta property="og:description" content="{html.escape(desc)}" />
  <meta property="og:url" content="https://upmypdf.com/{canonical}" />
  <meta property="og:image" content="https://upmypdf.com/og-image.png" />
  <link rel="icon" type="image/png" sizes="32x32" href="{up}favicon.png" />
  <link rel="apple-touch-icon" href="{up}apple-touch-icon.png" />
  <link rel="manifest" href="/manifest.webmanifest" />
  <meta name="theme-color" content="#1F5FBF" />
  <link rel="preload" href="/fonts/ui/IBMPlexSansThai-400.woff2" as="font" type="font/woff2" crossorigin />
  <link rel="stylesheet" href="/assets/studio.css?v=1" />
{extra}</head>"""


BATCH = {
    'en': dict(
        title='Batch PDF and Image Processing — Free, Private, in Your Browser',
        desc='Run the same steps on many PDFs and pictures at once: make smaller, watermark, number pages, OCR, convert, resize, protect, join. Progress per file, retry, ZIP. Nothing is uploaded.',
        h1='Batch: many files, one set of steps',
        lead='Add PDFs and pictures, choose the steps, and press Run. Each file is processed in the background on this device, so the page stays usable — nothing is uploaded.',
        files='1 · Files', drop='Drop PDFs and pictures here, or click to choose', drop2='PDF, JPG, PNG, WebP, HEIC, TIFF, GIF, BMP — as many as you like', shelf='Add from the shelf',
        nofiles='No files yet.', col=['File', 'Size', 'Status', 'Progress', ''],
        steps='2 · Steps', addstep='+ Add a step…', nosteps='No steps yet. Add one, or load a ready-made pipeline.', save='Save pipeline', delete='Delete',
        runh='3 · Run', run='Run', pause='Pause', cancel='Stop', retry='Retry failed', clear='Clear list',
        results='Results', zip='Download all (ZIP)', keep='Keep on the shelf',
        shelfh='Add files from the shelf', shelfempty='The shelf is empty. Files you open in PDF Studio, Photo Studio or the Scanner appear here.', add='Add selected', close='Cancel',
        notes=['Steps run in the order shown. A step only touches the files it is for (PDF steps skip pictures, and the other way round).', '“Join everything into one PDF” waits for every file; steps after it run on the joined file.', 'Pipelines are saved in this browser. Passwords are never saved.'],
    ),
    'th': dict(
        title='ทำงานกับ PDF และรูปภาพทีละหลายไฟล์ ฟรี ปลอดภัย ในเบราว์เซอร์',
        desc='ทำขั้นตอนเดียวกันกับ PDF และรูปภาพหลายไฟล์พร้อมกัน ลดขนาด ใส่ลายน้ำ ใส่เลขหน้า OCR แปลงไฟล์ ปรับขนาด ใส่รหัสผ่าน รวมไฟล์ ดูความคืบหน้าทีละไฟล์ ลองใหม่ได้ ดาวน์โหลดเป็น ZIP ไม่มีการอัปโหลด',
        h1='ทำทีละหลายไฟล์ ด้วยขั้นตอนชุดเดียว',
        lead='เพิ่มไฟล์ PDF และรูปภาพ เลือกขั้นตอน แล้วกดเริ่มทำ ทุกไฟล์ประมวลผลเบื้องหลังในเครื่องนี้ หน้าเว็บจึงยังใช้งานได้ตามปกติ และไม่มีการอัปโหลดไฟล์',
        files='1 · ไฟล์', drop='ลากไฟล์ PDF และรูปภาพมาวางที่นี่ หรือคลิกเพื่อเลือก', drop2='PDF, JPG, PNG, WebP, HEIC, TIFF, GIF, BMP ได้ไม่จำกัดจำนวน', shelf='เพิ่มจากชั้นเก็บไฟล์',
        nofiles='ยังไม่มีไฟล์', col=['ไฟล์', 'ขนาด', 'สถานะ', 'ความคืบหน้า', ''],
        steps='2 · ขั้นตอน', addstep='+ เพิ่มขั้นตอน…', nosteps='ยังไม่มีขั้นตอน เพิ่มเอง หรือเลือกชุดขั้นตอนสำเร็จรูป', save='บันทึกชุดขั้นตอน', delete='ลบ',
        runh='3 · เริ่มทำ', run='เริ่มทำ', pause='พัก', cancel='หยุด', retry='ลองใหม่เฉพาะที่ไม่สำเร็จ', clear='ล้างรายการ',
        results='ผลลัพธ์', zip='ดาวน์โหลดทั้งหมด (ZIP)', keep='เก็บไว้บนชั้นเก็บไฟล์',
        shelfh='เพิ่มไฟล์จากชั้นเก็บไฟล์', shelfempty='ชั้นเก็บไฟล์ว่าง ไฟล์ที่เปิดใน PDF Studio, Photo Studio หรือสแกนเอกสารจะแสดงที่นี่', add='เพิ่มที่เลือก', close='ยกเลิก',
        notes=['ทำตามลำดับที่แสดง แต่ละขั้นตอนทำเฉพาะไฟล์ที่เกี่ยวข้อง (ขั้นตอน PDF จะข้ามรูปภาพ และกลับกัน)', '“รวมทุกไฟล์เป็น PDF เดียว” จะรอจนทุกไฟล์เสร็จ ขั้นตอนหลังจากนั้นทำกับไฟล์ที่รวมแล้ว', 'ชุดขั้นตอนบันทึกไว้ในเบราว์เซอร์นี้ ไม่บันทึกรหัสผ่าน'],
    ),
}


def batch_page(lang):
    d = BATCH[lang]; depth = 1 if lang == 'en' else 2
    canon = 'batch/' if lang == 'en' else 'th/batch/'
    other = '../th/batch/' if lang == 'en' else '../../batch/'
    alt = [('en', 'batch/'), ('th', 'th/batch/'), ('x-default', 'batch/')]
    cols = ''.join(f'<th scope="col">{c}</th>' for c in d['col'])
    notes = ''.join(f'<li>{html.escape(n)}</li>' for n in d['notes'])
    up = '../' * depth
    return head(lang, depth, d['title'], d['desc'], canon, alt, '  <meta name="batch-worker" content="/assets/js/batch-worker.js?v=2" />\n') + f"""
<body>
{header(lang, depth, 'batch/', other)}
<main id="b-app" class="st-page">
  <h1 class="st-h1">{d['h1']}</h1>
  <p class="st-lead">{d['lead']}</p>
  <p><span id="b-msg" class="st-chip" hidden role="status"></span></p>
  <div style="display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,26rem),1fr));align-items:start;margin-top:.75rem">
    <section class="st-card st-edge" aria-labelledby="b-h-files">
      <div style="display:flex;align-items:center;gap:.5rem;flex-wrap:wrap"><h2 id="b-h-files" style="margin:0;font-size:1.05rem;flex:1">{d['files']}</h2><span id="b-count" class="st-muted" style="font-size:.85rem"></span><button type="button" id="b-fromshelf" class="st-btn st-sm">{d['shelf']}</button></div>
      <div id="b-drop" class="st-drop" role="button" tabindex="0" style="margin-top:.75rem"><strong>{d['drop']}</strong><div class="st-muted" style="font-size:.85rem;margin-top:.25rem">{d['drop2']}</div><input type="file" id="b-file" multiple hidden accept="application/pdf,.pdf,image/*,.heic,.heif,.tif,.tiff" /></div>
      <p id="b-empty" class="st-muted" style="font-size:.9rem">{d['nofiles']}</p>
      <div id="b-table" hidden style="overflow-x:auto;margin-top:.5rem"><table class="st-table"><thead><tr>{cols}</tr></thead><tbody id="b-list"></tbody></table></div>
    </section>
    <div style="display:grid;gap:1rem">
      <section class="st-card st-edge" aria-labelledby="b-h-steps">
        <h2 id="b-h-steps" style="margin:0;font-size:1.05rem">{d['steps']}</h2>
        <div style="display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.75rem">
          <select id="b-preset" class="st-select" style="flex:1;min-width:12rem" aria-label="Pipelines"></select>
          <button type="button" id="b-savepreset" class="st-btn st-sm">{d['save']}</button>
          <button type="button" id="b-delpreset" class="st-btn st-sm st-danger" disabled>{d['delete']}</button>
        </div>
        <div id="b-steps" style="display:grid;gap:.6rem;margin-top:.75rem"></div>
        <p id="b-nosteps" class="st-muted" style="font-size:.9rem">{d['nosteps']}</p>
        <select id="b-addstep" class="st-select" style="margin-top:.5rem;width:100%" aria-label="{d['addstep']}"><option value="">{d['addstep']}</option></select>
        <ul class="st-muted" style="font-size:.8rem;margin:.75rem 0 0;padding-left:1.1rem">{notes}</ul>
      </section>
      <section class="st-card st-edge" aria-labelledby="b-h-run">
        <h2 id="b-h-run" style="margin:0;font-size:1.05rem">{d['runh']}</h2>
        <div style="display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.75rem">
          <button type="button" id="b-run" class="st-btn st-primary" disabled>{d['run']}</button>
          <button type="button" id="b-pause" class="st-btn" disabled>{d['pause']}</button>
          <button type="button" id="b-cancel" class="st-btn" disabled>{d['cancel']}</button>
          <button type="button" id="b-retry" class="st-btn" disabled>{d['retry']}</button>
          <button type="button" id="b-clear" class="st-btn st-danger" disabled>{d['clear']}</button>
        </div>
        <div id="b-overall" class="st-bar" style="margin-top:.9rem"><i></i></div>
        <p id="b-summary" class="st-muted" style="font-size:.85rem;margin:.4rem 0 0" aria-live="polite"></p>
        <div id="b-results" hidden style="margin-top:1rem;border-top:1px solid var(--line);padding-top:.8rem">
          <div style="display:flex;flex-wrap:wrap;gap:.5rem;align-items:center"><strong style="flex:1">{d['results']}</strong><span id="b-restitle" class="st-muted" style="font-size:.85rem"></span></div>
          <div style="display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.6rem"><button type="button" id="b-zip" class="st-btn st-primary">{d['zip']}</button><button type="button" id="b-keep" class="st-btn">{d['keep']}</button></div>
          <ul id="b-reslist" style="list-style:none;padding:0;margin:.75rem 0 0;max-height:22rem;overflow:auto;font-size:.88rem"></ul>
        </div>
      </section>
    </div>
  </div>
  <dialog id="b-shelfdlg" style="border:1px solid var(--line);border-radius:6px;padding:1.1rem;max-width:34rem;width:92vw">
    <h2 style="margin:0 0 .5rem;font-size:1.05rem">{d['shelfh']}</h2>
    <p id="b-shelfempty" class="st-muted" hidden>{d['shelfempty']}</p>
    <div id="b-shelflist" style="max-height:50vh;overflow:auto"></div>
    <div style="display:flex;gap:.5rem;justify-content:flex-end;margin-top:.8rem"><button type="button" id="b-shelfcancel" class="st-btn">{d['close']}</button><button type="button" id="b-shelfadd" class="st-btn st-primary">{d['add']}</button></div>
  </dialog>
</main>
{footer(lang, depth)}
<script src="{up}assets/js/batch.js?v=1"></script>
</body>
</html>
"""


MYDATA = {
    'en': dict(
        title='Your Data on This Device — upmypdf',
        desc='See and clear everything upmypdf keeps in this browser: the file shelf, recent files, your fonts, saved pipelines and settings. Nothing is stored on a server.',
        h1='Your data on this device',
        lead='upmypdf never uploads your files. To let you pick up where you left off, some things are kept in this browser only. Here is all of it — remove any of it, or everything.',
        usage='Storage used by this site in this browser', persist='Keep stored files even when the device is low on space', clearall='Remove everything', confirm='Remove every file, list and setting upmypdf keeps in this browser? This cannot be undone.',
        shelf='File shelf', shelfhelp='Files opened or made in PDF Studio, Photo Studio, the Scanner and Batch, so another studio can open them without choosing them again.', shelfon='Keep files on the shelf',
        recent='Recent files (PDF Studio)', recenthelp='The PDF Studio’s recent list. Where the browser allows, only a link to the file on your disk is kept, not a copy.',
        fonts='Fonts you added', fontshelp='Font files you gave PDF Studio so edited text matches your documents.',
        other='Saved settings', otherhelp='Tool presets, saved Batch pipelines and preferences such as recent-files on/off.',
        handoff='A file waiting to be opened by the next tool', empty='Nothing stored.', remove='Remove', open='Open', pin='Keep', unpin='Unpin', all='Remove all', none='—',
        col=['Name', 'Size', 'Kept since', ''],
        cookies='Analytics and advertising cookies are set by Google on most pages of this site. They never receive your files. See the privacy policy.',
    ),
    'th': dict(
        title='ข้อมูลของคุณในเครื่องนี้ — upmypdf',
        desc='ดูและลบทุกอย่างที่ upmypdf เก็บไว้ในเบราว์เซอร์นี้ ชั้นเก็บไฟล์ ไฟล์ล่าสุด ฟอนต์ ชุดขั้นตอน และการตั้งค่า ไม่มีข้อมูลใดเก็บบนเซิร์ฟเวอร์',
        h1='ข้อมูลของคุณในเครื่องนี้',
        lead='upmypdf ไม่อัปโหลดไฟล์ของคุณ เพื่อให้ทำงานต่อได้สะดวก บางอย่างจึงเก็บไว้ในเบราว์เซอร์นี้เท่านั้น ด้านล่างคือทั้งหมด ลบรายการใดก็ได้ หรือลบทั้งหมด',
        usage='พื้นที่ที่เว็บนี้ใช้ในเบราว์เซอร์นี้', persist='เก็บไฟล์ไว้แม้พื้นที่ในเครื่องเหลือน้อย', clearall='ลบทั้งหมด', confirm='ลบไฟล์ รายการ และการตั้งค่าทั้งหมดที่ upmypdf เก็บไว้ในเบราว์เซอร์นี้? ไม่สามารถย้อนกลับได้',
        shelf='ชั้นเก็บไฟล์', shelfhelp='ไฟล์ที่เปิดหรือสร้างใน PDF Studio, Photo Studio, สแกนเอกสาร และทำทีละหลายไฟล์ เพื่อให้สตูดิโออื่นเปิดได้โดยไม่ต้องเลือกไฟล์ใหม่', shelfon='เก็บไฟล์บนชั้นเก็บไฟล์',
        recent='ไฟล์ล่าสุด (PDF Studio)', recenthelp='รายการไฟล์ล่าสุดของ PDF Studio ถ้าเบราว์เซอร์รองรับ จะเก็บเพียงลิงก์ไปยังไฟล์ในเครื่อง ไม่ใช่สำเนา',
        fonts='ฟอนต์ที่คุณเพิ่ม', fontshelp='ไฟล์ฟอนต์ที่ให้ PDF Studio ใช้ เพื่อให้ข้อความที่แก้ไขตรงกับเอกสาร',
        other='การตั้งค่าที่บันทึกไว้', otherhelp='ค่าที่บันทึกของเครื่องมือ ชุดขั้นตอนของการทำทีละหลายไฟล์ และการตั้งค่าอื่น ๆ',
        handoff='ไฟล์ที่รอให้เครื่องมือถัดไปเปิด', empty='ไม่มีข้อมูลที่เก็บไว้', remove='ลบ', open='เปิด', pin='เก็บไว้', unpin='เลิกเก็บ', all='ลบทั้งหมด', none='—',
        col=['ชื่อ', 'ขนาด', 'เก็บตั้งแต่', ''],
        cookies='คุกกี้เพื่อการวิเคราะห์และโฆษณาของ Google ถูกตั้งไว้ในหน้าส่วนใหญ่ของเว็บนี้ ซึ่งไม่ได้รับไฟล์ของคุณ ดูนโยบายความเป็นส่วนตัว',
    ),
}


def mydata_page(lang):
    d = MYDATA[lang]; depth = 1 if lang == 'en' else 2
    canon = 'my-data/' if lang == 'en' else 'th/my-data/'
    other = '../th/my-data/' if lang == 'en' else '../../my-data/'
    alt = [('en', 'my-data/'), ('th', 'th/my-data/'), ('x-default', 'my-data/')]
    up = '../' * depth
    cols = ''.join(f'<th scope="col">{c}</th>' for c in d['col'])
    strings = json.dumps({k: d[k] for k in ['empty', 'remove', 'open', 'pin', 'unpin', 'all', 'none', 'confirm']}, ensure_ascii=False)

    def sect(key, helpkey, extra=''):
        return f"""    <section class="st-card st-edge" aria-labelledby="md-h-{key}">
      <div style="display:flex;flex-wrap:wrap;gap:.5rem;align-items:center"><h2 id="md-h-{key}" style="margin:0;font-size:1.05rem;flex:1">{d[key]}</h2><span id="md-n-{key}" class="st-muted" style="font-size:.85rem"></span><button type="button" class="st-btn st-sm st-danger" data-clear="{key}">{d['all']}</button></div>
      <p class="st-muted" style="font-size:.85rem;margin:.3rem 0 .6rem">{d[helpkey]}</p>{extra}
      <div style="overflow-x:auto"><table class="st-table"><thead><tr>{cols}</tr></thead><tbody id="md-{key}"></tbody></table></div>
    </section>"""
    return head(lang, depth, d['title'], d['desc'], canon, alt) + f"""
<body>
{header(lang, depth, '', other)}
<main id="md-app" class="st-page" data-strings='{html.escape(strings, quote=True)}'>
  <h1 class="st-h1">{d['h1']}</h1>
  <p class="st-lead">{d['lead']}</p>
  <section class="st-card" style="margin-top:1rem;display:flex;flex-wrap:wrap;gap:1rem;align-items:center">
    <div style="flex:1;min-width:14rem"><div class="st-label">{d['usage']}</div><div id="md-usage" style="font-size:1.4rem;font-weight:700">…</div><div class="st-bar" style="margin-top:.4rem;max-width:22rem"><i id="md-usagebar"></i></div></div>
    <label style="display:flex;gap:.5rem;align-items:center;font-size:.9rem"><input type="checkbox" id="md-persist" /> {d['persist']}</label>
    <button type="button" id="md-clearall" class="st-btn st-danger">{d['clearall']}</button>
  </section>
  <div style="display:grid;gap:1rem;margin-top:1rem">
{sect('shelf', 'shelfhelp', f'<label style="display:flex;gap:.5rem;align-items:center;font-size:.9rem;margin-bottom:.4rem"><input type="checkbox" id="md-shelfon" /> {d["shelfon"]}</label>')}
{sect('recent', 'recenthelp')}
{sect('fonts', 'fontshelp')}
{sect('other', 'otherhelp')}
  </div>
  <p class="st-muted" style="font-size:.85rem;margin-top:1rem">{d['cookies']} <a href="{up}privacy-policy/">{'นโยบายความเป็นส่วนตัว' if lang == 'th' else 'Privacy policy'}</a></p>
</main>
{footer(lang, depth)}
<script src="{up}assets/js/mydata.js?v=1"></script>
</body>
</html>
"""


def write(rel, text):
    p = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)
    print('wrote', rel)


if __name__ == '__main__':
    write('batch/index.html', batch_page('en'))
    write('th/batch/index.html', batch_page('th'))
    write('my-data/index.html', mydata_page('en'))
    write('th/my-data/index.html', mydata_page('th'))
