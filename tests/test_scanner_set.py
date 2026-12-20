"""Scanner gate (phase 3): 20 varied synthetic phone photos through the whole scanner.
Each page carries a unique order number; the test reads the finished PDF's text layer and
counts how many numbers came out right. Variety: dark and light desks, steep angles, tilted
text, shadows, pages filling the frame, Thai text, pages turned 90/180/270 degrees."""
import os, random, math
import numpy as np
from helpers import BASE, OUT, check, finish, browser, NetLog, js_errors, wait_for

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = os.path.join(ROOT, 'fonts', 'g', 'Sarabun_400Regular.ttf')
src = os.path.join(OUT, 'scan_set'); os.makedirs(src, exist_ok=True)
DESKS = [(70, 55, 45), (40, 40, 44), (120, 120, 125), (196, 184, 160), (150, 30, 30), (30, 70, 50)]


def make(i):
    from PIL import Image, ImageDraw, ImageFont, ImageFilter
    rnd = random.Random(i)
    W, H = 1240, 1754
    page = Image.new('RGB', (W, H), (250, 249, 245)); d = ImageDraw.Draw(page)
    big = ImageFont.truetype(FONT, 50); small = ImageFont.truetype(FONT, 30)
    num = 70000 + i * 137
    thai = i % 3 == 0
    d.text((110, 160), f'Order {num}', fill=(15, 15, 25), font=big)
    d.text((110, 260), 'ใบสั่งซื้อสินค้า บริษัท ตัวอย่าง จำกัด' if thai else 'Supplier Chiang Mai Office Supplies', fill=(15, 15, 25), font=big)
    for k in range(16):
        d.text((110, 420 + k * 58), ('รายการสินค้า จำนวน ราคา รวมเงิน ' * 2) if thai else 'Item description quantity unit price amount total', fill=(40, 40, 50), font=small)
    tilt = rnd.uniform(-5, 5)
    page = page.rotate(tilt, resample=Image.BICUBIC, fillcolor=(250, 249, 245))
    turn = [0, 0, 0, 90, 180, 270][i % 6]
    if turn:
        page = page.rotate(turn, expand=True)
    PW, PH = (2400, 3000) if page.width < page.height else (3000, 2400)
    desk = Image.new('RGB', (PW, PH), DESKS[i % len(DESKS)])
    dd = ImageDraw.Draw(desk)
    for k in range(0, PW, rnd.randint(25, 60)):
        c = tuple(max(0, min(255, v + rnd.randint(-8, 8))) for v in DESKS[i % len(DESKS)])
        dd.line((k, 0, k + rnd.randint(-300, 300), PH), fill=c, width=rnd.randint(4, 12))
    fill = i % 7 == 6  # page fills the whole photo, no desk visible
    if fill:
        m = 0
        dst = [(m, m), (PW - m, m), (PW - m, PH - m), (m, PH - m)]
    else:
        s = rnd.uniform(0.08, 0.16)
        j = lambda: rnd.uniform(-0.06, 0.06)
        dst = [(PW * (s + j()), PH * (s + j())), (PW * (1 - s + j()), PH * (s + j())), (PW * (1 - s + j()), PH * (1 - s + j())), (PW * (s + j()), PH * (1 - s + j()))]
    pw, ph = page.size
    m = []
    for p1, p2 in zip(dst, [(0, 0), (pw, 0), (pw, ph), (0, ph)]):
        m.append([p1[0], p1[1], 1, 0, 0, 0, -p2[0] * p1[0], -p2[0] * p1[1]]); m.append([0, 0, 0, p1[0], p1[1], 1, -p2[1] * p1[0], -p2[1] * p1[1]])
    c = np.linalg.solve(np.array(m, float), np.array([v for p in [(0, 0), (pw, 0), (pw, ph), (0, ph)] for v in p], float))
    warped = page.transform((PW, PH), Image.PERSPECTIVE, tuple(c), Image.BICUBIC, fillcolor=(0, 0, 0))
    mask = Image.new('L', (PW, PH), 0); ImageDraw.Draw(mask).polygon(dst, fill=255)
    desk.paste(warped, (0, 0), mask)
    if i % 2 == 0:  # a shadow
        shade = Image.new('L', (PW, PH), 0); sd = ImageDraw.Draw(shade)
        y0 = rnd.uniform(0.3, 0.7) * PH
        sd.polygon([(0, y0), (PW, y0 + rnd.uniform(-600, 600)), (PW, PH), (0, PH)], fill=rnd.randint(60, 120))
        shade = shade.filter(ImageFilter.GaussianBlur(rnd.randint(60, 200)))
        desk = Image.composite(Image.new('RGB', (PW, PH), (0, 0, 0)), desk, shade)
    # warm indoor light on some
    if i % 4 == 1:
        arr = np.asarray(desk).astype(float); arr[..., 2] *= 0.82; arr[..., 1] *= 0.93; desk = Image.fromarray(arr.clip(0, 255).astype('uint8'))
    desk = desk.filter(ImageFilter.GaussianBlur(rnd.uniform(0.6, 1.6)))
    path = os.path.join(src, f'photo{i:02d}.jpg'); desk.save(path, 'JPEG', quality=rnd.randint(75, 92))
    return path, num, thai


photos = [make(i) for i in range(20)]
with browser() as ctx:
    import fitz
    page = ctx.new_page(); net = NetLog(page); errs = js_errors(page)
    page.goto(BASE + 'scan-to-pdf/'); page.wait_for_function('window.__scan')
    page.set_input_files('#file-scan', [p for p, _, _ in photos])
    wait_for(page, 'window.__scan.st.pages.length === 20', 180000, 0.5)
    found = page.evaluate('window.__scan.st.pages.map((p) => !!p.q)')
    expect_q = [i % 7 != 6 for i in range(20)]
    check(sum(1 for f, e in zip(found, expect_q) if f == e) >= 19, f'page edge found where a desk shows, whole photo kept where none does ({sum(1 for f, e in zip(found, expect_q) if f == e)}/20)')
    page.select_option('#ocrlang-scan', 'tha+eng')
    page.click('#btn-scan')
    wait_for(page, "!document.querySelector('#res-scan').classList.contains('hidden') || /❌/.test(document.querySelector('#status-scan').textContent)", 900000, 1)
    check('❌' not in page.inner_text('#status-scan'), 'PDF made')
    with page.expect_download() as dl:
        page.locator('#res-scan [id^="dl-"]').first.click()
    path = os.path.join(OUT, 'scan_set.pdf'); dl.value.save_as(path)
    doc = fitz.open(path)
    check(doc.page_count == 20, f'20 pages ({doc.page_count})')
    good = 0; bad = []
    for i, (_, num, thai) in enumerate(photos):
        t = doc[i].get_text() if i < doc.page_count else ''
        ok = str(num) in t.replace(' ', '') and (('สินค้า' in t.replace(' ', '') or 'จำกัด' in t.replace(' ', '')) if thai else ('Supplier' in t or 'Chiang' in t))
        good += ok
        if not ok: bad.append((i, num, t.strip()[:40]))
    check(good >= 18, f'{good}/20 pages read correctly (number + heading) {bad[:4]}')
    upright = sum(1 for i in range(doc.page_count) if doc[i].rect.height > doc[i].rect.width)
    check(upright >= 19, f'{upright}/20 pages upright (portrait)')
    print(f'  info file size {os.path.getsize(path) // 1024} KB for 20 pages')
    check(not errs, f'no JavaScript errors {errs[:2]}')
    check(not net.uploads(), 'no uploads')
finish('test_scanner_set')
