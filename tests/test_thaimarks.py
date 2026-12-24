"""Thai marks stack as they should: a mark above a vowel (the ์ of ธิ์) never lands on the vowel, both when the
PDF's own font holds only the low form of the mark and when a hosted font is written by any tool."""
import base64, os, sys
import fitz
from helpers import *

MAKE = '''async ([u,t])=>{const b=new Uint8Array(await (await fetch(u)).arrayBuffer());const d=await PDFLib.PDFDocument.create();d.registerFontkit(fontkit);const f=await d.embedFont(b,{subset:true});const p=d.addPage([595,300]);
p.drawText(t,{x:40,y:200,size:40,font:f});let s='';(await d.save()).forEach(c=>s+=String.fromCharCode(c));return btoa(s)}'''
WORDS = 'โพธิ์ สิทธิ์ ที่ นี้ น้ำ'


def gaps(pdf, clip=None):
    """For ธิ์ drawn alone: the empty rows between the vowel and the mark above it, from the picture."""
    px = fitz.open(pdf)[0].get_pixmap(dpi=300, colorspace=fitz.csGRAY, clip=clip)
    rows = [min(px.samples[y * px.stride:y * px.stride + px.width]) < 128 for y in range(px.height)]
    bands, on = [], False
    for r in rows:
        if r and not on: bands.append(0)
        if r: bands[-1] += 1
        on = r
    return bands  # one entry per separate band of ink: mark, vowel, letter


with browser() as ctx:
    page = ctx.new_page(); errs = js_errors(page); page.goto(BASE + 'pdf-editor/'); wait_for(page, '!!window.PDFLib&&!!window.fontkit')
    src = os.path.join(OUT, 'thai_src.pdf')
    # this file holds ธ, ิ and only the LOW ์ (from น์), as a Word file does
    open(src, 'wb').write(base64.b64decode(page.evaluate(MAKE, ['/fonts/THSarabunNew.ttf', 'จันทน์ ธ มิ'])))
    set_files(page, '#pe-file', src); wait_for(page, 'document.querySelectorAll(".pe-line").length>0', 30000)
    page.locator('.pe-line').first.dblclick(); page.wait_for_selector('.pe-edit'); page.locator('.pe-edit').fill('ธิ์'); page.click('#pe-fmt-done'); page.wait_for_timeout(2500)
    page.screenshot(path=os.path.join(OUT, 'thai_editor.png'))
    with page.expect_download(timeout=25000) as dl: page.keyboard.press('Control+Shift+S')
    out = os.path.join(OUT, 'thai_edited.pdf'); dl.value.save_as(out)
    b = gaps(out); check(len(b) == 3, f'edited ธิ์: mark, vowel and letter are separate {b}')
    check('ธิ์' in fitz.open(out)[0].get_text(), 'and it still copies as ธิ์')
    # the repaired line can be opened and edited again, leaving nothing behind
    page.goto(BASE + 'pdf-editor/'); set_files(page, '#pe-file', out); wait_for(page, 'document.querySelectorAll(".pe-line").length>0', 30000); check(page.locator('.pe-line').count() == 1, 'the edited line is still one line')
    page.locator('.pe-line').first.dblclick(); page.wait_for_selector('.pe-edit'); page.locator('.pe-edit').fill('มิ'); page.click('#pe-fmt-done'); page.wait_for_timeout(2500)
    with page.expect_download(timeout=25000) as dl: page.keyboard.press('Control+Shift+S')
    again = os.path.join(OUT, 'thai_again.pdf'); dl.value.save_as(again); t = fitz.open(again)[0].get_text().strip(); b = gaps(again); check(t == 'มิ' and len(b) == 2, f'edited a second time cleanly {t} {b}')
    for f in ('THSarabunNew.ttf', 'THSarabunPSK.ttf', 'g/Sarabun_400Regular.ttf', 'g/NotoSansThai_400Regular.ttf'):
        p = os.path.join(OUT, 'thai_font.pdf')
        open(p, 'wb').write(base64.b64decode(page.evaluate(MAKE, ['/fonts/' + f, 'ธิ์']))); b = gaps(p); check(len(b) == 3, f'{f}: ธิ์ stacks {b}')
        open(p, 'wb').write(base64.b64decode(page.evaluate(MAKE, ['/fonts/' + f, WORDS]))); t = ' '.join(fitz.open(p)[0].get_text().split()).replace('ํ้า', 'น้ำ'[1:]).replace('้ํา', '้ำ')
        check(all(w in t for w in WORDS.split()), f'{f}: words read back ({t})')
    check(not errs, f'no script errors {errs[:3]}')
    finish('test_thaimarks')
