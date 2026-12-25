"""The home page: open any file, saved tools, groups, the search window, and the group pages.
Parts: file | mine | pages | iphone."""
import io, json, os, re, sys, zipfile
import fitz, openpyxl
from PIL import Image
import helpers
from helpers import BASE, OUT, finish, browser, NetLog, js_errors, wait_for, settle
PART = sys.argv[1] if len(sys.argv) > 1 else ''
D = os.path.join(OUT, 'home' + PART); os.makedirs(D, exist_ok=True); f = lambda n: os.path.join(D, n)
check = lambda ok, msg: helpers.check(ok, str(msg))
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def files():
    for n in ('a', 'b'):
        d = fitz.open(); [d.new_page().insert_text((72, 90), f'Report {n} page {i}') for i in (1, 2)]; d.save(f(f'{n}.pdf')); Image.effect_noise((900, 600), 40).convert('RGB').save(f(f'{n}.jpg'))
    wb = openpyxl.Workbook(); wb.active.append(['Name', 'Amount']); wb.active.append(['Ann', 5]); wb.save(f('t.xlsx')); zipfile.ZipFile(f('z.zip'), 'w').writestr('hello.txt', 'hi')
def ready(page): return wait_for(page, "document.querySelectorAll('.hm-star').length>100")
def act(page, names, slug, th=''):
    """Choose files on the home page, press an action, and arrive at the tool."""
    settle(page); page.goto(BASE + th); ready(page); page.set_input_files('#hm-drop input', [f(n) for n in names]); page.locator(f'[data-act="{slug}"]').click(); page.wait_for_url(f'**/{slug}/**', timeout=20000)
if PART in ('', 'file'):
    files()
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); net = NetLog(page); text = lambda s: wait_for(page, f"document.body.innerText.includes({json.dumps(s, ensure_ascii=False)})", 20000)
        page.goto(BASE); ready(page); page.set_input_files('#hm-drop input', f('a.pdf')); check(page.is_visible('#hm-acts') and page.locator('.hm-act').count() == 12 and 'a.pdf' in page.inner_text('#hm-acts'), 'a PDF shows what can be done'); page.click('#hm-acts .tb-x'); check(page.is_visible('#hm-drop'), 'back to choosing a file')
        act(page, ['a.pdf', 'b.pdf'], 'merge-pdf'); check(text('a.pdf') and text('b.pdf'), 'two PDFs arrive in Merge'); act(page, ['a.pdf'], 'compress-pdf'); check(text('a.pdf'), 'a PDF arrives in Compress'); act(page, ['a.pdf'], 'pdf-editor'); check(wait_for(page, "document.querySelectorAll('canvas').length>0 && document.title.length>0", 20000) and text('a.pdf'), 'a PDF arrives in the editor')
        act(page, ['a.jpg'], 'compress-image'); check(text('a.jpg'), 'a photo arrives in Compress Images'); act(page, ['a.jpg', 'b.jpg'], 'compress-image', 'th/'); check(text('a.jpg') and text('b.jpg'), 'two photos arrive (Thai)'); act(page, ['a.jpg', 'b.jpg'], 'jpg-to-pdf'); check(text('a.jpg') and text('b.jpg'), 'two photos arrive in JPG to PDF')
        act(page, ['t.xlsx'], 'excel-tools'); check(text('t.xlsx'), 'an Excel file arrives'); act(page, ['z.zip'], 'zip-files'); check(text('hello.txt') or text('z.zip'), 'a ZIP arrives')
        cat = json.load(open(os.path.join(ROOT, 'assets', 'tools-en.json'), encoding='utf8')); js = open(os.path.join(ROOT, 'src', 'home.js'), encoding='utf8').read(); sent = set(re.findall(r"'([a-z0-9-]+)'", re.search(r'SENT = new Set\(\[(.*?)\]', js)[1])); acts = set(re.findall(r"\['([a-z0-9-]+)', '", js[js.index('const ACT'):js.index('const SENT')])); by = {t['s']: t for t in cat}
        check(all(a in sent or by[a].get('k') for a in acts), f"every action passes the file on: {[a for a in acts if a not in sent and not by[a].get('k')]}")
        settle(page); page.goto(BASE); ready(page); page.locator('[data-handoff=pdfeditor] input').set_input_files(f('a.pdf')); page.wait_for_url('**/pdf-editor/'); check(text('a.pdf'), 'the PDF Editor card opens the file')
        settle(page); page.goto(BASE); ready(page); page.evaluate("(()=>{const d=new DataTransfer();d.items.add(new File(['x'],'note.docx'));document.body.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:d}))})()"); check('note.docx' in page.inner_text('#hm-acts') and page.locator('.hm-act').count() == 1, 'dropping anywhere works')
        check(not net.uploads(), 'nothing uploaded'); check(not net.bad_hosts(), f'no unknown hosts {net.bad_hosts()}'); check(not errs, f'no script errors {errs[:3]}')
if PART in ('', 'mine'):
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); page.goto(BASE); ready(page); check(page.is_hidden('#hm-mine'), 'new visitor: no empty list')
        page.locator('.hm-groups [data-star="tax-calculator"]').click(); check(page.locator('#hm-mine [data-slug="tax-calculator"]').count() == 1, 'saved with the star'); page.goto(BASE + 'merge-pdf/'); page.click('.tb-star'); check('Saved' in page.inner_text('.tb-star') and page.get_attribute('.tb-star', 'aria-pressed') == 'true', 'saved from the tool page'); page.goto(BASE + 'th/'); ready(page); check(page.locator('#hm-mine .tc').count() == 2, 'the Thai page shows them too'); page.locator('#hm-mine [data-star="merge-pdf"]').click(); check(page.locator('#hm-mine .tc').count() == 1, 'removed again')
        page.goto(BASE); ready(page); page.click('.hm-tabs [data-area=photo]'); vis = page.locator('.hm-group:visible'); check(vis.count() == 1 and 'Photos' in vis.inner_text(), 'one group shown'); n = page.locator('.hm-group:visible .tc:visible').count(); page.click('.hm-group:visible .hm-all'); check(page.locator('.hm-group:visible .tc:visible').count() > n == 8, 'show all'); page.click('.hm-tabs [data-area=all]'); check(page.locator('.hm-group:visible').count() == 9, 'all groups')
        page.goto(BASE + 'bmi-calculator/'); page.keyboard.press('Control+k'); page.wait_for_selector('.tb-row'); check('Your tools' in page.inner_text('.tb-list'), 'search window shows saved tools'); page.fill('#tb-q', 'join files'); check('Merge PDF' in page.locator('.tb-row').first.inner_text(), page.locator('.tb-row').first.inner_text()); page.keyboard.press('ArrowDown'); page.keyboard.press('ArrowUp'); page.keyboard.press('Enter'); page.wait_for_url('**/merge-pdf/'); check(True, 'Enter opens the tool')
        page.keyboard.press('/'); page.wait_for_selector('.tb-row'); page.keyboard.press('Escape'); check(wait_for(page, "!document.querySelector('.tb-dialog')", 3000), 'Esc closes'); page.goto(BASE + 'th/merge-pdf/'); page.click('#tb-open'); page.fill('#tb-q', 'ลดขนาดรูป'); page.wait_for_selector('.tb-row'); check('/th/compress-image/' in page.locator('.tb-row').first.get_attribute('href'), page.locator('.tb-row').first.get_attribute('href')); check(not errs, f'no script errors {errs[:3]}')
def look(ctx, name, slugs):
    page = ctx.new_page(); errs = js_errors(page)
    for s in slugs:
        page.goto(BASE + s); page.wait_for_timeout(500); w, v = page.evaluate('[document.documentElement.scrollWidth, innerWidth]'); check(w <= v, f'{s or "home"} fits the screen {w}/{v}'); hh = page.locator('header').first.bounding_box()['height']; check(hh < 75, f'{s or "home"} header on one line {hh}'); page.screenshot(path=f(f'{name}_{s.replace("/", "_") or "home"}.png'))
    check(not errs, f'no script errors {errs[:3]}')
if PART in ('', 'pages'):
    cat = json.load(open(os.path.join(ROOT, 'tools', 'catalog.json'), encoding='utf8')); icons = open(os.path.join(ROOT, 'assets', 'icons.svg'), encoding='utf8').read()
    for l, p in (('en', 'index.html'), ('th', 'th/index.html')):
        s = open(os.path.join(ROOT, p), encoding='utf8').read(); check(all(f'data-slug="{t["slug"]}"' in s for t in cat), f'{p} lists all {len(cat)} tools'); check(all(f'id="{i}"' in icons for i in re.findall(r'icons\.svg\?v=\d+#([a-z0-9-]+)', s)), 'every icon exists'); [json.loads(x) for x in re.findall(r'<script type="application/ld\+json">(.*?)</script>', s, re.S)]
        bad = [h for h in set(re.findall(r'class="toolcard" href="([^"]+)"', s)) if not os.path.exists(os.path.join(ROOT, h.strip('/'), 'index.html'))]; check(not bad, f'every link has a page {bad}')
    HUBS = ['pdf-tools/', 'photo-tools/', 'money-tools/', 'office-tools/', 'everyday-tools/', 'video-design-tools/']
    with browser(viewport=(1366, 900)) as ctx: look(ctx, 'wide', ['', 'th/', 'money-tools/', 'th/office-tools/', 'merge-pdf/'])
    with browser(viewport=(1024, 768)) as ctx: look(ctx, 'mid', ['', 'th/'])
    with browser(viewport=(360, 740)) as ctx: look(ctx, 'phone', ['', 'th/', 'merge-pdf/'] + HUBS)
if PART in ('', 'iphone') and not os.environ.get('UPMYPDF_ENGINE') and not os.environ.get('CI'):
    files()
    with browser(engine='webkit', mobile='iPhone 13') as ctx:
        look(ctx, 'iphone', ['', 'th/', 'th/money-tools/']); page = ctx.new_page(); act(page, ['a.jpg', 'b.jpg'], 'jpg-to-pdf'); check(wait_for(page, "document.body.innerText.includes('b.jpg')", 15000), 'two photos arrive on iPhone'); act(page, ['a.jpg'], 'compress-image', 'th/'); check(wait_for(page, "document.body.innerText.includes('a.jpg')", 15000), 'photo arrives in Compress Images on iPhone')
finish('test_home')
