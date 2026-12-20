"""Document Scanner (phase 3). Synthetic "phone photos": a printed page lying at an angle on a
dark desk, with a shadow across it and slightly tilted text; one photo upside down.
Checks: the page edge is found, the result is upright and the shadow gone, OCR makes the
text searchable, corners can be dragged, and the PDF opens in PDF Studio."""
import os, io, math, base64, random
from helpers import BASE, OUT, check, finish, browser, NetLog, js_errors, wait_for

FONT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'fonts', 'g', 'Sarabun_400Regular.ttf')
src = os.path.join(OUT, 'scan_in'); os.makedirs(src, exist_ok=True)
LINES = ['Purchase order 58213', 'Supplier Bangkok Paper Company', 'Delivery date 14 March 2027', 'Quantity 250 boxes', 'Total amount 48,900 baht']


def phone_photo(path, tilt=3.0, upside=False, seed=1):
    from PIL import Image, ImageDraw, ImageFont, ImageFilter
    random.seed(seed)
    W, H = 1240, 1754  # A4 at 150 dpi
    page = Image.new('RGB', (W, H), (248, 246, 240)); d = ImageDraw.Draw(page)
    f = ImageFont.truetype(FONT, 48)
    for i, line in enumerate(LINES):
        d.text((110, 160 + i * 110), line, fill=(20, 20, 30), font=f)
    for i in range(14):
        d.text((110, 800 + i * 56), 'Lorem ipsum dolor sit amet consectetur adipiscing elit sed do', fill=(40, 40, 50), font=ImageFont.truetype(FONT, 30))
    page = page.rotate(tilt, resample=Image.BICUBIC, fillcolor=(248, 246, 240))
    if upside:
        page = page.rotate(180)
    # place it on a dark desk with perspective
    PW, PH = 2400, 3000
    desk = Image.new('RGB', (PW, PH), (70, 55, 45))
    dd = ImageDraw.Draw(desk)
    for k in range(0, PW, 37):
        dd.line((k, 0, k + 300, PH), fill=(78, 62, 50), width=9)
    dst = [(380, 300), (2050, 420), (2150, 2700), (260, 2600)]  # TL TR BR BL where the page lands
    import numpy as np
    def coeffs(pa, pb):
        m = []
        for p1, p2 in zip(pa, pb):
            m.append([p1[0], p1[1], 1, 0, 0, 0, -p2[0] * p1[0], -p2[0] * p1[1]])
            m.append([0, 0, 0, p1[0], p1[1], 1, -p2[1] * p1[0], -p2[1] * p1[1]])
        A = np.array(m, dtype=float); B = np.array(pb, dtype=float).reshape(8)
        return np.linalg.solve(A, B)
    c = coeffs(dst, [(0, 0), (W, 0), (W, H), (0, H)])
    warped = page.transform((PW, PH), Image.PERSPECTIVE, tuple(c), Image.BICUBIC, fillcolor=(0, 0, 0))
    mask = Image.new('L', (PW, PH), 0); ImageDraw.Draw(mask).polygon(dst, fill=255)
    desk.paste(warped, (0, 0), mask)
    # a soft shadow from the phone across one side
    shade = Image.new('L', (PW, PH), 0); sd = ImageDraw.Draw(shade)
    sd.polygon([(0, 1500), (PW, 2100), (PW, PH), (0, PH)], fill=120)
    shade = shade.filter(ImageFilter.GaussianBlur(160))
    dark = Image.new('RGB', (PW, PH), (0, 0, 0))
    desk = Image.composite(dark, desk, shade)
    desk = desk.filter(ImageFilter.GaussianBlur(1.1))
    desk.save(path, 'JPEG', quality=88)
    return path, dst


p1, quad = phone_photo(os.path.join(src, 'photo1.jpg'), tilt=2.5, seed=1)
p2, _ = phone_photo(os.path.join(src, 'photo2.jpg'), tilt=-1.5, upside=True, seed=2)

with browser() as ctx:
    import fitz
    page = ctx.new_page(); net = NetLog(page); errs = js_errors(page)
    page.goto(BASE + 'scan-to-pdf/')
    page.wait_for_function('window.__scan')
    check(page.locator('#enh-scan option[value="clean"]').count() == 1, 'new clean-up choice “Document” offered')
    check(page.is_checked('#ocr-scan'), 'OCR is on by default')
    page.set_input_files('#file-scan', [p1, p2])
    wait_for(page, 'window.__scan.st.pages.length === 2', 60000)
    q = page.evaluate('window.__scan.st.pages[0].q')
    check(q is not None, 'page edge found in photo 1')
    if q:
        err = max(math.hypot(a['x'] * 2400 / page.evaluate('window.__scan.st.pages[0].canvas.width') - b[0], a['y'] * 2400 / page.evaluate('window.__scan.st.pages[0].canvas.width') - b[1]) for a, b in zip(q, quad))
        check(err < 60, f'corners within 60 px of the real page corners on a 2400 px photo (worst {err:.0f})')
    skew = page.evaluate('window.__scan.st.pages[0].skew')
    check(abs(abs(skew) - 2.5) < 0.8, f'text tilt measured ({skew:.2f}° vs 2.5°)')
    check(page.locator('#pages-scan canvas').count() == 2, 'review screen shows both pages')

    # shadow removal: brightness of the paper in the shadowed and the lit part of the preview
    stats = page.evaluate("""(() => { const c = window.__scan.previewOf(window.__scan.st.pages[0]); const g = c.getContext('2d');
      const band = (y0, y1) => { const d = g.getImageData(Math.round(c.width * .7), Math.round(c.height * y0), Math.round(c.width * .25), Math.round(c.height * (y1 - y0))).data; let s = 0, n = 0; for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i+1] + d[i+2]) / 3; if (v > 120) { s += v; n++; } } return n ? s / n : 0; };
      return [band(.05, .12), band(.9, .97)]; })()""")
    check(stats[1] > 225 and abs(stats[0] - stats[1]) < 18, f'shadow removed: paper is white in the lit and the shadowed part ({stats[0]:.0f} / {stats[1]:.0f})')

    # corner editor: open, drag a corner, done
    page.locator('#pages-scan [data-act="edit"]').first.click()
    page.wait_for_selector('#scanedit', state='visible')
    h = page.locator('#scanedit button[aria-label="Top-left corner"]')
    box = h.bounding_box()
    page.mouse.move(box['x'] + 17, box['y'] + 17); page.mouse.down(); page.mouse.move(box['x'] + 60, box['y'] + 50, steps=5); page.mouse.up()
    page.keyboard.press('ArrowLeft')
    page.click('#scanedit [data-e="done"]')
    check(page.evaluate('window.__scan.st.pages[0].userQ') is True, 'dragged corners are kept')
    # put the detected corners back
    page.locator('#pages-scan [data-act="edit"]').first.click()
    page.click('#scanedit [data-e="auto"]'); page.click('#scanedit [data-e="done"]')
    page.evaluate("window.__scan.st.pages[0].skew = undefined")
    page.evaluate("(async () => { const p = window.__scan.st.pages[0]; p.userQ = false; })()")

    page.select_option('#ocrlang-scan', 'eng')
    page.click('#btn-scan')
    ok = wait_for(page, "!document.querySelector('#res-scan').classList.contains('hidden') || /❌/.test(document.querySelector('#status-scan').textContent)", 240000, 0.5)
    status = page.inner_text('#status-scan')
    check('❌' not in status, f'PDF made ({status[:80]!r})')
    with page.expect_download() as dl:
        page.locator('#res-scan a[download], #res-scan [id^="dl-"]').first.click()
    path = os.path.join(OUT, 'scan_out.pdf'); dl.value.save_as(path)
    doc = fitz.open(path)
    check(doc.page_count == 2, f'2 pages ({doc.page_count})')
    t1 = doc[0].get_text(); t2 = doc[1].get_text()
    check('58213' in t1 and 'Bangkok' in t1, f'page 1 text is searchable ({t1.strip()[:50]!r})')
    check('58213' in t2 and 'Bangkok' in t2, f'upside-down page 2 was turned and read ({t2.strip()[:50]!r})')
    r = doc[0].rect
    check(abs(r.width - 595) < 2 and abs(r.height - 842) < 2, 'A4 pages')
    size = os.path.getsize(path)
    check(size < 1_500_000, f'file size sensible ({size // 1024} KB)')
    check('turned the right way' in page.inner_text('#res-scan'), 'the result says a page was turned')
    # straight into PDF Studio
    page.click('#scan-open-pdf')
    page.wait_for_url('**/pdf-editor/**', timeout=20000)
    okp = wait_for(page, "document.querySelectorAll('#pe-pages canvas').length >= 2", 30000)
    check(bool(okp), 'opens in PDF Studio')
    check(not errs, f'no JavaScript errors {errs[:2]}')
    check(not net.bad_hosts(), f'no unexpected hosts {net.bad_hosts()}')
    check(not net.uploads(), f'no uploads {net.uploads()[:2]}')

    # the old version is still reachable for one release
    p2_ = ctx.new_page(); p2_.goto(BASE + 'scan-to-pdf/?legacy=1')
    p2_.wait_for_timeout(800)
    check(p2_.evaluate('!window.__scan') and p2_.locator('#enh-scan option[value="clean"]').count() == 0, 'previous scanner still available with ?legacy=1')
finish('test_scanner')
