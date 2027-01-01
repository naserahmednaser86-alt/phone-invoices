// واجهة «عهدة المندوب». كل شيء على الهاتف في IndexedDB، والخروج الوحيد هو ما يشاركه المندوب بنفسه.
'use strict';
const P = PhoneCore, C = CourierCore, $ = s => document.querySelector(s), app = $('#app');
const VERSION = 4; // مع رقم APP في sw.js
let entries = [], name = '', backedUp = '', fresh = false, atHome = false;

// ------------------------------------------------------------------ التخزين
const db = new Promise((ok, no) => {
  const r = indexedDB.open('vegflow-courier', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('entries', { keyPath: 'Id' }); r.result.createObjectStore('kv'); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function store(table, mode, f) {
  const t = (await db).transaction(table, mode), q = f(t.objectStore(table));
  return new Promise((ok, no) => { t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); });
}
const keep = (k, v) => store('kv', 'readwrite', o => o.put(v, k));

// ------------------------------------------------------------------ أدوات الواجهة (كل نص يُضاف نصاً لا HTML، فلا يُنفَّذ أبداً)
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k in e && k !== 'list') e[k] = v;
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
const N = (v, cls) => h('span', { class: 'num' + (cls ? ' ' + cls : '') }, typeof v === 'number' ? C.fmt(v) : v);
const row = (label, v, cls) => h('div', { class: 'row' + (cls ? ' ' + cls : '') }, h('span', null, label), N(v));
const field = (label, input) => h('div', null, h('label', null, label), input);
const seg = (options, now, onpick) => h('div', { class: 'seg' }, options.map(([v, t]) => h('button', { class: v === now ? 'on' : '', 'aria-pressed': String(v === now), onclick: () => onpick(v) }, t)));
const amountBox = (value, onset, label) => h('input', { class: 'n', inputMode: 'decimal', autocomplete: 'off', 'aria-label': label, value: value ? C.plain(value) : '', oninput: x => onset(C.money(P.num(x.target.value))) });

// ------------------------------------------------------------------ التنقل: زر الرجوع في الهاتف يعود شاشة واحدة
const stack = [];
function paint() {
  atHome = !stack.length;
  if (atHome && fresh) { location.reload(); return; }
  app.replaceChildren(...(atHome ? home : stack[stack.length - 1])().flat(9).filter(k => k != null && k !== false));
}
function go(view) { stack.push(view); history.pushState({ n: stack.length }, ''); paint(); window.scrollTo(0, 0); }
window.addEventListener('popstate', () => { stack.pop(); paint(); window.scrollTo(0, 0); });
const head = (title, ...more) => h('header', null, h('button', { class: 'icon', 'aria-label': 'رجوع', onclick: () => history.back() }, '→'), h('h1', null, title), more);

// ------------------------------------------------------------------ الشاشة الأولى
function home() {
  const r = C.report(entries, C.period('day', today()));
  return [
    h('header', null, h('h1', null, name ? `عهدة ${name}` : 'عهدة المندوب'), h('button', { class: 'icon', 'aria-label': 'الإعدادات', onclick: () => go(settings) }, '⚙')),
    h('div', { class: 'card' }, h('div', { class: 'soft' }, r.Left < 0 ? 'دفعت من جيبك (لك عند الشركة)' : 'الباقي معك الآن'), h('div', { class: 'hero' }, N(Math.abs(r.Left))),
      h('button', { class: 'item', onclick: () => go(debtsView) }, h('div', { class: 'row' }, h('span', null, 'آجل لم يُسدَّد'), N(r.Owed, 'strong')))),
    h('div', { class: 'two' }, h('button', { class: 'main big', onclick: () => create('in') }, 'استلمت عهدة'), h('button', { class: 'main big', onclick: () => create('buy') }, 'اشتريت')),
    h('div', { class: 'three gap' }, h('button', { onclick: () => create('pay') }, 'سداد آجل'), h('button', { onclick: () => create('cost') }, 'نثريات'), h('button', { onclick: () => create('back') }, 'رجّعت للمكتب')),
    h('h2', null, 'الحساب'),
    h('div', { class: 'three' }, [['day', 'يومي'], ['week', 'أسبوعي'], ['month', 'شهري']].map(([t, label]) => h('button', { onclick: () => openReport(t) }, label))),
    h('h2', null, 'اليوم ', N(today())),
    r.Entries.length ? h('div', { class: 'card' }, [...r.Entries].reverse().map(entryRow)) : h('p', { class: 'soft' }, 'لم تسجّل شيئاً اليوم.')
  ];
}
const entryRow = (e, withDate) => h('button', { class: 'item', onclick: () => edit(e) },
  h('div', { class: 'row' }, h('b', null, C.KINDS[e.Kind]), N(e.Amount, 'strong')),
  h('div', { class: 'row soft' }, h('span', null, C.describe(e)), withDate === true && N(e.Date)));

// ------------------------------------------------------------------ الحساب اليومي والأسبوعي والشهري
function openReport(type) {
  let p = C.period(type, today());
  go(() => {
    const r = C.report(entries, p), last = p.To >= today();
    return [head('الحساب'),
      seg([['day', 'يومي'], ['week', 'أسبوعي'], ['month', 'شهري']], p.Type, t => { p = C.period(t, p.To < today() ? p.To : today()); paint(); }),
      h('div', { class: 'move' }, h('button', { onclick: () => { p = C.shift(p, -1); paint(); } }, 'السابق'), h('b', null, C.title(p).split(/(\d{4}[-\d]+)/).map((t, i) => i % 2 ? N(t) : t)), h('button', { disabled: last, onclick: () => { p = C.shift(p, 1); paint(); } }, 'التالي')),
      h('div', { class: 'card' }, row('كان معك قبلها', r.Opening, 'soft'), row('استلمت عهدة', r.Received), row('دفعت للمشتريات', r.Cash), r.Settled > 0 && row('سددت آجل', r.Settled),
        r.Costs > 0 && row('نثريات', r.Costs), r.Returned > 0 && row('رجّعت للمكتب', r.Returned), row(r.Left < 0 ? 'دفعت من جيبك' : 'الباقي معك', Math.abs(r.Left), 'total')),
      h('div', { class: 'card' }, row('إجمالي المشتريات', r.Bought), row('من الشبرة', r.BoughtMarket, 'soft'), row('من الموردين', r.BoughtSuppliers, 'soft'), row('منها آجل', r.Credit, 'soft')),
      r.Debts.length > 0 && h('div', { class: 'card' }, h('b', null, 'آجل لم يُسدَّد'), r.Debts.map(d => row(d.Name, d.Left)), row('المجموع', r.Owed, 'total')),
      p.Type !== 'day' && r.Days.length > 0 && [h('h2', null, 'بالأيام'), h('div', { class: 'card' }, [...r.Days].reverse().map(d => h('button', { class: 'item', onclick: () => { p = C.period('day', d.Date); paint(); window.scrollTo(0, 0); } },
        h('div', { class: 'row' }, h('b', null, C.dayName(d.Date)), N(d.Date)), h('div', { class: 'soft' }, 'استلمت ', N(d.In), '، اشتريت ', N(d.Bought), d.Credit > 0 && ['، منها آجل ', N(d.Credit)]))))],
      p.Type === 'day' && (r.Entries.length ? [h('h2', null, 'العمليات'), h('div', { class: 'card' }, r.Entries.map(entryRow))] : h('p', { class: 'soft' }, 'لا عمليات في هذا اليوم.')),
      h('div', { class: 'bar' }, h('div', null, h('button', { class: 'main', onclick: () => shareText(C.text(r, name)) }, 'إرسال الحساب على واتساب')))];
  });
}

// ------------------------------------------------------------------ الآجل
function debtsView() {
  const list = C.debts(entries).filter(d => d.Left > 0);
  return [head('آجل لم يُسدَّد'),
    list.length ? [h('div', { class: 'card' }, row('المجموع', C.money(list.reduce((a, d) => a + d.Left, 0)), 'strong')),
      list.map(d => h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', null, d.Name), N(d.Left, 'strong')),
        d.Open.map(o => h('button', { class: 'item', onclick: () => edit(entries.find(e => e.Id === o.Id)) }, h('div', { class: 'row' }, h('span', null, 'شراء ', N(o.Date)), N(o.Left)), o.Left < o.Credit && h('div', { class: 'soft' }, 'كان ', N(o.Credit)))),
        h('button', { class: 'main full gap', onclick: () => create('pay', { Party: d.Party, Amount: d.Left }) }, 'سددت له')))]
      : h('p', { class: 'soft' }, 'لا يوجد آجل. كل مشترياتك مدفوعة.')];
}

// ------------------------------------------------------------------ التسجيل
const seen = f => [...new Map(entries.map(f).flat().map(x => String(x || '').trim()).filter(Boolean).map(x => [P.norm(x), x])).values()].sort((a, b) => a.localeCompare(b, 'ar'));
const suggestions = (id, list) => h('datalist', { id }, list.map(x => h('option', { value: x })));
function create(kind, preset) {
  const now = new Date().toISOString();
  edit(Object.assign({ Id: crypto.randomUUID(), Kind: kind, Date: today(), Amount: 0, Market: kind === 'buy', Party: '', Terms: '', Paid: 0, Lines: [], Notes: '', CreatedAt: now, UpdatedAt: now }, preset));
}
function edit(source) {
  const e = { ...source, Lines: (source.Lines || []).map(l => ({ ...l })) }, known = entries.some(x => x.Id === e.Id), others = entries.filter(x => x.Id !== e.Id);
  go(() => {
    const note = h('div', { class: 'soft gap', 'aria-live': 'polite' }), total = h('div');
    const byLines = () => e.Lines.some(l => !C.empty(l));
    const hint = () => {
      const left = C.money(C.balance(others) + (e.Amount > 0 ? C.effect(e) : 0)), list = [];
      if (e.Amount > 0 && (e.Kind !== 'buy' || e.Terms)) list.push(left < 0 ? 'ستكون دافعاً من جيبك ' : 'سيبقى معك ', N(Math.abs(left)), '.');
      if (C.creditOf(e) > 0 && e.Terms) list.push(' والآجل ', N(C.creditOf(e)), '.');
      if (e.Kind === 'pay' && C.partyKey(e)) list.push(' المتبقي له قبل هذا السداد ', N(Math.max(0, C.owedTo(others, C.partyKey(e)))), '.');
      note.replaceChildren(...list);
    };
    const sumLines = () => { if (byLines()) { e.Amount = C.linesTotal(e); total.replaceChildren(row('الإجمالي', e.Amount, 'total')); } hint(); };
    const amount = label => field(label, amountBox(e.Amount, v => { e.Amount = v; hint(); }, label));
    const save = async () => {
      e.Lines = e.Lines.filter(l => !C.empty(l));
      if (e.Lines.length) e.Amount = C.linesTotal(e);
      if (e.Terms !== 'part') e.Paid = 0;
      const p = C.problems(e, entries);
      if (p.length) { toast(p[0]); return; }
      if (e.Date > today()) { toast('التاريخ بعد اليوم. صحّحه.'); return; }
      const twin = !known && others.find(x => x.Kind === e.Kind && x.Date === e.Date && x.Amount === e.Amount && C.partyKey(x) === C.partyKey(e) && !!x.Market === !!e.Market);
      if (twin && !confirm('سجّلت عملية مثلها بنفس المبلغ والتاريخ. هل هذه عملية أخرى؟')) return;
      e.Party = e.Party.trim(); e.Notes = e.Notes.trim(); e.UpdatedAt = new Date().toISOString();
      try { await store('entries', 'readwrite', o => o.put(JSON.parse(JSON.stringify(e)))); } catch (x) { toast('تعذر الحفظ: ذاكرة الهاتف ممتلئة.', 6000); return; }
      entries = [...others, e];
      history.back();
      toast('حُفظ.');
    };
    const remove = async () => {
      if (!confirm(`حذف «${C.KINDS[e.Kind]}» بمبلغ ${C.fmt(source.Amount)}؟ لا يمكن التراجع.`)) return;
      await store('entries', 'readwrite', o => o.delete(e.Id));
      entries = others;
      history.back();
    };
    const line = (l, i) => h('div', { class: 'line' },
      h('div', { class: 'row' }, h('input', { value: l.Item, placeholder: 'الصنف', 'aria-label': 'الصنف', list: 'items', autocomplete: 'off', oninput: x => { l.Item = x.target.value; } }), h('button', { class: 'bad icon', 'aria-label': 'حذف السطر', onclick: () => { e.Lines.splice(i, 1); if (byLines()) e.Amount = C.linesTotal(e); paint(); } }, '✕')),
      h('div', { class: 'nums gap' },
        h('input', { class: 'n', inputMode: 'decimal', placeholder: 'العدد', 'aria-label': 'العدد', value: l.Qty || '', oninput: x => { l.Qty = C.money(P.num(x.target.value)); sumLines(); } }),
        h('select', { 'aria-label': 'الوحدة', onchange: x => { l.Unit = x.target.value; } }, P.UNITS.map(u => h('option', { value: u, selected: u === l.Unit }, u))),
        h('input', { class: 'n', inputMode: 'decimal', placeholder: 'السعر', 'aria-label': 'السعر', value: l.Price ? C.plain(l.Price) : '', oninput: x => { l.Price = C.money(P.num(x.target.value)); sumLines(); } })));
    const terms = v => { e.Terms = v; paint(); };
    const owed = e.Kind === 'pay' ? C.debts(others).filter(d => d.Left > 0) : [];
    if (byLines()) total.replaceChildren(row('الإجمالي', e.Amount, 'total'));
    hint();
    return [head(C.KINDS[e.Kind], known && h('button', { class: 'bad', onclick: remove }, 'حذف')),
      h('div', { class: 'card' },
        e.Kind === 'buy' && [seg([[true, 'من الشبرة'], [false, 'من مورد']], !!e.Market, v => { e.Market = v; paint(); }),
          field(e.Market ? 'اسم البائع (لازم عند الآجل)' : 'اسم المورد', h('input', { value: e.Party, list: 'parties', autocomplete: 'off', oninput: x => { e.Party = x.target.value; hint(); } })), suggestions('parties', seen(x => x.Kind === 'buy' ? x.Party : ''))],
        e.Kind === 'pay' && (owed.length || e.Party ? field('سددت لمن؟', h('select', { onchange: x => { const d = owed.find(o => o.Key === x.target.value); e.Party = d ? d.Party : ''; e.Amount = d ? d.Left : 0; paint(); } },
          h('option', { value: '' }, 'اختر…'), owed.map(d => h('option', { value: d.Key, selected: d.Key === C.partyKey(e) }, `${d.Name} (${C.fmt(d.Left)})`)))) : h('p', { class: 'soft' }, 'لا يوجد آجل لتسدده.')),
        e.Kind === 'in' && field('استلمت من (اختياري)', h('input', { value: e.Party, list: 'givers', autocomplete: 'off', oninput: x => { e.Party = x.target.value; } })), e.Kind === 'in' && suggestions('givers', seen(x => x.Kind === 'in' ? x.Party : '')),
        !byLines() && amount(e.Kind === 'buy' ? 'إجمالي الشراء' : 'المبلغ'),
        field('التاريخ', h('input', { type: 'date', value: e.Date, max: today(), onchange: x => { e.Date = x.target.value; } })),
        field(e.Kind === 'cost' ? 'على ماذا؟ (بنزين، عربانة…)' : 'ملاحظة (اختياري)', h('input', { value: e.Notes, autocomplete: 'off', oninput: x => { e.Notes = x.target.value; } }))),
      e.Kind === 'buy' && h('div', { class: 'card' }, h('b', null, 'الأصناف (اختياري)'), e.Lines.map(line), suggestions('items', seen(x => (x.Lines || []).map(l => l.Item))), total,
        h('button', { class: 'full gap', onclick: () => { e.Lines.push({ Item: '', Qty: 0, Unit: 'كيلو', Price: 0 }); paint(); } }, 'إضافة صنف')),
      e.Kind === 'buy' && h('div', { class: 'card' }, h('b', null, 'الدفع'), h('div', { class: 'gap' }, seg([['cash', 'دفعت'], ['credit', 'آجل'], ['part', 'دفعت جزءاً']], e.Terms, terms)),
        e.Terms === 'credit' && h('p', { class: 'soft' }, 'لم يُسدَّد: لا يُخصم من عهدتك، ويبقى في «آجل لم يُسدَّد» حتى تسدده.'),
        e.Terms === 'part' && field('المدفوع الآن', amountBox(e.Paid, v => { e.Paid = v; hint(); }, 'المدفوع الآن'))),
      note,
      h('div', { class: 'bar' }, h('div', null, h('button', { class: 'main', onclick: save }, 'حفظ')))];
  });
}

// ------------------------------------------------------------------ المشاركة والنسخة الاحتياطية
async function shareText(t) {
  if (navigator.share) { try { await navigator.share({ text: t }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  window.open('https://wa.me/?text=' + encodeURIComponent(t), '_blank', 'noopener');
}
async function saveBackup() {
  const now = new Date().toISOString(), file = new File([C.backup(entries, name, now)], `courier-${today()}.json`, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') toast('تعذر حفظ النسخة.'); return; } }
  else { const a = h('a', { href: URL.createObjectURL(file), download: file.name }); document.body.append(a); a.click(); a.remove(); }
  backedUp = today();
  await keep('backup', backedUp);
  paint();
}
$('#pick-file').addEventListener('change', async x => {
  const f = x.target.files[0];
  x.target.value = '';
  if (!f) return;
  try {
    const b = C.readBackup(await f.text()), all = C.merge(entries, b.Entries), added = all.length - entries.length;
    if (!confirm(`في الملف ${b.Entries.length} عملية، منها ${added} ليست في هذا الهاتف. إضافتها؟ لا يُحذف شيء.`)) return;
    await store('entries', 'readwrite', o => { for (const e of all) o.put(e); });
    entries = all;
    if (!name && b.Name) { name = String(b.Name); await keep('name', name); }
    paint();
    toast(`رجعت ${added} عملية.`);
  } catch (e) { toast(e.message, 6000); }
});

// ------------------------------------------------------------------ كل العمليات والإعدادات
let query = '';
function log() {
  const box = h('div');
  const fill = () => {
    const q = P.norm(query), list = [...entries].filter(e => !q || P.norm([C.KINDS[e.Kind], C.describe(e), ...(e.Lines || []).map(l => l.Item), e.Notes, e.Date].join(' ')).includes(q))
      .sort((a, b) => b.Date.localeCompare(a.Date) || b.CreatedAt.localeCompare(a.CreatedAt));
    box.replaceChildren(list.length ? h('div', { class: 'card' }, list.slice(0, 300).map(e => entryRow(e, true))) : h('p', { class: 'soft' }, 'لا توجد عمليات.'));
  };
  fill();
  return [head('كل العمليات'), field('بحث باسم المورد أو الصنف', h('input', { value: query, autocomplete: 'off', oninput: x => { query = x.target.value; fill(); } })), h('div', { class: 'gap' }, box)];
}
function settings() {
  return [head('الإعدادات'),
    h('div', { class: 'card' }, field('اسم المندوب (يظهر في الحساب المُرسل)', h('input', { value: name, autocomplete: 'off', onchange: async x => { name = x.target.value.trim(); await keep('name', name); } }))),
    h('button', { class: 'full', onclick: () => go(log) }, `كل العمليات (${entries.length})`),
    h('div', { class: 'card gap' }, h('b', null, 'نسخة احتياطية'), h('p', { class: 'soft' }, 'حساباتك محفوظة على هذا الهاتف فقط. احفظ نسخة كل أسبوع، وأرسلها لنفسك على واتساب. ', backedUp ? ['آخر نسخة ', N(backedUp), '.'] : 'لم تحفظ نسخة بعد.'),
      h('button', { class: 'main full', disabled: !entries.length, onclick: saveBackup }, 'حفظ نسخة'), h('button', { class: 'full gap', onclick: () => $('#pick-file').click() }, 'استرجاع من نسخة')),
    h('div', { class: 'card' }, h('b', null, 'نسخة التطبيق: ' + VERSION), h('p', { class: 'soft' }, 'التحديث يصل وحده عند فتح التطبيق مع الإنترنت، ولا يمس حساباتك.'), h('button', { class: 'full', onclick: updateNow }, 'تحديث التطبيق'))];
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
// الهاتف يعيد التطبيق من الذاكرة: اليوم قد يكون تغيّر، والتحديث قد يكون وصل
let shown = today();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  checkUpdate().catch(() => {});
  if (shown !== today()) { shown = today(); if (atHome) paint(); }
});

// ------------------------------------------------------------------ البداية
(async () => {
  try {
    entries = await store('entries', 'readonly', o => o.getAll()) || [];
    name = await store('kv', 'readonly', o => o.get('name')) || '';
    backedUp = await store('kv', 'readonly', o => o.get('backup')) || '';
  } catch (e) { toast('تعذر فتح ذاكرة التطبيق. لا تستخدم التصفح الخاص.', 8000); }
  paint();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
