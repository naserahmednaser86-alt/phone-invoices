// نصوص «شاشة العرض» بالإنجليزية. النص العربي هو المفتاح: ما لا ترجمة له يبقى عربياً كما هو (لا يختفي شيء).
// الترجمة تخص الشاشة وحدها، والأسماء (المطاعم والأصناف) تأتي من البرنامج باسمها الإنجليزي إن وُجد.
// يعمل في المتصفح وفي Node (للاختبارات).
(function (root) {
  'use strict';
  const KEY = 'vf.view.lang';
  const EN = {
    // الشاشة
    'رجوع': 'Back', 'الإعدادات': 'Settings', 'شاشة العرض': 'Live view', 'البرنامج': 'The program', 'البرنامج مفتوح': 'Program is open', 'البرنامج مغلق': 'Program is closed',
    'آخر تحديث للبيانات: ': 'Data last updated: ', 'لم تصل البيانات بعد.': 'No data has arrived yet.', 'آخر ظهور للبرنامج: ': 'Program last seen: ',
    'جارٍ التحديث…': 'Updating…', 'تحديث': 'Refresh', 'تصل البيانات حين يكون البرنامج الرئيسي مفتوحاً ومتصلاً بالإنترنت.': 'Data arrives while the main program is open and online.',
    'لم يسمح صاحب البرنامج بعرض أي قسم على هذا الهاتف بعد.': 'The program owner has not allowed any section on this phone yet.',
    'المدة': 'Period', 'بحث': 'Search', 'اليوم': 'Today', 'أمس': 'Yesterday', 'آخر 7 أيام': 'Last 7 days', 'هذا الشهر': 'This month', 'كل ما وصل': 'Everything received',
    '7 أيام حتى {0}': '7 days to {0}', 'شهر {0}': 'Month {0}', 'يوم {0}': 'Day {0}', 'في الهاتف آخر {0} يوماً، من {1} إلى {2}.': 'This phone holds the last {0} days, from {1} to {2}.',
    'الأقسام': 'Sections', 'الفواتير': 'Invoices', 'المشتريات': 'Purchases', 'التحصيل': 'Collections', 'المطاعم': 'Restaurants', 'الموردون': 'Suppliers', 'المخزون': 'Stock', 'الخزنة': 'Treasury', 'التقارير': 'Reports',
    'مطعم أو رقم': 'Restaurant or number', 'مورد أو صنف': 'Supplier or item', 'اسم المطعم': 'Restaurant name', 'اسم المورد أو التقرير': 'Supplier or report', 'اسم الصنف': 'Item name', 'بيان أو مبلغ': 'Description or amount', 'اسم التقرير': 'Report name',
    'عدد الفواتير': 'Invoices', 'الإجمالي': 'Total', 'دُفع منها': 'Paid', 'المتبقي من هذه الفواتير': 'Left on these invoices',
    'لفواتير المدة المعروضة فقط، وليس رصيد المطاعم كاملاً (الرصيد الافتتاحي والدفعات الزائدة في كشف الحساب بالبرنامج).': 'For the invoices shown only, not the full restaurant balance (see the statement in “Restaurants”).',
    'لا فواتير بهذا البحث في هذه المدة.': 'No invoices match in this period.', 'عدد المشتريات': 'Purchases', 'النثريات': 'Petty costs', 'الإجمالي مع النثريات': 'Total with petty costs',
    'نثريات اليوم': 'Petty costs of the day', 'لا مشتريات بهذا البحث في هذه المدة.': 'No purchases match in this period.', 'عدد الدفعات': 'Payments', 'إجمالي التحصيل': 'Total collected',
    'غير ذلك': 'Other', '، فاتورة ': ', invoice ', 'لا تحصيل بهذا البحث في هذه المدة.': 'No collections match in this period.',
    'عدد المطاعم': 'Restaurants', 'على المطاعم': 'Owed by restaurants', 'منها متأخر': 'Of which overdue', 'أعمار الديون': 'Debt aging', 'متأخر': 'Overdue', 'لا متأخر': 'Nothing overdue', 'لا مطعم بهذا الاسم.': 'No restaurant by that name.',
    'لا شيء بهذا البحث.': 'Nothing matches.', 'لا تقارير في هذا القسم بعد.': 'No reports in this section yet.', '{0} سطر': '{0} rows', 'بحث في التقرير': 'Search the report', 'لا حركات في هذه المدة.': 'No entries in this period.',
    // التسجيل من الهاتف
    'تسجيل تحصيل': 'Record a collection', 'تسجيل مصروف': 'Record an expense', 'تحصيل': 'Collection', 'مصروف': 'Expense',
    'ينتظر البرنامج': 'Waiting for the program', 'سُجّل في البرنامج': 'Recorded in the program', 'رُفض': 'Refused', 'تحذير من البرنامج': 'Warning from the program',
    'ما سجّلته من هذا الهاتف': 'Recorded from this phone', 'أُدخل في': 'Entered', 'التعديل والحذف من البرنامج فقط.': 'Editing and deleting are done in the program only.',
    'أُرسل إلى البرنامج. تصل حالته خلال دقيقة تقريباً.': 'Sent to the program. Its status arrives in about a minute.', 'يُسجَّل حين يُفتح البرنامج في المكتب.': 'It is recorded when the program is opened at the office.',
    'سجّل رغم ذلك': 'Record anyway', 'إلغاء': 'Cancel', 'إلغاء هذه العملية؟ لن تُسجَّل في البرنامج.': 'Cancel this entry? It will not be recorded in the program.',
    'حُفظ في الهاتف. يُسجَّل حين يقرؤه البرنامج.': 'Saved on the phone. It is recorded when the program reads it.',
    'لا يملك هذا الهاتف صلاحية تسجيل التحصيل.': 'This phone may not record collections.', 'لا يملك هذا الهاتف صلاحية تسجيل المصروف.': 'This phone may not record expenses.',
    'اختر المطعم': 'Choose the restaurant', 'اختر المطعم.': 'Choose the restaurant.', 'اختر نوع المصروف.': 'Choose the expense type.', 'رصيد المطعم': 'Restaurant balance', 'طريقة الدفع': 'Payment method',
    'اختر المندوب': 'Choose the courier', 'المندوب الذي استلم الكاش': 'Courier who received the cash', 'المندوب الذي دفع المصروف': 'Courier who paid',
    'الفاتورة': 'Invoice', 'على الحساب (بلا فاتورة)': 'On account (no invoice)', 'يُسجَّل على حساب المطعم.': 'It is recorded on the restaurant account.',
    'المرجع (اختياري)': 'Reference (optional)', 'ملاحظة (اختياري)': 'Note (optional)', 'البيان (اختياري)': 'Description (optional)', 'حفظ وإرسال إلى البرنامج': 'Save and send to the program',
    'يسجّله البرنامج بقواعده نفسها حين يكون مفتوحاً، ويُكتب معه اسم هذا الهاتف. لا تعديل ولا حذف من الهاتف.': 'The program records it with its own rules while it is open, noting this phone’s name. No editing or deleting from the phone.',
    'المبلغ أكبر من رصيد المطعم ({0}). تبقى الزيادة رصيداً له. متابعة؟': 'The amount is more than the restaurant balance ({0}). The extra stays as credit. Continue?',
    'تسجيل تحصيل {0} من {1}؟': 'Record a collection of {0} from {1}?', 'تسجيل مصروف {0}: {1}؟': 'Record an expense of {0}: {1}?',
    'نوع المصروف': 'Expense type', 'اختر نوع المصروف': 'Choose the expense type', 'القسم': 'Section', 'اختر القسم': 'Choose the section', 'جهة الدفع': 'Paid from',
    'التاريخ بعد اليوم.': 'The date is after today.', 'التاريخ أقدم من المدة المسموحة لهذا الهاتف.': 'The date is older than this phone may record.', 'اكتب المبلغ.': 'Enter the amount.',
    'اختر المندوب الذي استلم الكاش.': 'Choose the courier who received the cash.', 'الفاتورة المختارة ليست فاتورة مفتوحة لهذا المطعم.': 'The chosen invoice is not an open invoice of this restaurant.',
    'المبلغ أكبر من المتبقي على الفاتورة.': 'The amount is more than what is left on the invoice.', 'اختر جهة الدفع.': 'Choose where it was paid from.',
    'اختر المندوب الذي دفع المصروف.': 'Choose the courier who paid.', 'اختر قسم المصروف التشغيلي.': 'Choose the operating expense section.',
    'كما يطبعه البرنامج': 'As the program prints it', 'تفاصيل الفاتورة': 'Invoice details', 'تحديث النسخة': 'Refresh copy', 'جُهّز في ': 'Prepared at ', 'عرض كما يُطبع': 'View as printed', 'مشاركة': 'Share',
    'طُلب من البرنامج. يصل خلال دقيقة تقريباً.': 'Requested from the program. It arrives in about a minute.',
    'ينتظر البرنامج: يصل حين يُفتح البرنامج في المكتب.': 'Waiting for the program: it arrives when the program is opened at the office.',
    'الشكل نفسه الذي يطبعه البرنامج: الشعار والورق والختم.': 'The same look the program prints: logo, letterhead and stamp.',
    'اطلب مرة أخرى': 'Ask again', 'تعذر فتح الملف.': 'Could not open the file.',
    'الفترة': 'Period', 'مشاركة PDF': 'Share PDF', 'جارٍ تجهيز ملف PDF…': 'Preparing the PDF…', 'تعذر إنشاء ملف PDF.': 'Could not create the PDF.', 'من شاشة العرض — {0}': 'From the live view — {0}',
    'للعرض فقط. أي تعديل يكون من البرنامج نفسه.': 'View only. Any change is made in the program itself.', 'للعرض فقط.': 'View only.',
    'فاتورة': 'Invoice', 'رقم الفاتورة': 'Invoice no.', 'رقم الدفتر': 'Book no.', 'التاريخ': 'Date', 'تاريخ الاستحقاق': 'Due date', 'المطعم': 'Restaurant', 'الفرع': 'Branch',
    'الصنف': 'Item', 'الكمية': 'Qty', 'السعر': 'Price', 'المبلغ': 'Amount', 'المدفوع': 'Paid', 'المتبقي': 'Remaining', 'الحالة': 'Status', '({0} يوم)': '({0} days)', 'الحالة في يوم البيانات': 'Status as of',
    'فاتورة بالمجموع فقط (من الدفتر).': 'Total-only invoice (from the book).', 'مشتريات': 'Purchase', 'المورد': 'Supplier', 'الدفع': 'Paid from', 'الصافي': 'Net', 'نثريات مربوطة بهذا الشراء': 'Petty costs of this purchase',
    'ربط شاشة العرض': 'Link the live view', 'بانتظار البرنامج الرئيسي…': 'Waiting for the main program…',
    'أُرسل طلب الربط. يكتمل خلال دقيقة إذا كان البرنامج الرئيسي مفتوحاً ومتصلاً بالإنترنت. يمكنك إغلاق التطبيق والعودة لاحقاً.': 'The link request was sent. It completes within a minute while the main program is open and online. You can close the app and come back later.',
    'إلغاء طلب الربط؟': 'Cancel the link request?', 'إلغاء الطلب': 'Cancel request', 'رمز الربط': 'Link code', 'اسم هذا الهاتف': 'Name of this phone', 'الصق الرمز بالضغط المطوّل على المربع.': 'Paste the code with a long press on the box.',
    'اطلب من صاحب البرنامج «رمز ربط شاشة المدير»، وهو صالح مرة واحدة ولمدة يوم. انسخه من الرسالة والصقه هنا.': 'Ask the program owner for the “manager view link code”. It works once, for one day. Copy it from the message and paste it here.',
    'لصق': 'Paste', 'اسم هذا الهاتف (يراه صاحب البرنامج)': 'Name of this phone (the owner sees it)', 'ربط': 'Link',
    'لا يحتاج الهاتف حساب جوجل. البيانات تصل مشفّرة ولا يفتحها غير هذا الهاتف، وهي للعرض فقط.': 'No Google account is needed. Data arrives encrypted, only this phone can open it, and it is view only.',
    'اللغة': 'Language', 'إعدادات شاشة العرض': 'Live view settings', 'اسم الهاتف': 'Phone name', 'رُبط في': 'Linked on', 'التحديث يصل وحده كل 3 دقائق والتطبيق مفتوح، أو بزر «تحديث».': 'Updates arrive every 3 minutes while the app is open, or with “Refresh”.',
    'مسح شاشة العرض من هذا الهاتف؟ تحتاج بعدها رمز ربط جديداً. البرنامج لا يتأثر.': 'Remove the live view from this phone? You will need a new link code. The program is not affected.',
    'مُسحت شاشة العرض من هذا الهاتف.': 'The live view was removed from this phone.',
    'بقيت على الهاتف {0} عملية لم تصل البرنامج، وتُرسل وحدها بعد الربط من جديد.': '{0} entries that have not reached the program stay on this phone and are sent once it is linked again.',
    '{0} عملية لم تصل البرنامج بعد تبقى على الهاتف حتى الربط من جديد.': '{0} entries that have not reached the program yet stay on this phone until it is linked again.', 'مسح الربط من هذا الهاتف': 'Remove the link from this phone',
    'غير معروف': 'unknown', 'الآن': 'just now', 'قبل {0} دقيقة': '{0} min ago', 'قبل {0} ساعة': '{0} h ago',
    'وصلت أحدث البيانات.': 'The latest data has arrived.', 'البيانات محدّثة: لا جديد في البرنامج.': 'Up to date: nothing new in the program.', 'لم يصل رد بعد. حاول بعد قليل.': 'No reply yet. Try again shortly.',
    'البرنامج الرئيسي مغلق الآن. تظهر آخر بيانات وصلت.': 'The main program is closed now. Showing the last data received.', 'تم الربط. البيانات تصل خلال دقيقة.': 'Linked. Data arrives within a minute.',
    'رُفض الربط. اطلب رمزاً جديداً.': 'The link was refused. Ask for a new code.', 'انقطع الاتصال. يُعاد إرسال الطلب وحده.': 'Connection lost. The request is resent automatically.',
    'انتهت صلاحية رمز الربط (24 ساعة). اطلب رمزاً جديداً.': 'The link code expired (24 hours). Ask for a new one.',
    'تعذر الحفظ في ذاكرة التطبيق. افتح التطبيق من الشاشة الرئيسية وحاول مرة أخرى.': 'Could not save in the app storage. Open the app from the home screen and try again.',
    'وصل ملف لا يُفتح بمفتاح هذا الهاتف. اطلب رمز ربط جديداً إن تكرر.': 'A file arrived that this phone cannot open. Ask for a new link code if it happens again.',
    'أُلغي ربط هذا الهاتف من البرنامج، ومُسحت البيانات منه.': 'This phone was unlinked by the program and its data was removed.',
    'البيانات من نسخة أحدث من البرنامج. حدّث التطبيق من الإعدادات.': 'The data comes from a newer program version. Update the app from settings.',
    'لم يعد هذا الهاتف مربوطاً ببرنامج الشركة، ومُسحت البيانات منه. اطلب رمز ربط جديداً.': 'This phone is no longer linked to the company program and its data was removed. Ask for a new link code.',
    'تعذر الاتصال. تحقق من الإنترنت ثم حاول مرة أخرى.': 'Could not connect. Check the internet and try again.', 'ربط هذا الهاتف لم يعد صالحاً. اطلب رمز ربط جديداً.': 'This phone link is no longer valid. Ask for a new link code.',
    'الخادم لم يُجهَّز بعد من البرنامج.': 'The server has not been set up by the program yet.', 'طلبات كثيرة الآن. حاول بعد قليل.': 'Too many requests now. Try again shortly.', 'خطأ في الخادم. حاول بعد قليل.': 'Server error. Try again shortly.',
    'هذا ليس رمز ربط شاشة المدير. انسخ الرمز كاملاً كما أرسله صاحب البرنامج.': 'This is not a manager view link code. Copy the whole code as the owner sent it.', 'الرمز ناقص أو تالف. انسخه كاملاً من جديد.': 'The code is incomplete or damaged. Copy it again in full.',

    // حالات الفواتير وطرق الدفع وجهات الدفع (Labels.cs في البرنامج)
    'مدفوعة': 'Paid', 'غير مستحقة بعد': 'Not due yet', 'مستحقة اليوم': 'Due today', 'متأخرة': 'Overdue', 'مسودة': 'Draft', 'معتمدة': 'Approved',
    'كاش للمندوب': 'Cash to courier', 'كاش للخزنة': 'Cash to treasury', 'تحويل بنكي': 'Bank transfer', 'استلمها صاحب الشركة': 'Received by the owner', 'كاش للمندوب (وُرّد للخزنة)': 'Cash to courier (handed to treasury)',
    'من عُهدة المندوب': 'From courier custody', 'من الخزنة': 'From treasury', 'من البنك': 'From bank', 'من صاحب الشركة مباشرة': 'Paid by the owner',
    'كاش': 'Cash', 'آجل - كل يوم': 'Credit - daily', 'آجل - كل 3 أيام': 'Credit - every 3 days', 'آجل - كل 7 أيام': 'Credit - weekly', 'آجل - شهري': 'Credit - monthly',
    'بنزين': 'Fuel', 'مواقف (باركن)': 'Parking', 'رسوم البوابة': 'Gate fees', 'عربانة نقل': 'Hand cart', 'مستلزمات المخزن': 'Warehouse supplies', 'صيانة السيارة': 'Car maintenance', 'مصاريف السيارة': 'Car costs',
    'طوارئ الطريق (بنشر / تاير)': 'Road emergency (tyre)', 'راتب السائق': 'Driver salary', 'مصروفات تشغيلية': 'Operating expenses', 'رواتب الموظفين': 'Staff salaries', 'إيجار': 'Rent', 'مصروفات أخرى': 'Other expenses', 'نثريات': 'Petty costs',
    'تسليم عُهدة للمندوب': 'Custody to courier', 'توريد عُهدة للخزنة': 'Custody returned to treasury', 'إيداع في البنك': 'Bank deposit', 'سحب من البنك': 'Bank withdrawal', 'إمداد من صاحب الشركة': 'Owner funding', 'مسحوبات صاحب الشركة': 'Owner drawings',
    'سلفة شخصية': 'Personal loan', 'سداد سلفة شخصية': 'Loan repayment',

    // التقارير (ReportService في البرنامج)
    'كشف حساب عميل': 'Customer statement', 'ملخص المشتريات حسب المورد': 'Purchases by supplier', 'الهالك': 'Waste',
    'الخزنة: الوارد والمنصرف والرصيد': 'Treasury: in, out and balance', 'ملخص عُهد المندوبين': 'Courier custody summary', 'المصروفات وتكاليف السائق': 'Expenses and driver costs',
    'الإجماليات الشهرية': 'Monthly totals', 'الإجماليات اليومية': 'Daily totals', 'ترتيب المطاعم: الأعلى والأقل طلباً وربحاً': 'Restaurant ranking', 'ترتيب الأصناف: الأعلى والأقل طلباً وربحاً': 'Item ranking',
    'ترتيب المطاعم: الأعلى والأقل طلباً': 'Restaurant ranking by orders', 'ترتيب الأصناف: الأعلى والأقل طلباً': 'Item ranking by orders',
    'البيان': 'Description', 'الاستحقاق': 'Due', 'مدين (فواتير)': 'Debit (invoices)', 'دائن (مدفوع)': 'Credit (paid)', 'الرصيد': 'Balance', 'رصيد سابق': 'Opening balance', 'رصيد أول المدة': 'Opening balance',
    'نظام الدفع': 'Payment terms', 'فواتير الفترة': 'Invoices in period', 'إجمالي كل فرع': 'Total per branch', 'دفعات مقدمة لم تُخصم من فاتورة': 'Advance payments not yet applied', 'إجمالي المطعم بكل فروعه': 'Restaurant total, all branches',
    'العميل': 'Customer', 'غير مستحق': 'Not due', '1-7 أيام': '1-7 days', '8-15 يوم': '8-15 days', '16-30 يوم': '16-30 days', '31-60 يوم': '31-60 days', 'أكثر من 60': 'Over 60',
    'بدون مورد': 'No supplier', 'الوحدة': 'Unit', 'الوارد': 'In', 'المنصرف': 'Out', 'التقشير': 'Peeling', 'الجرد': 'Count', 'متوسط التكلفة': 'Average cost', 'القيمة': 'Value', 'قيمة المخزون': 'Stock value',
    'السبب': 'Reason', 'التكلفة': 'Cost', 'وارد': 'In', 'منصرف': 'Out', 'رصيد البنك': 'Bank balance',
    'عُهدة مستلمة': 'Custody received', 'كاش محصّل': 'Cash collected', 'مصروفات': 'Expenses', 'مورّد للخزنة': 'Returned to treasury', 'المتبقي لديه': 'Still held', 'المندوب': 'Courier',
    'النوع': 'Type', 'المبيعات': 'Sales', 'تكلفة المبيعات': 'Cost of sales', 'مجمل المكسب': 'Gross profit', 'المصروفات': 'Expenses', 'صافي الربح': 'Net profit', 'المحصّل': 'Collected',
    '#': '#', 'الطلبات': 'Orders', 'الربح': 'Profit', 'الهامش': 'Margin', 'التصنيف': 'Rank', 'الأعلى طلباً': 'Most orders', 'الأقل طلباً': 'Fewest orders', 'الأعلى ربحاً': 'Most profit', 'الأقل ربحاً': 'Least profit',
    'كيلو': 'kg', 'كرتون': 'carton', 'كرتونة': 'carton', 'كيس': 'bag', 'حبة': 'piece', 'ربطة': 'bunch', 'صندوق': 'box',
    'بلا طلبات': 'No orders', 'خسارة': 'Loss', 'التكلفة غير معروفة': 'Cost unknown', 'عجز جرد': 'Count shortage', 'زيادة جرد': 'Count surplus', 'عدد الحركات': 'Entries'
  };
  /** نصوص فيها أرقام أو أسماء من البرنامج: تُترجم بقالبها. */
  const PATTERNS = [
    [/^من (\S+) إلى (\S+)$/, 'From $1 to $2'], [/^حتى (\S+)$/, 'As of $1'], [/^(.+) — من (\S+) إلى (\S+)$/, '$1 — from $2 to $3'],
    [/^فاتورة (.+)$/, 'Invoice $1'], [/^دفعة - (.+)$/, (m, r) => 'Payment - ' + tr(r)],
    [/^أعمار الدين(?: حتى (\S+))?: (.+)$/, (m, d, r) => 'Debt aging' + (d ? ' to ' + d : '') + ': ' + r.split(' | ').map(x => x.replace(/^(.+?): /, (k, b) => tr(b) + ': ')).join(' | ')]
  ];
  function tr(s) {
    if (s == null) return s;
    const k = String(s);
    if (Object.prototype.hasOwnProperty.call(EN, k)) return EN[k];
    for (const [re, to] of PATTERNS) if (re.test(k)) return k.replace(re, to);
    return k;
  }
  let current = null;
  const store = () => { try { return root.localStorage || null; } catch (e) { return null; } };
  function lang() {
    if (current) return current;
    const s = store();
    return current = (s && s.getItem(KEY)) === 'en' ? 'en' : 'ar';
  }
  function setLang(l) {
    current = l === 'en' ? 'en' : 'ar';
    const s = store();
    try { if (s) s.setItem(KEY, current); } catch (e) { /* وضع التصفح الخاص */ }
  }
  /** النص بلغة الشاشة، و{0} {1}… تُستبدل بالقيم. */
  function t(s, ...a) {
    const out = lang() === 'en' ? tr(s) : s;
    return a.length ? String(out).replace(/\{(\d)\}/g, (m, i) => a[i] == null ? '' : String(a[i])) : out;
  }
  const api = { EN, t, en: tr, lang, setLang };
  root.VT = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
