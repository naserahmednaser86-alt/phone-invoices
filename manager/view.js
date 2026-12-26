// «شاشة العرض» داخل نسخة المدير: الفواتير والمشتريات والتحصيل كما في البرنامج، للعرض فقط.
// تصل عبر خادم جوجل الصغير، مشفّرة بمفتاح هذا الهاتف وحده. لا شيء هنا يغيّر حسابات البرنامج.
// يستعمل أدوات app.js (h وgo وhead وtoast وN وrow وfield وwhen).
'use strict';
const VC = ViewCore;
const VIEW_EVERY = 3 * 60 * 1000;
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

async function wipe(why) {
  await vdel('link'); await vdel('pending'); await vdel('snap');
  view = Object.assign(view, { link: null, pending: null, snap: null, deskSeen: null });
  if (why) toast(why, 8000);
}

// ------------------------------------------------------------------ الوقت
// وقت الخادم لا وقت الهاتف: ساعة الهاتف قد تختلف
const serverNow = () => Date.now() + view.skew;
const ago = iso => {
  if (!iso) return 'غير معروف';
  const m = Math.round((serverNow() - Date.parse(iso)) / 60000);
  return m < 1 ? 'الآن' : m < 60 ? `قبل ${m} دقيقة` : m < 1440 ? `قبل ${Math.round(m / 60)} ساعة` : when(iso);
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

// ------------------------------------------------------------------ الجلب
async function loadSnap(bytes) {
  const s = await VC.openSnap(bytesOf(view.link.device), bytesOf(view.link.key), bytes);
  if (!s) throw new Error('وصل ملف لا يُفتح بمفتاح هذا الهاتف. اطلب رمز ربط جديداً إن تكرر.');
  if (s.Revoked) { await wipe('أُلغي ربط هذا الهاتف من البرنامج، ومُسحت البيانات منه.'); return null; }
  if (s.Format !== 1) throw new Error('البيانات من نسخة أحدث من البرنامج. حدّث التطبيق من الإعدادات.');
  // لقطة أقدم مما عندنا لا تحل محلها (نسخة قديمة من الخادم)
  if (view.snap && Date.parse(s.CreatedAt) < Date.parse(view.snap.CreatedAt)) return view.snap;
  view.snap = s;
  await vput('snap', Array.from(bytes));
  if (!view.tab || !s.Show[{ invoices: 'Invoices', purchases: 'Purchases', payments: 'Collections' }[view.tab]]) view.tab = s.Show.Invoices ? 'invoices' : s.Show.Purchases ? 'purchases' : 'payments';
  return s;
}
async function pull(quiet) {
  if (!view.link || view.busy) return;
  view.busy = true;
  try {
    const r = await VC.get(view.link, VC.snapName(bytesOf(view.link.device)));
    view.deskSeen = r.deskSeen;
    if (r.now) view.skew = Date.parse(r.now) - Date.now();
    view.checkedAt = Date.now();
    view.error = '';
    if (r.bytes) await loadSnap(r.bytes);
  } catch (e) {
    // الخادم لم يعد يقبل هذا الهاتف (خادم جديد في البرنامج): لا تبقى عنده بيانات
    if (e.code === 'unauthorized') { await wipe('لم يعد هذا الهاتف مربوطاً ببرنامج الشركة، ومُسحت البيانات منه. اطلب رمز ربط جديداً.'); }
    else { view.error = e.message; if (!quiet) toast(e.message, 6000); }
  }
  finally { view.busy = false; if (onView()) later(); }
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
    const req = await VC.requestFile(bytesOf(view.link.device), bytesOf(view.link.key), 'refresh');
    const sent = await VC.put(view.link, req.name, req.bytes), asked = Date.parse(sent.now || '') || serverNow();
    let seenAt = -1;
    for (let i = 0; i < 18; i++) {
      await new Promise(x => setTimeout(x, 5000));
      await pull(true);
      if (!view.link) return;
      if (view.snap && view.snap.CreatedAt !== had) { toast('وصلت أحدث البيانات.'); return; }
      // البرنامج قرأ الطلب (ظهر بعد إرساله، بوقت الخادم). يُنتظر قليلاً لنشره إن تغيّر شيء، ثم: لا جديد
      // «آخر ظهور» يُكتب مرة كل 20 ثانية، وقد يتأخر ظهور الطلب في بحث جوجل: دورة ثانية للبرنامج بعد الطلب
      if (seenAt < 0 && view.deskSeen && Date.parse(view.deskSeen) > asked + 30000) seenAt = i;
      if (seenAt >= 0 && i - seenAt >= 4) { toast('البيانات محدّثة: لا جديد في البرنامج.'); return; }
    }
    toast(deskOn() ? 'لم يصل رد بعد. حاول بعد قليل.' : 'البرنامج الرئيسي مغلق الآن. تظهر آخر بيانات وصلت.', 6000);
  } catch (x) { toast(x.message, 6000); }
  finally { refreshing = false; if (onView()) paint(); }
}

// ------------------------------------------------------------------ الربط
async function linkWith(text, name) {
  let c;
  try { c = VC.decodeCode(text); } catch (x) { toast(x.message, 6000); return; }
  if (Date.now() > c.expires) { toast('انتهت صلاحية رمز الربط (24 ساعة). اطلب رمزاً جديداً.', 6000); return; }
  const device = crypto.getRandomValues(new Uint8Array(16)), me = await VC.newPhoneKey();
  // يُحفظ الطلب أولاً ثم يُرسل: لا يُستهلك الرمز في البرنامج وليس عند الهاتف مفتاحه
  const pending = { code: text.match(/VFV1\.[A-Za-z0-9_-]+/)[0], device: Array.from(device), jwk: me.jwk, pub: Array.from(me.pub), name, at: Date.now() };
  try { await vput('pending', pending); } catch (x) { toast('تعذر الحفظ في ذاكرة التطبيق. افتح التطبيق من الشاشة الرئيسية وحاول مرة أخرى.', 8000); return; }
  try { await sendBind(pending); }
  catch (x) {
    // انقطع الاتصال: ربما وصل الطلب. يبقى محفوظاً ويُعاد إرساله بالمفتاح نفسه، والبرنامج يجيب الهاتف نفسه بالرد نفسه
    if (x.code !== 'network') { await vdel('pending'); toast(x.message, 6000); return; }
    toast('انقطع الاتصال. يُعاد إرسال الطلب وحده.', 5000);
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
        if (!ack.Ok) { await vdel('pending'); view.pending = null; toast(ack.Message || 'رُفض الربط. اطلب رمزاً جديداً.', 8000); paint(); return; }
        const key = await VC.deviceKey(mine.jwk, VC.unb64(ack.Public), c.invite, device);
        view.link = { url: c.url, token: c.token, device: Array.from(device), key: Array.from(key), company: ack.Company || c.company, name: mine.name, at: new Date().toISOString() };
        await vput('link', view.link);
        await vdel('pending');
        view.pending = null;
        toast('تم الربط. البيانات تصل خلال دقيقة.', 5000);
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

// ------------------------------------------------------------------ الشاشات
let viewOpen = false;
const onView = () => viewOpen && stack.length && stack[stack.length - 1] === viewScreen;
function openView() { go(viewScreen); pull(true); }
window.addEventListener('popstate', () => { viewOpen = stack.includes(viewScreen); });

function viewScreen() {
  viewOpen = true;
  if (!view.link) return linkScreen();
  const s = view.snap;
  const status = h('div', { class: 'card' },
    h('div', { class: 'row' }, h('b', null, view.link.company || 'البرنامج'), h('span', { class: 'tag' + (deskOn() ? '' : ' warn') }, deskOn() ? 'البرنامج مفتوح' : 'البرنامج مغلق')),
    h('div', { class: 'soft' }, s ? ['آخر تحديث للبيانات: ', N(when(s.CreatedAt))] : 'لم تصل البيانات بعد.'),
    !deskOn() && view.deskSeen && h('div', { class: 'soft' }, 'آخر ظهور للبرنامج: ', ago(view.deskSeen)),
    view.error && h('div', { class: 'warn' }, view.error),
    h('button', { class: 'main full gap', disabled: refreshing, onclick: refreshNow }, refreshing ? 'جارٍ التحديث…' : 'تحديث'));
  const top = () => head('شاشة العرض', h('button', { class: 'icon', 'aria-label': 'الإعدادات', onclick: () => go(viewSettings) }, '⚙'));
  if (!s) return [top(), status,
    h('p', { class: 'soft' }, 'تصل البيانات حين يكون البرنامج الرئيسي مفتوحاً ومتصلاً بالإنترنت.')];
  const tabs = [['invoices', 'الفواتير', s.Show.Invoices], ['purchases', 'المشتريات', s.Show.Purchases], ['payments', 'التحصيل', s.Show.Collections]].filter(t => t[2]);
  if (!tabs.length) return [top(), status, h('p', { class: 'soft' }, 'لم يسمح صاحب البرنامج بعرض أي قسم على هذا الهاتف بعد.')];
  const [from, to] = rangeOf(view.range, s.To);
  const box = h('div');
  const fill = () => box.replaceChildren(...[listOf(s, from, to)].flat(Infinity).filter(x => x instanceof Node));
  fill();
  return [
    top(), status,
    h('div', { class: 'tabs' }, tabs.map(([k, t]) => h('button', { class: view.tab === k ? 'main' : '', onclick: () => { view.tab = k; paint(); } }, t))),
    h('div', { class: 'card' }, h('div', { class: 'two' },
      field('المدة', select(RANGES.map(([k, t]) => [k, s.To === dayOf(new Date()) || k === 'all' ? t : k === 'week' ? '7 أيام حتى ' + s.To : k === 'month' ? 'شهر ' + s.To.slice(0, 7) : 'يوم ' + rangeOf(k, s.To)[0]]), view.range, v => { view.range = v; paint(); })),
      field('بحث', h('input', { value: view.q, autocomplete: 'off', placeholder: view.tab === 'purchases' ? 'مورد أو صنف' : 'مطعم أو رقم', oninput: e => { view.q = e.target.value; fill(); } }))),
      h('p', { class: 'soft' }, 'في الهاتف آخر ', N(String(Math.round((Date.parse(s.To) - Date.parse(s.From)) / 864e5) + 1)), ' يوماً، من ', N(s.From), ' إلى ', N(s.To), '.')),
    box];
}
const groupHead = (d, total) => h('h2', { class: 'row' }, h('span', { class: 'num' }, d), N(total));

function listOf(s, from, to) {
  if (view.tab === 'invoices') {
    const list = VC.findInvoices(s, view.q, from, to), t = VC.totals.invoices(list);
    return [h('div', { class: 'card' }, row('عدد الفواتير', String(t.Count)), row('الإجمالي', t.Total), row('دُفع منها', t.Paid, 'soft'), row('المتبقي من هذه الفواتير', t.Left, 'total'),
      h('p', { class: 'soft' }, 'لفواتير المدة المعروضة فقط، وليس رصيد المطاعم كاملاً (الرصيد الافتتاحي والدفعات الزائدة في كشف الحساب بالبرنامج).')),
      list.length ? VC.byDay(list).slice(0, 60).map(g => [groupHead(g.Date, VC.sum(g.Items, i => i.Total)), g.Items.map(i => h('button', { class: 'card doc', onclick: () => go(() => invoiceScreen(i)) },
        h('div', { class: 'row' }, h('b', null, i.Customer), N(i.Total, 'strong')),
        h('div', { class: 'row soft' }, h('span', null, h('span', { class: 'num' }, i.Number), i.Branch ? ' • ' + i.Branch : ''), h('span', { class: 'tag' + (i.State === 3 ? ' warn' : '') }, VC.stateText(i)))))])
        : h('p', { class: 'soft' }, 'لا فواتير بهذا البحث في هذه المدة.')];
  }
  if (view.tab === 'purchases') {
    const list = VC.findPurchases(s, view.q, from, to), costs = VC.findCosts(s, view.q, from, to), t = VC.totals.purchases(list, costs);
    const days = VC.byDay([...list, ...costs.map(c => Object.assign({ cost: true }, c))]);
    return [h('div', { class: 'card' }, row('عدد المشتريات', String(t.Count)), row('المشتريات', t.Total), row('النثريات', t.Costs, 'soft'), row('الإجمالي مع النثريات', VC.money(t.Total + t.Costs), 'total')),
      days.length ? days.slice(0, 60).map(g => [groupHead(g.Date, VC.sum(g.Items, x => x.cost ? x.Amount : x.Total)), g.Items.filter(x => !x.cost).map(p => h('button', { class: 'card doc', onclick: () => go(() => purchaseScreen(p)) },
        h('div', { class: 'row' }, h('b', null, p.Supplier), N(p.Total, 'strong')),
        h('div', { class: 'soft' }, p.Lines.slice(0, 3).map(l => l.Item).join('، ') + (p.Lines.length > 3 ? '…' : ''), ' • ', VC.fromText(p)))),
        g.Items.some(x => x.cost) && h('div', { class: 'card' }, h('b', null, 'نثريات اليوم'), g.Items.filter(x => x.cost).map(c => h('div', { class: 'row soft' },
          h('span', null, c.Title, c.Supplier ? ' — ' + c.Supplier : '', c.Notes ? ' — ' + c.Notes : '', ' • ', c.FromText), N(c.Amount))))])
        : h('p', { class: 'soft' }, 'لا مشتريات بهذا البحث في هذه المدة.')];
  }
  const list = VC.findPayments(s, view.q, from, to), t = VC.totals.payments(list);
  return [h('div', { class: 'card' }, row('عدد الدفعات', String(t.Count)), row('إجمالي التحصيل', t.Total, 'total'),
    Object.entries(t.ByMethod).map(([m, v]) => row(m || 'غير ذلك', v, 'soft'))),
    list.length ? VC.byDay(list).slice(0, 60).map(g => [groupHead(g.Date, VC.sum(g.Items, p => p.Amount)), g.Items.map(p => h('div', { class: 'card' },
      h('div', { class: 'row' }, h('b', null, p.Customer), N(p.Amount, 'strong')),
      h('div', { class: 'soft' }, VC.methodText(p), p.Courier ? ' • ' + p.Courier : '', p.Invoice ? ['، فاتورة ', h('span', { class: 'num' }, p.Invoice)] : '', p.Reference ? ' • ' + p.Reference : ''),
      p.Notes && h('div', { class: 'soft' }, p.Notes)))])
      : h('p', { class: 'soft' }, 'لا تحصيل بهذا البحث في هذه المدة.')];
}

/** الفاتورة كما تُطبع: الشركة، والرقم والتاريخ، والمطعم، والبنود، والمجموع. */
function invoiceScreen(i) {
  const s = view.snap, en = i.Language === 1;
  return [head('فاتورة ' + i.Number),
    h('div', { class: 'card inv' },
      h('div', { class: 'inv-head' }, h('b', null, en ? s.CompanyEn || s.Company : s.Company), s.Phone && h('div', { class: 'soft num' }, s.Phone), s.Address && h('div', { class: 'soft' }, s.Address)),
      h('div', { class: 'row gap' }, h('span', null, 'رقم الفاتورة'), h('b', { class: 'num' }, i.Number)),
      i.Manual && row('رقم الدفتر', i.Manual, 'soft'),
      h('div', { class: 'row' }, h('span', null, 'التاريخ'), N(i.Date)),
      h('div', { class: 'row' }, h('span', null, 'المطعم'), h('b', null, en ? i.CustomerEn || i.Customer : i.Customer || i.CustomerEn)),
      i.Branch && h('div', { class: 'row' }, h('span', null, 'الفرع'), h('span', null, i.Branch)),
      h('table', { class: 'lines' },
        h('thead', null, h('tr', null, h('th', null, 'الصنف'), h('th', null, 'الكمية'), h('th', null, 'السعر'), h('th', null, 'المبلغ'))),
        h('tbody', null, i.Lines.map(l => h('tr', null, h('td', null, VC.itemName(l, i.Language)), h('td', { class: 'end' }, h('span', { class: 'num' }, P.qtyText(l.Qty)), ' ', l.Unit), h('td', { class: 'num' }, M.fmt(l.Price)), h('td', { class: 'num' }, M.fmt(l.Total)))))),
      !i.Lines.length && h('p', { class: 'soft' }, 'فاتورة بالمجموع فقط (من الدفتر).'),
      row('الإجمالي', i.Total, 'total'),
      row('المدفوع', i.Paid, 'soft'), row('المتبقي', VC.left(i), 'soft'),
      h('div', { class: 'row gap' }, h('span', null, 'الحالة'), h('span', { class: 'tag' + (i.State === 3 ? ' warn' : '') }, VC.stateText(i), i.State === 3 && i.Overdue ? ` (${i.Overdue} يوم)` : '')),
      h('div', { class: 'row soft' }, h('span', null, 'الحالة في يوم البيانات'), N(s.To)),
      h('div', { class: 'row soft' }, h('span', null, 'تاريخ الاستحقاق'), N(i.Due)),
      i.Notes && h('div', { class: 'soft gap' }, i.Notes)),
    h('p', { class: 'soft' }, 'للعرض فقط. أي تعديل يكون من البرنامج نفسه.')];
}

function purchaseScreen(p) {
  return [head('مشتريات ' + p.Supplier),
    h('div', { class: 'card inv' },
      h('div', { class: 'row' }, h('span', null, 'المورد'), h('b', null, p.Supplier)),
      h('div', { class: 'row' }, h('span', null, 'التاريخ'), N(p.Date)),
      h('div', { class: 'row' }, h('span', null, 'الدفع'), h('span', null, VC.fromText(p))),
      h('table', { class: 'lines' },
        h('thead', null, h('tr', null, h('th', null, 'الصنف'), h('th', null, 'الكمية'), h('th', null, 'السعر'), h('th', null, 'المبلغ'))),
        h('tbody', null, p.Lines.map(l => h('tr', null, h('td', null, l.Item, l.Note && h('div', { class: 'soft' }, 'الصافي ', l.Note)), h('td', { class: 'end' }, h('span', { class: 'num' }, P.qtyText(l.Qty)), ' ', l.Unit), h('td', { class: 'num' }, M.fmt(l.Price)), h('td', { class: 'num' }, M.fmt(l.Total)))))),
      row('الإجمالي', p.Total, 'total'),
      p.Costs > 0 && row('نثريات مربوطة بهذا الشراء', p.Costs, 'soft'),
      p.Notes && h('div', { class: 'soft gap' }, p.Notes)),
    h('p', { class: 'soft' }, 'للعرض فقط.')];
}

function linkScreen() {
  if (view.pending) {
    waitAck();
    return [head('ربط شاشة العرض'), h('div', { class: 'card' }, h('b', null, 'بانتظار البرنامج الرئيسي…'),
      h('p', { class: 'soft' }, 'أُرسل طلب الربط. يكتمل خلال دقيقة إذا كان البرنامج الرئيسي مفتوحاً ومتصلاً بالإنترنت. يمكنك إغلاق التطبيق والعودة لاحقاً.'),
      h('button', { class: 'bad full gap', onclick: async () => { if (!confirm('إلغاء طلب الربط؟')) return; await vdel('pending'); view.pending = null; paint(); } }, 'إلغاء الطلب'))];
  }
  const box = h('textarea', { rows: 4, dir: 'ltr', autocomplete: 'off', spellcheck: false, placeholder: 'VFV1.…', 'aria-label': 'رمز الربط' });
  const name = h('input', { value: 'هاتف المدير', autocomplete: 'off', 'aria-label': 'اسم هذا الهاتف' });
  const paste = async () => { try { box.value = await navigator.clipboard.readText(); } catch (e) { toast('الصق الرمز بالضغط المطوّل على المربع.'); } };
  return [head('ربط شاشة العرض'),
    h('div', { class: 'card' }, h('p', { class: 'soft' }, 'اطلب من صاحب البرنامج «رمز ربط شاشة المدير»، وهو صالح مرة واحدة ولمدة يوم. انسخه من الرسالة والصقه هنا.'),
      field('رمز الربط', box), h('button', { class: 'full gap', onclick: paste }, 'لصق'),
      field('اسم هذا الهاتف (يراه صاحب البرنامج)', name),
      h('button', { class: 'main full gap', onclick: e => { e.target.disabled = true; linkWith(box.value, name.value.trim()).finally(() => { e.target.disabled = false; }); } }, 'ربط')),
    h('p', { class: 'soft' }, 'لا يحتاج الهاتف حساب جوجل. البيانات تصل مشفّرة ولا يفتحها غير هذا الهاتف، وهي للعرض فقط.')];
}

function viewSettings() {
  return [head('إعدادات شاشة العرض'),
    h('div', { class: 'card' }, row('اسم الهاتف', view.link.name || 'هاتف المدير'), h('div', { class: 'row soft' }, h('span', null, 'رُبط في'), N(when(view.link.at))),
      h('p', { class: 'soft' }, 'التحديث يصل وحده كل 3 دقائق والتطبيق مفتوح، أو بزر «تحديث».')),
    h('button', { class: 'bad full', onclick: async () => {
      if (!confirm('مسح شاشة العرض من هذا الهاتف؟ تحتاج بعدها رمز ربط جديداً. البرنامج لا يتأثر.')) return;
      await wipe('مُسحت شاشة العرض من هذا الهاتف.');
      history.back();
    } }, 'مسح الربط من هذا الهاتف')];
}

// ------------------------------------------------------------------ البداية
(async () => {
  try {
    view.link = await vget('link') || null;
    view.pending = await vget('pending') || null;
    const raw = await vget('snap');
    if (view.link && raw) { try { await loadSnap(bytesOf(raw)); } catch (e) { /* يُجلب من جديد */ } }
  } catch (e) { /* ذاكرة التطبيق غير متاحة: تظهر الرسالة من app.js */ }
  if (view.pending) waitAck();
  setInterval(() => { if (!document.hidden && view.link) pull(true); }, VIEW_EVERY);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && view.link && Date.now() - view.checkedAt > 60000) pull(true); });
  if (atHome) paint();
})();
