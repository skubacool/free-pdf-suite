"""The tool pages rebuilt from the old full copies: each one still does its job with a real file. Parts: a | b | c."""
import io, os, sys, zipfile, fitz
from PIL import Image, ImageDraw
from helpers import BASE, OUT, check, finish, browser, NetLog, js_errors, wait_for
PART = sys.argv[1] if len(sys.argv) > 1 else ''; D = os.path.join(OUT, 'lean' + PART); os.makedirs(D, exist_ok=True); f = lambda n: os.path.join(D, n)
im = Image.new('RGB', (300, 200), 'white'); ImageDraw.Draw(im).ellipse((50, 30, 250, 170), fill='#1F5FBF')
for e in ('png', 'webp', 'tiff', 'gif', 'bmp', 'jpg'): im.save(f('p.' + e))
open(f('p.svg'), 'w').write('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><circle cx="150" cy="100" r="70" fill="#1F5FBF"/></svg>')
d = fitz.open()
for i in range(4):
    p = d.new_page()
    if i != 2: p.insert_text((72, 90), f'Page number {i + 1} with words', fontsize=18)
d[0].insert_link({'kind': fitz.LINK_URI, 'from': fitz.Rect(70, 70, 300, 100), 'uri': 'https://example.com/a'}); w = fitz.Widget(); w.field_name = 'fullname'; w.field_type = fitz.PDF_WIDGET_TYPE_TEXT; w.rect = fitz.Rect(72, 200, 300, 225); d[0].add_widget(w); d.embfile_add('note.txt', b'hello'); d.save(f('d.pdf'))
pages = lambda b: fitz.open(stream=b, filetype='pdf').page_count; names = lambda b: zipfile.ZipFile(io.BytesIO(b)).namelist(); text = lambda b: ''.join(p.get_text() for p in fitz.open(stream=b, filetype='pdf'))
T = [('remove-blank-pages', 'removeblank', 'd.pdf', lambda b: pages(b) == 3), ('create-booklet-pdf', 'booklet', 'd.pdf', lambda b: pages(b) == 2), ('split-pdf-horizontally', 'split-horiz', 'd.pdf', lambda b: pages(b) == 8), ('divide-pdf-pages', 'divide', 'd.pdf', lambda b: len(names(b)) == 4), ('single-long-page', 'longpage', 'd.pdf', lambda b: pages(b) == 1), ('add-cover-page', 'addcover', 'd.pdf', lambda b: pages(b) == 5), ('html-to-pdf', 'html2pdf', None, lambda b: pages(b) >= 1),
     ('png-to-pdf', 'png2pdf', 'p.png', lambda b: pages(b) == 1), ('webp-to-pdf', 'webp2pdf', 'p.webp', lambda b: pages(b) == 1), ('tiff-to-pdf', 'tiff2pdf', 'p.tiff', lambda b: pages(b) == 1), ('gif-to-pdf', 'gif2pdf', 'p.gif', lambda b: pages(b) == 1), ('bmp-to-pdf', 'bmp2pdf', 'p.bmp', lambda b: pages(b) == 1), ('svg-to-pdf', 'svg2pdf', 'p.svg', lambda b: pages(b) == 1),
     ('markdown-to-pdf', 'md2pdf', None, lambda b: pages(b) >= 1), ('xml-to-pdf', 'xml2pdf', None, lambda b: pages(b) >= 1), ('pdf-to-webp', 'pdf2webp', 'd.pdf', lambda b: len(names(b)) == 4), ('pdf-form-filler', 'formfiller', 'd.pdf', lambda b: pages(b) == 4), ('add-image-to-pdf', 'addimage', ['d.pdf', 'p.png'], lambda b: len(fitz.open(stream=b, filetype='pdf')[0].get_images()) == 1), ('change-pdf-bg-color', 'bgcolor', 'd.pdf', lambda b: pages(b) == 4), ('flip-mirror-pdf', 'flip', 'd.pdf', lambda b: pages(b) == 4),
     ('pdf-to-scanned-look', 'scanned', 'd.pdf', lambda b: pages(b) == 4), ('embed-files-in-pdf', 'embedfile', ['d.pdf', 'p.png'], lambda b: fitz.open(stream=b, filetype='pdf').embfile_count() >= 1), ('extract-pdf-attachments', 'extractfiles', 'd.pdf', lambda b: 'note.txt' in names(b)), ('pdf-link-inspector', 'links', 'd.pdf', lambda b: pages(b) == 4), ('pdf-dimensions', 'dimensions', 'd.pdf', lambda b: pages(b) == 4), ('pdf-inspector', 'inspect', 'd.pdf', None)]
if PART: T = T[('abc'.index(PART))::3]
with browser() as ctx:
    for slug, k, src, good in T:
        page = ctx.new_page(); errs = js_errors(page); page.goto(BASE + slug + '/')
        try:
            if src:
                ins = page.locator(f'#panel-{k} input[type=file]')
                for i, n in enumerate(src if isinstance(src, list) else [src]): ins.nth(i).set_input_files(f(n))
            if slug == 'markdown-to-pdf': page.fill('#text-md2pdf', '# Title\n\nSome **bold** words\n\n* one\n* two')
            if slug == 'xml-to-pdf': page.fill('#code-xml2pdf', '<report><title>Stock</title><item><name>Pen</name></item></report>')
            page.wait_for_timeout(500); btn = page.locator(f'#btn-{k}'); wait_for(page, f"!document.getElementById('btn-{k}').disabled", 10000); btn.click()
            if good is None: check(wait_for(page, f"document.getElementById('panel-{k}').innerText.includes('Helvetica') || /Pages?/.test(document.getElementById('res-{k}').innerText)", 15000), slug)
            else:
                dl = page.get_by_text('Download All as ZIP') if slug == 'extract-pdf-attachments' else page.locator(f'#dl-{k}'); dl.wait_for(state='visible', timeout=12000)
                with page.expect_download() as x: dl.click()
                b = open(x.value.path(), 'rb').read(); check(good(b), f'{slug} ({len(b)} bytes)')
        except Exception as e: check(False, f'{slug}: {str(e)[:60]!r} | {page.inner_text(f"#panel-{k}")[-200:]!r}')
        check(not errs, f'{slug}: no script errors {errs[:2]}') if errs else None; page.close()
    if PART in ('', 'b'):
        page = ctx.new_page(); page.goto(BASE + '#merge'); page.wait_for_url('**/merge-pdf/', timeout=15000); check(page.locator('h1').count() > 0, 'old links such as /#merge reach the tool page')
finish('test_lean')
