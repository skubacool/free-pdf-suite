"""Photo Studio "Make smaller": PNG -> palette PNG (transparency kept), JPG/WebP -> best quality
that still saves space, many files at once, ZIP download, and the 'PNG smaller' export option."""
import os, io, zipfile, math, random
from PIL import Image, ImageDraw, ImageFilter
from helpers import BASE, OUT, check, finish, browser, NetLog, js_errors, wait_for

random.seed(3)
def photo(w=1400, h=900):
    im = Image.new('RGB', (w, h)); px = im.load()
    for y in range(h):
        for x in range(w):
            px[x, y] = (int(120 + 90 * math.sin(x / 70) + random.randint(-12, 12)) % 256, int(110 + 80 * math.cos(y / 55) + random.randint(-12, 12)) % 256, int((x + y) / 9 + random.randint(-12, 12)) % 256)
    return im.filter(ImageFilter.GaussianBlur(1.2))
ph = photo()
files = {
    'photo.png': lambda p: ph.save(p, 'PNG'),
    'photo.jpg': lambda p: ph.save(p, 'JPEG', quality=97),
    'photo.webp': lambda p: ph.save(p, 'WEBP', quality=95),
}
def logo(p):
    im = Image.new('RGBA', (900, 600), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    for i in range(40): d.ellipse((20 + i * 12, 20 + i * 8, 300 + i * 12, 300 + i * 8), fill=(30 + i * 5, 90, 200 - i * 3, 160 + i * 2))
    d.text((40, 520), 'Transparent logo', fill=(18, 35, 63, 255)); im.save(p, 'PNG')
files['logo.png'] = logo
paths = []
for n, f in files.items():
    p = os.path.join(OUT, n); f(p); paths.append(p)

with browser() as ctx:
    page = ctx.new_page(); net = NetLog(page); errs = js_errors(page)
    page.goto(BASE + 'image-workspace/'); page.wait_for_function('window.__photo')
    page.click('#ps-shrink'); page.wait_for_selector('#ps-sh-file', state='attached')
    page.set_input_files('#ps-sh-file', paths)
    wait_for(page, "document.querySelectorAll('#ps-sh-list button').length === 4 || document.querySelector('#ps-sh-list').textContent.includes('❌')", 60000)
    rows = page.inner_text('#ps-sh-list'); print(rows); print(page.inner_text('#ps-sh-sum'))
    check('❌' not in rows, 'all four files processed')
    with page.expect_download() as dl:
        page.click('#ps-dlg [data-x="ok"]')
    zp = os.path.join(OUT, 'sh.zip'); dl.value.save_as(zp)
    z = zipfile.ZipFile(zp); names = z.namelist()
    check(len(names) == 4, f'ZIP holds the four results ({names})')
    for n in names:
        b = z.read(n); src = os.path.getsize(os.path.join(OUT, n))
        im = Image.open(io.BytesIO(b))
        print(f'   {n}: {src//1024} KB -> {len(b)//1024} KB ({100 - len(b) * 100 // src}% smaller) {im.format} {im.mode} {im.size}')
        check(len(b) < src * 0.9, f'{n} at least 10% smaller')
        check(im.size == Image.open(os.path.join(OUT, n)).size, f'{n} keeps its size in pixels')
        if n == 'logo.png':
            check(im.mode in ('P', 'RGBA', 'LA', 'PA') and 'transparency' in im.info or im.mode == 'RGBA', f'logo.png keeps transparency ({im.mode})')
            a = im.convert('RGBA').getpixel((890, 10))[3]; check(a == 0, 'transparent corner stays transparent')
        if n == 'photo.png':
            o = ph.convert('RGB'); r = im.convert('RGB')
            diff = sum(abs(a - b) for a, b in zip(o.resize((140, 90)).tobytes(), r.resize((140, 90)).tobytes())) / (140 * 90 * 3)
            check(diff < 6, f'photo.png still looks the same (mean difference {diff:.1f}/255)')
    # export option on an open picture
    page.keyboard.press('Escape')
    page.set_input_files('#ps-file', os.path.join(OUT, 'logo.png')); wait_for(page, 'window.__photo.st.doc', 20000)
    page.click('#ps-export'); page.select_option('#ps-dlg #ps-ef', 'png-small')
    with page.expect_download() as dl:
        page.click('#ps-dlg [data-x="ok"]')
    ep = os.path.join(OUT, 'sh_export.png'); dl.value.save_as(ep)
    check(os.path.getsize(ep) < os.path.getsize(os.path.join(OUT, 'logo.png')), f'"PNG smaller file" export ({os.path.getsize(ep)//1024} KB)')
    check(not errs, f'no JavaScript errors {errs[:3]}')
    check(not net.uploads(), 'no uploads')
finish('test_shrink')
