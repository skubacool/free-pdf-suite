"""Design Studio + Animation Maker: layouts, Thai text, undo, every export, project reload."""
import os, io, json, zipfile
from helpers import BASE, OUT, check, finish, sample_image, browser, NetLog, js_errors, set_files, wait_for

TH_TEXT = 'ประกาศวันหยุดสงกรานต์ ผู้ปฏิบัติงานที่น้ำหนักมาก'


def ready(page, path):
    page.goto(BASE + path); return wait_for(page, "document.getElementById('app').dataset.ready==='1'")


def export(page, kind, name, before=None, timeout=180000):
    page.evaluate('window.__result=null'); page.click('#d-export'); page.select_option('#d-kind', kind)
    if before: before()
    page.click('dialog [data-v=go]'); ok = wait_for(page, '!!window.__result || !!document.querySelector(".k-toast.on.bad")', timeout)
    r = page.evaluate('''async()=>{const f=window.__result;if(!f)return {err:document.querySelector(".k-toast")?.textContent};const b=new Uint8Array(await f.arrayBuffer());let s="";for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));return {name:f.name,type:f.type,b:btoa(s)}}''')
    if 'err' in r: check(False, f'{kind} export: {r["err"]}'); return None, None
    import base64
    b = base64.b64decode(r['b']); p = os.path.join(OUT, name + '.' + r['name'].rsplit('.', 1)[-1]); open(p, 'wb').write(b); return p, r


def main():
    import fitz
    from PIL import Image
    img = sample_image(os.path.join(OUT, 'd_photo.jpg'), 900, 700)
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); net = NetLog(page)
        check(ready(page, 'th/design-studio/'), 'page starts (TH)')
        thumbs = wait_for(page, "[...document.querySelectorAll('[data-tpl] img')].filter(i=>i.naturalWidth>50).length>=8", 60000)
        check(thumbs, 'all eight layouts draw a preview')
        page.screenshot(path=os.path.join(OUT, 'design_home_th.png'), full_page=True)
        for t in ('notice', 'event', 'promo', 'card', 'cert', 'sign', 'report', 'banner'):
            page.evaluate(f'()=>window.__design.useTemplate("{t}")'); n = page.evaluate('window.__design.c.size()')
            page.locator('#d-canvas').screenshot(path=os.path.join(OUT, f'design_{t}.png')); check(n >= 4, f'layout {t}: {n} objects')
        # Thai text typed by hand, wrapped at word ends
        page.evaluate('()=>window.__design.fresh("a4")'); page.click('#d-text')
        wait_for(page, 'window.__design.c.size()===1')
        box = page.evaluate('()=>{const o=window.__design.c.getActiveObject(),r=o.getBoundingRect(),z=window.__design.c.getZoom(),q=document.querySelector(".upper-canvas").getBoundingClientRect();return [q.x+(r.left+r.width/2)*z,q.y+(r.top+r.height/2)*z]}')
        page.mouse.dblclick(*box); page.keyboard.press('Control+A'); page.keyboard.type(TH_TEXT); page.keyboard.press('Escape'); page.wait_for_timeout(700)
        check(page.evaluate('window.__design.c.getObjects()[0].text') == TH_TEXT, 'typing Thai on the page works')
        page.evaluate('()=>{const d=window.__design,o=d.c.getObjects()[0];o.set({width:260,fontSize:34});o.dynamicMinWidth=0;o.initDimensions();o.setCoords();d.c.requestRenderAll();d.changed()}')
        lines = page.evaluate('window.__design.c.getObjects()[0].textLines'); print('   lines:', lines)
        check(len(lines) >= 2 and all(l.strip()[0] not in 'ะาำิีึืุู่้๊๋์ๆ' for l in lines) and ''.join(lines).replace(' ', '') == TH_TEXT.replace(' ', ''), 'Thai wraps only between words')
        page.evaluate('()=>{window.__design.c.discardActiveObject();window.__design.c.renderAll()}')
        page.locator('#d-canvas').screenshot(path=os.path.join(OUT, 'design_thai.png'))
        p, _ = export(page, 'pdf', 'design_text')
        if p: fitz.open(p)[0].get_pixmap(dpi=140, clip=fitz.Rect(100, 330, 420, 520)).save(os.path.join(OUT, 'design_text_pdf.png'))
        set_files(page, '#d-file', img); check(wait_for(page, 'window.__design.c.size()===2'), 'picture added')
        page.click('[data-shape=star]'); check(wait_for(page, 'window.__design.c.size()===3'), 'shape added')
        page.click('#d-undo'); check(wait_for(page, 'window.__design.c.size()===2'), 'undo'); page.click('#d-redo'); check(wait_for(page, 'window.__design.c.size()===3'), 'redo')
        page.click('#d-qr'); page.fill('dialog input', 'https://upmypdf.com/'); page.click('dialog [data-v=ok]'); check(wait_for(page, 'window.__design.c.size()===4'), 'QR code added')
        page.click('#d-addpage'); wait_for(page, 'window.__design.doc.pages.length===2'); page.click('#d-heading'); wait_for(page, 'window.__design.c.size()===1')
        # PDF: real text, right size, looks like the screen
        p, _ = export(page, 'pdf', 'design_out')
        if p:
            d = fitz.open(p); t = d[0].get_text(); print('   pdf text:', repr(t[:120]))
            check(len(d) == 2 and abs(d[0].rect.width - 595) < 2 and abs(d[0].rect.height - 842) < 2, 'PDF: 2 pages of A4')
            check(t.replace('\n', '').replace(' ', '') == TH_TEXT.replace(' ', ''), 'PDF: Thai text can be read back exactly')
            check(len(d[0].get_drawings()) > 0, 'PDF: shapes are vector'); d[0].get_pixmap(dpi=90).save(os.path.join(OUT, 'design_pdf.png'))
        p, _ = export(page, 'pdf', 'design_bleed', lambda: page.check('#d-bleed'))
        if p: check(abs(fitz.open(p)[0].rect.width - 595.5 - 17) < 2, 'PDF: 3 mm bleed on each side')
        p, r = export(page, 'png', 'design_png', lambda: page.select_option('#d-scale', '2'))
        if p: z = zipfile.ZipFile(p); im = Image.open(io.BytesIO(z.read(z.namelist()[0]))); check(len(z.namelist()) == 2 and im.width == 794 * 2, f'PNG: one per page at 2x ({im.size})')
        p, _ = export(page, 'svg', 'design_svg')
        if p: s = open(p, encoding='utf8').read(); check('<svg' in s and '@font-face' in s, 'SVG with its font inside')
        proj, _ = export(page, 'proj', 'design_proj')
        page.evaluate('()=>window.__design.fresh("square")'); set_files(page, '#d-file', proj)
        check(wait_for(page, 'window.__design.doc.pages.length===2 && window.__design.c.size()===4'), 'saved design opens again')
        page.click('#d-tab-page'); page.click('#d-resize'); page.select_option('#d-newsize', 'square'); page.click('dialog [data-v=ok]')
        check(wait_for(page, 'window.__design.doc.w===1080 && window.__design.doc.h===1080'), 'change size')
        inside = page.evaluate('window.__design.c.getObjects().every(o=>{const r=o.getBoundingRect();return r.left>-2&&r.top>-2&&r.left+r.width<1082&&r.top+r.height<1082})'); check(inside, 'everything still on the page after resizing')
        page.wait_for_timeout(1200); ready(page, 'th/design-studio/'); page.click('#d-continue'); check(wait_for(page, 'window.__design.doc.pages.length===2'), 'autosave: continue the last design')
        page.screenshot(path=os.path.join(OUT, 'design_app_th.png'))
        # animation
        check(ready(page, 'animation-maker/'), 'Animation Maker starts (EN)'); page.evaluate('()=>window.__design.useTemplate("banner")')
        page.evaluate('()=>{window.__design.doc.pages[0].dur=2.5}'); page.click('#d-play'); page.wait_for_timeout(400)
        page.wait_for_timeout(2600); check(page.evaluate("Math.abs(window.__design.c.getObjects().find(o=>o.type==='textbox'||o.type==='Textbox').left - 1920*0.42)<2"), 'preview ends in the finished layout')
        p, r = export(page, 'gif', 'anim')
        if p:
            im = Image.open(p); n = getattr(im, 'n_frames', 1); tot = 0; first = im.convert('RGB').copy()
            for i in range(n): im.seek(i); tot += im.info.get('duration', 0)
            last = im.convert('RGB'); check(n > 8 and abs(tot - 2500) < 200, f'GIF: {n} frames, {tot} ms'); check(first.tobytes() != last.tobytes(), 'GIF moves'); last.save(os.path.join(OUT, 'anim_last.png'))
        p, r = export(page, 'mp4', 'anim_video')
        if p:
            d = page.evaluate('()=>new Promise(r=>{const v=document.createElement("video");v.onloadedmetadata=()=>r([v.duration,v.videoWidth,v.videoHeight]);v.onerror=()=>r(null);v.src=URL.createObjectURL(window.__result)})')
            check(d and abs(d[0] - 2.5) < 0.2 and d[1] == 1920, f'video ({r["type"]}): {d}')
        check(not errs, f'no script errors {errs[:3]}'); check(not net.bad_hosts(), f'no unknown hosts {net.bad_hosts()}'); check(not net.uploads(), 'nothing uploaded')
    with browser(viewport=(390, 844)) as ctx:
        page = ctx.new_page(); ready(page, 'design-studio/'); page.evaluate('()=>window.__design.useTemplate("promo")'); page.wait_for_timeout(500)
        check(page.evaluate('document.documentElement.scrollWidth<=391'), 'phone: no sideways scrolling'); page.screenshot(path=os.path.join(OUT, 'design_phone.png'))
    finish('test_design')


main()
