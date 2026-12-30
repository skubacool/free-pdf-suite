"""The Thai tool pages made from tools/th_text.py: each is used with a real file, gives its file, and shows no English sentence on the way."""
import re, os, sys, zipfile
from helpers import browser, check, finish, sample_pdf, sample_image, BASE, OUT, wait_for, NetLog, js_errors
sys.path.insert(0, os.path.join(os.path.dirname(OUT), '..', 'tools'))
import th_text
pdf = sample_pdf(os.path.join(OUT, 'th_a.pdf'), pages=3, image=True); img = sample_image(os.path.join(OUT, 'th_a.jpg')); png = sample_image(os.path.join(OUT, 'th_a.png'), 600, 400); webp = sample_image(os.path.join(OUT, 'th_a.webp'), 600, 400)
import fitz, docx, openpyxl
d = docx.Document(); d.add_heading('รายงานประจำเดือน', 1); d.add_paragraph('ข้อความทดสอบภาษาไทย ที่นี่'); word = os.path.join(OUT, 'th_a.docx'); d.save(word)
w = openpyxl.Workbook(); w.active.append(['รายการ', 'จำนวน']); w.active.append(['กระดาษ', 12]); xls = os.path.join(OUT, 'th_a.xlsx'); w.save(xls)
form = os.path.join(OUT, 'th_form.pdf'); f = fitz.open(); g = f.new_page(); x = fitz.Widget(); x.field_name = 'name'; x.field_type = fitz.PDF_WIDGET_TYPE_TEXT; x.rect = fitz.Rect(72, 72, 300, 96); g.add_widget(x); f.save(form)
blank = os.path.join(OUT, 'th_blank.pdf'); f = fitz.open(pdf); f.new_page(); f.save(blank)
FILES = {'word-to-pdf': word, 'excel-to-pdf': xls, 'png-to-pdf': png, 'webp-to-pdf': webp, 'heic-to-jpg': webp, 'pdf-form-filler': form, 'remove-blank-pages': blank, 'merge-images': [img, png], 'image-collage': [img, png], 'text-to-pdf': None, 'html-to-pdf': None, 'qr-code-generator': None}
IMAGES = {'remove-image-background', 'resize-image', 'crop-image', 'convert-image', 'compress-image-to-size', 'image-to-text', 'watermark-image', 'rotate-image', 'circle-crop-image'}
SKIP_RUN = {'remove-image-background', 'edit-pdf-text', 'create-pdf-form', 'digital-signature-pdf', 'find-and-redact-pdf'}  # own tests use these; here only the page is read
FILL = {'delete-pages-pdf': ("#panel-delete input[type=text]", '2'), 'watermark-pdf': ("#panel-watermark input[type=text]", 'สำเนา'), 'add-header-footer': ("#panel-headfoot input[type=text]", 'รายงาน {n}'), 'crop-pdf': ('#crop-top', '5'), 'text-to-pdf': ('#panel-text2pdf textarea', 'สวัสดี ที่นี่'), 'qr-code-generator': ('#panel-qrcode input[type=text], #panel-qrcode textarea', 'https://example.com/a'), 'add-cover-page': ('#title-addcover', 'รายงาน'), 'watermark-image': ("#panel-imgwatermark input[type=text]", 'ร้านของฉัน'), 'compress-image-to-size': ("#panel-imgtargetsize input[type=number]", '60'), 'type-on-pdf': ('#text-input', 'ทดสอบ')}
ENGLISH = """(k) => { const o = [], w = document.createTreeWalker(document.querySelector('#panel-' + k), 4); while (w.nextNode()) { const n = w.currentNode, e = n.parentElement; if (e.closest('script,style,textarea,[data-no-th],.ad-box,svg') || !(e.tagName === 'OPTION' ? e.closest('select') : e).getClientRects().length) continue; const t = n.data.replace(/\\s+/g, ' ').trim(); if (/[A-Za-z]{3,} [A-Za-z]{2,}/.test(t) && !/[ก-๙]/.test(t) && !/th_/.test(t)) o.push(t.slice(0, 90)); } return o; }"""
only = sys.argv[1:]
with browser() as ctx:
    page = ctx.new_page(); net = NetLog(page); errs = js_errors(page)
    for slug in th_text.P:
        if only and slug not in only: continue
        page.goto(f'{BASE}th/{slug}/', wait_until='load'); k = page.evaluate("document.body.dataset.defaultTool || document.querySelector('[data-default-tool]').dataset.defaultTool")
        page.wait_for_selector(f'#panel-{k}', state='visible', timeout=20000); page.wait_for_timeout(400); left = set(page.evaluate(ENGLISH, k)); done = 'read only'
        try:
            src = FILES[slug] if slug in FILES else img if slug in IMAGES else pdf
            if src: page.locator(f'#panel-{k} input[type=file]').first.set_input_files(src); page.wait_for_timeout(1500)
            if slug == 'seal-pdf': page.set_input_files('#seal-img-input', png); page.wait_for_timeout(500)
            if slug == 'pdf-letterhead-overlay': page.locator(f'#panel-{k} input[type=file]').nth(1).set_input_files(png)
            if slug in FILL: page.locator(FILL[slug][0]).first.fill(FILL[slug][1])
            if slug in ('seal-pdf', 'type-on-pdf', 'redact-pdf', 'crop-image'):
                c = page.locator(f'#panel-{k} canvas:visible').first; c.scroll_into_view_if_needed(); b = c.bounding_box(); page.mouse.move(b['x'] + 60, b['y'] + 60); page.mouse.down(); page.mouse.move(b['x'] + 160, b['y'] + 140, steps=5); page.mouse.up(); page.wait_for_timeout(300)
            left |= set(page.evaluate(ENGLISH, k))
            if slug not in SKIP_RUN:
                btn = page.locator(f'#btn-{k}'); btn.scroll_into_view_if_needed(); btn.click()
                sel = "[...document.querySelectorAll('#panel-%s textarea')].some((t) => t.value.length > 3)" % k if slug == 'image-to-text' else "!!document.querySelector('#dl-%s') && document.querySelector('#dl-%s').getClientRects().length > 0" % (k, k)
                done = wait_for(page, sel, 90000) is True; page.wait_for_timeout(300); left |= set(page.evaluate(ENGLISH, k))
        except Exception as e: done = f'error {str(e)[:160]}'
        check(done in (True, 'read only') and not left, f'{slug}: {done} {sorted(left)}')
        if slug in ('word-to-pdf', 'remove-image-background', 'crop-image'): page.screenshot(path=os.path.join(OUT, f'th_{slug}.png'), full_page=False)
    check(not errs, f'no script errors {errs[:3]}')
    check(not net.uploads(), 'no uploads')
finish('test_th_tools')
