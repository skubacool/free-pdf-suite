"""Every tool page and group page: links lead somewhere, one heading, own title and description, right address and versions."""
import glob, json, os, re, sys
os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
read = lambda p: open(p, encoding='utf8').read()
cat = [t['slug'] for t in json.load(open('tools/catalog.json', encoding='utf8'))]
hubs = ['pdf-tools', 'photo-tools', 'money-tools', 'office-tools', 'everyday-tools', 'video-design-tools']
dirs = ['', 'th/'] + [d + '/' for s in cat + hubs for d in (s, 'th/' + s) if os.path.exists(d + '/index.html')] + [os.path.dirname(p).replace('\\', '/') + '/' for s in cat for p in glob.glob(s + '/*/index.html')]
fault, titles, descs = [], {}, {}; app = re.search(r'app\.js\?v=(\d+)', read('index.html'))[1]; css = re.search(r'tailwind\.css\?v=(\d+)', read('index.html'))[1]
sm = set(re.findall(r'<loc>https://upmypdf\.com/([^<]*)</loc>', read('sitemap.xml')))
for d in dict.fromkeys(dirs):
    s = read(d + 'index.html'); titles.setdefault(re.search(r'<title>(.*?)</title>', s, re.S)[1], []).append(d)
    m = re.search(r'name="description" content="([^"]*)', s); descs.setdefault(m and m[1], []).append(d)
    c = re.search(r'rel="canonical" href="([^"]*)', s)
    if not c or c[1] != 'https://upmypdf.com/' + d: fault.append((d, 'address', c and c[1]))
    s = re.sub(r'<textarea.*?</textarea>', '', s, flags=re.S)
    if len(re.findall(r'<h1\b', s)) != 1: fault.append((d, 'main headings', len(re.findall(r'<h1\b', s))))
    for n, v in (('app', app), ('tailwind', css)):
        for x in re.findall(n + r'\.(?:js|css)\?v=(\d+)', s):
            if x != v: fault.append((d, n, x))
    if d not in sm: fault.append((d, 'not in the sitemap'))
    for x in re.findall(r'<script type="application/ld\+json">(.*?)</script>', s, re.S):
        try: json.loads(x)
        except ValueError as e: fault.append((d, 'structured data', str(e)))
    for h in set(re.findall(r'(?:href|src)="([^"#?]+)[^"]*"', re.sub(r'<script(?![^>]*\bsrc=)[^>]*>.*?</script>', '', s, flags=re.S))):
        if re.match(r'https?:|mailto:|data:|tel:|blob:|//', h) or '${' in h: continue
        p = os.path.normpath((h[1:] if h.startswith('/') else os.path.join(d, h)) or '.'); p = os.path.join(p, 'index.html') if os.path.isdir(p) else p
        if not os.path.exists(p): fault.append((d, 'broken link', h))
for what, m in (('same title', titles), ('same description', descs)): fault += [(what, v) for v in m.values() if len(v) > 1]
print(len(set(dirs)), 'pages checked'); [print('  FAIL', f) for f in fault[:40]]; print(len(fault), 'faults' if fault else 'faults: ALL OK'); sys.exit(1 if fault else 0)
