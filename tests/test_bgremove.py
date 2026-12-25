"""Background remover: the subject stays, the background goes, and the photo is not sent anywhere."""
import os
from helpers import BASE, OUT, NetLog, browser, check, finish, js_errors, wait_for
from PIL import Image, ImageDraw, ImageFilter

src = os.path.join(OUT, 'bg-in.jpg')
im = Image.new('RGB', (1500, 1000)); d = ImageDraw.Draw(im)
for y in range(1000): d.line((0, y, 1500, y), fill=(150 + y // 12, 190 + y // 25, 215))
im = im.filter(ImageFilter.GaussianBlur(4)); d = ImageDraw.Draw(im)
d.ellipse((520, 200, 980, 660), fill=(205, 60, 40)); d.rectangle((640, 640, 860, 900), fill=(60, 40, 35)); d.ellipse((610, 280, 720, 380), fill=(240, 150, 130))
im.save(src, quality=93)
for page_url, model, kw in (('remove-image-background/', 'quick', {}), ('remove-image-background/', 'best', {}), ('image-workspace/', 'quick', {}), ('remove-image-background/', '', {'mobile': 'iPhone 13'})):
    if kw and os.environ.get('UPMYPDF_ENGINE') == 'firefox': continue  # Playwright has no phone mode for Firefox
    with browser(**kw) as ctx:
        page = ctx.new_page(); errs = js_errors(page); net = NetLog(page); page.goto(BASE + page_url)
        tag = f"{page_url} {model or 'phone default'}"
        if page_url.startswith('image-w'): page.evaluate("document.querySelector('#panel-imgbgremove').classList.remove('hidden')")
        if model: page.select_option('#q-imgbgremove', model)
        else: check(page.input_value('#q-imgbgremove') == 'quick', 'a phone starts with the small model')
        page.set_input_files('#file-imgbgremove', src); page.click('#btn-imgbgremove')
        st = wait_for(page, "(()=>{const t=document.querySelector('#status-imgbgremove').textContent;return /[✅❌]/.test(t)&&t})()", 240000)
        if model == 'best' and os.environ.get('CI') and st and 'could not be downloaded' in st:
            print(f'  skip {tag}: the model host refused this machine; the message and the way out are shown'); continue
        if not check(st and '✅' in st, f'{tag}: finished ({st})'): continue
        with page.expect_download() as dl: page.locator('#dl-imgbgremove').evaluate('b=>b.click()')
        out = os.path.join(OUT, f'bg-{model or "phone"}.png'); dl.value.save_as(out); r = Image.open(out).convert('RGBA')
        a = lambda x, y: r.getpixel((x, y))[3]
        check(r.size == (1500, 1000), f'{tag}: same size'); check(a(750, 420) > 230 and a(40, 40) < 25 and a(1450, 950) < 25 and a(300, 500) < 25, f'{tag}: subject kept, background clear ({a(750, 420)}, {a(40, 40)}, {a(300, 500)})')
        check(not net.uploads() and not net.bad_hosts(), f'{tag}: nothing uploaded {net.bad_hosts()}'); check(not errs, f'{tag}: no script errors {errs[:2]}')
finish('test_bgremove')
