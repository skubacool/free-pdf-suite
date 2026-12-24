"""Text boxes in the PDF Editor: a typed line is one box even when the PDF's font lacks some of its letters, Enter
adds a row in the same box, and the whole box is dragged, edited and saved together without touching what is under it."""
import base64, os, re, sys
import fitz
from helpers import *

MAKE = '''async ()=>{const b=new Uint8Array(await (await fetch('/fonts/THSarabunNew.ttf')).arrayBuffer());const d=await PDFLib.PDFDocument.create();d.registerFontkit(fontkit);const f=await d.embedFont(b,{subset:true});const p=d.addPage([595,400]);
p.drawText('ยศ, ชื่อ- สกุล ..................................................................................',{x:40,y:300,size:16,font:f});p.drawText('ตำแหน่ง ..................................................................................',{x:40,y:200,size:16,font:f});
let s='';(await d.save()).forEach(c=>s+=String.fromCharCode(c));return btoa(s)}'''
ROW1, ROW2 = 'ภาษาไทย ทดลองร่วม', 'บรรทัดที่สอง ABC'  # neither fits the letters in the file's own font
flat = lambda s: re.sub(r'\s+', '', s).replace('ํา', 'ำ')


def go(ctx, first):
    page = ctx.new_page(); errs = js_errors(page); page.goto(BASE + 'pdf-editor/'); wait_for(page, '!!window.PDFLib&&!!window.fontkit')
    src = os.path.join(OUT, 'box_src.pdf')
    if first: open(src, 'wb').write(base64.b64decode(page.evaluate(MAKE)))
    set_files(page, '#pe-file', src); wait_for(page, 'document.querySelectorAll(".pe-line").length>=2', 30000); page.wait_for_timeout(500)
    return page, errs


def save(page, name):
    with page.expect_download(timeout=25000) as dl: page.keyboard.press('Control+Shift+S')
    p = os.path.join(OUT, name); dl.value.save_as(p); return p


BOXES = '[...document.querySelectorAll(".pe-line")].map(d=>({t:d._seg.text,r:(r=>[r.x,r.y,r.width,r.height])(d.getBoundingClientRect())}))'
box = lambda page, w: next((b for b in page.evaluate(BOXES) if w in b['t']), None)


def drag(page, b, dx, dy):
    x, y = b['r'][0] + b['r'][2] / 2, b['r'][1] + 10
    page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + dx / 2, y + dy / 2, steps=4); page.keyboard.down('Alt'); page.mouse.move(x + dx, y + dy, steps=6); page.mouse.up(); page.keyboard.up('Alt'); page.wait_for_timeout(2500)


with browser() as ctx:
    page, errs = go(ctx, True)
    dots = fitz.open(os.path.join(OUT, 'box_src.pdf'))[0].get_text().count('.')
    n0 = len(page.evaluate(BOXES)); a = box(page, 'ยศ')
    page.keyboard.press('t'); page.mouse.click(a['r'][0] + 200, a['r'][1] + 12); page.wait_for_selector('.pe-edit')
    page.keyboard.type(ROW1); page.keyboard.press('Enter'); page.keyboard.type(ROW2); page.wait_for_timeout(300)
    check(page.locator('.pe-edit').inner_text().split('\n')[:2] == [ROW1, ROW2], 'Enter adds a second row in the box'); page.screenshot(path=os.path.join(OUT, 'box_typing.png'))
    page.keyboard.press('Control+Enter'); page.wait_for_timeout(2500); page.keyboard.press('Escape'); page.wait_for_timeout(500)
    b = box(page, 'ทดลอง'); check(bool(b) and b['t'] == f'{ROW1}\n{ROW2}' and len(page.evaluate(BOXES)) == n0 + 1, f'two rows are one box {b}')
    p = save(page, 'box_1.pdf'); t = fitz.open(p)[0].get_text(); check(flat(ROW1) in flat(t) and flat(ROW2) in flat(t) and t.count('.') == dots, f'saved with every letter and all the dots {t!r}')
    drag(page, b, 60, 45); c = box(page, 'ทดลอง')
    check(bool(c) and c['t'] == b['t'] and abs(c['r'][0] - b['r'][0] - 60) < 4 and abs(c['r'][1] - b['r'][1] - 45) < 4, f'the whole box moves {b} {c}')
    p = save(page, 'box_2.pdf'); t = fitz.open(p)[0].get_text(); check(flat(t).count(flat(ROW1)) == 1 and flat(t).count(flat(ROW2)) == 1 and t.count('.') == dots, 'nothing lost, doubled or erased by the move')
    fitz.open(p)[0].get_pixmap(dpi=150).save(os.path.join(OUT, 'box_2.png'))
    # open the saved file again: still one box; edit it, and move it by the handle while typing
    set_files(page, '#pe-file', p); page.wait_for_timeout(4000); c = box(page, 'ทดลอง'); check(bool(c) and c['t'] == f'{ROW1}\n{ROW2}', f'still one box after saving and opening again {c}')
    page.mouse.dblclick(c['r'][0] + 20, c['r'][1] + 10); page.wait_for_selector('.pe-edit'); page.keyboard.press('Control+End'); page.keyboard.press('Enter'); page.keyboard.type('แถวสาม')
    g = page.locator('.pe-grip').bounding_box(); page.mouse.move(g['x'] + 10, g['y'] + 10); page.mouse.down(); page.mouse.move(g['x'] + 40, g['y'] + 30, steps=5); page.mouse.up(); page.screenshot(path=os.path.join(OUT, 'box_grip.png'))
    check(page.locator('.pe-edit').count() == 1 and page.evaluate('document.activeElement.className').startswith('pe-edit'), 'the handle moves the box and typing goes on')
    page.click('#pe-fmt-done'); page.wait_for_timeout(2500); d = box(page, 'ทดลอง')
    check(bool(d) and d['t'].endswith('แถวสาม') and abs(d['r'][0] - c['r'][0] - 30) < 4 and abs(d['r'][1] - c['r'][1] - 20) < 4, f'third row added and box moved {c} {d}')
    # remove a row, then the whole box
    page.mouse.dblclick(d['r'][0] + 20, d['r'][1] + 10); page.wait_for_selector('.pe-edit'); page.keyboard.press('Control+a'); page.keyboard.type('เหลือแถวเดียว'); page.keyboard.press('Control+Enter'); page.wait_for_timeout(2500)
    t = fitz.open(save(page, 'box_3.pdf'))[0].get_text(); check('เหลือแถวเดียว' in t and 'ทดลอง' not in t and 'แถวสาม' not in t and t.count('.') == dots, 'rows taken out are gone')
    check(not errs, f'no script errors {errs[:3]}')
    # files saved before boxes were tagged: the pieces, written side by side, are joined again
    raw = os.path.join(OUT, 'box_1.pdf'); d = fitz.open(raw)
    for x in d[0].get_contents(): d.update_stream(x, re.sub(rb'/UPMbox_\S+ BMC|\bEMC\b', b'', d.xref_stream(x)))
    old = os.path.join(OUT, 'box_old.pdf'); d.save(old); set_files(page, '#pe-file', old); page.wait_for_timeout(4000); q = [b['t'] for b in page.evaluate(BOXES)]
    check(ROW1 in q and ROW2 in q, f'an older file: each row is one piece {[t[:30] for t in q]}')
    finish('test_textboxes')
