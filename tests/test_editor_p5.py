"""PDF Studio phase 5: fill-in forms inside the editor (incl. Thai), underline / strike-out /
oval / arrow / link comments, and the security check (find + remove scripts and attached files).
Reads the edited file back with PyMuPDF and pdf-lib-independent checks."""
import os, time
import fitz
from helpers import BASE, OUT, check, finish, browser, NetLog, js_errors, wait_for

src = os.path.join(OUT, 'p5_form.pdf')
d = fitz.open(); pg = d.new_page(width=595, height=842)
pg.insert_text((72, 100), 'Quarterly report for the board meeting', fontsize=16)
pg.insert_text((72, 140), 'Second line of ordinary body text here', fontsize=12)
pg.insert_text((72, 170), 'Third line that will be struck out', fontsize=12)
def widget(kind, name, rect, **kw):
    w = fitz.Widget(); w.field_type = kind; w.field_name = name; w.rect = fitz.Rect(*rect)
    for k, v in kw.items(): setattr(w, k, v)
    pg.add_widget(w)
widget(fitz.PDF_WIDGET_TYPE_TEXT, 'fullname', (72, 220, 320, 244), text_fontsize=12)
widget(fitz.PDF_WIDGET_TYPE_CHECKBOX, 'agree', (72, 260, 88, 276))
widget(fitz.PDF_WIDGET_TYPE_COMBOBOX, 'dept', (72, 290, 240, 312), choice_values=['Finance', 'Sales', 'Operations'])
pg.insert_link({'kind': fitz.LINK_URI, 'from': fitz.Rect(72, 600, 200, 620), 'uri': 'https://example.org/x'})
d.embfile_add('notes.txt', b'hello attached file', filename='notes.txt')
d.set_metadata({'author': 'Test Author', 'creator': 'Test Writer'})
d.save(src)
# add a script that runs on open (PyMuPDF cannot, so patch the catalog)
d = fitz.open(src); cat = d.pdf_catalog()
js = d.get_new_xref(); d.update_object(js, '<< /S /JavaScript /JS (app.alert\\("hi"\\);) >>')
d.xref_set_key(cat, 'OpenAction', f'{js} 0 R'); d.save(src, incremental=True, encryption=0)

def bytes_out(page):
    b = page.evaluate('Array.from(window.__pe.bytes)')
    return fitz.open(stream=bytes(b), filetype='pdf')

def page_box(page):
    return page.evaluate("(() => { const r = document.querySelector('.pe-page').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()")

def drag_pdf(page, a, b, steps=6):
    """drag between two points given in PDF points from the top-left of page 1"""
    L, T, W, H = page_box(page); k = W / 595
    page.mouse.move(L + a[0] * k, T + a[1] * k); page.mouse.down()
    page.mouse.move(L + b[0] * k, T + b[1] * k, steps=steps); page.mouse.up()

def idle(page, t=30000):
    wait_for(page, "!document.querySelector('#pe-busy.show, .pe-busy.show')", t); time.sleep(0.4)

with browser() as ctx:
    page = ctx.new_page(); net = NetLog(page); errs = js_errors(page)
    page.on('dialog', lambda dl: dl.accept('https://example.com/policy') if dl.type == 'prompt' else dl.accept())
    page.goto(BASE + 'pdf-editor/?debug')
    page.set_input_files('#pe-file', src)
    wait_for(page, "document.querySelectorAll('.pe-page').length === 1 && document.querySelector('.pe-fld')", 30000)
    idle(page)

    # ---- forms
    flds = page.evaluate("Array.from(document.querySelectorAll('.pe-fld')).map(e => [e.dataset.field, e.tagName, e.type])")
    check(len(flds) == 3, f'form fields shown as inputs ({flds})')
    page.fill('.pe-fld[data-field="fullname"]', 'สมชาย ใจดี Somchai'); page.keyboard.press('Tab'); idle(page)
    page.locator('.pe-fld[data-field="agree"]').check(); idle(page)
    page.select_option('.pe-fld[data-field="dept"]', 'Sales'); idle(page)
    out = bytes_out(page); p0 = out[0]; vals = {w.field_name: w.field_value for w in list(p0.widgets())}
    check(vals.get('fullname') == 'สมชาย ใจดี Somchai', f'Thai + English text saved in the field ({vals.get("fullname")})')
    check(vals.get('agree') not in (None, '', 'Off', False), f'check box saved ({vals.get("agree")})')
    check(vals.get('dept') == 'Sales', f'list choice saved ({vals.get("dept")})')
    # the appearance really shows Thai: render the field area and look for dark pixels
    pix = p0.get_pixmap(clip=fitz.Rect(72, 220, 320, 244), dpi=100)
    dark = sum(1 for i in range(0, len(pix.samples), pix.n) if pix.samples[i] < 120)
    check(dark > 40, f'field appearance draws the answer ({dark} dark pixels)')
    page.reload(); page.set_input_files('#pe-file', src)  # fresh start for the comment tests
    wait_for(page, "document.querySelectorAll('.pe-page').length === 1", 30000); idle(page)

    # ---- markup tools
    page.keyboard.press('u'); drag_pdf(page, (60, 125), (420, 145)); idle(page)
    page.keyboard.press('x'); drag_pdf(page, (60, 158), (380, 175)); idle(page)
    page.keyboard.press('o'); drag_pdf(page, (350, 400), (500, 480)); idle(page)
    page.keyboard.press('a'); drag_pdf(page, (100, 500), (300, 420)); idle(page)
    page.keyboard.press('l'); drag_pdf(page, (72, 84), (300, 104)); idle(page)
    out = bytes_out(page); an = {}
    p0 = out[0]
    for a in list(p0.annots()): an.setdefault(a.type[1], []).append(a)
    check('Underline' in an, f'underline comment ({list(an)})')
    if 'Underline' in an:
        r = an['Underline'][0].rect
        check(r.y0 > 120 and r.y1 < 150 and r.x1 - r.x0 > 150, f'underline snaps to the text line ({r})')
    check('StrikeOut' in an, 'strike-out comment')
    check('Circle' in an, 'oval comment')
    check('Line' in an and 'OpenArrow' in str(out.xref_get_key(an['Line'][0].xref, 'LE')), 'arrow = line comment with an arrow head')
    links = [l for l in p0.get_links() if l.get('uri') == 'https://example.com/policy']
    check(len(links) == 1, 'link to a web address')
    page.click('#pe-markbtn'); check(page.locator('#pe-markmenu').is_visible(), 'markup menu opens from the tool strip')
    page.keyboard.press('Escape')
    # comments panel lists them
    n_listed = page.evaluate("document.querySelectorAll('#pe-clist .pe-ccard, #pe-clist [data-key]').length")
    check(n_listed >= 4, f'new comments listed in the Comments panel ({n_listed})')

    # ---- security check
    page.evaluate("document.querySelector('[data-act=security]').click()")
    wait_for(page, "document.querySelectorAll('.pe-sec-item').length > 0", 20000)
    items = page.inner_text('#pe-sec-list')
    check('Scripts' in items or 'automatically' in items, 'finds the script that runs on open')
    check('Attached files: 1' in items and 'notes.txt' in items, 'finds the attached file')
    check('example.org' in items, 'lists the web link sites')
    check('Test Author' in items, 'lists hidden information')
    with page.expect_download() as dl:
        page.click('#pe-sec-report')
    rp = os.path.join(OUT, 'p5_report.html'); dl.value.save_as(rp)
    check('notes.txt' in open(rp, encoding='utf-8').read(), 'report downloads as a readable page')
    page.check('#pe-sec-meta'); page.click('#pe-sec-clean'); idle(page)
    wait_for(page, "document.querySelector('#pe-sec-msg').textContent.length > 0", 10000)
    out = bytes_out(page)
    def obj(i):
        try: return out.xref_object(i)
        except Exception: return ''
    raw = ''.join(obj(i) for i in range(1, out.xref_length())).encode()
    check(b'/JavaScript' not in raw and 'OpenAction' not in out.xref_object(out.pdf_catalog()), 'script and open action removed')
    check(out.embfile_count() == 0, 'attached file removed')
    check(not (out.metadata or {}).get('author'), 'author removed')
    check('Nothing risky' in page.inner_text('#pe-sec-msg'), f'check is clean afterwards ({page.inner_text("#pe-sec-msg")})')
    p0 = out[0]
    check(len(list(p0.widgets())) == 3 and len(list(p0.annots())) >= 4, 'form fields and comments kept')

    check(not errs, f'no JavaScript errors {errs[:3]}')
    check(not net.uploads(), 'no uploads')
finish('test_editor_p5')
