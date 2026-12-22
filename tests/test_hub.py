"""The all-in-one Creative Studio (/studio/): a file dropped on the home page goes through several tools,
switching keeps the work in each tool, results come back to the file list, nothing is uploaded."""
import os, re, base64
from helpers import BASE, OUT, check, finish, sample_image, browser, NetLog, js_errors, set_files, wait_for
MAKE = re.search(r"MAKE = '''(.*?)'''", open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'test_video.py'), encoding='utf8').read(), re.S).group(1)

W = lambda slug, js: f'(()=>{{const f=window.__hub.frames["{slug}"];if(!f||!f.ready)return false;const w=f.el.contentWindow;return {js}}})()'
hub = lambda page: wait_for(page, "document.getElementById('hub')?.dataset.ready==='1'", 30000)
names = lambda page: page.evaluate('window.__hub.files.map(f=>f.file.name)')
front = lambda page: page.evaluate('[window.__hub.active,document.querySelectorAll("#hub-stage iframe.on").length]')


def main():
    pic = sample_image(os.path.join(OUT, 'hub photo.jpg'), 1200, 800); pic2 = sample_image(os.path.join(OUT, 'hub_two.jpg'), 900, 900)
    with browser() as ctx:
        page = ctx.new_page(); errs = js_errors(page); net = NetLog(page)
        page.goto(BASE + 'brand-kit/'); wait_for(page, "document.getElementById('app').dataset.ready==='1'"); ext, b = page.evaluate(MAKE, [4, 440, 0]); clip = os.path.join(OUT, f'hub_clip.{ext}'); open(clip, 'wb').write(base64.b64decode(b))
        # video: home page -> studio -> video -> sound -> subtitles -> back
        page.goto(BASE); page.locator('[data-handoff=studio] input').nth(1).set_input_files(clip); page.wait_for_url('**/studio/'); check(hub(page), 'studio opens from the home page')
        check(names(page) == [os.path.basename(clip)], f'the dropped video is there {names(page)}'); page.screenshot(path=os.path.join(OUT, 'hub_start.png'))
        page.click('[data-do=video-studio]'); check(wait_for(page, W('video-studio', 'w.__video.p.clips.length===1')), 'Video Studio opens with it'); check(front(page) == ['video-studio', 1], f'one tool in front {front(page)}')
        d = page.evaluate(W('video-studio', '["st-header","st-footer","k-guide","st-h1"].map(c=>getComputedStyle(w.document.querySelector("."+c)).display)')); check(set(d) == {'none'}, 'no second header or footer inside'); page.wait_for_timeout(600); page.screenshot(path=os.path.join(OUT, 'hub_video.png'))
        page.evaluate(W('video-studio', 'w.__video.p.clips[0].in=1,true')); page.frame_locator('iframe.on').locator('#v-play').click(); page.wait_for_timeout(500)
        page.click('[data-slug=audio-studio]'); check(wait_for(page, W('audio-studio', '!!w.__audio.st.buf')), 'Audio Studio opens the same file by itself'); check(page.evaluate(W('video-studio', '!w.__video.st.playing')), 'the video stops playing when it is not in front')
        fr = page.frame_locator('iframe.on'); fr.locator('#a-save').click(); check(wait_for(page, 'window.__hub.files.length===2', 60000), f'the saved sound joins the files {names(page)}'); page.wait_for_timeout(300); page.screenshot(path=os.path.join(OUT, 'hub_audio.png'))
        page.click('[data-slug=video-studio]'); check(page.evaluate(W('video-studio', 'w.__video.p.clips.length===1&&w.__video.p.clips[0].in===1')), 'the video work is still there')
        page.click('#hub-use'); check(wait_for(page, W('video-studio', '!!w.__video.p.music')), 'the cleaned sound becomes the music with one click'); check(not page.locator('#hub-use').is_visible(), 'the button goes away once used')
        # subtitles for a clip that is already on the timeline
        page.evaluate('n=>{const f=window.__hub.files.find(x=>x.file.name===n);window.__studioHost.send("video-studio",f.file,{subs:[{start:0.2,end:0.6,text:"cut away"},{start:1.5,end:2.5,text:"สวัสดี"}]},"subtitle-maker")}', os.path.basename(clip))
        check(wait_for(page, W('video-studio', 'w.__video.p.subs.length===1')), 'subtitles come back to the video'); r = page.evaluate(W('video-studio', '[w.__video.p.clips.length,w.__video.p.subs[0].start,w.__video.p.subs[0].end]')); check(r == [1, 0.5, 1.5], f'placed on the cut clip, not added twice {r}')
        # an export keeps running behind another tool
        fr.locator('#v-tab-export').click(); fr.locator('#v-export').click(); page.click('[data-slug=brand-kit]'); check(wait_for(page, 'window.__hub.files.length===3', 180000), f'export finishes behind another tool {names(page)}')
        # replacing unsaved work asks first
        page.evaluate(W('audio-studio', 'w.__audio.st.dirty=true')); page.locator('.c-pick').nth(0).click(); page.click('[data-slug=audio-studio]'); page.click('#hub-use'); check(page.locator('dialog[open]').is_visible(), 'asks before closing unsaved sound work'); page.locator('dialog[open] button').first.click(); page.wait_for_timeout(300); check(page.evaluate(W('audio-studio', 'w.__audio.st.dirty')), 'cancel keeps it')
        page.click('#hub-use'); page.click('dialog[open] [data-v=ok]'); check(wait_for(page, W('audio-studio', '!w.__audio.st.dirty&&!!w.__audio.st.buf')), 'OK opens the new file')
        page.go_back(); check(wait_for(page, 'window.__hub.active!=="audio-studio"', 5000), f'Back goes to the tool before {front(page)}')
        check(not errs, f'no script errors {errs[:3]}'); check(not net.uploads(), 'nothing uploaded'); check(not net.bad_hosts(), f'no unknown hosts {net.bad_hosts()}'); page.close()

        # design in Thai, brand kit reaches a design that is already open
        page = ctx.new_page(); errs = js_errors(page); page.goto(BASE + 'th/'); page.locator('[data-handoff=studio] input').nth(0).set_input_files(pic); page.wait_for_url('**/th/studio/'); check(hub(page), 'Thai studio opens')
        set_files(page, '#hub-file', pic2); check(wait_for(page, 'window.__hub.files.length===2'), 'second picture'); page.screenshot(path=os.path.join(OUT, 'hub_start_th.png'))
        page.click('[data-do=design-studio]'); check(wait_for(page, W('design-studio', 'w.__design.c.getObjects().length===2')), 'both pictures land in one design'); page.wait_for_timeout(600); page.screenshot(path=os.path.join(OUT, 'hub_design_th.png'))
        page.click('[data-slug=brand-kit]'); wait_for(page, W('brand-kit', '!!w.__brand')); page.wait_for_timeout(300); page.frame_locator('iframe.on').locator('#k-file').set_input_files(pic2); wait_for(page, W('brand-kit', 'w.__brand().logos.length===1')); page.wait_for_timeout(500)
        page.click('[data-slug=design-studio]'); check(wait_for(page, W('design-studio', 'w.document.querySelectorAll(".d-side img").length===1')), 'a new logo shows up in the open design'); check(page.evaluate(W('design-studio', 'w.__design.c.getObjects().length===2')), 'the design is unchanged')
        page.click('[data-slug=animation-maker]'); check(wait_for(page, W('animation-maker', 'w.document.querySelectorAll("[data-tpl]").length>0')), 'Animation Maker starts with its layouts'); check(page.locator('#hub-use').is_visible(), 'and offers the picture')
        page.click('#hub-home'); check(page.locator('#q').is_visible(), 'Start returns to the task list'); page.fill('#q', 'โปสเตอร์'); page.locator('a.k-tile:visible').first.click(); check(front(page)[0] == 'design-studio', 'a task opens inside the studio')
        check(not errs, f'no script errors {errs[:3]}')
        for s in ('image-to-vector', 'photo-developer', 'screen-recorder', 'subtitle-maker'):
            page.click(f'[data-slug={s}]'); check(wait_for(page, W(s, 'true')) and front(page) == [s, 1], f'{s} opens')
        page.close()
    with browser(viewport=(390, 844)) as ctx:
        page = ctx.new_page()
        page.goto(BASE + 'studio/#subtitle-maker'); hub(page); page.wait_for_timeout(1500); r = page.evaluate('(()=>{const b=document.querySelector("[data-slug=subtitle-maker]").getBoundingClientRect();return [b.left,b.right]})()'); check(r[0] >= 0 and r[1] <= 391, f'phone: the tool in use is visible in the row {r}')
        for p in ('', 'th/', 'studio/', 'th/studio/#design-studio', 'studio/#video-studio'):
            page.goto(BASE + p); page.wait_for_timeout(2500); w = page.evaluate('[document.documentElement.scrollWidth,...[...document.querySelectorAll("iframe.on")].map(f=>f.contentDocument.documentElement.scrollWidth)]'); check(max(w) <= 391, f'phone width /{p}: {w}'); page.screenshot(path=os.path.join(OUT, 'hub_m_' + re.sub(r'\W', '_', p) + '.png'))
    finish('test_hub')


main()
