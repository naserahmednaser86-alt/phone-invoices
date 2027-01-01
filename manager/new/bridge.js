// تطبيق المدير الجديد: الربط والخادم والتشفير في JavaScript (مكتبات تطبيق المدير نفسها ../../core.js و../view-core.js: التطبيق في مجلد manager/new داخل «نسخة المدير»)،
// والحساب كله في كود البرنامج (C#) على «نسخة الهاتف». لا شيء هنا يكتب في حسابات البرنامج.
// الربط بطريقة «شاشة المدير» نفسها (رمز الربط من البرنامج). في الآيفون كل تطبيق على الشاشة الرئيسية له ذاكرته وحده،
// فلا يرى هذا التطبيق ربط «نسخة المدير»: يُربط هنا برمز، ويصير في «شاشة المدير» هاتفاً مستقلاً.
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
  const VIEW = 'vegflow-manager-view';
  const linkOf = () => kv(VIEW, 'readonly', o => o.get('link'));
  const pendingOf = () => kv(VIEW, 'readonly', o => o.get('pending'));
  const bytesOf = a => Uint8Array.from(a);
  function sendBind(p) {
    const c = VC.decodeCode(p.code);
    return VC.bindFile(c, bytesOf(p.device), bytesOf(p.pub), p.name).then(b => VC.put({ url: c.url, token: c.token }, b.name, b.bytes));
  }
  let bindSent = 0;
  /** ينتظر رد البرنامج على طلب الربط: «linking» لم يصل بعد، «linked» تم، وإلا نص الرفض. */
  async function finishLink(p) {
    const c = VC.decodeCode(p.code), device = bytesOf(p.device);
    let r = null;
    try { r = await VC.get({ url: c.url, token: c.token }, VC.ackName(c.invite, device)); } catch (e) { r = null; }
    const ack = r && r.bytes && await VC.openAck(c, device, r.bytes, bytesOf(p.pub));
    if (!ack) {
      // لا رد بعد دقيقة: يُرسل الطلب نفسه مرة أخرى (البرنامج يجيب الهاتف نفسه بالرد نفسه)
      if (Date.now() - bindSent > 60 * 1000) { bindSent = Date.now(); await sendBind(p).catch(() => {}); }
      return 'linking';
    }
    if (!ack.Ok) { await kv(VIEW, 'readwrite', o => o.delete('pending')); return ack.Message || 'رُفض الربط. اطلب رمزاً جديداً.'; }
    const key = await VC.deviceKey(p.jwk, VC.unb64(ack.Public), c.invite, device);
    const link = { url: c.url, token: c.token, device: Array.from(device), key: Array.from(key), company: ack.Company || c.company, name: p.name, at: new Date().toISOString() };
    await kv(VIEW, 'readwrite', o => { o.put(link, 'link'); o.delete('pending'); });
    return 'linked';
  }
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
      const link = await linkOf().catch(() => null), pending = await pendingOf().catch(() => null);
      const at = await mine('readonly', o => o.get('at')).catch(() => null);
      return { linked: !!(link && link.device && link.key), linking: !!pending, name: link ? link.name || '' : '', company: link ? link.company || '' : '', at: at || '' };
    },
    /** الربط برمز «شاشة المدير» الذي يرسله صاحب البرنامج: «linking» أُرسل الطلب، وإلا نص الخطأ. */
    async link(text) {
      let c;
      try { c = VC.decodeCode(text); } catch (e) { return e.message; }
      if (Date.now() > c.expires) return 'انتهت صلاحية رمز الربط (24 ساعة). اطلب رمزاً جديداً.';
      const device = crypto.getRandomValues(new Uint8Array(16)), me = await VC.newPhoneKey();
      // يُحفظ الطلب أولاً ثم يُرسل: لا يُستهلك الرمز في البرنامج وليس عند الهاتف مفتاحه
      const p = { code: String(text).match(/VFV1\.[A-Za-z0-9_-]+/)[0], device: Array.from(device), jwk: me.jwk, pub: Array.from(me.pub), name: 'هاتف المدير (التطبيق الجديد)', at: Date.now() };
      try { await kv(VIEW, 'readwrite', o => o.put(p, 'pending')); } catch (e) { return 'تعذر الحفظ في ذاكرة التطبيق. افتح التطبيق من الشاشة الرئيسية وحاول مرة أخرى.'; }
      try { bindSent = Date.now(); await sendBind(p); }
      catch (e) { if (!e || e.code !== 'network') { await kv(VIEW, 'readwrite', o => o.delete('pending')); return e && e.message ? e.message : 'خطأ'; } }
      return 'linking';
    },
    /** يلغي طلب ربط لم يتم. */
    async cancelLink() { await kv(VIEW, 'readwrite', o => o.delete('pending')).catch(() => {}); },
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
      let link = await linkOf().catch(() => null);
      if (!link || !link.device) {
        const p = await pendingOf().catch(() => null);
        if (!p) return 'unlinked';
        const r = await finishLink(p).catch(e => e && e.message ? e.message : 'خطأ');
        if (r !== 'linked') return r === 'linking' ? 'linking' : 'link:' + r;
        link = await linkOf();
      }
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
