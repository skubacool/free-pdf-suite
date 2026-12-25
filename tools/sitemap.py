"""Rewrites sitemap.xml from the pages that exist, with each page's language versions. Untracked languages are left out."""
import glob, os, re, subprocess
B = 'https://upmypdf.com/'; old = open('sitemap.xml', encoding='utf8').read(); known = set(re.findall(r'<loc>([^<]+)</loc>', old)) | {B + 'th/privacy-policy/'}
pages = {'': 'index.html', 'th/': 'th/index.html'}
for p in glob.glob('*/index.html') + glob.glob('th/*/index.html') + glob.glob('*/*/index.html'):
    d = os.path.dirname(p).replace('\\', '/') + '/'
    if d.split('/')[0] in ('es', 'id', 'pt', 'vi', 'tests', 'scratch', 'dist', 'node_modules', 'assets', 'src', 'tools', 'fonts') or d == 'th/': continue
    pages[d] = p
SKIP = {'terms', 'privacy-policy', 'contact', 'about'}
def ok(d, p): return True if d.strip('/').split('/')[-1] in SKIP and B + d in known else (d.strip('/').split('/')[-1] not in SKIP and 'noindex' not in open(p, encoding='utf8').read(12000))
keep = {d for d, p in pages.items() if ok(d, p)}
out = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">']
for d in sorted(keep, key=lambda d: (d not in ('', 'th/'), d)):
    en = d[3:] if d.startswith('th/') else d; both = en in keep and 'th/' + en in keep
    alt = ''.join(f'<xhtml:link rel="alternate" hreflang="{l}" href="{B}{u}" />' for l, u in (('en', en), ('th', 'th/' + en), ('x-default', en))) if both else ''
    out.append(f'  <url><loc>{B}{d}</loc>{alt}</url>')
open('sitemap.xml', 'w', encoding='utf8', newline='\n').write('\n'.join(out + ['</urlset>', '']))
new = {B + d for d in keep}; print(len(keep), 'pages; dropped:', sorted(known - new), 'added:', len(new - known))
