"""Cookies only after a yes: before an answer, and after a no, nothing goes to Google and no cookie is set.
Google's hosts are blocked here too, so a yes is proved by the attempts, not by real visits."""
import json, os, sys, time
from urllib.parse import urlparse
from helpers import BASE, OUT, LIVE_ADS, browser, check, finish, js_errors, sample_pdf, wait_for

LIVE = BASE.startswith('https'); MOBILE = {'mobile': 'iPhone 13'}


def google(page):
    hits = []
    page.on('request', lambda r: hits.append(r.url) if (urlparse(r.url).hostname or '').endswith(LIVE_ADS) else None)
    return hits


def go(page, u):
    page.goto(BASE + u, wait_until='load'); page.wait_for_timeout(700)


def cookies(ctx):
    return sorted(c['name'] for c in ctx.cookies())


for th in (False, True):
    p = 'th/' if th else ''
    for name, kw in (('desk', {}), ('phone', MOBILE)):
        if kw and os.environ.get('UPMYPDF_ENGINE') == 'firefox': continue  # Playwright has no phone mode for Firefox
        with browser(answer=False, **kw) as ctx:
            page = ctx.new_page(); errs = js_errors(page); hits = google(page); go(page, p)
            tag = f"{'TH' if th else 'EN'} {name}"
            check(page.locator('#ck').count() == 1 and not hits and not cookies(ctx), f'{tag}: asked first; nothing sent and no cookies before the answer')
            a, b = page.locator('#ck .n').bounding_box(), page.locator('#ck .y').bounding_box()
            same = page.evaluate("()=>{const f=s=>{const c=getComputedStyle(document.querySelector(s));return c.backgroundColor+c.color+c.fontSize};return f('#ck .n')===f('#ck .y')}")
            check(abs(a['width'] - b['width']) < 30 and abs(a['height'] - b['height']) < 2 and same, f'{tag}: No and Yes look the same')
            v = page.viewport_size; k = page.locator('#ck').bounding_box()
            check(k['x'] >= 0 and k['x'] + k['width'] <= v['width'] and k['y'] >= 0 and k['height'] < v['height'] * .6, f"{tag}: the box fits the screen ({k['height']:.0f} of {v['height']})")
            page.screenshot(path=f"{OUT}/consent-{'th' if th else 'en'}-{name}.png")
            page.click('#ck .n'); go(page, p + 'compress-pdf/')
            check(page.locator('#ck').count() == 0 and not hits and not cookies(ctx), f'{tag}: after No, not asked again, nothing sent, no cookies')
            page.locator('footer [data-cookie-settings]').click(); check(page.locator('#ck input').count() == 2 and page.locator('#ck [data-o]').is_visible(), f'{tag}: the footer link opens the choices')
            page.click('#ck .y'); wait = time.time() + 5
            while time.time() < wait and not (any('gtag/js' in h for h in hits) and any('adsbygoogle.js' in h for h in hits)): page.wait_for_timeout(100)
            check(any('gtag/js' in h for h in hits) and any('adsbygoogle.js' in h for h in hits), f'{tag}: after Yes, statistics and ads load')
            check(page.evaluate('window.adsbygoogle.requestNonPersonalizedAds') == 1, f'{tag}: ads are asked for without personalisation')
            ctx.add_cookies([{'name': '_ga', 'value': 'x', 'url': BASE}, {'name': '_ga_TEST', 'value': 'x', 'url': BASE}])
            page.locator('footer [data-cookie-settings]').click(); page.click('#ck .n'); page.wait_for_load_state('load'); page.wait_for_timeout(500); hits.clear(); go(page, p)
            check(not cookies(ctx) and not hits and page.evaluate('typeof window.gtag') == 'undefined', f'{tag}: changed to No: cookies deleted and nothing sent')
            check(not errs, f'{tag}: no script errors {errs[:2]}')

with browser(answer=False) as ctx:
    page = ctx.new_page(); hits = google(page); go(page, 'pdf-editor/')
    page.click('#ck .p'); page.check('#ck [data-s]'); page.click('#ck .p'); page.wait_for_timeout(600)
    check(any('gtag/js' in h for h in hits) and not any('adsbygoogle' in h for h in hits), 'only statistics chosen: no ad code')
    go(page, 'privacy-policy/'); page.locator('main [data-cookie-settings]').first.click(); check(page.locator('#ck [data-s]').is_checked() and not page.locator('#ck [data-a]').is_checked(), 'policy page opens the box with the saved choice')
    page.keyboard.press('Escape'); check(page.locator('#ck').count() == 0, 'Escape closes the box')
with browser(answer=False) as ctx:
    ctx.add_init_script("Object.defineProperty(Navigator.prototype,'globalPrivacyControl',{get:()=>true})")
    page = ctx.new_page(); hits = google(page); go(page, ''); check(page.locator('#ck').count() == 0 and not hits, 'the browser\'s privacy signal counts as No')
with browser(answer=False) as ctx:
    page = ctx.new_page(); hits = google(page); go(page, 'studio/'); page.wait_for_timeout(1500)
    check(sum(f.locator('#ck').count() for f in page.frames) == 1 and not hits, 'Creative Studio asks once, not in every tool')
# the tab title shows an opened file's name only while no Google code is loaded
f = sample_pdf(os.path.join(OUT, 'SecretName-77.pdf'), pages=1)
for say_yes in (False, True):
    with browser(answer=False) as ctx:
        page = ctx.new_page(); go(page, 'pdf-editor/'); page.click('#ck .y' if say_yes else '#ck .n')
        page.locator('input[type=file]').first.set_input_files(f); wait_for(page, "!document.querySelector('#pe-download').disabled", 30000); page.wait_for_timeout(800)
        check(('SecretName' in page.title()) != say_yes, f"file name in the tab title: {'never with Google code' if say_yes else 'shown'} ({page.title()})")
        if say_yes: check('SecretName' not in page.evaluate('JSON.stringify([...dataLayer].map(a=>[...a]))') and page.evaluate("[...dataLayer].some(a=>a[0]==='config'&&a[2].page_title)"), 'statistics get the page name, not the file name')
with browser(answer=False) as ctx:
    page = ctx.new_page(); go(page, 'pdf-editor/'); page.locator('input[type=file]').first.set_input_files(f); wait_for(page, "!document.querySelector('#pe-download').disabled", 30000); page.wait_for_timeout(800)
    page.click('#ck .y'); page.wait_for_timeout(500); check('SecretName' not in page.title(), f'Yes after opening a file: the name leaves the title first ({page.title()})')
# every page carries the script once and no Google code of its own
if not LIVE:
    import subprocess
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    fs = [f for f in subprocess.run(['git', 'ls-files', '-co', '--exclude-standard', '*.html'], cwd=root, capture_output=True, text=True).stdout.split('\n') if f and f.split('/')[0] not in ('es', 'id', 'pt', 'vi', 'scratch', 'tests', 'assets', 'dist', 'temp_sign.html')]
    bad = []
    for f in fs:
        s = open(os.path.join(root, f), encoding='utf8').read()
        if 'googletagmanager' in s or 'googlesyndication' in s or (s.count('consent.js') != 1 and f not in ('offline.html', 'pdf-workspace/index.html')): bad.append(f)
    check(len(fs) > 240 and not bad, f'{len(fs)} pages: consent script once, no Google code {bad[:5]}')
finish('test_consent')
