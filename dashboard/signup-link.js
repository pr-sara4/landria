'use strict';
/* =====================================================
   رابط التسجيل (من صفحتي «المغاسل» و«المنشآت»): ترسله للمغسلة أو المنشأة،
   وتفتح فيه صفحة إنشاء الحساب على طول وتسجّل حسابها بنفسها
   ===================================================== */

// رابط صفحة إنشاء الحساب: بوابة المغاسل أو بوابة المنشآت (?signup يفتح التسجيل مباشرة)
const signupUrl = kind => new URL(`../${kind === 'laundry' ? 'laundry' : 'facility'}/?signup`, location.href).href;

function openSignupLinkDialog(kind) {
  const isL = kind === 'laundry';
  const link = signupUrl(kind);
  document.getElementById('dlgSignupLink')?.remove();
  const dlg = document.createElement('dialog');
  dlg.id = 'dlgSignupLink';
  dlg.className = 'dialog dialog-sm';
  dlg.innerHTML = `
    <form method="dialog" id="formSignupLink">
      <header class="dlg-head"><h2>رابط تسجيل ${isL ? 'مغسلة' : 'منشأة'}</h2>
        <p>أرسل الرابط ${isL ? 'للمغسلة' : 'للمنشأة'}، ويفتح لهم صفحة إنشاء الحساب على طول: يعبّون بياناتهم ويختارون اسم المستخدم وكلمة المرور، وبعدها يظهرون هنا في «${isL ? 'المغاسل' : 'المنشآت'}».</p></header>
      <div class="dialog-body">
        <label class="field"><span>رابط التسجيل</span><input class="input" dir="ltr" readonly value="${esc(link)}" id="suUrl"></label>
        <label class="field" style="margin-top:12px"><span>رقم واتساب (اختياري) <span class="field-hint">لو كتبته، الرابط يروح له على واتساب مباشرة</span></span>
          <input class="input" name="wa" inputmode="tel" dir="ltr" maxlength="16" placeholder="05xxxxxxxx" autocomplete="off">
        </label>
        <p class="form-error" id="suErr" hidden></p>
      </div>
      <footer class="dlg-foot">
        <button type="button" class="btn btn-light" id="suClose">إغلاق</button>
        <button type="button" class="btn btn-light" id="suCopy">${icon('copy')}نسخ الرابط</button>
        <button type="submit" class="btn btn-primary">إرسال واتساب</button>
      </footer>
    </form>`;
  document.body.append(dlg);
  const form = dlg.querySelector('#formSignupLink');
  const err = dlg.querySelector('#suErr');
  dlg.querySelector('#suClose').onclick = () => dlg.close();
  dlg.querySelector('#suCopy').onclick = () => copyText(link).then(() => toast('تم نسخ الرابط ✓'));
  form.onsubmit = e => {
    e.preventDefault();
    err.hidden = true;
    clearFieldErrors(form);
    // 05xxxxxxxx أو 9665xxxxxxxx ← 9665xxxxxxxx (فاضي = واتساب يسألك لمين ترسله)
    let wa = normDigits(form.elements.wa.value).replace(/[\s\-+()]/g, '');
    if (wa.startsWith('00')) wa = wa.slice(2);
    if (/^05\d{8}$/.test(wa)) wa = '966' + wa.slice(1);
    else if (/^5\d{8}$/.test(wa)) wa = '966' + wa;
    if (wa && !/^9665\d{8}$/.test(wa)) { showFieldErrors(form, [{ name: 'wa', msg: 'رقم الجوال مثل 05xxxxxxxx' }], err); return; }
    const text = `السلام عليكم، هذا رابط تسجيل ${isL ? 'مغسلتكم' : 'منشأتكم'} في لاندريا. افتحوه وسجّلوا حسابكم:\n${link}`;
    window.open(`https://wa.me/${wa}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };
  dlg.showModal();
}
