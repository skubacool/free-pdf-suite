"""The 16 everyday tools (EN + TH): answers checked against known values, files opened again with other programs,
codes read back, and nothing sent out. Parts: simple | codes | files | mail | phone | iphone."""
import csv, io, os, re, sys, zipfile
import fitz, openpyxl
from PIL import Image
import helpers
from helpers import BASE, OUT, finish, browser, NetLog, js_errors, set_files, wait_for

D = os.path.join(OUT, 'every'); os.makedirs(D, exist_ok=True)
f = lambda n: os.path.join(D, n)
check = lambda ok, msg: helpers.check(ok, str(msg))
PART = sys.argv[1] if len(sys.argv) > 1 else ''
SLUGS = ['promptpay-qr', 'baht-text', 'tax-calculator', 'date-calculator', 'land-area-converter', 'thai-keyboard-fixer', 'text-tools', 'loan-calculator', 'percentage-calculator', 'unit-converter', 'qr-code-reader', 'barcode-labels', 'mail-merge-pdf', 'excel-tools', 'zip-files', 'password-generator']
READY = "document.getElementById('app')?.dataset.ready==='1'"
def go(page, slug, q=''): page.goto(f'{BASE}{slug}/{q}'); ok = wait_for(page, READY, 20000); check(ok, f'{slug} opens'); ok or print(page.url, page.evaluate("[document.readyState, document.body.innerText.slice(0,300), document.getElementById('app')?.outerHTML.slice(0,300), [...document.scripts].map(s=>s.src).join(' ')]"))
def ans(page, label): return page.locator('.e-ans:visible', has=page.locator('span', has_text=re.compile('^' + re.escape(label)))).first.locator('strong').inner_text()
def got(page, sel, name):
    with page.expect_download(timeout=90000) as d: page.locator(sel).locator('visible=true').first.click()
    d.value.save_as(f(name)); return d.value.suggested_filename
def book(name, *sheets):
    wb = openpyxl.Workbook(); wb.remove(wb.active)
    for t, rows in sheets:
        ws = wb.create_sheet(t); [ws.append(r) for r in rows]
    wb.save(f(name)); return f(name)
def table(name, th=False): return [[c.value for c in r] for r in openpyxl.load_workbook(f(name)).active.iter_rows()]

if PART in ('', 'simple'):
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); net = NetLog(page)
        go(page, 'baht-text'); page.fill('#e-amount', '21,121.21'); check(ans(page, 'Thai') == 'สองหมื่นหนึ่งพันหนึ่งร้อยยี่สิบเอ็ดบาทยี่สิบเอ็ดสตางค์', ans(page, 'Thai')); check('Twenty-one' in ans(page, 'English'), ans(page, 'English'))
        page.click('summary >> text=Many amounts'); page.fill('#e-many', '1\n101\n0.25'); check(page.input_value('#e-many-out').split('\n') == ['หนึ่งบาทถ้วน', 'หนึ่งร้อยเอ็ดบาทถ้วน', 'ยี่สิบห้าสตางค์'], page.input_value('#e-many-out')); page.fill('#e-amount', 'abc'); check('Type an amount' in page.inner_text('#app'), 'a wrong amount gets a message')
        go(page, 'tax-calculator'); check(ans(page, 'Money received') == '10,400.00' and ans(page, 'VAT 7%') == '700.00' and ans(page, 'Withholding') == '300.00', 'tax from the base price')
        page.select_option('#e-from', 'net'); page.fill('#e-amount', '10,400'); check(ans(page, 'Price before VAT') == '10,000.00', 'tax worked back from the money received'); page.select_option('#e-wht', 'x'); page.fill('#e-other', '10'); page.select_option('#e-from', 'base'); page.fill('#e-amount', '1000'); check(ans(page, 'Withholding') == '100.00', 'other rate'); page.uncheck('#e-vat'); check(ans(page, 'Money received') == '900.00', 'without VAT')
        go(page, 'date-calculator'); page.fill('#e-a', '2026-12-01'); page.fill('#e-b', '2026-12-31'); check(ans(page, 'Days') == '30 days' and ans(page, 'Working days') == '23 days', f"{ans(page, 'Days')}, {ans(page, 'Working days')}")
        page.click('summary >> text=Days off'); page.fill('#e-hol', '10/12/2569\n31/12/2569'); check(ans(page, 'Working days') == '21 days', 'holidays in Buddhist years'); page.check('#e-both'); check(ans(page, 'Days') == '31 days', 'last day counted')
        page.click('[role=tab][data-id=add]'); page.fill('#e-s', '2027-01-31'); page.fill('#e-n', '1'); page.select_option('#e-u', 'm'); check('28 February 2027' in ans(page, 'Date'), ans(page, 'Date')); page.click('[role=tab][data-id=age]'); page.fill('#e-born', '1990-05-20'); page.fill('#e-on', '2026-12-23'); check(ans(page, 'Age') == '36 years 7 months 3 days', ans(page, 'Age'))
        page.click('[role=tab][data-id=year]'); page.fill('#e-year', '23/12/2569'); check(ans(page, 'Common Era') == '23 December 2026', ans(page, 'Common Era'))
        go(page, 'land-area-converter'); page.fill('#e-rai', '2'); page.fill('#e-ngan', '1'); page.fill('#e-wa', '50'); check(page.input_value('#e-o-sqm') == '3,800' and page.input_value('#e-o-wa') == '950', page.input_value('#e-o-sqm')); page.fill('#e-price', '10,000'); check(ans(page, 'Total price') == '9,500,000 baht', ans(page, 'Total price')); page.fill('#e-o-sqm', '1,700'); check([page.input_value(f'#e-{k}') for k in ('rai', 'ngan', 'wa')] == ['1', '0', '25'], 'back to rai, ngan, wa')
        go(page, 'thai-keyboard-fixer'); check(page.input_value('#e-out') == 'สวัสดี', page.input_value('#e-out')); page.fill('#e-in', '้ำสสน'); check(page.input_value('#e-out') == 'hello', page.input_value('#e-out'))
        go(page, 'text-tools'); page.fill('#e-text', 'ก10\nก2\n\nก2\n  hello   world  '); page.click('#e-once'); page.click('#e-tidy'); page.click('#e-sort'); check(page.input_value('#e-text') == '\nก2\nก10\nhello world', repr(page.input_value('#e-text'))); page.click('#e-up'); check('HELLO WORLD' in page.input_value('#e-text'), 'capitals'); [page.click('text=Undo') for _ in range(4)]; check(page.input_value('#e-text').endswith('  hello   world  '), 'undo goes all the way back')
        page.fill('#e-text', 'ฉันรักประเทศไทย'); check(page.locator('.e-stats strong').first.inner_text() in ('3', '4'), 'Thai words counted: ' + page.locator('.e-stats strong').first.inner_text()); page.fill('#e-find', 'รัก'); page.fill('#e-rep', 'ชอบ'); page.click('#e-doreplace'); check(page.input_value('#e-text') == 'ฉันชอบประเทศไทย', 'find and replace')
        go(page, 'loan-calculator'); check(ans(page, 'Payment each month') == '11,102.05 baht', ans(page, 'Payment each month')); page.fill('#e-x', '2,000'); check('baht and' in ans(page, 'Paying more saves'), ans(page, 'Paying more saves')); page.click('summary >> text=Payment table'); got(page, 'text=Download for Excel', 'loan.csv'); r = list(csv.reader(open(f('loan.csv'), encoding='utf-8-sig'))); check(r[-1][-1] == '0.00' and abs(sum(float(x[3]) for x in r[1:]) - 1e6) < .01, 'the table pays off exactly the loan')
        page.select_option('#e-mode', 'flat'); page.fill('#e-rate', '3'); page.fill('#e-term', '5'); check(ans(page, 'Payment each month') == '19,166.67 baht' and ans(page, 'Real yearly').startswith('5.6'), ans(page, 'Real yearly'))
        go(page, 'percentage-calculator'); check([page.inner_text(f'#{k}-o') for k in ('of', 'is', 'ch', 'dis', 'up', 'mk')] == ['360', '75%', '+25%', '1,032', '1,290', '1,000'], str([page.inner_text(f'#{k}-o') for k in ('of', 'is', 'ch', 'dis', 'up', 'mk')]))
        go(page, 'unit-converter'); check(page.input_value('#u-cm') == '100' and page.input_value('#u-wa') == '0.5', 'length'); page.select_option('#e-cat', 'temp'); check(page.input_value('#u-f') == '98.6' and page.input_value('#u-k') == '310.15', page.input_value('#u-f')); page.fill('#u-f', '32'); check(page.input_value('#u-c') == '0', 'freezing point'); page.select_option('#e-cat', 'mass'); page.fill('#u-bbar', '1'); check(page.input_value('#u-g') == '15.244', 'gold'); page.select_option('#e-cat', 'power'); page.fill('#u-rt', '1'); check(page.input_value('#u-btuh') == '12,000', page.input_value('#u-btuh'))
        go(page, 'password-generator'); a = page.locator('.e-pw code').all_inner_texts(); page.click('#e-new'); b = page.locator('.e-pw code').all_inner_texts(); check(len(set(a + b)) == 10 and all(len(x) == 16 and not re.search('[Il1O0o]', x) and re.search('[a-z]', x) and re.search('[A-Z]', x) and re.search(r'\d', x) and re.search(r'\W', x) for x in a + b), f'ten different passwords, e.g. length {len(a[0])}'); page.select_option('#e-kind', 'pin'); check(all(re.fullmatch(r'\d{6}', x) for x in page.locator('.e-pw code').all_inner_texts()), 'PIN')
        page.goto(BASE); page.wait_for_timeout(500); check(page.locator('#hm-mine [data-slug="password-generator"]').count() == 1, 'recently used'); check(page.locator('.hm-groups .toolcard[href="/tax-calculator/"]').count() == 1, 'home card')
        for q, want in (('make photo smaller', 'compress-image'), ('join files', 'merge-pdf'), ('รวมไฟล์', 'merge-pdf'), ('amount in words', 'baht-text'), ('withholding tax', 'tax-calculator'), ('hide private information', 'redact-pdf'), ('typed in wrong language', 'thai-keyboard-fixer'), ('certificate', 'mail-merge-pdf'), ('pdf to word', 'pdf-to-word'), ('compress', 'compress'), ('sign', 'sign-pdf')):
            page.fill('#search-tools', q); hrefs = page.eval_on_selector_all('#search-results .toolcard', 'e=>e.map(x=>x.getAttribute("href"))'); check(any(want in h for h in hrefs[:3]), f'search "{q}": {hrefs[:4]}')
        page.fill('#search-tools', 'zzqqx'); check('Nothing found' in page.inner_text('#search-empty'), 'nothing found message'); page.fill('#search-tools', ''); check(page.locator('.hm-groups .toolcard:visible').count() > 60, 'all tools come back')
        page.goto(BASE + 'th/'); page.wait_for_timeout(300)
        for q, want in (('ลดขนาดรูป', 'compress-image'), ('อยากทำให้รูปเล็กลง', 'compress-image'), ('รวมไฟล์', 'merge-pdf'), ('เซ็นเอกสาร', 'sign-pdf'), ('merge', 'merge-pdf'), ('ผ่อนบ้าน', 'loan-calculator'), ('พิมพ์ผิดภาษา', 'thai-keyboard-fixer'), ('แปลงรูปเป็น pdf', 'jpg-to-pdf'), ('เกียรติบัตร', 'mail-merge-pdf')):
            page.fill('#search-tools', q); hrefs = page.eval_on_selector_all('#search-results .toolcard', 'e=>e.map(x=>x.getAttribute("href"))'); check(any(want in h for h in hrefs[:3]), f'search "{q}": {hrefs[:4]}')
        page.fill('#search-tools', ''); w = page.evaluate('getComputedStyle(document.documentElement).fontSize'); page.click('#ui-text-size'); page.goto(BASE + 'baht-text/'); check(page.evaluate('getComputedStyle(document.documentElement).fontSize') != w, 'larger text is remembered on the next page')
        check(not net.uploads(), 'nothing uploaded'); check(not net.bad_hosts(), f'no unknown hosts {net.bad_hosts()}'); check(not errs, f'no script errors {errs[:3]}')

if PART in ('', 'codes'):
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); net = NetLog(page)
        go(page, 'promptpay-qr'); page.fill('#e-id', '081-234-5678'); page.fill('#e-amount', '250.50'); page.fill('#e-name', 'ร้านกาแฟตัวอย่าง'); check(wait_for(page, "!document.getElementById('e-qr').hidden && window.__pp"), 'QR made'); page.wait_for_timeout(400); got(page, '#e-dl', 'pp.png'); page.screenshot(path=os.path.join(OUT, 'ev_promptpay.png'))
        pay = page.evaluate('window.__pp'); check('0066812345678' in pay and '5406250.50' in pay, pay); page.fill('#e-id', '1234567890123'); page.wait_for_timeout(100); check(page.locator('#e-qr').is_hidden() and 'not a PromptPay number' in page.inner_text('#app'), 'a mistyped ID number is refused')
        # labels: every barcode on the printed page is read back
        go(page, 'barcode-labels'); check(wait_for(page, "document.querySelector('.e-sheet img')"), 'label preview'); page.wait_for_timeout(500); page.screenshot(path=os.path.join(OUT, 'ev_labels.png'), full_page=True); got(page, '#e-go', 'l128.pdf'); d = fitz.open(f('l128.pdf')); check(len(d) == 1 and abs(d[0].rect.width - 595) < 1.5, f'A4 {d[0].rect}'); check('น้ำดื่ม 600 มล.' in d[0].get_text(), 'Thai text can be copied from the PDF'); d[0].get_pixmap(dpi=220).save(f('l128.png'))
        page.select_option('#e-type', 'EAN13'); page.wait_for_timeout(600); check('SKU-1002' in page.inner_text('#e-lmsg'), 'codes that cannot be EAN-13 are named'); page.fill('#e-list', '8850000000010\tA\tB\t2\n885000000002\tC\t\t1'); page.fill('#e-skip', '4'); page.wait_for_timeout(700); got(page, '#e-go', 'lean.pdf'); fitz.open(f('lean.pdf'))[0].get_pixmap(dpi=220).save(f('lean.png'))
        page.select_option('#e-type', 'QR'); page.fill('#e-skip', '0'); set_files(page, '#e-list-file', book('codes.xlsx', ('S', [['รหัส', 'ชื่อ'], ['https://example.com/ก', 'ลิงก์'], ['00123', 'ศูนย์หน้า']]))); page.check('#e-head'); page.wait_for_timeout(800); got(page, '#e-go', 'lqr.pdf'); fitz.open(f('lqr.pdf'))[0].get_pixmap(dpi=220).save(f('lqr.png'))
        many = '\n'.join(f'ITEM-{i:04d}\tสินค้า {i}\t{i} บาท\t2' for i in range(300)); page.select_option('#e-type', 'CODE128'); page.uncheck('#e-head'); page.fill('#e-list', many); page.wait_for_timeout(900); got(page, '#e-go', 'many.pdf'); check(len(fitz.open(f('many.pdf'))) == 25, f"600 labels on {len(fitz.open(f('many.pdf')))} pages, {os.path.getsize(f('many.pdf')) // 1024} KB")
        go(page, 'qr-code-reader')
        def read(n): set_files(page, '#e-pic', f(n)); wait_for(page, "!document.querySelector('#e-found > .k-note') && document.querySelector('#e-found').children.length", 30000); return page.eval_on_selector_all('.e-found', 'e=>e.map(x=>[x.dataset.kind,x.querySelector("textarea").value,x.innerText])')
        r = read('pp.png'); check(len(r) == 1 and r[0][0] == 'pay' and r[0][1] == pay and '250.50' in r[0][2], f'PromptPay code read back {r[0][:2] if r else r}')
        r = {x[1] for x in read('l128.png')}; check(r == {'8850000000010', 'SKU-1002', 'ASSET-0007'}, f'Code 128 labels {r}'); r = {x[1] for x in read('lean.png')}; check(len(r) == 2 and all(len(x) == 13 for x in r), f'EAN-13 labels {r}'); r = {x[1]: x[0] for x in read('lqr.png')}; check(r == {'https://example.com/ก': 'url', '00123': 'text'}, f'QR labels {r}')
        page.screenshot(path=os.path.join(OUT, 'ev_reader.png'), full_page=True); Image.new('RGB', (400, 300), 'white').save(f('blank.png')); set_files(page, '#e-pic', f('blank.png')); check(wait_for(page, "document.querySelector('#e-found .o-err')"), 'a picture without a code gets a message')
        check(not net.uploads(), 'nothing uploaded'); check(not net.bad_hosts(), f'no unknown hosts {net.bad_hosts()}'); check(not errs, f'no script errors {errs[:3]}')

if PART in ('', 'files'):
    import datetime
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); net = NetLog(page)
        go(page, 'excel-tools'); a = book('jan.xlsx', ('ม.ค.', [['รหัส', 'ชื่อ', 'ยอด', 'วันที่'], ['00123', 'สมชาย', 1500.5, datetime.date(2026, 1, 5)], ['00124', 'สุดา', 20, datetime.date(2026, 1, 6)]])); b = book('feb.xlsx', ('ก.พ.', [['ชื่อ', 'รหัส', 'สาขา', 'ยอด'], ['มานะ', '00125', 'เชียงใหม่', 99], ['สมชาย', '00123', 'กรุงเทพ', 5]]))
        set_files(page, '#e-mfiles', [a, b]); page.click('#e-merge'); check(wait_for(page, "window.__sheet"), 'merged'); n = got(page, '#e-mres [data-e=dl]', 'merged.xlsx'); t = table('merged.xlsx'); [print('  ', r) for r in t]
        check(t[0] == ['รหัส', 'ชื่อ', 'ยอด', 'วันที่', 'สาขา', 'From file'] and t[3][:5] == ['00125', 'มานะ', 99, None, 'เชียงใหม่'], 'columns line up by heading'); check(t[1][0] == '00123' and t[1][2] == 1500.5 and str(t[1][3]).startswith('2026-01-05'), f'zeros, numbers and dates kept {t[1]}')
        page.click('[role=tab][data-id=split]'); set_files(page, '#e-sfile', f('merged.xlsx')); page.wait_for_selector('#e-scol'); page.select_option('#e-scol', '1'); got(page, '#e-split', 'split.zip'); z = zipfile.ZipFile(f('split.zip')); check(sorted(z.namelist()) == sorted(['สมชาย.xlsx', 'สุดา.xlsx', 'มานะ.xlsx']), z.namelist()); check(openpyxl.load_workbook(io.BytesIO(z.read('สมชาย.xlsx'))).active.max_row == 3, 'both rows of one name in one file')
        page.select_option('#e-sby', 'n'); page.fill('#e-srows', '3'); got(page, '#e-split', 'split2.zip'); check(len(zipfile.ZipFile(f('split2.zip')).namelist()) == 2, 'split by rows')
        page.click('[role=tab][data-id=repeat]'); set_files(page, '#e-dfile', f('merged.xlsx')); page.wait_for_selector('#e-dedupe'); [page.uncheck(f'[data-col="{i}"]') for i in (0, 2, 3, 4, 5)]; page.locator('[data-e=kind]:visible').select_option('csv'); page.click('#e-dedupe'); check(wait_for(page, "document.querySelector('#e-dres strong')"), page.inner_text('#e-dres')); got(page, '#e-dres [data-e=dl]', 'clean.csv'); raw = open(f('clean.csv'), 'rb').read(); r = list(csv.reader(io.StringIO(raw.decode('utf-8-sig')))); check(raw[:3] == b'\xef\xbb\xbf' and len(r) == 4 and r[1][0] == '00123', f'repeats removed, CSV opens in Excel with Thai {r[1]}')
        page.click('[role=tab][data-id=thai]'); good = 'รหัส,ชื่อ\r\n001,สวัสดีครับ\r\n'
        for n, raw in (('tis.csv', good.encode('cp874')), ('nobom.csv', good.encode()), ('mangled.csv', good.encode('cp874').decode('latin-1').encode())):
            open(f(n), 'wb').write(raw); page.evaluate("document.getElementById('e-rres').replaceChildren()"); set_files(page, '#e-rfile', f(n)); page.wait_for_selector('#e-rcsv'); got(page, '#e-rcsv', 'fixed.csv'); check(open(f('fixed.csv'), 'rb').read().decode('utf-8-sig').split() == good.split(), f'{n} repaired')
        page.screenshot(path=os.path.join(OUT, 'ev_excel.png'), full_page=True)
        go(page, 'zip-files'); open(f('รายงาน.txt'), 'w', encoding='utf8').write('ทดสอบ' * 500); os.makedirs(f('sub'), exist_ok=True); open(f('sub/รายงาน.txt'), 'w', encoding='utf8').write('second'); set_files(page, '#e-zfiles', [f('รายงาน.txt'), f('sub/รายงาน.txt')]); got(page, '#e-zip', 'made.zip'); z = zipfile.ZipFile(f('made.zip')); check(sorted(z.namelist()) == ['รายงาน (2).txt', 'รายงาน.txt'] and z.testzip() is None, z.namelist())
        raw = open(f('made.zip'), 'rb').read(); page.click('[role=tab][data-id=open]'); set_files(page, '#e-unzip', f('made.zip')); page.wait_for_selector('#e-unz .o-row'); check('รายงาน (2).txt' in page.inner_text('#e-unz'), 'ZIP opened'); got(page, '#e-unz .o-row button', 'one.txt'); check(open(f('one.txt'), encoding='utf8').read() in ('ทดสอบ' * 500, 'second'), 'one file taken out')
        old = io.BytesIO(); w = zipfile.ZipFile(old, 'w'); w.writestr('AAAAAA.txt', 'x'); w.close(); open(f('old.zip'), 'wb').write(old.getvalue().replace(b'AAAAAA', 'สวัสดี'.encode('cp874'))); set_files(page, '#e-unzip', f('old.zip')); check(wait_for(page, "document.getElementById('e-unz').innerText.includes('สวัสดี.txt')"), 'old Thai file names'); open(f('bad.zip'), 'wb').write(b'nothing'); set_files(page, '#e-unzip', f('bad.zip')); check(wait_for(page, "document.body.innerText.includes('not a ZIP file')"), 'a wrong file gets a message')
        check(not net.uploads(), 'nothing uploaded'); check(not net.bad_hosts(), f'no unknown hosts {net.bad_hosts()}'); check(not errs, f'no script errors {errs[:3]}')

if PART in ('', 'mail'):
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); net = NetLog(page)
        go(page, 'mail-merge-pdf'); check(wait_for(page, "window.__mail && window.__mail.n===2"), 'sample shown'); page.wait_for_timeout(800); page.screenshot(path=os.path.join(OUT, 'ev_mail.png'), full_page=True)
        long = 'พระบาทสมเด็จพระปรเมนทรรามาธิบดีศรีสินทรมหาวชิราลงกรณ ' * 2; set_files(page, '#e-list-file', book('names.xlsx', ('S', [['ชื่อ', 'หลักสูตร', 'วันที่'], ['สมชาย ใจดี', 'ความปลอดภัย', '23 ธ.ค. 2569'], ['น้ำทิพย์ กิ่งแก้ว', 'ปฐมพยาบาล', '24 ธ.ค. 2569'], [long, 'Excel', '25 ธ.ค. 2569']])))
        check(wait_for(page, "document.getElementById('e-mnote').innerText.includes('Name')"), 'a missing column is named: ' + page.inner_text('#e-mnote'))
        c = page.locator('.e-stage canvas').last
        def at(y): c.scroll_into_view_if_needed(); b = c.bounding_box(); return b['x'] + b['width'] * .5, b['y'] + b['height'] * y
        page.mouse.click(*at(.47)); page.wait_for_selector('#e-btext'); check(page.input_value('#e-btext') == '{Name}', 'clicking a text selects it'); page.fill('#e-btext', '{ชื่อ}')
        for y, t in ((.6, 'ผ่านหลักสูตร "{หลักสูตร}"'), (.72, 'วันที่ {วันที่}')): page.wait_for_timeout(500); page.mouse.click(*at(y)); page.wait_for_timeout(200); page.fill('#e-btext', t)
        page.wait_for_timeout(700); page.screenshot(path=os.path.join(OUT, 'ev_mail2.png'), full_page=True); check(page.is_enabled('#e-go'), 'ready ' + page.inner_text('#e-mnote')); page.mouse.move(*at(.47)); page.mouse.down(); page.mouse.move(*at(.5), steps=6); page.mouse.up(); got(page, '#e-go', 'cert.pdf')
        d = fitz.open(f('cert.pdf')); t = [p.get_text() for p in d]; check(len(d) == 3 and 'สมชาย ใจดี' in t[0] and 'น้ำทิพย์ กิ่งแก้ว' in t[1] and d[0].rect.width > d[0].rect.height, f'one page per name, Thai text correct {len(d)}'); check(all(b[0] >= 0 and b[2] <= d[2].rect.width + 1 for b in d[2].get_text('blocks')), 'a very long name stays on the page'); [d[i].get_pixmap(dpi=60).save(os.path.join(OUT, f'ev_cert{i}.png')) for i in range(3)]
        page.select_option('#e-as', 'zip'); got(page, '#e-go', 'certs.zip'); n = zipfile.ZipFile(f('certs.zip')).namelist(); check('สมชาย ใจดี.pdf' in n and len(n) == 3, n)
        Image.new('RGB', (1500, 1000), (255, 240, 200)).save(f('bg.png')); set_files(page, '#e-bg', f('bg.png')); page.wait_for_timeout(900); page.select_option('#e-as', 'one'); got(page, '#e-go', 'bg.pdf'); px = fitz.open(f('bg.pdf'))[0].get_pixmap(dpi=40).pixel(230, 40); check(abs(px[2] - 200) < 8, f'own background printed {px}')
        page.select_option('#e-mode', 'letter'); page.fill('#e-letter', 'เรียน คุณ{ชื่อ}\n\n' + '\n'.join(f'บรรทัด {i} เรื่อง {{หลักสูตร}}' for i in range(60))); page.wait_for_timeout(900); got(page, '#e-go', 'letters.pdf'); d = fitz.open(f('letters.pdf')); check(len(d) in (6, 9) and 'เรียน คุณสมชาย ใจดี' in d[0].get_text() and 'บรรทัด 59' in d[len(d) // 3 - 1].get_text(), f'long letters run on to more pages {len(d)}'); d[0].get_pixmap(dpi=60).save(os.path.join(OUT, 'ev_letter.png'))
        check(not net.uploads(), 'nothing uploaded'); check(not net.bad_hosts(), f'no unknown hosts {net.bad_hosts()}'); check(not errs, f'no script errors {errs[:3]}')

def tour(ctx, name, th):
    page = ctx.new_page(); errs = js_errors(page)
    for s in SLUGS:
        go(page, ('th/' if th else '') + s); page.wait_for_timeout(700); w, v = page.evaluate('[document.documentElement.scrollWidth, innerWidth]'); check(w <= v, f'{s} fits the screen {w}/{v}')
        if th: x = page.evaluate("(()=>{const o=[];const w=document.createTreeWalker(document.getElementById('app'),4);while(w.nextNode()){const n=w.currentNode;if(n.parentElement.closest('select,textarea,code,canvas'))continue;const t=n.data.trim();if(/[A-Za-z]{4,}/.test(t)&&!/[\\u0E00-\\u0E7F]/.test(t))o.push(t)}return o})()"); print('     English left:', x) if x else None
        page.screenshot(path=os.path.join(OUT, f'ev_{name}_{s}.png'), full_page=False); page.locator('#app').screenshot(path=os.path.join(OUT, f'eva_{name}_{s}.png'))
    check(not errs, f'no script errors {errs[:3]}')
if PART in ('', 'phone'):
    with browser(viewport=(390, 844)) as ctx: tour(ctx, 'phone', True)
if PART in ('', 'iphone') and not os.environ.get('UPMYPDF_ENGINE') and not os.environ.get('CI'):
    with browser(engine='webkit', mobile='iPhone 13') as ctx:
        tour(ctx, 'iphone', False); page = ctx.new_page(); go(page, 'th/promptpay-qr'); page.fill('#e-id', '0812345678'); wait_for(page, "!document.getElementById('e-qr').hidden"); page.wait_for_timeout(400); got(page, '#e-dl', 'ip.png'); go(page, 'qr-code-reader'); set_files(page, '#e-pic', f('ip.png')); check(wait_for(page, "document.querySelector('.e-found')?.dataset.kind==='pay'", 30000), 'iPhone engine makes and reads a payment code')
finish('test_everyday')
