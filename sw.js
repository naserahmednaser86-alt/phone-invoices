// يعمل بلا إنترنت: ملفات التطبيق تُحفظ عند التثبيت، وملفات قراءة الصور (نحو 9 ميغا) مرة واحدة في مخزن منفصل.
// عند أي تعديل في ملفات التطبيق: زد رقم APP هنا وVERSION في app.js ليصل التحديث إلى الهاتف.
const APP = 'vegflow-phone-8', OCR = 'vegflow-phone-ocr-7.0.0';
const FILES = ['./', 'index.html', 'style.css', 'guard.js', 'core.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(APP).then(c => Promise.all(FILES.map(async f => {
    // الرقم في العنوان يمنع الموقع من تسليم نسخة قديمة محفوظة عنده
    const r = await fetch(`${f}?v=${APP}`, { cache: 'reload' });
    if (!r.ok) throw new Error(f);
    await c.put(f, r);
  }))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('vegflow-phone') && k !== APP && k !== OCR).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // من مخزني هذا التطبيق وحده: «نسخة المدير» على نفس العنوان وقد تكون بنسخة أخرى
  const mine = n => caches.open(n).then(c => c.match(e.request, { ignoreSearch: true }));
  e.respondWith(mine(APP).then(hit => hit || mine(OCR)).then(hit => hit || fetch(e.request).then(r => {
    if (r.ok && url.pathname.includes('/ocr/')) { const copy = r.clone(); e.waitUntil(caches.open(OCR).then(c => c.put(e.request, copy))); }
    return r;
  })));
});
