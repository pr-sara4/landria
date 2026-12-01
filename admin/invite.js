'use strict';
/* =====================================================
   صفحة رابط التعبئة: المنشأة تفتح الرابط اللي أرسلناه لها وتعبّي بياناتها بنفسها
   (بدون حساب). الرابط فيه رمز سري، والقاعدة تحفظ بصمته بس (sha256)،
   وينفع مرة وحدة خلال 7 أيام. البيانات تنحفظ في «جميع المنشآت» باسم اللي أرسل الرابط.
   ===================================================== */

async function hashInviteToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
}

(async function startInvitation() {
  initIcons();
  const host = document.getElementById('invitationForm');
  const fail = (title, text) => { host.innerHTML = `<section class="card invite-msg"><h2>${esc(title)}</h2><p>${esc(text)}</p></section>`; };
  // نشيل الرمز من شريط العنوان (عشان ما ينحفظ في السجل)، ونخليه في الجلسة عشان التحديث
  let token = new URLSearchParams(location.search).get('token') || '';
  try {
    if (token) { sessionStorage.setItem('landria-invite', token); history.replaceState(null, '', location.pathname); }
    else token = sessionStorage.getItem('landria-invite') || '';
  } catch { /* التخزين مقفل: عادي */ }
  if (!/^[a-f0-9]{64}$/i.test(token)) { fail('الرابط غير صحيح', 'تأكدوا من الرابط اللي وصلكم من فريق لاندريا.'); return; }
  if (!window.crypto?.subtle) { fail('المتصفح ما يدعم الصفحة', 'افتحوا الرابط من متصفح حديث (كروم أو سفاري).'); return; }
  try {
    const tokenHash = await hashInviteToken(token.toLowerCase());
    const { data, error } = await db.rpc('get_lead_invitation', { p_token_hash: tokenHash });
    if (error) throw error;
    if (!data?.valid) { fail('الرابط غير متاح', 'انتهت صلاحية الرابط أو انستخدم قبل. تواصلوا مع اللي أرسله لكم عشان يرسل رابط جديد.'); return; }
    await setupLeadForm(host, null, { token_hash: tokenHash, facility_type: data.facility_type, name: data.name || '' });
  } catch (ex) {
    console.error(ex);
    fail('ما قدرنا نفتح النموذج', isNetErr(ex) ? 'تأكدوا من اتصال النت وحدّثوا الصفحة.' : 'صار خطأ. حدّثوا الصفحة، ولو تكرر اطلبوا رابط جديد.');
  }
})();
