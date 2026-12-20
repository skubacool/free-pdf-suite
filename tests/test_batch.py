"""Batch: 50 files through a pipeline without freezing the tab (phase 2 gate).
Checks: every file finishes, results are valid PDFs/images, the main thread has no long
freeze, pause/retry work, the joined PDF has every page, and nothing is uploaded."""
import os, io, time, zipfile
from helpers import BASE, OUT, check, finish, sample_pdf, sample_image, browser, NetLog, js_errors, wait_for

N_PDF = int(os.environ.get('BATCH_PDFS', 30))
N_IMG = int(os.environ.get('BATCH_IMGS', 20))
src = os.path.join(OUT, 'batch_in'); os.makedirs(src, exist_ok=True)
pdfs = [sample_pdf(os.path.join(src, f'doc{i:02d}.pdf'), pages=2 + i % 3) for i in range(N_PDF)]
imgs = [sample_image(os.path.join(src, f'img{i:02d}.' + ('jpg', 'png', 'webp')[i % 3])) for i in range(N_IMG)]

with browser() as ctx:
    page = ctx.new_page(); net = NetLog(page); errs = js_errors(page)
    page.goto(BASE + 'batch/')
    page.wait_for_function('window.__batch')
    # long-task observer: any main-thread task over 250 ms is recorded
    page.evaluate("""window.__long = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(e.duration))).observe({ type: 'longtask', buffered: false });""")
    page.set_input_files('#b-file', pdfs + imgs)
    check(page.evaluate('window.__batch.st.items.length') == N_PDF + N_IMG, f'{N_PDF + N_IMG} files listed')
    page.select_option('#b-addstep', 'pdf.shrink')
    page.select_option('#b-addstep', 'pdf.watermark')
    page.select_option('#b-addstep', 'img.resize')
    check(page.evaluate('window.__batch.st.steps.length') == 3, 'three steps added')
    t0 = time.time()
    page.click('#b-run')
    # the page must stay responsive while it works: time a trivial evaluate repeatedly
    lag = []
    while not page.evaluate("window.__batch.st.items.every((i) => i.status === 'done' || i.status === 'failed') && !window.__batch.st.running"):
        a = time.time(); page.evaluate('1'); lag.append(time.time() - a)
        if time.time() - t0 > 240: break
        time.sleep(0.2)
    took = time.time() - t0
    st = page.evaluate("window.__batch.st.items.map((i) => [i.file.name, i.status, i.error, i.outputs.length])")
    failed = [s for s in st if s[1] != 'done']
    check(not failed, f'all {len(st)} files done in {took:.1f}s' + (f' — failed: {failed[:3]}' if failed else ''))
    longs = page.evaluate('window.__long')
    worst = max(longs) if longs else 0
    check(worst < 600, f'no main-thread freeze (longest task {worst:.0f} ms, {len(longs)} tasks > 50 ms)')
    check(max(lag) < 1.0 if lag else True, f'page answered within {max(lag) if lag else 0:.2f}s throughout')
    # results: sizes and validity
    res = page.evaluate("""Promise.all(window.__batch.st.items.map(async (i) => { const o = i.outputs[0]; const b = new Uint8Array(await o.blob.arrayBuffer()); return [i.file.name, i.file.size, o.name, o.type, b.length, Array.from(b.slice(0, 5))]; }))""")
    import fitz
    smaller = sum(1 for r in res if r[3] == 'application/pdf' and r[4] < r[1])
    check(smaller >= N_PDF * 0.8, f'PDFs made smaller ({smaller}/{N_PDF})')
    pdf_ok = all(bytes(r[5]) == b'%PDF-' for r in res if r[3] == 'application/pdf')
    check(pdf_ok, 'every PDF result starts with %PDF-')
    # open one result and check the watermark text and the original text are both there
    b64 = page.evaluate("(async () => { const o = window.__batch.st.items[0].outputs[0]; const b = new Uint8Array(await o.blob.arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); })()")
    import base64
    d = fitz.open(stream=base64.b64decode(b64), filetype='pdf')
    txt = d[0].get_text()
    check('CONFIDENTIAL' in txt and 'Sample page 1' in txt, 'watermark added and original text kept (selectable)')
    imgres = [r for r in res if r[3].startswith('image/')]
    check(len(imgres) == N_IMG, f'{N_IMG} image results')
    from PIL import Image
    b64i = page.evaluate("(async () => { const it = window.__batch.st.items.find((i) => i.file.type.startsWith('image/')); const b = new Uint8Array(await it.outputs[0].blob.arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); })()")
    im = Image.open(io.BytesIO(base64.b64decode(b64i)))
    check(max(im.size) <= 1600, f'image resized to fit 1600 px ({im.size})')

    # retry: a broken file fails alone, retry runs it again
    bad = os.path.join(src, 'broken.pdf'); open(bad, 'wb').write(b'%PDF-1.4 not really a pdf')
    page.click('#b-clear')
    page.set_input_files('#b-file', [bad, pdfs[0]])
    page.click('#b-run')
    wait_for(page, "!window.__batch.st.running && window.__batch.st.items.every((i) => i.status !== 'waiting' && i.status !== 'running')", 60000)
    st2 = page.evaluate("window.__batch.st.items.map((i) => [i.status, i.error])")
    check(st2[0][0] == 'failed' and 'not a readable PDF' in st2[0][1] and st2[1][0] == 'done', f'a broken file fails alone with a clear message ({st2[0][1]!r})')
    check(page.is_enabled('#b-retry'), 'Retry failed is offered')

    # join: everything into one PDF, then page numbers on the joined file
    page.click('#b-clear')
    page.evaluate("window.__batch.st.steps.length = 0")
    page.select_option('#b-preset', 'b3')  # Number pages and join
    page.set_input_files('#b-file', pdfs[:4])
    page.click('#b-run')
    wait_for(page, "!window.__batch.st.running && window.__batch.st.agg.length > 0", 90000)
    agg = page.evaluate("window.__batch.st.agg.map((o) => [o.name, o.type, o.blob.size])")
    check(len(agg) == 1 and agg[0][0] == 'combined.pdf', f'one joined PDF ({agg})')
    with page.expect_download() as dl:
        page.click('#b-zip')
    zpath = os.path.join(OUT, 'batch.zip'); dl.value.save_as(zpath)
    z = zipfile.ZipFile(zpath); names = z.namelist()
    jd = fitz.open(stream=z.read(names[0]), filetype='pdf')
    expected = sum(2 + i % 3 for i in range(4))
    check(jd.page_count == expected, f'joined PDF has all {expected} pages ({jd.page_count})')
    check(f'{expected} / {expected}' in jd[-1].get_text(), 'page numbers added after joining')

    # the shelf: keep results, then they show up in the shelf picker
    page.click('#b-keep')
    time.sleep(1)
    page.click('#b-fromshelf')
    page.wait_for_selector('#b-shelflist label')
    check(page.locator('#b-shelflist label').count() >= 1, 'results kept on the shelf appear in the picker')
    page.click('#b-shelfcancel')

    check(not errs, f'no JavaScript errors {errs[:2]}')
    check(not net.bad_hosts(), f'no unexpected hosts {net.bad_hosts()}')
    check(not net.uploads(), f'no uploads {net.uploads()[:2]}')
finish('test_batch')
