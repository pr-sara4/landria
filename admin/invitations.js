'use strict';

async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
}

function randomInvitationToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map(x => x.toString(16).padStart(2, '0')).join('');
}

async function openLeadInvitationDialog() {
  if (!window.isSecureContext || !crypto?.subtle || !crypto?.getRandomValues) {
    toast('إنشاء الرابط يحتاج فتح لوحة الإدارة من الموقع (https).');
    return;
  }
  document.getElementById('dlgLeadInvite')?.remove();
  const dlg = document.createElement('dialog');
  dlg.id = 'dlgLeadInvite';
  dlg.className = 'dialog dialog-sm';
  dlg.innerHTML = `
    <form method="dialog" id="formLeadInvite">
      <header class="dlg-head"><h2>رابط تعبئة لمنشأة</h2><p>أرسل الرابط للمنشأة وتعبّي بياناتها بنفسها (بدون حساب). صالح 7 أيام وينفع مرة وحدة، وبياناتها توصل لـ«جميع المنشآت» باسمك.</p></header>
      <div class="dialog-body">
        <label class="field"><span>نوع المنشأة</span>
          <select class="input" name="facility_type">${Object.entries(FACILITY_TYPES).map(([v,t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select>
        </label>
        <label class="field" style="margin-top:12px"><span>اسم المنشأة (اختياري)</span>
          <input class="input" name="name" maxlength="120" placeholder="مثال: فندق ...">
        </label>
        <label class="field" style="margin-top:12px"><span>رقم واتساب المنشأة (اختياري) <span class="field-hint">لو كتبته، الرابط يروح له على واتساب مباشرة</span></span>
          <input class="input" name="wa" inputmode="tel" dir="ltr" maxlength="16" placeholder="05xxxxxxxx" autocomplete="off">
        </label>
        <p class="form-error" id="inviteError" hidden></p>
        <div id="inviteResult" hidden></div>
      </div>
      <footer class="dlg-foot">
        <button type="button" class="btn btn-light" id="inviteClose">إغلاق</button>
        <button type="submit" class="btn btn-primary" id="inviteCreate">إنشاء الرابط</button>
      </footer>
    </form>`;
  document.body.append(dlg);
  const form = dlg.querySelector('#formLeadInvite');
  const err = dlg.querySelector('#inviteError');
  const result = dlg.querySelector('#inviteResult');
  dlg.querySelector('#inviteClose').onclick = () => dlg.close();
  form.onsubmit = async e => {
    e.preventDefault();
    const submit = dlg.querySelector('#inviteCreate');
    err.hidden = true;
    // رقم الواتساب (اختياري): 05xxxxxxxx أو 9665xxxxxxxx ← 9665xxxxxxxx
    let wa = normDigits(form.elements.wa.value).replace(/[\s\-+()]/g, '');
    if (wa.startsWith('00')) wa = wa.slice(2);
    if (/^05\d{8}$/.test(wa)) wa = '966' + wa.slice(1);
    else if (/^5\d{8}$/.test(wa)) wa = '966' + wa;
    if (wa && !/^9665\d{8}$/.test(wa)) {
      showFieldErrors(form, [{ name: 'wa', msg: 'رقم الجوال مثل 05xxxxxxxx' }], err);
      return;
    }
    clearFieldErrors(form);
    submit.disabled = true;
    try {
      const token = randomInvitationToken();
      const tokenHash = await sha256Hex(token);
      const { data, error } = await db.rpc('create_lead_invitation', {
        p_token_hash: tokenHash,
        p_facility_type: form.elements.facility_type.value,
        p_prefill_name: form.elements.name.value.trim() || null,
      });
      if (error) throw error;
      // على الموقع: رابط مختصر /invitation/ (يحوّل لصفحة التعبئة). محليًا: الصفحة نفسها
      const link = /^https?:$/.test(location.protocol) ? new URL('/invitation/', location.origin) : new URL('invite.html', location.href);
      link.searchParams.set('token', token);
      const name = form.elements.name.value.trim();
      const waText = `السلام عليكم${name ? ` ${name}` : ''}، هذا رابط تعبئة بيانات منشأتكم في لاندريا (صالح 7 أيام):
${link.href}`;
      // مع الرقم: محادثة المنشأة نفسها. بدونه: واتساب يسألك لمين ترسله
      const waUrl = `https://wa.me/${wa}?text=${encodeURIComponent(waText)}`;
      result.hidden = false;
      result.innerHTML = `<div class="obx-bar"><span>تم إنشاء الرابط ✓ ينتهي ${esc(fmtFull(Date.parse(data.expires_at)))}، وينفع مرة وحدة.</span></div>
        <label class="field"><span>رابط الدعوة</span><input class="input" dir="ltr" readonly value="${esc(link.href)}" id="inviteUrl"></label>
        <div style="display:flex;gap:8px;margin-top:10px">
          <a class="btn ${wa ? 'btn-primary' : 'btn-light'}" style="flex:1" target="_blank" rel="noopener" href="${esc(waUrl)}" id="inviteWa">${wa ? `إرسال لـ <span dir="ltr">0${esc(wa.slice(3))}</span> واتساب` : 'إرسال واتساب'}</a>
          <button type="button" class="btn ${wa ? 'btn-light' : 'btn-primary'}" style="flex:1" id="inviteCopy">${icon('copy')}نسخ الرابط</button>
        </div>
        ${wa ? '<p class="field-hint" style="margin-top:8px">انفتح واتساب على محادثة المنشأة والرسالة جاهزة، اضغط إرسال. لو ما انفتح، اضغط الزر.</p>' : ''}`;
      form.elements.wa.readOnly = true;
      // فيه رقم: نفتح واتساب على طول (لو المتصفح منع النافذة، الزر موجود)
      if (wa) window.open(waUrl, '_blank', 'noopener');
      dlg.querySelector('#inviteCopy').onclick = async () => {
        try { await navigator.clipboard.writeText(link.href); toast('تم نسخ الرابط ✓'); }
        catch { dlg.querySelector('#inviteUrl').select(); document.execCommand('copy'); toast('تم نسخ الرابط ✓'); }
      };
      submit.hidden = true;
    } catch (ex) {
      err.textContent = errText(ex);
      err.hidden = false;
    } finally { submit.disabled = false; }
  };
  dlg.showModal();
}
