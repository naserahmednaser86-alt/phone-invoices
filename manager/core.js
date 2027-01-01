// حساب تطبيق المدير بلا واجهة: يجمع ملف البرنامج مع ما سجّله المدير ولم يُستورد بعد، فلا يُحسب شيء مرتين.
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
  // ArrivedAt يُكتب على العملية نفسها أول مرة يظهر رقمها في ملف بيانات (فحص الخبراء 2027-01-01): البرنامج يحفظ آخر 5000 رقم فقط،
  // فلو اعتمد الهاتف على القائمة وحدها لحسب العملية القديمة مرة ثانية بعد خروج رقمها منها. البرنامج لا يحذف رقماً من القائمة أبداً.
  const arrived = (setup, e) => !!e.ArrivedAt || !!(setup && (setup.Imported || []).includes(e.Id));
  /** المتأخرات بعد طرح ما دفعه المطعم ولم يصل شاشة العرض بعد (الأقدم استحقاقاً أولاً)، فلا يُذكَّر مطعم دفع للتو (فحص الخبراء 2027-01-01).
   *  late: [{ CustomerId, Customer, Due, Left }]، paid: { [CustomerId]: مبلغ }. */
  const lateAfter = (late, paid) => {
    const rest = Object.assign({}, paid), out = [];
    for (const i of [...late].sort((a, b) => (a.Due || '').localeCompare(b.Due || ''))) {
      const take = Math.min(rest[i.CustomerId] || 0, i.Left);
      if (take) rest[i.CustomerId] = money(rest[i.CustomerId] - take);
      const left = money(i.Left - take);
      if (left > 0.0005) out.push(Object.assign({}, i, { Left: left }));
    }
    return out;
  };
  /** العمليات التي ظهر رقمها في هذا الملف لأول مرة، وعليها ArrivedAt: تُحفظ هكذا على الهاتف. */
  const settle = (setup, entries) => entries.filter(e => !e.ArrivedAt && (setup.Imported || []).includes(e.Id)).map(e => Object.assign({}, e, { ArrivedAt: setup.CreatedAt }));
  /** أُرسلت قبل أن يُصنع ملف البيانات هذا، ولم تظهر فيه: لم يسجّلها البرنامج (رُفضت أو لم تُستورد بعد). */
  const unrecorded = (setup, e) => !isReading(e) && !!e.SentAt && !arrived(setup, e) && e.UpdatedAt <= e.SentAt && at(e.SentAt) < at(setup.CreatedAt);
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
    // بعد قراءة الرصيد: ما سجّله المدير من حركات البنك بعدها، وصل البرنامج أو لم يصل.
    // «بعدها» بيوم الحركة ثم بوقت تسجيلها أول مرة، لا بآخر تعديل للقراءة (تعديل ملاحظة كان يُسقط حركات قبله).
    const later = e => e.Date > last.Date || (e.Date === last.Date && at(e.CreatedAt) > at(last.CreatedAt));
    const bank = last ? money(last.Amount + bankMoves(ok.filter(later))) : program;
    // الفرق كما يحسبه البرنامج: القراءة مقابل رصيده آخر يوم القراءة، لا رصيده اليوم (فحص الخبراء 2027-01-01).
    // ما لم يصل البرنامج من حركات الهاتف حتى ذلك اليوم يُضاف إليه، لأنه في البنك فعلاً.
    const onDay = last && (setup.BankDays || []).filter(d => d.Date <= last.Date).pop();
    const atReading = !last ? program : onDay && last.Date < setup.CreatedAt.slice(0, 10)
      ? money(onDay.Balance + bankMoves(open.filter(e => e.Date <= last.Date))) : money(program - bankMoves(ok.filter(later)));

    const today_ = { Issued: sum(couriers, c => c.IssuedToday), Spent: money(sum(couriers, c => c.SpentToday) + (directToday ? directToday.Spent : 0)), Left: sum(couriers, c => Math.max(0, c.Left)) }; // من صرف أكثر مما معه لا يُنقص ما مع غيره
    return {
      Couriers: couriers, Customers: customers, Today: today_, Direct: direct,
      Bank: { Now: bank, Program: program, Difference: last ? money(last.Amount - atReading) : 0, Date: last ? last.Date : null },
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

  // ---------------------------------------------------------------- الشاشة الأولى (طلب المالك 2027-01-01: «يفهمها من يفتحها»)
  /** العدد مع معدوده كما يُقال: يوماً واحداً، يومين، 3 أيام، 11 يوماً. */
  function count(n, one, two, few, many) {
    return n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? n + ' ' + few : n + ' ' + many;
  }
  const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);
  /** منذ متى وصلت آخر بيانات من البرنامج، بكلمات. Level: ok حتى نصف ساعة، warn حتى 6 ساعات، bad بعدها. */
  function freshness(at, now) {
    const min = Math.max(0, Math.floor((now - at) / 6e4));
    const ago = min < 2 ? 'الآن' : min < 60 ? 'قبل ' + count(min, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة')
      : min < 1440 ? 'قبل ' + count(Math.floor(min / 60), 'ساعة', 'ساعتين', 'ساعات', 'ساعة') : 'قبل ' + count(Math.floor(min / 1440), 'يوم', 'يومين', 'أيام', 'يوماً');
    return min <= 30 ? { Level: 'ok', Text: 'محدّث ' + ago } : min <= 360 ? { Level: 'warn', Text: 'آخر تحديث ' + ago }
      : { Level: 'bad', Text: 'آخر تحديث ' + ago + '. هل البرنامج مغلق؟' };
  }
  /**
   * جملة المدة وما يحتاج المدير. o = { From, To, Label, Today, Live: { Sales, Paid, Late: [{ Customer, Due, Left }] } | null, Ready, Counted }.
   * الجملة أجزاء: { t } نص و{ n } رقم (يُعرض بتنسيق المبالغ). كل أمر: Level وKey وTitle وSub (أجزاء) وActions [[مفتاح، نص]].
   */
  function brief(s, o) {
    const tasks = [], live = o.Live || null, inSpan = d => d >= o.From && d <= o.To;
    if (o.Ready) tasks.push({ Level: 'warn', Key: 'send', Title: 'ما سجّلته لم يصل البرنامج بعد', Sub: [{ t: count(o.Ready, 'عملية واحدة تنتظر', 'عمليتان تنتظران', 'عمليات تنتظر', 'عملية تنتظر') + ' الإرسال' }], Actions: [['send', 'أرسل الآن']] });
    if (o.Unrecorded) tasks.push({ Level: 'warn', Key: 'unrecorded', Title: 'أرسلتها ولم تظهر في بيانات البرنامج',
      Sub: [{ t: count(o.Unrecorded, 'عملية واحدة أُرسلت', 'عمليتان أُرسلتا', 'عمليات أُرسلت', 'عملية أُرسلت') + ' قبل آخر ملف بيانات ولم تُسجَّل فيه. قد تكون رُفضت، أو لم تُستورد بعد.' }],
      Actions: [['resend', 'أرسلها مرة أخرى'], ['log', 'عرضها']] });
    for (const c of s.Couriers.filter(x => x.Left < 0).sort((a, b) => a.Left - b.Left))
      tasks.push({ Level: 'bad', Key: 'courier', Id: c.Id, Title: c.Name + ' صرف أكثر مما معه', Sub: [{ t: 'ناقص ' }, { n: -c.Left }, { t: '. له عند الشركة هذا المبلغ.' }], Actions: [['transfer', 'حوّلت له'], ['courier', 'التفاصيل']] });
    if (live && live.Late && live.Late.length) {
      const by = new Map();
      for (const i of live.Late) {
        const k = i.Customer || 'مطعم';
        if (!by.has(k)) by.set(k, { Customer: k, Left: 0, N: 0, Days: 0 });
        const r = by.get(k);
        r.Left = money(r.Left + i.Left); r.N++; r.Days = Math.max(r.Days, i.Due ? daysBetween(i.Due, o.Today) : 0);
      }
      const list = [...by.values()].sort((a, b) => b.Left - a.Left);
      for (const r of list.slice(0, 3))
        tasks.push({ Level: 'warn', Key: 'late', Customer: r.Customer, Left: r.Left, Title: r.Customer + (r.Days > 0 ? ' متأخر ' + count(r.Days, 'يوماً واحداً', 'يومين', 'أيام', 'يوماً') : ' تأخر عن موعده'),
          Sub: [{ t: 'عليه ' }, { n: r.Left }, { t: ' من ' + count(r.N, 'فاتورة واحدة', 'فاتورتين', 'فواتير', 'فاتورة') }], Actions: [['remind', 'ذكّره واتساب'], ['invoices', 'فواتيره']] });
      if (list.length > 3) tasks.push({ Level: 'warn', Key: 'more-late', Title: count(list.length - 3, 'مطعم آخر متأخر', 'مطعمان آخران متأخران', 'مطاعم أخرى متأخرة', 'مطعماً آخر متأخراً'), Sub: [], Actions: [['late', 'عرضها']] });
    }
    if (s.Bank.Date && s.Bank.Difference !== 0)
      tasks.push({ Level: 'warn', Key: 'bank', Title: 'رصيد البنك لا يطابق البرنامج', Sub: [{ t: 'الفرق ' }, { n: s.Bank.Difference }, { t: '. قد تكون حركة بنك لم تُسجَّل.' }], Actions: [['bank', 'اكتب الرصيد الآن']] });
    if (o.Counted != null) tasks.push({ Level: 'info', Key: 'count', Title: 'جرد لم تنتهِ منه', Sub: [{ t: 'عُدّ ' + count(o.Counted, 'صنف واحد', 'صنفان', 'أصناف', 'صنفاً') + ' حتى الآن' }], Actions: [['count', 'أكمل الجرد']] });

    const say = [], t = x => say.push({ t: x }), n = x => say.push({ n: x });
    if (live && live.Sales) {
      if (live.Sales.Count) { t('بعتم ' + o.Label + ' '); n(live.Sales.Total); t(' في ' + count(live.Sales.Count, 'فاتورة واحدة', 'فاتورتين', 'فواتير', 'فاتورة')); }
      else t('لا مبيعات ' + o.Label + ' بعد');
      if (live.Paid && live.Paid.Count) { t('، وحصّلتم '); n(live.Paid.Total); }
      t('. ');
    } else {
      const spent = money(sum(s.Couriers, c => sum(c.Days.filter(d => inSpan(d.Date)), d => d.Spent)) + sum((s.Direct || []).filter(d => inSpan(d.Date)), d => d.Spent));
      if (spent) { t('المشتريات ' + o.Label + ' '); n(spent); t('، ومع المندوبين الآن '); n(s.Today.Left); t('. '); }
      else if (s.Today.Left) { t('مع المندوبين الآن '); n(s.Today.Left); t('. '); }
    }
    const k = tasks.filter(x => x.Level !== 'info').length;
    t(k ? count(k, 'هناك أمر واحد يحتاجك.', 'هناك أمران يحتاجانك.', 'أمور تحتاجك.', 'أمراً يحتاجك.').replace(/^(\d+)/, 'هناك $1') : 'كل شيء تمام.');
    return { Say: say, Tasks: tasks, Calm: !k };
  }

  const api = { KINDS, SOURCES, money, fmt, plain, amount, monthOf, isReading, counted, cleanCode, keyOf, setupId, openSetup, sealReport, exportEntry, problems, arrived, waiting, settle, unrecorded, lateAfter, summary, text, count, freshness, brief };
  root.ManagerCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
