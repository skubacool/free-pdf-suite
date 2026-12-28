/* upmypdf service worker — offline-capable, but update-safe.
 * Strategy:
 *  - Same-origin (pages, app.js, tailwind.css, icons): NETWORK-FIRST so every
 *    deploy is picked up immediately; fall back to cache only when offline.
 *  - libraries (the site's copies and jsdelivr, version-pinned): cache-first for speed/offline.
 * This avoids the classic PWA trap where cache-first serves stale app.js forever. */
const CACHE = 'upmypdf-v15';
const CORE = [
  '/',
  '/offline.html',
  '/app.js?v=57',
  '/tailwind.css?v=12',
  '/assets/js/consent.js?v=1',
  '/assets/home.css?v=1',
  '/assets/icons.svg?v=1',
  '/fonts/ui/IBMPlexSansThai-400.woff2',
  '/fonts/ui/IBMPlexSansThai-700.woff2',
  '/manifest.webmanifest',
  '/favicon.png',
  '/icon-192.png',
  '/apple-touch-icon.png',
  '/assets/vendor/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js',
  '/assets/vendor/npm/pdfjs-dist@3.11.174/build/pdf.min.js',
  '/assets/vendor/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js',
  '/assets/vendor/npm/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js',
  '/assets/vendor/npm/jszip@3.10.1/dist/jszip.min.js',
  '/assets/vendor/npm/mammoth@1.6.0/mammoth.browser.min.js',
];
// Tools that need no connection at all: kept on the device after the first visit (see src/topbar.js).
const LIGHT = ['baht-text', 'tax-calculator', 'date-calculator', 'land-area-converter', 'thai-keyboard-fixer', 'text-tools', 'loan-calculator', 'percentage-calculator', 'unit-converter', 'password-generator', 'income-tax-calculator', 'overtime-severance-calculator', 'electricity-cost-calculator', 'fuel-cost-calculator', 'random-picker', 'online-timer', 'meeting-time-planner', 'savings-calculator', 'gpa-calculator', 'bmi-calculator'];
const keep = (u) => fetch(new Request(u, { mode: u.startsWith('http') ? 'cors' : 'same-origin' })).then((r) => ((r && (r.ok || r.type === 'opaque')) ? caches.open(CACHE).then((c) => c.put(u, r)) : null)).catch(() => null);

self.addEventListener('message', (e) => {
  const l = e.data && e.data.keep; if (l !== 'en' && l !== 'th') return;
  const p = l === 'th' ? '/th/' : '/';
  e.waitUntil((async () => { for (const u of [p, `/assets/tools-${l}.json?v=1`, '/assets/studio.css?v=2', '/assets/apps.css?v=4', '/assets/js/everyday.js?v=2', '/assets/js/pdfjs4.js', ...LIGHT.map((x) => `${p}${x}/`)]) if (!(await caches.match(u))) await keep(u); })());
});

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then(() => Promise.all(CORE.map(keep)))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => /^upmypdf-v/.test(k) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Version-pinned CDN libraries are immutable — cache-first.
  if (url.host === 'cdn.jsdelivr.net' || url.pathname.startsWith('/assets/vendor/npm/')) {
    e.respondWith(
      caches.match(req).then((cached) => cached ||
        fetch(req).then((r) => {
          if (r && (r.ok || r.type === 'opaque')) { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); }
          return r;
        }))
    );
    return;
  }

  // Hosted font files never change once published — cache-first, so a font is
  // downloaded once per device and then works instantly (and offline).
  if (url.origin === location.origin && /\/fonts\/[^/]+\.(ttf|otf)$/i.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then((cached) => cached ||
        fetch(req).then((r) => {
          if (r && r.ok) { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); }
          return r;
        }))
    );
    return;
  }

  // Same-origin (pages, app.js, tailwind.css, icons): network-first so deploys
  // are live instantly; fall back to cache (then a page that says so) when offline.
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(req)
        .then((r) => { if (r && r.ok) { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); } return r; })
        .catch(() => caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then((r) => r || (req.mode === 'navigate' ? caches.match('/offline.html') : undefined)))
    );
  }
});
