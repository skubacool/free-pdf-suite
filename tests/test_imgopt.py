"""Compress Image (/compress-image/, EN + TH): files get much smaller while an independent check (Pillow)
finds them close to the original; website sizes and HTML; compare; hand-over; nothing uploaded."""
import io, math, os, random, re, sys, zipfile
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageStat
from helpers import BASE, OUT, check, finish, browser, NetLog, js_errors, set_files, wait_for

D = os.path.join(OUT, 'opt'); os.makedirs(D, exist_ok=True); random.seed(5)
def f(n): return os.path.join(D, n)
def samples():
    im = Image.new('RGB', (1800, 1200)); px = im.load()
    for y in range(1200):
        for x in range(1800): px[x, y] = (int(120 + 80 * math.sin(x / 90)), int(120 + 70 * math.cos(y / 70)), int(60 + (x + y) / 20))
    d = ImageDraw.Draw(im)
    for i in range(260): x, y, r = random.randint(0, 1800), random.randint(0, 1200), random.randint(5, 70); d.ellipse((x, y, x + r, y + r), fill=tuple(random.randint(0, 255) for _ in range(3)))
    im = im.filter(ImageFilter.GaussianBlur(0.8)); ex = Image.Exif(); ex[271] = 'SecretCam'; im.save(f('photo.jpg'), quality=96, exif=ex); im.resize((900, 600)).save(f('photo.png'))
    im.resize((600, 400)).save(f('tiny.jpg'), quality=40)
    lo = Image.new('RGBA', (900, 500), (0, 0, 0, 0)); d = ImageDraw.Draw(lo)
    for i in range(50): d.ellipse((20 + i * 9, 20 + i * 4, 260 + i * 9, 260 + i * 4), fill=(30 + i * 4, 90, 210 - i * 2, 110 + i * 2))
    lo.save(f('logo.png'))
    a = im.resize((300, 200)); a.save(f('moving.gif'), save_all=True, append_images=[ImageChops.invert(a)]); open(f('broken.jpg'), 'wb').write(b'\xff\xd8 not a picture')
def psnr(a, b):
    g = lambda p: Image.alpha_composite(Image.new('RGBA', p.size, (128, 128, 128, 255)), p.convert('RGBA')).convert('RGB')
    m = sum(ImageStat.Stat(ImageChops.difference(g(a), g(b))).sum2) / (a.width * a.height * 3); return 99 if m == 0 else 10 * math.log10(65025 / m)
done = lambda p, n: wait_for(p, f"document.getElementById('app').dataset.busy==='0' && document.querySelectorAll('.o-row').length==={n}", 90000)
state = lambda p: p.evaluate("window.__opt.items.map(i=>({n:i.file.name,b:i.file.size,err:i.err,kept:i.kept,o:(i.outs||[]).map(o=>[o.type,o.w,o.h,o.blob.size,o.score])}))")
def zipped(p):
    with p.expect_download() as dl: p.click('#o-all')
    q = f('out.zip'); dl.value.save_as(q); return zipfile.ZipFile(q)

PART = sys.argv[1] if len(sys.argv) > 1 else ''  # 'main' or 'iphone' runs one part
if not os.path.exists(f('broken.jpg')) or not PART: samples()
if PART in ('', 'main'):
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); net = NetLog(page); page.goto(BASE); page.locator('.toolcard[href="/compress-image/"]').first.click(); page.wait_for_url('**/compress-image/')
        check(wait_for(page, "document.getElementById('app').dataset.ready==='1'"), 'opens from the home page')
        n = ['photo.jpg', 'photo.png', 'logo.png', 'tiny.jpg', 'moving.gif', 'broken.jpg']; set_files(page, '#file-imgcompress', [f(x) for x in n]); check(done(page, 6), 'all pictures handled')
        s = {i['n']: i for i in state(page)}; [print('  ', v) for v in s.values()]
        check('GIF' in s['moving.gif']['err'] and 'damaged' in s['broken.jpg']['err'], 'moving and damaged files get a clear message'); page.screenshot(path=os.path.join(OUT, 'opt_small.png'))
        z = zipped(page); check(sorted(z.namelist()) == sorted(['photo.jpg', 'photo.png', 'logo.png', 'tiny.jpg']), f'ZIP {z.namelist()}')
        for x, most, least in (('photo.jpg', 0.6, 34), ('photo.png', 1, 34), ('logo.png', 0.8, 40), ('tiny.jpg', 1, 99)):
            b = z.read(x); im = Image.open(io.BytesIO(b)); o = Image.open(f(x)); q = psnr(o, im); r = len(b) / os.path.getsize(f(x)); check(r <= most and q >= least and im.size == o.size, f'{x}: {100 - r * 100:.0f}% smaller, PSNR {q:.1f} dB')
            if x == 'photo.jpg': check(b'SecretCam' not in b, 'camera details are gone')
            if x == 'logo.png': check(im.convert('RGBA').getpixel((890, 5))[3] == 0, 'transparency kept')
        page.locator('.o-row', has_text='photo.jpg').get_by_role('button', name='Compare').click(); page.wait_for_timeout(500); w = page.evaluate('[...document.querySelectorAll(".o-cmp img")].map(i=>i.naturalWidth+"/"+Math.round(i.getBoundingClientRect().width))'); check(w[0] == w[1] and w[0].startswith('1800/') and not w[0].endswith('/0'), f'compare shows both pictures {w}'); page.screenshot(path=os.path.join(OUT, 'opt_compare.png')); page.keyboard.press('Escape')
        check('null' not in page.inner_text('#app') and 'WebP is usually' in page.inner_text('#o-list'), 'clean texts, and WebP is offered for a photo saved as PNG')
        # website mode
        page.click('#o-clear'); page.click('#o-web'); set_files(page, '#file-imgcompress', [f('photo.jpg'), f('logo.png')]); check(done(page, 2), 'website mode'); s = state(page)
        check([o[1] for o in s[0]['o']] == [480, 960, 1600, 1800] and [o[1] for o in s[1]['o']] == [480, 900], f"sizes, never larger than the original {[[o[1] for o in i['o']] for i in s]}"); check(s[0]['o'][-1][3] < s[0]['b'] * .5, 'WebP under half the size')
        z = zipped(page); t = z.read('html.txt').decode(); files = set(re.findall(r'images/([^ "]+)', t)); check(files == set(z.namelist()) - {'html.txt'}, f'the HTML names every file {sorted(files)}'); check('width="1800" height="1200"' in t and 'loading="lazy"' in t, 'HTML keeps the space and loads late')
        im = Image.open(io.BytesIO(z.read('photo-1800.webp'))); q = psnr(Image.open(f('photo.jpg')), im); check(im.format == 'WEBP' and q > 34, f'WebP PSNR {q:.1f} dB'); page.screenshot(path=os.path.join(OUT, 'opt_web.png'))
        page.click('#o-code'); page.wait_for_timeout(200); check('srcset' in page.locator('.o-code').input_value(), 'HTML code opens'); page.keyboard.press('Escape')
        page.select_option('#o-format', 'avif'); page.uncheck('#o-sizes'); page.locator('.o-row', has_text='logo.png').locator('.c-x').click(); check(done(page, 1), 'AVIF'); a = state(page)[0]['o']; check(len(a) == 1 and a[0][0] == 'image/avif' and a[0][3] < s[0]['o'][-1][3], f'AVIF is smaller than WebP {a[0][3]} < {s[0]["o"][-1][3]}')
        page.reload(); wait_for(page, "document.getElementById('app').dataset.ready==='1'"); check(page.input_value('#o-format') == 'avif', 'choices are remembered')
        check(not net.uploads(), 'nothing uploaded'); check(not net.bad_hosts(), f'no unknown hosts {net.bad_hosts()}'); check(not errs, f'no script errors {errs[:3]}'); page.close()
        # a result sent on from another tool of the site
        page = ctx.new_page(); errs = js_errors(page); page.goto(BASE + 'resize-image/'); set_files(page, '#file-imgresize', f('photo.jpg')); page.click('#btn-imgresize'); page.locator('#res-imgresize').get_by_role('button', name='Compress').click(); page.wait_for_url('**/compress-image/'); check(done(page, 1), 'a file from Resize arrives by itself'); check(not errs, f'no script errors {errs[:3]}'); page.close()
    with browser(viewport=(390, 844)) as ctx:
        page = ctx.new_page(); errs = js_errors(page); page.goto(BASE + 'th/compress-image/'); wait_for(page, "document.getElementById('app').dataset.ready==='1'"); set_files(page, '#file-imgcompress', [f('photo.jpg'), f('tiny.jpg')]); check(done(page, 2), 'Thai page'); check('ดูเหมือนต้นฉบับ' in page.inner_text('#o-list'), 'Thai result text')
        w = page.evaluate('document.documentElement.scrollWidth'); check(w <= 390, f'phone width {w}'); page.locator('.o-foot').scroll_into_view_if_needed(); page.screenshot(path=os.path.join(OUT, 'opt_th_phone.png')); check(not errs, f'no script errors {errs[:3]}')
if PART in ('', 'iphone') and not os.environ.get('UPMYPDF_ENGINE') and not os.environ.get('CI'):  # iPhone engine; this one also has no drawing in workers, like iOS before 16.4
    with browser(engine='webkit', mobile='iPhone 13') as ctx:
        page = ctx.new_page(); errs = js_errors(page); page.goto(BASE + 'compress-image/?for=website'); wait_for(page, "document.getElementById('app').dataset.ready==='1'"); page.uncheck('#o-sizes'); set_files(page, '#file-imgcompress', [f('photo.jpg'), f('logo.png')]); ok = done(page, 2); s = state(page); print('  ', s)
        check(ok and all(not i['err'] and i['o'][-1][3] < i['b'] * .8 and i['o'][-1][4] > .95 for i in s), 'iPhone engine: website mode, smaller and still alike'); page.select_option('#o-format', 'same'); check(done(page, 2) and not any(i['err'] for i in state(page)), 'iPhone engine: same format'); check(not errs, f'no script errors {errs[:3]}')
finish('test_imgopt')
