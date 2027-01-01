// «شاشة المدير» بلا واجهة: رمز الربط، والتشفير، والخادم، والبحث والمجاميع. للعرض فقط: لا شيء هنا يكتب في حسابات البرنامج.
// نفس الصيغة في src/VegFlow.Services/Phone/ManagerView.cs: أي تغيير هنا يلزم هناك.
// يعمل في المتصفح وفي Node (للاختبارات).
(function (root) {
  'use strict';
  const P = root.PhoneCore || require('../core.js');
  const SNAPSHOT = 5, BIND = 6, ACK = 7, REQUEST = 8;
  const enc = new TextEncoder();
  const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  const b64 = b => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const URL_OK = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec\/?$/;

  // ---------------------------------------------------------------- رمز الربط
  /** «VFV1.» + base64url(JSON). يقبل الرمز وحده أو نصاً فيه الرمز (رسالة واتساب كاملة). */
  function decodeCode(text) {
    const m = String(text || '').match(/VFV1\.([A-Za-z0-9_-]{40,})/);
    if (!m) throw new Error('هذا ليس رمز ربط شاشة المدير. انسخ الرمز كاملاً كما أرسله صاحب البرنامج.');
    let p;
    try {
      let s = m[1].replace(/-/g, '+').replace(/_/g, '/');
      s += '='.repeat((4 - s.length % 4) % 4);
      p = JSON.parse(new TextDecoder().decode(unb64(s)));
    } catch (e) { throw new Error('الرمز ناقص أو تالف. انسخه كاملاً من جديد.'); }
    if (!p || p.v !== 1 || !URL_OK.test(p.u || '') || typeof p.t !== 'string' || !p.i || !p.s || !p.e) throw new Error('الرمز ناقص أو تالف. انسخه كاملاً من جديد.');
    const invite = unb64(p.i), secret = unb64(p.s);
    if (invite.length !== 16 || secret.length !== 32) throw new Error('الرمز ناقص أو تالف. انسخه كاملاً من جديد.');
    return { url: p.u, token: p.t, invite, secret, expires: p.e, company: p.c || '' };
  }

  // ---------------------------------------------------------------- المفاتيح
  async function hkdf(ikm, salt, info) {
    const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode(info) }, k, 256));
  }
  const inviteKey = (invite, secret) => hkdf(secret, invite, 'VegFlow.View.Invite.v1');
  /**
   * مفتاح مؤقت للربط. يُحفظ بصيغة JWK حتى يصل الرد ثم يُمسح: حفظ CryptoKey نفسه في IndexedDB يفشل في بعض متصفحات الآيفون
   * (Chrome وEdge)، والمفتاح الناتج للهاتف يُحفظ على أي حال في ذاكرة التطبيق المحمية بقفل الهاتف.
   */
  async function newPhoneKey() {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    return { privateKey: pair.privateKey, jwk: await crypto.subtle.exportKey('jwk', pair.privateKey), pub: new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)) };
  }
  async function deviceKey(privateKey, deskPub, invite, device) {
    if (privateKey && privateKey.kty) privateKey = await crypto.subtle.importKey('jwk', privateKey, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    const desk = await crypto.subtle.importKey('raw', deskPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: desk }, privateKey, 256));
    const salt = new Uint8Array(32); salt.set(invite); salt.set(device, 16);
    return hkdf(shared, salt, 'VegFlow.View.Device.v1');
  }

  // ---------------------------------------------------------------- الملفات
  const bindName = (invite, device) => `bind.${hex(invite)}.${hex(device)}`;
  const ackName = (invite, device) => `ack.${hex(invite)}.${hex(device)}`;
  const snapName = device => `snap.${hex(device)}`;
  async function bindFile(code, device, pub, name) {
    return { name: bindName(code.invite, device), bytes: await P.sealFile(BIND, code.invite, await inviteKey(code.invite, code.secret), { Device: b64(device), Public: b64(pub), Name: String(name || '').trim().slice(0, 60) }) };
  }
  /** يفتح الملف إن كان من النوع والمعرّف المتوقعين، وإلا null. */
  async function openAs(bytes, kind, id, key) {
    let h;
    try { h = P.head(bytes); } catch (e) { return null; }
    if (h.kind !== kind || !same(h.id, id)) return null;
    try { return await P.openFile(bytes, key); } catch (e) { return null; }
  }
  /** رد البرنامج، إن كان لهذا الهاتف بمفتاحه هو (لا رد هاتف آخر بالرمز نفسه). */
  async function openAck(code, device, bytes, pub) {
    const a = await openAs(bytes, ACK, code.invite, await inviteKey(code.invite, code.secret));
    if (!a) return null;
    if (a.Device != null && a.Device !== b64(device)) return null;
    if (a.Ok && (a.Device !== b64(device) || (pub && a.PhonePublic !== b64(pub)))) return null;
    return a;
  }
  const openSnap = (device, key, bytes) => openAs(bytes, SNAPSHOT, device, key);
  /** docs: المستندات المطبوعة التي ينتظرها الهاتف (3 على الأكثر، كما يقبل البرنامج). */
  /** حد الخادم لطلب الهاتف (بعد base64)، مع هامش. */
  const MAX_REQUEST = 4000;
  /**
   * ops: عمليات «تسجيل تحصيل» و«تسجيل مصروف» التي لم تصل حالتها (3 على الأكثر). إن كبر الملف عن حد الخادم
   * تُؤجَّل آخر العمليات ثم المستندات للطلب التالي. sent: أرقام العمليات التي حملها الطلب.
   */
  async function requestFile(device, key, kind, now, docs, ops, stats) {
    const at = now || new Date();
    let d = (docs || []).slice(0, 3).map(w => ({ Doc: w.Doc, Id: w.Id || null, Ver: w.Ver || null }));
    let o = (ops || []).slice(0, MAX_OPS).map(wireOp);
    for (;;) {
      const body = { Kind: kind, At: at.toISOString() };
      if (d.length) body.Docs = d;
      if (o.length) body.Ops = o;
      if (stats && stats.From && stats.To) { body.StatsFrom = stats.From; body.StatsTo = stats.To; }
      // ملف طلب واحد لكل هاتف يُستبدل: لا تتراكم الملفات في الخادم
      const bytes = await P.sealFile(REQUEST, device, key, body);
      if (b64(bytes).length <= MAX_REQUEST || (!o.length && !d.length)) return { name: `req.${hex(device)}`, bytes, sent: o.map(x => x.Id) };
      if (o.length > 1) o = o.slice(0, -1); else if (d.length) d = d.slice(0, -1); else o = [];
    }
  }

  // ---------------------------------------------------------------- التسجيل من الهاتف (تحصيل ومصروف، بصلاحية من البرنامج)
  const MAX_OPS = 3, NOTE_MAX = 100, REF_MAX = 30;
  const COLLECT = 'collect', EXPENSE = 'expense';
  const OP_WAIT = 0, OP_DONE = 1, OP_REFUSED = 2, OP_WARNING = 3;
  const canCollect = s => !!(s && s.Show && s.Show.Collections && s.Show.AddCollections && s.Lists && s.Lists.Customers.length);
  const canSpend = s => !!(s && s.Show && s.Show.Treasury && s.Show.AddExpenses && s.Lists && s.Lists.Categories.length);
  const clip = (t, n) => { const v = String(t == null ? '' : t).replace(/[\u0000-\u001f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim(); return v ? Array.from(v).slice(0, n).join('') : null; };
  /** رقم ثابت للعملية: هو رقم الدفعة أو المصروف في البرنامج، فلا تُسجَّل مرتين مهما أُرسلت. */
  function newId(rand) {
    const b = rand ? rand(16) : crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const x = Array.from(b, v => v.toString(16).padStart(2, '0')).join('');
    return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
  }
  /** الحقول التي يقرؤها البرنامج فقط (ViewOp). */
  function wireOp(op) {
    const w = { Id: op.Id, Kind: op.Kind, Date: op.Date, Amount: money(op.Amount), Notes: clip(op.Notes, NOTE_MAX) };
    if (op.Kind === COLLECT) Object.assign(w, { CustomerId: op.CustomerId, InvoiceId: op.InvoiceId || null, Method: op.Method, CourierId: op.Method === 0 ? op.CourierId || null : null, Reference: clip(op.Reference, REF_MAX) });
    else Object.assign(w, { Category: op.Category, From: op.From, CourierId: op.From === 0 ? op.CourierId || null : null, SectionId: op.SectionId || null });
    if (op.Confirm) w.Confirm = true;
    return w;
  }
  /** الفواتير المفتوحة لمطعم مما وصل الهاتف (الأقدم أولاً). */
  const openInvoices = (s, customerId) => {
    if (!customerId) return [];
    return (s.Invoices || []).filter(i => i.CustomerId === customerId && left(i) > 0.0005).sort((a, b) => a.Date < b.Date ? -1 : a.Date > b.Date ? 1 : 0);
  };
  /** ما ينقص النموذج قبل إرساله (نص عربي يترجمه الهاتف)، أو null. نفس شروط البرنامج، والبرنامج يفحصها من جديد. */
  function opProblem(s, op, today) {
    if (!op.Date || op.Date > today) return 'التاريخ بعد اليوم.';
    if (s.From && op.Date < s.From) return 'التاريخ أقدم من المدة المسموحة لهذا الهاتف.';
    if (!(op.Amount > 0)) return 'اكتب المبلغ.';
    if (op.Kind === COLLECT) {
      if (!s.Lists.Customers.some(c => c.Id === op.CustomerId)) return 'اختر المطعم.';
      if (op.Method === 0 && !s.Lists.Couriers.some(c => c.Id === op.CourierId)) return 'اختر المندوب الذي استلم الكاش.';
      if (op.InvoiceId) {
        const inv = openInvoices(s, op.CustomerId).find(i => i.Id === op.InvoiceId);
        if (!inv) return 'الفاتورة المختارة ليست فاتورة مفتوحة لهذا المطعم.';
        if (op.Amount > left(inv) + 0.0005) return 'المبلغ أكبر من المتبقي على الفاتورة.';
      }
      return null;
    }
    if (!s.Lists.Categories.some(c => c.Value === op.Category)) return 'اختر نوع المصروف.';
    if (!s.Lists.PaidFrom.some(c => c.Value === op.From)) return 'اختر جهة الدفع.';
    if (op.From === 0 && !s.Lists.Couriers.some(c => c.Id === op.CourierId)) return 'اختر المندوب الذي دفع المصروف.';
    if (op.Category === 17 && s.Lists.Sections.length && !s.Lists.Sections.some(c => c.Id === op.SectionId)) return 'اختر قسم المصروف التشغيلي.';
    return null;
  }
  /** يضع في العمليات المحفوظة ما وصل من البرنامج. تحذير قديم بعد تأكيد المدير لا يُرجعها. يعيد true إن تغيّر شيء. */
  function takeOps(list, states) {
    let changed = false;
    for (const st of states || []) {
      const x = list.find(o => o.Op.Id === st.Id);
      if (!x) continue;
      if (st.State === OP_WARNING && x.Op.Confirm && x.WarnAt === st.At) continue;
      if (x.State === st.State && x.Message === (st.Message || null) && x.At === st.At) continue;
      Object.assign(x, { State: st.State, Message: st.Message || null, Text: st.Text || null, At: st.At });
      if (st.State === OP_WARNING) { x.WarnAt = st.At; x.Op.Confirm = false; }
      changed = true;
    }
    return changed;
  }
  /** ما يُرسل الآن: المنتظِر (الأقدم أولاً). */
  /** ما يبقى على الهاتف حين يُمسح الربط: كل عملية لم يحسمها البرنامج، لتُرسل من جديد بعد الربط. */
  const keepOnWipe = list => list.filter(o => o.State === OP_WAIT || o.State === OP_WARNING).map(o => Object.assign({}, o, { Sent: false }));
  const opsToSend = list => list.filter(o => o.State === OP_WAIT).sort((a, b) => a.MadeAt - b.MadeAt).map(o => o.Op);

  // ---------------------------------------------------------------- المستندات المطبوعة (يجهّزها البرنامج بكود طباعته)
  /** بصمة قصيرة لما يراه الهاتف من المستند: تتغير بتغيّر بياناته، فيُطلب المطبوع من جديد. حروف وأرقام فقط. */
  function verOf(x) {
    const s = JSON.stringify(x);
    let a = 0x811c9dc5, b = 0x9747b28c;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619) >>> 0;
      b = Math.imul(b ^ c, 2246822507) >>> 0;
    }
    return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
  }
  /** ما يُطلب لفاتورة (kind = 'invoice') أو لتقرير وكشف. null: لا يُطبع (تقرير مقصوص بلا أعمدة الربح). */
  function wantOf(x, kind) {
    if (!x) return null;
    if (kind === 'invoice') return { Doc: 'invoice', Id: x.Id, Ver: verOf([x.Number, x.Manual, x.Date, x.Due, x.Customer, x.CustomerEn, x.Branch, x.Language, x.Total, x.Paid, x.Notes, x.Lines]) };
    if (!x.Printable || !x.Doc) return null;
    return { Doc: x.Doc, Id: x.Doc === 'statement' ? x.Subject || null : null, Ver: verOf([x.Title, x.Subtitle, x.Columns, x.Rows, x.Totals, x.Summary]) };
  }
  const docKey = w => w.Doc + ':' + (w.Id || '');

  // ---------------------------------------------------------------- الخادم
  /** طلب واحد للخادم. send: للاختبارات (بدل fetch). */
  async function call(link, action, body, send) {
    let j;
    // مهلة: اتصال عالق لا يوقف زر «تحديث» إلى الأبد
    const stop = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = stop && setTimeout(() => stop.abort(), 30000);
    try {
      const r = await (send || fetch)(link.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ action, token: link.token }, body || {})), redirect: 'follow', cache: 'no-store', signal: stop ? stop.signal : undefined });
      if (!r.ok) throw new Error('http');
      j = await r.json();
    } catch (e) { throw Object.assign(new Error('تعذر الاتصال. تحقق من الإنترنت ثم حاول مرة أخرى.'), { code: 'network' }); }
    finally { if (timer) clearTimeout(timer); }
    if (j && j.ok) return j;
    const why = j && j.error;
    throw Object.assign(new Error(why === 'unauthorized' ? 'ربط هذا الهاتف لم يعد صالحاً. اطلب رمز ربط جديداً.' : why === 'not_initialized' ? 'الخادم لم يُجهَّز بعد من البرنامج.'
      : why === 'limit' ? 'طلبات كثيرة الآن. حاول بعد قليل.' : 'خطأ في الخادم. حاول بعد قليل.'), { code: why || 'server' });
  }
  async function put(link, name, bytes, send) {
    const j = await call(link, 'put', { name, b64: b64(bytes) }, send);
    return { deskSeen: j.deskSeen || null, now: j.now || null };
  }
  /** since: وقت آخر نسخة عند الهاتف. الخادم 3 يرد same بلا محتوى إن لم يتغير الملف، والأقدم يتجاهلها ويعيد الملف. */
  async function get(link, name, send, since) {
    const j = await call(link, 'get', since ? { name, since } : { name }, send);
    return { bytes: j.b64 ? unb64(j.b64) : null, same: !!j.same, modified: j.modified || null, deskSeen: j.deskSeen || null, now: j.now || null };
  }

  // ---------------------------------------------------------------- إحصائية الشاشة الأولى (أرقام البرنامج كما هي)
  /** أشهر الإحصائية، الأحدث أولاً: فترة تبدأ أول الشهر وتنتهي آخره (أو اليوم للشهر الحالي). */
  const statMonths = s => (s && s.Stats || []).filter(x => x.From.slice(8) === '01' && x.From.slice(0, 7) === x.To.slice(0, 7))
    .filter((x, i, a) => a.findIndex(y => y.From === x.From) === i).sort((a, b) => b.From.localeCompare(a.From));
  /** أرقام فترة بعينها إن حسبها البرنامج. */
  const statOf = (s, from, to) => (s && s.Stats || []).find(x => x.From === from && x.To === to) || null;

  // ---------------------------------------------------------------- العرض
  const money = n => { const v = Math.round((Math.abs(n || 0) + Number.EPSILON) * 1000) / 1000; return n < 0 ? -v || 0 : v; };
  const sum = (list, f) => money(list.reduce((a, x) => a + (f(x) || 0), 0));
  // النصوص تصل من البرنامج نفسه (StateText وMethodText وFromText من Labels.cs). هذه احتياط فقط، بنفس كلماته
  const METHODS = { 0: 'كاش للمندوب', 1: 'كاش للخزنة', 2: 'تحويل بنكي', 3: 'استلمها صاحب الشركة' };
  const PAID_FROM = { 0: 'من عُهدة المندوب', 1: 'من الخزنة', 2: 'من البنك', 3: 'من صاحب الشركة مباشرة' };
  /** PaymentState في البرنامج. */
  const STATES = { 0: 'مدفوعة', 1: 'غير مستحقة بعد', 2: 'مستحقة اليوم', 3: 'متأخرة', 4: 'مسودة' };
  const stateText = i => i.StateText || STATES[i.State] || '';
  const methodText = p => p.MethodText || METHODS[p.Method] || '';
  const fromText = p => p.FromText || PAID_FROM[p.From] || '';
  const left = i => money(i.Total - i.Paid);
  const norm = s => P.norm(String(s || ''));
  const inRange = (d, from, to) => (!from || d >= from) && (!to || d <= to);

  function findInvoices(s, q, from, to, onlyOpen) {
    const k = norm(q), digits = P.digits(String(q || '')).trim();
    return (s.Invoices || []).filter(i => inRange(i.Date, from, to) && (!onlyOpen || left(i) > 0) && (!k ||
      norm(i.Customer).includes(k) || norm(i.CustomerEn).includes(k) || norm(i.Branch).includes(k) ||
      (digits && (String(i.Number).includes(digits) || String(i.Manual || '').includes(digits))) || i.Lines.some(l => norm(l.Item).includes(k))));
  }
  function findPurchases(s, q, from, to) {
    const k = norm(q);
    return (s.Purchases || []).filter(p => inRange(p.Date, from, to) && (!k || norm(p.Supplier).includes(k) || norm(p.Courier).includes(k) || norm(p.Notes).includes(k) || p.Lines.some(l => norm(l.Item).includes(k))));
  }
  function findCosts(s, q, from, to) {
    const k = norm(q);
    return (s.Costs || []).filter(c => inRange(c.Date, from, to) && (!k || norm(c.Title).includes(k) || norm(c.Supplier).includes(k) || norm(c.Notes).includes(k) || norm(c.FromText).includes(k)));
  }
  function findPayments(s, q, from, to) {
    const k = norm(q), digits = P.digits(String(q || '')).trim();
    return (s.Payments || []).filter(p => inRange(p.Date, from, to) && (!k || norm(p.Customer).includes(k) || norm(p.Courier).includes(k) || norm(p.Reference).includes(k) || (digits && String(p.Invoice || '').includes(digits))));
  }
  const totals = {
    invoices: list => ({ Count: list.length, Total: sum(list, i => i.Total), Paid: sum(list, i => i.Paid), Left: sum(list, left) }),
    purchases: (list, costs) => ({ Count: list.length, Total: sum(list, p => p.Total), Costs: sum(costs || [], c => c.Amount) }),
    payments: list => {
      const by = {};
      // المجموع بالطريقة نفسها كما في البرنامج («وُرّد للخزنة» يظهر على الدفعة وحدها، وليس معروفاً لكل كاش)
      for (const p of list) { const m = METHODS[p.Method] || methodText(p); by[m] = money((by[m] || 0) + p.Amount); }
      return { Count: list.length, Total: sum(list, p => p.Amount), ByMethod: by };
    }
  };
  /** يجمع القائمة بالأيام، الأحدث أولاً. */
  function byDay(list) {
    const m = new Map();
    for (const x of list) { if (!m.has(x.Date)) m.set(x.Date, []); m.get(x.Date).push(x); }
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([Date, Items]) => ({ Date, Items }));
  }
  /** اسم الصنف كما يُطبع بلغة الفاتورة. */
  const itemName = (l, language) => language === 1 ? l.ItemEn || l.Item : language === 2 && l.ItemEn && l.ItemEn !== l.Item ? `${l.Item} — ${l.ItemEn}` : l.Item;

  // ---------------------------------------------------------------- الأقسام والتقارير
  /** أقسام الشاشة: [المفتاح، اسمه في Show، الاسم، الرمز]. هاتف قديم (Show بلا الحقول الجديدة) يرى الثلاثة الأولى فقط. */
  const SECTIONS = [
    ['invoices', 'Invoices', 'الفواتير', '🧾'], ['purchases', 'Purchases', 'المشتريات', '🛒'], ['payments', 'Collections', 'التحصيل', '💵'],
    ['customers', 'Customers', 'المطاعم', '🏪'], ['suppliers', 'Suppliers', 'الموردون', '🚚'], ['stock', 'Stock', 'المخزون', '📦'],
    ['treasury', 'Treasury', 'الخزنة', '🏦'], ['reports', 'Reports', 'التقارير', '📊']
  ];
  const sectionsOf = s => SECTIONS.filter(x => s && s.Show && s.Show[x[1]] === true);
  const reportsIn = (s, section) => (s.Reports || []).filter(r => r.Section === section);
  /** كشوف المطاعم، الأكبر رصيداً أولاً، وبحث بالاسم بالعربي أو بالإنجليزي. */
  function statements(s, q) {
    const k = norm(q);
    return reportsIn(s, 'customers').filter(r => r.Key === 'statement' && (!k || norm(r.Name).includes(k) || norm(r.NameEn).includes(k)))
      .sort((a, b) => (b.Balance || 0) - (a.Balance || 0) || String(a.Name).localeCompare(String(b.Name), 'ar'));
  }
  /** صفوف التقرير التي فيها نص البحث (في أي خانة). */
  function findRows(r, q) {
    const k = norm(q), digits = P.digits(String(q || '')).trim();
    return !k ? r.Rows : r.Rows.filter(x => x.Cells.some(c => norm(c).includes(k) || (digits && String(c).includes(digits))));
  }
  /** الأعمدة الرقمية (مبلغ، كمية، عدد، نسبة) تُحاذى للنهاية. */
  const numericColumn = c => c.Kind === 1 || c.Kind === 2 || c.Kind === 4 || c.Kind === 5;

  // ---------------------------------------------------------------- PDF
  /**
   * ملف PDF من صور صفحات (JPEG) بلا أي مكتبة: كل صفحة صورة بعرض A4. الكتابة العربية ترسمها الشاشة نفسها (canvas)، فتظهر كما في الهاتف.
   * pages: [{ jpeg: Uint8Array, width, height }] بالبكسل.
   */
  function pdf(pages) {
    if (!pages || !pages.length) throw new Error('لا صفحات');
    const parts = [], offsets = [];
    let size = 0;
    const add = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; };
    const obj = (id, ...body) => { offsets[id] = size; add(`${id} 0 obj\n`); body.forEach(add); add('\nendobj\n'); };
    add('%PDF-1.4\n'); add(new Uint8Array([37, 226, 227, 207, 211, 10]));
    const W = 595.28, kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${kids}] >>`);
    pages.forEach((p, i) => {
      const id = 3 + i * 3, H = Math.round(W * p.height / p.width * 100) / 100;
      const draw = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
      obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`);
      obj(id + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
      obj(id + 2, `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, '\nendstream');
    });
    const count = 3 + pages.length * 3, xref = size;
    add(`xref\n0 ${count}\n0000000000 65535 f \n` + offsets.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
    add(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(size);
    let at = 0;
    for (const b of parts) { out.set(b, at); at += b.length; }
    return out;
  }
  /** اسم ملف بلا محارف ممنوعة في الهاتف أو في ويندوز. */
  const fileName = s => String(s || 'VegFlow').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'VegFlow';

  const api = {
    norm, SECTIONS, sectionsOf, reportsIn, statements, findRows, numericColumn, pdf, fileName,
    SNAPSHOT, BIND, ACK, REQUEST, hex, b64, unb64, decodeCode, inviteKey, newPhoneKey, deviceKey, bindName, ackName, snapName, bindFile, openAck, openSnap, requestFile, openAs, verOf, wantOf, docKey,
    MAX_REQUEST, MAX_OPS, NOTE_MAX, REF_MAX, COLLECT, EXPENSE, OP_WAIT, OP_DONE, OP_REFUSED, OP_WARNING, canCollect, canSpend, newId, wireOp, openInvoices, opProblem, takeOps, opsToSend, keepOnWipe,
    call, put, get, statMonths, statOf, money, sum, METHODS, PAID_FROM, STATES, stateText, methodText, fromText, left, findInvoices, findPurchases, findCosts, findPayments, totals, byDay, itemName
  };
  root.ViewCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
