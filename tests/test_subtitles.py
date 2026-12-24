"""Subtitles from speech. Downloads the speech model (about 80 MB), so it is run by hand, not in CI.
Needs a spoken English WAV: UPMYPDF_SPEECH=path (default tests/_out/speech_en.wav)."""
import os, sys, time
from helpers import BASE, OUT, check, finish, browser, NetLog, js_errors, set_files, wait_for
import helpers
helpers.GOOGLE_ADS = helpers.GOOGLE_ADS + ('huggingface.co', '.hf.co')  # the speech model comes from here

wav = os.environ.get('UPMYPDF_SPEECH', os.path.join(OUT, 'speech_en.wav'))
if not os.path.exists(wav): print('no speech sample: skipped'); raise SystemExit(0)
PART = sys.argv[1] if len(sys.argv) > 1 else ''  # nogpu: the graphics chip fails half way, the processor takes over
with browser() as ctx:
    if PART == 'nogpu':
        def broken(route):
            r = route.fetch(); t = r.text(); bad = t.replace('try { r = await pipe(part, opts); }', "try { if (onGpu) throw new Error('test: out of memory'); r = await pipe(part, opts); }").replace('const gpu = !!adapter', 'const gpu = true || !!adapter')
            assert bad != t; route.fulfill(response=r, body=bad)
        ctx.route('**/speech-worker.js*', broken)
    page = ctx.new_page(); errs = js_errors(page); net = NetLog(page); page.goto(BASE + 'subtitle-maker/'); check(wait_for(page, "document.getElementById('app').dataset.ready==='1'"), 'page starts')
    page.on('console', lambda m: print('   console', m.type, m.text[:300]) if m.type == 'error' else None)
    set_files(page, '#k-file', wav); page.select_option('#s-lang', 'english'); page.select_option('#s-model', 'quick'); t = time.time(); page.click('#s-run')
    check(wait_for(page, 'window.__subs.st.segs.length>0 && !document.querySelector("dialog[open]")', 480000), f'speech becomes text ({time.time() - t:.0f} s)')
    segs = page.evaluate('window.__subs.st.segs'); [print('  ', s) for s in segs]; text = ' '.join(s['text'] for s in segs).lower()
    hit = [w for w in ('good morning', 'solar panels', 'roof', 'helmet', 'harness', 'meeting') if w in text]; check(len(hit) >= 5, f'words found: {hit}')
    check(all(a['end'] <= b['start'] + 0.05 for a, b in zip(segs, segs[1:])), 'times are in order')
    page.screenshot(path=os.path.join(OUT, 'subtitles_app.png')); page.evaluate('()=>{window.__result=null}')
    with page.expect_download() as d: page.click('#s-srt')
    p = os.path.join(OUT, 'subs.srt'); d.value.save_as(p); s = open(p, encoding='utf-8-sig').read(); print(s); check('-->' in s and s.strip().startswith('1'), 'SRT file')
    check(not net.uploads(), 'the recording is not uploaded'); check(not net.bad_hosts(), f'hosts {net.bad_hosts()}'); check(not errs, f'no script errors {errs[:2]}')
finish('test_subtitles')
