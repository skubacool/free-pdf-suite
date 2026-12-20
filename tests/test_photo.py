"""Photo Studio (phase 4): layers, masks, blend modes, adjustments with curves/levels,
brush/eraser/clone/heal, selections, text and shape layers, crop/resize/rotate, undo/redo,
export (JPG/PNG/PDF), project save and reopen. Checks the exported pixels, not just the UI."""
import os, io, base64, time
from helpers import BASE, OUT, check, finish, sample_image, browser, NetLog, js_errors, wait_for

photo = sample_image(os.path.join(OUT, 'ps_photo.jpg'), 1600, 1000, 'PHOTO')


def px(page, x, y, k=1):
    """Pixel of the full-size composite at doc coordinates."""
    return page.evaluate(f"(() => {{ const c = window.__photo.composite({k}); return Array.from(c.getContext('2d').getImageData({x}, {y}, 1, 1).data); }})()")


def doc_to_screen(page, x, y):
    return page.evaluate(f"(() => {{ const v = document.querySelector('#ps-view'); let r = v.getBoundingClientRect(); if (r.top < 75 || r.bottom > innerHeight) {{ v.scrollIntoView({{block: 'end'}}); r = v.getBoundingClientRect(); }} const s = window.__photo.st; return [r.left + s.panX + {x} * s.zoom, r.top + s.panY + {y} * s.zoom]; }})()")


def drag(page, pts, steps=8, modifiers=None):
    (x0, y0) = doc_to_screen(page, *pts[0])
    if modifiers: page.keyboard.down(modifiers)
    page.mouse.move(x0, y0); page.mouse.down()
    for p in pts[1:]:
        x, y = doc_to_screen(page, *p); page.mouse.move(x, y, steps=steps)
    page.mouse.up()
    if modifiers: page.keyboard.up(modifiers)
    time.sleep(0.15)


with browser() as ctx:
    from PIL import Image
    page = ctx.new_page(); net = NetLog(page); errs = js_errors(page)
    page.goto(BASE + 'image-workspace/')
    page.wait_for_function('window.__photo')
    check(page.locator('#ps-empty').is_visible(), 'empty state with an Open button')
    page.set_input_files('#ps-file', photo)
    wait_for(page, 'window.__photo.st.doc && window.__photo.st.doc.w === 1600', 20000)
    check(page.evaluate('window.__photo.st.doc.layers.length') == 1, 'photo opened as one Background layer (1600×1000)')
    orig = px(page, 800, 500)

    # --- adjustment layer: exposure + curves change the picture, hiding it restores it
    page.click('[data-l="adjust"]')
    page.wait_for_selector('#ps-a-exposure')
    page.locator('#ps-a-exposure').fill('60'); page.locator('#ps-a-exposure').dispatch_event('change')
    brighter = px(page, 800, 500)
    check(sum(brighter[:3]) > sum(orig[:3]) + 30, f'exposure brightens ({orig[:3]} -> {brighter[:3]})')
    page.evaluate("window.__photo.st.doc.layers[1].adjust.curves.rgb = [[0,0],[128,40],[255,255]]; window.__photo.after('')")
    darker = px(page, 800, 500)
    check(sum(darker[:3]) < sum(brighter[:3]), 'curves change the tones')
    page.locator('#ps-layers [data-eye]').first.click()  # list is reversed visually; first in DOM = bottom? check by state
    vis = page.evaluate('window.__photo.st.doc.layers.map(l => l.visible)')
    check(False in vis, 'a layer can be hidden')
    page.keyboard.press('Control+z')
    check(all(page.evaluate('window.__photo.st.doc.layers.map(l => l.visible)')), 'undo shows it again')
    # remove the adjustment
    page.evaluate("window.__photo.st.doc.active = window.__photo.st.doc.layers[1].id"); page.click('[data-l="del"]')
    check(page.evaluate('window.__photo.st.doc.layers.length') == 1 and px(page, 800, 500)[:3] == orig[:3], 'deleting the adjustment layer restores the original pixels')

    # --- GPU and CPU give the same adjustment result
    gc = page.evaluate('window.__photo.gpuCheck()')
    check(not gc['gpu'] or gc['max'] <= 3, f'graphics-chip and plain adjustments agree ({gc})')

    # --- brush on a new layer, inside a rectangle selection only
    page.click('[data-l="add"]')
    page.click('[data-pstool="rect"]')
    drag(page, [(100, 100), (500, 400)])
    check(page.evaluate('!!window.__photo.st.sel'), 'rectangle selection made')
    page.click('[data-pstool="brush"]')
    page.evaluate("window.__photo.st.color = '#ff0000'; window.__photo.st.size = 60; window.__photo.st.hardness = 1; window.__photo.st.opacity = 1")
    out_before = px(page, 600, 250)
    drag(page, [(50, 250), (700, 250)], steps=20)
    inside, outside = px(page, 300, 250), px(page, 600, 250)
    check(inside[0] > 200 and inside[1] < 80, f'brush paints inside the selection ({inside[:3]})')
    check(outside[:3] == out_before[:3], f'and not outside it ({out_before[:3]} -> {outside[:3]})')
    page.keyboard.press('Control+d')
    check(page.evaluate('!window.__photo.st.sel'), 'Ctrl+D deselects')

    # --- blend mode + opacity on the painted layer
    page.select_option('#ps-lblend', 'multiply')
    mult = px(page, 300, 250)
    page.select_option('#ps-lblend', 'source-over')
    check(mult[:3] != inside[:3], f'blend mode changes the result ({mult[:3]})')

    # --- eraser
    page.click('[data-pstool="eraser"]')
    drag(page, [(150, 250), (450, 250)], steps=15)
    check(px(page, 300, 250)[:3] != inside[:3], 'eraser removes paint')

    # --- mask: hide the left half of the painted layer
    page.evaluate("window.__photo.st.color = '#00ff00'"); page.click('[data-pstool="brush"]')
    page.evaluate("window.__photo.st.editMask = false")
    drag(page, [(100, 700), (1500, 700)], steps=25)
    g_before = px(page, 400, 700)
    page.click('[data-l="mask"]')
    check(page.evaluate('!!window.__photo.st.doc.layers.find(l => l.id === window.__photo.st.doc.active).mask'), 'mask added')
    page.click('[data-pstool="eraser"]'); page.evaluate("window.__photo.st.size = 200; window.__photo.st.editMask = true")
    drag(page, [(100, 700), (700, 700)], steps=25)
    hidden, shown = px(page, 400, 700), px(page, 1200, 700)
    check(g_before[1] > 200 and hidden[0] > 200 and hidden[2] > 150, f'eraser on the mask hides the layer there ({g_before[:3]} -> {hidden[:3]})')
    check(shown[1] > 200, f'and leaves the rest visible ({shown[:3]})')
    page.evaluate("window.__photo.st.editMask = false")

    # --- clone: copy the red circle area onto empty background
    page.evaluate("window.__photo.st.doc.active = window.__photo.st.doc.layers[0].id; window.__photo.after('')")
    page.click('[data-pstool="clone"]')
    page.evaluate("window.__photo.st.size = 80; window.__photo.st.hardness = 0.9; window.__photo.st.opacity = 1")
    sx, sy = doc_to_screen(page, 640, 500)
    page.keyboard.down('Alt'); page.mouse.click(sx, sy); page.keyboard.up('Alt')
    check(page.evaluate('!!window.__photo.st.cloneSrc'), 'Alt-click sets the clone source')
    target_before = px(page, 200, 900)
    drag(page, [(200, 900), (210, 900)], steps=3)
    target_after = px(page, 200, 900)
    check(target_after[:3] != target_before[:3], f'clone copies pixels ({target_before[:3]} -> {target_after[:3]})')

    # --- heal: a dark dot on the plain background disappears
    page.evaluate("""(() => { const l = window.__photo.st.doc.layers[0]; const g = l.canvas.getContext('2d'); g.fillStyle = '#000'; g.beginPath(); g.arc(1450, 120, 10, 0, 7); g.fill(); window.__photo.after(''); })()""")
    check(sum(px(page, 1450, 120)[:3]) < 50, 'test blemish drawn')
    page.click('[data-pstool="heal"]'); page.evaluate("window.__photo.st.size = 50")
    page.evaluate("window.__photo.st.cloneSrc = { x: 1380, y: 120 }")
    drag(page, [(1450, 120), (1452, 121)], steps=2)
    healed = px(page, 1450, 120)
    check(sum(healed[:3]) > 600, f'heal removes the blemish ({healed[:3]})')

    # --- magic wand selects the blue rectangle
    page.click('[data-pstool="wand"]')
    wx, wy = doc_to_screen(page, 1200, 500); page.mouse.click(wx, wy)
    b = page.evaluate("(() => { const m = window.__photo.st.sel; const d = m.getContext('2d').getImageData(0,0,m.width,m.height).data; let x0=1e9,y0=1e9,x1=-1,y1=-1; for (let y=0;y<m.height;y+=2) for (let x=0;x<m.width;x+=2) if (d[(y*m.width+x)*4+3]>127) { x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,y); y1=Math.max(y1,y);} return [x0,y0,x1,y1]; })()")
    check(abs(b[0] - 880) < 12 and abs(b[2] - 1440) < 12 and abs(b[1] - 300) < 12, f'magic wand finds the blue rectangle ({b})')
    page.click('[data-s="copy"]')
    check(page.evaluate("window.__photo.st.doc.layers.some(l => l.name === 'Copied part')"), 'selection copied to a new layer')
    page.keyboard.press('Control+d')

    # --- text layer (Thai) and shape layer
    page.click('[data-pstool="text"]')
    tx, ty = doc_to_screen(page, 120, 120); page.mouse.click(tx, ty)
    page.wait_for_selector('#ps-tcontent')
    page.fill('#ps-tcontent', 'สวัสดี Hello'); page.locator('#ps-tcontent').dispatch_event('change')
    tl = page.evaluate("(() => { const l = window.__photo.st.doc.layers.find(l => l.kind === 'text'); return [l.text.content, l.canvas.width, l.canvas.height]; })()")
    check(tl[0] == 'สวัสดี Hello' and tl[1] > 100, f'Thai + English text layer ({tl})')
    page.click('[data-pstool="shape"]'); page.select_option('#ps-skind', 'arrow')
    drag(page, [(300, 800), (900, 600)])
    check(page.evaluate("window.__photo.st.doc.layers.some(l => l.kind === 'shape' && l.shape.kind === 'arrow')"), 'arrow shape layer')
    # move the text layer with the move tool
    page.click('[data-pstool="move"]')
    x0 = page.evaluate("window.__photo.st.doc.layers.find(l => l.kind === 'text').x")
    drag(page, [(140, 140), (340, 240)])
    x1 = page.evaluate("window.__photo.st.doc.layers.find(l => l.kind === 'text').x")
    check(abs((x1 - x0) - 200) < 4, f'move tool drags the text layer (+{x1 - x0})')

    # --- undo / redo many steps
    n = page.evaluate('window.__photo.st.undo.length')
    for _ in range(3): page.keyboard.press('Control+z')
    for _ in range(3): page.keyboard.press('Control+Shift+z')
    check(page.evaluate('window.__photo.st.undo.length') == n, f'undo ×3 then redo ×3 returns to the same state ({n} steps)')

    # --- project save + reopen keeps layers
    with page.expect_download() as dl:
        page.click('#ps-saveproj')
    proj = os.path.join(OUT, 'test.upphoto'); dl.value.save_as(proj)
    layers_before = page.evaluate('window.__photo.st.doc.layers.map(l => [l.kind, l.name])')
    p_before = px(page, 300, 250)
    page.on('dialog', lambda d: d.accept())
    page.set_input_files('#ps-file', proj)
    wait_for(page, "window.__photo.st.undo.length === 0", 20000)
    time.sleep(0.5)
    check(page.evaluate('window.__photo.st.doc.layers.map(l => [l.kind, l.name])') == layers_before, f'project reopens with all {len(layers_before)} layers')
    check(max(abs(a - b) for a, b in zip(px(page, 300, 250), p_before)) <= 2, 'and the same pixels')

    # --- crop, rotate, resize
    page.evaluate("window.__photo.cropDoc({ x: 100, y: 50, w: 1200, h: 800 })")
    check(page.evaluate('[window.__photo.st.doc.w, window.__photo.st.doc.h]') == [1200, 800], 'crop to 1200×800')
    page.evaluate("window.__photo.rotateDoc(90)")
    check(page.evaluate('[window.__photo.st.doc.w, window.__photo.st.doc.h]') == [800, 1200], 'rotate 90° swaps the size')
    page.evaluate("window.__photo.resizeDoc(400, 600)")
    check(page.evaluate('[window.__photo.st.doc.w, window.__photo.st.doc.h]') == [400, 600], 'resize to 400×600')
    page.keyboard.press('Control+z')
    check(page.evaluate('[window.__photo.st.doc.w, window.__photo.st.doc.h]') == [800, 1200], 'undo resize')

    # --- export JPG and PDF
    page.click('#ps-export'); page.wait_for_selector('#ps-dlg #ps-ef')
    page.select_option('#ps-dlg #ps-ef', 'image/jpeg')
    with page.expect_download() as dl:
        page.click('#ps-dlg [data-x="ok"]')
    jp = os.path.join(OUT, 'ps_export.jpg'); dl.value.save_as(jp)
    im = Image.open(jp); check(im.size == (800, 1200) and im.format == 'JPEG', f'JPG export {im.size}')
    page.click('#ps-export'); page.wait_for_selector('#ps-dlg #ps-ef')
    page.select_option('#ps-dlg #ps-ef', 'pdf')
    with page.expect_download() as dl:
        page.click('#ps-dlg [data-x="ok"]')
    pp = os.path.join(OUT, 'ps_export.pdf'); dl.value.save_as(pp)
    import fitz
    d = fitz.open(pp); check(d.page_count == 1 and len(d[0].get_images()) == 1, 'PDF export: one page with the picture')

    # --- big photo: 24 MP opens and a brush stroke stays quick
    big = os.path.join(OUT, 'ps_big.jpg')
    if not os.path.exists(big):
        sample_image(big, 6000, 4000, 'BIG')
    page.set_input_files('#ps-file', big)
    wait_for(page, 'window.__photo.st.doc && window.__photo.st.doc.w === 6000', 60000)
    check(page.evaluate('window.__photo.st.doc.w * window.__photo.st.doc.h') == 24000000, '24 MP photo opens at full size (desktop)')
    page.click('[data-pstool="brush"]'); page.evaluate("window.__photo.st.size = 120")
    t0 = time.time(); drag(page, [(500, 500), (5000, 3000)], steps=40); dt = time.time() - t0
    check(dt < 6, f'brush stroke on 24 MP finishes in {dt:.1f}s')
    t0 = time.time(); page.click('[data-l="adjust"]'); page.locator('#ps-a-exposure').fill('40'); page.locator('#ps-a-exposure').dispatch_event('input'); page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))'); dt = time.time() - t0
    check(dt < 3, f'live adjustment on 24 MP updates in {dt:.1f}s')

    check(not errs, f'no JavaScript errors {errs[:3]}')
    check(not net.uploads(), 'no uploads')

# iPhone: the size is capped to what Safari allows (WebKit is not installed in CI)
if os.environ.get('CI'):
    finish('test_photo')
with browser(engine='webkit', mobile='iPhone 13') as ctx:
    page = ctx.new_page(); errs = js_errors(page)
    page.goto(BASE + 'image-workspace/'); page.wait_for_function('window.__photo')
    page.set_input_files('#ps-file', os.path.join(OUT, 'ps_big.jpg'))
    wait_for(page, 'window.__photo.st.doc', 90000)
    wh = page.evaluate('[window.__photo.st.doc.w, window.__photo.st.doc.h]')
    check(wh[0] * wh[1] <= 16777216 and wh[0] > 4800, f'iPhone opens a 24 MP photo at the largest size Safari allows ({wh[0]}×{wh[1]})')
    check('largest size' in page.inner_text('#ps-status'), 'and says so')
    page.click('[data-pstool="brush"]')
    drag(page, [(500, 500), (3000, 2000)], steps=15)
    check(page.evaluate('window.__photo.st.undo.length') == 1, 'brush works on iPhone (WebKit)')
    page.click('#ps-export'); page.wait_for_selector('#ps-dlg #ps-ef')
    with page.expect_download() as dl:
        page.click('#ps-dlg [data-x="ok"]')
    check(dl.value.suggested_filename.endswith('.jpg'), 'export works on iPhone (WebKit)')
    check(not errs, f'no JavaScript errors on iPhone {errs[:3]}')
finish('test_photo')
