// عقل تطبيق الهاتف بلا واجهة: توحيد النص العربي، فهم سطور الفاتورة، كشف التكرار، وملفا التبادل مع البرنامج.
// يعمل في المتصفح وفي Node (للاختبارات). لا اتصال بأي جهة.
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- النص والأرقام (مطابق لـ ArabicText.Normalize)
  function digits(s) {
    return String(s == null ? '' : s)
      .replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660))
      .replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x6F0));
  }
  // الدينار ثلاث خانات: «0,450» و«30,000» فاصلة عشرية، إلا إن تبعتها نقطة («1,250.500»)
  function decimals(s) {
    return digits(s).replace(/٫/g, '.').replace(/٬/g, ',')
      .replace(/(\d),(?=\d{3}(?:,\d{3})*\.\d)/g, '$1')
      .replace(/(\d),(\d)/g, '$1.$2');
  }
  const FOLD = { 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ة': 'ه', 'ى': 'ي', 'ؤ': 'و', 'ئ': 'ي', 'ء': '', 'گ': 'ك', 'ک': 'ك', 'ی': 'ي' };
  function norm(text) {
    return decimals(text).toLowerCase()
      .replace(/[ً-ْٰـ\u200e\u200f\u202a-\u202e]/g, '')
      .replace(/[أإآٱةىؤئءگکی]/g, c => FOLD[c])
      .replace(/[\s\-_/,،()|:;؛=*\[\]{}]+/g, ' ')
      .replace(/[^\p{L}\p{N}. ]/gu, '')
      .replace(/\s+/g, ' ').trim();
  }
  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    const s = decimals(v).replace(/[^\d.]/g, '');
    const n = parseFloat(s);
    return isFinite(n) ? n : 0;
  }
  const money = n => Math.round((n + Number.EPSILON) * 1000) / 1000;
  // كما يكتبها البرنامج (Money.Format: #,##0.000). للعرض فقط؛ حقول الإدخال تأخذ plain بلا فاصل (الفاصلة تُقرأ فاصلة عشرية).
  const group = s => s.replace(/^(-?)(\d+)/, (x, sg, d) => sg + d.replace(/\B(?=(\d{3})+(?!\d))/g, ','));
  const plain = n => money(n || 0).toFixed(3);
  const fmt = n => group(plain(n));
  const qtyText = n => String(money(n || 0));

  function distance(a, b) {
    let p = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const c = [i];
      for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      p = c;
    }
    return p[b.length];
  }

  // ---------------------------------------------------------------- مطابقة الأسماء
  /** يعيد { hit, sure, options }: hit واحد فقط إن اتضح، وإلا القائمة للاختيار. لا تخمين صامت: sure=false يُراجَع. */
  function match(name, list, names) {
    const n = norm(name);
    if (!n) return { hit: null, sure: false, options: [] };
    const keys = [];
    for (const x of list) for (const k of names(x)) { const v = norm(k); if (v) keys.push({ x, k: v }); }
    const uniq = a => [...new Set(a.map(o => o.x))];
    const exact = uniq(keys.filter(o => o.k === n));
    if (exact.length === 1) return { hit: exact[0], sure: true, options: exact };
    const glued = uniq(keys.filter(o => o.k.replace(/ /g, '') === n.replace(/ /g, '')));
    if (glued.length === 1) return { hit: glued[0], sure: true, options: glued };
    const inside = keys.filter(o => (' ' + n + ' ').includes(' ' + o.k + ' ')).sort((a, b) => b.k.length - a.k.length);
    if (inside.length) {
      const top = uniq(inside.filter(o => o.k.length === inside[0].k.length));
      if (top.length === 1) return { hit: top[0], sure: true, options: uniq(inside) };
    }
    const part = n.length >= 2 ? uniq(keys.filter(o => o.k.includes(n))) : [];
    if (part.length === 1) return { hit: part[0], sure: true, options: part };
    if (part.length > 1) return { hit: null, sure: false, options: part.slice(0, 8) };
    const near = keys.map(o => ({ x: o.x, d: distance(n, o.k), max: Math.max(1, Math.floor(Math.max(n.length, o.k.length) / 4)) }))
      .filter(o => n.length >= 4 && o.d <= o.max).sort((a, b) => a.d - b.d);
    if (near.length) {
      const best = [...new Set(near.filter(o => o.d === near[0].d).map(o => o.x))];
      return { hit: best.length === 1 ? best[0] : null, sure: false, options: [...new Set(near.map(o => o.x))].slice(0, 8) };
    }
    return { hit: null, sure: false, options: [] };
  }
  const itemNames = i => [i.NameAr, i.NameEn];
  const partyNames = p => [p.NameAr, p.NameEn, String(p.NameAr || '').replace(/^مطعم\s+/, '')];
  const matchItem = (name, items) => match(name, items, itemNames);
  const matchParty = (name, parties) => match(name, parties, partyNames);

  // ---------------------------------------------------------------- فهم السطر
  const FILLERS = new Set(['سجل', 'اشتريت', 'اشتري', 'شراء', 'اضف', 'سعرهم', 'سعرها', 'سعره', 'بسعر', 'السعر', 'الاجمالي', 'المجموع', 'دينار', 'دينارا', 'دنانير',
    'د.ك', 'دك', 'د.ك.', 'فلس', 'ب', 'و', 'x', '×', 'kd', 'kwd', 'k.d', 'k.d.', '.']);
  const PER_UNIT = new Set(['الكيلو', 'للكيلو', 'بالكيلو', 'الوحده', 'للوحده', 'الحبه', 'للحبه', 'بالحبه', 'الكرتون', 'للكرتون', 'الكيس', 'للكيس', 'الصندوق', 'للصندوق', 'الواحد', 'للواحد', 'الواحده']);
  const UNITS = { 'كيلو': 'كيلو', 'كغ': 'كيلو', 'كجم': 'كيلو', 'كج': 'كيلو', 'kg': 'كيلو', 'kgs': 'كيلو', 'حبه': 'حبة', 'حبات': 'حبة', 'pcs': 'حبة', 'pc': 'حبة', 'ربطه': 'ربطة', 'ربطات': 'ربطة',
    'كرتون': 'كرتون', 'ctn': 'كرتون', 'box': 'كرتون', 'كيس': 'كيس', 'bag': 'كيس', 'صندوق': 'صندوق' };
  const isNum = w => /^\d+(\.\d+)?$/.test(w);
  const close = (a, b) => Math.abs(a - b) <= Math.max(0.0055, b * 0.003);

  /** (كمية، سعر، إجمالي) من أرقام السطر إن حققت كمية × سعر = إجمالي. */
  function triple(ns) {
    for (let t = ns.length - 1; t >= 0; t--)
      for (let i = 0; i < ns.length; i++)
        for (let j = i + 1; j < ns.length; j++) {
          if (i === t || j === t || !(ns[t] > 0) || !close(ns[i] * ns[j], ns[t])) continue;
          const first = !(t < i && t < j); // الإجمالي أولاً = السطر مقلوب الاتجاه
          return { q: first ? ns[i] : ns[j], p: first ? ns[j] : ns[i], t: ns[t] };
        }
    return null;
  }

  /** serial: رقم السطر المتوقع في ورقة مقروءة (غائب لما يكتبه المالك بنفسه). */
  function parseLine(text, items, kind, serial) {
    // رقمان التصقا في القراءة: «0.60048.000» ← 0.600 و48.000 (الدينار ثلاث خانات)
    let words = norm(text).replace(/(\d\.\d{3})(?=\d+\.\d{3})/g, '$1 ').replace(/(\d)([^\d\s.])/g, '$1 $2').replace(/([^\d\s.])(\d)/g, '$1 $2').split(' ').filter(Boolean);
    let at = words.map((w, i) => isNum(w) ? i : -1).filter(i => i >= 0);
    // رقم تسلسلي في أول السطر: «1 بصل 50 0.300 15»
    if (at.length >= 3 && at[0] === 0 && /^\d{1,2}$/.test(words[0]) && at[1] > 1 && !UNITS[words[1]]) {
      const rest = at.slice(1).map(i => +words[i]);
      if (rest.length >= 3 || +words[0] === serial || !triple(at.map(i => +words[i]))) { words = words.slice(1); at = words.map((w, i) => isNum(w) ? i : -1).filter(i => i >= 0); }
    }
    else if (serial && at.length === 2 && at[0] === 0 && +words[0] === serial && at[1] > 1) { words = words.slice(1); at = [at[1] - 1]; }
    const ns = at.map(i => +words[i]);
    const unitWord = words.find(w => UNITS[w]);
    const name = words.filter(w => !isNum(w) && !FILLERS.has(w) && !PER_UNIT.has(w) && !UNITS[w]).join(' ');
    const m = matchItem(name, items);
    const r = { name, item: m.hit, options: m.options, sure: m.sure, unit: unitWord ? UNITS[unitWord] : '', quantity: 0, price: 0, total: 0, count: ns.length };
    const t = triple(ns);
    if (t) { r.quantity = t.q; r.price = t.p; r.total = t.t; r.checked = true; }
    else if (serial && ns.length === 1 && /\.\d{3}$/.test(words[at[0]])) r.price = ns[0]; // بقي السعر وحده: الكمية تُكتب باليد
    else if (serial && ns.length === 2 && at.every(i => /\.\d{3}$/.test(words[i])) && ns[1] > ns[0] && ns[0] > 0 && close(Math.round(ns[1] / ns[0] * 2) / 2 * ns[0], ns[1])) {
      // ضاعت الكمية من القراءة وبقي السعر والإجمالي
      r.price = ns[0]; r.total = ns[1]; r.quantity = Math.round(ns[1] / ns[0] * 2) / 2;
    }
    else if (ns.length) {
      r.quantity = ns[0];
      if (ns.length > 1) {
        const around = words.slice(at[0] + 1, Math.min(words.length, at[1] + 3));
        const perUnit = around.some(w => PER_UNIT.has(w)) || (kind === 'sale' && !around.some(w => w === 'الاجمالي' || w === 'المجموع'));
        if (perUnit) { r.price = ns[1]; r.total = money(r.quantity * r.price); }
        else { r.total = ns[1]; r.price = r.quantity > 0 ? Math.round(r.total / r.quantity * 1e6) / 1e6 : 0; }
      }
    }
    return r;
  }

  // ---------------------------------------------------------------- فهم نص كامل (صورة مقروءة أو نص ملصوق)
  function parseDate(text) {
    const s = digits(text);
    let m = s.match(/\b(20\d\d)\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})\b/), y, mo, d;
    if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
    else {
      m = s.match(/\b(\d{1,2})\s*[-/]\s*(\d{1,2})\s*[-/]\s*(20\d\d|\d\d)\b/);
      if (!m) return null;
      [d, mo, y] = [+m[1], +m[2], +m[3]];
      if (y < 100) y += 2000;
    }
    const t = new Date(Date.UTC(y, mo - 1, d));
    if (t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
    return t.toISOString().slice(0, 10);
  }

  function parseText(text, lists, kind) {
    const items = lists.Items || [], parties = (kind === 'sale' ? lists.Customers : lists.Suppliers) || [];
    const out = { date: null, number: '', party: null, total: 0, lines: [] };
    for (const raw of String(text || '').split(/\r?\n/)) {
      const n = norm(raw);
      if (n.replace(/[^\p{L}\p{N}]/gu, '').length < 2) continue;
      const date = parseDate(raw);
      if (date) out.date = out.date || date;
      const inv = digits(raw).match(/(?:رقم(?:\s+الفاتورة)?|فاتورة|inv(?:oice)?|no)\s*[.:#]*\s*(?:no|رقم)?\s*[.:#]*\s*([A-Za-z]{0,3}-?\d{2,10})\b/i);
      if (!date && inv && !out.number) { out.number = inv[1]; continue; }
      if (date) continue;
      const nums = n.split(' ').filter(isNum).map(Number);
      if (/(^| )(الاجمالي|اجمالي|المجموع|مجموع|الصافي|total|المطلوب)( |$)/.test(n)) { if (nums.length) out.total = Math.max(out.total, nums[nums.length - 1]); continue; }
      if (n.split(' ').some(w => /^\d{7,}$/.test(w))) continue; // هاتف أو سجل تجاري
      if (!out.party && nums.length === 0) {
        const p = matchParty(n, parties);
        if (p.hit && p.sure) { out.party = p.hit; continue; }
      }
      const l = parseLine(raw, items, kind, out.lines.length + 1);
      if (l.name.replace(/[^\p{L}]/gu, '').length < 2) continue;
      if (nums.length >= 1 && (l.item || l.options.length || nums.length >= 2 || (kind === 'purchase' && expenseKind(raw)))) out.lines.push(Object.assign(l, { raw: raw.trim() }));
    }
    return out;
  }

  // ---------------------------------------------------------------- مصاريف مشوار الشراء: مصروفات لا أصناف
  /** [رقم النوع في البرنامج (ExpenseCategory)، الاسم، أول كلمة تدل عليه]. الكلمات نفسها في PhoneImportService. */
  const EXPENSES = [
    [13, 'عربانة نقل', ['عربانه', 'عربيه', 'حمال', 'حماله', 'شيال', 'تحميل']],
    [14, 'رسوم البوابة', ['بوابه', 'باب', 'تذكره', 'رسوم']],
    [18, 'مواقف (باركن)', ['باركن', 'باركنج', 'باركينج', 'مواقف', 'موقف']],
    [1, 'بنزين', ['بنزين', 'بانزين', 'ديزل', 'وقود']],
    [4, 'طوارئ الطريق (بنشر / تاير)', ['بنشر', 'تاير', 'ونش', 'سطحه']],
    [15, 'مستلزمات المخزن', ['اكياس', 'مستلزمات', 'سكين', 'سكاكين', 'كراتين']],
    [10, 'نثريات', ['نثريات', 'نثريه', 'مصاريف', 'مصروف', 'مصروفات']]
  ];
  function expenseKind(text) {
    const first = norm(text).split(' ').find(w => w && !FILLERS.has(w) && !isNum(w)) || '';
    const bare = first.startsWith('ال') && first.length > 4 ? first.slice(2) : first;
    const hit = EXPENSES.find(e => e[2].includes(first) || e[2].includes(bare));
    return hit ? hit[0] : null;
  }
  /** «عربانة 1.500» في فاتورة شراء ← مصروف. اسم صنف موجود في القوائم يبقى صنفاً. */
  function parseExpense(text, items) {
    const kind = expenseKind(text);
    if (kind == null) return null;
    const words = norm(text).replace(/(\d)([^\d\s.])/g, '$1 $2').replace(/([^\d\s.])(\d)/g, '$1 $2').split(' ').filter(Boolean);
    const ns = words.filter(isNum).map(Number), name = words.filter(w => !isNum(w) && !FILLERS.has(w)).join(' ');
    if (!ns.length || (items || []).some(i => itemNames(i).some(n => norm(n) === name))) return null;
    const t = triple(ns);
    return { Category: kind, Amount: money(t ? t.t : ns[ns.length - 1]), Description: name };
  }
  const expenses = doc => doc.Kind !== 'purchase' ? 0 : money((doc.Expenses || []).reduce((a, e) => a + (+e.Amount || 0), 0));
  /** ما دُفع فعلاً: الأصناف والمصاريف معها. */
  const grand = doc => money(sum(doc) + expenses(doc));
  const custody = doc => doc.Kind === 'purchase' && doc.PaidFrom === 0;

  // ---------------------------------------------------------------- الفاتورة: النواقص والتكرار
  const sum = doc => money((doc.Lines || []).reduce((a, l) => a + (+l.Total || 0), 0));
  /** المدفوع من فاتورة البيع: كلها أو جزء منها أو لا شيء. */
  const paid = doc => doc.Kind !== 'sale' ? 0 : doc.Pay === 'full' ? sum(doc) : doc.Pay === 'part' ? money(+doc.PaidPart || 0) : 0;
  /** المدفوع نقد مع مستلم (مندوب أو غيره): يُسجَّل في البرنامج عُهدة عليه حتى يسلّمه. */
  const held = doc => paid(doc) > 0 && +doc.PaidInto === 3;
  const blank = l => !l.Item && !l.Quantity && !l.Price && !l.Total;

  function problems(doc) {
    const p = [], lines = (doc.Lines || []).filter(l => !blank(l));
    if (doc.Kind === 'sale' && !String(doc.Party || '').trim()) p.push('اختر المطعم');
    if (!/^\d{4}-\d\d-\d\d$/.test(doc.Date || '')) p.push('اكتب التاريخ');
    if (!lines.length) p.push('بلا أصناف');
    if (lines.some(l => !String(l.Item || '').trim())) p.push('صنف بلا اسم');
    if (lines.some(l => !(l.Quantity > 0))) p.push('صنف بلا كمية');
    if (lines.some(l => !(l.Total > 0))) p.push('صنف بلا سعر');
    if (doc.Kind === 'sale' && doc.Pay === 'part') {
      if (!(paid(doc) > 0)) p.push('اكتب المبلغ المدفوع');
      else if (paid(doc) > sum(doc)) p.push('المدفوع أكبر من الفاتورة');
    }
    if (paid(doc) > 0 && ![1, 2, 3].includes(+doc.PaidInto)) p.push('اختر مع مَن المبلغ');
    if (held(doc) && !String(doc.Holder || '').trim()) p.push('اكتب اسم من معه المبلغ');
    if (doc.Kind === 'purchase') {
      if (doc.PaidFrom == null) p.push('اختر دُفعت من');
      if (custody(doc) && !String(doc.Holder || '').trim()) p.push('اكتب اسم المندوب');
      if ((doc.Expenses || []).some(e => !(+e.Amount > 0))) p.push('مصروف بلا مبلغ');
    }
    const r = lines.filter(l => l.Review).length;
    if (r) p.push(r === 1 ? 'سطر يحتاج مراجعتك' : r + ' أسطر تحتاج مراجعتك');
    return p;
  }

  function mismatch(doc) {
    const s = grand(doc), w = +doc.WrittenTotal || 0;
    return w > 0 && Math.abs(s - w) > 0.0005 ? money(s - w) : 0;
  }

  const days = (a, b) => Math.abs((Date.parse(a) - Date.parse(b)) / 864e5);
  /** فاتورة أخرى في الهاتف تشبه هذه: نفس الصورة، أو نفس الرقم والطرف، أو نفس الطرف والمبلغ في أيام متقاربة. */
  function twin(doc, all) {
    const who = norm(doc.Party), no = norm(doc.Number).replace(/ /g, ''), total = sum(doc);
    for (const o of all) {
      if (o.Id === doc.Id || o.Kind !== doc.Kind) continue;
      if ((doc.PhotoKeys || []).some(k => (o.PhotoKeys || []).includes(k))) return { doc: o, why: 'نفس الصورة' };
      const same = norm(o.Party) === who;
      if (no && same && norm(o.Number).replace(/ /g, '') === no) return { doc: o, why: 'نفس رقم الفاتورة' };
      if (same && total > 0 && sum(o) === total && days(o.Date, doc.Date) <= 2) return { doc: o, why: 'نفس الطرف والمبلغ' };
    }
    return null;
  }

  // ---------------------------------------------------------------- ملفا التبادل: «VFP1» + النوع + معرّف الهاتف (16) + nonce (12) + AES-GCM(gzip(JSON))
  // ملف القوائم بالصيغة 2 (النوع 5): نسختان من المحتوى، واحدة بمفتاح الهاتف المحفوظ (للتحديث) وأخرى بمفتاح رمز الربط (أول مرة).
  // لا المفتاح ولا الرمز داخل الملف. الصيغة 1 (النوع 1) كانت تُفتح بمفتاح من معرّف الهاتف المكتوب في رأسها، فلا تُقبل.
  const HEADER = 21, SETUP = 1, REPORT = 2, SETUP2 = 5, LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const enc = new TextEncoder(), dec = new TextDecoder();
  const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  async function pipe(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }
  async function aes(raw) { return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']); }
  const cleanCode = c => [...digits(String(c || '')).toUpperCase()].filter(x => LETTERS.includes(x)).join('');
  /** مفتاح رمز الربط لهذا الهاتف (نفس PhonePackage.LinkKey في البرنامج). */
  async function keyOf(id, code) {
    const base = await crypto.subtle.importKey('raw', enc.encode(cleanCode(code)), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: id, iterations: 300000 }, base, 256));
  }

  function head(data) {
    if (!data || data.length < HEADER + 28 || dec.decode(data.subarray(0, 4)) !== 'VFP1') throw new Error('هذا الملف ليس من برنامج VegFlow.');
    return { kind: data[4], id: data.slice(5, HEADER) };
  }
  async function open(data, raw) {
    try {
      const header = data.subarray(0, HEADER), iv = data.subarray(HEADER, HEADER + 12);
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: header }, await aes(raw), data.subarray(HEADER + 12));
      return JSON.parse(dec.decode(await pipe(new Uint8Array(plain), new DecompressionStream('gzip'))));
    } catch (e) { throw new Error('الملف تالف أو ناقص. أصدره من البرنامج من جديد.'); }
  }
  async function seal(kind, id, raw, value) {
    const header = new Uint8Array(HEADER);
    header.set(enc.encode('VFP1')); header[4] = kind; header.set(id, 5);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = await pipe(enc.encode(JSON.stringify(value)), new CompressionStream('gzip'));
    const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header }, await aes(raw), plain));
    const out = new Uint8Array(HEADER + 12 + body.length);
    out.set(header); out.set(iv, HEADER); out.set(body, HEADER + 12);
    return out;
  }
  /** معرّف الهاتف في ملف القوائم (ليُشتق مفتاح رمز الربط)، أو خطأ إن لم يكن ملف قوائم. */
  function setupId(data) {
    const h = head(data);
    if (h.kind === SETUP) throw new Error('ملف القوائم هذا من نسخة أقدم من البرنامج. حدّث البرنامج ثم أصدر الملف من جديد.');
    if (h.kind !== SETUP2) throw new Error('هذا ملف فواتير للبرنامج الرئيسي، لا ملف القوائم.');
    return h.id;
  }
  /** يفتح ملف القوائم بمفتاح الهاتف المحفوظ أو بمفتاح رمز الربط (أيهما يطابق). */
  async function openSetup(data, key) {
    const id = setupId(data), header = data.subarray(0, HEADER);
    const lenA = data.length >= HEADER + 4 ? new DataView(data.buffer, data.byteOffset + HEADER, 4).getUint32(0, true) : 0;
    for (const body of [data.subarray(HEADER + 4, HEADER + 4 + lenA), data.subarray(HEADER + 4 + lenA)]) {
      if (body.length < 28) continue;
      let plain;
      try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: body.subarray(0, 12), additionalData: header }, await aes(key), body.subarray(12)); }
      catch (e) { continue; }
      const s = JSON.parse(dec.decode(await pipe(new Uint8Array(plain), new DecompressionStream('gzip'))));
      s.IdBytes = Array.from(id);
      return s;
    }
    throw new Error('رمز الربط غير صحيح، أو الملف لا يطابق هذا الهاتف.');
  }
  const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const sealReport = (setup, report) => seal(REPORT, Uint8Array.from(setup.IdBytes), fromB64(setup.Key), report);
  const openReport = (setup, data) => open(data, fromB64(setup.Key));

  /** ما يخرج من الهاتف فقط: بلا حالات داخلية. */
  function exportDoc(doc, photos) {
    const who = held(doc) || custody(doc);
    return {
      Id: doc.Id, Kind: doc.Kind, Date: doc.Date, Number: digits(doc.Number || '').trim(), Party: String(doc.Party || '').trim(), PartyId: doc.PartyId || null,
      Branch: String(doc.Branch || '').trim() || null, PaidFrom: doc.Kind === 'purchase' ? (doc.PaidFrom == null ? 1 : +doc.PaidFrom) : null,
      PaidFull: doc.Kind === 'sale' && doc.Pay === 'full', Paid: paid(doc), PaidInto: paid(doc) > 0 ? +doc.PaidInto || 1 : null,
      Holder: who ? String(doc.Holder || '').trim() : null, HolderId: who ? doc.HolderId || null : null,
      Expenses: doc.Kind === 'purchase' ? (doc.Expenses || []).map(e => ({ Category: +e.Category, Amount: money(+e.Amount), Description: String(e.Description || '').trim() || null })) : [],
      Notes: String(doc.Notes || '').trim() || null, WrittenTotal: money(+doc.WrittenTotal || 0),
      Lines: doc.Lines.filter(l => !blank(l)).map(l => ({ Item: String(l.Item).trim(), ItemId: l.ItemId || null, Unit: l.Unit || 'كيلو', Quantity: money(l.Quantity), Price: l.Price, Total: money(l.Total) })),
      Photos: photos || []
    };
  }

  /** 2: فيه نقد مع مستلم. 3: فيه شراء من عُهدة أو مصاريف. البرنامج الأقدم يرفضه بدل أن يسجّله خطأ. */
  const report = (at, docs) => ({ Format: docs.some(d => d.PaidFrom === 0 || (d.Expenses || []).length) ? 3 : docs.some(d => d.PaidInto === 3) ? 2 : 1, CreatedAt: at, Docs: docs });

  const api = { digits, norm, num, money, fmt, plain, qtyText, distance, matchItem, matchParty, triple, parseLine, parseDate, parseText, sum, paid, held, custody, expenses, grand, expenseKind, parseExpense, EXPENSES, blank, problems, mismatch, twin,
    head, openFile: open, sealFile: seal, setupId, keyOf, cleanCode, fromB64, openSetup, sealReport, openReport, exportDoc, report, UNITS: ['كيلو', 'حبة', 'ربطة', 'كرتون', 'كيس', 'صندوق'] };
  root.PhoneCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
