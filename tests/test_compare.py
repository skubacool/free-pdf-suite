"""Visual compare: changed word, added paragraph, extra page, B shifted a few points (re-print),
three views, word list, jump links, PDF report."""
import os, fitz
from helpers import BASE, OUT, check, finish, browser, NetLog, js_errors, wait_for

def make(path, version):
    d = fitz.open(); dx = 3 if version == 'B' else 0; dy = 2 if version == 'B' else 0
    p = d.new_page(width=595, height=842)
    p.insert_text((72 + dx, 100 + dy), 'Service agreement between the two parties', fontsize=16)
    p.insert_text((72 + dx, 140 + dy), 'The monthly fee is 12,000 baht payable in advance.' if version == 'A' else 'The monthly fee is 15,000 baht payable in advance.', fontsize=12)
    p.insert_text((72 + dx, 170 + dy), 'Either party may end this agreement with notice.', fontsize=12)
    if version == 'B': p.insert_text((72 + dx, 400 + dy), 'A new clause about data protection was added here.', fontsize=12)
    p2 = d.new_page(width=595, height=842); p2.insert_text((72 + dx, 100 + dy), 'Page two is the same in both versions.', fontsize=12)
    if version == 'B': d.new_page(width=595, height=842).insert_text((72, 100), 'Appendix only in B', fontsize=12)
    d.save(path)
A, B = os.path.join(OUT, 'cmp_A.pdf'), os.path.join(OUT, 'cmp_B.pdf'); make(A, 'A'); make(B, 'B')

with browser() as ctx:
    page = ctx.new_page(); net = NetLog(page); errs = js_errors(page)
    page.goto(BASE + 'compare-pdf/'); page.wait_for_function('window.__cmp')
    page.set_input_files('#cmp-da input', A); page.set_input_files('#cmp-db input', B)
    page.click('#cmp-go')
    wait_for(page, "document.querySelectorAll('.cmp-page').length === 3", 60000)
    pages = page.evaluate("window.__cmp.st.pages.map(p => ({n: p.n, boxes: p.boxes.map(b => [b.kind, Math.round(b.y)]), only: p.only || null, shift: p.shift ? [Math.round(p.shift.dx), Math.round(p.shift.dy)] : null}))")
    print(pages)
    p1, p2, p3 = pages
    check(p1['shift'] and abs(p1['shift'][0]) >= 3, f're-print shift found and undone ({p1["shift"]})')
    check(len(p1['boxes']) == 2, f'page 1: two changes found ({p1["boxes"]})')
    check(any(k == 'added' for k, y in p1['boxes']), 'added paragraph marked as only in B')
    check(any(k in ('changed', 'removed', 'added') and y < 300 for k, y in p1['boxes']), 'changed fee line boxed')
    check(not p2['boxes'], 'page 2 unchanged despite the shift')
    check(p3['only'] == 'B', 'extra page reported as only in B')
    summ = page.inner_text('#cmp-sum'); check('2 of 3' in summ and 'A has 2 pages, B has 3' in summ, f'summary ({summ!r})')
    words = page.inner_text('#cmp-p1 .cmp-words'); check('12,000' in words and '15,000' in words, f'changed words listed ({words[:80]})')
    page.click('[data-v=overlay]'); check(page.locator('#cmp-p1 canvas').count() == 1, 'overlay view')
    page.click('[data-v=swipe]'); check(page.locator('#cmp-p1 input[type=range]').count() == 1, 'swipe view')
    page.click('[data-v=side]'); check(page.locator('#cmp-p1 canvas').count() == 2, 'side-by-side view')
    with page.expect_download() as dl:
        page.click('#cmp-report')
    rp = os.path.join(OUT, 'cmp_report.pdf'); dl.value.save_as(rp)
    r = fitz.open(rp); check(r.page_count == 3 and 'comparison' in r[0].get_text(), f'report PDF: cover + 2 changed pages ({r.page_count})')
    # same file twice: no differences
    page.set_input_files('#cmp-db input', A); page.click('#cmp-go')
    wait_for(page, "document.querySelector('#cmp-sum').textContent.includes('No differences')", 60000)
    check(True, 'identical files: no differences')
    check(not errs, f'no JavaScript errors {errs[:3]}')
    check(not net.uploads(), 'no uploads')
finish('test_compare')
