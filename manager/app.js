// واجهة «نسخة المدير». كل شيء على الهاتف في IndexedDB، والخروج الوحيد هو ما يشاركه المدير بنفسه.
// «شاشة العرض» (view.js) وحدها تتصل بخادم جوجل الخاص بالشركة، لتقرأ ما ينشره البرنامج.
'use strict';
const P = PhoneCore, M = ManagerCore, $ = s => document.querySelector(s), app = $('#app');
const VERSION = 11; // مع رقم APP في sw.js
let setup = null, link = null, entries = [], month = '', fresh = false, atHome = false;

// ------------------------------------------------------------------ التخزين
const db = new Promise((ok, no) => {
  const r = indexedDB.open('vegflow-manager', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('entries', { keyPath: 'Id' }); r.result.createObjectStore('kv'); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function store(name, mode, f) {
  const t = (await db).transaction(name, mode), q = f(t.objectStore(name));
  return new Promise((ok, no) => { t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); });
}
const put = (s, v, k) => store(s, 'readwrite', o => k === undefined ? o.put(v) : o.put(v, k));

// ------------------------------------------------------------------ أدوات الواجهة (كل نص يُضاف نصاً لا HTML، فلا يُنفَّذ أبداً)
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat(9)) if (c != null && c !== false) e.append(c);
  return e;
}
let toastTimer;
function toast(t, ms = 3500) {
  const e = $('#toast');
  e.textContent = t;
  e.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => e.classList.remove('on'), ms);
}
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const N = (v, cls) => h('span', { class: 'num' + (cls ? ' ' + cls : '') }, typeof v === 'number' ? M.fmt(v) : v);
const row = (label, v, cls) => h('div', { class: 'row' + (cls ? ' ' + cls : '') }, h('span', null, label), N(v));
const field = (label, input) => h('div', null, h('label', null, label), input);
const select = (options, now, onpick) => h('select', { onchange: e => onpick(e.target.value) }, options.map(([v, t]) => h('option', { value: v, selected: String(v) === String(now) }, t)));
const courier = id => (setup.Couriers.find(c => c.Id === id) || {}).Name || 'مندوب غير معروف';
const customer = id => (setup.Customers.find(c => c.Id === id) || {}).Name || 'مطعم غير معروف';

// ------------------------------------------------------------------ التنقل: زر الرجوع في الهاتف يعود شاشة واحدة
const stack = [];
function paint() {
  const view = stack.length ? stack[stack.length - 1] : home;
  atHome = !stack.length;
  if (atHome && fresh) { location.reload(); return; }
  app.replaceChildren(...view().flat(9).filter(k => k != null && k !== false));
}
function go(view) { stack.push(view); history.pushState({ n: stack.length }, ''); paint(); window.scrollTo(0, 0); }
// الجرد يُحفظ بعد توقف الكتابة بقليل: الرجوع أو إخفاء التطبيق يحفظ آخر رقم أولاً (قبل أي إعادة تحميل)
let flushCount = null;
const flush = () => { const f = flushCount; flushCount = null; return Promise.resolve(f && f()); };
window.addEventListener('popstate', () => { flush().finally(() => { stack.pop(); paint(); window.scrollTo(0, 0); }); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && flushCount) { const f = flushCount; f(); } });
const head = (title, ...more) => h('header', null, h('button', { class: 'icon', 'aria-label': 'رجوع', onclick: () => history.back() }, '→'), h('h1', null, title), more);

// ------------------------------------------------------------------ الشاشة الأولى
function monthPick() {
  const keys = new Set([today().slice(0, 7), month, ...entries.map(e => M.monthOf(e.Date))]);
  for (const c of setup.Customers) for (const m of c.Months) keys.add(m.Month);
  return select([...keys].filter(k => /^\d{4}-\d\d$/.test(k)).sort().reverse().map(k => [k, k]), month, v => { month = v; paint(); });
}
/** زر «شاشة العرض» (view.js): ما يسمح به صاحب البرنامج من أقسامه، كما في البرنامج. */
const viewCard = () => typeof openView === 'function' && h('button', { class: 'card doc', onclick: () => openView() },
  h('div', { class: 'row' }, h('b', null, 'شاشة العرض'), h('span', { class: 'tag' }, 'للعرض فقط')), h('div', { class: 'soft' }, 'ما يسمح به صاحب البرنامج: الفواتير والمشتريات والتحصيل، والمطاعم وكشوفها، والمخزون، والخزنة، والتقارير. تتحدث وحدها.'));

// ------------------------------------------------------------------ الشاشة الأولى بعد الربط (طلب المالك 2026-12-31: بدل الأزرار الكبيرة)
// أرقام اليوم أولاً، ثم ما يحتاج انتباهاً، ثم التسجيل السريع، والتفاصيل تحتها، وشريط أقسام في الأسفل.
/** أرقام المدة من شاشة العرض إن كان الهاتف مربوطاً بها، وبالأقسام التي سمح بها صاحب البرنامج فقط. */
function liveToday(from, to) {
  if (typeof view === 'undefined' || typeof VC === 'undefined' || !view.link || !view.snap) return null;
  const s = view.snap, show = s.Show || {};
  from = from || s.To; to = to || s.To;
  const late = show.Invoices ? (s.Invoices || []).filter(i => i.State === 3 && VC.left(i) > 0.0005) : [];
  return {
    // البرنامج لا يعيد كتابة لقطة لم تتغير: إن كان مفتوحاً وسُئل الخادم للتو فالأرقام أحدث ما يكون
    at: deskOn() && view.checkedAt > Date.parse(s.CreatedAt) ? new Date(view.checkedAt).toISOString() : s.CreatedAt, day: s.To, tabs: VC.sectionsOf(s),
    sales: show.Invoices ? VC.totals.invoices(VC.findInvoices(s, '', from, to)) : null,
    paid: show.Collections ? VC.totals.payments(VC.findPayments(s, '', from, to)) : null,
    late: M.lateAfter(late.map(i => ({ CustomerId: i.CustomerId, Customer: i.Customer, Due: i.Due, Left: VC.left(i) })), paidSince(s.CreatedAt))
  };
}
/** ما سجّله المدير من تحصيل ولم تشمله لقطة العرض بعد: من ملف المدير ومن شاشة العرض. */
function paidSince(at) {
  const out = {}, add = (id, n) => { if (id) out[id] = (out[id] || 0) + (Number(n) || 0); };
  for (const e of entries) if (e.Kind === 'payment' && (!e.ArrivedAt || Date.parse(e.ArrivedAt) > Date.parse(at))) add(e.CustomerId, e.Amount);
  if (typeof ops !== 'undefined') for (const o of ops) if (o.Op.Kind === VC.COLLECT && (o.State === VC.OP_WAIT || o.State === VC.OP_WARNING)) add(o.Op.CustomerId, o.Op.Amount);
  return out;
}
/** يفتح شاشة العرض على قسم بعينه، وببحث إن أُعطي. */
const openTab = (tab, q) => { if (typeof view !== 'undefined' && tab) { view.tab = tab; view.q = q || ''; view.range = q ? 'all' : 'today'; } openView(); };
const tile = (label, value, sub, onclick) => h(onclick ? 'button' : 'div', { class: 'tile', onclick },
  h('span', { class: 'soft' }, label), N(value, 'tile-num'), sub ? h('span', { class: 'soft small' }, sub) : null);
const say = parts => parts.map(x => x.t != null ? x.t : N(x.n, 'say-num'));

// ------------------------------------------------------------------ الشاشة الأولى (طلب المالك 2027-01-01: «من يفتحها لا يفهم شيئاً»)
// جملة تشرح المدة بكلام الناس، ثم ما يحتاج المدير فقط (كل أمر بزر واحد)، ثم رقمان. وفي الأسفل أربعة أقسام وزر «+».
let span = 'today';
const SPANS = [['today', 'اليوم'], ['week', 'الأسبوع'], ['month', 'الشهر']];
function spanDays() {
  const t = today(), back = n => { const d = new Date(t + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
  return span === 'week' ? [back(6), t, 'في آخر 7 أيام'] : span === 'month' ? [t.slice(0, 8) + '01', t, 'هذا الشهر'] : [t, t, 'اليوم'];
}
const dayName = d => new Date(d + 'T12:00:00Z').toLocaleDateString('ar', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC', numberingSystem: 'latn' });
function homeBar() {
  const b = (ic, label, onclick, on) => h('button', { class: on ? 'on' : null, 'aria-current': on ? 'page' : null, onclick }, h('span', { class: 'ic', 'aria-hidden': 'true' }, ic), h('span', null, label));
  return h('nav', { class: 'tabbar home-bar', 'aria-label': 'الأقسام' },
    b('🏠', 'اليوم', () => window.scrollTo(0, 0), true), b('🏪', 'المطاعم', () => go(customersView)),
    h('button', { class: 'fab', 'aria-label': 'سجّل شيئاً حدث', onclick: openSheet }, h('span', { 'aria-hidden': 'true' }, '+')),
    b('🚚', 'المندوبون', () => go(couriersView)), b('☰', 'المزيد', () => go(moreView)));
}
/** ورقة «ماذا حدث؟» من زر +: سؤال واحد بلغة الناس، وكل جواب يفتح نموذجه. */
function openSheet() {
  const close = () => { box.remove(); document.removeEventListener('keydown', esc); };
  const esc = x => { if (x.key === 'Escape') close(); };
  const pick = f => () => { close(); f(); };
  const counting = openCount();
  const opt = (ic, label, sub, f) => h('button', { class: 'opt', onclick: pick(f) }, h('span', { class: 'ic', 'aria-hidden': 'true' }, ic), h('span', null, h('b', null, label), h('span', { class: 'soft small' }, sub)));
  const box = h('div', { class: 'sheet-back', onclick: x => { if (x.target === box) close(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'ماذا حدث؟' },
      h('div', { class: 'grip', 'aria-hidden': 'true' }), h('h2', null, 'ماذا حدث؟'),
      opt('💵', 'مطعم دفع لي', 'نقداً أو تحويلاً للبنك أو مع المندوب', () => create('payment')),
      opt('💸', 'أعطيت مندوباً فلوساً', 'من الخزنة أو البنك أو من مالك', () => create('transfer')),
      opt('🛒', 'المندوب اشترى', 'إجمالي مشتريات اليوم', () => create('purchases')),
      opt('🏦', 'رصيد البنك الآن', 'كما تراه في تطبيق البنك', () => create('bank')),
      opt('📋', counting ? 'أكمل جرد المخزن' : 'عددت المخزن', counting ? 'جرد بدأته ولم تنتهِ منه' : 'كم يوجد من كل صنف', () => counting ? countView(counting) : create('count')),
      h('p', { class: 'soft small center' }, 'يُحفظ على الهاتف، ثم يصل البرنامج حين ترسله.'),
      h('button', { class: 'full', onclick: close }, 'إلغاء')));
  document.body.append(box);
  document.addEventListener('keydown', esc);
  box.querySelector('.opt').focus();
}
function remind(task) {
  const t = `السلام عليكم، تذكير لطيف بحساب ${task.Customer}: المتبقي ${M.fmt(task.Left)}. شكراً لكم.${setup.Company ? '\n' + setup.Company : ''}`;
  shareText(t);
}
function doTask(task, key, ready, lost) {
  if (key === 'send') send(ready);
  else if (key === 'resend') send(lost);
  else if (key === 'log') go(log);
  else if (key === 'transfer') create('transfer', { CourierId: task.Id });
  else if (key === 'courier') go(() => courierView(task.Id));
  else if (key === 'remind') remind(task);
  else if (key === 'invoices') openTab('invoices', task.Customer);
  else if (key === 'late') go(customersView);
  else if (key === 'bank') create('bank');
  else if (key === 'count') countView(openCount());
}
// ------------------------------------------------------------------ إحصائية الشهر (طلب المالك 2027-01-01)
// «تفتح الشاشة على الشهر الحالي او شهر اختاره، ويمكنك تغيير التاريخ فتتغير الأرقام الثلاثة على الفترة التي تختارها».
// الأرقام من البرنامج نفسه في لقطة شاشة العرض (مبيعات ومشتريات وصافي الربح كما في تقرير «الأرباح»)، والهاتف يعرض فقط.
let statPick = null; // { From, To, Custom } ، بلا اختيار = الشهر الحالي
let statEdit = false;
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthName = d => MONTHS[Number(d.slice(5, 7)) - 1] + ' ' + d.slice(0, 4);
/** الفترة المطلوبة من البرنامج (غير الأشهر التي تصل وحدها). */
const statAsk = () => statPick && statPick.Custom ? { From: statPick.From, To: statPick.To } : null;
async function pickStat(p) {
  statPick = p; statEdit = false;
  try { await vput('statPick', p); } catch (e) { /* يبقى للجلسة */ }
  paint();
  if (p && p.Custom && !VC.statOf(view.snap, p.From, p.To)) refreshNow();
}
function statsCard() {
  const title = h('b', null, 'المبيعات والمشتريات والمكسب');
  const s = typeof view !== 'undefined' && view.link ? view.snap : null;
  if (!s) return h('div', { class: 'card stats' }, title, h('p', { class: 'soft' }, 'تظهر بعد ربط «شاشة العرض» بالبرنامج من «المزيد».'));
  const months = VC.statMonths(s);
  if (!months.length) return h('div', { class: 'card stats' }, title, h('p', { class: 'soft' }, 'لم تصل الأرقام من البرنامج بعد. ثبّت آخر نسخة من البرنامج الرئيسي.'));
  const custom = !!(statPick && statPick.Custom);
  const m = !custom && statPick && months.find(x => x.From === statPick.From) || months[0];
  const st = custom ? VC.statOf(s, statPick.From, statPick.To) : m;
  const pick = h('select', { 'aria-label': 'الفترة', onchange: e => {
    const v = e.target.value;
    if (v === 'custom') { statEdit = true; paint(); return; }
    pickStat(v === months[0].From ? null : { From: v, To: months.find(x => x.From === v).To });
  } },
  months.map((x, i) => h('option', { value: x.From, selected: !custom && x.From === m.From && !statEdit ? true : null }, i ? monthName(x.From) : 'هذا الشهر (' + monthName(x.From) + ')')),
  h('option', { value: 'custom', selected: custom || statEdit ? true : null }, custom ? `من ${statPick.From} إلى ${statPick.To}` : 'فترة أخرى…'));
  const rows = !st ? [h('p', { class: 'soft' }, 'يحسبها البرنامج الآن، وتظهر خلال ثوانٍ.')]
    : [[ 'المبيعات', st.Sales ], [ 'المشتريات', st.Purchases ], [ 'المكسب (صافي الربح)', st.Net ]].map(([label, v]) =>
      v == null ? h('div', { class: 'row soft' }, h('span', null, label), h('span', null, 'غير مسموح لهذا الهاتف'))
        : h('div', { class: 'row' + (label.startsWith('المكسب') ? ' total' + (v < 0 ? ' bad' : '') : '') }, h('span', null, label), N(v)));
  let edit = null;
  if (statEdit) {
    const a = h('input', { type: 'date', value: custom ? statPick.From : m.From, max: today(), 'aria-label': 'من' });
    const b = h('input', { type: 'date', value: custom ? statPick.To : today(), max: today(), 'aria-label': 'إلى' });
    const go_ = () => {
      const f = a.value, t = b.value;
      if (!f || !t || f > t) { toast('اختر تاريخ البداية ثم النهاية.'); return; }
      if (t > today()) { toast('النهاية لا تكون بعد اليوم.'); return; }
      if ((Date.parse(t) - Date.parse(f)) / 864e5 + 1 > 731) { toast('أطول فترة سنتان.'); return; }
      pickStat({ From: f, To: t, Custom: true });
    };
    edit = h('div', { class: 'stat-edit' }, h('div', { class: 'two' }, field('من', a), field('إلى', b)),
      h('div', { class: 'acts' }, h('button', { class: 'main', onclick: go_ }, 'اعرض'), h('button', { onclick: () => { statEdit = false; paint(); } }, 'إلغاء')));
  }
  return h('div', { class: 'card stats' }, title, pick, edit, rows, h('p', { class: 'soft small' }, 'من البرنامج نفسه، وتتحدث وحدها.'));
}
function home() {
  if (!setup) return [
    h('header', null, h('h1', null, 'نسخة المدير')),
    typeof view !== 'undefined' && view.link ? statsCard() : null,
    viewCard(),
    h('div', { class: 'card' }, h('b', null, 'الخطوة الأولى: الربط بالبرنامج'),
      h('p', { class: 'soft' }, 'اطلب من صاحب البرنامج «ملف بيانات المدير» و«رمز الربط». احفظ الملف في «الملفات»، ثم افتحه من هنا واكتب الرمز مرة واحدة.'),
      h('button', { class: 'main full', onclick: pickSetup }, 'فتح ملف البيانات'))];
  const s = M.summary(setup, entries, today(), month), ready = entries.filter(e => M.waiting(setup, e) && !M.problems(e).length);
  const lost = entries.filter(e => M.unrecorded(setup, e));
  const [from, to, label] = spanDays(), live = liveToday(from, to), counting = openCount();
  const b = M.brief(s, { From: from, To: to, Label: label, Today: today(), Ready: ready.length, Unrecorded: lost.length, Counted: counting ? M.counted(counting).length : null,
    Live: live && { Sales: live.sales, Paid: live.paid, Late: live.late } });
  const f = live ? M.freshness(Date.parse(live.at), Date.now()) : { Level: 'warn', Text: 'من ملف البيانات بتاريخ ' + when(setup.CreatedAt) };
  // الأرصدة الثلاثة من ملف البيانات لا من شاشة العرض: يُكتب تاريخه فوقها دائماً، ولا تصفها نقطة «محدّث» (فحص الخبراء 2027-01-01)
  const fileAge = M.freshness(Date.parse(setup.CreatedAt), Date.now());
  const hour = new Date().getHours();
  return [
    h('header', { class: 'home-head' }, h('div', null, h('div', { class: 'soft small' }, dayName(today())), h('h1', null, hour < 12 ? 'صباح الخير' : 'مساء الخير')),
      h('button', { class: 'icon', 'aria-label': 'الإعدادات', onclick: () => go(settings) }, '⚙')),
    h('button', { class: 'fresh ' + f.Level, onclick: () => live ? openView() : go(moreView) }, h('span', { class: 'dot', 'aria-hidden': 'true' }), f.Text),
    statsCard(),
    h('div', { class: 'seg', role: 'group', 'aria-label': 'المدة' }, SPANS.map(([k, t]) => h('button', { class: span === k ? 'on' : null, 'aria-pressed': String(span === k), onclick: () => { span = k; paint(); } }, t))),
    h('p', { class: 'say', 'aria-live': 'polite' }, say(b.Say)),
    b.Tasks.length ? [h('h2', null, 'يحتاج انتباهك'),
      b.Tasks.map(x => h('div', { class: 'task ' + x.Level }, h('b', null, x.Title), x.Sub.length ? h('div', { class: 'soft' }, say(x.Sub)) : null,
        h('div', { class: 'acts' }, x.Actions.map(([k, t], i) => h('button', { class: i ? null : 'main', onclick: () => doTask(x, k, ready, lost) }, t)))))]
      : h('div', { class: 'calm' }, h('span', { 'aria-hidden': 'true' }, '✓'), ' لا شيء ينتظرك الآن'),
    h('h2', null, 'الأرصدة'),
    h('p', { class: 'soft small' + (fileAge.Level === 'ok' ? '' : ' warn-text') }, 'من ملف البيانات بتاريخ ' + when(setup.CreatedAt) + '، مع ما سجّلته بعده.'),
    h('div', { class: 'tiles' },
      tile('لك عند المطاعم', s.Debt, 'كل الشهور', () => go(customersView)),
      tile('رصيد البنك', s.Bank.Now, s.Bank.Date ? 'آخر رصيد كتبته' : 'حسب البرنامج', () => go(moneyView)),
      tile('مع المندوبين', s.Today.Left, s.Couriers.length === 1 ? s.Couriers[0].Name : courierCount(s.Couriers.length), () => go(couriersView))),
    homeBar()
  ];
}
const courierCount = n => M.count(n, 'مندوب واحد', 'مندوبان', 'مندوبين', 'مندوباً');

/** المندوبون: ما مع كل واحد الآن، ومن صرف أكثر مما معه بالأحمر. */
function couriersView() {
  const s = M.summary(setup, entries, today(), month);
  const list = [...s.Couriers].sort((a, b) => a.Left - b.Left || a.Name.localeCompare(b.Name, 'ar'));
  return [head('المندوبون'),
    h('div', { class: 'card' }, row('معهم الآن', s.Today.Left, 'total'), row('أعطيتهم اليوم', s.Today.Issued, 'soft'), row('اشتروا اليوم', s.Today.Spent, 'soft')),
    list.length ? list.map(c => h('button', { class: 'card doc', onclick: () => go(() => courierView(c.Id)) },
      h('div', { class: 'row' }, h('b', null, c.Name), N(c.Left, c.Left < 0 ? 'strong bad' : 'strong')),
      h('div', { class: 'soft' }, c.Left < 0 ? 'صرف أكثر مما معه · ' : '', 'اليوم: أخذ ', N(c.IssuedToday), ' واشترى ', N(c.SpentToday)))) : h('p', { class: 'soft' }, 'لا مندوبين في ملف البيانات.'),
    h('button', { class: 'main full', onclick: () => create('transfer') }, 'أعطيت مندوباً فلوساً')];
}
/** الفلوس: البنك وحساب المطاعم في الشهر (كانا في الشاشة الأولى). */
function moneyView() {
  const s = M.summary(setup, entries, today(), month);
  return [head('الفلوس'),
    h('h2', null, 'البنك'),
    h('div', { class: 'card' }, row(s.Bank.Date ? 'الرصيد الآن' : 'الرصيد حسب البرنامج', s.Bank.Now, 'total'),
      s.Bank.Date ? [row('في البرنامج', s.Bank.Program, 'soft'), s.Bank.Difference !== 0 && h('div', { class: 'warn' }, 'الفرق ', N(s.Bank.Difference), '. قد تكون حركة بنك لم تُسجَّل في البرنامج.')]
        : h('div', { class: 'soft' }, 'اكتب رصيد البنك الحقيقي ليظهر الفرق إن وُجد.'),
      h('button', { class: 'full gap', onclick: () => create('bank') }, 'اكتب رصيد البنك الآن')),
    h('h2', null, 'حساب المطاعم'),
    h('div', { class: 'card' }, field('الشهر', monthPick()),
      h('div', { class: 'gap' }, row('إجمالي الشهر', s.Month.Total), row('دفعوا منه', s.Month.Paid), row('المتبقي من الشهر', s.Month.Left, 'total')),
      s.Month.Known && [row('مشتريات الشهر', s.Month.Spent, 'soft'), row('أعطيت المندوبين في الشهر', s.Month.Issued, 'soft')],
      row('كل ما على المطاعم من كل الشهور', s.Debt, 'soft'),
      h('button', { class: 'full gap', onclick: () => go(customersView) }, 'كل مطعم وحسابه'))];
}
/** المزيد: كل ما ليس في الشاشة الأولى، بأسماء واضحة. الأقسام التي لم يفعّلها صاحب البرنامج تظهر وسبب غيابها. */
function moreView() {
  const live = liveToday(), linked = typeof view !== 'undefined' && view.link;
  const item = (ic, label, sub, onclick) => h('button', { class: 'card doc more', onclick }, h('span', { class: 'ic', 'aria-hidden': 'true' }, ic), h('span', null, h('b', null, label), h('span', { class: 'soft small' }, sub)));
  const allowed = live ? live.tabs.map(x => x[2]) : [];
  return [head('المزيد'),
    item('💰', 'الفلوس', 'البنك، وحساب المطاعم في الشهر', () => go(moneyView)),
    typeof openView === 'function' && item('📊', 'الفواتير والتقارير من البرنامج',
      !linked ? 'لم يُربط هذا الهاتف بعد. اضغط لتربطه بالرمز الذي يعطيك إياه صاحب البرنامج.'
        : allowed.length ? allowed.join('، ') : 'لم يسمح صاحب البرنامج بأي قسم بعد. اطلب منه تفعيلها من «شاشة العرض» في البرنامج.', () => openView()),
    item('🧾', 'ما سجّلته', entries.length ? M.count(entries.length, 'عملية واحدة', 'عمليتان', 'عمليات', 'عملية') : 'لم تسجّل شيئاً بعد', () => go(log)),
    item('💬', 'ملخص للواتساب', 'أرقام اليوم في رسالة جاهزة', () => shareText(M.text(setup, M.summary(setup, entries, today(), month), today()))),
    item('⚙', 'الإعدادات', 'ملف بيانات أحدث، وتحديث التطبيق', () => go(settings)),
    h('p', { class: 'soft' }, 'بيانات البرنامج حتى ', N(when(setup.CreatedAt)), '، ومعها ما سجّلته بعدها.')];
}
const when = t => { const d = new Date(t), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };

// ------------------------------------------------------------------ الجرد: ما في المخزن فعلاً. لا يظهر هنا رصيد البرنامج، فيُعدّ كل صنف حقاً
const openCount = () => entries.find(e => e.Kind === 'count' && !e.Done && !M.arrived(setup, e));
function countCard() {
  const now = openCount();
  return h('button', { class: 'full gap', onclick: () => now ? countView(now) : create('count') },
    now ? `متابعة الجرد (عُدّ ${M.counted(now).length} صنف)` : 'جرد المخزن');
}
let countQuery = '';
function countView(source) {
  const e = { ...source, Lines: [...(source.Lines || [])] }, items = setup.Items || [];
  const arrived = M.arrived(setup, e), locked = arrived || !!e.SentAt;
  const qty = new Map(e.Lines.map(l => [l.ItemId, l.Quantity]));
  let timer, known = entries.some(x => x.Id === e.Id);
  const keep = async () => {
    e.Lines = [...qty].filter(([, q]) => q != null).map(([ItemId, Quantity]) => ({ ItemId, Quantity }));
    e.UpdatedAt = new Date().toISOString();
    try { await put('entries', { ...e, Lines: [...e.Lines] }); } catch (x) { toast('تعذر الحفظ: ذاكرة الهاتف ممتلئة.', 6000); return; }
    entries = [...entries.filter(x => x.Id !== e.Id), { ...e }];
    known = true;
    done.textContent = `عُدّ ${e.Lines.length} من ${items.length} صنف`;
    if (atHome) paint(); // حُفظ بعد الرجوع: الشاشة الأولى تعرض العدد الصحيح
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(() => { timer = null; flushCount = null; keep(); }, 400); flushCount = () => { clearTimeout(timer); timer = null; return keep(); }; };
  const done = h('div', { class: 'soft' }, `عُدّ ${qty.size} من ${items.length} صنف`);
  const box = h('div');
  const unit = id => (items.find(i => i.Id === id) || {}).Unit || '';
  const name = id => (items.find(i => i.Id === id) || {}).Name || 'صنف لم يعد في البرنامج';
  const fill = () => {
    const q = P.norm(countQuery);
    const list = items.filter(i => !q || P.norm(i.Name).includes(q));
    box.replaceChildren(...(list.length ? list.map(i => h('div', { class: 'row count' }, h('label', { for: 'c-' + i.Id }, i.Name, ' ', h('span', { class: 'soft' }, i.Unit)),
      h('input', { id: 'c-' + i.Id, class: 'n', inputMode: 'decimal', autocomplete: 'off', placeholder: '—', value: qty.has(i.Id) ? M.plain(qty.get(i.Id)).replace(/\.?0+$/, '') : '',
        oninput: x => { const v = P.digits(x.target.value); if (/\d/.test(v)) qty.set(i.Id, M.money(P.num(v))); else qty.delete(i.Id); later(); } }))) : [h('p', { class: 'soft' }, 'لا يوجد صنف بهذا الاسم.')]));
  };
  const finish = async () => {
    clearTimeout(timer); flushCount = null;
    if (!qty.size) { toast('اكتب عدد صنف واحد على الأقل.'); return; }
    if (!/^\d{4}-\d\d-\d\d$/.test(e.Date || '')) { toast('اكتب تاريخ الجرد.'); return; }
    if (!confirm(`انتهيت من العدّ؟ عُدّ ${qty.size} صنف. ما تركته فارغاً لا يتغير في البرنامج.`)) return;
    e.Done = true;
    await keep();
    history.back();
    toast('الجرد جاهز. اضغط «أرسل الآن» في الشاشة الأولى.', 5000);
  };
  const remove = async () => {
    if (!confirm(e.SentAt ? 'حذف هذا الجرد من الهاتف؟ أُرسل من قبل، وما اعتمده البرنامج لا يتأثر.' : 'حذف هذا الجرد من الهاتف؟')) return;
    clearTimeout(timer); flushCount = null;
    await store('entries', 'readwrite', o => o.delete(e.Id));
    entries = entries.filter(x => x.Id !== e.Id);
    history.back();
  };
  go(() => {
    if (locked) return [head('جرد المخزن'), h('div', { class: 'warn' }, arrived ? 'اعتمده البرنامج. الإلغاء يكون من البرنامج نفسه.'
        : 'أُرسل للبرنامج، فلا يُعدَّل هنا. إن احتجت تصحيحاً فاحذفه وابدأ جرداً جديداً، وإن كان البرنامج اعتمده فألغِه من البرنامج أولاً.'),
      h('div', { class: 'card' }, row('التاريخ', e.Date), e.By && row('من عدّ', e.By), e.Lines.map(l => row(name(l.ItemId), `${M.fmt(l.Quantity).replace(/\.?0+$/, '') || '0'} ${unit(l.ItemId)}`, 'soft'))),
      h('button', { class: 'bad full', onclick: remove }, 'حذف من الهاتف')];
    if (!items.length) return [head('جرد المخزن'), h('div', { class: 'warn' }, 'ملف البيانات لا يحوي الأصناف. اطلب من صاحب البرنامج «ملف بيانات المدير» جديداً.')];
    fill();
    return [head('جرد المخزن', known && h('button', { class: 'bad', onclick: remove }, 'حذف')),
      h('div', { class: 'card' },
        h('div', { class: 'two' }, field('تاريخ الجرد', h('input', { type: 'date', value: e.Date, max: today(), onchange: x => { e.Date = x.target.value; later(); } })),
          field('من عدّ (اختياري)', h('input', { value: e.By || '', autocomplete: 'off', oninput: x => { e.By = x.target.value; later(); } }))),
        h('p', { class: 'soft' }, 'اكتب ما تعدّه فعلاً بوحدة كل صنف. الصنف الذي تتركه فارغاً لا يتغير، و0 يعني لا يوجد منه شيء. يُحفظ وحده أولاً بأول.'),
        field('بحث', h('input', { value: countQuery, autocomplete: 'off', oninput: x => { countQuery = x.target.value; fill(); } })), done),
      h('div', { class: 'card' }, box),
      h('div', { class: 'bar' }, h('div', null, h('button', { class: 'main', onclick: finish }, 'انتهيت من العدّ')))];
  });
}

// ------------------------------------------------------------------ المندوب
function courierView(id) {
  const c = M.summary(setup, entries, today(), month).Couriers.find(x => x.Id === id);
  return [head(c.Name),
    h('div', { class: 'card' }, row('المتبقي معه', c.Left, 'total'), c.FromCustomers > 0 && row('منه تحصيل مطاعم', c.FromCustomers, 'soft'),
      c.Left < 0 && h('div', { class: 'warn' }, 'صرف أكثر مما معه: له عند الشركة ', N(-c.Left), '.'),
      c.Missing > 0 && h('div', { class: 'warn' }, 'مشتريات كتبتها ولم تُسجَّل بأصنافها في البرنامج: ', N(c.Missing), '.')),
    h('h2', null, 'بالأيام'),
    c.Days.length ? h('div', { class: 'card' }, c.Days.map(d => h('div', { class: 'item' }, h('b', { class: 'num' }, d.Date), h('div', { class: 'soft' }, 'حُوّل له ', N(d.Issued), '، وصرف ', N(d.Spent))))) : h('p', { class: 'soft' }, 'لا حركة في آخر شهرين.'),
    h('button', { class: 'main full', onclick: () => create('transfer', { CourierId: id }) }, 'حوّلت له مبلغاً')];
}

// ------------------------------------------------------------------ المطاعم
let query = '';
function customersView() {
  const s = M.summary(setup, entries, today(), month), box = h('div');
  const fill = () => {
    const q = P.norm(query);
    const list = s.Customers.filter(c => q ? P.norm(c.Name).includes(q) : c.Now.Total || c.Balance > 0).sort((a, b) => b.Now.Left - a.Now.Left || a.Name.localeCompare(b.Name, 'ar'));
    box.replaceChildren(...(list.length ? list.map(c => h('button', { class: 'card doc', onclick: () => go(() => customerView(c.Id)) },
      h('div', { class: 'row' }, h('b', null, c.Name), N(c.Now.Left, 'strong')),
      h('div', { class: 'soft' }, 'الإجمالي ', N(c.Now.Total), '، دفع ', N(c.Now.Paid), c.Balance > c.Now.Left ? ['، وعليه من كل الشهور ', N(c.Balance)] : null))) : [h('p', { class: 'soft' }, 'لا يوجد مطعم بهذا الاسم.')]));
  };
  fill();
  return [head('المطاعم'),
    h('div', { class: 'card' }, h('div', { class: 'two' }, field('الشهر', monthPick()), field('بحث', h('input', { value: query, autocomplete: 'off', oninput: e => { query = e.target.value; fill(); } }))),
      h('div', { class: 'gap' }, row('إجمالي الشهر', s.Month.Total), row('المدفوع', s.Month.Paid), row('المتبقي', s.Month.Left, 'total'))), box];
}
function customerView(id) {
  const c = M.summary(setup, entries, today(), month).Customers.find(x => x.Id === id);
  return [head(c.Name),
    h('div', { class: 'card' }, row('كل ما عليه', Math.max(0, c.Balance), 'total'), c.Balance < 0 && row('رصيد له', -c.Balance, 'soft')),
    h('h2', null, 'بالشهور'),
    c.Months.length ? c.Months.map(m => h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', { class: 'num' }, m.Month), N(m.Left, 'strong')), row('الإجمالي', m.Total, 'soft'), row('المدفوع', m.Paid, 'soft'), row('المتبقي', m.Left, 'soft'),
      m.Written != null && M.money(m.Written - m.Program) !== 0 && h('div', { class: 'warn' }, 'كتبتَ ', N(m.Written), ' وفي البرنامج ', N(m.Program), '، والفرق ', N(M.money(m.Written - m.Program)), '.'))) : h('p', { class: 'soft' }, 'لا فواتير له بعد.'),
    h('p', { class: 'soft' }, 'المدفوع يُحسب على الشهر الأقدم أولاً، كما في البرنامج.'),
    h('div', { class: 'two' }, h('button', { class: 'main', onclick: () => create('payment', { CustomerId: id }) }, 'دفع مبلغاً'), h('button', { onclick: () => create('month', { CustomerId: id, Date: month }) }, 'كتابة إجمالي شهر'))];
}

// ------------------------------------------------------------------ التسجيل
const describe = e => e.Kind === 'transfer' ? `إلى ${courier(e.CourierId)} من ${(M.SOURCES.find(s => s[0] === +e.From) || [0, '؟'])[1]}`
  : e.Kind === 'count' ? `${M.counted(e).length} صنف${e.By ? ' • ' + e.By : ''}`
  : e.Kind === 'payment' ? `${customer(e.CustomerId)}، ${e.Into === 3 ? 'مع ' + courier(e.CourierId) : e.Into === 2 ? 'وصلت البنك' : 'وصلت الخزنة'}`
    : e.Kind === 'purchases' ? (e.CourierId ? courier(e.CourierId) : 'من غير العُهد') : e.Kind === 'month' ? customer(e.CustomerId) : 'كما في البنك';
const amountOf = (e, cls) => e.Kind === 'count' ? h('span', { class: 'tag' }, e.Done ? 'جاهز' : 'لم ينتهِ') : N(e.Amount, cls);
function create(kind, preset) {
  if (kind === 'count') { const now = new Date().toISOString(); countView({ Id: crypto.randomUUID(), Kind: 'count', Date: today(), Amount: 0, Lines: [], By: '', Notes: '', Done: false, CreatedAt: now, UpdatedAt: now, SentAt: null }); return; }
  const now = new Date().toISOString(), only = setup.Couriers.length === 1 ? setup.Couriers[0].Id : undefined;
  edit(Object.assign({ Id: crypto.randomUUID(), Kind: kind, Date: kind === 'month' ? month : today(), Amount: null, CourierId: kind === 'transfer' || kind === 'purchases' ? only : undefined, CustomerId: undefined, From: 0, Into: 0, Notes: '', CreatedAt: now, UpdatedAt: now, SentAt: null }, preset));
}
function edit(source) {
  const e = { ...source }, known = entries.some(x => x.Id === e.Id), locked = !M.isReading(e) && M.arrived(setup, e);
  go(() => {
    const note = h('div', { class: 'soft', 'aria-live': 'polite' });
    const couriers = (blank, more) => [['', blank], ...setup.Couriers.map(c => [c.Id, c.Name]), ...more];
    const customers = select([['', 'اختر المطعم…'], ...[...setup.Customers].sort((a, b) => a.Name.localeCompare(b.Name, 'ar')).map(c => [c.Id, c.Name])], e.CustomerId || '', v => { e.CustomerId = v || undefined; hint(); });
    const before = M.summary(setup, entries.filter(x => x.Id !== e.Id), today(), month);
    function hint() {
      const after = M.problems(e).length ? null : M.summary(setup, [...entries.filter(x => x.Id !== e.Id), e], today(), month), list = [];
      if (after && e.Kind === 'transfer') list.push('سيصير مع ', courier(e.CourierId), ' ', N(after.Couriers.find(c => c.Id === e.CourierId).Left), '.');
      if (after && e.Kind === 'purchases' && e.CourierId) list.push('سيبقى مع ', courier(e.CourierId), ' ', N(after.Couriers.find(c => c.Id === e.CourierId).Left), '.');
      if (e.Kind === 'payment' && e.CustomerId) { const c = (after || before).Customers.find(x => x.Id === e.CustomerId); list.push(after ? 'سيبقى عليه ' : 'عليه الآن ', N(c.Balance), '.'); }
      if (after && e.Kind === 'bank' && after.Bank.Difference) list.push('الفرق عن البرنامج ', N(after.Bank.Difference), '.');
      // مبلغ ثانٍ لنفس اليوم يُجمع مع الأول: يُقال صراحة حتى لا يُكتب المبلغ مرتين
      const same = e.Kind === 'purchases' && entries.filter(x => x.Id !== e.Id && x.Kind === 'purchases' && x.Date === e.Date && (x.CourierId || null) === (e.CourierId || null));
      if (same && same.length) list.push(' كتبت لنفس اليوم من قبل ', N(M.money(same.reduce((a, x) => a + x.Amount, 0))), '، وهذا يُجمع معه.');
      note.replaceChildren(...list);
    }
    const save = async () => {
      const p = M.problems(e);
      if (p.length) { toast(p[0]); return; }
      e.UpdatedAt = new Date().toISOString();
      // رصيد البنك لليوم نفسه، وإجمالي المطعم للشهر نفسه: يحل الجديد محل القديم
      const old = known ? null : entries.find(x => x.Kind === e.Kind && (e.Kind === 'bank' ? x.Date === e.Date : e.Kind === 'month' && x.CustomerId === e.CustomerId && M.monthOf(x.Date) === M.monthOf(e.Date)));
      if (old) { e.Id = old.Id; e.SentAt = old.SentAt; }
      try { await put('entries', { ...e }); } catch (x) { toast('تعذر الحفظ: ذاكرة الهاتف ممتلئة.', 6000); return; }
      entries = [...entries.filter(x => x.Id !== e.Id), { ...e }];
      history.back();
      toast('حُفظ. أرسله للبرنامج عندما تنتهي.');
    };
    const remove = async () => {
      if (!confirm(e.SentAt ? 'حذفها من الهاتف؟ أُرسلت من قبل، وما استورده البرنامج لا يتأثر.' : 'حذفها من الهاتف؟')) return;
      await store('entries', 'readwrite', o => o.delete(e.Id));
      entries = entries.filter(x => x.Id !== e.Id);
      history.back();
    };
    const buyer = e.CourierId === undefined ? '' : e.CourierId || 'none';
    hint();
    if (locked) return [head(M.KINDS[e.Kind]), h('div', { class: 'warn' }, 'وصلت البرنامج. أي تعديل عليها يكون من البرنامج نفسه.'),
      h('div', { class: 'card' }, row('المبلغ', e.Amount, 'total'), row('التاريخ', e.Date), h('div', null, describe(e)), e.Notes && h('div', { class: 'soft' }, e.Notes)), h('button', { class: 'bad full', onclick: remove }, 'حذف من الهاتف')];
    return [head(M.KINDS[e.Kind], known && h('button', { class: 'bad', onclick: remove }, 'حذف')),
      h('div', { class: 'card' },
        e.Kind === 'transfer' && field('إلى المندوب', select(couriers('اختر المندوب…', []), e.CourierId || '', v => { e.CourierId = v || undefined; hint(); })),
        e.Kind === 'purchases' && field('من اشترى؟', select(couriers('اختر…', [['none', 'دُفعت من غير عُهدة المندوب']]), buyer, v => { e.CourierId = v === '' ? undefined : v === 'none' ? null : v; hint(); })),
        (e.Kind === 'payment' || e.Kind === 'month') && field('المطعم', customers),
        field({ bank: 'الرصيد كما في البنك', purchases: 'إجمالي المشتريات مع النثريات', month: 'إجمالي حسابه في الشهر' }[e.Kind] || 'المبلغ',
          h('input', { class: 'n', inputMode: e.Kind === 'bank' ? 'text' : 'decimal', value: e.Amount == null ? '' : M.plain(e.Amount), autocomplete: 'off', oninput: x => { e.Amount = /\d/.test(P.digits(x.target.value)) ? M.money(M.amount(x.target.value)) : null; hint(); } })),
        e.Kind === 'transfer' && field('حُوّل من', select([['', 'اختر…'], ...M.SOURCES], e.From || '', v => { e.From = +v; hint(); })),
        e.Kind === 'payment' && field('أين وصل المبلغ؟', select([['', 'اختر…'], [2, 'البنك'], [1, 'الخزنة'], ...setup.Couriers.map(c => [c.Id, 'مع ' + c.Name])], e.Into === 3 ? e.CourierId : e.Into || '', v => { const c = setup.Couriers.find(x => x.Id === v); e.Into = c ? 3 : +v; e.CourierId = c ? c.Id : undefined; hint(); })),
        e.Kind === 'month' ? field('الشهر', h('input', { type: 'month', value: M.monthOf(e.Date), onchange: x => { e.Date = x.target.value; hint(); } }))
          : field('التاريخ', h('input', { type: 'date', value: e.Date, max: today(), onchange: x => { e.Date = x.target.value; hint(); } })),
        field('ملاحظة (اختياري)', h('input', { value: e.Notes || '', autocomplete: 'off', oninput: x => { e.Notes = x.target.value; } })),
        h('div', { class: 'gap' }, note)),
      M.isReading(e) && h('p', { class: 'soft' }, { bank: 'يظهر في البرنامج بجانب رصيده ليُعرف الفرق.', purchases: 'الأصناف تُسجَّل في البرنامج أو «فواتير الهاتف». هذا الإجمالي يكشف ما لم يُسجَّل.', month: 'حساب الفواتير يبقى في البرنامج. هذا الرقم يظهر بجانبه ليُعرف الفرق.' }[e.Kind]),
      h('div', { class: 'bar' }, h('div', null, h('button', { class: 'main', onclick: save }, 'حفظ')))];
  });
}

// ------------------------------------------------------------------ ما سجّلته
function log() {
  const list = [...entries].sort((a, b) => b.Date.localeCompare(a.Date) || b.CreatedAt.localeCompare(a.CreatedAt));
  const tag = e => !M.waiting(setup, e) ? (M.arrived(setup, e) ? 'وصلت البرنامج ✓' : 'أُرسلت') : 'لم تُرسل';
  return [head('ما سجّلته'), list.length ? list.slice(0, 300).map(e => h('button', { class: 'card doc', onclick: () => e.Kind === 'count' ? countView(e) : edit(e) }, h('div', { class: 'row' }, h('b', null, M.KINDS[e.Kind]), amountOf(e, 'strong')),
    h('div', { class: 'row soft' }, h('span', null, describe(e), ' • ', N(e.Kind === 'month' ? M.monthOf(e.Date) : e.Date)), h('span', { class: 'tag' }, tag(e))))) : h('p', { class: 'soft' }, 'لم تسجّل شيئاً بعد.')];
}

// ------------------------------------------------------------------ الإرسال
async function shareText(t) {
  if (navigator.share) { try { await navigator.share({ text: t }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  window.open('https://wa.me/?text=' + encodeURIComponent(t), '_blank', 'noopener');
}
async function send(list) {
  const now = new Date().toISOString(), bytes = await M.sealReport(Uint8Array.from(link.Id), Uint8Array.from(link.Key), now, list);
  const name = `VegFlow-manager-${now.slice(0, 19).replace(/[T:]/g, '-')}.vfmr`, file = new File([bytes], name, { type: 'application/octet-stream' });
  const mark = async () => {
    for (const d of list) { const x = entries.find(q => q.Id === d.Id); if (x && x.UpdatedAt === d.UpdatedAt) { x.SentAt = now; await put('entries', { ...x }); } }
    history.back();
    toast('سُجّلت كمُرسلة. إن أرسلتها مرة أخرى فلن تتكرر في البرنامج.', 5000);
  };
  const share = async () => {
    try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') toast('المشاركة غير متاحة. احفظ الملف ثم أرسله.', 5000); return; }
    await mark();
  };
  const saved = h('button', { class: 'full gap', hidden: true, onclick: mark }, 'حُفظ الملف، سجّلها كمُرسلة');
  const save = () => { const a = h('a', { href: URL.createObjectURL(file), download: name }); document.body.append(a); a.click(); a.remove(); saved.hidden = false; };
  const can = !!(navigator.canShare && navigator.canShare({ files: [file] }));
  go(() => [head('إرسال للبرنامج'),
    h('div', { class: 'card' }, h('b', null, `عدد العمليات: ${list.length}`), list.map(e => h('div', { class: 'row soft' }, h('span', null, `${M.KINDS[e.Kind]} • ${describe(e)}`), amountOf(e))),
      h('p', { class: 'soft' }, 'الملف مشفّر ولا يفتحه إلا البرنامج. اختر «واتساب» ثم صاحب البرنامج.'),
      can && h('button', { class: 'main full', onclick: share }, 'إرسال على واتساب'),
      h('button', { class: 'full gap' + (can ? '' : ' main'), onclick: save }, 'حفظ الملف على الهاتف'), saved)]);
}

// ------------------------------------------------------------------ ملف البيانات والربط
const pickSetup = () => $('#pick-file').click();
$('#pick-file').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) loadSetup(new Uint8Array(await f.arrayBuffer()));
});
async function loadSetup(bytes) {
  let id;
  try { id = Array.from(M.setupId(bytes)); } catch (x) { toast(x.message, 6000); return; }
  if (link && link.Id.join() === id.join()) { try { await accept(await M.openSetup(bytes, Uint8Array.from(link.Key)), link); } catch (x) { toast(x.message, 6000); } return; }
  const input = h('input', { class: 'n', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, placeholder: 'ABCD-EFGH-JKMN', 'aria-label': 'رمز الربط' });
  const open = async b => {
    if (M.cleanCode(input.value).length !== 12) { toast('الرمز 12 خانة. تأكد من كتابته كاملاً.'); return; }
    b.target.disabled = true;
    try {
      const key = await M.keyOf(Uint8Array.from(id), input.value);
      let s;
      try { s = await M.openSetup(bytes, key); } catch (x) { throw new Error('الرمز غير صحيح، أو الملف ناقص.'); }
      stack.pop(); // شاشة الرمز لا يُرجع إليها
      history.replaceState({ n: 0 }, '');
      await accept(s, { Id: id, Key: Array.from(key) });
    } catch (x) { toast(x.message, 6000); b.target.disabled = false; }
  };
  go(() => [head('رمز الربط'), h('div', { class: 'card' }, h('p', { class: 'soft' }, setup ? 'هذا الملف برمز جديد. ' : '', 'اكتب الرمز الذي أرسله صاحب البرنامج. يُكتب مرة واحدة.'), input, h('button', { class: 'main full gap', onclick: open }, 'ربط'))]);
}
/** ما ظهر رقمه في ملف البيانات يُحفظ على العملية نفسها أنه وصل، فلا يُحسب ثانية إن خرج رقمه من قائمة البرنامج لاحقاً. */
async function settleArrived() {
  const done = M.settle(setup, entries);
  for (const e of done) await put('entries', e);
  if (done.length) entries = entries.map(e => done.find(x => x.Id === e.Id) || e);
}
async function accept(s, l) {
  if (setup && link && link.Id.join() === l.Id.join() && Date.parse(s.CreatedAt) < Date.parse(setup.CreatedAt)) { toast('هذا الملف أقدم من البيانات الموجودة. لم يتغير شيء.', 5000); return; }
  await put('kv', s, 'setup');
  await put('kv', l, 'link');
  setup = s; link = l;
  await settleArrived();
  paint();
  toast(`البيانات جاهزة: ${s.Customers.length} مطعم، ${s.Couriers.length} مندوب.`, 5000);
}

// ------------------------------------------------------------------ الإعدادات والتحديث
function settings() {
  const old = entries.filter(e => !M.isReading(e) && M.arrived(setup, e) && e.Date < setup.From);
  const clean = async () => {
    if (!confirm('حذف العمليات القديمة التي وصلت البرنامج من هذا الهاتف؟')) return;
    for (const e of old) await store('entries', 'readwrite', o => o.delete(e.Id));
    entries = entries.filter(e => !old.includes(e));
    paint();
  };
  return [head('الإعدادات'),
    h('div', { class: 'card' }, h('b', null, 'بيانات البرنامج'), h('p', { class: 'soft' }, `من ${setup.Company || 'البرنامج'}، بتاريخ `, N(when(setup.CreatedAt)), '. اطلب ملفاً جديداً كلما أردت أحدث الأرقام. ما سجّلته لا يُمس.'),
      h('button', { class: 'main full', onclick: pickSetup }, 'فتح ملف بيانات أحدث')),
    h('div', { class: 'card' }, h('b', null, 'نسخة التطبيق: ' + VERSION), h('p', { class: 'soft' }, 'التحديث يصل وحده عند فتح التطبيق مع الإنترنت، ولا يمس ما سجّلته.'), h('button', { class: 'full', onclick: updateNow }, 'تحديث التطبيق')),
    old.length > 0 && h('button', { class: 'bad full', onclick: clean }, `حذف القديم الذي وصل البرنامج (${old.length})`)];
}
async function checkUpdate() {
  const r = 'serviceWorker' in navigator && await navigator.serviceWorker.getRegistration();
  if (r) await r.update();
  return r;
}
async function updateNow(e) {
  e.target.disabled = true;
  e.target.textContent = 'جارٍ البحث…';
  try {
    const r = await checkUpdate();
    if (!r) throw new Error();
    for (let i = 0; i < 40 && (r.installing || r.waiting); i++) await new Promise(x => setTimeout(x, 500));
    if (fresh) { location.reload(); return; }
    toast('عندك أحدث نسخة.');
  } catch (x) { toast('تعذر التحديث. تحقق من الإنترنت.'); }
  paint();
}
if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had) return; fresh = true; if (atHome) location.reload(); });
}
// الآيفون يعيد التطبيق من الذاكرة: اليوم قد يكون تغيّر، والتحديث قد يكون وصل
let shown = today();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  checkUpdate().catch(() => {});
  if (shown !== today()) { shown = today(); if (atHome) { month = shown.slice(0, 7); paint(); } }
});

// ------------------------------------------------------------------ البداية
(async () => {
  month = today().slice(0, 7);
  try {
    setup = await store('kv', 'readonly', o => o.get('setup')) || null;
    link = await store('kv', 'readonly', o => o.get('link')) || null;
    entries = await store('entries', 'readonly', o => o.getAll()) || [];
    if (setup) await settleArrived();
  } catch (e) { toast('تعذر فتح ذاكرة التطبيق. لا تستخدم التصفح الخاص.', 8000); }
  paint();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
