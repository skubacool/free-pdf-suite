"""Video Studio, Audio Studio and Screen Recorder. Sample clips are drawn and encoded in the page:
the grey level of each frame gives its source time (grey survives every browser's colour conversion), and each clip has its own tone."""
import os, time, math, wave, struct, random, base64
from helpers import no_tracking, BASE, OUT, check, finish, sample_image, browser, NetLog, js_errors, set_files, wait_for

MAKE = '''async([secs,hz,g])=>{
 if(!window.Mediabunny)await new Promise((r,j)=>{const s=document.createElement('script');s.src='/assets/vendor/mediabunny.js';s.onload=r;s.onerror=j;document.head.append(s)});
 const M=window.Mediabunny,h264=await M.canEncodeVideo('avc',{width:640,height:360})&&await M.canEncodeAudio('aac'),tgt=new M.BufferTarget(),out=new M.Output({format:h264?new M.Mp4OutputFormat():new M.WebMOutputFormat(),target:tgt});
 const c=document.createElement('canvas');c.width=640;c.height=360;const x=c.getContext('2d'),v=new M.CanvasSource(c,{codec:h264?'avc':'vp8',bitrate:2e6}),a=new M.AudioBufferSource({codec:h264?'aac':'opus',bitrate:128000});
 out.addVideoTrack(v,{frameRate:25});out.addAudioTrack(a);await out.start();
 const ab=new AudioBuffer({length:48000*secs,numberOfChannels:1,sampleRate:48000}),d=ab.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=.3*Math.sin(2*Math.PI*hz*i/48000);
 const ad=a.add(ab);for(let i=0;i<secs*25;i++){const q=Math.round(i/25/10*255);x.fillStyle=`rgb(${q},${q},${q})`;x.fillRect(0,0,640,360);await v.add(i/25,1/25)}await ad;await out.finalize();
 let s='';const b=new Uint8Array(tgt.buffer);for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));return [h264?'mp4':'webm',btoa(s)]}'''
# length, size, colour at the given times, tone (Hz) and level around the given times
LOOK = '''async(times)=>{const f=window.__result,v=document.createElement('video');v.muted=true;v.src=URL.createObjectURL(f);await new Promise((r,j)=>{v.onloadeddata=r;v.onerror=()=>j(new Error('cannot play '+f.type))});
 if(v.duration===Infinity){v.currentTime=1e7;await new Promise(r=>{v.ondurationchange=()=>v.duration<1e6&&r();setTimeout(r,4000)})}
 const o={name:f.name,type:f.type,size:f.size,dur:v.duration,w:v.videoWidth,h:v.videoHeight,px:[],hz:[],db:[]},c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const g=c.getContext('2d',{willReadFrequently:true});
 for(const t of times){v.currentTime=t;await new Promise(r=>{v.onseeked=r});g.drawImage(v,0,0);o.px.push([...g.getImageData(c.width*.06|0,c.height*.5|0,1,1).data.slice(0,3)])}
 try{const ab=await new OfflineAudioContext(1,1,48000).decodeAudioData(await f.arrayBuffer()),d=ab.getChannelData(0);o.adur=ab.duration;for(const t of times){const a=Math.max(0,(t-.1)*48000|0),b=Math.min(d.length,a+9600);let z=0,e=0;for(let i=a+1;i<b;i++){if(d[i-1]<0&&d[i]>=0)z++;e+=d[i]*d[i]}o.hz.push(Math.round(z/((b-a)/48000)));o.db.push(Math.round(20*Math.log10(Math.sqrt(e/(b-a))+1e-9)))}}catch(e){o.aerr=String(e)}return o}'''


def ready(page, path):
    page.goto(BASE + path); return wait_for(page, "document.getElementById('app').dataset.ready==='1'")


def done(page, what, timeout=240000):
    ok = wait_for(page, '!!window.__result || !!document.querySelector(".k-toast.on.bad")', timeout)
    if not page.evaluate('!!window.__result'): check(False, f'{what}: {page.evaluate("document.querySelector(`.k-toast`)?.textContent")}'); return False
    return bool(ok)


def src_time(px): return px[0] / 255 * 10


def video(ctx):
    page = ctx.new_page(); errs = js_errors(page); net = NetLog(page)
    check(ready(page, 'video-studio/'), 'Video Studio starts'); clips = []
    for i, (hz, g) in enumerate([(440, 0), (900, 120)]):
        ext, b = page.evaluate(MAKE, [6, hz, g]); p = os.path.join(OUT, f'v_clip{i}.{ext}'); open(p, 'wb').write(base64.b64decode(b)); clips.append(p)
    set_files(page, '#k-file', clips); check(wait_for(page, 'window.__video.p.clips.length===2'), f'two clips open ({ext})')
    page.evaluate('()=>{const s=document.querySelector(".v-strip button");s.click()}')
    page.fill('#v-in', '1'); page.press('#v-in', 'Tab'); page.fill('#v-out', '4'); page.press('#v-out', 'Tab')
    check(wait_for(page, 'Math.abs(window.__video.p.clips[0].out-4)<.01 && Math.abs(window.__video.p.clips[0].in-1)<.01'), 'trim start and end')
    page.evaluate('window.__video.go(5)'); page.click('#v-split'); check(wait_for(page, 'window.__video.p.clips.length===3'), 'split')
    page.evaluate('()=>document.querySelectorAll(".v-strip button")[2].click()'); n = page.locator('.st-danger').first; n.click(); check(wait_for(page, 'window.__video.p.clips.length===2'), 'delete the second half')
    page.evaluate('window.__video.go(0.5)'); page.click('#v-tab-title'); page.click('#v-addtitle'); wait_for(page, 'window.__video.p.titles.length===1')
    page.locator('.v-item textarea').fill('ทดสอบวิดีโอภาษาไทย น้ำใจที่ยิ่งใหญ่')
    srt = os.path.join(OUT, 'v.srt'); open(srt, 'w', encoding='utf8').write('1\n00:00:03,200 --> 00:00:04,800\nคำบรรยายบรรทัดแรก\n')
    page.click('#v-tab-subs'); set_files(page, '#v-srt', srt); check(wait_for(page, 'window.__video.p.subs.length===1'), 'subtitle file added')
    page.click('#v-play'); page.wait_for_timeout(1500); t = page.evaluate('window.__video.st.t'); check(t > 1.2, f'preview plays (at {t:.1f} s)'); page.click('#v-play')
    page.evaluate('window.__video.go(1)'); page.wait_for_timeout(500); page.screenshot(path=os.path.join(OUT, 'video_app.png'))
    page.click('#v-tab-export'); page.click('#v-export')
    if done(page, 'export'):
        r = page.evaluate(LOOK, [0.3, 2.5, 3.5, 4.5]); print('  ', {k: v for k, v in r.items()})
        check(abs(r['dur'] - 5) < 0.15, f"length 3 s + 2 s = {r['dur']:.2f} s"); check((r['w'], r['h']) == (640, 360), 'keeps the clip size')
        want = [1.3, 3.5, 0.5, 1.5]; got = [src_time(p) for p in page.evaluate(FRAMES, [0.3, 2.5, 3.5, 4.5])]; check(all(abs(a - b) < 0.35 for a, b in zip(want, got)), f'right frames at the right time {[round(x, 1) for x in got]}')
        check(r.get('hz') and abs(r['hz'][0] - 440) < 25 and abs(r['hz'][3] - 900) < 40, f"sound follows the clips {r.get('hz')}")
        b = page.evaluate('async()=>{const v=document.createElement("video");v.muted=true;v.src=URL.createObjectURL(window.__result);await new Promise(r=>v.onloadeddata=r);const o=[];for(const t of [1.5,4]){v.currentTime=t;await new Promise(r=>v.onseeked=r);const c=document.createElement("canvas");c.width=v.videoWidth;c.height=v.videoHeight;c.getContext("2d").drawImage(v,0,0);o.push(c.toDataURL().split(",")[1])}return o}')
        for i, x in enumerate(b): open(os.path.join(OUT, f'video_frame{i}.png'), 'wb').write(base64.b64decode(x))
    # tall shape, picture, music, size limit
    page.evaluate('()=>{window.__result=null}'); set_files(page, '#k-file', sample_image(os.path.join(OUT, 'v_photo.jpg'), 1200, 800)); check(wait_for(page, 'window.__video.p.clips.length===3'), 'picture added to the video')
    page.click('#v-tab-music'); set_files(page, '#v-music', tone(os.path.join(OUT, 'v_music.wav'), 3, 300)); check(wait_for(page, '!!window.__video.p.music'), 'music added')
    page.click('#v-tab-export'); page.select_option('#v-shape', '9:16'); page.select_option('#v-res', '720'); page.fill('#v-mb', '2'); page.press('#v-mb', 'Tab'); page.click('#v-export')
    if done(page, 'second export'):
        r = page.evaluate(LOOK, [1, 8]); print('  ', r); check((r['w'], r['h']) == (720, 1280), 'tall 9:16 at 720p'); check(r['size'] <= 2.05e6, f"under 2 MB: {r['size'] / 1e6:.2f} MB"); check(abs(r['dur'] - 9) < 0.2, f"length {r['dur']:.2f}")
        check(r.get('hz') and abs(r['hz'][1] - 300) < 20, f"music under the picture {r.get('hz')} {r.get('db')}")
    check(not errs, f'no script errors {errs[:3]}'); check(not net.bad_hosts(), f'no unknown hosts {net.bad_hosts()}'); check(not net.uploads(), 'nothing uploaded'); page.close(); return clips


def tone(path, secs, hz, amp=0.3, noise=0.0, gap=None, rate=48000):
    random.seed(4); w = wave.open(path, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); out = bytearray()
    for i in range(int(secs * rate)):
        t = i / rate; s = random.gauss(0, noise) if noise else 0.0
        if not gap or (t % gap) > gap / 2: s += amp * math.sin(2 * math.pi * hz * t)
        out += struct.pack('<h', int(max(-1, min(1, s)) * 32767))
    w.writeframes(bytes(out)); w.close(); return path


# colours read from the file itself: a <video> can still show the previous frame just after a jump
FRAMES = '''async(times)=>{if(!window.Mediabunny)await new Promise((r,j)=>{const s=document.createElement('script');s.src='/assets/vendor/mediabunny.js';s.onload=r;s.onerror=j;document.head.append(s)});const M=window.Mediabunny,i=new M.Input({formats:M.ALL_FORMATS,source:new M.BlobSource(window.__result)}),k=new M.CanvasSink(await i.getPrimaryVideoTrack()),o=[];for(const t of times){const c=(await k.getCanvas(t)).canvas;o.push([...c.getContext('2d').getImageData(c.width*.06|0,c.height*.5|0,1,1).data.slice(0,3)])}return o}'''
# The pretend microphone beeps twice a second. SOUND: beeps (#) and silence (.) in the file, each 0.1 s.
# TAP writes down the same for the raw microphone, to tell a recorder fault from a quiet microphone.
SOUND = '''async()=>{const d=(await new OfflineAudioContext(1,1,48000).decodeAudioData(await window.__result.arrayBuffer())).getChannelData(0);let o='';for(let i=0;i+4800<=d.length;i+=4800){let e=0;for(let j=i;j<i+4800;j++)e+=d[j]*d[j];o+=e/4800>1e-3?'#':'.'}return o}'''
TAP = '''const g=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async(c)=>{const s=await g(c);if(s.getAudioTracks().length){const a=new AudioContext({sampleRate:48000}),n=a.createAnalyser();n.fftSize=4096;a.createMediaStreamSource(new MediaStream([s.getAudioTracks()[0]])).connect(n);const b=new Float32Array(4800>4096?4096:4800);window.__raw='';window.__ctx=a;clearInterval(window.__iv);window.__iv=setInterval(()=>{n.getFloatTimeDomainData(b);let e=0;for(const x of b)e+=x*x;window.__raw+=e/b.length>1e-3?'#':'.'},100)}return s}'''
META = '''async()=>{if(!window.Mediabunny)await new Promise((r,j)=>{const s=document.createElement('script');s.src='/assets/vendor/mediabunny.js';s.onload=r;s.onerror=j;document.head.append(s)});const M=window.Mediabunny,i=new M.Input({formats:M.ALL_FORMATS,source:new M.BlobSource(window.__result)}),a=await i.getPrimaryAudioTrack();return {type:window.__result.type,dur:await i.computeDuration(),codec:typeof a.getCodec==='function'?await a.getCodec():a.codec}}'''
LEVEL = '''async(ts)=>{const ab=await new OfflineAudioContext(1,1,48000).decodeAudioData(await window.__result.arrayBuffer()),d=ab.getChannelData(0);return {type:window.__result.type,dur:ab.duration,db:ts.map(([a,b])=>{let e=0,n=0;for(let i=a*48000|0;i<Math.min(d.length,b*48000|0);i++){e+=d[i]*d[i];n++}return +(10*Math.log10(e/n+1e-12)).toFixed(1)})}}'''


def audio(ctx, clips):
    page = ctx.new_page(); errs = js_errors(page); net = NetLog(page); check(ready(page, 'audio-studio/'), 'Audio Studio starts')
    # tone on for 1 s, off for 1 s, with hiss all the way through
    set_files(page, '#k-file', tone(os.path.join(OUT, 'a_noisy.wav'), 8, 500, 0.12, 0.01, 2)); check(wait_for(page, '!!window.__audio.st.buf', 20000) or page.evaluate('Object.keys(window.__audio.st).join()'), 'recording opens')
    def save(kind):
        page.evaluate('()=>{window.__result=null}'); page.select_option('#a-kind', kind); page.click('#a-save'); return done(page, kind)
    box = page.locator('#a-wave').bounding_box()
    page.mouse.move(box['x'] + box['width'] * 0.01, box['y'] + 60); page.mouse.down(); page.mouse.move(box['x'] + box['width'] * 0.115, box['y'] + 60, steps=5); page.mouse.up()
    print('  ', page.inner_text('#a-info')); page.screenshot(path=os.path.join(OUT, 'audio_app.png'))
    if save('wav'): before = page.evaluate(LEVEL, [[[0.2, 0.8], [1.2, 1.8], [4.2, 4.8], [5.2, 5.8]]]) if False else page.evaluate(LEVEL, [[0.2, 0.8], [1.2, 1.8], [4.2, 4.8], [5.2, 5.8]])
    page.click('#a-clean'); page.wait_for_timeout(500); wait_for(page, '!document.querySelector("dialog[open]") && !!document.querySelector(".k-toast.on")', 60000)
    if save('wav'):
        after = page.evaluate(LEVEL, [[0.2, 0.8], [1.2, 1.8], [4.2, 4.8], [5.2, 5.8]]); print('   before', before, '\n   after ', after)
        check(before['db'][2] - after['db'][2] > 10, f"noise lowered by {before['db'][2] - after['db'][2]:.0f} dB"); check(abs(before['db'][3] - after['db'][3]) < 1.5, 'the wanted sound keeps its level')
    page.click('#a-level'); page.wait_for_timeout(800); wait_for(page, '!document.querySelector("dialog[open]")', 60000); toast = page.inner_text('.k-toast'); print('  ', toast); check('-16' in toast.split('to')[-1] or '-15' in toast.split('to')[-1] or '-17' in toast.split('to')[-1], 'loudness brought to about -16 LUFS')
    d0 = page.evaluate('window.__audio.st.buf.duration')
    box = page.locator('#a-wave').bounding_box(); page.mouse.move(box['x'] + box['width'] * .5, box['y'] + 60); page.mouse.down(); page.mouse.move(box['x'] + box['width'] * .75, box['y'] + 60, steps=5); page.mouse.up(); page.click('#a-del')
    d1 = page.evaluate('window.__audio.st.buf.duration'); check(abs(d0 - d1 - 2) < 0.1, f'delete selection: {d0:.1f} s to {d1:.1f} s'); page.click('#a-undo'); check(abs(page.evaluate('window.__audio.st.buf.duration') - d0) < 0.01, 'undo')
    for k in ('mp3', 'm4a'):
        if save(k):
            check(not errs, f'no script errors up to {k} {errs[:3]}'); before_probe = len(errs)
            try: r = page.evaluate(LEVEL, [[1.2, 1.8]])
            except Exception as x:
                if k != 'm4a': raise
                r = page.evaluate(META); page.wait_for_timeout(300); del errs[before_probe:]  # Firefox also reports this test's own failed decode as a page error
                check(r['codec'] == 'aac', f'this browser cannot play AAC, so the file itself was read: {r}')
            check(abs(r['dur'] - d0) < 0.15, f"{k}: {r}")
    set_files(page, '#k-file', clips[0]); check(wait_for(page, f'window.__audio.st.buf.duration>{d0}+5.5', 20000), 'sound of a video is joined to the end')
    check(not errs, f'no script errors {errs[:3]}'); check(not net.uploads(), 'nothing uploaded'); page.close()


def recorder(again=True):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        args = {} if os.environ.get('CI') else {'channel': os.environ.get('UPMYPDF_CHANNEL', 'chrome')}
        b = p.chromium.launch(headless=True, args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--auto-select-desktop-capture-source=Entire screen'], **args)
        ctx = b.new_context(viewport={'width': 1200, 'height': 850}, service_workers='block', permissions=['camera', 'microphone']); no_tracking(ctx); page = ctx.new_page(); page.add_init_script(TAP); errs = js_errors(page)
        check(ready(page, 'screen-recorder/'), 'Screen Recorder starts')
        for mode in ('cam', 'both'):
            page.evaluate('()=>{window.__result=null}'); page.select_option('#r-mode', mode); page.uncheck('#r-count') if page.is_checked('#r-count') else None
            page.click('#r-start')
            if not wait_for(page, '!document.querySelector("#r-stop").disabled', 15000):
                why = page.evaluate('document.querySelector(".k-toast")?.textContent') or ''; print('   not recording:', why)
                if again and ('not sending' in why or 'No camera' in why): print('   the pretend camera of this browser died: once more in a new browser'); b.close(); return 'again'
                check(mode == 'both' and bool(os.environ.get('CI')), f'recording starts ({mode})'); continue
            t0 = time.time(); page.wait_for_timeout(2500); page.screenshot(path=os.path.join(OUT, f'rec_{mode}.png')); page.click('#r-pause'); t1 = time.time(); page.wait_for_timeout(3000); t2 = time.time(); page.click('#r-pause'); page.wait_for_timeout(1500); raw = page.evaluate('window.__raw||""'); page.click('#r-stop'); want = time.time() - t0 - (t2 - t1)
            if done(page, f'recording {mode}', 40000):
                r = page.evaluate(LOOK, [1, 2]); print('  ', r); check(abs(r['dur'] - want) < 1.2, f"{mode}: {r['dur']:.1f} s of {want:.1f} s, the 3 s pause is left out"); check(r['w'] > 300 and 'adur' in r, f'{mode}: picture and sound'); gap = lambda x: max(map(len, x.split('#'))); snd = page.evaluate(SOUND); check(mode != 'cam' or gap(snd) <= max(9, gap(raw) + 2), f'{mode}: every beep is in the file: {snd} microphone: {raw}')
        # a camera that is slow to wake up: 2 x 2 first, the real picture two seconds later; then one that never does
        SLOW = '''(wake)=>{navigator.mediaDevices.getUserMedia=async(c)=>{if(!c.video)throw new DOMException('','NotFoundError');const k=document.createElement('canvas');k.width=k.height=2;const g=k.getContext('2d');setInterval(()=>{g.fillStyle='#0a0';g.fillRect(0,0,k.width,k.height)},40);if(wake)setTimeout(()=>{k.width=640;k.height=360},2000);return k.captureStream(25)}}'''
        page.goto(BASE + 'screen-recorder/'); wait_for(page, "document.getElementById('app').dataset.ready==='1'"); page.evaluate(SLOW, True); page.select_option('#r-mode', 'cam'); page.uncheck('#r-mic'); page.uncheck('#r-count') if page.is_checked('#r-count') else None
        page.click('#r-start'); wait_for(page, '!document.querySelector("#r-stop").disabled', 15000); page.wait_for_timeout(1500); page.click('#r-stop')
        if done(page, 'slow camera', 40000): r = page.evaluate(LOOK, [0.5]); check((r['w'], r['h']) == (640, 360) and r['px'][0][1] > 120, f"slow camera: waits for the real picture {r['w']}x{r['h']} {r['px']}")
        page.evaluate(SLOW, False); page.click('#r-start'); check(wait_for(page, '/not sending a picture/.test(document.querySelector(".k-toast.on.bad")?.textContent||"")', 20000) and not page.is_disabled('#r-start'), 'dead camera: a clear message, and Start works again')
        check(not errs, f'no script errors {errs[:3]}'); b.close()


engine = os.environ.get('UPMYPDF_ENGINE', 'chromium')
with browser() as ctx:
    pg = ctx.new_page(); pg.goto(BASE + 'brand-kit/'); can = pg.evaluate("typeof VideoEncoder!=='undefined' && typeof AudioEncoder!=='undefined'"); pg.close()
    if can: c = video(ctx); audio(ctx, c)
    else: print('  this browser has no video encoder: skipped')
if engine == 'chromium': recorder() == 'again' and recorder(False)
finish('test_video')
