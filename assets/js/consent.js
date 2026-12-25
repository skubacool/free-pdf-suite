// Cookies only after a yes. Google Analytics and Google's ad code are not even loaded before the visitor agrees.
// The answer is kept in this browser (localStorage "upmypdf-consent") for a year and can be changed any time:
// every page footer gets a "Cookie settings" link, and any element with data-cookie-settings opens the same box.
(function () {
  'use strict';
  var KEY = 'upmypdf-consent', GA = 'G-DYVHYVYNEK', ADS = 'ca-pub-8101871352496283', YEAR = 31536e6;
  var TH = (document.documentElement.lang || '').slice(0, 2) === 'th';
  var W = TH ? {
    title: 'เราขอใช้คุกกี้ได้ไหม', text: 'คุกกี้ของ Google ช่วยให้เรานับจำนวนผู้ใช้และแสดงโฆษณาที่ทำให้เว็บนี้ฟรี ไฟล์ของคุณไม่เกี่ยวข้องและไม่ออกจากเครื่อง ไม่ยอมรับก็ใช้เครื่องมือได้ครบทุกอย่าง',
    no: 'ไม่ยอมรับ', yes: 'ยอมรับทั้งหมด', pick: 'เลือกเอง', save: 'บันทึก', stats: 'สถิติผู้ใช้ (Google Analytics)', ads: 'โฆษณา (Google AdSense)', more: 'นโยบายความเป็นส่วนตัว', link: 'ตั้งค่าคุกกี้', url: '/th/privacy-policy/', label: 'การใช้คุกกี้'
  } : {
    title: 'May we use cookies?', text: 'Google cookies let us count visitors and show the ads that keep this site free. Your files are never involved and never leave your device. Every tool works the same if you say no.',
    no: 'Reject all', yes: 'Accept all', pick: 'Choose', save: 'Save', stats: 'Visitor statistics (Google Analytics)', ads: 'Ads (Google AdSense)', more: 'Privacy policy', link: 'Cookie settings', url: '/privacy-policy/', label: 'Cookie choices'
  };
  var framed = window.top !== window.self, box = null, back = null;

  function read() {
    try { var c = JSON.parse(localStorage.getItem(KEY)); return c && Date.now() - c.at < YEAR ? c : null; } catch (_) { return null; }
  }
  // the browser's own "do not sell or share" signal counts as a no until the visitor chooses otherwise
  function choice() { var c = read(); return c || (navigator.globalPrivacyControl ? { stats: false, ads: false, gpc: true } : null); }
  function script(src, cross) { var s = document.createElement('script'); s.async = true; s.src = src; if (cross) s.crossOrigin = 'anonymous'; document.head.appendChild(s); }
  function forget(re) {
    var host = location.hostname.split('.');
    document.cookie.split(';').forEach(function (c) {
      var n = c.split('=')[0].trim(); if (!re.test(n)) return;
      document.cookie = n + '=; Max-Age=0; path=/';
      for (var i = 0; i < host.length - 1; i++) document.cookie = n + '=; Max-Age=0; path=/; domain=.' + host.slice(i).join('.');
    });
  }
  // the title the page came with: a tool may later show a file's name there, which must never reach Google
  var TITLE = (document.querySelector('meta[property="og:title"]') || {}).content || 'upmypdf';
  function apply(c) {
    if (c && (c.stats || c.ads) && !window.gtag && !window.adsbygoogle && document.title.indexOf(' — PDF Editor') > 0) document.title = TITLE;
    if (c && c.stats && !window.gtag) {
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      window.gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: c.ads ? 'granted' : 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
      window.gtag('js', new Date());
      window.gtag('config', GA, { page_title: TITLE, page_location: location.origin + location.pathname, allow_google_signals: false, allow_ad_personalization_signals: false });
      script('https://www.googletagmanager.com/gtag/js?id=' + GA);
    }
    if (c && c.ads && !window.adsbygoogle) {
      // ads that do not follow people around: personalised ones need a consent tool certified by Google
      window.adsbygoogle = []; window.adsbygoogle.requestNonPersonalizedAds = 1;
      script('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + ADS, true);
    }
    if (!c || !c.stats) forget(/^_ga(_|$)|^_gid$|^_gat/);
    if (!c || !c.ads) forget(/^__(gads|gpi|eoi)/);
  }
  function save(stats, ads) {
    var loaded = (window.gtag && !stats) || (window.adsbygoogle && !ads);
    try { localStorage.setItem(KEY, JSON.stringify({ stats: stats, ads: ads, at: Date.now() })); } catch (_) { /* storage blocked: the answer holds for this page */ }
    close(); apply({ stats: stats, ads: ads });
    if (loaded) location.reload(); // code that is already running can only be stopped by a fresh page
  }
  function close() { if (box) box.remove(); box = null; if (back && back.isConnected) back.focus(); back = null; }

  var CSS = '#ck{position:fixed;z-index:99999;left:16px;bottom:16px;width:400px;max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);overflow:auto;box-sizing:border-box;background:#fff;color:#0f172a;border:1px solid #cbd5e1;border-top:3px solid #1F5FBF;border-radius:14px;box-shadow:0 12px 40px rgba(15,23,42,.22);padding:16px 18px;font:14px/1.55 "IBM Plex Sans Thai","IBM Plex Sans",system-ui,sans-serif;text-align:left}'
    + '#ck b{display:block;font-size:16px;margin-bottom:4px}#ck p{margin:0;color:#334155}#ck a{color:#184C99;text-decoration:underline}'
    + '#ck .r{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}#ck button{flex:1 1 104px;min-height:44px;border-radius:10px;border:1px solid #1F5FBF;background:#fff;color:#184C99;font:600 14px/1.2 inherit;font-family:inherit;padding:8px 10px;cursor:pointer}'
    + '#ck button.y,#ck button.n{background:#1F5FBF;color:#fff}#ck button:focus-visible,#ck a:focus-visible,#ck input:focus-visible{outline:3px solid #93b7ea;outline-offset:2px}'
    + '#ck label{display:flex;gap:10px;align-items:center;min-height:40px;color:#0f172a;cursor:pointer}#ck input{width:20px;height:20px;accent-color:#1F5FBF;margin:0}#ck [hidden]{display:none}'
    + '.ck-link{background:none;border:0;padding:0;font:inherit;color:inherit;cursor:pointer}.ck-link:hover{text-decoration:underline}@media print{#ck{display:none}}';

  function ask(options) {
    if (box) return;
    var c = read() || {};
    box = document.createElement('div'); box.id = 'ck'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', W.label);
    box.innerHTML = '<b>' + W.title + '</b><p>' + W.text + ' <a href="' + W.url + '">' + W.more + '</a></p>'
      + '<div data-o hidden style="margin-top:8px"><label><input type="checkbox" data-s>' + W.stats + '</label><label><input type="checkbox" data-a>' + W.ads + '</label></div>'
      + '<div class="r"><button type="button" class="n">' + W.no + '</button><button type="button" class="y">' + W.yes + '</button><button type="button" class="p">' + W.pick + '</button></div>';
    var q = function (s) { return box.querySelector(s); };
    q('[data-s]').checked = !!c.stats; q('[data-a]').checked = !!c.ads;
    var open = function () { q('[data-o]').hidden = false; q('.p').textContent = W.save; };
    if (options) open();
    q('.n').onclick = function () { save(false, false); };
    q('.y').onclick = function () { save(true, true); };
    q('.p').onclick = function () { if (q('[data-o]').hidden) { open(); q('[data-s]').focus(); } else save(q('[data-s]').checked, q('[data-a]').checked); };
    box.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Escape' && choice()) close(); });
    document.body.appendChild(box);
    if (options) q('[data-s]').focus();
  }
  function ready() {
    if (framed) return; // a tool shown inside the Creative Studio: its host page asks
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    var a = document.querySelector('footer a[href*="privacy-policy"]');
    if (a && !document.querySelector('footer [data-cookie-settings]')) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'ck-link'; b.setAttribute('data-cookie-settings', ''); b.textContent = W.link; a.after(document.createTextNode(' '), b);
    }
    document.addEventListener('click', function (e) { var t = e.target.closest && e.target.closest('[data-cookie-settings]'); if (t) { e.preventDefault(); back = t; if (box) box.remove(); box = null; ask(true); } });
    if (!choice()) ask(false);
  }
  apply(choice());
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
