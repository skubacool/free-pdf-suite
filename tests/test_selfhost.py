"""Libraries come from this site, not a public host (helpers.browser cuts that host off).
Every local library address named in the smaller scripts exists; reading a picture and Chinese/Arabic lettering work."""
import glob, os, re
from helpers import BASE, OUT, check, finish, browser, js_errors, wait_for
from PIL import Image, ImageDraw, ImageFont
import fitz

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
missing, seen = [], set()
for f in glob.glob(os.path.join(ROOT, 'assets', 'js', '*.js')) + [os.path.join(ROOT, 'sw.js')]:
    s = open(f, encoding='utf8').read()
    for p in re.findall(r"/assets/vendor/(?:npm|fonts|tessdata)/[\w@./-]+\.(?:js|mjs|wasm|ttf|otf|gz)", s):
        if p not in seen:
            seen.add(p)
            if not os.path.isfile(ROOT + p): missing.append((os.path.basename(f), p))
check(len(seen) > 10 and not missing, f'{len(seen)} library addresses, all on the site {missing[:4]}')

pic = os.path.join(OUT, 'words.png')
im = Image.new('RGB', (900, 200), 'white')
ImageDraw.Draw(im).text((40, 60), 'Invoice Total 4417', fill='black', font=ImageFont.load_default(size=64)); im.save(pic)

with browser() as ctx:
    page = ctx.new_page(); errs = js_errors(page); got = []
    ctx.on('response', lambda r: got.append(r.url) if '/assets/vendor/' in r.url else None)
    page.goto(BASE + 'image-to-text/'); page.wait_for_load_state('load'); page.wait_for_timeout(1500)
    page.set_input_files('#file-imgocr', pic); page.wait_for_timeout(500); page.click('#btn-imgocr')
    ok = wait_for(page, "document.querySelector('#panel-imgocr').innerText.includes('4417') || [...document.querySelectorAll('#panel-imgocr textarea')].some((t) => t.value.includes('4417'))", 180000)
    check(ok is True, 'picture text is read with the site\'s own engine and language data')
    # one script at a time: a page mixing Chinese with Thai or Arabic is a known gap in the text tool
    for name, text in (('Chinese', '中文测试'), ('Arabic', 'مرحبا')):
        page.goto(BASE + 'text-to-pdf/'); page.wait_for_load_state('load'); page.wait_for_timeout(1500)
        page.fill('#panel-text2pdf textarea', text); page.click('#btn-text2pdf')
        ok = wait_for(page, "!document.querySelector('#res-text2pdf').classList.contains('hidden')", 180000)
        if not check(ok is True, f'{name} text makes a PDF'): continue
        with page.expect_download() as d: page.locator('#dl-text2pdf').evaluate('b => b.click()')
        out = os.path.join(OUT, name + '.pdf'); d.value.save_as(out)
        t = ''.join(p.get_text() for p in fitz.open(out))
        check(t.strip() and '\x00' not in t, f'{name} letters are in it ({t[:20]!r})')
    check(any('tessdata' in u for u in got) and any('CJK' in u for u in got) and any('Arabic' in u for u in got), 'the language data and fonts came from the site')
    check(not errs, f'no script errors {errs[:3]}')
finish('test_selfhost')
