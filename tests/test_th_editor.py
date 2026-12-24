"""The Thai versions of PDF Editor, Sign PDF, PDF to Excel, Compress to Size and Scan to PDF. Parts: editor | tools."""
import os, re, sys, fitz, openpyxl
from PIL import Image, ImageDraw
from helpers import BASE, OUT, check, finish, browser, NetLog, js_errors, wait_for
PART = sys.argv[1] if len(sys.argv) > 1 else ''; D = os.path.join(OUT, 'thed' + PART); os.makedirs(D, exist_ok=True); f = lambda n: os.path.join(D, n)
WORDS = ['Name', 'Open', 'Delete', 'Page 2', 'Comments']   # also words of the menus: the document must keep them in English
d = fitz.open(); p = d.new_page()
for i, w in enumerate(WORDS): p.insert_text((72, 100 + i * 40), w, fontsize=16)
p = d.new_page(); [p.insert_text((72 + c * 150, 100 + r * 30), t, fontsize=12) for r, row in enumerate([['Item', 'Qty', 'Price'], ['Pen', '3', '45'], ['Book', '2', '180']]) for c, t in enumerate(row)]; d.save(f('d.pdf'))
im = Image.effect_noise((1600, 2200), 60).convert('RGB'); im.save(f('n.jpg'), quality=95); b = fitz.open(); [b.new_page().insert_image(fitz.Rect(0, 0, 595, 842), filename=f('n.jpg')) for _ in range(2)]; b.save(f('big.pdf'))
im = Image.new('RGB', (1200, 1600), '#555'); g = ImageDraw.Draw(im); g.rectangle((150, 150, 1050, 1450), fill='white'); [g.line((250, 300 + i * 90, 950, 300 + i * 90), fill='black', width=8) for i in range(10)]; im.save(f('photo.jpg'))
if PART in ('', 'editor'):
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); net = NetLog(page); page.goto(BASE + 'th/pdf-editor/'); page.set_input_files('#pe-file', f('d.pdf')); check(wait_for(page, "document.querySelectorAll('.pe-line').length>=5", 30000), 'the PDF opens'); page.wait_for_timeout(800)
        line = page.locator('.pe-line').nth(1); line.dblclick(); ed = page.locator('.pe-edit'); ed.wait_for(); check(ed.inner_text().strip() == 'Open', f'words of the document stay as they are: {ed.inner_text()}'); page.keyboard.press('Control+a'); page.keyboard.type('Cancel ก่อน'); page.keyboard.press('Control+Enter'); page.wait_for_timeout(2500)
        body = page.inner_text('body'); check('ยังไม่ได้บันทึก' in body or 'ย้อนกลับ' in page.get_attribute('#pe-undo', 'title'), 'state shown in Thai')
        with page.expect_download() as dl: page.click('#pe-download')
        dl.value.save_as(f('out.pdf')); t = fitz.open(f('out.pdf'))[0].get_text(); check('Cancel ก่อน' in t and all(w in t for w in ('Name', 'Delete', 'Page 2', 'Comments')), f'saved text {t!r}'); page.wait_for_timeout(400)
        page.locator('.pe-line').nth(3).click(button='right'); page.wait_for_selector('.pe-ctx'); menu = page.inner_text('.pe-ctx'); left = re.findall(r'^[A-Z][a-z]+ [a-z ]{3,}', menu, re.M); check('แก้ข้อความ' in menu and not left, f'right-click menu in Thai {left}'); page.keyboard.press('Escape')
        check(page.evaluate("[...document.querySelectorAll('option')].filter(o=>/[ก-๙]/.test(o.value)).length") == 0, 'choices keep the values the scripts rely on'); page.keyboard.press('Control+f'); page.wait_for_timeout(400); page.screenshot(path=f('editor.png')); vis = page.evaluate("(()=>{const o=[];const w=document.createTreeWalker(document.body,4);while(w.nextNode()){const n=w.currentNode,e=n.parentElement;if(e.offsetParent&&!e.closest('script,style,.ad-box,.ad-frame-side,[class*=ad-],.pe-ov,.pe-dt,.pe-docname,kbd,footer,.lang-switch')&&/[a-z]{4}/.test(n.data)&&!/[ก-๙]/.test(n.data))o.push(n.data.trim())}return [...new Set(o)]})()"); check(len([v for v in vis if v not in ('upmypdf', 'English')]) == 0, f'English left on the screen: {vis}')
        check(not net.uploads(), 'nothing uploaded'); check(not errs, f'no script errors {errs[:3]}')
if PART in ('', 'tools'):
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); shown = lambda k: wait_for(page, f"!document.querySelector('#res-{k}').classList.contains('hidden')", 40000)
        def left(k): v = [t for t in page.evaluate("k=>{const c=document.querySelector('#panel-'+k);const h=[...c.querySelectorAll('.ad-box')];h.forEach(x=>x.style.display='none');const t=c.innerText;h.forEach(x=>x.style.display='');return t}", k).split('\n') if re.search('[A-Za-z]{4}', t) and not re.search('[ก-๙]', t) and t not in ('Letter', 'English')]; check(not v, f'{k}: English left {v}')
        def save(k, n):
            with page.expect_download() as dl: page.click(f'#dl-{k}')
            dl.value.save_as(f(n)); return f(n)
        page.goto(BASE + 'th/sign-pdf/'); page.set_input_files('#file-sign', f('d.pdf')); page.wait_for_timeout(1200); page.get_by_text('⌨️ พิมพ์').click(); page.get_by_placeholder('พิมพ์ชื่อของคุณ').fill('Somchai'); page.wait_for_timeout(500); c = page.locator('#panel-sign canvas.preview-canvas'); bb = c.bounding_box(); c.click(position={'x': bb['width'] * .5, 'y': bb['height'] * .7}); page.wait_for_timeout(300); left('sign'); page.click('#btn-sign'); shown('sign'); s = fitz.open(save('sign', 's.pdf')); check(len(s[0].get_images()) >= 1 and s.page_count == 2, 'Sign PDF places the signature')
        page.goto(BASE + 'th/pdf-to-excel/'); page.set_input_files('#file-pdf2excel', f('d.pdf')); page.click('#btn-pdf2excel'); shown('pdf2excel'); left('pdf2excel'); wb = openpyxl.load_workbook(save('pdf2excel', 'x.xlsx')); check(any('Book' in [str(c) for c in r] for r in wb.worksheets[1].iter_rows(values_only=True)), 'PDF to Excel gives the table')
        page.goto(BASE + 'th/compress-pdf-to-size/'); page.set_input_files('#file-targetsize', f('big.pdf')); page.locator('#panel-targetsize input[type=number]').first.fill('1'); page.click('#btn-targetsize'); shown('targetsize'); left('targetsize'); n = os.path.getsize(save('targetsize', 'c.pdf')); check(n <= 1024 * 1024, f'under 1 MB: {n} from {os.path.getsize(f("big.pdf"))}')
        page.goto(BASE + 'th/scan-to-pdf/'); page.set_input_files('#file-scan', f('photo.jpg')); page.wait_for_timeout(3000); left('scan'); page.click('#btn-scan'); shown('scan'); check(fitz.open(save('scan', 'sc.pdf')).page_count == 1, 'Scan to PDF makes a PDF'); check(not errs, f'no script errors {errs[:3]}')
finish('test_th_editor')
