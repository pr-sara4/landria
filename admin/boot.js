'use strict';
/* =====================================================
   تشغيل لوحة الإدارة: الدخول، ثم القائمة حسب الصلاحيات، ثم التحديث اللحظي
   ===================================================== */

initIcons();

startApp({
  db,
  role: 'staff',
  subtitle: 'لوحة إدارة لاندريا',
  help: 'الحساب ينشئه مدير النظام.',
  onReady(profile) {
    me = profile;
    $('#sideName').textContent = me.name;
    $('#userName').textContent = me.name;
    $('#userTitle').textContent = me.staff_title || 'فريق لاندريا';
    $('#btnLogout').addEventListener('click', () => signOut(db));
    // واجهة الباحث الميداني: شريط جانبي فاتح بسيط
    document.body.classList.toggle('rs', !has('overview') && has('field'));
    buildNav();
    window.addEventListener('hashchange', route);
    route();
    // لو تغيّر شي في الطلبات تتحدث الصفحة الحالية
    if (hasAny('overview', 'orders', 'laundries', 'facilities')) watchChanges(db, async () => liveRefresh());
    // أول دخول (أو كلمة مرور جديدة من الإدارة): لازم يغيّرها قبل ما يكمل
    if (me.must_change_password) askNewPassword();
  },
});

function askNewPassword() {
  document.body.insertAdjacentHTML('beforeend', `
    <dialog id="dlgNewPass" class="dialog dialog-sm">
      <form id="formNewPass" novalidate>
        <header class="dlg-head"><h2>غيّر كلمة المرور</h2>
          <p>أهلاً ${esc(me.name)}، دخلت بكلمة مرور مؤقتة. اختر كلمة مرور جديدة خاصة فيك قبل ما تكمل.</p></header>
        <label class="field"><span>كلمة المرور الجديدة <span class="field-hint">8 أحرف على الأقل</span></span>
          <input name="pass" type="password" class="input" dir="ltr" maxlength="72" autocomplete="new-password"></label>
        <input type="text" name="uname" autocomplete="username" value="${esc(me.username)}" readonly hidden>
        <label class="field" style="margin-top:12px"><span>أعد كتابتها</span>
          <input name="pass2" type="password" class="input" dir="ltr" maxlength="72" autocomplete="new-password"></label>
        <p class="form-error" hidden></p>
        <footer class="dlg-foot">
          <button type="button" class="btn btn-light" id="npLogout">خروج</button>
          <button type="submit" class="btn btn-primary">${icon('check')}حفظ كلمة المرور</button>
        </footer>
      </form>
    </dialog>`);
  const dlg = $('#dlgNewPass'), form = $('#formNewPass'), f = form.elements;
  dlg.addEventListener('cancel', e => e.preventDefault());   // ما تنقفل بزر Esc
  $('#npLogout').onclick = () => signOut(db);
  form.onsubmit = async e => {
    e.preventDefault();
    const err = $('.form-error', form);
    const errors = [];
    if (f.pass.value.length < 8) errors.push({ name: 'pass', msg: ERRORS.BAD_PASSWORD });
    else if (f.pass2.value !== f.pass.value) errors.push({ name: 'pass2', msg: 'كلمتين المرور مو متطابقات' });
    if (showFieldErrors(form, errors, err)) return;
    await busy(e.submitter, async () => {
      try {
        await callFunction(db, { action: 'change_own_password', password: f.pass.value });
        await rememberLogin(me.username, f.pass.value, me.name);   // يحدّث كلمة المرور المحفوظة في المتصفح
        me.must_change_password = false;
        dlg.close();
        dlg.remove();
        toast('تم تغيير كلمة المرور ✓');
      } catch (ex) {
        if (errCode(ex) === 'SAME_PASSWORD') showFieldErrors(form, [{ name: 'pass', msg: ERRORS.SAME_PASSWORD }], err);
        else { err.textContent = errText(ex); err.hidden = false; }
      }
    });
  };
  dlg.showModal();
  setTimeout(() => f.pass.focus(), 50);
}
