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
    submit.disabled = true;
    err.hidden = true;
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
      result.hidden = false;
      result.innerHTML = `<div class="obx-bar"><span>تم إنشاء الرابط ✓ ينتهي ${esc(fmtFull(Date.parse(data.expires_at)))}، وينفع مرة وحدة.</span></div>
        <label class="field"><span>رابط الدعوة</span><input class="input" dir="ltr" readonly value="${esc(link.href)}" id="inviteUrl"></label>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button type="button" class="btn btn-primary" style="flex:1" id="inviteCopy">${icon('copy')}نسخ الرابط</button>
          <a class="btn btn-light" style="flex:1" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(waText)}">إرسال واتساب</a>
        </div>`;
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
