// تطبيق المدير الجديد: الربط والخادم والتشفير في JavaScript (مكتبات تطبيق المدير نفسها ../core.js و../manager/view-core.js)،
// والحساب كله في كود البرنامج (C#) على «نسخة الهاتف». لا شيء هنا يكتب في حسابات البرنامج.
// الربط هو ربط «شاشة المدير» المحفوظ على الهاتف نفسه (الموقع نفسه): لا رمز ربط جديد.
'use strict';
(function () {
  const P = window.PhoneCore, VC = window.ViewCore;
  const COPY = 9, REQUEST = 8;
  const open = (name, store) => new Promise((ok, no) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(store);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  async function kv(name, mode, f) {
    const t = (await open(name, 'kv')).transaction('kv', mode), q = f(t.objectStore('kv'));
    return new Promise((ok, no) => { t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); });
  }
  const linkOf = () => kv('vegflow-manager-view', 'readonly', o => o.get('link'));
  const mine = (mode, f) => kv('vegflow-new-manager', mode, f);
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  async function pipe(bytes, stream) {
    const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
    return new Uint8Array(await out.arrayBuffer());
  }
  /** يفتح النسخة إن كانت لهذا الهاتف بمفتاحه، وإلا null (لا يكشف سبب الرفض). */
  async function unseal(bytes, link) {
    try {
      const h = P.head(bytes);
      if (h.kind !== COPY || !same(h.id, Uint8Array.from(link.device))) return null;
      const key = await crypto.subtle.importKey('raw', Uint8Array.from(link.key), 'AES-GCM', false, ['decrypt']);
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(21, 33), additionalData: bytes.subarray(0, 21) }, key, bytes.subarray(33));
      return await pipe(new Uint8Array(plain), new DecompressionStream('gzip'));
    } catch (e) { return null; }
  }
  let ready = null, asked = 0, skew = 0, deskSeen = null;
  const serverNow = () => Date.now() + skew;
  async function ask(link) {
    // الهاتف يطلب النسخة (لا تُرسل إلا إذا سمح بها صاحب البرنامج لهذا الهاتف)
    const device = Uint8Array.from(link.device);
    const bytes = await P.sealFile(REQUEST, device, Uint8Array.from(link.key), { Kind: 'refresh', At: new Date().toISOString(), Copy: true });
    await VC.put(link, 'req.' + VC.hex(device), bytes);
    asked = Date.now();
  }
  window.vf = {
    today() { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); },
    async state() {
      const link = await linkOf().catch(() => null);
      const at = await mine('readonly', o => o.get('at')).catch(() => null);
      return { linked: !!(link && link.device && link.key), name: link ? link.name || '' : '', company: link ? link.company || '' : '', at: at || '' };
    },
    /** آخر نسخة محفوظة على الهاتف (تفتح بلا إنترنت). */
    async saved() {
      const link = await linkOf().catch(() => null), sealed = await mine('readonly', o => o.get('copy')).catch(() => null);
      if (!link || !sealed) return null;
      return ready = await unseal(sealed, link);
    },
    /**
     * يسأل الخادم: «new» وصلت نسخة أحدث (تُقرأ بـ take)، «same» لم يتغير شيء، «wait» لم تصل نسخة بعد،
     * «unlinked» لا ربط على هذا الهاتف، «bad» نسخة لا تُفتح، وإلا نص الخطأ.
     */
    async pull() {
      const link = await linkOf().catch(() => null);
      if (!link || !link.device) return 'unlinked';
      const mod = await mine('readonly', o => o.get('mod')).catch(() => null);
      try {
        if (!mod || Date.now() - asked > 10 * 60 * 1000) await ask(link);
        const r = await VC.get(link, 'db.' + VC.hex(Uint8Array.from(link.device)), undefined, mod || undefined);
        if (r.now) skew = Date.parse(r.now) - Date.now();
        deskSeen = r.deskSeen || deskSeen;
        if (r.same) return 'same';
        if (!r.bytes) return 'wait';
        const plain = await unseal(r.bytes, link);
        if (!plain) return 'bad';
        await mine('readwrite', o => { o.put(r.bytes, 'copy'); o.put(r.modified, 'mod'); o.put(r.modified || new Date().toISOString(), 'at'); });
        ready = plain;
        return 'new';
      } catch (e) {
        if (e && e.code === 'not_found') { if (Date.now() - asked > 60 * 1000) await ask(link).catch(() => {}); return 'wait'; }
        return e && e.message ? e.message : 'خطأ';
      }
    },
    take() { const b = ready; ready = null; return b; },
    /** هل البرنامج على الكمبيوتر متصل الآن (آخر اتصال له بالخادم خلال دقيقتين). */
    deskOn() { return !!deskSeen && serverNow() - Date.parse(deskSeen) < 2 * 60 * 1000; },
    async share(title, text) {
      if (navigator.share) { try { await navigator.share({ title, text }); return true; } catch (e) { return false; } }
      try { await navigator.clipboard.writeText(text); return true; } catch (e) { return false; }
    },
    print() { window.print(); },
    hidden() { return document.hidden; },
    /** لغة التطبيق: تُحفظ على الهاتف. v فارغة = قراءة فقط. */
    lang(v) { if (v) localStorage.setItem('vf-new-manager-lang', v); return localStorage.getItem('vf-new-manager-lang') || 'ar'; }
  };
})();
