"""Brand kit, Picture to Vector, Photo Developer, the launcher and the generated pages."""
import os, io, json, base64, zipfile, re
from helpers import BASE, OUT, check, finish, sample_image, browser, NetLog, js_errors, set_files, wait_for

SLUGS = ['design-studio', 'video-studio', 'screen-recorder', 'audio-studio', 'subtitle-maker', 'image-to-vector', 'photo-developer', 'animation-maker', 'brand-kit']


def ready(page, path):
    page.goto(BASE + path); return wait_for(page, "document.getElementById('app').dataset.ready==='1'")


def result(page, name, timeout=120000):
    wait_for(page, '!!window.__result || !!document.querySelector(".k-toast.on.bad")', timeout)
    r = page.evaluate('''async()=>{const f=window.__result;if(!f)return null;const b=new Uint8Array(await f.arrayBuffer());let s="";for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));window.__result=null;return [f.name,btoa(s)]}''')
    if not r: check(False, f'{name}: {page.evaluate("document.querySelector(`.k-toast`)?.textContent")}'); return None
    p = os.path.join(OUT, name + '.' + r[0].rsplit('.', 1)[-1]); open(p, 'wb').write(base64.b64decode(r[1])); return p


def logo(path):
    from PIL import Image, ImageDraw
    im = Image.new('RGBA', (600, 240), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.ellipse((20, 20, 220, 220), fill=(12, 92, 70, 255)); d.ellipse((85, 85, 155, 155), fill=(0, 0, 0, 0)); d.rectangle((260, 70, 580, 170), fill=(225, 120, 20, 255)); im.save(path); return path


def exif_photo(path, dark, when):
    from PIL import Image, ImageDraw
    k = 0.4 if dark else 0.95; im = Image.new('RGB', (1600, 1200), tuple(int(v * k) for v in (150, 170, 190))); d = ImageDraw.Draw(im)
    for i in range(12): d.rectangle((i * 130, 500 + (i % 3) * 60, i * 130 + 90, 1100), fill=tuple(int(v * k) for v in ((40 + i * 15), 90, 160 - i * 8)))
    ex = Image.Exif(); ex[0x0132] = when; ex.get_ifd(0x8769)[0x9003] = when; im.save(path, quality=93, exif=ex); return path


def main():
    import fitz
    from PIL import Image
    lg = logo(os.path.join(OUT, 'c_logo.png'))
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); net = NetLog(page)
        check(ready(page, 'th/brand-kit/'), 'Brand kit starts (TH)'); page.fill('#b-name', 'บริษัท ตัวอย่าง จำกัด'); page.fill('#b-contact', '02-000-0000'); set_files(page, '#k-file', lg)
        check(wait_for(page, 'window.__brand().logos.length===1'), 'logo added'); cols = page.evaluate('window.__brand().colors'); check('#0c5c46' in cols and '#e17814' in cols, f'colours suggested from the logo {cols}')
        page.select_option('#b-heading', 'Prompt'); wait_for(page, '!document.getElementById("b-saved").hidden'); page.wait_for_timeout(600); page.screenshot(path=os.path.join(OUT, 'brand_th.png'), full_page=True)
        page.click('#b-export'); kit = result(page, 'c_kit'); check(kit and json.load(open(kit, encoding='utf8'))['brand']['heading'] == 'Prompt', 'kit saved as a file')
        page.reload(); wait_for(page, "document.getElementById('app').dataset.ready==='1'"); check(page.input_value('#b-name') == 'บริษัท ตัวอย่าง จำกัด', 'kit is remembered')
        bad = os.path.join(OUT, 'c_bad.upbrand'); json.dump({'app': 'upmypdf-brand', 'brand': {'name': '<img src=x onerror=alert(1)>', 'colors': ['red;}'], 'heading': 'Nope', 'logos': [{'name': 'x', 'src': 'https://example.com/a.png'}]}}, open(bad, 'w'))
        set_files(page, '#b-import', bad); page.click('dialog [data-v=ok]'); wait_for(page, 'window.__brand().name.startsWith("<img")'); check(page.evaluate('window.__brand().logos.length===0 && window.__brand().colors[0]==="#12233F" && window.__brand().heading==="Kanit" && !document.querySelector("img[src=x]")'), 'a tampered kit file is cleaned')
        set_files(page, '#b-import', kit); page.click('dialog [data-v=ok]'); check(wait_for(page, 'window.__brand().logos.length===1'), 'kit file opens again'); page.wait_for_timeout(700)
        ready(page, 'th/design-studio/'); page.evaluate('()=>window.__design.useTemplate("notice")'); check(page.evaluate('window.__design.c.getObjects().some(o=>o.type.toLowerCase()==="image") && window.__design.c.getObjects().some(o=>o.fontFamily==="Prompt") && window.__design.c.getObjects().some(o=>o.text==="บริษัท ตัวอย่าง จำกัด")'), 'Design Studio uses the kit'); page.wait_for_timeout(300); page.locator('#d-canvas').screenshot(path=os.path.join(OUT, 'brand_notice.png'))

        # picture to vector
        im = Image.new('RGB', (600, 240), (255, 255, 255)); im.paste(Image.open(lg), (0, 0), Image.open(lg)); flat = os.path.join(OUT, 'c_flat.jpg'); im.save(flat, quality=88)
        check(ready(page, 'image-to-vector/'), 'Picture to Vector starts'); set_files(page, '#k-file', flat); wait_for(page, '!!document.getElementById("t-cap").dataset.done', 60000)
        page.click('#t-svg'); svg = result(page, 'c_vec'); s = open(svg, encoding='utf8').read(); fills = set(re.findall(r'fill="(#\w+)"', s)); print('  ', fills, len(s)); check(len(fills) == 2, 'two colours, white background removed')
        page.click('#t-pdf'); pdf = result(page, 'c_vecpdf'); d = fitz.open(pdf)[0]; pm = d.get_pixmap(dpi=72); w, h = pm.width, pm.height
        px = lambda x, y: pm.pixel(int(x / 600 * w), int(y / 240 * h)); near = lambda a, b: all(abs(i - j) < 14 for i, j in zip(a, b))
        check(near(px(40, 120), (12, 92, 70)) and near(px(120, 120), (255, 255, 255)) and near(px(420, 120), (225, 120, 20)) and near(px(240, 20), (255, 255, 255)), f'vector PDF matches the picture, hole kept {px(40, 120)} {px(120, 120)} {px(420, 120)}'); check(not d.get_images(), 'no picture inside the PDF')
        page.screenshot(path=os.path.join(OUT, 'vector_app.png'))

        # photo developer
        ph = [exif_photo(os.path.join(OUT, 'site_1.jpg'), True, '2026:03:04 09:15:00'), exif_photo(os.path.join(OUT, 'site_2.jpg'), False, '2026:03:04 10:30:00'), sample_image(os.path.join(OUT, 'site_10.png'), 900, 1300)]
        check(ready(page, 'th/photo-developer/'), 'Photo Developer starts (TH)'); set_files(page, '#k-file', [ph[2], ph[1], ph[0]]); check(wait_for(page, 'window.__photodev.st.items.length===3 && !document.querySelector("dialog[open]")'), 'three photos open')
        check(page.evaluate('window.__photodev.st.items.map(i=>i.name).join()') == 'site_1.jpg,site_2.jpg,site_10.png', 'in natural order'); check(page.evaluate('window.__photodev.st.items.map(i=>i.date?i.date.getHours():0).join()') == '9,10,0', 'date taken is read')
        page.check('#f-auto'); page.select_option('#f-look', 'site'); page.wait_for_timeout(700); page.screenshot(path=os.path.join(OUT, 'photodev_app.png'))
        page.locator('#f-strip button').nth(2).click(); page.wait_for_timeout(300); page.check('#f-only'); page.select_option('#f-look', 'mono'); page.wait_for_timeout(300)
        page.click('#f-tab-out'); page.select_option('#f-size', '1280'); page.select_option('#f-stamp', 'logo'); page.check('#f-date'); page.click('#f-tab-save'); page.fill('#f-name', 'งานติดตั้ง-{date}-{n}'); page.click('#f-save'); z = result(page, 'c_photos')
        if z:
            z = zipfile.ZipFile(z); n = z.namelist(); print('  ', n); check(n == ['งานติดตั้ง-2026-03-04-01.jpg', 'งานติดตั้ง-2026-03-04-02.jpg', 'งานติดตั้ง-no-date-03.jpg'], 'names follow the pattern')
            I = [Image.open(io.BytesIO(z.read(x))).convert('RGB') for x in n]; check(I[0].size == (1280, 960), f'size {I[0].size}'); mean = lambda i: sum(i.resize((1, 1)).getpixel((0, 0))) / 3
            check(mean(I[0]) - mean(Image.open(ph[0]).convert('RGB')) > 30, f'dark photo lifted {mean(Image.open(ph[0]).convert("RGB")):.0f} to {mean(I[0]):.0f}')
            c = I[2].getpixel((int(I[2].width * .75), int(I[2].height * .5))); check(max(c) - min(c) < 8, f'only the third photo is black and white {c}'); c = I[1].getpixel((800, 700)); check(max(c) - min(c) > 25, 'the others keep their colour'); I[0].save(os.path.join(OUT, 'photodev_1.png'))
        page.locator('#f-strip button').nth(0).click(); page.fill('#f-caption', 'ติดตั้งแผงโซลาร์บนหลังคา ด้านทิศใต้ ก่อนเริ่มงาน'); page.fill('#f-title', 'รายงานหน้างาน'); page.select_option('#f-per', '2'); page.click('#f-report'); r = result(page, 'c_report')
        if r: d = fitz.open(r); t = d[0].get_text().replace('\n', '').replace(' ', ''); check(len(d) == 2 and 'ติดตั้งแผงโซลาร์บนหลังคาด้านทิศใต้ก่อนเริ่มงาน' in t and 'รายงานหน้างาน' in t, 'photo report: 2 pages with title and caption'); d[0].get_pixmap(dpi=80).save(os.path.join(OUT, 'photodev_report.png'))
        check(not errs, f'no script errors {errs[:3]}'); check(not net.bad_hosts(), f'no unknown hosts {net.bad_hosts()}'); check(not net.uploads(), 'nothing uploaded')

        # launcher and page checks
        page.goto(BASE + 'th/studio/'); n = page.locator('a.k-tile').count(); check(n > 20, f'launcher: {n} tasks'); page.screenshot(path=os.path.join(OUT, 'studio_th.png'), full_page=True)
        dead = [h for h in page.evaluate('[...new Set([...document.querySelectorAll("main a, header a, footer a")].map(a=>a.href))]') if ctx.request.get(h).status != 200]; check(not dead, f'every launcher link works {dead}')
        page.fill('#q', 'โปสเตอร์'); check(page.locator('.k-tile:visible').count() == 1, 'finding a task'); page.fill('#q', 'zzzz'); check(page.locator('#none').is_visible(), 'nothing found is said')
        for s_ in SLUGS + ['studio']:
            for lang in ('', 'th/'):
                e2 = js_errors(page); page.goto(f'{BASE}{lang}{s_}/'); ok = s_ == 'studio' or wait_for(page, "document.getElementById('app').dataset.ready==='1'", 30000)
                m = page.evaluate('()=>({lang:document.documentElement.lang,h1:document.querySelectorAll("h1").length,can:document.querySelector("link[rel=canonical]").href,alt:[...document.querySelectorAll("link[hreflang]")].length,desc:document.querySelector("meta[name=description]").content.length})')
                dead = [h for h in page.evaluate('[...new Set([...document.querySelectorAll("a[href]")].map(a=>a.href))].filter(h=>h.startsWith(location.origin))') if ctx.request.get(h).status != 200]
                check(ok and m['h1'] == 1 and m['can'] == f'https://upmypdf.com/{lang}{s_}/' and m['alt'] == 3 and m['lang'] == ('th' if lang else 'en') and m['desc'] > 60 and not dead and not e2, f'/{lang}{s_}/ page is complete {dead or ""} {e2[:1] or ""}')
    with browser(viewport=(390, 844)) as ctx:
        page = ctx.new_page()
        for s_ in SLUGS + ['studio']:
            page.goto(f'{BASE}th/{s_}/'); page.wait_for_timeout(500); w = page.evaluate('document.documentElement.scrollWidth'); check(w <= 391, f'phone width {s_}: {w}')
    finish('test_creative')


main()
