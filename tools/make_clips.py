"""Records the short how-to clips (English and Thai) from the real pages, with made-up files only.
Needs a local server (python tests/serve.py 8766), Playwright, and ffmpeg (FFMPEG=path, or pip install imageio-ffmpeg).
  python -X utf8 tools/make_clips.py [slug ...]   ->  assets/clips/<slug>-<en|th>.mp4 and .webp (first picture), assets/clips/clips.json"""
import json, os, subprocess, sys, tempfile, io
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(ROOT, 'tests')); sys.path.insert(0, os.path.join(ROOT, 'scratch', 'py')); os.chdir(ROOT)
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw, ImageFont
import fitz
BASE = os.environ.get('UPMYPDF_BASE', 'http://localhost:8766/'); OUT = 'assets/clips'; os.makedirs(OUT, exist_ok=True); TMP = tempfile.mkdtemp()
FF = os.environ.get('FFMPEG') or __import__('imageio_ffmpeg').get_ffmpeg_exe()
FONT = 'fonts/g/Sarabun_400Regular.ttf'; BOLD = 'fonts/g/Sarabun_700Bold.ttf'
# ---- made-up files ----
def pdf(name, title, pages=2, photo=False):
    d = fitz.open()
    for i in range(pages):
        g = d.new_page(); g.insert_font('b', BOLD); g.insert_font('r', FONT); g.draw_rect((0, 0, 595, 90), color=None, fill=(.12, .37, .75)); g.insert_text((48, 56), title, fontname='b', fontsize=26, color=(1, 1, 1))
        for j in range(11): g.insert_text((48, 140 + j * 24), ('This is a sample page made for the clip.', 'ตัวอย่างเอกสารสำหรับวิดีโอนี้')[j % 2], fontname='r', fontsize=13)
        if photo: g.insert_image((48, 430, 547, 760), stream=jpg(None, 2400, 1600, i))
    p = os.path.join(TMP, name); d.save(p); return p
def jpg(name, w=1600, h=1067, k=0):
    im = Image.effect_noise((w, h), 22).convert('RGB'); sky = Image.new('RGB', (w, h), ('#8CC4F0', '#F3C27A', '#B7A6E8')[k % 3]); im = Image.blend(sky, im, .16); d = ImageDraw.Draw(im); d.rectangle((0, int(h * .7), w, h), fill=('#4C8B3F', '#8A6B3B', '#3B6F8A')[k % 3]); d.polygon([(w * .15, h * .7), (w * .38, h * .25), (w * .6, h * .7)], fill='#5B4A3F'); d.ellipse((w * .7, h * .12, w * .82, h * .3), fill='#FFE9A8')
    if name is None: b = io.BytesIO(); im.save(b, 'JPEG', quality=95); return b.getvalue()
    p = os.path.join(TMP, name); im.save(p, quality=96); return p
def deck():
    import make_deck; p = os.path.join(TMP, 'slides.pptx'); make_deck.make(p); return p
SETUP = """() => { document.querySelectorAll('.ad-box,aside,#ck').forEach((e) => e.remove()); const s = document.createElement('style'); s.textContent = '.ad-layout{grid-template-columns:minmax(0,1fr)!important}html{scroll-behavior:auto!important}*{caret-color:transparent!important;animation:none!important;transition:none!important}#cc{position:fixed;left:24px;right:24px;bottom:18px;z-index:99998;background:#fff;color:#12233F;border:1px solid #C9D2DE;border-top:4px solid #1F5FBF;border-radius:14px;padding:12px 18px;font:600 24px/1.35 "IBM Plex Sans Thai",sans-serif;display:flex;gap:14px;align-items:center;box-shadow:0 10px 30px rgba(18,35,63,.25)}#cc b{flex:none;width:38px;height:38px;border-radius:50%;background:#1F5FBF;color:#fff;display:grid;place-items:center;font-size:21px}#cur{position:fixed;left:0;top:0;z-index:99999;pointer-events:none}#cur .f{position:absolute;left:14px;top:22px;background:#fff;border:2px solid #1F5FBF;border-radius:8px;padding:6px 12px;font:600 15px "IBM Plex Sans Thai",sans-serif;white-space:nowrap;color:#12233F}#cur .r{position:absolute;left:-20px;top:-20px;width:40px;height:40px;border-radius:50%;background:rgba(31,95,191,.3)}'; document.head.append(s);
  document.body.insertAdjacentHTML('beforeend', '<div id="cc" hidden></div><div id="cur"><i class="r" hidden></i><svg width="28" height="34" viewBox="0 0 24 30"><path d="M2 2v21l5.5-5 3.5 8 4-1.700-3.400-7.800H19z" fill="#12233F" stroke="#fff" stroke-width="1.800"/></svg><span class="f" hidden></span></div>'); }"""
class Clip:
    def __init__(s, page, th): s.p, s.th, s.frames, s.x, s.y, s.n = page, th, [], 820, 330, 0
    def shot(s, sec): f = os.path.join(TMP, f'f{len(s.frames):04d}.png'); s.p.evaluate("([x,y])=>{document.querySelector('#cur').style.transform=`translate(${x}px,${y}px)`;document.querySelectorAll('.st-toast,#up-sharebar').forEach((e)=>e.remove())}", [s.x, s.y]); s.p.screenshot(path=f); s.frames.append((f, sec))
    def say(s, en, th, sec=1.6): s.n += 1; s.p.evaluate("([n,t])=>{const c=document.querySelector('#cc');c.hidden=false;c.innerHTML='<b>'+n+'</b><span></span>';c.lastChild.textContent=t}", [s.n, th if s.th else en]); s.shot(sec)
    def end(s, en='Done. Your file never left this device.', th='เสร็จแล้ว ไฟล์ไม่ได้ออกจากเครื่องของคุณ'): s.n = '✓'; s.p.evaluate("([t])=>{const c=document.querySelector('#cc');c.innerHTML='<b style=\"background:#1E7F4F\">✓</b><span></span>';c.lastChild.textContent=t}", [th if s.th else en]); s.shot(2.4)
    def see(s, sel, top=120): # scroll in a few steps until the thing is near the given height
        y = s.p.locator(sel).first.evaluate('e => e.getBoundingClientRect().top') - top
        if abs(y) < 60: return
        for i in range(8): s.p.mouse.wheel(0, 0); s.p.evaluate('d => scrollBy(0, d)', y / 8); s.shot(.05)
    def to(s, sel, dx=.5, dy=.5):
        b = s.p.locator(sel).first.bounding_box(); X, Y = b['x'] + b['width'] * dx, b['y'] + b['height'] * dy; x, y = s.x, s.y
        for i in range(1, 11): t = i / 10; t = t * t * (3 - 2 * t); s.x, s.y = x + (X - x) * t, y + (Y - y) * t; s.shot(.05)
    def ring(s, on): s.p.evaluate("v=>{document.querySelector('#cur .r').hidden=!v}", on)
    def click(s, sel, real=True, dx=.5):
        s.to(sel, dx); s.ring(True); s.shot(.25); s.ring(False); (s.p.locator(sel).first.click() if real else None); s.p.wait_for_timeout(350); s.shot(.5)
    def drop(s, zone, inp, files, label):
        s.p.evaluate("t=>{const f=document.querySelector('#cur .f');f.hidden=false;f.textContent=t}", label); s.shot(.4); s.to(zone, .45, .4); s.p.evaluate("()=>{document.querySelector('#cur .f').hidden=true}"); s.p.locator(inp).first.set_input_files(files); s.p.wait_for_timeout(1600); s.shot(1)
    def type(s, sel, text, sec=.07):
        s.to(sel, .25); s.p.locator(sel).first.fill('')
        for i in range(2, len(text) + 2, 2): s.p.locator(sel).first.fill(text[:i]); s.shot(sec)
        s.p.wait_for_timeout(600); s.shot(.4)
    def wait(s, js, ms=90000): s.p.wait_for_function(js, timeout=ms); s.p.wait_for_timeout(700)
    def save(s, name):
        lst = os.path.join(TMP, 'l.txt'); open(lst, 'w').write(''.join(f"file '{f.replace(os.sep, '/')}'\nduration {d}\n" for f, d in s.frames) + f"file '{s.frames[-1][0].replace(os.sep, '/')}'\n")
        subprocess.run([FF, '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-vf', 'fps=20,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '27', '-tune', 'animation', '-movflags', '+faststart', f'{OUT}/{name}.mp4'], check=True)
        Image.open(s.frames[min(2, len(s.frames) - 1)][0]).convert('RGB').save(f'{OUT}/{name}.webp', quality=62, method=6); return round(sum(d for _, d in s.frames) + s.frames[-1][1], 1)  # ffmpeg holds the last picture twice
# ---- the ten clips ----
def panel(k, go, files, label, en1, th1, en2, th2, choose=None):
    def run(c):
        z = f'#panel-{k}'; c.see(z); c.say(en1, th1); c.drop(f'{z} .dropzone, {z}', f'{z} input[type=file]', files(), label)
        if choose: choose(c)
        c.say(en2, th2, 1); c.see(go, 330); c.click(go); c.wait(f"document.querySelector('#dl-{k}').offsetParent !== null"); c.see(f'#dl-{k}', 330); c.say('Download the result.', 'ดาวน์โหลดผลลัพธ์', 1); c.click(f'#dl-{k}', False); c.end()
    return run
def sign(c):
    c.see('#panel-sign'); c.say('Drop your PDF into the box.', 'วางไฟล์ PDF ลงในกล่อง'); c.drop('#panel-sign .dropzone, #panel-sign', '#file-sign', pdf('contract.pdf', 'Agreement'), 'contract.pdf'); c.see('#sigpad', 130); c.say('Draw your signature.', 'วาดลายเซ็นของคุณ', 1)
    b = c.p.locator('#sigpad').bounding_box(); pts = [(.2, .6), (.27, .25), (.31, .7), (.38, .4), (.44, .68), (.5, .35), (.56, .66), (.64, .45), (.78, .5)]; P = lambda q: (b['x'] + b['width'] * q[0], b['y'] + b['height'] * q[1]); c.p.mouse.move(*P(pts[0])); c.p.mouse.down()
    for u, v in zip(pts, pts[1:]):
        for i in range(1, 4): q = P((u[0] + (v[0] - u[0]) * i / 3, u[1] + (v[1] - u[1]) * i / 3)); c.p.mouse.move(*q); c.x, c.y = q; c.shot(.05)
    c.p.mouse.up(); c.shot(.5); c.see('#preview-sign', 40); c.say('Click where it should go.', 'คลิกตำแหน่งที่ต้องการวาง', 1); b = c.p.locator('#preview-sign').bounding_box(); X, Y = b['x'] + b['width'] * .6, min(430, b['y'] + b['height'] * .7)
    for i in range(1, 9): c.x += (X - c.x) * i / 8; c.y += (Y - c.y) * i / 8; c.shot(.05)
    c.p.mouse.click(X, Y); c.p.wait_for_timeout(500); c.shot(1); c.see('#btn-sign', 330); c.say('Press the button and download.', 'กดปุ่ม แล้วดาวน์โหลด', .8); c.click('#btn-sign'); c.wait("document.querySelector('#dl-sign').offsetParent !== null"); c.see('#dl-sign', 330); c.click('#dl-sign', False); c.end()
def photo(c):
    c.p.evaluate("()=>{let e=document.querySelector('#file-imgcompress');while(!e.offsetParent||e.offsetHeight<60)e=e.parentElement;e.id=e.id||'photo-zone';window.__z='#'+e.id}"); z = c.p.evaluate('window.__z'); c.see(z); c.say('Drop your photos into the box.', 'วางรูปลงในกล่อง'); c.drop(z, '#file-imgcompress', [jpg('beach.jpg'), jpg('sunset.jpg', k=1)], 'beach.jpg, sunset.jpg'); c.wait("document.querySelector('#o-all').offsetParent && !document.querySelector('#o-all').disabled && !/Working|กำลัง/.test(document.querySelector('main').innerText)"); c.see('#o-all', 300); c.say('See how much smaller each photo is.', 'ดูว่ารูปเล็กลงเท่าไร', 2.4); c.say('Download them all.', 'ดาวน์โหลดทั้งหมด', .8); c.click('#o-all', False); c.end('Done. Your photos never left this device.', 'เสร็จแล้ว รูปไม่ได้ออกจากเครื่องของคุณ')
def pay(c):
    c.p.evaluate("t=>{const q=document.querySelector('#e-qr'),w=document.createElement('div'),d=document.createElement('div');w.style.cssText='position:relative';q.before(w);w.append(q,d);d.textContent=t;d.style.cssText='position:absolute;left:18%;top:36%;width:64%;height:26%;place-items:center;background:#fff;border:3px solid #1F5FBF;border-radius:10px;font:700 26px IBM Plex Sans Thai;color:#1F5FBF';const f=()=>{d.style.display=q.offsetParent&&!q.hidden?'grid':'none'};f();new MutationObserver(f).observe(document.querySelector('#app'),{subtree:true,attributes:true,attributeFilter:['hidden','style']})}", 'ตัวอย่าง' if c.th else 'Sample') # so that the code in the clip cannot be paid
    c.see('#app'); c.say('Type your PromptPay number.', 'พิมพ์หมายเลขพร้อมเพย์'); c.type('#e-id', '080-000-0000'); c.say('Add the amount, if you like.', 'ใส่จำนวนเงิน (ถ้าต้องการ)', .8); c.type('#e-amount', '250.00', .15); c.p.wait_for_timeout(500); c.see('#e-qr', 60)
    c.say('The QR code is ready to print or save.', 'QR Code พร้อมพิมพ์หรือบันทึก', 2.2); c.see('#e-dl', 330); c.click('#e-dl', False); c.end('Done. Nothing you typed was sent anywhere.', 'เสร็จแล้ว ข้อมูลที่พิมพ์ไม่ถูกส่งไปที่ใด')
def quote(c):
    row = '#app [aria-label], #app input'; c.see('#app'); c.say('Fill in your business.', 'กรอกข้อมูลกิจการของคุณ', 1.2); c.type('#d-from', 'ร้านตัวอย่างการค้า' if c.th else 'Example Trading'); c.see('#d-to', 200); c.say('Add the customer.', 'ใส่ชื่อลูกค้า', .8); c.type('#d-to', 'คุณสมชาย ใจดี' if c.th else 'Somchai Example')
    c.say('Add the items. The totals add up.', 'เพิ่มรายการ ยอดรวมคำนวณให้', .8); ids = c.p.evaluate("()=>{const a=[...document.querySelectorAll('#app input,#app textarea')],i=a.findIndex(e=>e.id==='d-to');return a.slice(i+1).filter(e=>e.type==='text').slice(2,6).map((e,k)=>{e.id='q'+k;return 'q'+k+':'+(e.closest('label,div')||e).textContent.slice(0,20)})}"); print(ids)
    for k, v in (('q0', 'ค่าติดตั้ง' if c.th else 'Installation'), ('q1', '2'), ('q3', '1500.00')): c.see(f'#{k}', 250); c.type(f'#{k}', v)
    c.see('#d-go', 100); c.say('Check the page and download the PDF.', 'ตรวจเอกสาร แล้วดาวน์โหลด PDF', 2); c.click('#d-go', False); c.end('Done. Nothing you typed was sent anywhere.', 'เสร็จแล้ว ข้อมูลที่พิมพ์ไม่ถูกส่งไปที่ใด')
def slides(c):
    c.see('#app'); c.say('Drop your PowerPoint file into the box.', 'วางไฟล์ PowerPoint ลงในกล่อง'); c.drop('#app .st-card', '#app input[type=file]', deck(), 'slides.pptx'); c.wait("!!document.querySelector('#p-note')"); c.see('#p-out', 90); c.say('Each slide becomes a page.', 'หนึ่งสไลด์เป็นหนึ่งหน้า', 1.8); c.see('#k-dl', 330); c.say('Download the PDF.', 'ดาวน์โหลด PDF', .8); c.click('#k-dl', False); c.end()
def wht(c):
    c.see('#app'); c.say('Fill in the payer.', 'กรอกผู้จ่ายเงิน', 1.2); c.type('#w-from-name', 'บริษัท ตัวอย่างการค้า จำกัด'); c.type('#w-from-tax', '0105536000011'); c.see('#w-to-name', 200); c.say('Fill in the person paid.', 'กรอกผู้ถูกหักภาษี', .8); c.type('#w-to-name', 'นายสมชาย ใจดี'); c.type('#w-to-tax', '1101700230708')
    c.p.evaluate("()=>{const e=document.querySelector('#app [data-f=amount]');e.id='amt'}"); c.see('#amt', 220); c.say('Type the amount. The tax is worked out.', 'พิมพ์จำนวนเงิน ระบบคำนวณภาษีให้', .8); c.type('#amt', '25000', .12); c.p.select_option('#app [data-f=form]', '4'); c.p.wait_for_timeout(900)
    c.see('#d-go', 90); c.say('Both copies are in one PDF.', 'ได้ทั้งสองฉบับใน PDF เดียว', 2.2); c.click('#d-go', False); c.end('Done. Nothing you typed was sent anywhere.', 'เสร็จแล้ว ข้อมูลที่พิมพ์ไม่ถูกส่งไปที่ใด')
D = ('Drop your PDF into the box.', 'วางไฟล์ PDF ลงในกล่อง')
CLIPS = {
 'compress-pdf': panel('compress', '#btn-compress', lambda: pdf('report.pdf', 'Report 2026', 3, True), 'report.pdf', *D, 'Press the button.', 'กดปุ่มบีบอัด'),
 'merge-pdf': panel('merge', '#btn-merge', lambda: [pdf('part-1.pdf', 'Part 1'), pdf('part-2.pdf', 'Part 2')], 'part-1.pdf, part-2.pdf', 'Drop your PDF files into the box.', 'วางไฟล์ PDF หลายไฟล์ลงในกล่อง', 'Put them in order and press the button.', 'จัดลำดับ แล้วกดปุ่ม'),
 'pdf-to-word': panel('pdf2word', '#btn-pdf2word', lambda: pdf('letter.pdf', 'Letter'), 'letter.pdf', *D, 'Press the button.', 'กดปุ่มแปลงไฟล์'),
 'jpg-to-pdf': panel('img2pdf', '#btn-img2pdf', lambda: [jpg('photo-1.jpg'), jpg('photo-2.jpg', k=2)], 'photo-1.jpg, photo-2.jpg', 'Drop your photos into the box.', 'วางรูปลงในกล่อง', 'Press the button.', 'กดปุ่มสร้าง PDF'),
 'sign-pdf': sign, 'compress-image': photo, 'promptpay-qr': pay, 'quotation-invoice-maker': quote, 'powerpoint-to-pdf': slides, 'withholding-tax-certificate': wht }
if __name__ == '__main__':
    want = sys.argv[1:] or list(CLIPS); J = f'{OUT}/clips.json'; info = json.load(open(J)) if os.path.exists(J) else {}
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for slug in want:
            for th in (False, True):
                x = b.new_context(viewport={'width': 960, 'height': 600}, service_workers='block', reduced_motion='reduce'); x.route(lambda u: 'localhost' not in u and '127.0.0.1' not in u, lambda r: r.abort()); p = x.new_page(); p.goto(f"{BASE}{'th/' if th else ''}{slug}/", wait_until='load'); p.wait_for_timeout(900); p.evaluate(SETUP); c = Clip(p, th); c.shot(.8); name = f"{slug}-{'th' if th else 'en'}"
                CLIPS[slug](c); info[name] = c.save(name); print(name, info[name], 's', os.path.getsize(f'{OUT}/{name}.mp4') // 1024, 'KB'); x.close(); json.dump(info, open(J, 'w'), indent=1, sort_keys=True)
    json.dump(info, open(J, 'w'), indent=1, sort_keys=True)
