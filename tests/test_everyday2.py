"""The second set of everyday tools: answers against known values, PDFs opened again, payment codes read back.
Parts: calc | play | docs | parcel | phone | iphone."""
import io, os, re, sys
import fitz, openpyxl
import helpers
from helpers import BASE, OUT, finish, browser, NetLog, js_errors, set_files, wait_for

D = os.path.join(OUT, 'every'); os.makedirs(D, exist_ok=True)
f = lambda n: os.path.join(D, n)
check = lambda ok, msg: helpers.check(ok, str(msg))
PART = sys.argv[1] if len(sys.argv) > 1 else ''
SLUGS = ['income-tax-calculator', 'overtime-severance-calculator', 'electricity-cost-calculator', 'savings-calculator', 'fuel-cost-calculator', 'gpa-calculator', 'bmi-calculator', 'random-picker', 'online-timer', 'meeting-time-planner', 'email-signature-maker', 'quotation-invoice-maker', 'parcel-label-maker', 'calendar-maker', 'split-bill']
READY = "document.getElementById('app')?.dataset.ready==='1'"
def go(page, slug): page.goto(f'{BASE}{slug}/'); check(wait_for(page, READY, 20000), f'{slug} opens')
def ans(page, label): return page.locator('.e-ans:visible', has=page.locator('span', has_text=re.compile('^' + re.escape(label)))).first.locator('strong').inner_text()
def got(page, sel, name):
    with page.expect_download(timeout=60000) as d: page.locator(sel).locator('visible=true').first.click()
    d.value.save_as(f(name)); return d.value.suggested_filename
def end(net, errs): check(not net.uploads(), 'nothing uploaded'); check(not net.bad_hosts(), f'no unknown hosts {net.bad_hosts()}'); check(not errs, f'no script errors {errs[:3]}')
def shown(page): wait_for(page, "document.querySelectorAll('#d-prev img').length>0", 30000); page.wait_for_timeout(700)
def flat(s): return re.sub(r'\s+', ' ', s)

if PART in ('', 'calc'):
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); net = NetLog(page)
        go(page, 'income-tax-calculator'); page.fill('#m-monthly', '50,000'); check(ans(page, 'Tax for the year') == '20,450.00 baht', ans(page, 'Tax for the year')); page.fill('#m-paid', '25000'); check(ans(page, 'To be refunded') == '4,550.00 baht', 'refund'); page.check('#m-spouse'); check(ans(page, 'Net income') == '369,500.00 baht', ans(page, 'Net income')); page.fill('#m-monthly', '10000'); check(page.input_value('#m-sso') == '6,000', page.input_value('#m-sso')); page.fill('#m-monthly', 'abc'); check('numbers only' in page.inner_text('#app'), 'letters refused')
        go(page, 'overtime-severance-calculator'); check(ans(page, 'Extra pay') == '1,125.00 baht', ans(page, 'Extra pay')); page.click('[role=tab][data-id=severance]'); page.fill('#m-a', '2020-01-01'); page.fill('#m-b', '2025-12-31'); check(ans(page, 'Severance pay') == '240,000.00 baht' and ans(page, 'Days') == '240 days', ans(page, 'Severance pay'))
        go(page, 'electricity-cost-calculator'); a = ans(page, 'Cost each month'); check(a == '1,128.00 baht', a); page.select_option('#m-addapp', '3'); check(ans(page, 'Units each month') == '334.5', ans(page, 'Units each month')); page.locator('.e-r .c-x').first.click(); check(ans(page, 'Units each month') == '94.5', 'row removed')
        go(page, 'savings-calculator'); page.fill('#m-start', '0'); page.fill('#m-monthly', '1000'); page.fill('#m-rate', '12'); page.fill('#m-years', '1'); check(ans(page, 'Total at the end') == '12,682.50 baht', ans(page, 'Total at the end')); page.click('[role=tab][data-id=goal]'); check('baht' in ans(page, 'Save each month'), ans(page, 'Save each month'))
        go(page, 'fuel-cost-calculator'); page.fill('#m-km', '140'); page.check('#m-back'); page.fill('#m-people', '2'); check(ans(page, 'Cost of the trip') == '700.00 baht' and ans(page, 'Per person') == '350.00 baht', ans(page, 'Cost of the trip')); page.select_option('#m-car', 'e'); check('kWh' in ans(page, 'Electricity used'), ans(page, 'Electricity used'))
        go(page, 'gpa-calculator'); check(ans(page, 'Grade average') == '3.50', ans(page, 'Grade average')); page.fill('#m-old', '3'); page.fill('#m-oldc', '9'); check(ans(page, 'New overall') == '3.25', ans(page, 'New overall'))
        go(page, 'bmi-calculator'); check(ans(page, 'Your BMI') == '23.0' and ans(page, 'Range') == 'Overweight', ans(page, 'Range')); page.fill('#m-cm', '20'); check('centimetres' in page.inner_text('#app'), 'impossible height refused')
        end(net, errs)
if PART in ('', 'play'):
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); net = NetLog(page)
        go(page, 'random-picker'); page.fill('#m-names', 'A1\nB2\nC3'); page.fill('#m-n', '2'); page.click('#m-pick'); wait_for(page, "document.querySelectorAll('.e-log li').length===2"); w = page.locator('.e-log li').all_inner_texts(); check(sorted(w + [page.input_value('#m-names')]) == ['A1', 'B2', 'C3'], w)
        page.click('[role=tab][data-id=teams]'); page.fill('#m-team', '\n'.join('abcdefg')); page.click('#m-teamgo'); check(sorted(page.locator('#m-teams li').all_inner_texts()) == list('abcdefg') and page.locator('#m-teams .st-card').count() == 2, 'teams'); page.click('[role=tab][data-id=number]'); page.fill('#m-lo', '5'); page.fill('#m-hi', '6'); page.click('#m-numgo'); check(page.inner_text('#m-num') in '56', page.inner_text('#m-num'))
        go(page, 'online-timer'); v = page.locator('.e-body > div:visible, #app'); page.locator('#m-min').first.fill('0.05'); page.locator('[data-e=go]:visible').click(); page.wait_for_timeout(1300); t = page.locator('.e-clock:visible').inner_text(); check(t in ('00:02', '00:01'), t); check(t[:3] in page.title(), page.title()); page.wait_for_timeout(2500); check(page.locator('.e-clock:visible').inner_text() == '00:00' and 'Time is up' in page.inner_text('body'), 'countdown ends')
        page.click('[role=tab][data-id=stopwatch]'); page.locator('[data-e=go]:visible').click(); page.wait_for_timeout(1200); page.locator('[data-e=go]:visible').click(); t = page.locator('.e-clock:visible').inner_text(); check('00:01' in t, t); page.click('[role=tab][data-id=focus]'); check(page.locator('.e-clock:visible').inner_text() == '25:00', 'focus timer')
        go(page, 'meeting-time-planner'); page.fill('#m-day', '2026-07-01'); page.evaluate("(()=>{const s=document.getElementById('m-time');s.value=1200;s.dispatchEvent(new Event('input'))})()"); z = lambda k: flat(page.inner_text(f'[data-zone="{k}"]')); check('20:00' in z('Asia/Bangkok') and '14:00' in z('Europe/London') and '09:00' in z('America/New_York') and '22:00' in z('Asia/Tokyo'), z('Europe/London')); page.select_option('#m-city', 'Asia/Dubai'); check('17:00' in z('Asia/Dubai'), 'city added')
        go(page, 'email-signature-maker'); page.fill('#m-name', 'A <b>&"'); page.fill('#m-web', 'javascript:alert(1)'); h = page.inner_html('#m-sig'); check('&lt;b&gt;' in h and 'href="javascript' not in h, 'typed text stays text'); page.fill('#m-web', 'example.com'); check('href="https://example.com"' in page.inner_html('#m-sig'), 'web link'); check(got(page, '#m-dl', 'sig.htm') == 'signature.htm' and '<table' in open(f('sig.htm'), encoding='utf8').read(), 'signature file'); page.click('#m-copy'); page.wait_for_timeout(300); check('Copied' in page.inner_text('body'), 'copied')
        end(net, errs)
if PART in ('', 'docs'):
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); net = NetLog(page)
        go(page, 'th/quotation-invoice-maker'); shown(page); page.select_option('#d-kind', 'tax'); page.fill('#d-from', 'บริษัท น้ำทิพย์ จำกัด'); page.fill('#d-to', 'คุณสมชาย ใจดี'); page.wait_for_timeout(600); check('13 หลัก' in page.inner_text('#d-msg'), page.inner_text('#d-msg')); page.fill('#d-tax', '0105500000000')
        page.locator('[data-k=q]').first.fill('2'); page.locator('[data-k=p]').first.fill('1,250.50'); page.select_option('#d-wht', '3'); page.wait_for_timeout(700); name = got(page, '#d-go', 'doc.pdf'); d = fitz.open(f('doc.pdf')); t = flat(d[0].get_text()); check(name.startswith('TX') and len(d) == 1, name)
        for w in ('ใบกำกับภาษี / ใบเสร็จรับเงิน', 'บริษัท น้ำทิพย์ จำกัด', 'คุณสมชาย ใจดี', '2,501.00', '175.07', '2,676.07', '75.03', '2,601.04', 'สองพันหกร้อยเจ็ดสิบหกบาทเจ็ดสตางค์'): check(w in t, f'in the PDF: {w}')
        for i in range(45): page.click('[data-e=addrow]')
        for i in range(1, 46): page.locator('[data-k=name]').nth(i).fill(f'รายการที่ {i}')
        page.wait_for_timeout(900); got(page, '#d-go', 'doc2.pdf'); d = fitz.open(f('doc2.pdf')); check(len(d) >= 2 and all('ใบกำกับภาษี' in p.get_text() for p in d) and 'หน้า 2' in flat(d[1].get_text()), f'{len(d)} pages'); [p.get_pixmap(dpi=70).save(f(f'doc_{i}.png')) for i, p in enumerate(d)]
        page.reload(); wait_for(page, READY); page.wait_for_timeout(800); check(page.input_value('#d-from') == 'บริษัท น้ำทิพย์ จำกัด', 'draft kept on this device'); page.click('#d-new'); check(page.input_value('#d-to') == '' and page.input_value('#d-from') != '', 'new document keeps the seller')
        go(page, 'quotation-invoice-maker'); page.wait_for_timeout(600); page.select_option('#d-kind', 'delivery'); page.select_option('#d-lang', 'en'); page.locator('[data-k=name]').first.fill('Chairs'); page.wait_for_timeout(700); got(page, '#d-go', 'dn.pdf'); t = fitz.open(f('dn.pdf'))[0].get_text(); check('Delivery Note' in t and 'Chairs' in t and 'Total' not in t, 'delivery note without prices'); fitz.open(f('dn.pdf'))[0].get_pixmap(dpi=70).save(f('dn.png'))
        end(net, errs)
if PART in ('', 'parcel'):
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); net = NetLog(page)
        go(page, 'th/parcel-label-maker'); shown(page); page.fill('#d-sender', 'ร้านตัวอย่าง 1 ถนนใหญ่ กรุงเทพฯ 10200'); page.locator('.e-body textarea, #app textarea').nth(1).fill('\n'.join(f'ลูกค้าคนที่ {i}\t0812345678\t{i} ถนนสุขุมวิท แขวงคลองเตย เขตคลองเตย กรุงเทพมหานคร\t{"1011" if i == 3 else "10110"}' for i in range(1, 7))); page.wait_for_timeout(1200); check('6' in page.inner_text('#d-msg') and 'คนที่ 3' in page.inner_text('#d-msg'), page.inner_text('#d-msg'))
        for size, n, w in (('a4x4', 2, 210), ('a4x8', 1, 210), ('t100x150', 6, 100), ('t100x75', 6, 100)): page.select_option('#d-size', size); page.wait_for_timeout(700); got(page, '#d-go', f'p_{size}.pdf'); d = fitz.open(f(f'p_{size}.pdf')); check(len(d) == n and abs(d[0].rect.width / 72 * 25.4 - w) < .6 and 'ลูกค้าคนที่ 1' in d[0].get_text(), f'{size}: {len(d)} pages'); d[0].get_pixmap(dpi=70).save(f(f'p_{size}.png'))
        go(page, 'th/calendar-maker'); page.fill('#d-year', '2570'); page.fill('#d-ev', '1/1/2570 วันขึ้นปีใหม่\n13/4/2570 วันสงกรานต์\n99/9/2570 ผิด'); page.wait_for_timeout(500); shown(page); check('99/9/2570' in page.inner_text('#d-msg'), page.inner_text('#d-msg')); got(page, '#d-go', 'cal.pdf'); d = fitz.open(f('cal.pdf')); t = [flat(p.get_text()) for p in d]; check(len(d) == 12 and 'มกราคม 2570' in t[0] and 'วันขึ้นปีใหม่' in t[0] and 'วันสงกรานต์' in t[3] and re.search(r'\b28\b', t[1]) and not re.search(r'\b29\b', t[1]), f'{len(d)} months'); d[3].get_pixmap(dpi=60).save(f('cal3.png'))
        page.select_option('#d-layout', 'year'); page.wait_for_timeout(700); got(page, '#d-go', 'caly.pdf'); d = fitz.open(f('caly.pdf')); check(len(d) == 1 and 'ธันวาคม' in d[0].get_text(), 'year on one page'); d[0].get_pixmap(dpi=60).save(f('caly.png'))
        go(page, 'split-bill'); page.fill('#d-people', 'Ann\nBob\nCat'); page.locator('[data-k=amt]').first.fill('1000'); page.fill('#d-service', '10'); page.fill('#d-vat', '7'); page.fill('#d-pp', '0812345678'); page.wait_for_timeout(300); s = page.evaluate('window.__split'); check(s['total'] == 117700 and sum(s['parts']) == 117700, s); check(page.locator('.e-share canvas').count() == 3, 'a code for each person'); page.locator('.e-share canvas').first.screenshot(path=f('sp.png'))
        go(page, 'qr-code-reader'); set_files(page, '#e-pic', f('sp.png')); check(wait_for(page, "/392\\.3/.test(document.getElementById('app').innerText)", 15000), 'payment code holds the right amount')
        end(net, errs)
def tour(ctx, name, th):
    page = ctx.new_page(); errs = js_errors(page)
    for s in SLUGS:
        go(page, ('th/' if th else '') + s); page.wait_for_timeout(700); w, v = page.evaluate('[document.documentElement.scrollWidth, innerWidth]'); check(w <= v, f'{s} fits the screen {w}/{v}')
        page.locator('#app').screenshot(path=os.path.join(OUT, f'evb_{name}_{s}.png'))
    check(not errs, f'no script errors {errs[:3]}')
if PART in ('', 'phone'):
    with browser(viewport=(390, 844)) as ctx: tour(ctx, 'phone', True)
if PART in ('', 'iphone') and not os.environ.get('UPMYPDF_ENGINE') and not os.environ.get('CI'):
    with browser(engine='webkit', mobile='iPhone 13') as ctx: tour(ctx, 'iphone', False)
finish('test_everyday2')
