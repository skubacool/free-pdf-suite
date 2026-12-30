"""Puts the shared header links and the current file versions on every tool page listed in catalog.json.
Run after build_home.py (it also rebuilds the home pages). Pages about the site itself are changed by hand."""
import glob, os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
import build_home as B
EXTRA = ['studio', 'my-data', 'pdf-workspace', 'free-adobe-acrobat-alternative', 'free-ilovepdf-alternative', 'free-smallpdf-alternative']
FILES = {'app[.]js': B.V['app'], 'tailwind[.]css': B.V['tailwind'], 'apps[.]css': 5}
# Built tools in assets/js: raise the number here whenever the built file changes, so browsers fetch the new one.
STUDIO = {'audio': 4, 'brandkit': 3, 'design': 4, 'everyday-files': 3, 'everyday': 3, 'forms': 1, 'hub': 2, 'imgopt': 4, 'mydata': 6, 'photodev': 4, 'photostudio': 5, 'recorder': 3, 'subtitles': 4, 'vector': 4, 'video': 4}
FILES.update({f'/assets/js/{n}[.]js': v for n, v in STUDIO.items()})
SUB = [os.path.dirname(p).replace('\\', '/') for t in B.CAT for p in glob.glob(t['slug'] + '/*/index.html')]  # e.g. compress-pdf/under-2mb
changed, no_nav = 0, []
for d in dict.fromkeys([t['slug'] for t in B.CAT] + EXTRA + SUB):
    for l, p in (('en', f'{d}/index.html'), ('th', f'th/{d}/index.html')):
        if not os.path.exists(p): continue
        raw = open(p, encoding='utf8', newline='').read()
        here = next((B.AREA_OF[t['group']] for t in B.CAT if t['slug'] == d.split('/')[0]), '')
        s, k = re.subn(r'<nav class="(?:hidden md:flex|tb-nav)[^>]*>.*?</nav>', lambda m: B.nav(l, here), raw, count=1, flags=re.S)
        if not k: no_nav.append(p)
        for f, v in FILES.items(): s = re.sub(rf'({f})\?v=\d+', lambda m: f'{m[1]}?v={v}', s)
        if l == 'th': s = re.sub(r'href="(?:\.\./)+privacy-policy/"', 'href="/th/privacy-policy/"', s)
        if s != raw: open(p, 'w', encoding='utf8', newline='').write(s); changed += 1
print(changed, 'pages changed; without the shared header:', no_nav)
