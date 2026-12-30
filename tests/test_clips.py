"""The short how-to clips: on their pages, fetched only when played, and playable."""
import json, os
from helpers import browser, check, finish, BASE, js_errors
info = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'clips', 'clips.json')))
check(len(info) == 20 and all(8 < v < 22 for v in info.values()), f'20 clips of up to 21 seconds {min(info.values())}-{max(info.values())}')
with browser() as ctx:
    page = ctx.new_page(); errs = js_errors(page); got = []; page.on('request', lambda r: got.append(r.url) if '.mp4' in r.url else None)
    codec = None
    for name, sec in info.items():
        slug, l = name.rsplit('-', 1); got.clear(); page.goto(f"{BASE}{'th/' if l == 'th' else ''}{slug}/", wait_until='load'); page.wait_for_timeout(300); v = page.locator('video[poster]'); before = len(got)
        if codec is None: codec = page.evaluate("document.createElement('video').canPlayType('video/mp4; codecs=\"avc1.640020\"')"); print('H.264 here:', codec or 'no')
        ok = v.count() == 1 and before == 0 and page.evaluate("async () => { const p = document.querySelector('video[poster]').poster; const r = await fetch(p); return r.ok; }")
        if codec: d = page.evaluate("async () => { const v = document.querySelector('video[poster]'); await v.play(); await new Promise((r) => setTimeout(r, 600)); return [v.duration, v.currentTime, v.videoWidth]; }"); ok = ok and abs(d[0] - sec) < 1 and d[1] > .2 and d[2] > 0
        else: d = page.evaluate("async () => (await fetch(document.querySelector('video[poster] source').src)).ok"); ok = ok and d
        check(ok, f'{name} {d}')
    check(not errs, f'no script errors {errs[:2]}')
finish('test_clips')
