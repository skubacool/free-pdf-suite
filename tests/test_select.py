"""PDF Editor: select, move, duplicate, align, copy and delete text; dotted and drawn lines; my details; the phone layout. Parts: desk | phone."""
import base64, os, re, sys
import fitz
from helpers import *
PART = sys.argv[1] if len(sys.argv) > 1 else ''
MAKE = '''async ()=>{const b=new Uint8Array(await (await fetch('/fonts/THSarabunNew.ttf')).arrayBuffer());const d=await PDFLib.PDFDocument.create();d.registerFontkit(fontkit);const f=await d.embedFont(b,{subset:true});const p=d.addPage([595,842]);
const t=(s,x,y,c)=>p.drawText(s,{x,y,size:16,font:f,color:c||PDFLib.rgb(0,0,0)});t('ชื่อ-นามสกุล ..................................................................................',40,760);t('ตำแหน่ง ..................................................................................',40,700);
t('Alpha line',60,600,PDFLib.rgb(.8,.1,.1));t('Beta row text',90,560);t('Gamma',140,520);t('Company',40,440);p.drawLine({start:{x:110,y:438},end:{x:430,y:438},thickness:.8});for(let i=0;i<14;i++)t('Body text line '+i,40,380-i*22);
d.addPage([595,842]).drawText('Second page',{x:60,y:700,size:16,font:f});let s='';(await d.save()).forEach(c=>s+=String.fromCharCode(c));return btoa(s)}'''
BOXES = '[...document.querySelectorAll(".pe-line")].map(d=>({t:d._seg.text,sel:d.classList.contains("sel"),x:d._seg.line.x,b:d._seg.line.base,r:(r=>[r.x,r.y,r.width,r.height])(d.getBoundingClientRect())}))'
SRC = os.path.join(OUT, f'sel_src{PART}.pdf'); D = os.path.join(OUT, 'sel'); os.makedirs(D, exist_ok=True)


def start(page, path='pdf-editor/'):
    errs = js_errors(page); page.goto(BASE + path); wait_for(page, '!!window.PDFLib&&!!window.fontkit')
    if not os.path.exists(SRC): open(SRC, 'wb').write(base64.b64decode(page.evaluate(MAKE)))
    set_files(page, '#pe-file', SRC); wait_for(page, 'document.querySelectorAll(".pe-line").length>=10', 30000); page.wait_for_timeout(700); return errs


allb = lambda p, w: [b for b in p.evaluate(BOXES) if w in b['t']]
box = lambda p, w: (allb(p, w) or [None])[0]
sel = lambda p: [b['t'] for b in p.evaluate(BOXES) if b['sel']]
mid = lambda b: (b['r'][0] + b['r'][2] / 2, b['r'][1] + b['r'][3] / 2)
def idle(p): p.wait_for_timeout(500); wait_for(p, "!document.querySelector('.pe-busy.show')", 20000); p.wait_for_timeout(700)
def click(p, w, **k): p.mouse.click(*mid(box(p, w)), **k); p.wait_for_timeout(250)
shot = lambda p, n: p.screenshot(path=os.path.join(D, n + '.png'))
def saved(p, n):
    with p.expect_download(timeout=25000) as dl: p.keyboard.press('Control+Shift+S')
    f = os.path.join(D, n); dl.value.save_as(f); return fitz.open(f)


if os.path.exists(SRC): os.remove(SRC)
if PART in ('', 'desk'):
    with browser() as ctx:
        page = ctx.new_page(); errs = start(page); shot(page, 'd1_open')
        click(page, 'Alpha'); check(sel(page) == ['Alpha line'] and not page.locator('.pe-edit').count() and page.locator('#pe-selbar.show').count() == 1, f'one click selects {sel(page)}'); check(page.locator('#pe-selbar button:visible').count() == 3, 'one line: edit, duplicate, delete'); shot(page, 'd2_selected')
        a = box(page, 'Alpha'); [page.keyboard.press('ArrowRight') for _ in range(3)]; page.keyboard.press('Shift+ArrowDown'); idle(page); b = box(page, 'Alpha')
        check(abs(b['x'] - a['x'] - 3) < .3 and abs(b['b'] - a['b'] - 10) < .3 and b['sel'], f'arrow keys move it {a} {b}')
        page.keyboard.press('Control+d'); idle(page); two = allb(page, 'Alpha'); check(len(two) == 2 and sel(page) == ['Alpha line'], f'duplicate {two}')
        d = saved(page, 'dup.pdf'); reds = [s for bl in d[0].get_text('dict')['blocks'] for l in bl.get('lines', []) for s in l['spans'] if 'Alpha' in s['text']]; check(len(reds) == 2 and reds[0]['color'] == reds[1]['color'] != 0 and reds[0]['font'] == reds[1]['font'], f"the copy keeps colour and font {[(r['color'], r['font']) for r in reds]}")
        page.keyboard.press('Delete'); idle(page); check(len(allb(page, 'Alpha')) == 1 and not sel(page), 'Delete removes the copy only')
        page.keyboard.press('Control+z'); idle(page); check(len(allb(page, 'Alpha')) == 2, 'Undo brings it back'); page.keyboard.press('Control+y'); idle(page)
        # several at once
        click(page, 'Alpha'); page.keyboard.down('Shift'); click(page, 'Beta'); click(page, 'Gamma'); page.keyboard.up('Shift'); check(len(sel(page)) == 3, f'Shift+click adds {sel(page)}'); shot(page, 'd3_several')
        page.click('#pe-selbar [data-sel=left]'); idle(page); xs = [box(page, w)['x'] for w in ('Alpha', 'Beta', 'Gamma')]; check(max(xs) - min(xs) < .3 and len(sel(page)) == 3, f'left edges line up {xs}')
        q = {w: box(page, w) for w in ('Alpha', 'Beta', 'Gamma')}; x, y = mid(q['Beta']); page.mouse.move(x, y); page.mouse.down(); page.keyboard.down('Alt'); page.mouse.move(x + 60, y + 12, steps=6); shot(page, 'd4_dragging'); page.mouse.up(); page.keyboard.up('Alt'); idle(page)
        r = {w: box(page, w) for w in q}; mv = [(round(r[w]['r'][0] - q[w]['r'][0]), round(r[w]['r'][1] - q[w]['r'][1])) for w in q]; check(all(abs(m[0] - 60) < 3 and abs(m[1] - 12) < 3 for m in mv), f'the group moves together {mv}')
        page.keyboard.press('Escape'); check(not sel(page), 'Esc lets go'); g = box(page, 'Gamma'); a = box(page, 'Alpha'); page.mouse.move(a['r'][0] - 25, a['r'][1] - 8); page.mouse.down(); page.mouse.move(g['r'][0] + 30, g['r'][1] + 14, steps=6); page.mouse.up(); page.wait_for_timeout(200); check(len(sel(page)) == 3, f'a frame selects what it touches {sel(page)}')
        page.mouse.click(a['r'][0] + 330, a['r'][1]); page.wait_for_timeout(200); check(not sel(page), 'a click on empty paper lets go')
        # copy to the other page
        click(page, 'Beta'); page.keyboard.press('Control+c'); page.wait_for_timeout(600); page.click('#pe-next'); page.wait_for_timeout(1500); n = page.evaluate('+document.querySelector("#pe-pagenum").value'); page.keyboard.press('Control+v'); idle(page); d = saved(page, 'paste.pdf')
        check(n == 2 and 'Beta row text' in d[1].get_text() and 'Beta row text' in d[0].get_text(), f'copied to page 2 {n} {d[1].get_text()!r}'); page.click('#pe-prev'); page.wait_for_timeout(1200); page.keyboard.press('Escape')
        # second click edits; Done leaves it selected
        click(page, 'Gamma'); click(page, 'Gamma'); page.wait_for_selector('.pe-edit'); shot(page, 'd5_editing'); f, e = page.locator('#pe-fmt').bounding_box(), page.locator('.pe-edit').bounding_box(); check(f['y'] + f['height'] <= e['y'] + 1 or f['y'] >= e['y'] + e['height'] - 1, 'the bar does not cover the text'); check(f['height'] < 60, f"the bar is one row {f['height']}")
        page.keyboard.type(' two'); page.keyboard.press('Control+Enter'); idle(page); check(sel(page) == ['Gamma two'], f'finished text stays selected {sel(page)}'); page.keyboard.press('Enter'); page.wait_for_selector('.pe-edit'); page.keyboard.press('Escape')
        # details, then a dotted line
        s = box(page, 'ชื่อ-นาม'); page.mouse.click(s['r'][0] + s['r'][2] * .6, s['r'][1] + 10); page.wait_for_selector('.pe-edit'); check(page.locator('.pe-edit').inner_text().strip() == '', 'a click on the dots starts an empty box'); page.click('#pe-fmt-me'); page.wait_for_selector('#pe-mydetails.show'); page.fill('#pe-mydetails [name=name]', 'สมชาย ใจดี'); page.fill('#pe-mydetails [name=position]', 'วิศวกร'); shot(page, 'd6_details'); page.click('#pe-mydetails [type=submit]'); page.wait_for_timeout(300)
        check(page.locator('#pe-fmt-sug').is_visible() and 'สมชาย' in page.inner_text('#pe-fmt-sug'), 'the name is offered on a name line'); shot(page, 'd7_offer'); page.click('#pe-fmt-sug'); page.keyboard.press('Control+Enter'); idle(page)
        m = box(page, 'สมชาย'); base = s['b']; check(bool(m) and 0 < base - m['b'] < 3 and 100 < m['x'] < 125, f'it sits on the line, at its start {m} {base}')
        s = box(page, 'ตำแหน่ง') or box(page, 'ตําแหน่ง'); page.mouse.click(s['r'][0] + s['r'][2] * .5, s['r'][1] + 10); page.wait_for_selector('.pe-edit'); check('วิศวกร' in page.inner_text('#pe-fmt-sug'), 'the position is offered on a position line'); page.click('#pe-fmt-me'); page.wait_for_selector('#pe-ctx.show'); shot(page, 'd8_menu'); page.locator('#pe-ctx button').first.click(); page.wait_for_timeout(200); page.keyboard.press('Control+Enter'); idle(page)
        # a drawn line: text added with T sits just above it
        c = box(page, 'Company'); page.keyboard.press('t'); page.mouse.click(c['r'][0] + 90 * c['r'][2] / 50, c['r'][1] + 8); page.wait_for_selector('.pe-edit'); page.keyboard.type('Sample Ltd'); page.keyboard.press('Control+Enter'); idle(page); k = box(page, 'Sample'); check(bool(k) and 842 - 438 - 5 < k['b'] < 842 - 438, f'text sits on the drawn line {k}'); shot(page, 'd9_filled')
        t = saved(page, 'filled.pdf')[0].get_text(); check(all(w in t for w in ('สมชาย ใจดี', 'วิศวกร', 'Sample Ltd')) and t.count('.') == fitz.open(SRC)[0].get_text().count('.'), 'saved with everything and all the dots')
        # side menu
        check(page.locator('[data-sheet]:visible').count() == 0 and page.locator('.pe-moregrp').count() == 5, 'the other tools are folded'); page.locator('.pe-moregrp').first.click(); check(page.locator('[data-sheet=watermark]').is_visible() and not page.locator('.pe-panel .pe-emo').count(), 'a group unfolds, one icon style'); shot(page, 'd10_menu'); page.click('[data-sheet=watermark]'); page.wait_for_selector('#pe-sheet.show'); page.wait_for_timeout(600); shot(page, 'd11_sheet'); page.click('#pe-sheet-close')
        check(not errs, f'no script errors {errs[:3]}')
    with browser() as ctx:  # the Thai page, in the dark look
        page = ctx.new_page(); page.add_init_script("localStorage.setItem('upmypdf_theme','dark')"); errs = start(page, 'th/pdf-editor/'); page.wait_for_timeout(800); click(page, 'Alpha'); bar = page.inner_text('#pe-selbar'); click(page, 'Alpha'); page.wait_for_selector('.pe-edit'); page.click('#pe-fmt-me'); page.wait_for_selector('#pe-mydetails.show'); shot(page, 'd12_thai_dark')
        seen = bar + page.inner_text('#pe-mydetails') + page.locator('#pe-fmt').evaluate('e=>[...e.querySelectorAll("button")].map(b=>b.innerText+b.title).join(" ")'); left = [w for w in re.findall(r'[A-Za-z]{3,}', seen) if w not in ('Ctrl', 'Enter', 'Esc', 'PDF', 'Angsana', 'Cordia', 'Tahoma', 'Calibri')]; check(not left, f'nothing English is left on the Thai page {left}')
        ink = page.locator('#pe-undo').evaluate('e=>getComputedStyle(e).color'); check(ink == 'rgb(226, 232, 240)', f'the dark top bar has light icons {ink}'); check(not errs, f'no script errors {errs[:3]}')
if PART in ('', 'phone') and os.environ.get('UPMYPDF_ENGINE') != 'firefox':  # Firefox has no phone mode
    with browser(mobile='Pixel 5') as ctx:
        page = ctx.new_page(); errs = start(page); W = page.evaluate('innerWidth'); shot(page, 'm1_open')
        s = page.locator('#pe-save').bounding_box(); check(page.locator('#pe-save').is_visible() and s['x'] + s['width'] <= W and s['height'] >= 40, f'Save is on the screen {s}')
        small = page.evaluate("[...document.querySelectorAll('.pe-top button,.pe-top a,.pe-strip button')].filter(b=>b.offsetParent).filter(b=>{const r=b.getBoundingClientRect();return r.height<40||r.width<36}).map(b=>b.id||b.title)"); check(not small, f'buttons are big enough for a finger {small}')
        page.tap('#pe-topmore'); page.wait_for_selector('#pe-ctx.show'); m = page.inner_text('#pe-ctx'); shot(page, 'm2_more'); check('Download' in m and 'Open' in m and 'Print' in m, 'the rest is behind the three dots'); page.keyboard.press('Escape'); page.wait_for_timeout(200)
        b = box(page, 'Alpha'); page.touchscreen.tap(*mid(b)); page.wait_for_timeout(2500); b = box(page, 'Alpha'); check(sel(page) == ['Alpha line'] and b['r'][3] > 14 and 56 < b['r'][1] < 600, f'a tap selects and comes closer {b}'); shot(page, 'm3_selected')
        page.touchscreen.tap(*mid(b)); page.wait_for_selector('.pe-edit'); page.wait_for_timeout(500); e, f = page.locator('.pe-edit').bounding_box(), page.locator('#pe-fmt').bounding_box(); check(e['y'] + e['height'] <= f['y'] and e['y'] > 56, f'the bar is under the text, not on it {e} {f}'); check(f['x'] >= 0 and f['x'] + f['width'] <= W + 1 and page.locator('#pe-fmt-done').bounding_box()['x'] + page.locator('#pe-fmt-done').bounding_box()['width'] <= W, f'the bar fits the screen {f}'); shot(page, 'm4_editing')
        page.keyboard.type(' x'); page.tap('#pe-fmt-done'); idle(page); check(bool(box(page, 'Alpha line x')), 'typed text is kept'); page.evaluate("document.querySelector('#pe-view').scrollLeft=0"); shot(page, 'm5_done')
        s = box(page, 'ชื่อ-นาม'); page.evaluate("document.querySelector('#pe-view').scrollTop=0"); page.wait_for_timeout(300); s = box(page, 'ชื่อ-นาม'); page.touchscreen.tap(s['r'][0] + 200, s['r'][1] + 10); page.wait_for_selector('.pe-edit'); page.keyboard.type('สมชาย'); shot(page, 'm6_fill'); page.tap('#pe-fmt-done'); idle(page)
        with page.expect_download(timeout=25000) as dl:
            page.tap('#pe-topmore'); page.wait_for_selector('#pe-ctx.show'); page.locator('#pe-ctx button', has_text='Download').tap()
        dl.value.save_as(os.path.join(D, 'phone.pdf')); t = fitz.open(os.path.join(D, 'phone.pdf'))[0].get_text(); check('Alpha line x' in t and 'สมชาย' in t, 'the phone file is right'); check(not errs, f'no script errors {errs[:3]}')
finish('test_select')
