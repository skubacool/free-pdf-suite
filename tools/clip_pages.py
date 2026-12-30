"""Puts the how-to clips (assets/clips, made by make_clips.py) on their tool pages. Run after the page generators; running it twice changes nothing."""
import html, json, os, re, sys
sys.path.insert(0, os.path.dirname(__file__)); import build_home as B
DATE = '2026-12-30'; VER = 1  # raise VER when the clips are recorded again
info = json.load(open('assets/clips/clips.json')); n = 0
for name, sec in info.items():
    slug, l = name.rsplit('-', 1); t = B.BY[slug][l]; p = f"{'th/' if l == 'th' else ''}{slug}/index.html"; raw = open(p, encoding='utf8', newline='').read(); nl = '\r\n' if '\r\n' in raw else '\n'
    s = re.sub(r'<!-- clip -->.*?<!-- /clip -->\r?\n?[ \t]*', '', raw, flags=re.S); th = l == 'th'; q = round(sec); title = f'วิธีใช้ {t["name"]}' if th else f'How to use {t["name"]}'; head = f'ดูวิธีใช้ใน {q} วินาที' if th else f'See how in {q} seconds'
    ld = {'@context': 'https://schema.org', '@type': 'VideoObject', 'name': title, 'description': t['desc'], 'thumbnailUrl': f'https://upmypdf.com/assets/clips/{name}.webp', 'uploadDate': DATE + 'T00:00:00+07:00', 'duration': f'PT{q}S', 'contentUrl': f'https://upmypdf.com/assets/clips/{name}.mp4', 'inLanguage': l}
    b = f'''<!-- clip --><section class="mt-10"><h2 class="text-2xl font-bold">{head}</h2>
          <video class="mt-4 w-full rounded-xl border border-slate-200" style="max-width:720px;aspect-ratio:8/5;background:#EEF2F7" controls muted playsinline preload="none" width="960" height="600" poster="/assets/clips/{name}.webp?v={VER}" aria-label="{html.escape(title)}"><source src="/assets/clips/{name}.mp4?v={VER}" type="video/mp4" /></video></section>
          <script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script><!-- /clip -->
          '''.replace('\n', nl)
    s, k = re.subn(r'<article\b', lambda m: b + m[0], s, count=1); assert k, p
    if s != raw: open(p, 'w', encoding='utf8', newline='').write(s); n += 1
print(n, 'pages with a clip changed')
