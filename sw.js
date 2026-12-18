// يعمل بلا إنترنت: ملفات التطبيق تُحفظ عند التثبيت، وملفات قراءة الصور (نحو 9 ميغا) مرة واحدة في مخزن منفصل.
// عند أي تعديل في ملفات التطبيق: زد رقم APP ليصل التحديث إلى الهاتف.
const APP = 'vegflow-phone-2', OCR = 'vegflow-phone-ocr-7.0.0';
const FILES = ['./', 'index.html', 'style.css', 'core.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(APP).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('vegflow-phone') && k !== APP && k !== OCR).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(r => {
    if (r.ok && url.pathname.includes('/ocr/')) { const copy = r.clone(); e.waitUntil(caches.open(OCR).then(c => c.put(e.request, copy))); }
    return r;
  })));
});
