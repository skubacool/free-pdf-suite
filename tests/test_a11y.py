"""PDF accessibility checker: untagged form PDF with a scanned page fails the right checks,
auto-fix sets title / language / tooltips / tab order; a tagged PDF passes tags + headings and
flags the picture without a description."""
import os, fitz
from helpers import BASE, OUT, check, finish, browser, NetLog, js_errors, wait_for

bad = os.path.join(OUT, 'a11y_bad.pdf'); d = fitz.open()
p = d.new_page(); p.insert_text((72, 100), 'Leave request form', fontsize=18)
w = fitz.Widget(); w.field_type = fitz.PDF_WIDGET_TYPE_TEXT; w.field_name = 'employee_name'; w.rect = fitz.Rect(72, 140, 300, 162); p.add_widget(w)
p2 = d.new_page(); p2.draw_rect(fitz.Rect(72, 72, 400, 300), color=(0, 0, 0), fill=(.8, .8, .8))  # scanned-looking page, no text
d.save(bad)

good = os.path.join(OUT, 'a11y_good.pdf'); d = fitz.open(); p = d.new_page(); p.insert_text((72, 100), 'Annual report', fontsize=18); p.insert_text((72, 140), 'Body text of the report.', fontsize=11)
d.set_metadata({'title': 'Annual report'}); d.save(good)
d = fitz.open(good); cat = d.pdf_catalog()
root, h1, fig, par = (d.get_new_xref() for _ in range(4))
pref = d.page_xref(0)
d.update_object(h1, f'<< /Type /StructElem /S /H1 /P {root} 0 R /Pg {pref} 0 R /K 0 >>')
d.update_object(par, f'<< /Type /StructElem /S /P /P {root} 0 R /Pg {pref} 0 R /K 1 >>')
d.update_object(fig, f'<< /Type /StructElem /S /Figure /P {root} 0 R /Pg {pref} 0 R /K 2 >>')
d.update_object(root, f'<< /Type /StructTreeRoot /K [{h1} 0 R {par} 0 R {fig} 0 R] >>')
d.xref_set_key(cat, 'StructTreeRoot', f'{root} 0 R'); d.xref_set_key(cat, 'MarkInfo', '<< /Marked true >>'); d.xref_set_key(cat, 'Lang', '(en-US)')
d.xref_set_key(cat, 'ViewerPreferences', '<< /DisplayDocTitle true >>')
d.save(good, incremental=True, encryption=0)

def levels(page):
    return page.evaluate("Object.fromEntries(window.__a11y.st.res.items.map(i => [i.id, i.level]))")

with browser() as ctx:
    page = ctx.new_page(); net = NetLog(page); errs = js_errors(page)
    page.goto(BASE + 'pdf-accessibility-checker/'); page.wait_for_function('window.__a11y')
    page.set_input_files('#a-file', bad); wait_for(page, 'window.__a11y.st.res', 30000)
    L = levels(page); print(L)
    check(L['tags'] == 'fail', 'untagged PDF fails the tags check')
    check(L['title'] == 'fail' and L['lang'] == 'fail', 'missing title and language found')
    check(L['text'] == 'warn' and '2' in page.inner_text('#a-list'), 'scanned page 2 found')
    check(L.get('tips') == 'fail' and L.get('tabs') == 'fail', 'form field without description and tab order found')
    check(not page.locator('#a-fixbox').is_hidden(), 'fix box offered')
    page.fill('#a-title', 'Leave request form'); page.select_option('#a-lang', 'th-TH')
    with page.expect_download() as dl: page.click('#a-fix')
    fx = os.path.join(OUT, 'a11y_fixed.pdf'); dl.value.save_as(fx)
    f = fitz.open(fx); c = f.pdf_catalog()
    check(f.metadata.get('title') == 'Leave request form', 'title set')
    check('th-TH' in f.xref_get_key(c, 'Lang')[1], 'language set')
    check('true' in f.xref_get_key(c, 'ViewerPreferences/DisplayDocTitle')[1], 'title shown in the window')
    f0 = f[0]
    def has_tu():
        for x in range(1, f.xref_length()):
            try:
                if 'employee' in f.xref_get_key(x, 'TU')[1]: return True
            except Exception: pass
        return False
    check(has_tu(), 'field description added')
    check(f.xref_get_key(f0.xref, 'Tabs')[1] == '/S', 'tab order follows structure')
    wait_for(page, "window.__a11y.st.res && window.__a11y.st.res.items.find(i => i.id === 'title').level === 'pass'", 20000)
    L = levels(page); check(L['title'] == 'pass' and L['lang'] == 'pass' and L['tips'] == 'pass' and L['tabs'] == 'pass', f're-check after fixing passes ({L})')
    with page.expect_download() as dl: page.click('#a-report')
    rp = os.path.join(OUT, 'a11y_report.html'); dl.value.save_as(rp); check('Tagged PDF' in open(rp, encoding='utf-8').read(), 'report downloads')
    page.set_input_files('#a-file', good); wait_for(page, "window.__a11y.st.res && window.__a11y.st.res.facts.marked", 30000)
    L = levels(page); print(L)
    check(L['tags'] == 'pass' and L['title'] == 'pass' and L['lang'] == 'pass' and L['text'] == 'pass', 'tagged PDF passes tags, title, language, text')
    check(L['head'] == 'pass', 'heading found')
    check(L['alt'] == 'fail', 'picture without a description flagged')
    page.goto(BASE + 'th/pdf-accessibility-checker/'); page.wait_for_function('window.__a11y')
    page.set_input_files('#a-file', bad); wait_for(page, 'window.__a11y.st.res', 30000)
    check('ชื่อเอกสาร' in page.inner_text('#a-list'), 'Thai page reports in Thai')
    check(not errs, f'no JavaScript errors {errs[:3]}')
    check(not net.uploads(), 'no uploads')
finish('test_a11y')
