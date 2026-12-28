"""The pages one level below a tool (compress-pdf/under-2mb/ and so on): each keeps only its own tool,
is linked from the tool's page and links back. Safe to run again. Run from the repo root:  python -X utf8 tools/subpages.py"""
import glob, json, os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
import build_home as B
from th_pages import panel

# short name (breadcrumb), link text, one line under the link
P = {
 'compress-pdf/for-email': ('For email', 'Compress a PDF for email', 'Small enough to attach to a message'),
 'compress-pdf/under-10mb': ('Under 10 MB', 'Compress a PDF to under 10 MB', 'For upload forms and mail limits'),
 'compress-pdf/under-5mb': ('Under 5 MB', 'Compress a PDF to under 5 MB', 'For upload forms with a 5 MB limit'),
 'compress-pdf/under-3mb': ('Under 3 MB', 'Compress a PDF to under 3 MB', 'For upload forms with a 3 MB limit'),
 'compress-pdf/under-2mb': ('Under 2 MB', 'Compress a PDF to under 2 MB', 'For job and government sites'),
 'compress-pdf/under-1mb': ('Under 1 MB', 'Compress a PDF to under 1 MB', 'For strict upload limits'),
 'compress-pdf/under-300kb': ('Under 300 KB', 'Compress a PDF to under 300 KB', 'For very small upload limits'),
 'excel-to-pdf/csv-to-pdf': ('CSV to PDF', 'Convert a CSV file to PDF', 'Separators, Thai text and wide tables'),
 'grayscale-pdf/print-in-black-and-white': ('Print in black and white', 'Make a PDF black and white for printing', 'Save colour ink'),
 'jpg-to-pdf/combine-images-to-pdf': ('Combine images', 'Combine several images into one PDF', 'Photos and scans in one file'),
 'merge-pdf/combine-multiple-pdfs': ('Several PDFs', 'Combine several PDF files into one', 'Three or more files at once'),
 'merge-pdf/merge-for-printing': ('For printing', 'Merge PDFs into one file for printing', 'One print job instead of many'),
 'merge-pdf/merge-two-pdfs': ('Two PDFs', 'Merge two PDFs into one', 'Put one file after another'),
 'ocr-pdf/extract-text-locally': ('Text from scans', 'Extract text from a scanned PDF', 'Read on your own device'),
 'ocr-pdf/scanned-to-text': ('Scanned to text', 'Turn a scanned PDF into editable text', 'Copy or save the words'),
 'ocr-pdf/thai-ocr': ('Thai OCR', 'Extract Thai text from a scanned PDF', 'Thai and English pages'),
 'pdf-to-excel/bank-statement-to-excel': ('Bank statements', 'Convert a bank statement PDF to Excel', 'Rows into a spreadsheet'),
 'pdf-to-jpg/high-quality': ('High quality', 'Convert PDF to JPG in high quality', 'Sharp page images'),
 'pdf-to-png/high-resolution': ('High resolution', 'Convert PDF to high-resolution PNG', 'Crisp text and line art'),
 'pdf-to-powerpoint/convert-pdf-to-slides': ('PDF to slides', 'Turn a PDF into presentation slides', 'One slide per page'),
 'pdf-to-word/edit-pdf-in-word': ('Edit in Word', 'Convert a PDF to Word to edit it', 'Get the words into a .docx'),
 'protect-pdf/password-protect-pdf': ('Add a password', 'Password-protect a PDF', 'Only people you trust can open it'),
 'redact-pdf/black-out-text': ('Black out text', 'Black out text in a PDF permanently', 'Removed, not just covered'),
 'rotate-pdf/rotate-and-save': ('Rotate and save', 'Rotate a PDF and save it that way', 'Fix sideways pages for good'),
 'sign-pdf/sign-contract-online': ('Sign a contract', 'Sign a contract without printing', 'Draw, type or upload a signature'),
 'sign-pdf/sign-on-phone': ('Sign on a phone', 'Sign a PDF on your phone', 'Draw with your finger'),
 'split-pdf/extract-pages': ('Extract pages', 'Extract pages from a PDF', 'Keep only the pages you need'),
 'unlock-pdf/remove-password': ('Remove a password', 'Remove a password you know from a PDF', 'For your own documents'),
 'watermark-pdf/add-logo': ('Text watermark', 'Add a watermark to a PDF', 'Mark drafts and confidential copies'),
}
MARK = re.compile(r'\s*<!-- subpages:start -->.*?<!-- subpages:end -->', re.S)


def links(title, items):
    a = ''.join(f'<li><a href="/{d}/" class="block h-full border border-slate-200 rounded-xl px-4 py-2.5 bg-white hover:bg-slate-100"><span class="block font-medium text-slate-700">{B.e(n)}</span><span class="block text-sm text-slate-500">{B.e(s)}</span></a></li>' for d, n, s in items)
    return f'\n          <!-- subpages:start -->\n          <section class="mt-8"><h2 class="text-2xl font-bold">{B.e(title)}</h2><ul class="mt-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{a}</ul></section>\n          <!-- subpages:end -->'


def place(s, block, path):
    """Last thing in the main column, just above the sidebar."""
    s = MARK.sub('', s)
    side = s.index('<aside', s.index('<main'))
    end = s.rfind('</section>', 0, side)
    assert end > 0, path
    return s[:end].rstrip() + block + '\n        ' + s[end:]


def lean(s, path):
    keep = re.search(r'data-default-tool="([^"]*)', s)[1]
    for k in re.findall(r'<div id="panel-([a-z0-9]+)"', s):
        if k == keep: continue
        p = panel(s, k); i = s.index(p)
        head = re.search(r'(?:[ \t]*<!--(?:(?!-->).)*-->\s*)?[ \t]*$', s[:i], re.S)
        s = s[:head.start()] + s[i + len(p):].lstrip('\r\n')
    assert re.findall(r'<div id="panel-([a-z0-9]+)"', s) == [keep], path
    return s


def crumbs(s, parent, pname, name):
    nav = f'<nav class="text-sm text-slate-500 mb-4" aria-label="Breadcrumb">\n        <a href="/" class="hover:text-slate-900">Home</a> <span class="mx-1">&rsaquo;</span>\n        <a href="/{parent}/" class="hover:text-slate-900">{B.e(pname)}</a> <span class="mx-1">&rsaquo;</span>\n        <span class="text-slate-900 font-medium">{B.e(name)}</span>\n      </nav>'
    s, n = re.subn(r'<nav[^>]*aria-label="Breadcrumb"[^>]*>.*?</nav>', lambda m: nav, s, count=1, flags=re.S)
    assert n == 1, parent
    trail = {'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': i + 1, 'name': t, 'item': 'https://upmypdf.com/' + u} for i, (t, u) in enumerate((('upmypdf', ''), (pname, parent + '/'), (name, f'{parent}/{path_tail(s)}/')))]}
    return re.sub(r'<script type="application/ld\+json">(?:(?!</script>).)*?"BreadcrumbList".*?</script>', lambda m: '<script type="application/ld+json">\n  ' + json.dumps(trail, ensure_ascii=False) + '\n  </script>', s, count=1, flags=re.S)


def path_tail(s):
    return re.search(r'rel="canonical" href="https://upmypdf\.com/[^/]+/([^/]+)/"', s)[1]


def build():
    found = {os.path.dirname(f).replace('\\', '/') for f in glob.glob('*/*/index.html') if f.replace('\\', '/').split('/')[0] in B.BY}
    assert found == set(P), (found ^ set(P))
    for parent in sorted({d.split('/')[0] for d in P}):
        pname = B.BY[parent]['en']['name']; kids = [d for d in P if d.startswith(parent + '/')]
        for d in kids:
            f = d + '/index.html'; raw = open(f, encoding='utf8', newline='').read(); s = raw.replace('\r\n', '\n')
            s = crumbs(lean(s, d), parent, pname, P[d][0])
            others = [(parent, pname, 'The main tool page')] + [(x, P[x][1], P[x][2]) for x in kids if x != d]
            B.write(f, place(s, links(f'More about {pname}', others), d))
        f = parent + '/index.html'; s = open(f, encoding='utf8', newline='').read().replace('\r\n', '\n')
        B.write(f, place(s, links(f'{pname}: common jobs', [(d, P[d][1], P[d][2]) for d in kids]), parent))
    print(len(P), 'pages under', len({d.split('/')[0] for d in P}), 'tools')


if __name__ == '__main__':
    build()
