"""New Thai pages: each loads without errors, its tool runs, and the studios show Thai."""
import os, fitz
from helpers import BASE, OUT, check, finish, browser, NetLog, js_errors, wait_for

src = os.path.join(OUT, 'th_src.pdf'); d = fitz.open()
for i in range(4): d.new_page().insert_text((72, 100), f'Page {i + 1}', fontsize=20)
d.save(src)

with browser() as ctx:
    page = ctx.new_page(); net = NetLog(page); errs = js_errors(page)
    # split: keep pages 2-3
    page.goto(BASE + 'th/split-pdf/'); page.set_input_files('#file-split', src)
    page.fill('#range-split', '2-3'); page.click('#btn-split')
    wait_for(page, "!document.querySelector('#res-split').classList.contains('hidden')", 30000)
    with page.expect_download() as dl: page.click('#dl-split')
    out = os.path.join(OUT, 'th_split.pdf'); dl.value.save_as(out)
    check(fitz.open(out).page_count == 2, 'th/split-pdf works (2 pages kept)')
    check('เก็บเฉพาะหน้าเหล่านี้' in page.inner_text('#panel-split'), 'split panel is in Thai')
    # rotate
    page.goto(BASE + 'th/rotate-pdf/'); page.set_input_files('#file-rotate', src); page.click('#btn-rotate')
    wait_for(page, "!document.querySelector('#res-rotate').classList.contains('hidden')", 30000)
    with page.expect_download() as dl: page.click('#dl-rotate')
    out = os.path.join(OUT, 'th_rot.pdf'); dl.value.save_as(out)
    check(fitz.open(out)[0].rotation == 90, 'th/rotate-pdf works')
    # protect then unlock
    page.goto(BASE + 'th/protect-pdf/'); page.set_input_files('#file-protect', src)
    page.fill('#pw-protect', 'test1234'); page.click('#btn-protect')
    wait_for(page, "!document.querySelector('#res-protect').classList.contains('hidden')", 30000)
    with page.expect_download() as dl: page.click('#dl-protect')
    enc = os.path.join(OUT, 'th_enc.pdf'); dl.value.save_as(enc)
    check(fitz.open(enc).needs_pass, 'th/protect-pdf adds a password')
    page.goto(BASE + 'th/unlock-pdf/'); page.set_input_files('#file-unlock', enc)
    page.fill('#pw-unlock', 'test1234'); page.click('#btn-unlock')
    wait_for(page, "!document.querySelector('#res-unlock').classList.contains('hidden')", 60000)
    with page.expect_download() as dl: page.click('#dl-unlock')
    out = os.path.join(OUT, 'th_unl.pdf'); dl.value.save_as(out)
    check(not fitz.open(out).needs_pass, 'th/unlock-pdf removes it')
    # compare studio in Thai
    page.goto(BASE + 'th/compare-pdf/'); page.wait_for_function('window.__cmp')
    check('เปรียบเทียบ PDF สองไฟล์' in page.inner_text('#cmp-app'), 'compare studio shows Thai')
    page.set_input_files('#cmp-da input', src); page.set_input_files('#cmp-db input', out); page.click('#cmp-go')
    wait_for(page, "document.querySelector('#cmp-sum').textContent.length > 0", 60000)
    check('หน้า' in page.inner_text('#cmp-sum') or 'ไม่พบ' in page.inner_text('#cmp-sum'), f'compare runs ({page.inner_text("#cmp-sum")[:60]})')
    # photo studio in Thai
    page.goto(BASE + 'th/image-workspace/'); page.wait_for_function('window.__photo')
    check('ลดขนาดไฟล์' in page.inner_text('#ps-app'), 'Photo Studio shows Thai (Make smaller button)')
    for pth in ('th/', 'split-pdf/', 'compare-pdf/'):
        r = page.goto(BASE + pth); check(r.ok, f'{pth} loads')
    check(not errs, f'no JavaScript errors {errs[:3]}')
    check(not net.uploads(), 'no uploads')
finish('test_th_pages')
