"""The same fonts for everyone: every font in the shared list loads from this site, draws Thai and
English itself (no device font is used), and embeds in a PDF that reads back correctly."""
import os, base64
from helpers import BASE, OUT, check, finish, sample_pdf, sample_image, browser, NetLog, js_errors, set_files, wait_for

THAI = 'ผู้ที่น้ำใจกว้าง'
# A device font would give the same picture whatever hosted font was asked for, so each sample is
# compared with the same text in a family name that does not exist.
DRAW = '''async([id,label,thai])=>{const S='ผู้ที่น้ำใจกว้าง Solar 1,234',p=(fam,w)=>{const c=document.createElement('canvas');c.width=900;c.height=90;const g=c.getContext('2d',{willReadFrequently:true});g.font=`${w} 48px ${fam}`;g.fillText(S,10,60);return [g.measureText(S).width,c.toDataURL()]};
 const out={};for(const w of [400,700]){const a=p(`"${id}","no such font"`,w),b=p('"no such font"',w),c=p(`"${id}",monospace`,w),d=p(`"${id}",serif`,w);out[w]={own:a[1]!==b[1],same:c[1]===d[1]}}return out}'''


def main():
    import fitz
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); net = NetLog(page)
        page.goto(BASE + 'design-studio/'); wait_for(page, "document.getElementById('app').dataset.ready==='1'")
        page.evaluate('()=>window.__design.useTemplate("notice")'); page.evaluate('''()=>{const c=window.__design.c,o=c.getObjects().find(o=>o.text);c.setActiveObject(o);c.renderAll()}'''); page.wait_for_selector('#d-font')
        fonts = page.evaluate('[...document.querySelectorAll("#d-font option")].map(o=>[o.value,o.textContent,o.parentElement.label])'); check(len(fonts) > 60, f'{len(fonts)} fonts offered in 3 groups')
        bad = []
        for f in fonts:
            page.select_option('#d-font', f[0])
            if not wait_for(page, f'window.__design.c.getActiveObject().fontFamily==="{f[0]}" && [...document.fonts].filter(x=>x.family.replace(/"/g,"")==="{f[0]}"&&x.status==="loaded").length>=2', 20000): bad.append((f[1], 'did not load')); continue
            r = page.evaluate(DRAW, f)
            for w in ('400', '700'):
                if not r[w]['own'] or not r[w]['same']: bad.append((f[1], w, r[w]))
        check(not bad, f'every font loads and draws Thai and English itself {bad[:5]}')

        # one PDF with a line in every font
        res = page.evaluate('''async(fs)=>{const d=window.__design,c=d.c,F=c.getObjects().find(o=>o.text).constructor;c.getObjects().slice().forEach(o=>c.remove(o));const W=c.getWidth()/c.getZoom(),H=c.getHeight()/c.getZoom();
          fs.forEach(([id,label],i)=>c.add(new F('ผู้ที่น้ำใจกว้าง ABC '+i,{left:(i%3)*W/3+8,top:Math.floor(i/3)*H/24+6,width:W/3-12,fontFamily:id,fontSize:H/60,fontWeight:i%2?'700':'400',fill:'#111111'})));c.renderAll();c.fire('object:modified',{target:c.getObjects()[0]});return c.getObjects().length}''', fonts); check(res == len(fonts), 'a page with every font')
        page.locator('#d-canvas').screenshot(path=os.path.join(OUT, 'fonts_screen.png')); page.evaluate('()=>{window.__result=null}')
        page.click('#d-export'); page.select_option('#d-kind', 'pdf'); page.click('dialog [data-v=go]'); wait_for(page, '!!window.__result || !!document.querySelector(".k-toast.on.bad")', 180000)
        b = page.evaluate('''async()=>{const b=new Uint8Array(await window.__result.arrayBuffer());let s="";for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));return btoa(s)}''')
        p = os.path.join(OUT, 'fonts_all.pdf'); open(p, 'wb').write(base64.b64decode(b)); d = fitz.open(p); t = d[0].get_text().replace('\n', ' '); d[0].get_pixmap(dpi=130).save(os.path.join(OUT, 'fonts_pdf.png'))
        lost = [f[1] for i, f in enumerate(fonts) if f'{THAI} ABC {i}' not in ' '.join(t.split()).replace(' ABC', ' ABC')]; check(not lost, f'Thai and English read back from the PDF in every font {lost[:6]}')
        check(all(x[1] in ('ttf', 'otf', 'cff') for x in d[0].get_fonts()), 'every font is embedded in the PDF')
        check(not errs, f'no script errors {errs[:3]}'); check(not net.bad_hosts(), f'no unknown hosts {net.bad_hosts()}')

        # typed signature: the hosted script font, not one from the device
        page.goto(BASE + 'pdf-editor/'); wait_for(page, '!!document.querySelector("#pe-fmt-pick optgroup")'); check(page.locator('#pe-fmt-pick option').count() == len(fonts) + 1, 'the PDF Editor offers the same fonts')
        src = sample_pdf(os.path.join(OUT, 'fonts_src.pdf')); set_files(page, '#pe-file', src); wait_for(page, 'document.querySelectorAll(".pe-line").length>0', 30000)
        page.locator('.pe-line').first.dblclick(); page.wait_for_selector('.pe-edit'); page.select_option('#pe-fmt-pick', 'THSarabunIT9'); wait_for(page, 'getComputedStyle(document.querySelector(".pe-edit")).fontFamily.includes("THSarabunIT9")')
        page.locator('.pe-edit').fill('หนังสือที่ ๑๒๓ Test'); page.screenshot(path=os.path.join(OUT, 'fonts_editor.png')); page.click('#pe-fmt-done'); page.wait_for_timeout(2500)
        with page.expect_download() as dl: page.keyboard.press('Control+Shift+S')
        q = os.path.join(OUT, 'fonts_edited.pdf'); dl.value.save_as(q); e = fitz.open(q); names = [f[3] for f in e[0].get_fonts()]; check('หนังสือที่ ๑๒๓ Test' in ' '.join(e[0].get_text().split()), 'edited line reads back'); check(any('SarabunIT' in n for n in names), f'and uses the chosen font {names}'); e[0].get_pixmap(dpi=110).save(os.path.join(OUT, 'fonts_edited.png'))
        page.goto(BASE + 'sign-pdf/'); set_files(page, '#file-sign', src); page.locator('[data-sigmode=type]:visible').first.click(); page.fill('#sig-type-text', 'สมชาย ใจดี Somchai'); check(wait_for(page, '[...document.fonts].some(f=>f.family.includes("UPM Signature")&&f.status==="loaded")'), 'typed signature uses the hosted script font'); page.wait_for_timeout(300); page.locator('#sig-type-box').screenshot(path=os.path.join(OUT, 'fonts_sign.png'))

        # image watermark and HTML to PDF
        page.goto(BASE + 'watermark-image/'); set_files(page, '#file-imgwatermark', sample_image(os.path.join(OUT, 'fonts_wm.png'), 900, 600)); page.fill('#text-imgwatermark', 'ตัวอย่าง DRAFT')
        with page.expect_download(timeout=60000) as dl: page.click('#btn-imgwatermark'); wait_for(page, '!document.querySelector("#res-imgwatermark").classList.contains("hidden")'); page.locator('#dl-imgwatermark').click()
        dl.value.save_as(os.path.join(OUT, 'fonts_wm_out.png')); check(page.evaluate('[...document.fonts].some(f=>f.family.includes("UPM Inter")&&f.status==="loaded")'), 'image watermark uses hosted fonts')
        page.goto(BASE + 'html-to-pdf/'); page.fill('#code-html2pdf', '<h1>ใบเสนอราคา Quotation</h1><p>ผู้ที่น้ำใจกว้าง <b>1,234 บาท</b></p>')
        with page.expect_download(timeout=60000) as dl: page.click('#btn-html2pdf'); wait_for(page, '!document.querySelector("#res-html2pdf").classList.contains("hidden")'); page.locator('#dl-html2pdf').click()
        h = os.path.join(OUT, 'fonts_html.pdf'); dl.value.save_as(h); fitz.open(h)[0].get_pixmap(dpi=90).save(os.path.join(OUT, 'fonts_html.png'))
        check(not errs, f'no script errors {errs[:3]}')
    finish('test_fonts')


main()
