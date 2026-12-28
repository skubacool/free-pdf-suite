"""A signature can be saved in the browser, used again in Sign PDF and the PDF Editor, and deleted."""
import os
from helpers import BASE, OUT, check, finish, browser, js_errors, wait_for, settle
import fitz

pdf = os.path.join(OUT, 'sig_in.pdf')
d = fitz.open(); d.new_page().insert_text((72, 100), 'Please sign below'); d.save(pdf)
KEY = "localStorage.getItem('upmypdf-signature')"

with browser() as ctx:
    page = ctx.new_page(); errs = js_errors(page)

    def open_sign():
        page.goto(BASE + 'sign-pdf/'); page.wait_for_load_state('load'); page.wait_for_timeout(1500)
        page.set_input_files('#file-sign', pdf); wait_for(page, "document.querySelector('#status-sign').textContent.includes('click the page')", 30000)

    def draw(sel):
        page.locator(sel).scroll_into_view_if_needed()
        b = page.locator(sel).bounding_box(); page.mouse.move(b['x'] + 30, b['y'] + b['height'] / 2); page.mouse.down()
        for i in range(1, 8): page.mouse.move(b['x'] + 30 + i * 20, b['y'] + b['height'] / 2 + (20 if i % 2 else -20))
        page.mouse.up()

    def apply():
        page.locator('#preview-sign').scroll_into_view_if_needed(); page.click('#preview-sign', position={'x': 150, 'y': 150})
        page.click('#btn-sign'); return wait_for(page, "!document.querySelector('#res-sign').classList.contains('hidden')", 30000)

    open_sign(); draw('#sigpad')
    check(apply() is True, 'signs with a drawn signature')
    check(page.evaluate(KEY) is None, 'nothing is saved unless the box is ticked')
    open_sign(); draw('#sigpad'); page.check('.sig-saver [data-keep]')
    check(apply() is True and (page.evaluate(KEY) or '').startswith('data:image/png'), 'ticking the box saves it')
    open_sign(); page.click('.sig-saver [data-use]'); page.wait_for_timeout(500)
    check(apply() is True, 'the saved signature signs a new document without drawing')
    page.locator('#work-sign').screenshot(path=os.path.join(OUT, 'sig_tool.png'))
    with page.expect_download() as dl: page.locator('#dl-sign').evaluate('b => b.click()')
    out = os.path.join(OUT, 'sig_out.pdf'); dl.value.save_as(out)
    check(len(fitz.open(out)[0].get_images()) == 1, 'the signature is in the saved file')

    settle(page); page.goto(BASE + 'pdf-editor/'); page.wait_for_load_state('load'); page.wait_for_timeout(1500)
    page.set_input_files('#pe-file', pdf); wait_for(page, "document.querySelector('.pe-page canvas, #pe-pages canvas') !== null", 30000)
    page.wait_for_timeout(1500)
    page.evaluate("document.querySelector('#pe-sign').classList.add('show')")
    check(page.is_visible('#pe-sign .sig-saver [data-use]'), 'the editor offers the same saved signature')
    page.screenshot(path=os.path.join(OUT, 'sig_editor.png'))
    page.click('#pe-sign .sig-saver [data-use]')
    check(not page.evaluate("document.querySelector('#pe-sign').classList.contains('show')"), 'one click takes it to the page')

    settle(page); page.goto(BASE + 'my-data/'); page.wait_for_load_state('load'); page.wait_for_timeout(1500)
    check('My saved signature' in page.inner_text('body'), 'it is listed on My data')
    settle(page); open_sign(); page.click('.sig-saver [data-forget]')
    check(page.evaluate(KEY) is None and not page.is_visible('.sig-saver [data-use]'), 'it can be deleted')
    check(not errs, f'no script errors {errs[:3]}')
finish('test_savedsig')
