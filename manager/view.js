// «شاشة العرض» داخل نسخة المدير: ما يسمح به صاحب البرنامج من الفواتير والمشتريات والتحصيل، والمطاعم وكشوفها، والموردين،
// والمخزون، والخزنة، والتقارير. تصل عبر خادم جوجل الصغير، مشفّرة بمفتاح هذا الهاتف وحده. لا يغيّر الهاتف حسابات البرنامج
// إلا «تسجيل تحصيل» و«تسجيل مصروف» لهاتف أعطاه صاحب البرنامج صلاحيتهما (يسجّلهما البرنامج بقواعده نفسها).
// يستعمل أدوات app.js (h وgo وtoast وN وrow وfield وwhen وselect) ونصوص view-text.js (T).
'use strict';
const VC = ViewCore;
// طلب المالك 2027-01-01: الهاتف يتحدث كل 5 ثوانٍ. الطلب صغير: الخادم 3 يرد «لم يتغير» بلا محتوى.
// خادم أقدم يعيد اللقطة كاملة في كل طلب، فيُسأل كل 30 ثانية حتى يُحدَّث كوده في جوجل.
const VIEW_EVERY = 5 * 1000, OLD_SERVER_EVERY = 6;
let view = { link: null, pending: null, snap: null, deskSeen: null, skew: 0, checkedAt: 0, busy: false, tab: '', q: '', range: 'month', error: '' };

// ------------------------------------------------------------------ التخزين (منفصل عن بيانات نسخة المدير)
const vdb = new Promise((ok, no) => {
  const r = indexedDB.open('vegflow-manager-view', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function vkv(mode, f) {
  const t = (await vdb).transaction('kv', mode), q = f(t.objectStore('kv'));
  return new Promise((ok, no) => { t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); });
}
const vget = k => vkv('readonly', o => o.get(k));
const vput = (k, v) => vkv('readwrite', o => o.put(v, k));
const vdel = k => vkv('readwrite', o => o.delete(k));
const bytesOf = a => Uint8Array.from(a);

/** العمليات التي لم يحسمها البرنامج بعد (تنتظر أو عليها تنبيه). */
const unfinished = () => VC.keepOnWipe(ops);
async function wipe(why) {
  // ما سجّله المدير ولم يحسمه البرنامج لا يُمسح مع الربط أبداً (فحص الخبراء 2027-01-01: كان يضيع تحصيل ومصروف بلا تنبيه).
  // يبقى على الهاتف، ويُرسل وحده بعد الربط من جديد. البرنامج لا يسجّل العملية الواحدة مرتين (رقمها ثابت).
  const keep = unfinished();
  await vdel('link'); await vdel('pending'); await vdel('snap'); await vdel('snapMod'); await vdel('docs'); await vdel('wants');
  docs = []; wants = []; ops = keep;
  if (keep.length) await saveOps(); else await vdel('ops');
  view = Object.assign(view, { link: null, pending: null, snap: null, deskSeen: null, snapMod: null, oldServer: false });
  if (why) toast(keep.length ? why + ' ' + T('بقيت على الهاتف {0} عملية لم تصل البرنامج، وتُرسل وحدها بعد الربط من جديد.', keep.length) : why, 10000);
}

// ------------------------------------------------------------------ المستندات المطبوعة
// الفاتورة والكشف والتقرير كما يطبعها البرنامج (ملف PDF من كود طباعته نفسه: الشعار والورق والختم).
// الهاتف يطلبها مع «تحديث»، فيجهّزها البرنامج المفتوح ويرسلها مع اللقطة، ويحفظها الهاتف فتُفتح بعدها بلا اتصال.
const DOCS_KEEP = 30;
let docs = [];   // [{ Key, Doc, Id, Ver, Title, MadeAt, Pdf, Pages }] (Pages: صور الصفحات JPEG من البرنامج)
let wants = [];  // [{ Doc, Id, Ver }] ينتظرها الهاتف (3 على الأكثر)
const saveDocs = async () => { await vput('docs', docs); await vput('wants', wants); };
/** يحفظ ما وصل في اللقطة، ويُخرج من الانتظار ما وصل ببصمته نفسها. */
async function takeDocs(s) {
  if (!s || !s.Docs || !s.Docs.length) return;
  for (const d of s.Docs) {
    const k = VC.docKey(d), ver = d.Ver || '';
    if (docs.some(x => x.Key === k && x.Ver === ver && x.MadeAt === d.MadeAt)) continue;
    docs = [{ Key: k, Doc: d.Doc, Id: d.Id || null, Ver: ver, Title: d.Title, MadeAt: d.MadeAt, Pdf: VC.unb64(d.Pdf), Pages: (d.Pages || []).map(VC.unb64) }, ...docs.filter(x => x.Key !== k)];
    wants = wants.filter(w => !(VC.docKey(w) === k && (w.Ver || '') === ver));
  }
  docs = docs.slice(0, DOCS_KEEP);
  await saveDocs();
}

// ------------------------------------------------------------------ اللغة: شاشة العرض وحدها بالعربية أو بالإنجليزية (بقية نسخة المدير عربية)
/** الشاشة من شاشات العرض: تُرسم باللغة المختارة واتجاهها. */
const vgo = f => { f.vf = true; go(f); };
const basePaint = paint;
// eslint-disable-next-line no-global-assign
paint = function () {
  const top = stack.length ? stack[stack.length - 1] : null, en = !!(top && top.vf) && VT.lang() === 'en';
  document.documentElement.lang = en ? 'en' : 'ar';
  document.documentElement.dir = en ? 'ltr' : 'rtl';
  basePaint();
};
const T = (s, ...a) => VT.t(s, ...a);
/** العنوان مع زر الرجوع بالاتجاه الصحيح. */
const vhead = (title, ...more) => h('header', null, h('button', { class: 'icon', 'aria-label': T('رجوع'), onclick: () => history.back() }, VT.lang() === 'en' ? '←' : '→'), h('h1', null, title), more);
const vrow = (label, v, cls) => row(T(label), v, cls);
/**
 * الأرقام والتواريخ داخل نص عربي تُعرض كما هي (2026-11-30 لا 30-11-2026): بعد حرف عربي تُعامل الأرقام كأرقام عربية فتنقلب الشرطات بينها.
 * عزلها (LRI…PDI) يبقيها من اليسار إلى اليمين. للعرض فقط، لا لأسماء الملفات.
 */
const iso = s => typeof s === 'string' ? s.replace(/\d[\d\-\/:.,]*\d/g, m => '\u2066' + m + '\u2069') : s;
const TI = (s, ...a) => iso(T(s, ...a));
/** الاسم بلغة الشاشة. */
const named = (ar, en) => VT.lang() === 'en' && en ? en : ar || en || '';

// ------------------------------------------------------------------ الوقت
// وقت الخادم لا وقت الهاتف: ساعة الهاتف قد تختلف
const serverNow = () => Date.now() + view.skew;
const ago = iso => {
  if (!iso) return T('غير معروف');
  const m = Math.round((serverNow() - Date.parse(iso)) / 60000);
  return m < 1 ? T('الآن') : m < 60 ? T('قبل {0} دقيقة', m) : m < 1440 ? T('قبل {0} ساعة', Math.round(m / 60)) : when(iso);
};
const deskOn = () => !!view.deskSeen && serverNow() - Date.parse(view.deskSeen) < 2 * 60 * 1000;
const dayOf = d => { const x = new Date(d - d.getTimezoneOffset() * 6e4); return x.toISOString().slice(0, 10); };
/** المدد من يوم البيانات (To في اللقطة) لا من تاريخ الهاتف: البرنامج المغلق منذ أيام لا يُظهر «اليوم» فارغاً. */
function rangeOf(r, base) {
  const t = base || dayOf(new Date()), d = new Date(t + 'T12:00:00Z'), back = n => new Date(d - n * 864e5).toISOString().slice(0, 10);
  if (r === 'today') return [t, t];
  if (r === 'yesterday') return [back(1), back(1)];
  if (r === 'week') return [back(6), t];
  if (r === 'month') return [t.slice(0, 8) + '01', t];
  return [null, null];
}
// البرنامج مغلق منذ أيام: أسماء المدد تصير تواريخ يوم البيانات (rangeOf)
const RANGES = [['today', 'اليوم'], ['yesterday', 'أمس'], ['week', 'آخر 7 أيام'], ['month', 'هذا الشهر'], ['all', 'كل ما وصل']];

// ------------------------------------------------------------------ الشاشات الجديدة (كود البرنامج نفسه)
// إذا سمح صاحب البرنامج لهذا الهاتف بـ«نسخة كاملة للتطبيق الجديد» يفتح التطبيق نفسه الشاشات الجديدة (مجلد new)،
// بالربط نفسه وذاكرة التطبيق نفسها: لا رمز ولا تطبيق ثانٍ. زر «الشاشات السابقة» هناك يعود إلى هنا حتى يُغلق التطبيق.
if (/[?&]old=1/.test(location.search)) { try { sessionStorage.setItem('vf-old', '1'); } catch (e) { /* لا شيء */ } history.replaceState(null, '', location.pathname); }
function goNew(s) {
  let old = false;
  try { old = sessionStorage.getItem('vf-old') === '1'; } catch (e) { /* لا شيء */ }
  if (!old && s && s.Show && s.Show.PhoneCopy === true) location.replace('new/');
}

// ------------------------------------------------------------------ الجلب
async function loadSnap(bytes) {
  const s = await VC.openSnap(bytesOf(view.link.device), bytesOf(view.link.key), bytes);
  if (!s) throw new Error(T('وصل ملف لا يُفتح بمفتاح هذا الهاتف. اطلب رمز ربط جديداً إن تكرر.'));
  if (s.Revoked) { await wipe(T('أُلغي ربط هذا الهاتف من البرنامج، ومُسحت البيانات منه.')); return null; }
  if (s.Format !== 1) throw new Error(T('البيانات من نسخة أحدث من البرنامج. حدّث التطبيق من الإعدادات.'));
  // لقطة أقدم مما عندنا لا تحل محلها (نسخة قديمة من الخادم)
  if (view.snap && Date.parse(s.CreatedAt) < Date.parse(view.snap.CreatedAt)) return view.snap;
  view.snap = s;
  await vput('snap', Array.from(bytes));
  goNew(s);
  await takeDocs(s);
  await takeMine(s);
  const tabs = VC.sectionsOf(s);
  if (!tabs.some(t => t[0] === view.tab)) view.tab = tabs.length ? tabs[0][0] : '';
  return s;
}
async function pull(quiet) {
  if (!view.link || view.busy) return;
  view.busy = true;
  let changed = false;
  try {
    const r = await VC.get(view.link, VC.snapName(bytesOf(view.link.device)), undefined, view.snapMod || undefined);
    view.deskSeen = r.deskSeen;
    if (r.now) view.skew = Date.parse(r.now) - Date.now();
    view.checkedAt = Date.now();
    view.error = '';
    if (r.same) view.oldServer = false;
    else if (r.bytes && r.modified && r.modified === view.snapMod) view.oldServer = true; // خادم قديم أعاد ما عندنا
    else if (r.bytes) {
      await loadSnap(r.bytes);
      changed = true;
      if (r.modified) { view.snapMod = r.modified; await vput('snapMod', r.modified); }
    }
  } catch (e) {
    // الخادم لم يعد يقبل هذا الهاتف (خادم جديد في البرنامج): لا تبقى عنده بيانات
    if (e.code === 'unauthorized') { await wipe(T('لم يعد هذا الهاتف مربوطاً ببرنامج الشركة، ومُسحت البيانات منه. اطلب رمز ربط جديداً.')); }
    else { view.error = T(e.message); if (!quiet) toast(T(e.message), 6000); }
  }
  finally {
    view.busy = false;
    // الشاشة الأولى تُرسم من جديد حين تصل أرقام جديدة (لا تحت يد من يكتب)
    if (onView() || onDoc() || (changed && atHome)) later();
    // عملية لم يصل طلبها (انقطع الاتصال): تُرسل من جديد
    if (view.link && !refreshing && unsent()) setTimeout(refreshNow, 1000);
  }
}
/** المدير يكتب في البحث: لا تُعاد الشاشة تحت يده (تُغلق لوحة المفاتيح). تُرسم حين يخرج من المربع. */
const typing = () => { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); };
let stale = false;
function later() { if (typing()) stale = true; else { stale = false; paint(); } }
document.addEventListener('focusout', () => setTimeout(() => { if (stale && onView() && !typing()) { stale = false; paint(); } }, 50));
let refreshing = false;
/** يطلب من البرنامج نشراً جديداً، وينتظر الرد قليلاً. */
async function refreshNow() {
  if (!view.link || refreshing) return;
  refreshing = true;
  if (onView()) paint();
  const had = view.snap && view.snap.CreatedAt;
  try {
    const req = await VC.requestFile(bytesOf(view.link.device), bytesOf(view.link.key), 'refresh', undefined, wants, VC.opsToSend(ops), statAsk());
    const sent = await VC.put(view.link, req.name, req.bytes), asked = Date.parse(sent.now || '') || serverNow();
    if (req.sent.length) { for (const o of ops) if (req.sent.includes(o.Op.Id)) o.Sent = true; await saveOps(); }
    let seenAt = -1;
    for (let i = 0; i < 18; i++) {
      await new Promise(x => setTimeout(x, 5000));
      await pull(true);
      if (!view.link) return;
      if (view.snap && view.snap.CreatedAt !== had) { toast(T('وصلت أحدث البيانات.')); return; }
      // البرنامج قرأ الطلب (ظهر بعد إرساله، بوقت الخادم). يُنتظر قليلاً لنشره إن تغيّر شيء، ثم: لا جديد
      // «آخر ظهور» يُكتب مرة كل 20 ثانية، وقد يتأخر ظهور الطلب في بحث جوجل: دورة ثانية للبرنامج بعد الطلب
      if (seenAt < 0 && view.deskSeen && Date.parse(view.deskSeen) > asked + 30000) seenAt = i;
      if (seenAt >= 0 && i - seenAt >= 4) { toast(T('البيانات محدّثة: لا جديد في البرنامج.')); return; }
    }
    toast(deskOn() ? T('لم يصل رد بعد. حاول بعد قليل.') : T('البرنامج الرئيسي مغلق الآن. تظهر آخر بيانات وصلت.'), 6000);
  } catch (x) { toast(T(x.message), 6000); }
  finally { refreshing = false; if (onView()) paint(); }
}

// ------------------------------------------------------------------ الربط
async function linkWith(text, name) {
  let c;
  try { c = VC.decodeCode(text); } catch (x) { toast(T(x.message), 6000); return; }
  if (Date.now() > c.expires) { toast(T('انتهت صلاحية رمز الربط (24 ساعة). اطلب رمزاً جديداً.'), 6000); return; }
  const device = crypto.getRandomValues(new Uint8Array(16)), me = await VC.newPhoneKey();
  // يُحفظ الطلب أولاً ثم يُرسل: لا يُستهلك الرمز في البرنامج وليس عند الهاتف مفتاحه
  const pending = { code: text.match(/VFV1\.[A-Za-z0-9_-]+/)[0], device: Array.from(device), jwk: me.jwk, pub: Array.from(me.pub), name, at: Date.now() };
  try { await vput('pending', pending); } catch (x) { toast(T('تعذر الحفظ في ذاكرة التطبيق. افتح التطبيق من الشاشة الرئيسية وحاول مرة أخرى.'), 8000); return; }
  try { await sendBind(pending); }
  catch (x) {
    // انقطع الاتصال: ربما وصل الطلب. يبقى محفوظاً ويُعاد إرساله بالمفتاح نفسه، والبرنامج يجيب الهاتف نفسه بالرد نفسه
    if (x.code !== 'network') { await vdel('pending'); toast(T(x.message), 6000); return; }
    toast(T('انقطع الاتصال. يُعاد إرسال الطلب وحده.'), 5000);
  }
  view.pending = pending;
  paint();
  waitAck();
}
function sendBind(p) {
  const c = VC.decodeCode(p.code);
  return VC.bindFile(c, bytesOf(p.device), bytesOf(p.pub), p.name || 'هاتف المدير').then(b => VC.put({ url: c.url, token: c.token }, b.name, b.bytes));
}
let waiting = false;
async function waitAck() {
  if (waiting || !view.pending) return;
  waiting = true;
  try {
    // نسخة محلية: إلغاء الطلب أثناء الانتظار لا يكسر هذه الدورة
    var mine = view.pending; const c = VC.decodeCode(mine.code), device = bytesOf(mine.device);
    for (let i = 0; i < 120 && view.pending === mine; i++) {
      let r = null;
      try { r = await VC.get({ url: c.url, token: c.token }, VC.ackName(c.invite, device)); } catch (x) { /* بلا إنترنت: يُعاد */ }
      const ack = r && r.bytes && await VC.openAck(c, device, r.bytes, bytesOf(mine.pub));
      if (view.pending !== mine) return;
      if (ack) {
        if (!ack.Ok) { await vdel('pending'); view.pending = null; toast(ack.Message || T('رُفض الربط. اطلب رمزاً جديداً.'), 8000); paint(); return; }
        const key = await VC.deviceKey(mine.jwk, VC.unb64(ack.Public), c.invite, device);
        view.link = { url: c.url, token: c.token, device: Array.from(device), key: Array.from(key), company: ack.Company || c.company, name: mine.name, at: new Date().toISOString() };
        await vput('link', view.link);
        await vdel('pending');
        view.pending = null;
        toast(T('تم الربط. البيانات تصل خلال دقيقة.'), 5000);
        paint();
        for (let k = 0; k < 24 && view.link && !view.snap; k++) { await pull(true); if (!view.snap) await new Promise(x => setTimeout(x, 5000)); }
        return;
      }
      // لا رد بعد دقيقة (لم يصل الطلب، أو حُذف الرد بعد غياب طويل): يُرسل الطلب نفسه مرة أخرى
      if (i % 12 === 11) try { await sendBind(mine); } catch (x) { /* يُعاد */ }
      if (onView()) later();
      await new Promise(x => setTimeout(x, 5000));
    }
  } finally {
    waiting = false;
    // أُلغي الطلب وبدأ غيره أثناء الانتظار: يُتابع الجديد
    if (view.pending && view.pending !== mine) setTimeout(waitAck);
  }
}

// ------------------------------------------------------------------ PDF: يُرسم على الهاتف ويُشارك (واتساب، الملفات…)
const PAGE_W = 1240, PAGE_H = 1754, EDGE = 70;
const FONT = '-apple-system, "SF Arabic", "Segoe UI", Tahoma, Arial, sans-serif';
/**
 * doc: { rtl, heading: [نص]، title، meta: [[عنوان، قيمة]]، cols: [{ h, w, num }]، rows: [{ cells, tone }]، totals: [خانات]، sums: [[عنوان، قيمة]]، foot }
 * يُرسم صفحات A4 (الجدول يُكمل في صفحة جديدة بعنوان أعمدته)، ثم VC.pdf.
 */
async function makePdf(doc) {
  const pages = [];
  let c = null, x = null, y = 0;
  const rtl = doc.rtl !== false, start = rtl ? PAGE_W - EDGE : EDGE, end = rtl ? EDGE : PAGE_W - EDGE;
  const font = (px, bold) => `${bold ? '700 ' : ''}${px}px ${FONT}`;
  function page() {
    c = document.createElement('canvas'); c.width = PAGE_W; c.height = PAGE_H;
    x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, PAGE_W, PAGE_H);
    x.fillStyle = '#111'; x.textBaseline = 'middle';
    try { x.direction = rtl ? 'rtl' : 'ltr'; } catch (e) { /* متصفح قديم */ }
    pages.push(c);
    y = EDGE;
  }
  /** نص عند طرف: البداية (يمين في العربي) أو النهاية أو الوسط. يُقصّ بنقاط إن زاد عن العرض. */
  function put(t, at, align, px, bold, max, color) {
    t = iso(String(t == null ? '' : t));
    x.font = font(px, bold);
    x.fillStyle = color || '#111';
    if (max) while (t.length > 1 && x.measureText(t).width > max) t = t.slice(0, -2) + '…';
    x.textAlign = align === 'center' ? 'center' : (align === 'start') === rtl ? 'right' : 'left';
    x.fillText(t, at, y);
  }
  const line = (yy, w) => { x.strokeStyle = '#bbb'; x.lineWidth = w || 1; x.beginPath(); x.moveTo(EDGE, yy); x.lineTo(PAGE_W - EDGE, yy); x.stroke(); };
  const room = h => { if (y + h > PAGE_H - EDGE - 30) { page(); return true; } return false; };
  /** الكلمات على أسطر بعرض محدد (حتى max سطر). */
  function wrap(t, px, bold, width, max) {
    x.font = font(px, bold);
    const out = [];
    let cur = '';
    for (const w of String(t || '').split(/\s+/)) {
      const next = cur ? cur + ' ' + w : w;
      if (x.measureText(next).width <= width || !cur) cur = next; else { out.push(cur); cur = w; }
    }
    if (cur) out.push(cur);
    return out.length > max ? out.slice(0, max - 1).concat(out.slice(max - 1).join(' ')) : out;
  }

  page();
  for (const [i, t] of (doc.heading || []).entries()) { y += i ? 30 : 22; put(t, PAGE_W / 2, 'center', i ? 22 : 34, !i, PAGE_W - 2 * EDGE, i ? '#444' : '#111'); y += i ? 6 : 14; }
  if (doc.title) { y += 34; put(doc.title, PAGE_W / 2, 'center', 30, true); y += 26; }
  if ((doc.heading || []).length || doc.title) { line(y, 2); y += 22; }
  for (const [k, v] of doc.meta || []) { room(36); y += 16; put(k, start, 'start', 22, false, 420, '#555'); put(v, rtl ? start - 430 : start + 430, 'start', 22, true, PAGE_W - 2 * EDGE - 440); y += 20; }
  if ((doc.meta || []).length) y += 14;

  const cols = doc.cols || [];
  if (cols.length) {
    const width = PAGE_W - 2 * EDGE, sum = cols.reduce((a, k) => a + (k.w || 1), 0);
    let at = start;
    const edges = cols.map(k => { const w = width * (k.w || 1) / sum, e = { from: at, w }; at += rtl ? -w : w; return e; });
    // العمود في العربي من e.from يساراً بعرضه، وفي الإنجليزي من e.from يميناً. النص من بداية الخانة، والرقم عند نهايتها
    const cellX = (i, num) => {
      const e = edges[i], pad = 8;
      if (rtl) return num ? e.from - e.w + pad : e.from - pad;
      return num ? e.from + e.w - pad : e.from + pad;
    };
    const header = () => {
      y += 24;
      cols.forEach((k, i) => put(k.h, cellX(i, k.num), k.num ? 'end' : 'start', 19, true, edges[i].w - 16, '#333'));
      y += 22; line(y, 1.5); y += 4;
    };
    header();
    const tones = { 1: '#1b5e20', 2: '#8a4b00', 3: '#b3261e', 5: '#777' };
    const drawRow = (cells, tone, bold) => {
      const lines = cells.map((t, i) => cols[i].num ? [t] : wrap(t, 20, bold, edges[i].w - 16, 2));
      const n = Math.max(1, ...lines.map(l => l.length)), hgt = 14 + n * 26;
      if (room(hgt)) header();
      const top = y;
      lines.forEach((l, i) => l.forEach((t, j) => { y = top + 20 + j * 26; put(t, cellX(i, cols[i].num), cols[i].num ? 'end' : 'start', 20, bold, edges[i].w - 16, tones[tone]); }));
      y = top + hgt; line(y - 4, 0.6);
    };
    for (const r of doc.rows || []) drawRow(r.cells, r.tone, r.tone === 4);
    if (doc.totals) { y += 4; drawRow(doc.totals, 4, true); }
  }
  for (const [k, v] of doc.sums || []) { room(40); y += 22; put(k, start, 'start', 24, true); put(v, end, 'end', 24, true); y += 18; }
  if (doc.foot) for (const t of wrap(doc.foot, 19, false, PAGE_W - 2 * EDGE, 12)) { room(30); y += 28; put(t, start, 'start', 19, false, 0, '#555'); }

  // رقم الصفحة ووقت الإنشاء أسفل كل صفحة
  const stamp = T('من شاشة العرض — {0}', when(new Date().toISOString()));
  pages.forEach((p, i) => { c = p; x = p.getContext('2d'); y = PAGE_H - EDGE + 20; put(stamp, start, 'start', 16, false, 0, '#888'); put(`${i + 1} / ${pages.length}`, end, 'end', 16, false, 0, '#888'); });
  const jpegs = [];
  for (const p of pages) {
    const blob = await new Promise(ok => p.toBlob(ok, 'image/jpeg', 0.88));
    jpegs.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width: p.width, height: p.height });
  }
  return VC.pdf(jpegs);
}
let making = false;
async function sharePdf(doc, name) {
  if (making) return;
  making = true;
  toast(T('جارٍ تجهيز ملف PDF…'));
  try {
    const file = new File([await makePdf(doc)], VC.fileName(name) + '.pdf', { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: name });
    else {
      const a = h('a', { href: URL.createObjectURL(file), download: file.name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
  } catch (e) { if (!e || e.name !== 'AbortError') toast(T('تعذر إنشاء ملف PDF.'), 5000); }
  finally { making = false; }
}
const pdfButton = (doc, name) => h('button', { class: 'full gap', onclick: () => sharePdf(doc(), name) }, T('مشاركة PDF'));

/** روابط صور الصفحات، مرة واحدة لكل مستند (تُعاد عند كل رسم للشاشة). */
const pageUrls = new Map();
function pagesOf(d) {
  const k = d.Key + '|' + d.MadeAt;
  if (!pageUrls.has(k)) {
    for (const [old, urls] of pageUrls) if (old.startsWith(d.Key + '|')) { urls.forEach(u => URL.revokeObjectURL(u)); pageUrls.delete(old); }
    pageUrls.set(k, d.Pages.map(p => URL.createObjectURL(new Blob([p], { type: 'image/jpeg' }))));
  }
  return pageUrls.get(k);
}
/** الفاتورة تُطلب من البرنامج وحدها عند فتحها أول مرة (طلب المالك 2026-12-31: تظهر كما يطبعها البرنامج). */
const autoAsked = new Set();
function autoAsk(w) {
  const k = VC.docKey(w) + '|' + (w.Ver || '');
  if (!view.link || autoAsked.has(k) || docs.some(x => x.Key === VC.docKey(w) && x.Ver === (w.Ver || '')) || wants.some(x => VC.docKey(x) + '|' + (x.Ver || '') === k)) return;
  autoAsked.add(k);
  setTimeout(() => askDoc(w), 0);
}
/** المستند المطبوع: صور صفحاته داخل الشاشة كما يطبعها البرنامج، أو يُطلب من البرنامج. */
function printedCard(w, name) {
  if (!w) return null;
  const k = VC.docKey(w), d = docs.find(x => x.Key === k && x.Ver === (w.Ver || ''));
  const asked = wants.some(x => VC.docKey(x) === k && (x.Ver || '') === (w.Ver || ''));
  if (d && d.Pages && d.Pages.length) return h('div', { class: 'printed' },
    pagesOf(d).map((u, n) => h('img', { class: 'page', src: u, alt: (name || d.Title) + (d.Pages.length > 1 ? ' ' + (n + 1) : '') })),
    h('div', { class: 'row soft' }, h('span', null, T('كما يطبعه البرنامج')), h('span', null, T('جُهّز في '), N(when(d.MadeAt)))),
    h('div', { class: 'two' }, h('button', { class: 'main', onclick: () => openPdf(d, name, true) }, T('مشاركة PDF')), h('button', { disabled: refreshing, onclick: () => askDoc(w) }, T('تحديث النسخة'))));
  if (d) return h('div', { class: 'card' }, h('b', null, T('كما يطبعه البرنامج')), h('div', { class: 'soft' }, T('جُهّز في '), N(when(d.MadeAt))),
    h('div', { class: 'two gap' }, h('button', { class: 'main', onclick: () => openPdf(d, name, false) }, T('عرض كما يُطبع')), h('button', { onclick: () => openPdf(d, name, true) }, T('مشاركة'))));
  return h('div', { class: 'card' }, h('b', null, T('كما يطبعه البرنامج')),
    h('div', { class: 'soft' }, asked ? (deskOn() ? T('طُلب من البرنامج. يصل خلال دقيقة تقريباً.') : T('ينتظر البرنامج: يصل حين يُفتح البرنامج في المكتب.')) : T('الشكل نفسه الذي يطبعه البرنامج: الشعار والورق والختم.')),
    h('button', { class: 'main full gap', disabled: refreshing, onclick: () => askDoc(w) }, refreshing ? T('جارٍ التحديث…') : asked ? T('اطلب مرة أخرى') : T('عرض كما يُطبع')));
}
async function askDoc(w) {
  const k = VC.docKey(w);
  wants = [w, ...wants.filter(x => VC.docKey(x) !== k)].slice(0, 3);
  await saveDocs();
  paint();
  await refreshNow();
  paint();
}
/** آيفون من الأيقونة: لا تُفتح نافذة جديدة، فيُعرض الملف من قائمة المشاركة (فيها المعاينة والطباعة والحفظ). */
async function openPdf(d, name, share) {
  const file = new File([d.Pdf], VC.fileName(name || d.Title) + '.pdf', { type: 'application/pdf' });
  const standalone = navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  try {
    if ((share || standalone) && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name || d.Title }); return; }
    const url = URL.createObjectURL(file);
    setTimeout(() => URL.revokeObjectURL(url), 120000);
    if (!share && window.open(url, '_blank')) return;
    const a = h('a', { href: url, download: file.name });
    document.body.append(a); a.click(); a.remove();
  } catch (e) { if (!e || e.name !== 'AbortError') toast(T('تعذر فتح الملف.'), 5000); }
}

// ------------------------------------------------------------------ التسجيل من الهاتف (تحصيل ومصروف)
// صلاحية من صاحب البرنامج لكل هاتف. العملية تُحفظ هنا أولاً ثم تُرسل مع «تحديث»، فيسجّلها البرنامج المفتوح بقواعده نفسها،
// وتعود حالتها مع اللقطة. لا تعديل ولا حذف من الهاتف: التصحيح من البرنامج.
const OPS_KEEP = 40;
let ops = [];  // [{ Op, Name, NameEn, MadeAt, State, Message, Text, At, WarnAt, Sent }]
const saveOps = () => vput('ops', ops);
const OP_TEXT = ['ينتظر البرنامج', 'سُجّل في البرنامج', 'رُفض', 'تحذير من البرنامج'];
async function takeMine(s) {
  if (!s || !VC.takeOps(ops, s.Ops)) return;
  const old = Date.now() - 30 * 864e5;
  ops = ops.filter(o => o.State === VC.OP_WAIT || o.State === VC.OP_WARNING || o.MadeAt > old).slice(0, OPS_KEEP);
  await saveOps();
  // بقي ما لم يُرسل (أكثر من 3 في الانتظار): يُرسل الآن
  if (unsent() && !refreshing) setTimeout(refreshNow, 1500);
}
/** عملية منتظرة لم يحملها طلب بعد (من الثلاث الأقدم: ملف الطلب يحمل كل المنتظر حتى تصل حالته). */
const unsent = () => { const first = VC.opsToSend(ops).slice(0, VC.MAX_OPS).map(o => o.Id); return ops.some(o => first.includes(o.Op.Id) && !o.Sent); };
async function addOp(op, name, nameEn) {
  ops = [{ Op: op, Name: name, NameEn: nameEn || null, MadeAt: Date.now(), State: VC.OP_WAIT, Message: null, Text: null, At: null, Sent: false }, ...ops];
  try { await saveOps(); } catch (e) { ops = ops.slice(1); toast(T('تعذر الحفظ في ذاكرة التطبيق. افتح التطبيق من الشاشة الرئيسية وحاول مرة أخرى.'), 8000); return; }
  history.back();
  toast(T('حُفظ في الهاتف. يُسجَّل حين يقرؤه البرنامج.'));
  await refreshNow();
}
function opsCard(kind) {
  const mine = ops.filter(o => o.Op.Kind === kind).slice(0, 10);
  if (!mine.length) return null;
  return h('div', { class: 'card' }, h('b', null, T('ما سجّلته من هذا الهاتف')), mine.map(o => h('div', { class: 'gap' },
    h('div', { class: 'row' }, h('span', null, T(kind === VC.COLLECT ? 'تحصيل' : 'مصروف'), ' ', N(o.Op.Amount), ' — ', kind === VC.COLLECT ? named(o.Name, o.NameEn) : T(o.Name)),
      h('span', { class: 'tag' + (o.State === VC.OP_DONE ? '' : ' warn') }, T(OP_TEXT[o.State]))),
    h('div', { class: 'soft' }, N(o.Op.Date), ' • ', T('أُدخل في'), ' ', N(when(o.MadeAt)), o.Op.Notes ? ' • ' + o.Op.Notes : ''),
    o.Message && h('div', { class: o.State === VC.OP_REFUSED ? 'warn' : 'soft' }, T(o.Message)),
    o.State === VC.OP_WAIT && h('div', { class: 'soft' }, deskOn() ? T('أُرسل إلى البرنامج. تصل حالته خلال دقيقة تقريباً.') : T('يُسجَّل حين يُفتح البرنامج في المكتب.')),
    o.State === VC.OP_WARNING && h('div', { class: 'two' },
      h('button', { class: 'main', onclick: () => confirmOp(o) }, T('سجّل رغم ذلك')),
      h('button', { class: 'bad', onclick: () => dropOp(o) }, T('إلغاء'))))),
    h('p', { class: 'soft' }, T('التعديل والحذف من البرنامج فقط.')));
}
async function confirmOp(o) {
  o.Op.Confirm = true; o.State = VC.OP_WAIT; o.Message = null; o.Sent = false;
  await saveOps(); paint(); await refreshNow();
}
async function dropOp(o) {
  if (!confirm(T('إلغاء هذه العملية؟ لن تُسجَّل في البرنامج.'))) return;
  ops = ops.filter(x => x !== o);
  await saveOps(); paint();
}
const today0 = () => dayOf(new Date());
const amountIn = f => h('input', { inputmode: 'decimal', autocomplete: 'off', value: f.Amount, placeholder: '0.000', oninput: e => { f.Amount = e.target.value; } });
const dateIn = (f, s) => h('input', { type: 'date', value: f.Date, max: today0(), min: s.From, onchange: e => { f.Date = e.target.value; } });
const courierIn = (f, s, label) => field(T(label), select([['', T('اختر المندوب')], ...s.Lists.Couriers.map(c => [c.Id, c.Name])], f.CourierId, v => { f.CourierId = v; }));
const textIn = (f, k, max) => h('input', { value: f[k], maxlength: max, autocomplete: 'off', oninput: e => { f[k] = e.target.value; } });

function collectScreen() {
  const s = view.snap;
  if (!VC.canCollect(s)) return [vhead(T('تسجيل تحصيل')), h('p', { class: 'soft' }, T('لا يملك هذا الهاتف صلاحية تسجيل التحصيل.'))];
  const f = collectScreen.f || (collectScreen.f = { CustomerId: '', InvoiceId: '', Amount: '', Date: today0(), Method: 1, CourierId: '', Reference: '', Notes: '' });
  const c = s.Lists.Customers.find(x => x.Id === f.CustomerId), open = VC.openInvoices(s, f.CustomerId);
  if (f.InvoiceId && !open.some(i => i.Id === f.InvoiceId)) f.InvoiceId = '';
  const save = async () => {
    const op = { Id: VC.newId(), Kind: VC.COLLECT, Date: f.Date, Amount: VC.money(PhoneCore.num(f.Amount)), CustomerId: f.CustomerId, InvoiceId: f.InvoiceId || null,
      Method: f.Method, CourierId: f.CourierId || null, Reference: f.Reference, Notes: f.Notes };
    const bad = VC.opProblem(s, op, today0());
    if (bad) { toast(T(bad), 5000); return; }
    const bal = c.Balance || 0;
    if (!op.InvoiceId && op.Amount > bal + 0.0005 && !confirm(T('المبلغ أكبر من رصيد المطعم ({0}). تبقى الزيادة رصيداً له. متابعة؟', M.fmt(bal)))) return;
    if (!confirm(T('تسجيل تحصيل {0} من {1}؟', M.fmt(op.Amount), named(c.Name, c.NameEn)))) return;
    collectScreen.f = null;
    await addOp(op, c.Name, c.NameEn);
  };
  return [vhead(T('تسجيل تحصيل')), h('div', { class: 'card' },
    field(T('المطعم'), select([['', T('اختر المطعم')], ...s.Lists.Customers.map(x => [x.Id, named(x.Name, x.NameEn)])], f.CustomerId, v => { f.CustomerId = v; f.InvoiceId = ''; paint(); })),
    c && vrow('رصيد المطعم', c.Balance || 0),
    h('div', { class: 'two' }, field(T('المبلغ'), amountIn(f)), field(T('التاريخ'), dateIn(f, s))),
    field(T('طريقة الدفع'), select(s.Lists.Methods.map(m => [m.Value, T(m.Text)]), f.Method, v => { f.Method = +v; paint(); })),
    f.Method === 0 && courierIn(f, s, 'المندوب الذي استلم الكاش'),
    c && (s.Show.Invoices
      ? field(T('الفاتورة'), select([['', T('على الحساب (بلا فاتورة)')], ...open.map(i => [i.Id, `${i.Number} — ${T('المتبقي')} ${M.fmt(VC.left(i))}`])], f.InvoiceId, v => { f.InvoiceId = v; }))
      : h('p', { class: 'soft' }, T('يُسجَّل على حساب المطعم.'))),
    field(T('المرجع (اختياري)'), textIn(f, 'Reference', VC.REF_MAX)),
    field(T('ملاحظة (اختياري)'), textIn(f, 'Notes', VC.NOTE_MAX)),
    h('button', { class: 'main full gap', onclick: save }, T('حفظ وإرسال إلى البرنامج'))),
    h('p', { class: 'soft' }, T('يسجّله البرنامج بقواعده نفسها حين يكون مفتوحاً، ويُكتب معه اسم هذا الهاتف. لا تعديل ولا حذف من الهاتف.'))];
}

function expenseScreen() {
  const s = view.snap;
  if (!VC.canSpend(s)) return [vhead(T('تسجيل مصروف')), h('p', { class: 'soft' }, T('لا يملك هذا الهاتف صلاحية تسجيل المصروف.'))];
  const f = expenseScreen.f || (expenseScreen.f = { Category: '', Amount: '', Date: today0(), From: 1, CourierId: '', SectionId: '', Notes: '' });
  const save = async () => {
    const op = { Id: VC.newId(), Kind: VC.EXPENSE, Date: f.Date, Amount: VC.money(PhoneCore.num(f.Amount)), Category: f.Category === '' ? -1 : +f.Category,
      From: f.From, CourierId: f.CourierId || null, SectionId: f.SectionId || null, Notes: f.Notes };
    const bad = VC.opProblem(s, op, today0());
    if (bad) { toast(T(bad), 5000); return; }
    const cat = s.Lists.Categories.find(x => x.Value === op.Category);
    if (!confirm(T('تسجيل مصروف {0}: {1}؟', M.fmt(op.Amount), T(cat.Text)))) return;
    expenseScreen.f = null;
    await addOp(op, cat.Text);
  };
  return [vhead(T('تسجيل مصروف')), h('div', { class: 'card' },
    field(T('نوع المصروف'), select([['', T('اختر نوع المصروف')], ...s.Lists.Categories.map(x => [x.Value, T(x.Text)])], f.Category, v => { f.Category = v; paint(); })),
    f.Category === '17' && s.Lists.Sections.length > 0 && field(T('القسم'), select([['', T('اختر القسم')], ...s.Lists.Sections.map(x => [x.Id, x.Name])], f.SectionId, v => { f.SectionId = v; })),
    h('div', { class: 'two' }, field(T('المبلغ'), amountIn(f)), field(T('التاريخ'), dateIn(f, s))),
    field(T('جهة الدفع'), select(s.Lists.PaidFrom.map(m => [m.Value, T(m.Text)]), f.From, v => { f.From = +v; paint(); })),
    f.From === 0 && courierIn(f, s, 'المندوب الذي دفع المصروف'),
    field(T('البيان (اختياري)'), textIn(f, 'Notes', VC.NOTE_MAX)),
    h('button', { class: 'main full gap', onclick: save }, T('حفظ وإرسال إلى البرنامج'))),
    h('p', { class: 'soft' }, T('يسجّله البرنامج بقواعده نفسها حين يكون مفتوحاً، ويُكتب معه اسم هذا الهاتف. لا تعديل ولا حذف من الهاتف.'))];
}

// ------------------------------------------------------------------ الشاشات
let viewOpen = false;
const onView = () => viewOpen && stack.length && stack[stack.length - 1] === viewScreen;
/** شاشة فيها مستند مطبوع (فاتورة أو تقرير): تُرسم من جديد حين يصل. */
const onDoc = () => stack.length && !!stack[stack.length - 1].docs;
const vdoc = f => { f.docs = true; vgo(f); };
viewScreen.vf = true;
function openView() { go(viewScreen); pull(true); }
window.addEventListener('popstate', () => { viewOpen = stack.includes(viewScreen); });

/** شريط الأقسام أسفل الشاشة: المسموح بها فقط. */
function tabBar(tabs) {
  // القسم المفتوح ظاهر في الشريط حتى لو كان في آخره (الشريط يُسحب جانباً)
  setTimeout(() => { const on = document.querySelector('.tabbar .on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' }); });
  return h('nav', { class: 'tabbar', 'aria-label': T('الأقسام') }, tabs.map(([k, , t, ic]) => h('button', { class: view.tab === k ? 'on' : '', 'aria-current': view.tab === k ? 'page' : null,
    onclick: () => { if (view.tab !== k) { view.tab = k; view.q = ''; paint(); window.scrollTo(0, 0); } } }, h('span', { class: 'ic', 'aria-hidden': 'true' }, ic), h('span', null, T(t)))));
}

function viewScreen() {
  viewOpen = true;
  if (!view.link) return linkScreen();
  const s = view.snap;
  const status = h('div', { class: 'card' },
    h('div', { class: 'row' }, h('b', null, view.link.company || T('البرنامج')), h('span', { class: 'tag' + (deskOn() ? '' : ' warn') }, deskOn() ? T('البرنامج مفتوح') : T('البرنامج مغلق'))),
    h('div', { class: 'soft' }, s ? [T('آخر تحديث للبيانات: '), N(when(s.CreatedAt))] : T('لم تصل البيانات بعد.')),
    !deskOn() && view.deskSeen && h('div', { class: 'soft' }, T('آخر ظهور للبرنامج: '), ago(view.deskSeen)),
    view.error && h('div', { class: 'warn' }, view.error),
    h('button', { class: 'main full gap', disabled: refreshing, onclick: refreshNow }, refreshing ? T('جارٍ التحديث…') : T('تحديث')));
  const top = () => vhead(T('شاشة العرض'), h('button', { class: 'icon', 'aria-label': T('الإعدادات'), onclick: () => vgo(viewSettings) }, '⚙'));
  if (!s) return [top(), status, h('p', { class: 'soft' }, T('تصل البيانات حين يكون البرنامج الرئيسي مفتوحاً ومتصلاً بالإنترنت.'))];
  const tabs = VC.sectionsOf(s);
  if (!tabs.length) return [top(), status, h('p', { class: 'soft' }, T('لم يسمح صاحب البرنامج بعرض أي قسم على هذا الهاتف بعد.'))];
  if (!tabs.some(t => t[0] === view.tab)) view.tab = tabs[0][0];
  const box = h('div');
  const dated = ['invoices', 'purchases', 'payments'].includes(view.tab);
  const [from, to] = rangeOf(view.range, s.To);
  const fill = () => box.replaceChildren(...[dated ? listOf(s, from, to) : sectionOf(s)].flat(Infinity).filter(x => x instanceof Node));
  fill();
  const search = h('input', { value: view.q, autocomplete: 'off', placeholder: T(PLACEHOLDER[view.tab] || 'بحث'), oninput: e => { view.q = e.target.value; fill(); } });
  return [
    top(), status,
    dated ? h('div', { class: 'card' }, h('div', { class: 'two' },
      field(T('المدة'), select(RANGES.map(([k, t]) => [k, s.To === dayOf(new Date()) || k === 'all' ? T(t) : k === 'week' ? T('7 أيام حتى {0}', s.To) : k === 'month' ? T('شهر {0}', s.To.slice(0, 7)) : T('يوم {0}', rangeOf(k, s.To)[0])]), view.range, v => { view.range = v; paint(); })),
      field(T('بحث'), search)),
      h('p', { class: 'soft' }, TI('في الهاتف آخر {0} يوماً، من {1} إلى {2}.', Math.round((Date.parse(s.To) - Date.parse(s.From)) / 864e5) + 1, s.From, s.To)))
      : h('div', { class: 'card' }, field(T('بحث'), search)),
    box,
    tabBar(tabs)];
}
const PLACEHOLDER = { invoices: 'مطعم أو رقم', payments: 'مطعم أو رقم', purchases: 'مورد أو صنف', customers: 'اسم المطعم', suppliers: 'اسم المورد أو التقرير', stock: 'اسم الصنف', treasury: 'بيان أو مبلغ', reports: 'اسم التقرير' };
const groupHead = (d, total) => h('h2', { class: 'row' }, h('span', { class: 'num' }, d), N(total));

function listOf(s, from, to) {
  if (view.tab === 'invoices') {
    const list = VC.findInvoices(s, view.q, from, to), t = VC.totals.invoices(list);
    return [h('div', { class: 'card' }, vrow('عدد الفواتير', String(t.Count)), vrow('الإجمالي', t.Total), vrow('دُفع منها', t.Paid, 'soft'), vrow('المتبقي من هذه الفواتير', t.Left, 'total'),
      h('p', { class: 'soft' }, T('لفواتير المدة المعروضة فقط، وليس رصيد المطاعم كاملاً (الرصيد الافتتاحي والدفعات الزائدة في كشف الحساب بالبرنامج).'))),
      list.length ? VC.byDay(list).slice(0, 60).map(g => [groupHead(g.Date, VC.sum(g.Items, i => i.Total)), g.Items.map(i => h('button', { class: 'card doc', onclick: () => vdoc(() => invoiceScreen(i)) },
        h('div', { class: 'row' }, h('b', null, named(i.Customer, i.CustomerEn)), N(i.Total, 'strong')),
        h('div', { class: 'row soft' }, h('span', null, h('span', { class: 'num' }, i.Number), i.Branch ? ' • ' + i.Branch : ''), h('span', { class: 'tag' + (i.State === 3 ? ' warn' : '') }, T(VC.stateText(i))))))])
        : h('p', { class: 'soft' }, T('لا فواتير بهذا البحث في هذه المدة.'))];
  }
  if (view.tab === 'purchases') {
    const list = VC.findPurchases(s, view.q, from, to), costs = VC.findCosts(s, view.q, from, to), t = VC.totals.purchases(list, costs);
    const days = VC.byDay([...list, ...costs.map(c => Object.assign({ cost: true }, c))]);
    return [h('div', { class: 'card' }, vrow('عدد المشتريات', String(t.Count)), vrow('المشتريات', t.Total), vrow('النثريات', t.Costs, 'soft'), vrow('الإجمالي مع النثريات', VC.money(t.Total + t.Costs), 'total')),
      days.length ? days.slice(0, 60).map(g => [groupHead(g.Date, VC.sum(g.Items, x => x.cost ? x.Amount : x.Total)), g.Items.filter(x => !x.cost).map(p => h('button', { class: 'card doc', onclick: () => vgo(() => purchaseScreen(p)) },
        h('div', { class: 'row' }, h('b', null, p.Supplier), N(p.Total, 'strong')),
        h('div', { class: 'soft' }, p.Lines.slice(0, 3).map(l => named(l.Item, l.ItemEn)).join('، ') + (p.Lines.length > 3 ? '…' : ''), ' • ', T(VC.fromText(p))))),
        g.Items.some(x => x.cost) && h('div', { class: 'card' }, h('b', null, T('نثريات اليوم')), g.Items.filter(x => x.cost).map(c => h('div', { class: 'row soft' },
          h('span', null, T(c.Title), c.Supplier ? ' — ' + c.Supplier : '', c.Notes ? ' — ' + c.Notes : '', ' • ', T(c.FromText)), N(c.Amount))))])
        : h('p', { class: 'soft' }, T('لا مشتريات بهذا البحث في هذه المدة.'))];
  }
  const list = VC.findPayments(s, view.q, from, to), t = VC.totals.payments(list);
  return [VC.canCollect(s) && h('button', { class: 'main full gap', onclick: () => { collectScreen.f = null; vgo(collectScreen); } }, T('تسجيل تحصيل')),
    opsCard(VC.COLLECT),
    h('div', { class: 'card' }, vrow('عدد الدفعات', String(t.Count)), vrow('إجمالي التحصيل', t.Total, 'total'),
    Object.entries(t.ByMethod).map(([m, v]) => row(T(m || 'غير ذلك'), v, 'soft'))),
    list.length ? VC.byDay(list).slice(0, 60).map(g => [groupHead(g.Date, VC.sum(g.Items, p => p.Amount)), g.Items.map(p => h('div', { class: 'card' },
      h('div', { class: 'row' }, h('b', null, p.Customer), N(p.Amount, 'strong')),
      h('div', { class: 'soft' }, T(VC.methodText(p)), p.Courier ? ' • ' + p.Courier : '', p.Invoice ? [T('، فاتورة '), h('span', { class: 'num' }, p.Invoice)] : '', p.Reference ? ' • ' + p.Reference : ''),
      p.Notes && h('div', { class: 'soft' }, p.Notes)))])
      : h('p', { class: 'soft' }, T('لا تحصيل بهذا البحث في هذه المدة.'))];
}

// ------------------------------------------------------------------ الأقسام الجديدة: من تقارير البرنامج نفسها
function sectionOf(s) {
  if (view.tab === 'customers') {
    const list = VC.statements(s, view.q), all = VC.statements(s, '');
    const aging = VC.reportsIn(s, 'customers').find(r => r.Key === 'aging');
    return [h('div', { class: 'card' }, vrow('عدد المطاعم', String(all.length)), vrow('على المطاعم', VC.sum(all, r => r.Balance), 'total'), vrow('منها متأخر', VC.sum(all, r => r.Overdue), 'soft'),
      aging && h('button', { class: 'full gap', onclick: () => vdoc(() => reportScreen(aging)) }, T('أعمار الديون'))),
      list.length ? list.slice(0, 300).map(r => h('button', { class: 'card doc', onclick: () => vdoc(() => reportScreen(r, named(r.Name, r.NameEn))) },
        h('div', { class: 'row' }, h('b', null, named(r.Name, r.NameEn)), N(r.Balance || 0, 'strong')),
        r.Overdue > 0 ? h('div', { class: 'row soft' }, h('span', null, T('متأخر')), h('span', { class: 'tag warn' }, N(r.Overdue))) : h('div', { class: 'soft' }, T('لا متأخر'))))
        : h('p', { class: 'soft' }, T('لا مطعم بهذا الاسم.'))];
  }
  const list = VC.reportsIn(s, view.tab).filter(r => !view.q || [r.Title, r.Subtitle, T(r.Title)].some(t => VC.norm(t).includes(VC.norm(view.q))) || VC.findRows(r, view.q).length);
  const head = view.tab === 'treasury' ? [VC.canSpend(s) && h('button', { class: 'main full gap', onclick: () => { expenseScreen.f = null; vgo(expenseScreen); } }, T('تسجيل مصروف')), opsCard(VC.EXPENSE)] : [];
  if (!list.length) return [...head, h('p', { class: 'soft' }, view.q ? T('لا شيء بهذا البحث.') : T('لا تقارير في هذا القسم بعد.'))];
  return [...head, ...list.map(r => h('button', { class: 'card doc', onclick: () => vdoc(() => reportScreen(r, null, view.q)) },
    h('div', { class: 'row' }, h('b', null, T(r.Title)), h('span', { class: 'tag' }, T('{0} سطر', r.Rows.length))),
    r.Subtitle && h('div', { class: 'soft' }, TI(r.Subtitle)),
    r.Summary.slice(0, 2).map(([k, v]) => h('div', { class: 'row soft' }, h('span', null, T(k)), N(v)))))];
}

/** التقرير كما في البرنامج: الملخص، والجدول (بحث في صفوفه)، والإجمالي، والملاحظة، وPDF. */
function reportScreen(r, name, q0) {
  let q = q0 || '';
  const cols = r.Columns;
  const cls = (c, i) => [VC.numericColumn(c) ? 'n' : '', !VC.numericColumn(c) && c.Width >= 1.6 ? 'wrap' : ''].join(' ').trim() || null;
  const body = h('tbody');
  const fill = () => body.replaceChildren(...VC.findRows(r, q).map(x => h('tr', { class: 't' + x.Tone }, x.Cells.map((t, i) => h('td', { class: cls(cols[i], i) }, VC.numericColumn(cols[i]) ? N(t) : TI(t))))));
  fill();
  const title = name ? T(r.Title) + ' — ' + name : T(r.Title);
  const doc = () => ({
    rtl: VT.lang() !== 'en', heading: [view.snap.Company && named(view.snap.Company, view.snap.CompanyEn)], title: T(r.Title) + (name ? ' — ' + name : ''),
    meta: [r.Subtitle && [T('الفترة'), T(r.Subtitle)]].filter(Boolean).concat(r.Summary.map(([k, v]) => [T(k), v])),
    cols: cols.map(c => ({ h: T(c.Header), w: c.Width, num: VC.numericColumn(c) })),
    rows: VC.findRows(r, q).map(x => ({ cells: x.Cells.map((t, i) => VC.numericColumn(cols[i]) ? t : T(t)), tone: x.Tone })),
    totals: r.Totals && r.Totals.Cells.map((t, i) => VC.numericColumn(cols[i]) ? t : T(t)), foot: r.Footnote && T(r.Footnote)
  });
  return [vhead(name || T(r.Title)),
    printedCard(VC.wantOf(r), title),
    h('div', { class: 'card' }, name && h('b', null, T(r.Title)), r.Subtitle && h('div', { class: 'soft' }, TI(r.Subtitle)),
      r.Summary.map(([k, v]) => h('div', { class: 'row' }, h('span', null, T(k)), N(v)))),
    r.Rows.length > 12 && h('div', { class: 'card' }, field(T('بحث في التقرير'), h('input', { value: q, autocomplete: 'off', oninput: e => { q = e.target.value; fill(); } }))),
    h('div', { class: 'card scroll' }, h('table', { class: 'rep' },
      h('thead', null, h('tr', null, cols.map((c, i) => h('th', { class: cls(c, i) }, T(c.Header))))),
      body,
      r.Totals && h('tfoot', null, h('tr', { class: 't4' }, r.Totals.Cells.map((t, i) => h('td', { class: cls(cols[i], i) }, VC.numericColumn(cols[i]) ? N(t) : TI(t))))))),
    !r.Rows.length && h('p', { class: 'soft' }, T('لا حركات في هذه المدة.')),
    r.Footnote && h('p', { class: 'soft' }, TI(r.Footnote)),
    pdfButton(doc, title),
    h('p', { class: 'soft' }, T('للعرض فقط. أي تعديل يكون من البرنامج نفسه.'))];
}

/** نصوص الفاتورة بلغتها كما تُطبع (0 عربي، 1 إنجليزي، 2 باللغتين). */
const invText = (lang, ar) => lang === 1 ? VT.en(ar) : lang === 2 ? `${ar} / ${VT.en(ar)}` : ar;

/** الفاتورة كما تُطبع: الشركة، والرقم والتاريخ، والمطعم، والبنود، والمجموع. */
function invoiceScreen(i) {
  const s = view.snap, en = i.Language === 1, L = ar => invText(i.Language, ar);
  const doc = () => ({
    rtl: i.Language !== 1, heading: [en ? s.CompanyEn || s.Company : s.Company, s.Phone, s.Address].filter(Boolean), title: L('فاتورة'),
    meta: [[L('رقم الفاتورة'), i.Number], i.Manual && [L('رقم الدفتر'), i.Manual], [L('التاريخ'), i.Date], [L('تاريخ الاستحقاق'), i.Due],
      [L('المطعم'), en ? i.CustomerEn || i.Customer : i.Customer || i.CustomerEn], i.Branch && [L('الفرع'), i.Branch]].filter(Boolean),
    cols: [{ h: L('الصنف'), w: 2.2 }, { h: L('الكمية'), w: 1, num: true }, { h: L('السعر'), w: 0.9, num: true }, { h: L('المبلغ'), w: 1, num: true }],
    rows: i.Lines.map(l => ({ cells: [VC.itemName(l, i.Language), P.qtyText(l.Qty) + ' ' + l.Unit, M.fmt(l.Price), M.fmt(l.Total)], tone: 0 })),
    sums: [[L('الإجمالي'), M.fmt(i.Total)], [L('المدفوع'), M.fmt(i.Paid)], [L('المتبقي'), M.fmt(VC.left(i))]], foot: i.Notes
  });
  const want = VC.wantOf(i, 'invoice'), printedName = T('فاتورة') + ' ' + i.Number + ' ' + (en ? i.CustomerEn || i.Customer : i.Customer);
  if (want) autoAsk(want);
  const k = want && VC.docKey(want), shown = !!want && docs.some(x => x.Key === k && x.Ver === (want.Ver || '') && x.Pages && x.Pages.length);
  // حين تصل الصورة المطبوعة تكون هي الفاتورة، وتنزل بطاقة البيانات تحتها مطويّة
  const fold = card => shown ? h('details', { class: 'card' }, h('summary', null, T('تفاصيل الفاتورة')), card) : card;
  return [vhead(T('فاتورة') + ' ' + i.Number),
    printedCard(want, printedName),
    fold(h('div', { class: shown ? 'inv' : 'card inv' },
      h('div', { class: 'inv-head' }, h('b', null, en ? s.CompanyEn || s.Company : s.Company), s.Phone && h('div', { class: 'soft num' }, s.Phone), s.Address && h('div', { class: 'soft' }, s.Address)),
      h('div', { class: 'row gap' }, h('span', null, T('رقم الفاتورة')), h('b', { class: 'num' }, i.Number)),
      i.Manual && vrow('رقم الدفتر', i.Manual, 'soft'),
      h('div', { class: 'row' }, h('span', null, T('التاريخ')), N(i.Date)),
      h('div', { class: 'row' }, h('span', null, T('المطعم')), h('b', null, en ? i.CustomerEn || i.Customer : i.Customer || i.CustomerEn)),
      i.Branch && h('div', { class: 'row' }, h('span', null, T('الفرع')), h('span', null, i.Branch)),
      h('table', { class: 'lines' },
        h('thead', null, h('tr', null, h('th', null, T('الصنف')), h('th', null, T('الكمية')), h('th', null, T('السعر')), h('th', null, T('المبلغ')))),
        h('tbody', null, i.Lines.map(l => h('tr', null, h('td', null, VC.itemName(l, i.Language)), h('td', { class: 'end' }, h('span', { class: 'num' }, P.qtyText(l.Qty)), ' ', l.Unit), h('td', { class: 'num' }, M.fmt(l.Price)), h('td', { class: 'num' }, M.fmt(l.Total)))))),
      !i.Lines.length && h('p', { class: 'soft' }, T('فاتورة بالمجموع فقط (من الدفتر).')),
      vrow('الإجمالي', i.Total, 'total'),
      vrow('المدفوع', i.Paid, 'soft'), vrow('المتبقي', VC.left(i), 'soft'),
      h('div', { class: 'row gap' }, h('span', null, T('الحالة')), h('span', { class: 'tag' + (i.State === 3 ? ' warn' : '') }, T(VC.stateText(i)), i.State === 3 && i.Overdue ? ' ' + T('({0} يوم)', i.Overdue) : '')),
      h('div', { class: 'row soft' }, h('span', null, T('الحالة في يوم البيانات')), N(s.To)),
      h('div', { class: 'row soft' }, h('span', null, T('تاريخ الاستحقاق')), N(i.Due)),
      i.Notes && h('div', { class: 'soft gap' }, i.Notes))),
    !shown && pdfButton(doc, printedName),
    h('p', { class: 'soft' }, T('للعرض فقط. أي تعديل يكون من البرنامج نفسه.'))];
}

function purchaseScreen(p) {
  const doc = () => ({
    rtl: VT.lang() !== 'en', heading: [named(view.snap.Company, view.snap.CompanyEn)], title: T('مشتريات') + ' — ' + p.Supplier,
    meta: [[T('المورد'), p.Supplier], [T('التاريخ'), p.Date], [T('الدفع'), T(VC.fromText(p))]],
    cols: [{ h: T('الصنف'), w: 2.2 }, { h: T('الكمية'), w: 1, num: true }, { h: T('السعر'), w: 0.9, num: true }, { h: T('المبلغ'), w: 1, num: true }],
    rows: p.Lines.map(l => ({ cells: [named(l.Item, l.ItemEn) + (l.Note ? ' (' + T('الصافي') + ' ' + l.Note + ')' : ''), P.qtyText(l.Qty) + ' ' + l.Unit, M.fmt(l.Price), M.fmt(l.Total)], tone: 0 })),
    sums: [[T('الإجمالي'), M.fmt(p.Total)]].concat(p.Costs > 0 ? [[T('نثريات مربوطة بهذا الشراء'), M.fmt(p.Costs)]] : []), foot: p.Notes
  });
  return [vhead(T('مشتريات') + ' ' + p.Supplier),
    h('div', { class: 'card inv' },
      h('div', { class: 'row' }, h('span', null, T('المورد')), h('b', null, p.Supplier)),
      h('div', { class: 'row' }, h('span', null, T('التاريخ')), N(p.Date)),
      h('div', { class: 'row' }, h('span', null, T('الدفع')), h('span', null, T(VC.fromText(p)))),
      h('table', { class: 'lines' },
        h('thead', null, h('tr', null, h('th', null, T('الصنف')), h('th', null, T('الكمية')), h('th', null, T('السعر')), h('th', null, T('المبلغ')))),
        h('tbody', null, p.Lines.map(l => h('tr', null, h('td', null, named(l.Item, l.ItemEn), l.Note && h('div', { class: 'soft' }, T('الصافي'), ' ', l.Note)), h('td', { class: 'end' }, h('span', { class: 'num' }, P.qtyText(l.Qty)), ' ', l.Unit), h('td', { class: 'num' }, M.fmt(l.Price)), h('td', { class: 'num' }, M.fmt(l.Total)))))),
      vrow('الإجمالي', p.Total, 'total'),
      p.Costs > 0 && vrow('نثريات مربوطة بهذا الشراء', p.Costs, 'soft'),
      p.Notes && h('div', { class: 'soft gap' }, p.Notes)),
    pdfButton(doc, T('مشتريات') + ' ' + p.Supplier + ' ' + p.Date),
    h('p', { class: 'soft' }, T('للعرض فقط.'))];
}

function linkScreen() {
  if (view.pending) {
    waitAck();
    return [vhead(T('ربط شاشة العرض')), h('div', { class: 'card' }, h('b', null, T('بانتظار البرنامج الرئيسي…')),
      h('p', { class: 'soft' }, T('أُرسل طلب الربط. يكتمل خلال دقيقة إذا كان البرنامج الرئيسي مفتوحاً ومتصلاً بالإنترنت. يمكنك إغلاق التطبيق والعودة لاحقاً.')),
      h('button', { class: 'bad full gap', onclick: async () => { if (!confirm(T('إلغاء طلب الربط؟'))) return; await vdel('pending'); view.pending = null; paint(); } }, T('إلغاء الطلب')))];
  }
  const box = h('textarea', { rows: 4, dir: 'ltr', autocomplete: 'off', spellcheck: false, placeholder: 'VFV1.…', 'aria-label': T('رمز الربط') });
  const name = h('input', { value: 'هاتف المدير', autocomplete: 'off', 'aria-label': T('اسم هذا الهاتف') });
  const paste = async () => { try { box.value = await navigator.clipboard.readText(); } catch (e) { toast(T('الصق الرمز بالضغط المطوّل على المربع.')); } };
  return [vhead(T('ربط شاشة العرض')),
    h('div', { class: 'card' }, h('p', { class: 'soft' }, T('اطلب من صاحب البرنامج «رمز ربط شاشة المدير»، وهو صالح مرة واحدة ولمدة يوم. انسخه من الرسالة والصقه هنا.')),
      field(T('رمز الربط'), box), h('button', { class: 'full gap', onclick: paste }, T('لصق')),
      field(T('اسم هذا الهاتف (يراه صاحب البرنامج)'), name),
      h('button', { class: 'main full gap', onclick: e => { e.target.disabled = true; linkWith(box.value, name.value.trim()).finally(() => { e.target.disabled = false; }); } }, T('ربط'))),
    langCard(),
    h('p', { class: 'soft' }, T('لا يحتاج الهاتف حساب جوجل. البيانات تصل مشفّرة ولا يفتحها غير هذا الهاتف، وهي للعرض فقط.'))];
}

/** اختيار لغة شاشة العرض (يُحفظ في هذا الهاتف). */
const langCard = () => h('div', { class: 'card' }, field(T('اللغة'), select([['ar', 'العربية'], ['en', 'English']], VT.lang(), v => { VT.setLang(v); paint(); })));

function viewSettings() {
  return [vhead(T('إعدادات شاشة العرض')),
    langCard(),
    h('div', { class: 'card' }, vrow('اسم الهاتف', view.link.name || 'هاتف المدير'), h('div', { class: 'row soft' }, h('span', null, T('رُبط في')), N(when(view.link.at))),
      h('p', { class: 'soft' }, T('التحديث يصل وحده خلال ثوانٍ والتطبيق مفتوح، أو بزر «تحديث».'))),
    h('button', { class: 'bad full', onclick: async () => {
      const left = unfinished().length;
      if (!confirm(T('مسح شاشة العرض من هذا الهاتف؟ تحتاج بعدها رمز ربط جديداً. البرنامج لا يتأثر.') + (left ? ' ' + T('{0} عملية لم تصل البرنامج بعد تبقى على الهاتف حتى الربط من جديد.', left) : ''))) return;
      await wipe(T('مُسحت شاشة العرض من هذا الهاتف.'));
      history.back();
    } }, T('مسح الربط من هذا الهاتف'))];
}
linkScreen.vf = viewSettings.vf = true;

// ------------------------------------------------------------------ البداية
(async () => {
  try {
    view.link = await vget('link') || null;
    view.pending = await vget('pending') || null;
    docs = await vget('docs') || [];
    wants = await vget('wants') || [];
    ops = await vget('ops') || [];
    view.snapMod = await vget('snapMod') || null;
    statPick = await vget('statPick') || null;
    const raw = await vget('snap');
    if (view.link && raw) { try { await loadSnap(bytesOf(raw)); } catch (e) { /* يُجلب من جديد */ } }
  } catch (e) { /* ذاكرة التطبيق غير متاحة: تظهر الرسالة من app.js */ }
  if (view.pending) waitAck();
  let ticks = 0;
  setInterval(() => { if (document.hidden || !view.link) return; if (view.oldServer && ++ticks % OLD_SERVER_EVERY) return; pull(true); }, VIEW_EVERY);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && view.link && Date.now() - view.checkedAt > 60000) pull(true); });
  if (atHome) paint();
})();
