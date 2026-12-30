"""Only the libraries a page needs. Run last, after the page generators (they copy each other's scripts).
mammoth (reads Word files) is fetched by Word to PDF when it is used. fontkit (writes text into a PDF) is loaded up front only
where a tool may need it at once; on the pages in LIGHT the app fetches it if text ever has to be written."""
import glob, re
FONT = '/assets/vendor/npm/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js'
LIGHT = set('''compress-image compress-image-to-size convert-image resize-image crop-image rotate-image circle-crop-image merge-images heic-to-jpg image-to-text
remove-image-background image-color-palette favicon-generator watermark-image jpg-to-pdf png-to-pdf webp-to-pdf bmp-to-pdf gif-to-pdf tiff-to-pdf
merge-pdf split-pdf rotate-pdf delete-pages-pdf organize-pdf compress-pdf compress-pdf-to-size unlock-pdf protect-pdf pdf-to-jpg pdf-to-png pdf-to-webp extract-images-pdf
reverse-pdf-pages duplicate-pdf-pages interleave-pdf divide-pdf-pages resize-pdf grayscale-pdf invert-pdf-colors flip-mirror-pdf crop-pdf n-up-pdf zip-pdf-files
remove-pdf-metadata remove-blank-pages pdf-tools photo-tools'''.split())
n = 0
for p in [p.replace('\\', '/') for p in glob.glob('**/index.html', recursive=True)]:
    if p.split('/')[0] in ('es', 'id', 'pt', 'vi', 'node_modules', 'scratch'): continue
    s = raw = open(p, encoding='utf8', newline='').read(); parts = [x for x in p.split('/')[:-1] if x != 'th']; slug = parts[0] if parts else ''
    s = re.sub(r'[ \t]*<script[^>]*mammoth\.browser\.min\.js"[^>]*></script>\r?\n?', '', s)
    if 'app.js?v=' in s:
        has = FONT in s
        if slug == '' or slug in LIGHT: s = re.sub(r'[ \t]*<script[^>]*fontkit\.umd\.min\.js"[^>]*></script>\r?\n?', '', s)
        elif not has and p.startswith("th/") and FONT in open(f"{slug}/index.html", encoding="utf8").read(): s = re.sub(r'(<script defer src="[^"]*app\.js\?v=)', lambda m: f'<script defer src="{FONT}"></script>\n  {m[1]}', s, count=1)
    if s != raw: open(p, 'w', encoding='utf8', newline='').write(s); n += 1
print(n, 'pages made lighter')
