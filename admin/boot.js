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
    // أول دخول بكلمة مرور مؤقتة: نافذة تغيير كلمة المرور تطلع من startApp (shared/common.js)
  },
});
