"""Tools that write text on a PDF handle several languages at once: every one is printed, none blank."""
import os
from helpers import BASE, OUT, check, finish, browser, js_errors, wait_for, settle, set_files
import fitz

MIX = '发票金额 ภาษาไทย مرحبا 2026'
plain = os.path.join(OUT, 'plain.pdf'); d = fitz.open(); d.new_page(); d.save(plain)
csv = os.path.join(OUT, 'mixed.csv'); open(csv, 'w', encoding='utf-8').write('名称,ชื่อ,الاسم\n发票金额,ใบแจ้งหนี้,الفاتورة\n')
CASES = [  # name, page, tool key, file, what to type
    ('watermark', 'watermark-pdf/', 'watermark', plain, {'#text-watermark': MIX}),
    ('header and footer', 'add-header-footer/', 'headfoot', plain, {'#text-header': MIX, '#text-footer': '中文 ไทย {n}'}),
    ('markdown', 'markdown-to-pdf/', 'md2pdf', None, {'#text-md2pdf': '# ' + MIX + '\n\n' + MIX}),
    ('CSV', 'excel-to-pdf/csv-to-pdf/', 'excel2pdf', csv, {}),
]

with browser() as ctx:
    page = ctx.new_page(); errs = js_errors(page)
    for name, url, key, f, fields in CASES:
        settle(page); page.goto(BASE + url); page.wait_for_load_state('load'); page.wait_for_timeout(1500)
        if f: page.set_input_files('#file-' + key, f); page.wait_for_timeout(1500)
        for sel, v in fields.items(): page.fill(sel, v)
        page.click('#btn-' + key)
        ok = wait_for(page, f"!document.querySelector('#res-{key}').classList.contains('hidden')", 90000)
        if not check(ok is True, f'{name}: makes a PDF ' + ('' if ok is True else page.inner_text('#status-' + key))): continue
        with page.expect_download() as dl: page.locator('#dl-' + key).evaluate('b => b.click()')
        out = os.path.join(OUT, f'mixed_{key}.pdf'); dl.value.save_as(out)
        doc = fitz.open(out); t = ''.join(p.get_text() for p in doc)
        check('\x00' not in t, f'{name}: no missing letters')
        check(any('一' <= c <= '鿿' for c in t) and any('ก' <= c <= '๛' for c in t), f'{name}: Chinese and Thai are both in it')
        check(os.path.getsize(out) < 900_000, f'{name}: stays small ({os.path.getsize(out) // 1000} KB)')
        doc[0].get_pixmap(dpi=80).save(os.path.join(OUT, f'mixed_{key}.png'))
    # the PDF Editor writes with its own code
    settle(page); page.goto(BASE + 'pdf-editor/'); wait_for(page, '!!window.PDFLib && !!window.fontkit'); page.wait_for_timeout(1500)
    set_files(page, '#pe-file', plain); page.wait_for_timeout(4000)
    page.keyboard.press('t'); page.mouse.click(600, 300); page.wait_for_selector('.pe-edit')
    page.keyboard.type(MIX); page.keyboard.press('Control+Enter'); page.wait_for_timeout(8000)
    with page.expect_download(timeout=25000) as dl: page.keyboard.press('Control+Shift+S')
    out = os.path.join(OUT, 'mixed_editor.pdf'); dl.value.save_as(out)
    t = fitz.open(out)[0].get_text()
    check('发票金额' in t and 'ภาษาไทย' in t and '2026' in t, f'PDF Editor: Chinese, Thai and numbers are written ({t[:40]!r})')
    check(not errs, f'no script errors {errs[:3]}')
finish('test_mixed_tools')
