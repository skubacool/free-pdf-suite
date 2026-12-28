"""Pages one level below a tool: each carries only its own tool, is linked both ways and still does its job.
CSV to PDF keeps values and Thai text, and cuts nothing off."""
import os, re, sys, glob
from helpers import BASE, OUT, check, finish, browser, js_errors, sample_pdf, sample_image, set_files, wait_for
import fitz

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
pages = sorted(os.path.dirname(os.path.relpath(f, ROOT)).replace('\\', '/') for f in glob.glob(os.path.join(ROOT, '*', '*', 'index.html'))
               if re.search(r'data-default-tool="', open(f, encoding='utf8').read()) and os.path.relpath(f, ROOT).split(os.sep)[0] not in ('th', 'es', 'id', 'pt', 'vi'))
read = lambda p: open(os.path.join(ROOT, p, 'index.html'), encoding='utf8').read()
bad = []
for d in pages:
    s, parent = read(d), d.split('/')[0]
    if len(re.findall(r'id="panel-', s)) != 1: bad.append((d, 'other tools'))
    if f'href="/{d}/"' not in read(parent): bad.append((d, 'not linked from the tool page'))
    if f'href="/{parent}/"' not in s: bad.append((d, 'no link back'))
check(len(pages) == 29 and not bad, f'{len(pages)} pages: one tool each, linked both ways {bad[:5]}')

one = sample_pdf(os.path.join(OUT, 'sub.pdf'), pages=3)
pic = sample_image(os.path.join(OUT, 'sub.jpg'))
csv = os.path.join(OUT, 'sub.csv'); open(csv, 'w', encoding='utf8').write('a,b\n1,2\n')


CACHE = {}


def steady(ctx):
    """The library host sometimes answers with a bot check instead of the file: ask again, so this test judges our pages."""
    def serve(route):
        u = route.request.url
        for _ in range(12):
            if u in CACHE: break
            r = route.fetch()
            if r.status == 200: CACHE[u] = (r.headers, r.body())
        if u in CACHE: route.fulfill(status=200, headers=CACHE[u][0], body=CACHE[u][1])
        else: route.abort()
    ctx.route('https://cdn.jsdelivr.net/**', serve)


def ready(page, path):
    page.goto(BASE + path + '/'); page.wait_for_load_state('load'); page.wait_for_timeout(1200)


def result(page, k, name, timeout=240000):
    st = wait_for(page, f"!document.querySelector('#res-{k}').classList.contains('hidden') || (document.querySelector('#status-{k}').textContent.includes('❌') && document.querySelector('#status-{k}').textContent)", timeout)
    if not check(st is True, f'{name}: makes a result {"" if st is True else st}'): return None
    with page.expect_download() as dl: page.locator(f'#dl-{k}').evaluate('b=>b.click()')
    out = os.path.join(OUT, 'sub-' + dl.value.suggested_filename); dl.value.save_as(out); return out


# every tool that has such a page, run once from one of them
done = set()
with browser() as ctx:
    steady(ctx); page = ctx.new_page(); errs = js_errors(page)
    for d in pages:
        k = re.search(r'data-default-tool="([^"]*)', read(d))[1]
        if k in done: continue
        done.add(k); ready(page, d)
        files = {'excel2pdf': [csv], 'img2pdf': [pic], 'merge': [one, one]}.get(k, [one])
        page.set_input_files(f'#file-{k}', files); page.wait_for_timeout(1500)
        if k == 'split': page.fill('#range-split', '1-2')
        if k == 'protect': page.fill('#pw-protect', 'test-only-1')
        if k == 'redact':
            c = page.locator('#preview-redact'); c.scroll_into_view_if_needed(); b = c.bounding_box()
            page.mouse.move(b['x'] + 40, b['y'] + 40); page.mouse.down(); page.mouse.move(b['x'] + 160, b['y'] + 90, steps=5); page.mouse.up()
        if k == 'sign':
            page.click('[data-sigmode=type]'); page.fill('#sig-type-text', 'Test'); page.wait_for_timeout(500)
            c = page.locator('#preview-sign'); c.scroll_into_view_if_needed(); c.click(position={'x': 120, 'y': 120})
        page.wait_for_timeout(300); page.click(f'#btn-{k}', timeout=20000)
        result(page, k, f'{d} ({k})')
    check(len(done) == 18, f'{len(done)} different tools tried')
    # A library the host would not hand to a background worker is not a fault in these pages (each tool still had to make its file).
    errs = [e for e in errs if 'dynamically imported module: https://cdn.jsdelivr.net/' not in e]
    check(not errs, f'no script errors {errs[:3]}')


def table(data, name='t'):
    f = os.path.join(OUT, name + '.csv'); open(f, 'wb').write(data)
    ready(page, 'excel-to-pdf/csv-to-pdf'); page.set_input_files('#file-excel2pdf', f); page.wait_for_timeout(300); page.click('#btn-excel2pdf')
    out = result(page, 'excel2pdf', f'CSV {name}')
    return ''.join(p.get_text() for p in fitz.open(out)) if out else ''


with browser() as ctx:
    steady(ctx); page = ctx.new_page()
    thai = 'ชื่อ,เมือง\nสมชาย,กรุงเทพ\n'
    for name, enc in (('utf-8', 'utf-8'), ('utf-8-mark', 'utf-8-sig'), ('utf-16', 'utf-16'), ('thai-874', 'cp874')):
        t = table(thai.encode(enc), name); check('กรุงเทพ' in t and 'เมือง' in t, f'Thai text from {name}')
    check('Zürich' in table('a,b\nRenée,Zürich\n'.encode('cp1252'), 'western'), 'accented text from an old Western file')
    t = table(b'id;phone;date\n00123;0812345678;01/02/2026\n', 'as-written')
    check(all(v in t for v in ('00123', '0812345678', '01/02/2026')), 'values stay as written, semicolons recognised')
    wide = ','.join(f'c{i}' for i in range(30)) + '\n' + ','.join(f'value-number-{i}' for i in range(30)) + '\n'
    t = re.sub(r'\s', '', table(wide.encode(), 'wide')); check(all(f'value-number-{i}' in re.sub(r'\s', '', t) or str(i) in t for i in range(30)) and t.count('value') == 30, 'wide table: every column is there')
    t = table(('a,b\n' + 'word ' * 60 + 'END,z\n').encode(), 'long'); check(t.split().count('word') == 60 and 'END' in t, 'long cell: nothing cut off')
import datetime, openpyxl
book = openpyxl.Workbook(); sheet = book.active; sheet.append(['date', 'price', 'share']); sheet.append([datetime.date(2026, 2, 1), 1234.5, 0.05])
for cell, fmt in (('A2', 'dd/mm/yyyy'), ('B2', '#,##0.00'), ('C2', '0%')): sheet[cell].number_format = fmt
xlsx = os.path.join(OUT, 'book.xlsx'); book.save(xlsx)
with browser() as ctx:
    steady(ctx); page = ctx.new_page(); ready(page, 'excel-to-pdf'); page.set_input_files('#file-excel2pdf', xlsx); page.wait_for_timeout(300); page.click('#btn-excel2pdf')
    out = result(page, 'excel2pdf', 'Excel file'); t = ''.join(p.get_text() for p in fitz.open(out)) if out else ''
    check(all(v in t for v in ('01/02/2026', '1,234.50', '5%')), 'Excel dates and numbers print as the sheet shows them')
finish('test_subpages')
