"""Writes the Thai privacy policy. Keep it in step with the English page (privacy-policy/index.html).
Header and footer come from an ordinary Thai page. Run from the repo root:  python -X utf8 tools/th_privacy.py"""
import os, re
src = open('th/bmi-calculator/index.html', encoding='utf8').read()
header = re.sub(r'\s*<div class="max-w-6xl mx-auto px-5 pb-3">\s*<div class="ad-box.*?</div>\s*</div>', '', re.search(r'<header.*?</header>', src, re.S)[0], flags=re.S).replace('bmi-calculator/', 'privacy-policy/').replace(' aria-current=page', '')
footer = src[src.index('<footer'):].replace('bmi-calculator/', 'privacy-policy/').replace(' aria-current=page', '')
consent = re.search(r'  <meta name="google-adsense-account".*?consent\.js[^\n]*\n', src, re.S)[0]
css = re.search(r'tailwind\.css\?v=\d+', src)[0]
T, D = 'นโยบายความเป็นส่วนตัว - upmypdf', 'ไฟล์ของคุณทำงานในเบราว์เซอร์และไม่ถูกอัปโหลด อ่านว่าอะไรถูกเก็บไว้ในเครื่องของคุณ และทำไมสถิติกับโฆษณาของ Google จึงทำงานเมื่อคุณยอมรับเท่านั้น'
A = lambda u, t: f'<a href="{u}" class="text-brand-600 font-medium hover:underline"' + (' rel="noopener" target="_blank"' if u.startswith('http') else '') + f'>{t}</a>'
CK = '<button type="button" data-cookie-settings class="text-brand-600 font-medium hover:underline">เปลี่ยนตัวเลือกคุกกี้</button>'
body = [
 ('ก. ไฟล์ของคุณทำงานในเครื่องของคุณ', [
  'เครื่องมือทุกอย่างในเว็บนี้ทำงานในเบราว์เซอร์บนเครื่องของคุณ เมื่อเลือกไฟล์ เบราว์เซอร์จะเปิดไฟล์ในหน่วยความจำ แก้ไขในหน้าเว็บ แล้วบันทึกไฟล์ที่เสร็จแล้วกลับลงเครื่องของคุณ',
  '<strong>ไฟล์ของคุณไม่ถูกส่งไปยังหรือเก็บไว้บนเซิร์ฟเวอร์ของเราหรือของใคร</strong> เว็บนี้ไม่มีระบบรับอัปโหลดและไม่มีฐานข้อมูล รหัสผ่านที่ใช้เปิดหรือล็อก PDF ใช้ในเบราว์เซอร์เท่านั้นและไม่ถูกส่งไปที่ใด',
  '<strong>สิ่งที่เก็บไว้ในเบราว์เซอร์ของคุณ</strong> เพื่อให้ทำงานต่อได้ภายหลัง', [
   '<strong>ไฟล์:</strong> ไฟล์ล่าสุดของโปรแกรมแก้ไข PDF ชั้นเก็บไฟล์ (ไม่เกิน 40 ไฟล์) งานที่ยังทำไม่เสร็จ และไฟล์ที่กำลังส่งต่อระหว่างเครื่องมือ',
   '<strong>ข้อมูลที่คุณพิมพ์ไว้:</strong> “ข้อมูลของฉัน” สำหรับกรอกแบบฟอร์ม ชื่อในคอมเมนต์ ที่อยู่ผู้ส่งบนใบปะหน้าพัสดุ ร่างเอกสาร ชุดแบรนด์ ฟอนต์ที่เพิ่มเอง และการตั้งค่า',
   '<strong>บางส่วนของเว็บ:</strong> หน้าเว็บ โค้ด ฟอนต์ และโมเดล เพื่อให้เปิดเร็วขึ้นและบางเครื่องมือใช้ได้แม้ไม่มีอินเทอร์เน็ต',
   '<strong>ตัวเลือกคุกกี้ของคุณ</strong> เก็บไว้หนึ่งปี'],
  f'เรามองไม่เห็นข้อมูลเหล่านี้ ข้อมูลจะอยู่จนกว่าคุณจะลบ ไฟล์ใหม่เข้ามาแทนที่ หรือเบราว์เซอร์ล้างข้อมูล ดูและลบได้ที่ {A("../my-data/", "ข้อมูลของคุณในเครื่องนี้")} <strong>ถ้าใช้คอมพิวเตอร์ร่วมกับผู้อื่น ควรลบเมื่อใช้เสร็จ</strong> เพราะคนถัดไปที่ใช้เบราว์เซอร์เดียวกันอาจเปิดดูได้']),
 ('ข. โฆษณาและคุกกี้ของบุคคลที่สาม', [
  'เว็บนี้ใช้ฟรีและมีรายได้จากโฆษณา โฆษณาบางส่วนเป็นของเราเอง อยู่ในหน้าเว็บ ไม่ใช้คุกกี้ และไม่ส่งข้อมูลให้ผู้ลงโฆษณา เรายังใช้ Google AdSense ของ Google LLC ด้วย <strong>โค้ดโฆษณาของ Google จะโหลดก็ต่อเมื่อคุณยอมรับโฆษณาในกล่องคุกกี้</strong>',
  'ถ้ายอมรับ Google และพันธมิตรอาจตั้งและอ่านคุกกี้ในเบราว์เซอร์ และได้รับ IP address รายละเอียดเบราว์เซอร์ และที่อยู่ของหน้าที่เปิด เพื่อแสดงโฆษณา จำกัดจำนวนครั้งที่แสดง วัดผล และป้องกันการฉ้อโกง เราขอให้ Google แสดงโฆษณาแบบ<strong>ไม่ปรับตามตัวบุคคล</strong> คือเลือกจากเนื้อหาของหน้าและตำแหน่งโดยประมาณ ไม่ใช่จากเว็บอื่นที่คุณเคยเข้า ถ้าไม่ยอมรับ จะไม่มีการโหลดโค้ดโฆษณาของ Google',
  f'คุณ{CK}ได้ตลอดเวลา และจัดการโฆษณาของ Google สำหรับทุกเว็บได้ที่ {A("https://adssettings.google.com", "การตั้งค่าโฆษณาของ Google")} อ่านเพิ่มเติมที่ {A("https://policies.google.com/technologies/ads", "นโยบายเทคโนโลยีโฆษณาของ Google")} เราถามผู้ใช้ทุกคนในทุกประเทศก่อนตั้งคุกกี้เหล่านี้ และไม่เคยให้ไฟล์ ชื่อไฟล์ หรือเนื้อหาในไฟล์แก่ Google หรือผู้ลงโฆษณา']),
 ('ค. สถิติผู้ใช้', [
  '<strong>เฉพาะเมื่อคุณยอมรับสถิติผู้ใช้</strong> เราจะใช้ Google Analytics ของ Google LLC เพื่อดูว่าเครื่องมือใดมีคนใช้ ผู้ใช้มาจากประเทศใด และหน้าเว็บโหลดได้ถูกต้องหรือไม่ บริการนี้ตั้งคุกกี้ชื่อ <code>_ga</code> และ <code>_ga_…</code> ซึ่งอยู่ได้นานถึงสองปี และให้หมายเลขสุ่มแก่เบราว์เซอร์เพื่อจำการกลับมาใช้ครั้งต่อไป',
  f'Google ได้รับข้อมูลหน้าที่คุณเปิด ชื่อเครื่องมือที่คุณใช้จนเสร็จ หน้าที่คุณมาจาก ชนิดของเบราว์เซอร์และอุปกรณ์ และตำแหน่งโดยประมาณจาก IP address เราดูข้อมูลเป็นสถิติและไม่พยายามระบุตัวบุคคล <strong>เราไม่เคยส่งไฟล์ ชื่อไฟล์ หรือเนื้อหาในไฟล์ให้บริการนี้</strong> เมื่อคุณถอนความยินยอม เราจะลบคุกกี้เหล่านี้และหยุดโหลด Google Analytics อ่านเพิ่มเติมที่ {A("https://policies.google.com/privacy", "นโยบายความเป็นส่วนตัวของ Google")}']),
 ('ง. สิ่งที่เราไม่เก็บ', ['เว็บนี้ไม่มีระบบสมาชิก เราจึงไม่มีรหัสผ่านหรือทะเบียนผู้ใช้ นอกจากบริการของ Google ข้างต้น เราไม่ใช้ตัวติดตามอื่น เราไม่เห็นชื่อ เนื้อหา หรือขนาดของไฟล์ และไม่ขายข้อมูลส่วนบุคคล ถ้าเบราว์เซอร์ของคุณส่งสัญญาณ Global Privacy Control เราจะถือว่า “ไม่ยอมรับ” จนกว่าคุณจะเลือกเป็นอย่างอื่น ถ้าคุณเขียนถึงเรา เราใช้ที่อยู่อีเมลและข้อความเพื่อตอบกลับเท่านั้น']),
 ('จ. บริการที่ส่งไฟล์ของเว็บให้คุณ', ['เมื่อเปิดหน้าเว็บหรือเครื่องมือ เบราว์เซอร์จะดาวน์โหลดไฟล์จากบริการต่อไปนี้ ซึ่งจะได้รับ IP address และรายละเอียดทั่วไปของเบราว์เซอร์ตามนโยบายของแต่ละบริการ โดยไม่มีไฟล์ของคุณอยู่ในคำขอเหล่านี้', [
   '<strong>GitHub Pages</strong> (GitHub, Inc.) เก็บตัวเว็บและฟอนต์ส่วนใหญ่', '<strong>jsDelivr</strong> ส่งโค้ดโอเพนซอร์สและฟอนต์บางส่วน',
   '<strong>Hugging Face</strong> ส่งโมเดลโอเพนซอร์สสำหรับทำคำบรรยายและลบพื้นหลังรูป เฉพาะเมื่อคุณใช้เครื่องมือเหล่านั้น', '<strong>tessdata.projectnaptha.com</strong> ส่งข้อมูลภาษา เฉพาะเมื่อคุณใช้การอ่านข้อความจากภาพ (OCR)']]),
 ('ฉ. สิทธิของคุณและการส่งข้อมูลไปต่างประเทศ', ['ฐานทางกฎหมายสำหรับสถิติและโฆษณาของ Google คือความยินยอมของคุณ ซึ่งถอนได้ทุกเมื่อโดยยังใช้เครื่องมือได้ครบ Google อาจประมวลผลข้อมูลนี้ในสหรัฐอเมริกาและประเทศอื่น ตามกฎหมายที่ใช้กับคุณ เช่น พ.ร.บ. คุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562 (PDPA) คุณอาจมีสิทธิขอเข้าถึง ขอสำเนา ขอแก้ไข ขอลบ คัดค้าน และร้องเรียนต่อหน่วยงานคุ้มครองข้อมูลส่วนบุคคล หากต้องการใช้สิทธิ โปรดติดต่อเรา เนื่องจากเราไม่มีระบบสมาชิก เราอาจไม่สามารถบอกได้ว่าสถิติใดเป็นของคุณ การลบคุกกี้จะตัดความเชื่อมโยงกับเบราว์เซอร์ของคุณ']),
 ('ช. เด็กและเยาวชน', ['เว็บนี้มีไว้สำหรับผู้ใช้ทั่วไป ไม่ได้มุ่งไปที่เด็ก และเราไม่เก็บข้อมูลส่วนบุคคลของเด็กโดยรู้อยู่แล้ว เด็กควรถามผู้ปกครองก่อนยอมรับคุกกี้']),
 ('ซ. การเปลี่ยนแปลงนโยบาย', ['ถ้าวิธีการของเราเปลี่ยน เราจะแก้ไขหน้านี้และวันที่มีผลด้านบน ถ้าต้องการใช้คุกกี้เพื่อจุดประสงค์ใหม่ เราจะถามคุณอีกครั้งก่อน']),
 ('ฌ. ติดต่อ', [f'ส่งคำถามเกี่ยวกับนโยบายนี้หรือขอใช้สิทธิได้ทาง{A("../../contact/", "หน้าติดต่อ")} หากข้อความภาษาไทยและ{A("../../privacy-policy/", "ภาษาอังกฤษ")}ต่างกัน โปรดแจ้งให้เราทราบเพื่อแก้ไข']),
]
P = 'text-slate-600 leading-relaxed'
def part(x): return f'<ul class="mt-3 space-y-2 {P} list-disc pl-5">' + ''.join(f'<li>{i}</li>' for i in x) + '</ul>' if isinstance(x, list) else f'<p class="mt-4 {P}">{x}</p>'
article = '\n'.join(f'<h2 class="text-2xl font-bold{" mt-10" if n else ""}">{h}</h2>\n' + '\n'.join(map(part, ps)) for n, (h, ps) in enumerate(body))
page = f'''<!DOCTYPE html>
<html lang="th">
<head>
{consent}  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="object-src 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{T}</title>
  <meta name="description" content="{D}" />
  <meta name="robots" content="index, follow" />
  <link rel="canonical" href="https://upmypdf.com/th/privacy-policy/" />
  <link rel="alternate" hreflang="en" href="https://upmypdf.com/privacy-policy/" />
  <link rel="alternate" hreflang="th" href="https://upmypdf.com/th/privacy-policy/" />
  <meta property="og:type" content="website" /><meta property="og:title" content="{T}" /><meta property="og:description" content="{D}" />
  <meta property="og:url" content="https://upmypdf.com/th/privacy-policy/" /><meta property="og:image" content="https://upmypdf.com/og-image.png" />
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon.png" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <link rel="manifest" href="/manifest.webmanifest" />
  <meta name="theme-color" content="#1F5FBF" />
  <link rel="stylesheet" href="/{css}" />
  <style>.lang-switch summary{{list-style:none}}.lang-switch summary::-webkit-details-marker{{display:none}}</style>
</head>
<body class="bg-slate-50 text-slate-900 font-sans antialiased">
  {header}
  <main class="max-w-3xl mx-auto px-5 py-12">
    <h1 class="text-3xl md:text-4xl font-extrabold tracking-tight">นโยบายความเป็นส่วนตัว</h1>
    <p class="mt-2 text-sm text-slate-500">มีผลตั้งแต่ 25 ธันวาคม 2569 · ใช้กับทุกหน้าใน upmypdf.com</p>
    <div class="mt-6 bg-emerald-50 border border-emerald-200 rounded-2xl p-5 text-emerald-900">
      <p class="font-bold">สรุปสั้น ๆ</p>
      <p class="mt-1.5 text-sm leading-relaxed">ไฟล์ของคุณเปิดและแก้ไขในเครื่องของคุณ ไม่ถูกอัปโหลดให้เราหรือใคร บางเครื่องมือเก็บไฟล์ล่าสุดและการตั้งค่าไว้<strong>ในเบราว์เซอร์ของคุณเอง</strong> ซึ่งคุณดูและลบได้ สถิติและโฆษณาของ Google ทำงานเมื่อคุณยอมรับเท่านั้น และเปลี่ยนใจได้ทุกเมื่อ</p>
      <p class="mt-3 text-sm"><button type="button" data-cookie-settings class="btn bg-white border border-emerald-600 text-emerald-800 font-semibold rounded-xl px-4 py-2">เปลี่ยนตัวเลือกคุกกี้</button></p>
    </div>
    <article class="mt-8 bg-white rounded-2xl border border-slate-200 shadow-sm p-6 md:p-8">
{article}
    </article>
  </main>
  {footer}'''
os.makedirs('th/privacy-policy', exist_ok=True); open('th/privacy-policy/index.html', 'w', encoding='utf8', newline='\n').write(page); print('th/privacy-policy written')
