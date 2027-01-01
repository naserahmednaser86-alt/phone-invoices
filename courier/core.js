// حساب «عهدة المندوب» بلا واجهة: العُهدة والمشتريات والآجل، وكشف اليوم والأسبوع والشهر.
// يعمل في المتصفح وفي Node (للاختبارات). لا اتصال بأي جهة.
(function (root) {
  'use strict';
  const P = root.PhoneCore || require('../core.js');
  const money = n => { const v = Math.round((Math.abs(n || 0) + Number.EPSILON) * 1000) / 1000; return n < 0 ? -v || 0 : v; };
  // كما يكتبها البرنامج (Money.Format: #,##0.000). للعرض فقط؛ حقول الإدخال تأخذ plain بلا فاصل (الفاصلة تُقرأ فاصلة عشرية).
  const group = s => s.replace(/^(-?)(\d+)/, (x, sg, d) => sg + d.replace(/\B(?=(\d{3})+(?!\d))/g, ','));
  const plain = n => money(n).toFixed(3);
  const fmt = n => group(plain(n));
  const sum = (list, f) => money(list.reduce((a, x) => a + f(x), 0));
  const KINDS = { in: 'استلمت عهدة', buy: 'اشتريت', pay: 'سداد آجل', cost: 'نثريات', back: 'رجّعت للمكتب' };
  const MARKET = 'الشبرة';
  const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

  // ---------------------------------------------------------------- العملية
  const full = l => !!String(l.Item || '').trim() && l.Qty > 0 && l.Price > 0;
  const empty = l => !String(l.Item || '').trim() && !l.Qty && !l.Price;
  const lineTotal = l => money((l.Qty || 0) * (l.Price || 0));
  const linesTotal = e => sum(e.Lines || [], lineTotal);
  /** ما خرج من العُهدة في الشراء: كله، أو صفر للآجل، أو المدفوع منه. */
  const paidOf = e => e.Kind !== 'buy' ? 0 : e.Terms === 'credit' ? 0 : e.Terms === 'part' ? money(e.Paid) : money(e.Amount);
  const creditOf = e => e.Kind === 'buy' ? money(e.Amount - paidOf(e)) : 0;
  const partyKey = e => P.norm(e.Party);
  const partyText = e => [e.Market ? MARKET : '', String(e.Party || '').trim()].filter(Boolean).join(' - ');
  /** أثر العملية على ما مع المندوب. */
  const effect = e => e.Kind === 'in' ? money(e.Amount) : e.Kind === 'buy' ? -paidOf(e) : -money(e.Amount);

  /** entries: بقية العمليات، لمعرفة المتبقي عند السداد. */
  function problems(e, entries) {
    const p = [];
    if (!KINDS[e.Kind]) p.push('نوع غير معروف');
    if (!/^\d{4}-\d\d-\d\d$/.test(e.Date || '') || isNaN(Date.parse(e.Date))) p.push('اكتب التاريخ');
    if (e.Kind === 'buy') {
      if (!e.Market && !partyKey(e)) p.push('اكتب اسم المورد');
      if ((e.Lines || []).some(l => !full(l) && !empty(l))) p.push('أكمل الصنف والعدد والسعر، أو احذف السطر الناقص');
    }
    if (!(e.Amount > 0)) p.push('اكتب المبلغ');
    if (e.Kind === 'buy' && e.Amount > 0) {
      if (!['cash', 'credit', 'part'].includes(e.Terms)) p.push('اختر: دفعت أم آجل');
      if (e.Terms === 'part' && !(e.Paid > 0 && e.Paid < e.Amount)) p.push('اكتب المدفوع: أكثر من صفر وأقل من الإجمالي');
      if (e.Market && creditOf(e) > 0 && !partyKey(e)) p.push('اكتب اسم البائع في الشبرة ليُعرف لمن الآجل');
    }
    if (e.Kind === 'pay') {
      if (!partyKey(e)) p.push('اختر لمن سددت');
      else if (entries && e.Amount > 0) {
        const left = owedTo(entries.filter(x => x.Id !== e.Id), partyKey(e));
        if (money(e.Amount - left) > 0) p.push(`المتبقي له ${fmt(Math.max(0, left))} فقط`);
      }
    }
    if (e.Kind === 'cost' && !String(e.Notes || '').trim()) p.push('اكتب على ماذا صُرفت');
    return p;
  }

  // ---------------------------------------------------------------- الآجل
  const owedTo = (entries, key) => sum(entries.filter(e => partyKey(e) === key), e => e.Kind === 'pay' ? -e.Amount : creditOf(e));
  const order = (a, b) => a.Date.localeCompare(b.Date) || String(a.CreatedAt).localeCompare(String(b.CreatedAt));

  /** كل من له آجل حتى تاريخ: المتبقي، وفواتيره التي لم تُسدَّد. السداد يُحسب على الأقدم أولاً. */
  function debts(entries, upTo) {
    const map = new Map();
    for (const e of entries.filter(x => !upTo || x.Date <= upTo).sort(order)) {
      const key = partyKey(e);
      if (!key || (e.Kind !== 'pay' && !creditOf(e))) continue;
      if (!map.has(key)) map.set(key, { Key: key, Party: String(e.Party).trim(), Name: partyText(e), Credit: 0, Paid: 0, Open: [] });
      const d = map.get(key);
      if (e.Kind === 'pay') d.Paid = money(d.Paid + e.Amount);
      else { d.Credit = money(d.Credit + creditOf(e)); d.Name = partyText(e); d.Open.push({ Id: e.Id, Date: e.Date, Credit: creditOf(e), Left: creditOf(e) }); }
    }
    for (const d of map.values()) {
      let rest = d.Paid;
      for (const o of d.Open) { const take = Math.min(rest, o.Left); o.Left = money(o.Left - take); rest = money(rest - take); }
      d.Open = d.Open.filter(o => o.Left > 0);
      d.Left = money(d.Credit - d.Paid);
    }
    return [...map.values()].sort((a, b) => b.Left - a.Left || a.Name.localeCompare(b.Name, 'ar'));
  }

  // ---------------------------------------------------------------- الفترات (الأسبوع من الأحد إلى السبت، كما في البرنامج)
  const utc = d => new Date(d + 'T00:00:00Z'), iso = d => d.toISOString().slice(0, 10);
  const addDays = (d, n) => { const x = utc(d); x.setUTCDate(x.getUTCDate() + n); return iso(x); };
  const dayName = d => DAYS[utc(d).getUTCDay()];
  function period(type, date) {
    if (type === 'day') return { Type: type, From: date, To: date };
    if (type === 'week') { const from = addDays(date, -utc(date).getUTCDay()); return { Type: type, From: from, To: addDays(from, 6) }; }
    const from = date.slice(0, 7) + '-01', next = addDays(from, 31).slice(0, 7) + '-01';
    return { Type: 'month', From: from, To: addDays(next, -1) };
  }
  const shift = (p, n) => p.Type === 'month' ? period('month', n > 0 ? addDays(p.To, 1) : addDays(p.From, -1)) : period(p.Type, addDays(p.From, n * (p.Type === 'week' ? 7 : 1)));

  const balance = (entries, upTo) => sum(entries.filter(e => !upTo || e.Date <= upTo), effect);

  /** كشف فترة: ما كان معه قبلها، وما استلم وصرف فيها، وما بقي، والآجل. */
  function report(entries, p) {
    const inside = entries.filter(e => e.Date >= p.From && e.Date <= p.To).sort(order), of = k => inside.filter(e => e.Kind === k), buys = of('buy');
    const days = new Map();
    for (const e of inside) {
      if (!days.has(e.Date)) days.set(e.Date, { Date: e.Date, In: 0, Bought: 0, Credit: 0, Out: 0 });
      const d = days.get(e.Date);
      if (e.Kind === 'in') d.In = money(d.In + e.Amount); else d.Out = money(d.Out - effect(e));
      if (e.Kind === 'buy') { d.Bought = money(d.Bought + e.Amount); d.Credit = money(d.Credit + creditOf(e)); }
    }
    const list = debts(entries, p.To);
    return {
      Period: p, Entries: inside, Opening: balance(entries, addDays(p.From, -1)), Received: sum(of('in'), e => e.Amount),
      Bought: sum(buys, e => e.Amount), BoughtMarket: sum(buys.filter(e => e.Market), e => e.Amount), BoughtSuppliers: sum(buys.filter(e => !e.Market), e => e.Amount),
      Cash: sum(buys, paidOf), Credit: sum(buys, creditOf), Settled: sum(of('pay'), e => e.Amount), Costs: sum(of('cost'), e => e.Amount), Returned: sum(of('back'), e => e.Amount),
      Left: balance(entries, p.To), Debts: list.filter(d => d.Left > 0), Owed: sum(list, d => Math.max(0, d.Left)), Days: [...days.values()]
    };
  }

  const title = p => p.Type === 'day' ? `${dayName(p.From)} ${p.From}` : p.Type === 'week' ? `من ${p.From} إلى ${p.To}` : `شهر ${p.From.slice(0, 7)}`;
  const describe = e => e.Kind === 'buy' ? [partyText(e), e.Terms === 'credit' ? 'آجل' : e.Terms === 'part' ? `دفعت ${fmt(e.Paid)} والباقي آجل` : 'مدفوع'].join('، ')
    : [String(e.Party || '').trim(), String(e.Notes || '').trim()].filter(Boolean).join('، ');

  /** كشف نصي للواتساب. */
  function text(r, name) {
    const L = [], p = r.Period, line = (a, b) => L.push(`${a}: ${fmt(b)}`);
    L.push(`*${{ day: 'حساب يومي', week: 'حساب أسبوعي', month: 'حساب شهري' }[p.Type]}*${name ? ' — ' + name : ''}`, title(p), '');
    line('كان معي', r.Opening); line('استلمت عهدة', r.Received);
    line('دفعت للمشتريات', r.Cash);
    if (r.Settled) line('سددت آجل', r.Settled);
    if (r.Costs) line('نثريات', r.Costs);
    if (r.Returned) line('رجّعت للمكتب', r.Returned);
    L.push(`*${r.Left < 0 ? 'دفعت من جيبي' : 'الباقي معي'}: ${fmt(Math.abs(r.Left))}*`, '');
    line('إجمالي المشتريات', r.Bought); line('منها آجل', r.Credit);
    if (p.Type === 'day') for (const e of r.Entries.filter(x => x.Kind === 'buy' || x.Kind === 'cost')) {
      L.push(`• ${e.Kind === 'cost' ? 'نثريات، ' : ''}${describe(e)}: ${fmt(e.Amount)}`);
      for (const l of (e.Lines || []).filter(full)) L.push(`   ${l.Item.trim()} ${money(l.Qty)} ${l.Unit || ''} × ${fmt(l.Price)} = ${fmt(lineTotal(l))}`);
    } else for (const d of r.Days) L.push(`• ${dayName(d.Date)} ${d.Date}: استلمت ${fmt(d.In)}، اشتريت ${fmt(d.Bought)}${d.Credit ? ` (آجل ${fmt(d.Credit)})` : ''}`);
    if (r.Debts.length) { L.push('', `*آجل لم يُسدَّد: ${fmt(r.Owed)}*`); for (const d of r.Debts) L.push(`• ${d.Name}: ${fmt(d.Left)}`); }
    return L.join('\n');
  }

  // ---------------------------------------------------------------- نسخة احتياطية
  const backup = (entries, name, now) => JSON.stringify({ App: 'vegflow-courier', Format: 1, CreatedAt: now, Name: name || '', Entries: entries });
  function readBackup(raw) {
    let b;
    try { b = JSON.parse(raw); } catch (x) { throw new Error('هذا ليس ملف نسخة احتياطية من هذا التطبيق.'); }
    if (!b || b.App !== 'vegflow-courier' || !Array.isArray(b.Entries)) throw new Error('هذا ليس ملف نسخة احتياطية من هذا التطبيق.');
    if (b.Format !== 1) throw new Error('الملف من نسخة أحدث. حدّث التطبيق أولاً.');
    if (b.Entries.some(e => !e || typeof e.Id !== 'string' || problems(e).length)) throw new Error('الملف ناقص أو تالف. لم يتغير شيء.');
    return b;
  }
  /** يضيف ما ليس موجوداً، والأحدث تعديلاً هو الباقي. لا يحذف شيئاً. */
  function merge(mine, theirs) {
    const map = new Map(mine.map(e => [e.Id, e]));
    for (const e of theirs) { const old = map.get(e.Id); if (!old || String(e.UpdatedAt) > String(old.UpdatedAt)) map.set(e.Id, e); }
    return [...map.values()];
  }

  const api = { KINDS, MARKET, money, fmt, plain, full, empty, lineTotal, linesTotal, paidOf, creditOf, partyKey, partyText, effect, problems, owedTo, debts, addDays, dayName, period, shift, balance, report, title, describe, text, backup, readBackup, merge };
  root.CourierCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
