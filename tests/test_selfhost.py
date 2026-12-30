"""Libraries come from this site, not a public host (helpers.browser cuts that host off).
Every local library address named in the smaller scripts exists; reading a picture and lettering in several scripts works."""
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

langs = re.findall(r"\['([a-z_]{3,7})', '", open(os.path.join(ROOT, 'src', 'tools', 'tess.js'), encoding='utf8').read()) + ['eng', 'tha']
lost = [l for l in langs if not os.path.isfile(os.path.join(ROOT, 'assets', 'vendor', 'tessdata', l + '.traineddata.gz'))]
check(len(langs) >= 12 and not lost, f'every language offered for reading pictures is on the site {len(langs)} {lost}')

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
    offered = page.evaluate("[...document.querySelector('#lang-imgocr').options].map((o) => o.value)")
    check(set(offered) == set(langs), f'the menu offers exactly those languages {sorted(set(offered) ^ set(langs))}')
    zh = os.path.join(OUT, 'zh.png'); im = Image.new('RGB', (900, 200), 'white')
    ImageDraw.Draw(im).text((40, 60), '发票金额 4417', fill='black', font=ImageFont.truetype(os.path.join(ROOT, 'assets', 'vendor', 'fonts', 'NotoSansSC_400Regular.ttf'), 64)); im.save(zh)
    page.set_input_files('#file-imgocr', zh); page.select_option('#lang-imgocr', 'chi_sim'); page.wait_for_timeout(500); page.click('#btn-imgocr')
    ok = wait_for(page, "[...document.querySelectorAll('#panel-imgocr textarea')].some((t) => /发.?票/.test(t.value))", 180000)
    check(ok is True, 'Chinese is read from a picture')
    # reading the text back proves nothing: a file can hold the letters and still print blank, so look at the ink
    def ink(doc, line):
        r = fitz.Rect(50, 56 + line * 17.25, 545, 56 + (line + 1) * 17.25)
        return sum(b < 128 for b in doc[0].get_pixmap(dpi=100, clip=r, colorspace=fitz.csGRAY).samples)
    lines = ['中文测试发票金额', '한국어 텍스트', 'ภาษาไทย ใบแจ้งหนี้', 'مرحبا بكم في الفاتورة', 'שלום עולם', 'नमस्ते दुनिया', '同一行 ภาษาไทย مرحبا 2026']
    for name, text in (('mixed', '\n'.join(lines)), ('Chinese', lines[0])):
        page.goto(BASE + 'text-to-pdf/'); page.wait_for_load_state('load'); page.wait_for_timeout(1500)
        page.fill('#panel-text2pdf textarea', text); page.click('#btn-text2pdf')
        ok = wait_for(page, "!document.querySelector('#res-text2pdf').classList.contains('hidden')", 180000)
        if not check(ok is True, f'{name} text makes a PDF'): continue
        with page.expect_download() as d: page.locator('#dl-text2pdf').evaluate('b => b.click()')
        out = os.path.join(OUT, name + '.pdf'); d.value.save_as(out)
        doc = fitz.open(out); n = [ink(doc, i) for i in range(len(text.split('\n')))]
        check(min(n) > 150, f'{name}: every line is printed, not blank {n}')
        check('\x00' not in doc[0].get_text(), f'{name}: no missing letters')
        check(os.path.getsize(out) < 400_000, f'{name}: only the letters used are stored ({os.path.getsize(out) // 1000} KB)')
    check(any('tessdata' in u for u in got) and any('NotoSansSC' in u for u in got) and any('Arabic' in u for u in got), 'the language data and fonts came from the site')
    check(not errs, f'no script errors {errs[:3]}')
finish('test_selfhost')
