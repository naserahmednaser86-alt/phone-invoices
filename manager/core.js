// حساب تطبيق المدير بلا واجهة: يجمع ملف البرنامج مع ما سجّله المدير ولم يُستورد بعد، فلا يُحسب شيء مرتين.
// يعمل في المتصفح وفي Node (للاختبارات). لا اتصال بأي جهة.
(function (root) {
  'use strict';
  const P = root.PhoneCore || require('../core.js');
  const money = n => { const v = Math.round((Math.abs(n || 0) + Number.EPSILON) * 1000) / 1000; return n < 0 ? -v || 0 : v; };
  const fmt = n => money(n).toFixed(3);
  const sum = (list, f) => money(list.reduce((a, x) => a + f(x), 0));
  const KINDS = { transfer: 'تحويل للمندوب', payment: 'دفعة من مطعم', bank: 'رصيد البنك', purchases: 'مشتريات اليوم', month: 'إجمالي مطعم عن شهر', count: 'جرد المخزن' };
  const SOURCES = [[1, 'الخزنة'], [2, 'البنك'], [3, 'مال صاحب الشركة']];
  const isReading = e => e.Kind === 'bank' || e.Kind === 'purchases' || e.Kind === 'month';
  const at = t => Date.parse(t) || 0;
  const monthOf = d => String(d || '').slice(0, 7);
  /** مبلغ يُكتب باليد، وقد يكون سالباً (حساب مكشوف في البنك). */
  const amount = v => { const n = P.num(v); return /^\s*[-−]/.test(String(v)) ? -n : n; };

  // ---------------------------------------------------------------- الملفات (نفس ManagerPackage في البرنامج)
  const SETUP = 3, REPORT = 4, LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const cleanCode = c => [...P.digits(c).toUpperCase()].filter(x => LETTERS.includes(x)).join('');
  async function keyOf(id, code) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(cleanCode(code)), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: id, iterations: 300000 }, base, 256));
  }
  function setupId(data) {
    const h = P.head(data);
    if (h.kind === 1 || h.kind === 5) throw new Error('هذا ملف «فواتير الهاتف». اطلب «ملف بيانات المدير».');
    if (h.kind !== SETUP) throw new Error('هذا ملف مُرسَل إلى البرنامج، لا ملف البيانات القادم منه.');
    return h.id;
  }
  async function openSetup(data, key) {
    setupId(data);
    const s = await P.openFile(data, key);
    if (s.Format !== 1) throw new Error('الملف من نسخة أحدث من البرنامج. حدّث التطبيق أولاً.');
    return s;
  }
  /** أصناف الجرد التي كُتب لها رقم. الفارغ لم يُعدّ، فلا يُرسل ولا يتغير في البرنامج. */
  const counted = e => (e.Lines || []).filter(l => l && l.ItemId && l.Quantity != null && isFinite(l.Quantity));
  const exportEntry = e => e.Kind === 'count' ? {
    Id: e.Id, Kind: 'count', Date: e.Date, Amount: 0, CourierId: null, CustomerId: null, From: 0, Into: 0, Notes: String(e.Notes || '').trim() || null,
    Lines: counted(e).map(l => ({ ItemId: l.ItemId, Quantity: money(l.Quantity) })), By: String(e.By || '').trim() || null, UpdatedAt: e.UpdatedAt
  } : {
    Id: e.Id, Kind: e.Kind, Date: e.Kind === 'month' ? monthOf(e.Date) + '-01' : e.Date, Amount: money(e.Amount),
    CourierId: e.Kind === 'transfer' || e.Kind === 'purchases' || (e.Kind === 'payment' && e.Into === 3) ? e.CourierId || null : null,
    CustomerId: e.Kind === 'payment' || e.Kind === 'month' ? e.CustomerId || null : null,
    From: e.Kind === 'transfer' ? +e.From || 0 : 0, Into: e.Kind === 'payment' ? +e.Into || 0 : 0, Notes: String(e.Notes || '').trim() || null, UpdatedAt: e.UpdatedAt
  };
  const sealReport = (id, key, now, entries) => P.sealFile(REPORT, id, key, { Format: 1, CreatedAt: now, Entries: entries.map(exportEntry) });

  // ---------------------------------------------------------------- العملية: النواقص والحالة
  function problems(e) {
    const p = [];
    if (!/^\d{4}-\d\d(-\d\d)?$/.test(e.Date || '')) p.push(e.Kind === 'month' ? 'اختر الشهر' : 'اكتب التاريخ');
    if (e.Kind === 'count') {
      if (!counted(e).length) p.push('اكتب عدد صنف واحد على الأقل');
      if (counted(e).some(l => l.Quantity < 0)) p.push('الكمية لا تكون سالبة');
      if (!e.Done) p.push('لم تنتهِ من العدّ بعد');
      return p;
    }
    if (e.Kind === 'transfer' && !e.CourierId) p.push('اختر المندوب');
    if (e.Kind === 'transfer' && !+e.From) p.push('اختر من أين حُوّل');
    if ((e.Kind === 'payment' || e.Kind === 'month') && !e.CustomerId) p.push('اختر المطعم');
    if (e.Kind === 'payment' && !+e.Into) p.push('اختر أين وصل المبلغ');
    if (e.Kind === 'payment' && e.Into === 3 && !e.CourierId) p.push('اختر المندوب');
    if (e.Kind === 'purchases' && e.CourierId === undefined) p.push('اختر من اشترى');
    if (e.Kind === 'bank' ? e.Amount == null : !(e.Amount > 0)) p.push('اكتب المبلغ');
    return p;
  }
  /** صارت في البرنامج: أثرها داخل أرصدته، فلا تُحسب هنا ثانية. */
  const arrived = (setup, e) => !!(setup && (setup.Imported || []).includes(e.Id));
  const waiting = (setup, e) => isReading(e) ? !e.SentAt || e.UpdatedAt > e.SentAt : !arrived(setup, e) && (!e.SentAt || e.UpdatedAt > e.SentAt);

  // ---------------------------------------------------------------- الحساب
  /** month: «yyyy-MM»، today: «yyyy-MM-dd». */
  function summary(setup, entries, today, month) {
    const ok = entries.filter(e => !problems(e).length), open = ok.filter(e => !isReading(e) && !arrived(setup, e));
    const moved = open.filter(e => e.Kind === 'transfer'), paid = open.filter(e => e.Kind === 'payment'), buys = ok.filter(e => e.Kind === 'purchases');
    const inMonth = d => monthOf(d) === month;

    /** أيام طرف واحد: المسجّل في البرنامج مع ما كتبه المدير. صرف اليوم = الأكبر منهما، لا مجموعهما. */
    function daysOf(id, program) {
      const days = new Map();
      const day = d => { if (!days.has(d)) days.set(d, { Date: d, Issued: 0, Recorded: 0, Written: 0 }); return days.get(d); };
      for (const x of program || []) { const r = day(x.Date); r.Issued += x.Issued || 0; r.Recorded += x.Spent || 0; }
      if (id) for (const e of moved) if (e.CourierId === id) day(e.Date).Issued += e.Amount;
      // قبل أول يوم في ملف البيانات لا يُعرف ما سُجّل: البرنامج هو المرجع
      for (const e of buys) if ((e.CourierId || null) === id && e.Date >= setup.From) day(e.Date).Written += e.Amount;
      return [...days.values()].map(r => ({ Date: r.Date, Issued: money(r.Issued), Spent: money(Math.max(r.Recorded, r.Written)), Missing: money(Math.max(0, r.Written - r.Recorded)) }))
        .sort((a, b) => b.Date.localeCompare(a.Date));
    }
    const couriers = setup.Couriers.map(c => {
      const days = daysOf(c.Id, c.Days), got = paid.filter(e => e.Into === 3 && e.CourierId === c.Id), now = days.find(d => d.Date === today);
      const left = money(c.Balance + sum(moved.filter(e => e.CourierId === c.Id), e => e.Amount) + sum(got, e => e.Amount) - sum(days, d => d.Missing));
      return {
        Id: c.Id, Name: c.Name, Left: left, FromCustomers: money(Math.max(0, Math.min(left, c.FromCustomers + sum(got, e => e.Amount)))), Days: days, Missing: sum(days, d => d.Missing),
        IssuedToday: now ? now.Issued : 0, SpentToday: now ? now.Spent : 0, IssuedMonth: sum(days.filter(d => inMonth(d.Date)), d => d.Issued), SpentMonth: sum(days.filter(d => inMonth(d.Date)), d => d.Spent)
      };
    });
    const direct = daysOf(null, setup.Direct), directToday = direct.find(d => d.Date === today);

    const customers = setup.Customers.map(c => {
      const months = new Map((c.Months || []).map(m => [m.Month, { Month: m.Month, Program: m.Total, Total: m.Total, Paid: m.Paid, Written: null }]));
      // ما كتبه المدير للشهر: الأحدث. يُحسب به إلى أن يصل ملف بيانات أحدث منه
      for (const e of ok.filter(x => x.Kind === 'month' && x.CustomerId === c.Id).sort((a, b) => a.UpdatedAt.localeCompare(b.UpdatedAt))) {
        const k = monthOf(e.Date);
        if (!months.has(k)) months.set(k, { Month: k, Program: 0, Total: 0, Paid: 0, Written: null });
        const m = months.get(k);
        m.Written = e.Amount;
        m.Total = at(e.UpdatedAt) > at(setup.CreatedAt) ? e.Amount : m.Program;
      }
      const list = [...months.values()].sort((a, b) => a.Month.localeCompare(b.Month));
      const mine = paid.filter(e => e.CustomerId === c.Id), extra = sum(mine, e => e.Amount);
      let rest = extra; // الأقدم أولاً، كما يوزّعها البرنامج
      for (const m of list) { const take = Math.min(rest, Math.max(0, money(m.Total - m.Paid))); m.Paid = money(m.Paid + take); rest = money(rest - take); }
      for (const m of list) m.Left = money(Math.max(0, m.Total - m.Paid));
      const now = list.find(m => m.Month === month) || { Month: month, Program: 0, Total: 0, Paid: 0, Left: 0, Written: null };
      return { Id: c.Id, Name: c.Name, Balance: money(c.Balance + sum(list, m => m.Total - m.Program) - extra), Months: list.reverse(), Now: now };
    });

    const last = ok.filter(e => e.Kind === 'bank').sort((a, b) => a.Date.localeCompare(b.Date) || a.UpdatedAt.localeCompare(b.UpdatedAt)).pop() || null;
    const bankMoves = list => sum(list, e => e.Kind === 'transfer' && e.From === 2 ? -e.Amount : e.Kind === 'payment' && e.Into === 2 ? e.Amount : 0);
    const program = money(setup.BankBalance + bankMoves(open));
    // بعد قراءة الرصيد: ما سجّله المدير من حركات البنك بعدها، وصل البرنامج أو لم يصل
    const bank = last ? money(last.Amount + bankMoves(ok.filter(e => e.CreatedAt > last.UpdatedAt && e.Date >= last.Date))) : program;

    const today_ = { Issued: sum(couriers, c => c.IssuedToday), Spent: money(sum(couriers, c => c.SpentToday) + (directToday ? directToday.Spent : 0)), Left: sum(couriers, c => Math.max(0, c.Left)) }; // من صرف أكثر مما معه لا يُنقص ما مع غيره
    return {
      Couriers: couriers, Customers: customers, Today: today_, Direct: direct,
      Bank: { Now: bank, Program: program, Difference: money(bank - program), Date: last ? last.Date : null },
      Month: {
        Key: month, Total: sum(customers, c => c.Now.Total), Paid: sum(customers, c => c.Now.Paid), Left: sum(customers, c => c.Now.Left),
        Issued: sum(couriers, c => c.IssuedMonth), Spent: money(sum(couriers, c => c.SpentMonth) + sum(direct.filter(d => inMonth(d.Date)), d => d.Spent)),
        Known: month + '-01' >= setup.From // الأيام الأقدم ليست في الملف: لا يُعرض لها مجموع ناقص
      },
      Debt: sum(customers, c => Math.max(0, c.Balance))
    };
  }

  /** ملخص نصي للواتساب. */
  function text(setup, s, today) {
    const L = [], line = (...x) => L.push(x.join(''));
    line('*ملخص المدير* ', setup.Company || ''); line('التاريخ: ', today); L.push('');
    line('*البنك:* ', fmt(s.Bank.Now), s.Bank.Date ? ` (كُتب ${s.Bank.Date})` : ' (من البرنامج)');
    if (s.Bank.Difference) line('الفرق عن البرنامج: ', fmt(s.Bank.Difference));
    L.push(''); line('*اليوم*'); line('حُوّل للمندوب: ', fmt(s.Today.Issued)); line('المشتريات: ', fmt(s.Today.Spent));
    for (const c of s.Couriers.filter(c => c.Left || c.IssuedToday || c.SpentToday)) line(c.Left < 0 ? 'صرف من عنده ' : 'المتبقي مع ', c.Name, ': ', fmt(Math.abs(c.Left)));
    L.push(''); line('*المطاعم عن شهر ', s.Month.Key, '*'); line('الإجمالي: ', fmt(s.Month.Total)); line('المدفوع: ', fmt(s.Month.Paid)); line('المتبقي: ', fmt(s.Month.Left));
    for (const c of s.Customers.filter(c => c.Now.Total)) line('• ', c.Name, ': ', fmt(c.Now.Total), '، دفع ', fmt(c.Now.Paid), '، باقٍ ', fmt(c.Now.Left));
    L.push(''); line('كل ما على المطاعم من كل الشهور: ', fmt(s.Debt));
    return L.join('\n');
  }

  const api = { KINDS, SOURCES, money, fmt, amount, monthOf, isReading, counted, cleanCode, keyOf, setupId, openSetup, sealReport, exportEntry, problems, arrived, waiting, summary, text };
  root.ManagerCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
