"""On phones a finished file can be shared; on computers nothing is added. The browser's own share sheet is replaced by a recorder."""
import os
from helpers import browser, check, finish, sample_pdf, BASE, OUT, wait_for, js_errors
pdf = sample_pdf(os.path.join(OUT, 'sh.pdf'), pages=2, image=True)
FAKE = """(() => { window.__shared = []; navigator.canShare = (d) => !!(d && d.files); navigator.share = async (d) => { window.__shared.push(d.files.map((f) => [f.name, f.type, f.size])); }; })()"""
# Firefox has no phone mode for tests, so there the finger pointer is simulated.
COARSE = """;(() => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => (q === '(pointer: coarse)' ? { matches: true, addEventListener() {}, addListener() {} } : mm(q)); })()"""
with browser() as ctx:
    b = ctx.browser
    for name, opts in (('phone', dict(viewport={'width': 390, 'height': 844}, has_touch=True, **({} if b.browser_type.name == 'firefox' else {'is_mobile': True}))), ('computer', {})):
        c = b.new_context(service_workers='block', accept_downloads=True, **opts); c.add_init_script(FAKE + (COARSE if name == 'phone' and b.browser_type.name == 'firefox' else '')); page = c.new_page(); errs = js_errors(page); phone = name == 'phone'
        page.goto(BASE + 'merge-pdf/', wait_until='load'); page.wait_for_timeout(500); page.locator('#panel-merge input[type=file]').first.set_input_files([pdf, pdf]); page.wait_for_timeout(1500); page.locator('#btn-merge').click(); wait_for(page, "!!document.querySelector('#dl-merge')", 60000); page.wait_for_timeout(500)
        check((page.locator('.up-share').count() > 0) == phone, f'{name}: share button {"shown" if phone else "not shown"} after merging')
        if phone: page.locator('.up-share').first.click(); page.wait_for_timeout(400); s = page.evaluate('window.__shared'); check(len(s) == 1 and s[0][0][1] == 'application/pdf' and s[0][0][2] > 500, f'the finished PDF is shared {s}'); page.screenshot(path=os.path.join(OUT, 'share_merge.png'))
        page.goto(BASE + 'office-forms/', wait_until='load'); page.wait_for_selector('#app[data-ready]'); page.wait_for_timeout(1200)
        with page.expect_download() as d: page.click('#d-go')
        page.wait_for_timeout(700); bar = page.get_by_role('button', name='Share'); check((bar.count() > 0) == phone, f'{name}: share offered after a download' if phone else f'{name}: nothing extra after a download')
        if phone: page.screenshot(path=os.path.join(OUT, 'share_forms.png')); check(page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'no sideways scrolling'); bar.last.click(); page.wait_for_timeout(400); s = page.evaluate('window.__shared'); check(len(s) == 1 and s[0][0][0].endswith('.pdf'), f'shared {s}')
        check(not errs, f'{name}: no script errors {errs[:2]}'); c.close()
finish('test_share')
