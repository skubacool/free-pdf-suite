"""PowerPoint and HEIC to PDF, the signature maker, the withholding tax certificate, the office forms and the resume."""
import os, sys, fitz
from PIL import Image
from helpers import browser, check, finish, sample_image, BASE, OUT, wait_for, NetLog, js_errors
from make_deck import make
deck = os.path.join(OUT, 'deck.pptx'); make(deck); a = sample_image(os.path.join(OUT, 'f_a.jpg')); b = sample_image(os.path.join(OUT, 'f_b.png'), 600, 900)
sig = os.path.join(OUT, 'f_sig.jpg'); im = Image.new('RGB', (900, 400), '#D9D5CC')  # grey paper with a shadow, and two dark strokes
from PIL import ImageDraw
d = ImageDraw.Draw(im); [d.line((x, 0, x, 400), fill=(217 - x // 12, 213 - x // 12, 204 - x // 12)) for x in range(900)]; d.line((150, 300, 400, 100, 500, 300, 700, 120), fill='#1B2A55', width=12); im.save(sig)
def ink(path, page=0):  # share of dark pixels, to know that something was really drawn
    p = fitz.open(path)[page].get_pixmap(dpi=50, colorspace='gray'); s = p.samples; return sum(1 for v in s if v < 160) / len(s)
with browser() as ctx:
    page = ctx.new_page(); net = NetLog(page); errs = js_errors(page); page.on('dialog', lambda x: x.accept())
    def go(slug, th=False): page.goto(f"{BASE}{'th/' if th else ''}{slug}/", wait_until='load'); page.wait_for_selector('#app[data-ready]'); page.wait_for_timeout(300)
    def get(sel, name):
        with page.expect_download(timeout=60000) as d: page.locator(sel).click()
        p = os.path.join(OUT, name); d.value.save_as(p); return p, d.value.suggested_filename
    f = lambda k: page.locator(f'#app [data-f="{k}"]').first
    shot = lambda n: page.screenshot(path=os.path.join(OUT, n), full_page=False)

    # PowerPoint
    for th in (False, True):
        go('powerpoint-to-pdf', th); page.set_input_files('#app input[type=file]', deck); ok = wait_for(page, "!!document.querySelector('#p-note')", 90000); check(ok is True, f'PowerPoint converted th={th}')
        if not th: shot('forms_ppt.png')
        p, n = get('#k-dl', 'f_deck.pdf'); doc = fitz.open(p); t = ''.join(g.get_text() for g in doc)
        check(len(doc) == 4 and n == 'deck.pdf', f'4 slides, the hidden one left out ({len(doc)}, {n})')
        check(all(w in t for w in ('รายงานผลประจำ', 'Annual results', 'Sales grew', '1,250,000', 'Plan', 'North', 'Costs')), 'text of every kind is real text')
        check(page.evaluate('window.__deck.missed.length') == 0, 'nothing reported missing'); check(all(ink(p, i) > 0.003 for i in range(4)), f'each page has ink {[round(ink(p, i), 3) for i in range(4)]}')
    page.locator('#p-hidden').check(); page.set_input_files('#app input[type=file]', deck); wait_for(page, 'window.__deck.slides === 5', 90000); check(page.evaluate('window.__deck.slides') == 5, 'hidden slide can be included')
    bad = os.path.join(OUT, 'f_bad.pptx'); open(bad, 'wb').write(b'not a zip'); page.set_input_files('#app input[type=file]', bad); page.wait_for_timeout(1200); check('อ่านไฟล์นี้ไม่ได้' in page.inner_text('body'), 'a broken file gives a clear message')

    # photos to PDF
    go('heic-to-pdf'); page.set_input_files('#app input[type=file]', [a, b]); page.locator('#p-list button').nth(2).click(); check(page.locator('#p-list li').first.inner_text().startswith('f_b.png'), 'the order can be changed')
    page.click('#p-go'); page.wait_for_selector('#k-dl', timeout=30000); p, n = get('#k-dl', 'f_photos.pdf'); doc = fitz.open(p); check(len(doc) == 2 and doc[0].rect.height > doc[0].rect.width and doc[1].rect.width > doc[1].rect.height, f'2 pages, tall then wide ({n})')

    page.reload(); page.wait_for_selector('#app[data-ready]'); page.set_input_files('#app input[type=file]', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sample.heic')); page.click('#p-go'); page.wait_for_selector('#k-dl', timeout=90000); p, n = get('#k-dl', 'f_heic.pdf'); px = fitz.open(p)[0].get_pixmap(dpi=40).pixel; c = px(230, 90); check(n == 'sample.pdf' and c[2] > c[0] + 40, f'a real HEIC photo opens, sky is blue {c}')

    # signature
    go('signature-maker'); page.click('#s-go'); page.wait_for_timeout(500); check(page.locator('#s-img').count() == 0, 'an empty pad makes no signature')
    c = page.locator('#s-pad'); c.scroll_into_view_if_needed(); x = c.bounding_box(); page.mouse.move(x['x'] + 60, x['y'] + 80); page.mouse.down(); [page.mouse.move(x['x'] + 60 + i * 9, x['y'] + 80 + (30 if i % 6 < 3 else -30)) for i in range(30)]; page.mouse.up()
    page.click('#s-go'); page.wait_for_selector('#s-img'); shot('forms_sig.png'); p, n = get('#s-dl', 'f_sig.png'); im = Image.open(p); al = im.getchannel('A') if im.mode == 'RGBA' else None
    check(al is not None and al.getextrema() == (0, 255) and im.width < 1200, f'transparent and trimmed {im.mode} {im.size}')
    page.click('#s-keep'); page.wait_for_timeout(500); check(bool(page.evaluate("localStorage.getItem('upmypdf-signature')")), 'kept for Sign PDF')
    page.locator('#app .k-tabs button').nth(1).click(); page.fill('#s-name', 'สมชาย ใจดี'); page.wait_for_timeout(900); page.click('#s-go2'); page.wait_for_timeout(800); im = Image.open(get('#s-dl', 'f_sig2.png')[0]); check(im.width > 300 and im.getchannel('A').getextrema()[1] > 200, 'typed name works')
    page.locator('#app .k-tabs button').nth(2).click(); page.set_input_files('#s-file', sig); page.wait_for_timeout(900); page.click('#s-go3'); page.wait_for_timeout(800); im = Image.open(get('#s-dl', 'f_sig3.png')[0]); hist = im.getchannel('A').histogram(); check(540 < im.width < 1000 and sum(hist[200:]) / sum(hist) < 0.2, f'paper and shadow are removed {im.size} {sum(hist[200:]) / sum(hist):.2f}')
    page.evaluate("localStorage.removeItem('upmypdf-signature')")

    # withholding tax certificate
    go('withholding-tax-certificate', True)
    for k, v in (('#w-from-name', 'บริษัท ตัวอย่างการค้า จำกัด'), ('#w-from-tax', '0105536000011'), ('#w-to-name', 'นายสมชาย ใจดี'), ('#w-to-tax', '1101700230708')): page.fill(k, v)
    f('addr').fill('99/1 ถนนสุขุมวิท แขวงคลองเตย เขตคลองเตย กรุงเทพมหานคร 10110'); page.locator('#app [data-f=addr]').nth(1).fill('12 หมู่ 3 ตำบลในเมือง อำเภอเมือง จังหวัดขอนแก่น 40000'); page.wait_for_timeout(1500)
    w = page.evaluate('window.__wht'); check(w['paid'] == 1000000 and w['tax'] == 30000, f'3% of 10,000 is 300 {w}'); check(w['end'] < 285, f"fits one page {w['end']}")
    check('ภ.ง.ด.3' in page.inner_text('#d-msg'), 'P.N.D. 53 for a person is pointed out'); page.select_option('#app [data-f=form]', '4'); page.wait_for_timeout(700); check(page.inner_text('#d-msg') == '', f"nothing missing: {page.inner_text('#d-msg')}"); page.fill('#w-to-tax', '1101700230700'); page.wait_for_timeout(700); check('13 หลัก' in page.inner_text('#d-msg'), 'a wrong ID number is pointed out'); page.fill('#w-to-tax', '1101700230708')
    page.wait_for_timeout(500); shot('forms_wht.png'); p, n = get('#d-go', 'f_wht.pdf'); doc = fitz.open(p); t = doc[0].get_text(); check(len(doc) == 2, 'two copies'); check('300.00' in t and '10,000.00' in t and 'ตัวอย่างการค้า' in t, f'the numbers are on the form {n}'); doc[0].get_pixmap(dpi=110).save(os.path.join(OUT, 'forms_wht_page.png'))
    page.reload(); page.wait_for_selector('#app[data-ready]'); page.wait_for_timeout(1200); check(page.input_value('#w-to-name') == 'นายสมชาย ใจดี', 'the draft comes back'); page.click('#w-next'); page.wait_for_timeout(300); check(page.input_value('#w-to-name') == '' and page.input_value('#w-from-name') != '', 'next certificate keeps the payer')

    page.get_by_role('button', name='เพิ่มรายการ').click(); e = page.locator('#app [data-entry]').nth(1); e.locator('[data-f=type]').select_option('6'); page.locator('#app [data-entry]').nth(1).locator('[data-f=what]').fill('ค่าทดสอบ'); page.locator('#app [data-entry]').nth(1).locator('[data-f=amount]').fill('2000'); page.locator('#app [data-entry]').nth(1).locator('[data-f=tax]').fill('55.50'); page.wait_for_timeout(900); w = page.evaluate('window.__wht'); check(w['tax'] == 5550, f'a second payment with its own tax {w}')

    # office forms, both languages
    go('office-forms')
    for lang in ('en', 'th'):
        page.select_option('#f-lang', lang)
        for k in ('work', 'salary', 'slip', 'leave', 'petty', 'voucher', 'noreceipt'):
            page.select_option('#f-kind', k); page.fill('#f-co', 'Example Trading Co., Ltd.'); page.fill('#f-who', 'Miss Mali Example')
            if page.locator('#f-start').count(): page.fill('#f-start', '2024-02-01')
            if k == 'leave': page.fill('#f-end', '2024-02-03')
            if k == 'salary': check(page.input_value('#f-end') == '', 'leave dates do not reach the certificate'); page.fill('#f-pay', '25000')
            page.wait_for_timeout(900); check(page.inner_text('#d-msg') == '', f"{k} {lang}: nothing missing {page.inner_text('#d-msg')}"); p, n = get('#d-go', f'f_{k}_{lang}.pdf'); doc = fitz.open(p); t = doc[0].get_text(); check('Mali' in t and len(doc) == 1 and ink(p) > 0.004, f'{k} {lang} makes its PDF ({n})')
            if k == 'salary': check(('Twenty' in t or 'twenty' in t) if lang == 'en' else 'สองหมื่น' in t.replace(' ', ''), f'salary in words {lang}')
            doc[0].get_pixmap(dpi=60).save(os.path.join(OUT, f'forms_{k}_{lang}.png'))
    for slug, k in (('salary-certificate', 'salary'), ('payslip-maker', 'slip'), ('leave-request-form', 'leave')):
        go(slug, True); page.wait_for_timeout(500); check(page.input_value('#f-kind') == k, f'{slug} opens its own form')
    page.click('#d-clear'); page.wait_for_timeout(500); check(page.input_value('#f-who') == '', 'clear empties the form')

    # resume
    go('resume-maker'); page.fill('#r-name', 'Mali Example'); f('title').fill('Accountant'); f('phone').fill('080 000 0000'); f('about').fill('Eight years in accounting for trading companies. ' * 4); page.set_input_files('[data-pic=photo]', b); page.wait_for_timeout(500)
    e = page.locator('#app [data-entry]').first; [e.locator(f'[data-f={k}]').fill(v) for k, v in (('a', 'Senior accountant'), ('b', 'Example Trading'), ('when', '2020 - 2026'), ('d', 'Closed the books every month\nTrained two new staff'))]
    f('skills').fill('Excel\nภาษีมูลค่าเพิ่ม'); f('langs').fill('Thai\nEnglish'); page.wait_for_timeout(1200); shot('forms_resume.png')
    for look in ('side', 'plain'):
        page.select_option('#r-look', look); page.wait_for_timeout(700); p, n = get('#d-go', f'f_resume_{look}.pdf'); doc = fitz.open(p); t = doc[0].get_text(); check(all(w in t for w in ('Mali Example', 'Senior accountant', 'Trained two', 'Excel')) and len(doc[0].get_images()) >= 1, f'resume {look} has text and photo ({n})'); doc[0].get_pixmap(dpi=70).save(os.path.join(OUT, f'forms_resume_{look}.png'))
    check(not errs, f'no script errors {errs[:3]}'); check(not net.uploads(), 'no uploads')
finish('test_forms')
