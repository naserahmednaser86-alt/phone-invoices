// ملتقط عام للأخطاء في التطبيقات الثلاثة (فحص الخبراء 2027-01-01): أي خطأ غير متوقع، حتى عند البدء، يظهر رسالة واضحة
// وزر «أعد التحميل» بدل شاشة بيضاء. البيانات المحفوظة على الهاتف لا تُمسّ. يُحمَّل قبل أي ملف آخر.
(function () {
  let shown = false;
  function show() {
    if (shown || !document.body) return;
    shown = true;
    const box = document.createElement('div'), p = document.createElement('p'), b = document.createElement('button');
    box.className = 'crash'; box.setAttribute('role', 'alert');
    p.textContent = 'حدث خطأ غير متوقع في التطبيق. بياناتك المحفوظة على الهاتف لم تُمسّ.';
    b.textContent = 'أعد التحميل'; b.className = 'main full';
    b.addEventListener('click', () => location.reload());
    box.append(p, b);
    document.body.append(box);
  }
  window.addEventListener('error', e => { if (e.error || e.message) show(); });
  window.addEventListener('unhandledrejection', show);
})();
