// يعمل بلا إنترنت. عند أي تعديل في ملفات التطبيق أو في ../core.js و../style.css: زد رقم APP هنا وVERSION في app.js.
const APP = 'vegflow-manager-11';
const FILES = ['./', 'index.html', 'style.css', 'core.js', 'app.js', 'view-core.js', 'view-text.js', 'view.js', '../guard.js', '../core.js', '../style.css', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(APP).then(c => Promise.all(FILES.map(async f => {
    // الرقم في العنوان يمنع الموقع من تسليم نسخة قديمة محفوظة عنده
    const r = await fetch(`${f}?v=${APP}`, { cache: 'reload' });
    if (!r.ok) throw new Error(f);
    await c.put(f, r);
  }))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('vegflow-manager') && k !== APP).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // من مخزن هذا التطبيق وحده: «فواتير الهاتف» على نفس العنوان وقد تكون بنسخة أخرى
  e.respondWith(caches.open(APP).then(c => c.match(e.request, { ignoreSearch: true })).then(hit => hit || fetch(e.request)));
});
