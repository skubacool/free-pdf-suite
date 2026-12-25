"""With the server really stopped, the small tools and the home page still open, and other pages say what is going on.
(The browser's own "offline" switch does not always reach a service worker, so this test runs and stops its own server.)"""
import os, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright
from helpers import check, finish, no_tracking, wait_for
if os.environ.get('UPMYPDF_BASE') or os.environ.get('UPMYPDF_ENGINE'): print('skipped: needs its own local server and Chromium'); sys.exit(0)
HERE = os.path.dirname(os.path.abspath(__file__)); B = 'http://127.0.0.1:8791/'
srv = subprocess.Popen([sys.executable, os.path.join(HERE, 'serve.py'), '8791'], cwd=os.path.dirname(HERE), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(50):
        try: urllib.request.urlopen(B + 'favicon.png', timeout=2); break
        except OSError: time.sleep(.2)
    with sync_playwright() as pw:
        b = pw.chromium.launch(); ctx = b.new_context(); no_tracking(ctx); page = ctx.new_page(); page.goto(B + 'th/')
        check(wait_for(page, "caches.match('/th/bmi-calculator/').then(r=>!!r)", 45000), 'small tools kept on the device'); page.goto(B + 'th/tax-calculator/'); page.wait_for_timeout(800)
        srv.kill(); srv.wait()
        try: urllib.request.urlopen(B, timeout=2); up = True
        except OSError: up = False
        check(not up, 'the server is really off')
        for u, t in (('th/bmi-calculator/', 'น้ำหนักปกติ'), ('th/', 'อยากทำอะไร'), ('th/income-tax-calculator/', 'ภาษีทั้งปี'), ('th/date-calculator/?for=age', 'วันเกิด')):
            page.goto(B + u); page.wait_for_timeout(1000); check(t in page.inner_text('body') + str(page.evaluate("[...document.querySelectorAll('input')].map(i=>i.placeholder).join()")), f'{u} opens and works')
        page.goto(B + 'compress-pdf/'); n = page.locator('.tc').count(); check('No connection' in page.title() and n > 30, f'other pages explain and offer tools that work ({page.title()}, {n})'); b.close()
finally: srv.kill()
finish('test_offline')
