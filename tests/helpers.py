"""Shared helpers for the upmypdf browser tests (Playwright + PyMuPDF).
Every test makes its own sample files: no real documents are ever used or committed.
BASE defaults to a local server started by run_all.py (repo root served on :8766)."""
import os, io, sys, json, time, contextlib
from urllib.parse import urlparse

BASE = os.environ.get('UPMYPDF_BASE', 'http://127.0.0.1:8766/')
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '_out')
os.makedirs(OUT, exist_ok=True)
# Hosts a page may contact. Anything else in a test run is a privacy failure.
ALLOWED = {'127.0.0.1', 'localhost', 'upmypdf.com', 'cdn.jsdelivr.net', 'www.googletagmanager.com',
           'www.google-analytics.com', 'region1.google-analytics.com', 'pagead2.googlesyndication.com',
           'fonts.googleapis.com', 'fonts.gstatic.com', 'tessdata.projectnaptha.com', 'ep2.adtrafficquality.google',
           'googleads.g.doubleclick.net', 'www.google.com', 'tpc.googlesyndication.com', 'huggingface.co'}
# Google analytics/ad-network hosts (the site's existing ads + GA4); never sent file bytes - see uploads()
GOOGLE_ADS = ('.withgoogle.com', '.adtrafficquality.google', '.googlesyndication.com', '.doubleclick.net', '.google-analytics.com', '.googletagmanager.com', '.google.com', '.gstatic.com')
LIVE_ADS = ('.googlesyndication.com', '.doubleclick.net', '.adtrafficquality.google', '.googletagmanager.com', '.google-analytics.com')
# Hosts that may receive data uploads (POST): analytics beacons only, never file bytes.
BEACON = {'www.google-analytics.com', 'region1.google-analytics.com', 'ep2.adtrafficquality.google', 'pagead2.googlesyndication.com', 'googleads.g.doubleclick.net', 'www.google.com'}

failures = []


def check(cond, msg):
    print(('  ok   ' if cond else '  FAIL ') + msg)
    if not cond:
        failures.append(msg)
    return cond


def finish(name):
    print(f'{name}: ' + ('ALL OK' if not failures else f'{len(failures)} FAILED'))
    sys.exit(1 if failures else 0)


def sample_pdf(path, pages=3, text='Sample page', image=True, size=(595, 842)):
    import fitz
    from PIL import Image, ImageDraw
    doc = fitz.open()
    for i in range(pages):
        pg = doc.new_page(width=size[0], height=size[1])
        pg.insert_text((72, 90), f'{text} {i + 1}', fontsize=22)
        pg.insert_text((72, 130), 'The quick brown fox jumps over the lazy dog 0123456789', fontsize=12)
        if image:
            im = Image.new('RGB', (1800, 1200), (230, 240, 255)); d = ImageDraw.Draw(im)
            for k in range(0, 1800, 40):
                d.line((k, 0, 1800 - k, 1200), fill=((k * 7) % 255, (k * 3) % 255, 180), width=6)
            b = io.BytesIO(); im.save(b, 'JPEG', quality=95)
            pg.insert_image(fitz.Rect(72, 160, 523, 460), stream=b.getvalue())
    doc.save(path)
    return path


def sample_image(path, w=1600, h=1100, label='PHOTO'):
    from PIL import Image, ImageDraw
    im = Image.new('RGB', (w, h), (250, 245, 235)); d = ImageDraw.Draw(im)
    d.ellipse((w * .2, h * .2, w * .6, h * .8), fill=(220, 90, 60))
    d.rectangle((w * .55, h * .3, w * .9, h * .7), fill=(40, 90, 170))
    d.text((40, 40), label, fill=(0, 0, 0))
    ext = path.rsplit('.', 1)[-1].lower()
    im.save(path, {'jpg': 'JPEG', 'jpeg': 'JPEG', 'png': 'PNG', 'webp': 'WEBP'}[ext], **({'quality': 95} if ext in ('jpg', 'jpeg', 'webp') else {}))
    return path


def no_tracking(ctx):
    """A test is not a visitor: nothing it does may reach Google Analytics or the ad servers, in any browser,
    on the local copy or on the live site. Use this for every context that browser() does not make."""
    def tracked(u):
        p = urlparse(u); h = p.hostname or ''
        return h.endswith(LIVE_ADS) or (h == 'www.google.com' and p.path.startswith(('/g/', '/ads', '/pagead', '/ccm')))
    ctx.route(tracked, lambda r: r.abort())


@contextlib.contextmanager
def browser(engine=None, viewport=(1366, 900), mobile=None, quiet=True, answer=True):
    """answer: the cookie question is already answered with no, as for a returning visitor."""
    from playwright.sync_api import sync_playwright
    engine = engine or os.environ.get('UPMYPDF_ENGINE', 'chromium')  # firefox runs in CI
    with sync_playwright() as p:
        kind = getattr(p, engine)
        args = {}
        if engine == 'chromium' and os.environ.get('UPMYPDF_CHANNEL', 'chrome') and not os.environ.get('CI'):
            args['channel'] = os.environ.get('UPMYPDF_CHANNEL', 'chrome')
        b = kind.launch(headless=True, **args)
        ctx_args = dict(viewport={'width': viewport[0], 'height': viewport[1]}, accept_downloads=True, service_workers='block')
        if mobile:
            ctx_args.update(p.devices[mobile]); ctx_args['service_workers'] = 'block'; ctx_args['accept_downloads'] = True
        ctx = b.new_context(**ctx_args)
        if quiet:
            no_tracking(ctx)
        # The tools' libraries come from this site: cut the public host off, so a test fails if anything still needs it.
        # Only the fonts that are not stored here may come from there.
        if not os.environ.get('UPMYPDF_CDN'): ctx.route(lambda u: u.startswith('https://cdn.jsdelivr.net/') and '/npm/@expo-google-fonts/' not in u, lambda r: r.abort())
        if answer:
            ctx.add_init_script("try{localStorage.getItem('upmypdf-consent')||localStorage.setItem('upmypdf-consent',JSON.stringify({stats:false,ads:false,at:Date.now()}))}catch(_){}")
        if engine == 'webkit' and BASE.startswith('http://'):
            # Safari applies upgrade-insecure-requests to 127.0.0.1 too; the plain local server has no https
            def plain(route):
                if route.request.resource_type != 'document':
                    return route.fallback()
                r = route.fetch(); route.fulfill(response=r, body=r.text().replace('upgrade-insecure-requests', ''))
            ctx.route(BASE + '**', plain)
        try:
            yield ctx
        finally:
            ctx.close(); b.close()


class NetLog:
    """Records every request a page makes, to prove no file leaves the device."""
    def __init__(self, page):
        self.reqs = []
        page.on('request', lambda r: self.reqs.append((r.method, r.url, len(r.post_data_buffer or b''))))

    def bad_hosts(self):
        ok = lambda h: h in ALLOWED or h.endswith(GOOGLE_ADS) or h.endswith('.hf.co')
        return sorted({urlparse(u).hostname for _, u, _ in self.reqs if urlparse(u).hostname and not ok(urlparse(u).hostname) and not u.startswith(('data:', 'blob:'))})

    def uploads(self, min_bytes=20000):
        """Any request carrying a body bigger than a tracking beacon."""
        return [(m, u, n) for m, u, n in self.reqs if n >= min_bytes]


def js_errors(page):
    errs, ad = [], set()
    # Leaving a page while Google's ad-quality script is still loading makes that script reject with
    # nothing ("undefined") in Firefox and Safari, on any page. Only that exact case is left out.
    mine = lambda r: urlparse(r.url).hostname.endswith('.adtrafficquality.google') if urlparse(r.url).hostname else False
    page.on('request', lambda r: ad.add(r.url) if mine(r) else None)
    page.on('requestfinished', lambda r: ad.discard(r.url))
    page.on('pageerror', lambda e: None if str(e) == 'undefined' and ad else errs.append(str(e)))
    return errs


def set_files(page, selector, paths):
    page.set_input_files(selector, paths)


def settle(page, timeout=6000):
    """Let a page finish loading before leaving it: Firefox and Safari report a script that was still
    loading as an error. With live ads the network may never go quiet, so the wait has a limit."""
    try:
        page.wait_for_load_state('networkidle', timeout=timeout)
    except Exception:  # still busy: go on
        pass


def wait_for(page, js, timeout=60000, every=0.25):
    end = time.time() + timeout / 1000
    while time.time() < end:
        v = page.evaluate(js)
        if v:
            return v
        time.sleep(every)
    return None
