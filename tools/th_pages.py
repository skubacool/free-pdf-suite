"""Thai versions of the tools whose scripts speak English. The page is translated here with thai_words.txt;
assets/js/thaiui.js uses the same file for messages shown while working. Safe to run again after the English page changes."""
import html, json, os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
import build_home as B, th_text
W, RX = {}, []
for line in B.read('tools/thai_words.txt').splitlines():
    en, _, th = line.rpartition('|')
    if en and not en.startswith('re:'): W[en] = th
missing = set()
def tr(s, slug):
    t = re.sub(r'\s+', ' ', html.unescape(s)).strip()
    if t in W: return re.match(r'\s*', s)[0] + html.escape(W[t], quote=True) + re.search(r'\s*$', s)[0]
    if re.search(r'[A-Za-z]{3}', t) and not re.search(r'[ก-๙]', t): missing.add((slug, t[:80]))
    return s
def translate(b, slug):
    # an option without a value uses its words as the value: keep the English one, the scripts rely on it
    b = re.sub(r'<option(?![^>]*\bvalue=)([^>]*)>([^<]*)', lambda m: f'<option value="{m[2].strip()}"{m[1]}>{m[2]}', b)
    out = []
    for part in re.split(r'(<script\b.*?</script>|<style\b.*?</style>|<svg\b.*?</svg>|<!--.*?-->|<[^>]+>)', b, flags=re.S):
        if part.startswith('<'): 
            if not part.startswith(('<script', '<style', '<svg', '<!--')): part = re.sub(r'(\s(?:title|aria-label|placeholder)=")([^"]*)(")', lambda m: m[1] + tr(m[2], slug) + m[3], part)
            out.append(part)
        else: out.append(tr(part, slug) if part.strip() else part)
    return ''.join(out)
def panel(s, k):
    i = s.index(f'<div id="panel-{k}"'); n = 0
    for m in re.finditer(r'<div\b|</div>', s[i:]):
        n += 1 if m[0] == '<div' else -1
        if n == 0: return s[i:i + m.end()]
P = {
 'sign-pdf': ('เซ็น PDF ออนไลน์ ฟรี ใส่ลายเซ็นในเอกสาร ไม่ต้องอัปโหลด', 'วาด พิมพ์ หรืออัปโหลดรูปลายเซ็น แล้วคลิกวางบนหน้า PDF ฟรี ไม่ต้องสมัคร ไม่มีลายน้ำ เอกสารไม่ออกจากเครื่องของคุณ', 'เซ็นเอกสาร PDF ออนไลน์ ฟรี', 'วาดลายเซ็นด้วยนิ้วหรือเมาส์ พิมพ์ชื่อ หรือใช้รูปลายเซ็น แล้วคลิกบนหน้าเพื่อวาง ดาวน์โหลดได้ทันที',
  ['เลือกไฟล์ PDF', 'วาด พิมพ์ชื่อ หรืออัปโหลดรูปลายเซ็น', 'คลิกบนหน้าตรงที่ต้องการวาง ปรับขนาดได้', 'กด "ใส่ลายเซ็นและสร้าง PDF" แล้วดาวน์โหลด'],
  [('ลายเซ็นแบบนี้ใช้ได้ตามกฎหมายไหม', 'เอกสารทั่วไปหลายประเภทใช้ลายเซ็นอิเล็กทรอนิกส์ได้ แต่บางประเภทกำหนดรูปแบบไว้เฉพาะ กรุณาถามผู้รับเอกสารหรือที่ปรึกษากฎหมายหากเป็นเรื่องสำคัญ'), ('ลายเซ็นถูกเก็บไว้ที่ไหน', 'ไม่ได้ส่งไปที่ใด ลายเซ็นและเอกสารอยู่ในเบราว์เซอร์ของคุณ'), ('เซ็นบนมือถือได้ไหม', 'ได้ ใช้นิ้ววาดบนหน้าจอได้เลย'), ('ถ้าต้องการลายเซ็นดิจิทัลแบบใช้ใบรับรอง', 'เปิดไฟล์ในโปรแกรมแก้ไข PDF แล้วเลือกลายเซ็นดิจิทัล ใช้ไฟล์ใบรับรอง .p12 หรือ .pfx ได้')]),
 'pdf-to-excel': ('แปลง PDF เป็น Excel ฟรี ดึงตารางเป็นไฟล์ XLSX', 'ดึงตารางและข้อความจาก PDF เป็นไฟล์ Excel หนึ่งชีตต่อหนึ่งหน้า ฟรี ไม่ต้องสมัคร ทำงานในเบราว์เซอร์ ไม่อัปโหลดไฟล์', 'แปลง PDF เป็น Excel ฟรี', 'ดึงตารางจากใบแจ้งยอด รายงาน หรือใบเสนอราคาไปทำต่อใน Excel ไฟล์ไม่ถูกอัปโหลด',
  ['เลือกไฟล์ PDF', 'กด "แปลงเป็น Excel"', 'ดาวน์โหลดไฟล์ XLSX แต่ละหน้าอยู่คนละชีต'],
  [('ใช้กับเอกสารสแกนได้ไหม', 'เอกสารสแกนเป็นรูปภาพ ต้องใช้ OCR PDF ก่อนเพื่อให้มีข้อความ แล้วจึงแปลงเป็น Excel'), ('คอลัมน์ตรงกับต้นฉบับไหม', 'เครื่องมือจัดคอลัมน์จากตำแหน่งข้อความในหน้า ตารางที่มีช่องผสานหรือจัดหน้าซับซ้อนอาจต้องปรับเล็กน้อย'), ('ภาษาไทยเพี้ยนไหม', 'ขึ้นอยู่กับข้อความที่เก็บใน PDF หากคัดลอกจาก PDF แล้วอ่านได้ ใน Excel ก็อ่านได้'), ('ไฟล์ถูกอัปโหลดไหม', 'ไม่ การแปลงทำในเบราว์เซอร์ของคุณ')]),
 'compress-pdf-to-size': ('ลดขนาด PDF ให้ไม่เกินกำหนด 1 MB, 2 MB, 5 MB ฟรี', 'ใส่ขนาดที่ต้องการ แล้วลดขนาด PDF ให้เล็กกว่านั้น เหมาะกับเว็บราชการ สมัครงาน และอีเมลที่จำกัดขนาดไฟล์ ฟรี ไม่อัปโหลด', 'ลดขนาด PDF ให้ไม่เกินที่กำหนด', 'เว็บรับไฟล์ไม่เกิน 2 MB ใช่ไหม ใส่ตัวเลขแล้วให้เครื่องมือลดขนาดให้',
  ['เลือกไฟล์ PDF', 'ใส่ขนาดสูงสุดเป็น MB เช่น 2', 'กด "ลดขนาด" แล้วดาวน์โหลด'],
  [('ทำไมเลือกข้อความในไฟล์ใหม่ไม่ได้', 'แต่ละหน้าถูกบันทึกเป็นรูปเพื่อให้ได้ขนาดที่กำหนด หากต้องการเก็บข้อความ ให้ใช้ไฟล์เดิมหรือทำ OCR ภายหลัง'), ('ลดได้ถึงขนาดที่ใส่เสมอไหม', 'เครื่องมือลองสูงสุด 3 รอบ ไฟล์ที่มีหลายหน้ามากอาจเล็กไม่ถึงขนาดที่กำหนด ให้แยกไฟล์แล้วลดทีละส่วน'), ('ไฟล์ถูกอัปโหลดไหม', 'ไม่ การลดขนาดทำในเครื่องของคุณ')]),
 'scan-to-pdf': ('สแกนเอกสารเป็น PDF ด้วยมือถือ ฟรี ไม่ต้องลงแอป', 'ใช้กล้องมือถือสแกนเอกสารเป็น PDF หลายหน้า ตัดขอบ ปรับให้ตรง และลบเงาอัตโนมัติ ฟรี ไม่ต้องลงแอป ไม่อัปโหลดเอกสาร', 'สแกนเอกสารเป็น PDF ฟรี ไม่ต้องลงแอป', 'ใช้กล้องมือถือหรือรูปที่มีอยู่ ทำ PDF หลายหน้าที่อ่านง่าย ตัดขอบ ปรับให้ตรง และลบเงาให้อัตโนมัติ',
  ['แตะ "ใช้กล้อง" แล้วอนุญาตให้ใช้กล้อง หรือเลือกรูปที่ถ่ายไว้', 'ถ่ายทีละหน้า เรียง หมุน หรือลบหน้าได้', 'เลือกการปรับภาพและขนาดหน้า', 'กด "สร้าง PDF" แล้วดาวน์โหลด'],
  [('ต้องลงแอปไหม', 'ไม่ต้อง ใช้ในเบราว์เซอร์ของมือถือได้เลย'), ('เอกสารถูกอัปโหลดไหม', 'ไม่ ภาพจากกล้องและรูปถูกประมวลผลในเครื่องของคุณ บัตรประชาชนและสัญญาจึงไม่ออกจากมือถือ'), ('สแกนหลายหน้าเป็นไฟล์เดียวได้ไหม', 'ได้ เพิ่มได้หลายหน้า เรียงลำดับ แล้วบันทึกเป็น PDF ไฟล์เดียว'), ('ตัดขอบผิดทำอย่างไร', 'ลากมุมเอง หรือปิดการตัดขอบอัตโนมัติ แล้วถ่ายใหม่บนพื้นที่สีต่างจากกระดาษ')]),
}
KEY = {'sign-pdf': 'sign', 'pdf-to-excel': 'pdf2excel', 'compress-pdf-to-size': 'targetsize', 'scan-to-pdf': 'scan'}
for _s, _t in th_text.P.items():
    P[_s] = _t; KEY[_s] = re.search(r'data-default-tool="([^"]*)"', B.read(f'{_s}/index.html'))[1]
UI = '<script src="/assets/js/thaiui.js?v=3"></script>'
def graph(slug, title, desc, name, faq):
    u = f'https://upmypdf.com/th/{slug}/'; g = [B.ORG, {'@type': 'WebApplication', 'name': name, 'url': u, 'inLanguage': 'th', 'description': desc, 'applicationCategory': 'BusinessApplication', 'operatingSystem': 'Any', 'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'THB'}},
      {'@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': 1, 'name': 'หน้าแรก', 'item': 'https://upmypdf.com/th/'}, {'@type': 'ListItem', 'position': 2, 'name': name, 'item': u}]}]
    return g + ([B.faq_ld(faq)] if faq else [])
def alternates(s, slug, l):
    s = re.sub(r'\s*<link rel="alternate" hreflang="[^"]*"[^>]*>', '', s); pre = 'https://upmypdf.com/'
    s = re.sub(r'\s*<link rel="canonical"[^>]*>', lambda m: f'\n  <link rel="alternate" hreflang="en" href="{pre}{slug}/" />\n  <link rel="alternate" hreflang="th" href="{pre}th/{slug}/" />\n  <link rel="alternate" hreflang="x-default" href="{pre}{slug}/" />\n  <link rel="canonical" href="{pre}{"th/" if l == "th" else ""}{slug}/" />', s, count=1)
    return s
def link_en(slug):
    p = f'{slug}/index.html'; s = alternates(B.read(p), slug, 'en'); s = re.sub(r'<a href="\.\./th/(?:[a-z0-9-]+/)?" lang="th"', f'<a href="../th/{slug}/" lang="th"', s); B.write(p, s)
if __name__ == '__main__':
    name = lambda slug: B.BY[slug]['th']['name']
    for slug, (title, desc, h1, lead, how, faq) in P.items():
        s = B.read('th/split-pdf/index.html'); k = KEY[slug]
        s = s.replace('/split-pdf/', f'/{slug}/').replace('data-default-tool="split"', f'data-default-tool="{k}"'); s = B.base(s, 'th', B.AREA_OF[B.BY[slug]['group']])
        s = re.sub(r'<span class="text-slate-900 font-medium">.*?</span>', f'<span class="text-slate-900 font-medium">{name(slug)}</span>', s, count=1)
        a = s.index('<h1 '); b = s.index('<div class="ad-layout'); s = s[:a] + f'<h1 class="text-3xl md:text-4xl font-extrabold tracking-tight">{h1}</h1>\n      <p class="mt-3 max-w-3xl text-slate-600 text-lg">{lead}</p>\n\n      ' + s[b:]
        pn = translate(panel(B.read(f'{slug}/index.html'), k), slug).replace('class="panel hidden ', 'class="panel ')
        a = s.index('<div id="panel-split"'); b = s.index('<article '); s = s[:a] + pn + '\n          ' + s[b:]
        art = f'<article class="mt-10 max-w-none"><h2 class="text-2xl font-bold">วิธีใช้งาน</h2><ol class="mt-4 space-y-2 text-slate-600 leading-relaxed list-decimal pl-5">{"".join(f"<li>{h}</li>" for h in how)}</ol><h2 class="text-2xl font-bold mt-10">คำถามที่พบบ่อย</h2>{B.faq_html(faq)}</article>'
        s = re.sub(r'<article .*?</article>', lambda m: art, s, count=1, flags=re.S); s = alternates(s, slug, 'th'); s = B.head(s, 'th', title, desc, '', graph(slug, title, desc, name(slug), faq))
        if 'thaiui.js' not in s: s = s.replace('</body>', UI + '\n</body>')
        B.write(f'th/{slug}/index.html', s); link_en(slug)
    # the editor has its own full-screen page
    slug = 'pdf-editor'; s = B.read(f'{slug}/index.html'); i = s.rindex('<body'); body = translate(s[i:], slug); hd = s[:i]
    s = hd.replace('<html lang="en"', '<html lang="th"') + body; s = re.sub(r'(["\'(])\.\./(?!\.\.)', r'\1../../', s); s = s.replace('href="../../"', 'href="/th/"').replace("href=\"../../th/", 'href="/th/')
    s = re.sub(r'<meta property="og:url" content="[^"]*"', f'<meta property="og:url" content="https://upmypdf.com/th/{slug}/"', s); s = alternates(s, slug, 'th')
    t, d = 'แก้ไข PDF ออนไลน์ ฟรี แก้ข้อความ รูป และเซ็นชื่อ', 'แก้ไข PDF ฟรี พิมพ์บนหน้าได้เลยด้วยแบบอักษรเดิม เปลี่ยนรูป ไฮไลต์ เซ็น เรียงหน้า รองรับภาษาไทย ทำงานในเบราว์เซอร์ ไม่อัปโหลด'
    s = B.head(s, 'th', t, d, '', graph(slug, t, d, name(slug), None)); s = s.replace('</body>', UI + '\n</body>')
    for x in re.findall(r'<a href="(?:\.\./\.\./)([a-z0-9-]+)/"', s):
        if os.path.exists(f'th/{x}/index.html'): s = s.replace(f'<a href="../../{x}/"', f'<a href="/th/{x}/"')
    B.write(f'th/{slug}/index.html', s); link_en(slug)
    print('no Thai yet:', sorted(missing))
