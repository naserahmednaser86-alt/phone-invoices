// واجهة «فواتير الهاتف». كل شيء على الهاتف: الصور والفواتير في IndexedDB، والقراءة محلية،
// والخروج الوحيد هو ملف «إرسال» الذي يشاركه المالك بنفسه.
'use strict';
const C = PhoneCore, $ = s => document.querySelector(s), app = $('#app');
const OCR_CACHE = 'vegflow-phone-ocr-7.0.0';
const VERSION = 8; // مع رقم APP في sw.js
let fresh = false, atHome = false;
const OCR_FILES = ['ocr/tesseract.min.js', 'ocr/worker.min.js', 'ocr/tesseract-core-simd-lstm.wasm.js', 'ocr/ara.traineddata.gz', 'ocr/eng.traineddata.gz'];
let setup = null, docs = [], doc = null, rawText = '', saveTimer = 0;

// ------------------------------------------------------------------ التخزين
const db = new Promise((ok, no) => {
  const r = indexedDB.open('vegflow-phone', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('docs', { keyPath: 'Id' });
    r.result.createObjectStore('photos');
    r.result.createObjectStore('kv');
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function store(name, mode, f) {
  const t = (await db).transaction(name, mode), q = f(t.objectStore(name));
  return new Promise((ok, no) => { t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); });
}
const put = (s, v, k) => store(s, 'readwrite', o => k === undefined ? o.put(v) : o.put(v, k));
const get = (s, k) => store(s, 'readonly', o => o.get(k));
const del = (s, k) => store(s, 'readwrite', o => o.delete(k));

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
const show = (...kids) => app.replaceChildren(...kids.flat(9).filter(k => k != null && k !== false));
let toastTimer;
function toast(t, ms = 3200) {
  const e = $('#toast');
  e.textContent = t;
  e.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => e.classList.remove('on'), ms);
}
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const kindText = k => k === 'sale' ? 'بيع' : 'شراء';
const lists = () => ({ Items: [], Customers: [], Suppliers: [], Couriers: [], ...setup }); // ملف قوائم أقدم: بلا مستلمين
const arrived = d => !!(setup && setup.Imported && setup.Imported.includes(d.Id));
const waiting = d => !arrived(d) && (!d.SentAt || d.UpdatedAt > d.SentAt);
const field = (label, input) => h('div', null, h('label', null, label), input);
const back = label => h('button', { class: 'icon', 'aria-label': 'رجوع', onclick: label }, '→');

/** خانة اسم مع قائمة اقتراح. onpick(سجل أو null، النص). */
function picker(value, list, names, title, onpick, placeholder) {
  const opts = h('div', { class: 'opts', hidden: true });
  const input = h('input', { value: value || '', placeholder, autocomplete: 'off', 'aria-label': placeholder });
  const close = () => { opts.hidden = true; };
  function fill() {
    const q = C.norm(input.value);
    const found = list.filter(x => !q || names(x).some(n => C.norm(n).includes(q))).slice(0, 40);
    opts.replaceChildren(...found.map(x => h('button', {
      type: 'button', onpointerdown: e => e.preventDefault(), onclick: () => { input.value = title(x); close(); onpick(x, title(x)); }
    }, title(x))));
    opts.hidden = !found.length;
  }
  input.addEventListener('focus', fill);
  input.addEventListener('input', () => {
    fill();
    const n = C.norm(input.value);
    onpick(list.find(x => names(x).some(k => C.norm(k) === n && n)) || null, input.value);
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
  return h('div', { class: 'pick' }, input, opts);
}

// ------------------------------------------------------------------ الحفظ التلقائي
function touch() {
  if (!doc) return;
  doc.UpdatedAt = new Date().toISOString();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 250);
}
async function flush() {
  clearTimeout(saveTimer);
  if (!doc) return;
  const d = JSON.parse(JSON.stringify(doc)), i = docs.findIndex(x => x.Id === d.Id);
  if (i < 0) docs.push(d); else docs[i] = d;
  try { await put('docs', d); } catch (e) { toast('تعذر الحفظ: ذاكرة الهاتف ممتلئة.', 6000); }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
window.addEventListener('popstate', () => {
  if ($('.zoom')) { $('.zoom').remove(); if (doc) render(); return; }
  leave();
});
async function leave() {
  const d = doc;
  await flush();
  doc = null;
  // فاتورة فارغة لم يُكتب فيها شيء: لا تبقى
  if (d && !d.PhotoKeys.length && !d.Party && !d.Number && !(d.Expenses || []).length && d.Lines.every(C.blank)) {
    docs = docs.filter(x => x.Id !== d.Id);
    await del('docs', d.Id);
  }
  home();
}

// ------------------------------------------------------------------ الشاشة الأولى
function card(d) {
  const p = C.problems(d);
  const tag = arrived(d) ? ['tag', 'وصلت البرنامج ✓'] : p.length ? ['tag warn', 'ناقصة: ' + p[0]] : waiting(d) ? ['tag', 'جاهزة للإرسال'] : ['tag', 'أُرسلت'];
  return h('button', { class: 'card doc', onclick: () => edit(d) },
    h('div', { class: 'row' }, h('b', null, d.Party || (d.Kind === 'sale' ? 'بلا مطعم' : 'بلا مورد')), h('b', { class: 'num' }, C.fmt(C.grand(d)))),
    h('div', { class: 'row soft' }, h('span', null, kindText(d.Kind) + ' • ', h('span', { class: 'num' }, d.Date), d.Number ? [' • رقم ', h('span', { class: 'num' }, d.Number)] : null, C.paid(d) > 0 ? (C.paid(d) >= C.sum(d) ? ' • مدفوعة' : [' • دُفع ', h('span', { class: 'num' }, C.fmt(C.paid(d)))]) : null, C.held(d) && d.Holder ? ' مع ' + d.Holder : null, C.custody(d) && d.Holder ? ' • من عُهدة ' + d.Holder : null), h('span', { class: tag[0] }, tag[1])));
}
function home() {
  if (fresh) { location.reload(); return; }
  atHome = true;
  window.scrollTo(0, 0);
  const sorted = [...docs].sort((a, b) => b.CreatedAt.localeCompare(a.CreatedAt));
  const open = sorted.filter(waiting), done = sorted.filter(d => !waiting(d)), ready = open.filter(d => !C.problems(d).length);
  show(
    h('header', null, h('h1', null, 'فواتير الهاتف'), h('button', { class: 'icon', 'aria-label': 'الإعدادات', onclick: settings }, '⚙')),
    !setup && h('div', { class: 'card' }, h('b', null, 'الخطوة الأولى: ملف القوائم'),
      h('p', { class: 'soft' }, 'في البرنامج الرئيسي: «فواتير الهاتف» ← «ملف القوائم للهاتف». أرسله إلى نفسك واحفظه في «الملفات»، ثم افتحه من هنا. فيه أسماء المطاعم والموردين والأصناف.'),
      h('button', { class: 'main full', onclick: pickSetup }, 'فتح ملف القوائم')),
    h('div', { class: 'two' },
      h('button', { class: 'main big', onclick: () => create('purchase') }, 'فاتورة شراء'),
      h('button', { class: 'main big', onclick: () => create('sale') }, 'فاتورة بيع')),
    open.length > 0 && [h('h2', null, `لم تُرسل (${open.length})`), open.map(card)],
    done.length > 0 && [h('h2', null, `أُرسلت (${done.length})`), done.slice(0, 60).map(card)],
    !docs.length && setup && h('p', { class: 'soft' }, 'اختر نوع الفاتورة، ثم صوّرها أو اكتبها. كل ما تكتبه يُحفظ وحده.'),
    ready.length > 0 && h('div', { class: 'bar' }, h('div', null, h('button', { class: 'main', onclick: () => send(ready) }, `إرسال للبرنامج (${ready.length})`))));
}
function create(kind) {
  const now = new Date().toISOString();
  edit({ Id: crypto.randomUUID(), Kind: kind, Date: today(), DateSet: false, Number: '', Party: '', PartyId: null, Branch: '', PaidFrom: kind === 'purchase' && lists().Couriers.length ? null : 1, Expenses: [], Pay: '', PaidPart: 0, PaidInto: 0, Holder: '', HolderId: null, Notes: '', WrittenTotal: 0, Lines: [], PhotoKeys: [], CreatedAt: now, UpdatedAt: now, SentAt: null });
}

// ------------------------------------------------------------------ الفاتورة
function edit(d) {
  atHome = false;
  doc = JSON.parse(JSON.stringify(d));
  rawText = '';
  history.pushState({ doc: 1 }, '');
  render();
  window.scrollTo(0, 0);
}
const priceOf = item => {
  if (!item || doc.Kind !== 'sale') return 0;
  const c = lists().Customers.find(x => x.Id === doc.PartyId);
  return (c && c.Prices && c.Prices[item.Id]) || item.Price || 0;
};
function addLine(l) {
  doc.Lines = doc.Lines.filter(x => !C.blank(x));
  doc.Lines.push(Object.assign({ Item: '', ItemId: null, Unit: 'كيلو', Quantity: 0, Price: 0, Total: 0, Review: false }, l));
  touch();
}
/** سطر مفهوم من نص. quick: كتبه المالك بنفسه، فلا يُراجَع إن اتضح كل شيء فيه. */
function fromParsed(r, quick) {
  const price = r.price || priceOf(r.item);
  return {
    Item: r.item ? r.item.NameAr : r.name, ItemId: r.item ? r.item.Id : null, Unit: r.item ? r.item.Unit : r.unit || 'كيلو',
    Quantity: r.quantity, Price: price, Total: r.total || C.money(r.quantity * price),
    Review: !quick || !r.sure || !(r.quantity > 0), Options: r.item && r.sure ? [] : r.options.map(o => o.NameAr)
  };
}

function lineView(l, i) {
  const items = lists().Items;
  const num = (label, v) => h('input', { class: 'n', inputMode: 'decimal', value: v, 'aria-label': label });
  const rate = v => v ? String(+(+v).toFixed(6)) : '';
  const qty = num('الكمية', l.Quantity || ''), price = num('السعر', rate(l.Price)), total = num('الإجمالي', l.Total ? C.plain(l.Total) : '');
  const done = () => { touch(); refreshTotals(); };
  qty.oninput = () => { l.Quantity = C.num(qty.value); if (l.Price) { l.Total = C.money(l.Quantity * l.Price); total.value = C.plain(l.Total); } done(); };
  price.oninput = () => { l.Price = C.num(price.value); l.Total = C.money(l.Quantity * l.Price); total.value = l.Total ? C.plain(l.Total) : ''; done(); };
  total.oninput = () => { l.Total = C.num(total.value); if (l.Quantity > 0) { l.Price = Math.round(l.Total / l.Quantity * 1e6) / 1e6; price.value = rate(l.Price); } done(); };
  const unit = h('select', { 'aria-label': 'الوحدة', disabled: !!l.ItemId, onchange: e => { l.Unit = e.target.value; done(); } },
    [...new Set([...C.UNITS, l.Unit])].map(u => h('option', { value: u, selected: u === l.Unit }, u)));
  const fresh = h('div', { class: 'soft', hidden: !!l.ItemId || !l.Item || (l.Options || []).length > 0 }, 'ليس في القوائم: ستختار في البرنامج ربطه بصنف موجود أو إضافته.');
  const set = (x, text) => {
    l.Item = x ? x.NameAr : text;
    l.ItemId = x ? x.Id : null;
    l.Options = [];
    if (x) {
      l.Unit = x.Unit;
      if (!l.Price && priceOf(x)) { l.Price = priceOf(x); l.Total = C.money(l.Quantity * l.Price); price.value = rate(l.Price); total.value = l.Total ? C.plain(l.Total) : ''; }
    }
    if (![...unit.options].some(o => o.value === l.Unit)) unit.append(h('option', { value: l.Unit }, l.Unit));
    unit.value = l.Unit;
    unit.disabled = !!x;
    fresh.hidden = !!x || !l.Item;
    done();
  };
  return h('div', { class: 'line' + (l.Review ? ' review' : '') },
    l.Raw && l.Review && h('div', { class: 'soft' }, 'قُرئ: ' + l.Raw),
    picker(l.Item, items, x => [x.NameAr, x.NameEn], x => x.NameAr, set, 'الصنف'),
    (l.Options || []).length > 0 && h('div', { class: 'choices gap' }, l.Options.map(o => h('button', { onclick: () => { set(items.find(x => x.NameAr === o), o); if (!l.Read && l.Quantity > 0) l.Review = false; render(); } }, o))),
    fresh,
    h('div', { class: 'nums' }, field('الكمية', qty), field('السعر', price), field('الإجمالي', total)),
    h('div', { class: 'nums gap' }, unit,
      l.Review ? h('button', { class: 'main', onclick: () => { l.Review = false; touch(); render(); } }, 'صحيح ✓') : h('span'),
      h('button', { class: 'bad', onclick: () => { doc.Lines.splice(i, 1); touch(); render(); } }, 'حذف')));
}

/** «دُفعت من»: بلا اختيار مسبق إن كان هناك مندوبون، فالشراء من العُهدة لا يُسجَّل على الخزنة سهواً. */
function sourceField(couriers) {
  const known = couriers.find(c => c.Id === doc.HolderId);
  const now = C.custody(doc) ? (known ? known.Id : 'other') : doc.PaidFrom == null ? '' : String(doc.PaidFrom);
  const pick = h('select', { onchange: e => {
    const v = e.target.value, c = couriers.find(x => x.Id === v);
    doc.PaidFrom = c || v === 'other' ? 0 : v === '' ? null : Number(v);
    doc.HolderId = c ? c.Id : null;
    doc.Holder = c ? c.NameAr : '';
    touch(); render();
  } }, [['', 'اختر…'], ...couriers.map(c => [c.Id, 'من عُهدة ' + c.NameAr]), ['other', 'من عُهدة شخص آخر…'], ['1', 'الخزنة'], ['2', 'البنك'], ['3', 'من جيبي (صاحب الشركة)']]
    .map(([v, t]) => h('option', { value: v, selected: v === now }, t)));
  return [field('دُفعت من', pick),
    now === 'other' && field('اسم من دفع من عُهدته', h('input', { value: doc.Holder || '', autocomplete: 'off', oninput: e => { doc.Holder = e.target.value; touch(); refreshTotals(); } })),
    C.custody(doc) && h('div', { class: 'soft' }, 'يُخصم المبلغ في البرنامج من عُهدته.')];
}

/** مصاريف المشوار: عربانة وبوابة وبنزين… تُسجَّل مصروفات من نفس مصدر الدفع، لا أصنافاً. */
function expenseView(x, i) {
  const amount = h('input', { class: 'n', inputMode: 'decimal', value: x.Amount || '', 'aria-label': 'مبلغ المصروف', oninput: e => { x.Amount = C.num(e.target.value); touch(); refreshTotals(); } });
  const kind = h('select', { 'aria-label': 'نوع المصروف', onchange: e => { x.Category = Number(e.target.value); touch(); } }, C.EXPENSES.map(([v, t]) => h('option', { value: v, selected: v === x.Category }, t)));
  return h('div', { class: 'line' },
    h('div', { class: 'two' }, field('النوع', kind), field('المبلغ', amount)),
    h('div', { class: 'two gap' }, h('input', { value: x.Description || '', placeholder: 'بيان (اختياري)', 'aria-label': 'بيان المصروف', oninput: e => { x.Description = e.target.value; touch(); } }),
      h('button', { class: 'bad', onclick: () => { doc.Expenses.splice(i, 1); touch(); render(); } }, 'حذف')));
}
function addExpense(x) {
  doc.Expenses = (doc.Expenses || []).concat(x);
  touch();
}

function refreshTotals() {
  const box = $('#totals');
  if (!box) return;
  const diff = C.mismatch(doc), t = C.twin(doc, docs), p = C.problems(doc);
  box.replaceChildren(h('div', { class: 'row' }, h('b', null, 'مجموع الأصناف'), h('b', { class: 'num' }, C.fmt(C.sum(doc)))));
  if (C.expenses(doc) > 0) box.append(h('div', { class: 'row soft' }, h('span', null, 'مصاريف المشوار'), h('span', { class: 'num' }, C.fmt(C.expenses(doc)))),
    h('div', { class: 'row' }, h('b', null, 'المدفوع كله'), h('b', { class: 'num' }, C.fmt(C.grand(doc)))));
  if (diff) box.append(h('div', { class: 'warn' }, `المجموع ${diff > 0 ? 'أكبر' : 'أقل'} من إجمالي الورقة بـ ${C.fmt(Math.abs(diff))}. راجع الأصناف.`));
  if (C.paid(doc) > 0) box.append(h('div', { class: 'row soft' }, h('span', null, 'المدفوع' + (C.held(doc) && doc.Holder ? ' (مع ' + doc.Holder + ')' : '')), h('span', { class: 'num' }, C.fmt(C.paid(doc)))), h('div', { class: 'row soft' }, h('span', null, 'الباقي على المطعم'), h('span', { class: 'num' }, C.fmt(Math.max(0, C.money(C.sum(doc) - C.paid(doc)))))));
  if (t) box.append(h('div', { class: 'warn' }, `قد تكون مكررة (${t.why}): ${t.doc.Party || 'بلا اسم'}، `, h('span', { class: 'num' }, t.doc.Date), `، ${C.fmt(C.sum(t.doc))}. إن كانت نفسها فاحذف إحداهما.`));
  if (p.length) box.append(h('div', { class: 'soft gap' }, 'الناقص: ' + p.join('، ')));
}

/** «المبلغ مع مَن؟»: مستلم من القوائم، أو شخص آخر بالاسم، أو وصل الخزنة، أو تحويل بنكي. */
function holderField(couriers) {
  const known = couriers.find(c => c.Id === doc.HolderId);
  const now = doc.PaidInto === 3 ? (known ? known.Id : 'other') : String(doc.PaidInto || '');
  const pick = h('select', { onchange: e => {
    const v = e.target.value, c = couriers.find(x => x.Id === v);
    doc.PaidInto = c || v === 'other' ? 3 : Number(v);
    doc.HolderId = c ? c.Id : null;
    doc.Holder = c ? c.NameAr : '';
    touch(); render();
  } }, [['', 'اختر…'], ...couriers.map(c => [c.Id, 'مع ' + c.NameAr]), ['other', 'مع شخص آخر…'], ['1', 'وصل إلى الخزنة'], ['2', 'تحويل بنكي']].map(([v, t]) => h('option', { value: v, selected: v === now }, t)));
  return [field('المبلغ مع مَن؟', pick),
    now === 'other' && field('اسم من معه المبلغ', h('input', { value: doc.Holder || '', autocomplete: 'off', oninput: e => { doc.Holder = e.target.value; touch(); refreshTotals(); } })),
    doc.PaidInto === 3 && h('div', { class: 'soft' }, 'يُسجَّل في البرنامج عُهدة عليه حتى يسلّمه للمكتب.'),
    !couriers.length && h('div', { class: 'soft' }, 'أسماء المندوبين تصل مع «ملف القوائم» الجديد من البرنامج.')];
}

/** المورد: قائمة منسدلة من موردي البرنامج، أو مورد آخر بالاسم، أو بلا مورد. */
function supplierField(suppliers) {
  const known = suppliers.find(s => s.Id === doc.PartyId), other = !known && (doc.OtherParty || !!doc.Party);
  const now = known ? known.Id : other ? 'other' : '';
  const pick = h('select', { onchange: e => {
    const s = suppliers.find(x => x.Id === e.target.value);
    doc.PartyId = s ? s.Id : null;
    doc.Party = s ? s.NameAr : '';
    doc.OtherParty = e.target.value === 'other';
    touch(); render();
  } }, [['', 'بلا مورد'], ...suppliers.map(s => [s.Id, s.NameAr]), ['other', 'مورد آخر…']].map(([v, t]) => h('option', { value: v, selected: v === now }, t)));
  return [field('المورد', pick),
    other && field('اسم المورد', h('input', { value: doc.Party || '', autocomplete: 'off', oninput: e => { doc.Party = e.target.value; touch(); refreshTotals(); } })),
    !suppliers.length && h('div', { class: 'soft' }, 'أسماء الموردين تصل مع «ملف القوائم» من البرنامج.')];
}

function render() {
  const y = window.scrollY, sale = doc.Kind === 'sale', L = lists();
  const bind = (k, f) => e => { doc[k] = f ? f(e.target.value) : e.target.value; touch(); refreshTotals(); };
  const branch = h('select', { onchange: bind('Branch') }), branchBox = field('الفرع', branch);
  const fillBranches = () => {
    const c = sale && L.Customers.find(x => x.Id === doc.PartyId), list = (c && c.Branches) || [];
    if (doc.Branch && !list.includes(doc.Branch)) doc.Branch = '';
    branch.replaceChildren(h('option', { value: '' }, 'بلا فرع'), ...list.map(b => h('option', { value: b, selected: b === doc.Branch }, b)));
    branchBox.hidden = !list.length;
  };
  const party = sale && picker(doc.Party, L.Customers, x => [x.NameAr, x.NameEn], x => x.NameAr, (x, text) => {
    doc.Party = x ? x.NameAr : text;
    doc.PartyId = x ? x.Id : null;
    fillBranches(); touch(); refreshTotals();
  }, 'اسم المطعم');
  fillBranches();

  const quick = h('input', { placeholder: sale ? 'خيار 10 كيلو 0.350' : 'بصل ابيض 50 كيلو 30 دينار', enterKeyHint: 'done', 'aria-label': 'سطر سريع' });
  const addQuick = () => {
    const t = quick.value.trim();
    if (!t) return;
    const spent = sale ? null : C.parseExpense(t, L.Items);
    if (spent) {
      addExpense(spent);
      render();
      toast('أُضيف إلى مصاريف المشوار، لا إلى الأصناف.');
      $('#quick input').focus();
      return;
    }
    addLine(Object.assign(fromParsed(C.parseLine(t, L.Items, doc.Kind), true), { Raw: t }));
    render();
    $('#quick input').focus();
  };
  quick.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addQuick(); } });

  const text = h('textarea', { value: rawText, placeholder: 'ألصق هنا نص الفاتورة، كل صنف في سطر', oninput: e => { rawText = e.target.value; } });
  const photos = h('div', { class: 'photos' });
  doc.PhotoKeys.forEach(async k => {
    const u = await get('photos', k);
    if (u) photos.append(h('button', { 'aria-label': 'تكبير الصورة', onclick: () => zoom(k, u) }, h('img', { src: u, alt: 'صورة الفاتورة' })));
  });

  show(
    h('header', null, back(() => history.back()), h('h1', null, 'فاتورة ' + kindText(doc.Kind)), h('button', { class: 'bad', onclick: remove }, 'حذف')),
    arrived(doc) && h('div', { class: 'warn' }, 'هذه الفاتورة استُوردت في البرنامج. أي تعديل عليها يكون من البرنامج نفسه.'),
    h('div', { class: 'card' }, photos,
      h('div', { class: 'two gap' },
        h('button', { onclick: () => $('#pick-photo').click() }, doc.PhotoKeys.length ? 'صورة أخرى' : 'تصوير الفاتورة'),
        h('button', { class: doc.PhotoKeys.length ? 'main' : '', disabled: !doc.PhotoKeys.length, onclick: readPhotos }, 'اقرأ الصورة')),
      h('div', { id: 'ocr' })),
    h('div', { class: 'card' },
      sale ? field('المطعم', party) : supplierField(L.Suppliers), branchBox,
      h('div', { class: 'two' },
        field('التاريخ', h('input', { type: 'date', value: doc.Date, onchange: e => { doc.DateSet = true; bind('Date')(e); } })),
        field('رقم الفاتورة', h('input', { class: 'n', value: doc.Number, autocomplete: 'off', oninput: bind('Number') }))),
      !sale && sourceField(L.Couriers)),
    h('div', { class: 'card' }, h('b', null, 'الأصناف'), doc.Lines.map(lineView),
      h('div', { class: 'line', id: 'quick' }, h('label', null, 'سطر سريع: الصنف ثم الكمية ثم ' + (sale ? 'السعر' : 'المبلغ')), quick,
        h('div', { class: 'two gap' }, h('button', { onclick: addQuick }, 'إضافة السطر'), h('button', { onclick: () => { addLine({}); render(); } }, 'سطر فارغ'))),
      h('details', { open: !!rawText }, h('summary', { class: 'soft' }, 'لصق نص أو تصحيح ما قُرئ'), text, h('button', { class: 'full gap', onclick: () => useText(text.value) }, 'حوّل النص إلى أصناف'))),
    !sale && h('div', { class: 'card' }, h('b', null, 'مصاريف المشوار (نثريات)'),
      h('div', { class: 'soft' }, 'عربانة، بوابة، بنزين… تُسجَّل مصروفات لا أصنافاً.'),
      (doc.Expenses || []).map(expenseView),
      h('button', { class: 'full gap', onclick: () => { addExpense({ Category: 13, Amount: 0, Description: '' }); render(); } }, 'إضافة مصروف')),
    h('div', { class: 'card' }, h('div', { id: 'totals' }),
      field('الإجمالي المكتوب في الورقة (للمطابقة)', h('input', { class: 'n', inputMode: 'decimal', value: doc.WrittenTotal ? C.plain(doc.WrittenTotal) : '', oninput: bind('WrittenTotal', C.num) })),
      sale && field('تم الدفع؟', h('select', { onchange: e => { if (!doc.Pay) doc.PaidInto = 0; doc.Pay = e.target.value; touch(); render(); } },
        [['', 'لم يُدفع'], ['full', 'دُفع كاملاً'], ['part', 'دُفع جزء منه']].map(([v, t]) => h('option', { value: v, selected: v === (doc.Pay || '') }, t)))),
      sale && doc.Pay === 'part' && field('المبلغ المدفوع', h('input', { class: 'n', inputMode: 'decimal', value: doc.PaidPart ? C.plain(doc.PaidPart) : '', oninput: bind('PaidPart', C.num) })),
      sale && !!doc.Pay && holderField(L.Couriers),
      field('ملاحظة', h('input', { value: doc.Notes, oninput: bind('Notes') }))),
    h('div', { class: 'bar' }, h('div', null, h('button', { class: 'main', onclick: () => history.back() }, 'تم'))));
  refreshTotals();
  window.scrollTo(0, y);
}

function useText(t) {
  const r = C.parseText(t, lists(), doc.Kind);
  if (r.party && !doc.Party) { doc.Party = r.party.NameAr; doc.PartyId = r.party.Id; }
  if (r.number && !doc.Number) doc.Number = r.number;
  if (r.date && !doc.DateSet) doc.Date = r.date;
  if (r.total && !doc.WrittenTotal) doc.WrittenTotal = r.total;
  // قراءة ثانية لا تكرّر: أسطر القراءة السابقة التي لم تُؤكَّد تُستبدل
  doc.Lines = doc.Lines.filter(l => !(l.Review && l.Read));
  const kept = doc.Lines.filter(l => l.Read).map(l => l.Raw);
  for (const l of r.lines) {
    const i = kept.indexOf(l.raw);
    if (i >= 0) { kept.splice(i, 1); continue; } // أكّده المالك من قبل
    const spent = doc.Kind === 'purchase' && C.parseExpense(l.raw, lists().Items);
    if (spent) {
      if (!(doc.Expenses || []).some(x => x.Raw === l.raw)) addExpense(Object.assign(spent, { Raw: l.raw }));
      continue;
    }
    addLine(Object.assign(fromParsed(l, false), { Raw: l.raw, Read: true }));
  }
  rawText = t;
  touch();
  render();
  toast(r.lines.length ? `فُهم من النص ${r.lines.length} سطر. راجع كل سطر واضغط «صحيح».` : 'لم أفهم أي صنف من النص. اكتب الأصناف بالسطر السريع.', 5000);
}
async function remove() {
  if (!confirm('حذف هذه الفاتورة وصورتها من الهاتف؟' + (arrived(doc) || doc.SentAt ? '\nما وصل إلى البرنامج لا يتأثر.' : ''))) return;
  clearTimeout(saveTimer);
  const d = doc;
  doc = null;
  docs = docs.filter(x => x.Id !== d.Id);
  await dropPhotos(d);
  await del('docs', d.Id);
  history.back();
}
/** حذف صور الفاتورة، إلا صورة تستخدمها فاتورة أخرى باقية. */
async function dropPhotos(d) { for (const k of d.PhotoKeys) if (!docs.some(x => x.PhotoKeys.includes(k))) await del('photos', k); }

// ------------------------------------------------------------------ الصور
const loadImage = url => new Promise((ok, no) => { const img = new Image(); img.onload = () => ok(img); img.onerror = () => no(new Error('image')); img.src = url; });
async function shrink(file, max) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = h('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.72);
  } finally { URL.revokeObjectURL(url); }
}
$('#pick-photo').addEventListener('change', async e => {
  const files = [...e.target.files].slice(0, 5), target = doc;
  e.target.value = '';
  for (const f of files) {
    try {
      const u = await shrink(f, 2000), sha = new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()));
      const key = Array.from(sha.slice(0, 12), b => b.toString(16).padStart(2, '0')).join('');
      if (!target || doc !== target || doc.PhotoKeys.includes(key)) continue;
      await put('photos', u, key);
      doc.PhotoKeys.push(key);
      touch();
    } catch (err) { toast('تعذر فتح الصورة. جرّب تصويرها من جديد.'); }
  }
  if (doc) render();
});
function zoom(key, url) {
  history.pushState({ zoom: 1 }, '');
  const drop = async () => {
    if (!confirm('حذف هذه الصورة؟')) return;
    doc.PhotoKeys = doc.PhotoKeys.filter(k => k !== key);
    await flush();
    await dropPhotos({ PhotoKeys: [key] });
    touch();
    history.back();
  };
  const z = h('div', { class: 'zoom' }, h('button', { class: 'close', onclick: () => history.back() }, 'إغلاق'),
    h('img', { src: url, alt: 'صورة الفاتورة', onclick: () => z.classList.toggle('in') }),
    h('div', { class: 'side' }, h('button', { class: 'bad', onclick: drop }, 'حذف الصورة')));
  document.body.append(z);
}

// ------------------------------------------------------------------ قراءة الصورة على الهاتف
const script = src => new Promise((ok, no) => {
  if (self.Tesseract) return ok();
  document.head.append(h('script', { src, onload: ok, onerror: () => no(new Error('load')) }));
});
/** رمادي، وتكبير الصغير، وشدّ التباين حسب الإضاءة حول كل نقطة (ظل اليد والورق المصفر). */
async function prepare(url) {
  const img = await loadImage(url);
  const k = Math.min(2, Math.max(1, 1800 / img.naturalWidth)), w = Math.round(img.naturalWidth * k), ht = Math.round(img.naturalHeight * k);
  const c = h('canvas', { width: w, height: ht }), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, ht);
  const im = g.getImageData(0, 0, w, ht), p = im.data, gray = new Uint8Array(w * ht);
  const B = 32, bw = Math.ceil(w / B), bh = Math.ceil(ht / B), total = new Float64Array(bw * bh), n = new Uint32Array(bw * bh);
  for (let y = 0, j = 0; y < ht; y++) for (let x = 0; x < w; x++, j++) {
    const v = (p[j * 4] * 77 + p[j * 4 + 1] * 150 + p[j * 4 + 2] * 29) >> 8, b = (y / B | 0) * bw + (x / B | 0);
    gray[j] = v; total[b] += v; n[b]++;
  }
  const mean = new Float64Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let s = 0, m = 0;
    for (let yy = Math.max(0, by - 1); yy <= Math.min(bh - 1, by + 1); yy++)
      for (let xx = Math.max(0, bx - 1); xx <= Math.min(bw - 1, bx + 1); xx++) { s += total[yy * bw + xx]; m += n[yy * bw + xx]; }
    mean[by * bw + bx] = Math.max(1, s / m);
  }
  for (let y = 0, j = 0; y < ht; y++) for (let x = 0; x < w; x++, j++) {
    const v = Math.max(0, Math.min(255, (gray[j] / mean[(y / B | 0) * bw + (x / B | 0)] - 0.45) * 480));
    p[j * 4] = p[j * 4 + 1] = p[j * 4 + 2] = v;
  }
  g.putImageData(im, 0, 0);
  const angle = skew(p, w, ht);
  if (angle) {
    const flat = h('canvas', { width: w, height: ht }), f = flat.getContext('2d');
    f.fillStyle = '#fff';
    f.fillRect(0, 0, w, ht);
    f.translate(w / 2, ht / 2);
    f.rotate(-angle * Math.PI / 180);
    f.drawImage(c, -w / 2, -ht / 2);
    g.drawImage(flat, 0, 0);
  }
  const out = g.getImageData(0, 0, w, ht);
  unrule(out.data, w, ht);
  g.putImageData(out, 0, 0);
  return c;
}
/** ميل الورقة بالدرجات (حتى 8): الزاوية التي تصطف عندها السطور، فيكون الفرق بين صف وآخر أكبر ما يكون. */
function skew(p, w, ht) {
  const pts = [], step = 3;
  for (let y = 0; y < ht; y += step) for (let x = 0; x < w; x += step) if (p[(y * w + x) * 4] < 120) pts.push(x - w / 2, y);
  if (pts.length < 400) return 0;
  const score = deg => {
    const t = Math.tan(deg * Math.PI / 180), rows = new Float64Array(Math.ceil(ht * 1.4 / step) + 4), off = ht * 0.2;
    for (let i = 0; i < pts.length; i += 2) { const r = Math.round((pts[i + 1] - pts[i] * t + off) / step); if (r >= 0 && r < rows.length) rows[r]++; }
    let v = 0;
    for (let i = 1; i < rows.length; i++) v += (rows[i] - rows[i - 1]) ** 2;
    return v;
  };
  let best = 0, top = score(0);
  for (let a = -8; a <= 8; a += 0.5) { const v = score(a); if (v > top) { top = v; best = a; } }
  for (let a = best - 0.4; a <= best + 0.41; a += 0.1) { const v = score(a); if (v > top) { top = v; best = a; } }
  return Math.abs(best) < 0.15 ? 0 : best;
}
/** يمسح خطوط الجدول (الطويلة المتصلة أفقياً أو عمودياً): بوجودها تضيع صفوف الأصناف من القراءة. */
function unrule(p, w, ht) {
  const dark = new Uint8Array(w * ht), wipe = new Uint8Array(w * ht);
  for (let j = 0; j < dark.length; j++) dark[j] = p[j * 4] < 170 ? 1 : 0;
  const scan = (outer, inner, at, min) => {
    for (let o = 0; o < outer; o++) {
      let start = -1, gap = 0;
      for (let i = 0; i <= inner; i++) {
        // خط الصورة مائل قليلاً: النقطة تُعدّ متصلة إن كانت جارتها داكنة
        const on = i < inner && (dark[at(o, i)] || (o > 0 && dark[at(o - 1, i)]) || (o < outer - 1 && dark[at(o + 1, i)]));
        if (on) { if (start < 0) start = i; gap = 0; continue; }
        if (start < 0 || (i < inner && ++gap <= 2)) continue;
        if (i - start >= min) for (let k = start; k < i; k++) if (dark[at(o, k)]) wipe[at(o, k)] = 1;
        start = -1; gap = 0;
      }
    }
  };
  scan(ht, w, (y, x) => y * w + x, Math.max(160, w * 0.12));
  scan(w, ht, (x, y) => y * w + x, Math.max(70, w * 0.045));
  for (let j = 0; j < wipe.length; j++) if (wipe[j]) p[j * 4] = p[j * 4 + 1] = p[j * 4 + 2] = 255;
}
let reading = false;
async function readPhotos() {
  if (reading || !doc) return;
  reading = true;
  const id = doc.Id, bar = h('progress', { max: 1, value: 0 }), note = h('div', { class: 'soft' }, 'أجهّز القراءة على الهاتف…');
  $('#ocr').replaceChildren(h('div', { class: 'gap' }, note, bar));
  let worker;
  try {
    await script('ocr/tesseract.min.js');
    const base = new URL('ocr', location.href).href;
    worker = await Tesseract.createWorker(['ara', 'eng'], 1, {
      workerPath: base + '/worker.min.js', corePath: base + '/tesseract-core-simd-lstm.wasm.js', langPath: base, workerBlobURL: false, gzip: true, cacheMethod: 'none',
      logger: m => { if (m.status === 'recognizing text') { note.textContent = 'أقرأ الصورة…'; bar.value = m.progress; } }
    });
    await worker.setParameters({ tessedit_pageseg_mode: '4', preserve_interword_spaces: '1' });
    let text = '';
    for (const k of doc ? doc.PhotoKeys : []) {
      const u = await get('photos', k);
      if (u) text += (await worker.recognize(await prepare(u))).data.text + '\n';
    }
    if (doc && doc.Id === id) useText(text.trim());
  } catch (e) {
    console.error(e);
    toast(navigator.onLine ? 'تعذرت القراءة على هذا الهاتف. اكتب الأصناف بالسطر السريع والصورة أمامك.' : 'ملفات القراءة لم تنزل بعد. افتح التطبيق مرة وأنت متصل بالإنترنت.', 6000);
    if ($('#ocr')) $('#ocr').replaceChildren();
  } finally {
    reading = false;
    if (worker) worker.terminate();
  }
}

// ------------------------------------------------------------------ ملف القوائم
async function loadSetup(bytes) {
  try {
    const id = C.setupId(bytes);
    let s = null;
    // هاتف مجهَّز: التحديث يُفتح بمفتاحه المحفوظ. أول مرة (أو هاتف أُعيد تجهيزه): رمز الربط من البرنامج، مرة واحدة
    if (setup && setup.IdBytes && setup.IdBytes.join() === Array.from(id).join()) { try { s = await C.openSetup(bytes, C.fromB64(setup.Key)); } catch (e) { s = null; } }
    if (!s) {
      const code = prompt('اكتب رمز الربط الذي يظهر في البرنامج عند تجهيز ملف القوائم (12 خانة). يُكتب مرة واحدة على هذا الهاتف:', '');
      if (code == null) return;
      if (C.cleanCode(code).length !== 12) { toast('الرمز 12 خانة. تأكد من كتابته كاملاً.', 5000); return; }
      s = await C.openSetup(bytes, await C.keyOf(id, code));
    }
    if (setup && setup.Key !== s.Key && docs.some(waiting) && !confirm('هذا الملف من برنامج آخر غير الذي تستخدمه. هل تتابع؟')) return;
    if (setup && setup.Key === s.Key && s.CreatedAt < setup.CreatedAt) { toast('هذا الملف أقدم من القوائم الموجودة. لم يتغير شيء.', 5000); return; }
    await put('kv', s, 'setup');
    setup = s;
    home();
    toast(`القوائم جاهزة: ${s.Customers.length} مطعم، ${s.Suppliers.length} مورد، ${s.Items.length} صنف.`, 5000);
  } catch (err) { toast(err.message, 6000); }
}
$('#pick-file').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) loadSetup(new Uint8Array(await f.arrayBuffer()));
});
const pickSetup = () => $('#pick-file').click();

// ------------------------------------------------------------------ الإرسال
async function send(list) {
  atHome = false;
  if (!setup) { toast('افتح ملف القوائم أولاً، فبه يُقفل ملف الإرسال.', 5000); return; }
  const out = [];
  for (const d of list) {
    const ph = [];
    for (const k of d.PhotoKeys) { const u = await get('photos', k); if (u) ph.push(u.split(',')[1]); }
    out.push(C.exportDoc(d, ph));
  }
  const now = new Date().toISOString(), bytes = await C.sealReport(setup, C.report(now, out));
  const name = `VegFlow-phone-${now.slice(0, 19).replace(/[T:]/g, '-')}.vfph`;
  const file = new File([bytes], name, { type: 'application/octet-stream' });
  const mark = async () => {
    for (const d of list) { const x = docs.find(q => q.Id === d.Id); if (x) { x.SentAt = now; await put('docs', x); } }
    home();
    toast('سُجّلت كمُرسلة. إن أرسلتها مرة أخرى فلن تتكرر في البرنامج.', 5000);
  };
  // الآيفون يشترط ضغطة حديثة للمشاركة، والتجهيز قد يطول مع الصور: لذلك زر ثانٍ بعد أن يجهز الملف
  const share = async () => {
    try { await navigator.share({ files: [file] }); await mark(); }
    catch (e) { if (e.name !== 'AbortError') toast('المشاركة غير متاحة. احفظ الملف ثم أرسله.', 5000); }
  };
  const save = () => {
    const a = h('a', { href: URL.createObjectURL(file), download: name });
    document.body.append(a); a.click(); a.remove();
    saved.hidden = false;
  };
  const can = !!(navigator.canShare && navigator.canShare({ files: [file] }));
  const saved = h('button', { class: 'full gap', hidden: true, onclick: mark }, 'حُفظ الملف، سجّلها كمُرسلة');
  show(h('header', null, back(home), h('h1', null, 'إرسال للبرنامج')),
    h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', null, `عدد الفواتير: ${list.length}`), h('span', { class: 'soft num' }, bytes.length > 1048576 ? (bytes.length / 1048576).toFixed(1) + ' MB' : Math.ceil(bytes.length / 1024) + ' KB')),
      list.map(d => h('div', { class: 'row soft' }, h('span', null, `${kindText(d.Kind)} • ${d.Party || 'بلا اسم'}`), h('span', { class: 'num' }, C.fmt(C.grand(d))))),
      h('p', { class: 'soft' }, 'الملف مشفّر ولا يفتحه إلا برنامجك. أرسله إلى جهاز المكتب، ثم افتحه من «فواتير الهاتف» في البرنامج.'),
      can && h('button', { class: 'main full', onclick: share }, 'مشاركة الملف'),
      h('button', { class: 'full gap' + (can ? '' : ' main'), onclick: save }, 'حفظ الملف على الهاتف'), saved));
}

// ------------------------------------------------------------------ الإعدادات
async function ocrReady() {
  try { const c = await caches.open(OCR_CACHE); return (await Promise.all(OCR_FILES.map(f => c.match(f)))).every(Boolean); } catch (e) { return false; }
}
async function fetchOcr() { const c = await caches.open(OCR_CACHE); for (const f of OCR_FILES) if (!await c.match(f)) await c.add(f); }
async function settings() {
  atHome = false;
  const ready = await ocrReady(), old = docs.filter(arrived);
  const download = async e => {
    e.target.disabled = true;
    e.target.textContent = 'جارٍ التنزيل…';
    try { await fetchOcr(); toast('قراءة الصور جاهزة.'); } catch (x) { toast('تعذر التنزيل. تحقق من الإنترنت.'); }
    settings();
  };
  const clean = async () => {
    if (!confirm('حذف الفواتير التي وصلت البرنامج وصورها من الهاتف؟')) return;
    docs = docs.filter(d => !old.includes(d));
    for (const d of old) { await dropPhotos(d); await del('docs', d.Id); }
    settings();
  };
  show(h('header', null, back(home), h('h1', null, 'الإعدادات')),
    h('div', { class: 'card' }, h('b', null, 'ملف القوائم'),
      h('p', { class: 'soft' }, setup ? `من ${setup.Company || 'البرنامج'}، بتاريخ \u2066${setup.CreatedAt.slice(0, 10)}\u2069: ${setup.Customers.length} مطعم، ${setup.Suppliers.length} مورد، ${setup.Items.length} صنف.` : 'لم يُفتح بعد.'),
      h('button', { class: 'main full', onclick: pickSetup }, setup ? 'تحديث القوائم' : 'فتح ملف القوائم')),
    h('div', { class: 'card' }, h('b', null, 'قراءة الصور'),
      h('p', { class: 'soft' }, ready ? 'جاهزة، وتعمل بلا إنترنت. الصورة لا تخرج من الهاتف.' : 'تحتاج تنزيل 9 ميغا مرة واحدة، ثم تعمل بلا إنترنت.'),
      !ready && h('button', { class: 'full', onclick: download }, 'تنزيل الآن'),
      h('p', { class: 'soft' }, 'القراءة تناسب الفاتورة المطبوعة الواضحة، وهي ضعيفة مع خط اليد. راجع كل سطر دائماً.')),
    h('div', { class: 'card' }, h('b', null, 'نسخة التطبيق: ' + VERSION),
      h('p', { class: 'soft' }, 'التحديث لا يمس الفواتير المسجلة. وهو يصل وحده عند فتح التطبيق مع الإنترنت.'),
      h('button', { class: 'full', onclick: updateNow }, 'تحديث التطبيق')),
    old.length > 0 && h('div', { class: 'card' }, h('b', null, 'توفير المساحة'), h('p', { class: 'soft' }, `فواتير وصلت البرنامج: ${old.length}.`),
      h('button', { class: 'full bad', onclick: clean }, 'حذفها من الهاتف')));
}

// ------------------------------------------------------------------ التحديث
// الآيفون يعيد التطبيق المثبّت من الذاكرة بلا فتح جديد، فلا يسأل عن التحديث وحده: نسأل كلما ظهر على الشاشة.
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
  settings();
}
if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller;
  // نسخة جديدة جاهزة: تُفتح فوراً من الشاشة الأولى، وإلا فعند الرجوع إليها حتى لا تنقطع كتابة فاتورة
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had) return; fresh = true; if (atHome) location.reload(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate().catch(() => {}); });
}

// ------------------------------------------------------------------ البداية
(async () => {
  try {
    setup = await get('kv', 'setup') || null;
    docs = await store('docs', 'readonly', o => o.getAll()) || [];
  } catch (e) { toast('تعذر فتح ذاكرة التطبيق. لا تستخدم التصفح الخاص.', 8000); }
  home();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator)
    navigator.serviceWorker.register('sw.js').then(() => setTimeout(() => ocrReady().then(r => r || fetchOcr()).catch(() => {}), 3000)).catch(() => {});
})();
