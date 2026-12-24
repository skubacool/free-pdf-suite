"""Builds the parts of the site that list the tools, from tools/catalog.json (one line per tool):
home pages (EN, TH), one page per group of tools, the search lists, and the icon file.
Run from the repo root:  python -X utf8 tools/build_home.py
To add a tool: add its line to tools/catalog.json (icon = a name from lucide.dev), then run this."""
import html, json, os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
from home_text import AREAS, GROUPS, HOME, POPULAR, WORK, CHIPS
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
V = {'app': 52, 'tailwind': 12, 'home': 1, 'icons': 1}
CAT = json.load(open('tools/catalog.json', encoding='utf8')); BY = {t['slug']: t for t in CAT}
e = lambda s: html.escape(s, quote=True)
read = lambda p: open(p, encoding='utf8', newline='').read().replace('\r\n', '\n')
def write(p, s):
    os.makedirs(os.path.dirname(p) or '.', exist_ok=True); open(p, 'w', encoding='utf8', newline='\n').write(s)
def url(slug, l):
    """The Thai page when there is one, else the English page."""
    return f'/th/{slug}/' if l == 'th' and os.path.exists(f'th/{slug}/index.html') else f'/{slug}/'
ic = lambda n, c='ic': f'<svg class="{c}" aria-hidden="true"><use href="/assets/icons.svg?v={V["icons"]}#{n}"/></svg>'
AREA_OF = {g: a for a, v in AREAS.items() for g in v['groups']}

def key(slug):
    """The name under which this tool's page takes a file from another page."""
    s = read(f'{slug}/index.html'); m = re.search(r'data-default-tool="([^"]+)"', s)
    if slug == 'pdf-editor': return 'pdfeditor'
    return m[1] if m and f'id="file-{m[1]}"' in s else ''

# ---- icons and search lists ----
names = sorted({t['icon'] for t in CAT} | {v['icon'] for v in AREAS.values()} | set('search shield-check upload star image file-text clapperboard audio-lines sheet square-pen brush'.split()))
sym = []
for n in names:
    s = read(f'node_modules/lucide-static/icons/{n}.svg'); inner = re.sub(r'\s*\n\s*', '', re.search(r'<svg[^>]*>(.*)</svg>', s, re.S)[1])
    sym.append(f'<symbol id="{n}" viewBox="0 0 24 24">{inner}</symbol>')
write('assets/icons.svg', '<!-- Icons: Lucide (lucide.dev), ISC licence. --><svg xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ''.join(sym) + '</svg>\n')
for l in ('en', 'th'):
    write(f'assets/tools-{l}.json', json.dumps([{k: v for k, v in {'s': t['slug'], 'n': t[l]['name'], 'd': t[l]['desc'], 'i': t['icon'], 'g': t['group'], 'u': url(t['slug'], l), 'k': key(t['slug'])}.items() if v} for t in CAT], ensure_ascii=False, separators=(',', ':')) + '\n')

# ---- pieces ----
def card(t, l, more=False, cls=''):
    return f'<li class="tc{" more" if more else ""}{cls}" data-slug="{t["slug"]}"><a class="toolcard" href="{url(t["slug"], l)}"><span class="tb-ic g-{t["group"]}">{ic(t["icon"])}</span><span class="tc-t"><b>{e(t[l]["name"])}</b><small>{e(t[l]["desc"])}</small></span></a></li>'
def group(g, l, first=8, h='h2'):
    ts = [t for t in CAT if t['group'] == g]; w = GROUPS[g][l]; lab = {'en': f'Show all {len(ts)}', 'th': f'แสดงทั้งหมด {len(ts)}'}[l]
    btn = f'<button type="button" class="hm-all" aria-expanded="false" data-label="{lab}">{lab}</button>' if len(ts) > first else ''
    return f'<section class="hm-group" data-area="{AREA_OF[g]}" aria-labelledby="g-{g}"><div class="hm-gh"><{h} id="g-{g}">{e(w[0])}</{h}><p>{e(w[1])}</p></div><ul class="hm-grid">' + '\n'.join(card(t, l, i >= first) for i, t in enumerate(ts)) + f'</ul>{btn}</section>'
def faq_html(faq): return ''.join(f'<details class="hm-q"{" open" if i == 0 else ""}><summary>{e(q)}</summary><p>{e(a)}</p></details>' for i, (q, a) in enumerate(faq))
def ld(o): return '<script type="application/ld+json">\n' + json.dumps(o, ensure_ascii=False, indent=1).replace('</', '<\\/') + '\n</script>'
def faq_ld(faq): return {'@type': 'FAQPage', 'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': a}} for q, a in faq]}
ORG = {'@type': 'Organization', '@id': 'https://upmypdf.com/#org', 'name': 'upmypdf', 'url': 'https://upmypdf.com/', 'logo': 'https://upmypdf.com/icon-512.png' if os.path.exists('icon-512.png') else 'https://upmypdf.com/icon-192.png'}

def nav(l, here=''):
    p = '/th' if l == 'th' else ''
    return '<nav class="tb-nav" aria-label="' + ('กลุ่มเครื่องมือ' if l == 'th' else 'Groups of tools') + '">' + ''.join(f'<a href="{p}/{v["slug"]}/"{" aria-current=page" if a == here else ""}>{e(v[l]["nav"])}</a>' for a, v in AREAS.items()) + '</nav>'

def home(l):
    w = HOME[l]; n = len(CAT)
    drop = f'''<label id="hm-drop" class="hm-drop"><input type="file" multiple class="hm-file-in" />{ic('upload')}<span class="hm-drop-t"><b>{w['drop']}</b><small>{w['drop2']}</small></span><span class="hm-btn">{w['choose']}</span></label>
          <div id="hm-acts" class="hm-acts" hidden></div>'''
    work = ''.join(f'<div class="hm-work"><a href="{url(s, l)}"><span class="tb-ic g-{g}">{ic(i)}</span><span class="tc-t"><b>{e(x[l][0])}</b><small>{e(x[l][1])}</small></span></a><label data-handoff="{k}" data-url="{url(s, l)}"><input type="file" accept="{acc}" class="hm-file-in" />{e(x[l][2])}</label></div>' for s, g, i, k, acc, x in WORK)
    areas = f'<div class="hm-tabs" role="group" aria-label="{w["groups"]}"><button type="button" data-area="all" aria-pressed="true">{w["all"]}</button>' + ''.join(f'<button type="button" data-area="{a}" aria-pressed="false">{e(v[l]["nav"])}</button>' for a, v in AREAS.items()) + '</div>'
    return f'''<div id="home-view">
      <section class="hm-hero">
        <h1>{w['h1']}</h1>
        <p class="hm-lead">{w['lead']}</p>
        <div class="hm-search">{ic('search')}<input type="search" id="search-tools" autocomplete="off" enterkeyhint="search" aria-label="{w['ask']}" placeholder="{w['ask']}" /><button type="button" id="search-clear" class="tb-x" aria-label="{w['clear']}" hidden>✕</button></div>
        <p class="hm-chips"><span>{w['try']}</span>{''.join(f'<a href="{url(s, l)}">{e(t)}</a>' for s, t in CHIPS[l])}</p>
        <p id="search-empty" aria-live="polite" hidden></p>
      </section>
      <ul id="search-results" class="hm-grid" hidden></ul>
      <div id="hm-main">
        <section aria-label="{w['drop']}">
          {drop}
        </section>
        <section id="hm-mine" hidden><div class="hm-gh"><h2>{w['mine']}</h2><p>{w['mine2']}</p></div><ul class="hm-grid"></ul></section>
        <section><div class="hm-gh"><h2>{w['pop']}</h2><p>{w['pop2']}</p></div><ul class="hm-grid">{''.join(card(BY[s], l) for s in POPULAR)}</ul></section>
        <section><div class="hm-gh"><h2>{w['work']}</h2><p>{w['work2']}</p></div><div class="hm-works">{work}</div></section>
        {areas}
        <div class="hm-groups">
        {chr(10).join(group(g, l) for v in AREAS.values() for g in v['groups'])}
        </div>
      </div>

      <!-- ADVERTISEMENT SLOT -->
      <div class="pb-10">
        <div id="ad-home" class="ad-box rounded-xl h-[100px]" aria-label="Advertisement"></div>
      </div>
    </div>
'''

def shell(l): return read('index.html' if l == 'en' else 'th/index.html')
def set_tag(s, pat, new):
    s, k = re.subn(pat, lambda m: new, s, count=1, flags=re.S); assert k, pat; return s
def head(s, l, title, desc, path, graph):
    s = set_tag(s, r'<title>.*?</title>', f'<title>{e(title)}</title>'); s = set_tag(s, r'<meta name="description" content="[^"]*" ?/>', f'<meta name="description" content="{e(desc)}" />')
    for k, v in (('og:title', title), ('og:description', desc)): s = set_tag(s, rf'<meta property="{k}" content="[^"]*" ?/>', f'<meta property="{k}" content="{e(v)}" />')
    for k, v in (('twitter:title', title), ('twitter:description', desc)): s = re.sub(rf'<meta name="{k}" content="[^"]*" ?/>', lambda m: f'<meta name="{k}" content="{e(v)}" />', s)
    s = re.sub(r'\s*<meta name="keywords"[^>]*>', '', s); i, body = s.index('</head>'), None
    h = re.sub(r'\s*(<!-- Structured data[^>]*-->)?\s*<script type="application/ld\+json">.*?</script>', '', s[:i], flags=re.S); s = h.rstrip() + '\n  ' + ld({'@context': 'https://schema.org', '@graph': graph}) + '\n' + s[i:]
    return s
def base(s, l, here=''):
    """What the home pages and the group pages share."""
    s = re.sub(r'app\.js\?v=\d+', f'app.js?v={V["app"]}', s); s = re.sub(r'tailwind\.css\?v=\d+', f'tailwind.css?v={V["tailwind"]}', s)
    if '/assets/home.css' not in s: s = re.sub(r'(<link rel="stylesheet" href="[^"]*tailwind\.css[^>]*>)', rf'\1\n  <link rel="stylesheet" href="/assets/home.css?v={V["home"]}" />', s, count=1)
    return re.sub(r'<nav class="(?:hidden md:flex|tb-nav)[^>]*>.*?</nav>', lambda m: nav(l, here), s, count=1, flags=re.S)

def no_panels(s):
    """The home page once held every tool, hidden. Each tool has its own page now; old /#merge links are sent there by src/home.js."""
    i = s.index('<div id="tool-view"'); n = 0
    for m in re.finditer(r'<div\b|</div>', s[i:]):
        n += 1 if m[0] == '<div' else -1
        if n == 0: return s[:i] + '<div id="tool-view" class="hidden"></div>' + s[i + m.end():]

for l in ('en', 'th'):
    w = HOME[l]; p = 'index.html' if l == 'en' else 'th/index.html'; u = 'https://upmypdf.com/' + ('th/' if l == 'th' else ''); s = base(shell(l), l)
    s = re.sub(r'<div id="home-view">.*?(?=\n    (?:<!-- =+ TOOL VIEW|<div id=\"tool-view\"))', lambda m: home(l), s, flags=re.S)
    s = no_panels(s); s = head(s, l, w['title'], w['desc'], '', [ORG, {'@type': 'WebSite', '@id': u + '#site', 'name': 'upmypdf', 'url': u, 'inLanguage': l, 'publisher': {'@id': ORG['@id']}}, {'@type': 'WebApplication', 'name': 'upmypdf', 'url': u, 'inLanguage': l, 'applicationCategory': 'UtilitiesApplication', 'operatingSystem': 'Any', 'browserRequirements': 'A current web browser', 'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'THB'}, 'description': w['desc'], 'featureList': [t[l]['name'] for t in CAT]}, faq_ld(w['faq'])])
    s = re.sub(r'<section id="faq".*?</section>', lambda m: f'<section id="faq" class="hm-faq"><div><h2>{w["faqh"]}</h2>{faq_html(w["faq"])}</div></section>', s, flags=re.S); write(p, s)

# ---- one page per group ----
SM = read('sitemap.xml'); EDIT = {}
for a, v in AREAS.items():
    for l in ('en', 'th'):
        w = v[l]; pre = 'th/' if l == 'th' else ''; u = f'https://upmypdf.com/{pre}{v["slug"]}/'; ts = [t for g in v['groups'] for t in CAT if t['group'] == g]; many = len(v['groups']) > 1
        s = read(f'{pre}bmi-calculator/index.html').replace('/bmi-calculator/', f'/{v["slug"]}/').replace(' data-default-tool="everyday"', '')
        s = re.sub(r'\s*<script defer src="/assets/js/everyday\.js[^>]*></script>', '', base(s, l, a)); up = '../../' if l == 'th' else '../'; home_n = 'หน้าแรก' if l == 'th' else 'Home'
        body = f'''<main class="max-w-6xl mx-auto px-5">
    <div class="hm-hub">
      <nav class="text-sm text-slate-500 mb-4" aria-label="Breadcrumb"><a href="/{pre}" class="hover:text-slate-900">{home_n}</a> <span class="mx-1">&rsaquo;</span> <span class="text-slate-900 font-medium">{e(w['h1'])}</span></nav>
      <h1>{e(w['h1'])}</h1>
      <p class="hm-lead">{e(w['lead'])}</p>
      {chr(10).join(group(g, l, 999) for g in v['groups']) if many else '<ul class="hm-grid">' + chr(10).join(card(t, l) for t in ts) + '</ul>'}
      <div class="ad-box ad-frame-inline rounded-xl mt-5" aria-label="Advertisement"></div>
      <section class="hm-faq in"><h2>{HOME[l]['faqh']}</h2>{faq_html(w['faq'])}</section>
    </div>
  </main>'''
        s = re.sub(r'<main .*?</main>', lambda m: body, s, flags=re.S)
        s = head(s, l, w['title'], w['desc'], '', [ORG, {'@type': 'CollectionPage', 'name': w['h1'], 'url': u, 'inLanguage': l, 'description': w['desc'], 'isPartOf': {'@id': 'https://upmypdf.com/' + pre + '#site'}, 'mainEntity': {'@type': 'ItemList', 'numberOfItems': len(ts), 'itemListElement': [{'@type': 'ListItem', 'position': i + 1, 'name': t[l]['name'], 'url': 'https://upmypdf.com' + url(t['slug'], l)} for i, t in enumerate(ts)]}}, {'@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': 1, 'name': home_n, 'item': 'https://upmypdf.com/' + pre}, {'@type': 'ListItem', 'position': 2, 'name': w['h1'], 'item': u}]}, faq_ld(w['faq'])])
        write(f'{pre}{v["slug"]}/index.html', s)
        if f'<loc>{u}</loc>' not in SM: SM = SM.replace('</urlset>', f'  <url><loc>{u}</loc></url>\n</urlset>')
write('sitemap.xml', SM)

# ---- a plain list of the site for AI assistants ----
L = ['# upmypdf', '', '> ' + HOME['en']['desc'], '', 'Every tool runs in the visitor\'s browser. Files are not uploaded. All tools are free, without sign-up, watermark or daily limit. The site is in English and Thai (add /th/ after the domain).', '']
for v in AREAS.values():
    L += [f'## {v["en"]["h1"]}', '', v['en']['lead'], ''] + [f'- [{t["en"]["name"]}](https://upmypdf.com/{t["slug"]}/): {t["en"]["desc"]}' for g in v['groups'] for t in CAT if t['group'] == g] + ['']
L += ['## Questions', ''] + [x for f in [HOME['en']['faq']] + [v['en']['faq'] for v in AREAS.values()] for q, a in f for x in (f'**{q}** {a}', '')]
L += ['## About', '', '- [About](https://upmypdf.com/about/)', '- [Privacy policy](https://upmypdf.com/privacy-policy/)', '- [What is kept on your device](https://upmypdf.com/my-data/)', '']
write('llms.txt', '\n'.join(L))
# ---- shown when there is no connection ----
LIGHT = re.findall(r"'([a-z0-9-]+)'", re.search(r'const LIGHT = \[(.*?)\]', read('sw.js'), re.S)[1])
write('offline.html', f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><meta name="robots" content="noindex" /><title>No connection - upmypdf</title>
<link rel="icon" type="image/png" sizes="32x32" href="/favicon.png" /><link rel="stylesheet" href="/tailwind.css?v={V['tailwind']}" /><link rel="stylesheet" href="/assets/home.css?v={V['home']}" /></head>
<body class="bg-slate-50 text-slate-900 font-sans antialiased"><main class="max-w-6xl mx-auto px-5"><div class="hm-hub">
<h1>No connection</h1><p class="hm-lead">This page is not kept on your device yet. These tools work without internet:</p><ul class="hm-grid">{''.join(card(BY[s], 'en') for s in LIGHT)}</ul>
<div lang="th" style="margin-top:3rem"><h2 class="text-2xl font-bold">ไม่มีการเชื่อมต่อ</h2><p class="hm-lead">หน้านี้ยังไม่ได้เก็บไว้ในเครื่อง เครื่องมือเหล่านี้ใช้ได้โดยไม่ต้องมีอินเทอร์เน็ต</p><ul class="hm-grid">{''.join(card(BY[s], 'th') for s in LIGHT)}</ul></div>
</div></main></body></html>
''')
print(len(CAT), 'tools', len(names), 'icons')
