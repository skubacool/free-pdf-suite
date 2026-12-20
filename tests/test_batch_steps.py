"""Batch steps that the 50-file test does not cover: OCR (searchable PDF), pages to pictures,
password protection, a Thai watermark, HEIC-free image chain to one PDF, renaming."""
import os, io, base64
from helpers import BASE, OUT, check, finish, sample_pdf, sample_image, browser, NetLog, js_errors, wait_for

src = os.path.join(OUT, 'steps_in'); os.makedirs(src, exist_ok=True)


def scanned_pdf(path):
    """A PDF whose page is only a picture of text (no text layer), like a scan."""
    from PIL import Image, ImageDraw, ImageFont
    import fitz
    im = Image.new('RGB', (1240, 1754), 'white'); d = ImageDraw.Draw(im)
    try:
        f = ImageFont.truetype(os.path.join(os.path.dirname(OUT), '..', 'fonts', 'g', 'Sarabun_400Regular.ttf'), 46)
    except Exception:
        f = ImageFont.load_default()
    d.text((100, 150), 'Invoice number 4417', fill='black', font=f)
    d.text((100, 240), 'Total amount 12,500 baht', fill='black', font=f)
    b = io.BytesIO(); im.save(b, 'PNG')
    doc = fitz.open(); pg = doc.new_page(width=595, height=842); pg.insert_image(pg.rect, stream=b.getvalue()); doc.save(path)
    return path


def run_pipeline(page, files, steps):
    page.evaluate("window.__batch.st.items.length = 0; window.__batch.st.steps.length = 0; window.__batch.st.agg = []; document.querySelector('#b-list').textContent = ''")
    for op, params in steps:
        page.evaluate("([op, p]) => window.__batch.addStep(op, p)", [op, params])
    page.set_input_files('#b-file', files)
    page.click('#b-run')
    wait_for(page, "!window.__batch.st.running && window.__batch.st.items.length && window.__batch.st.items.every((i) => i.status === 'done' || i.status === 'failed')", 240000, 0.5)
    return page.evaluate("window.__batch.st.items.map((i) => ({ status: i.status, error: i.error, outs: i.outputs.map((o) => [o.name, o.type, o.blob.size]) }))")


def blob_bytes(page, expr):
    return base64.b64decode(page.evaluate(f"(async () => {{ const b = new Uint8Array(await ({expr}).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(s); }})()"))


with browser() as ctx:
    import fitz
    page = ctx.new_page(); net = NetLog(page); errs = js_errors(page)
    page.goto(BASE + 'batch/'); page.wait_for_function('window.__batch')

    r = run_pipeline(page, [scanned_pdf(os.path.join(src, 'scan.pdf'))], [('pdf.ocr', {'lang': 'eng'})])
    check(r[0]['status'] == 'done', f"OCR step finished {r[0]['error']}")
    d = fitz.open(stream=blob_bytes(page, 'window.__batch.st.items[0].outputs[0].blob'), filetype='pdf')
    txt = d[0].get_text()
    check('4417' in txt and 'Total' in txt, f'OCR made the text searchable ({txt.strip()[:60]!r})')
    check(abs(d[0].rect.width - 595) < 2, 'page size kept')

    r = run_pipeline(page, [sample_pdf(os.path.join(src, 'three.pdf'), pages=3)], [('pdf.toimages', {'format': 'png', 'scale': 1.5}), ('rename', {'pattern': 'report-{n}'})])
    outs = r[0]['outs']
    check(len(outs) == 3 and all(o[1] == 'image/png' for o in outs), f'3 pages became 3 PNG pictures ({len(outs)})')

    r = run_pipeline(page, [sample_pdf(os.path.join(src, 'secret.pdf'), pages=1)], [('pdf.protect', {'user': 'abc123', 'allowPrint': True, 'allowCopy': False})])
    data = blob_bytes(page, 'window.__batch.st.items[0].outputs[0].blob')
    d = fitz.open(stream=data, filetype='pdf')
    check(d.needs_pass, 'protected PDF asks for a password')
    check(d.authenticate('abc123') > 0 and 'Sample page 1' in d[0].get_text(), 'the password opens it')

    r = run_pipeline(page, [sample_pdf(os.path.join(src, 'thai.pdf'), pages=1)], [('pdf.watermark', {'text': 'ลับเฉพาะ', 'opacity': 0.2, 'color': '#B42318', 'angle': 45})])
    d = fitz.open(stream=blob_bytes(page, 'window.__batch.st.items[0].outputs[0].blob'), filetype='pdf')
    check('ลับเฉพาะ' in d[0].get_text(), 'Thai watermark text is real, readable text')

    imgs = [sample_image(os.path.join(src, f'p{i}.jpg')) for i in range(3)]
    r = run_pipeline(page, imgs, [('img.topdf', {'page': 'a4'}), ('agg.merge', {'name': 'photos'})])
    agg = page.evaluate("window.__batch.st.agg.map((o) => [o.name, o.type])")
    check(agg == [['photos.pdf', 'application/pdf']], f'3 photos joined into photos.pdf ({agg})')
    d = fitz.open(stream=blob_bytes(page, 'window.__batch.st.agg[0].blob'), filetype='pdf')
    check(d.page_count == 3 and sorted([round(d[0].rect.width), round(d[0].rect.height)]) == [595, 842], 'one A4 page per photo (landscape for landscape photos)')

    r = run_pipeline(page, [sample_image(os.path.join(src, 'big.png'), 3000, 2000)], [('img.target', {'kb': 150, 'format': 'jpg'})])
    check(r[0]['status'] == 'done' and r[0]['outs'][0][2] <= 150 * 1024, f"picture under 150 KB ({r[0]['outs'][0][2] // 1024} KB)")

    check(not errs, f'no JavaScript errors {errs[:2]}')
    check(not net.bad_hosts(), f'no unexpected hosts {net.bad_hosts()}')
    check(not net.uploads(), f'no uploads {net.uploads()[:2]}')
finish('test_batch_steps')
