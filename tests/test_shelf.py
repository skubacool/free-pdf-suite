"""Shared shelf + My data: a tool result opens in PDF Studio through the shelf, the file is
listed on /my-data/, single items and everything can be removed, Thai page works."""
import os, time
from helpers import BASE, OUT, check, finish, sample_pdf, browser, NetLog, js_errors, wait_for

pdf = sample_pdf(os.path.join(OUT, 'shelf_sample.pdf'), pages=2)
with browser() as ctx:
    page = ctx.new_page(); net = NetLog(page); errs = js_errors(page)
    page.goto(BASE + 'rotate-pdf/')
    page.set_input_files('#file-rotate', pdf)
    page.wait_for_function("!document.querySelector('#btn-rotate').disabled")
    page.click('#btn-rotate')
    page.wait_for_selector('#res-rotate button[data-studio="pdf"]', timeout=30000)
    check(True, 'tool result offers “Open in PDF Studio”')
    page.click('#res-rotate button[data-studio="pdf"]')
    page.wait_for_url('**/pdf-editor/**', timeout=20000)
    ok = wait_for(page, "document.querySelector('#pe-docname') && /shelf_sample|rotated/i.test(document.querySelector('#pe-docname').textContent) && document.querySelectorAll('#pe-pages canvas').length > 0", 30000)
    check(bool(ok), f"PDF Studio opened the result ({page.evaluate('document.querySelector(\"#pe-docname\").textContent')})")
    check('shelf=' not in page.url, 'the shelf id is removed from the address')
    # PDF Studio's Send to menu exists and is enabled with a document open
    check(page.is_enabled('#pe-sendto'), 'Send to menu enabled')
    page.click('#pe-sendto')
    check(page.locator('#pe-ctx button', has_text='Photo Studio').count() == 1, 'Send to lists Photo Studio')
    page.keyboard.press('Escape')
    time.sleep(2)  # the shelf copy is written in the background

    page.goto(BASE + 'my-data/')
    page.wait_for_function("document.querySelector('#md-usage').textContent !== '…'")
    rows = page.locator('#md-shelf tr').count()
    names = page.inner_text('#md-shelf')
    check(rows >= 1 and '.pdf' in names, f'the file is listed on the shelf ({rows} rows)')
    check('B' in page.inner_text('#md-usage'), f"storage used is shown ({page.inner_text('#md-usage')})")
    check(page.locator('#md-recent tr').count() >= 1, 'PDF Studio recent file is listed')
    # remove one item
    before = page.locator('#md-shelf tr').count()
    page.locator('#md-shelf tr').first.get_by_role('button', name='Remove').click()
    time.sleep(0.6)
    after_txt = page.inner_text('#md-shelf')
    check(page.locator('#md-shelf tr').count() < before or 'Nothing stored' in after_txt, 'one shelf item removed')
    # switch the shelf off and back on
    page.uncheck('#md-shelfon'); check(page.evaluate("localStorage.getItem('upmypdf-shelf-off')") == '1', 'shelf can be switched off')
    page.check('#md-shelfon'); check(page.evaluate("localStorage.getItem('upmypdf-shelf-off')") is None, 'and on again')
    # remove everything
    page.evaluate("localStorage.setItem('upmypdf_presets', '{}')")
    page.once('dialog', lambda d: d.accept())
    page.click('#md-clearall')
    time.sleep(1.2)
    check('Nothing stored' in page.inner_text('#md-shelf') and 'Nothing stored' in page.inner_text('#md-recent') and 'Nothing stored' in page.inner_text('#md-other'), 'Remove everything empties every section')
    check(page.evaluate("Object.keys(localStorage).filter((k) => k.startsWith('upmypdf')).length") == 0, 'no upmypdf settings left')

    page.goto(BASE + 'th/my-data/')
    check('ข้อมูลของคุณในเครื่องนี้' in page.inner_text('h1'), 'Thai My data page')
    page.goto(BASE + 'th/batch/')
    page.wait_for_function('window.__batch')
    check('ขั้นตอน' in page.inner_text('#b-h-steps'), 'Thai Batch page')
    check(not errs, f'no JavaScript errors {errs[:2]}')
    check(not net.bad_hosts(), f'no unexpected hosts {net.bad_hosts()}')
    check(not net.uploads(), f'no uploads {net.uploads()[:2]}')
finish('test_shelf')
