'use strict';
/* =====================================================
   لندريا — صفحة المغسلة: إدارة الفروع (لصاحب المغسلة بس)
   - نموذج التشغيل: مبسط (شاشة وحدة) أو متعدد الأقسام، والأقسام المفعلة
   - الفروع على الخريطة، ولكل فرع موظفينه وصلاحيات أقسامهم
   (يعتمد على laundry.js: db، me، myFacility، myBranches، STEPS، SIMPLE_GROUPS)
   ===================================================== */

const MANAGE_PERM = ['manage', 'الإدارة', 'الإحصائيات والسجل وبلاغات المنشآت ورفض الطلبات'];
const STEP_HINTS = {
  receive: 'يستلم الطلبات الواصلة ويعدّل القطع',
  sort: 'يفرز القطع قبل الغسيل',
  wash: 'الغسيل والتجفيف',
  iron: 'كوي القطع',
  quality: 'يفحص القطع قبل التغليف',
  pack: 'يغلّف ويطبع الفاتورة',
  deliver: 'يسلّم الطلبات الجاهزة للمندوب',
};
// المبسط: صلاحيات الشاشة الموحدة (كل وحدة تشمل أقسام مرحلتها)
const SIMPLE_PERMS = [
  { key: 'receive', name: STAGES[0].name, perms: SIMPLE_GROUPS[0], hint: 'يستلم الطلبات الواصلة ويبدأ الغسيل' },
  { key: 'wash', name: STAGES[1].name, perms: SIMPLE_GROUPS[1], hint: 'ينقل الطلب من الغسيل للكوي' },
  { key: 'iron', name: STAGES[2].name, perms: SIMPLE_GROUPS[2], hint: 'يكوي ويغلّف ويطبع الفاتورة' },
  { key: 'deliver', name: 'التسليم', perms: ['deliver'], hint: STEP_HINTS.deliver },
];
const ALL_STEPS = STEPS.map(s => s.key);
// الوظائف (حسب مصفوفة الصلاحيات): تعبّي الصلاحيات، وتقدرون تعدّلونها بعدها
const TITLES = [
  { key: 'manager', name: 'المدير', perms: [...ALL_STEPS, 'manage'] },
  { key: 'supervisor', name: 'المشرف', perms: [...ALL_STEPS, 'manage'] },
  { key: 'general', name: 'الموظف الشامل', perms: ALL_STEPS },
  { key: 'receive', name: 'موظف الاستلام', perms: ['receive'], simple: SIMPLE_GROUPS[0] },
  { key: 'sort', name: 'موظف الفرز', perms: ['sort'], multiOnly: true },
  { key: 'wash', name: 'موظف الغسيل', perms: ['wash'] },
  { key: 'iron', name: 'موظف الكوي', perms: ['iron'], simple: SIMPLE_GROUPS[2], simpleName: 'موظف الكوي والتغليف' },
  { key: 'quality', name: 'موظف الجودة', perms: ['quality'], multiOnly: true },
  { key: 'pack', name: 'موظف التغليف', perms: ['pack'], multiOnly: true },
  { key: 'deliver', name: 'موظف التسليم', perms: ['deliver'] },
  { key: 'custom', name: 'مخصص', perms: null },
];
const titleName = k => {
  const t = TITLES.find(x => x.key === k);
  if (!t) return '—';
  return !isMulti() && t.simpleName ? t.simpleName : t.name;
};
const titlePerms = t => (!isMulti() && t.simple ? t.simple : t.perms);

/* ============ الصفحة ============ */

let branchesMounted = false;
function showBranchesPage() {
  renderOps();
  if (branchesMounted) return;
  branchesMounted = true;
  renderBranches($('#branchesBox'), {
    db,
    onChange: list => { const was = setupDone(); myBranches = list; afterSetupChange(was); },
    onAccounts: openStaffAccounts,
    accountsLabel: 'موظفين الفرع',
  });
}

/* ============ نموذج التشغيل ============ */

function renderOps() {
  const box = $('#opsBox');
  if (!myFacility) {
    box.innerHTML = `<section class="card ops-card"><div class="card-body"><p class="muted-note">كمّلوا <a href="#facility">بيانات المغسلة</a> أول، وبعدها تختارون طريقة التشغيل.</p></div></section>`;
    return;
  }
  const mode = myFacility.ops_mode || 'simple';
  const on = new Set(myFacility.ops_steps || ALL_STEPS);
  const locked = ['receive', 'wash', 'deliver'];
  box.innerHTML = `
    <form class="card ops-card" id="formOps" novalidate>
      <header class="card-head">
        <div><h3>إعدادات التشغيل</h3><p>كيف تشتغل مغسلتكم؟ الطلبات اللي في المغسلة تبقى في مكانها لو غيّرتوا.</p></div>
      </header>
      <div class="card-body">
        <div class="ops-modes" role="radiogroup" aria-label="نموذج التشغيل">
          <label class="perm-opt"><input type="radio" name="mode" value="simple"${mode === 'simple' ? ' checked' : ''}>
            <span><b>تشغيل مبسط (شاشة موحدة)</b><small>كل الطلبات في شاشة وحدة: ${SIMPLE_PERMS.map(x => x.name).join('، ')}.</small></span></label>
          <label class="perm-opt"><input type="radio" name="mode" value="multi"${mode === 'multi' ? ' checked' : ''}>
            <span><b>تشغيل متعدد الأقسام</b><small>كل قسم له عمود وموظفينه، والطلب ينتقل من قسم للثاني.</small></span></label>
        </div>
        <fieldset class="ops-steps" ${mode === 'multi' ? '' : 'hidden'}>
          <legend>مراحل التشغيل المفعلة</legend>
          <div class="perm-opts">${STEPS.map(s => `
            <label class="perm-opt"><input type="checkbox" name="step" value="${s.key}"${on.has(s.key) || locked.includes(s.key) ? ' checked' : ''}${locked.includes(s.key) ? ' disabled' : ''}>
              <span><b>${s.name}</b><small>${locked.includes(s.key) ? 'دايمًا مفعّلة' : STEP_HINTS[s.key]}</small></span></label>`).join('')}
          </div>
          <p class="ops-count">المراحل المفعلة: <b id="opsCount"></b></p>
        </fieldset>
        <p class="form-error" hidden></p>
        <div class="ops-foot"><button type="submit" class="btn btn-primary">${icon('check')}حفظ الإعدادات</button></div>
      </div>
    </form>`;
  const form = $('#formOps');
  const sync = () => {
    const multi = form.elements.mode.value === 'multi';
    $('.ops-steps', form).hidden = !multi;
    $('#opsCount').textContent = $$('input[name="step"]:checked', form).length;
  };
  form.addEventListener('change', sync);
  sync();
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('.form-error', form);
    const p_mode = form.elements.mode.value;
    const p_steps = $$('input[name="step"]:checked', form).map(x => x.value);
    if (p_mode === 'multi' && !p_steps.some(k => SIMPLE_GROUPS[2].includes(k))) {
      err.textContent = 'فعّلوا الكوي أو فحص الجودة أو التغليف';
      err.hidden = false;
      return;
    }
    await busy(e.submitter, async () => {
      try {
        const res = await rpc(db, 'laundry_set_ops', { p_mode, p_steps });
        Object.assign(myFacility, res);
        err.hidden = true;
        renderOps();
        renderAll();
        toast('تم حفظ إعدادات التشغيل ✓');
      } catch (ex) {
        err.textContent = errText(ex);
        err.hidden = false;
      }
    });
  });
}

/* ============ موظفين الفرع ============ */

let sbBranch = null;
let sbUsers = [];

// الصلاحيات اللي تنعرض حسب نموذج التشغيل: [مفتاح، الاسم، الوصف، الصلاحيات الفعلية]
function permOptions() {
  const steps = isMulti()
    ? enabledSteps().map(k => [k, STEP[k].name, STEP_HINTS[k], [k]])
    : SIMPLE_PERMS.map(x => [x.key, x.name, x.hint, x.perms]);
  return [...steps, [MANAGE_PERM[0], MANAGE_PERM[1], MANAGE_PERM[2], ['manage']]];
}
const hasOpt = (perms, opt) => opt[3].some(p => perms.includes(p));
// الوظيفة اللي تطابق الصلاحيات (أو «مخصص»)
function matchTitle(perms, current) {
  const same = t => t.perms && titlePerms(t).length === perms.length && titlePerms(t).every(p => perms.includes(p));
  const cur = TITLES.find(t => t.key === current);
  if (cur && same(cur)) return cur.key;
  return (TITLES.find(t => same(t) && (isMulti() || !t.multiOnly)) || { key: 'custom' }).key;
}

function ensureStaffDialog() {
  if ($('#dlgStaff')) return;
  document.body.insertAdjacentHTML('beforeend', `
    <dialog id="dlgStaff" class="dialog dialog-lg">
      <div class="dialog-body">
        <header class="dlg-head">
          <h2 id="sbTitle"></h2>
          <p>الموظف يدخل من نفس الصفحة، ويشوف طلبات الفرع بس، وعلى الأقسام اللي عنده صلاحيتها. ما يقدر يعدّل بيانات المغسلة أو الفروع.</p>
        </header>
        <div id="sbList" class="bu-list"></div>
        <div class="cred-box" id="sbCreds" hidden></div>
        <footer class="dlg-foot bu-actions" id="sbActions">
          <button type="button" class="btn btn-light" data-close>إغلاق</button>
          <button type="button" class="btn btn-primary" id="sbAddBtn">${icon('plus')}إضافة موظف</button>
        </footer>
        <form id="formStaff" class="bu-form" novalidate hidden>
          <h3>إضافة موظف للفرع</h3>
          <div class="form-grid">
            ${facField('name', 'الاسم', { req: true, max: 80 })}
            ${facField('username', 'اسم المستخدم', { req: true, ltr: true, max: 32, hint: 'إنجليزي صغير وأرقام' })}
            ${facField('phone', 'الجوال', { ltr: true, mode: 'tel', max: 20, ph: '05xxxxxxxx' })}
            ${facField('email', 'الإيميل', { ltr: true, mode: 'email', max: 150, hint: 'اختياري، لاستعادة كلمة المرور', ph: 'name@company.com' })}
            <label class="field full">
              <span>كلمة المرور * <span class="field-hint">8 أحرف على الأقل</span></span>
              <span class="input-row">
                <input name="password" type="password" class="input" dir="ltr" maxlength="72" autocomplete="new-password">
                <button type="button" class="btn btn-light btn-sm" data-gen>توليد</button>
              </span>
            </label>
            <label class="field full">
              <span>الوظيفة <span class="field-hint">تعبّي الصلاحيات، وتقدرون تعدّلونها</span></span>
              <select name="title" class="input"></select>
            </label>
            <div class="field full">
              <span>الصلاحيات * <span class="field-hint">الأقسام اللي يشوفها ويحرّك طلباتها</span></span>
              <div class="perm-opts" id="sbPerms"></div>
            </div>
          </div>
          <p class="form-error" hidden></p>
          <footer class="dlg-foot">
            <button type="button" class="btn btn-light" data-sb-cancel>إلغاء</button>
            <button type="submit" class="btn btn-primary">${icon('plus')}إضافة الموظف</button>
          </footer>
        </form>
      </div>
    </dialog>`);

  const form = $('#formStaff');
  $('#sbAddBtn').onclick = () => showStaffForm(true);
  $('[data-sb-cancel]', form).onclick = () => showStaffForm(false);
  $('[data-gen]', form).onclick = () => { form.elements.password.value = genPassword(); form.elements.password.type = 'text'; };
  // الوظيفة تعبّي الصلاحيات، وتعديل الصلاحيات يغيّر الوظيفة لـ«مخصص» لو ما طابقت
  form.elements.title.addEventListener('change', () => {
    const t = TITLES.find(x => x.key === form.elements.title.value);
    if (t?.perms) setFormPerms(titlePerms(t));
  });
  $('#sbPerms').addEventListener('change', () => {
    form.elements.title.value = matchTitle(readFormPerms(), form.elements.title.value);
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const f = form.elements;
    const err = $('.form-error', form);
    const body = {
      action: 'laundry_user_create',
      branch_id: sbBranch.id,
      name: f.name.value.trim(),
      username: f.username.value.trim().toLowerCase(),
      phone: normDigits(f.phone.value).trim(),
      email: f.email.value.trim().toLowerCase(),
      password: f.password.value,
      title: f.title.value,
      perms: readFormPerms(),
    };
    const errors = [];
    if (!body.name) errors.push({ name: 'name', msg: 'اكتبوا الاسم' });
    if (!/^[a-z0-9._-]{3,32}$/.test(body.username)) errors.push({ name: 'username', msg: ERRORS.BAD_USERNAME });
    if (body.phone && !/^(05\d{8}|\+?9665\d{8})$/.test(body.phone)) errors.push({ name: 'phone', msg: 'رقم الجوال مثل 05xxxxxxxx' });
    if (body.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) errors.push({ name: 'email', msg: 'الإيميل غير صحيح' });
    if (body.password.length < 8) errors.push({ name: 'password', msg: ERRORS.BAD_PASSWORD });
    if (!body.perms.length) errors.push({ el: $('#sbPerms'), msg: ERRORS.BAD_PERMS });
    if (showFieldErrors(form, errors, err)) return;
    if (!body.email) delete body.email;
    await busy(e.submitter, async () => {
      try {
        await callFunction(db, body);
        showStaffCreds(body.username, body.password, `تم إنشاء حساب ${body.name} ✓`);
        showStaffForm(false);
        await loadStaff();
        $('#sbCreds').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } catch (ex) {
        if (errCode(ex) === 'USERNAME_TAKEN') showFieldErrors(form, [{ name: 'username', msg: ERRORS.USERNAME_TAKEN }], err);
        else { err.textContent = errText(ex); err.hidden = false; }
      }
    });
  });

  $('#sbList').addEventListener('click', async e => {
    const row = e.target.closest('[data-uid]');
    const u = row && sbUsers.find(x => x.id === row.dataset.uid);
    if (!u) return;
    const chip = e.target.closest('[data-perm]');
    if (chip) {
      const opt = permOptions().find(o => o[0] === chip.dataset.perm);
      let perms = (u.laundry_perms || []).filter(p => !opt[3].includes(p));
      if (!hasOpt(u.laundry_perms || [], opt)) perms = [...perms, ...opt[3]];
      if (!perms.length) { toast('لازم يبقى للحساب صلاحية وحدة على الأقل'); return; }
      await busy(chip, async () => {
        try {
          await rpc(db, 'laundry_set_user_perms', { p_user: u.id, p_perms: perms, p_title: matchTitle(perms, u.laundry_title) });
          await loadStaff();
          toast('تم تعديل الصلاحيات ✓');
        } catch (ex) { toast(errText(ex)); }
      });
      return;
    }
    const sel = e.target.closest('[data-title]');
    if (sel) return;   // تغيير الوظيفة من القائمة (change تحت)
    const btn = e.target.closest('[data-sb]');
    if (!btn) return;
    if (btn.dataset.sb === 'pass') {
      const ok = await confirmAsk('كلمة مرور جديدة', `نسوي كلمة مرور جديدة لحساب ${u.name}؟ القديمة ما تشتغل بعدها.`, 'سوّ كلمة مرور جديدة');
      if (!ok) return;
      const password = genPassword();
      await busy(btn, async () => {
        try {
          await callFunction(db, { action: 'laundry_user_update', id: u.id, password });
          showStaffCreds(u.username, password, `كلمة المرور الجديدة لحساب ${u.name}`);
        } catch (ex) { toast(errText(ex)); }
      });
    } else {
      if (u.active) {
        const ok = await confirmAsk('إيقاف الحساب', `إيقاف حساب ${u.name}؟ ما يقدر يدخل لين تفعّلونه.`, 'إيقاف');
        if (!ok) return;
      }
      await busy(btn, async () => {
        try {
          await callFunction(db, { action: 'laundry_user_update', id: u.id, active: !u.active });
          await loadStaff();
          toast(u.active ? `تم إيقاف حساب ${u.name}` : `تم تفعيل حساب ${u.name} ✓`);
        } catch (ex) { toast(errText(ex)); }
      });
    }
  });
  // تغيير الوظيفة من الجدول: تتعبّى صلاحياتها
  $('#sbList').addEventListener('change', async e => {
    const sel = e.target.closest('[data-title]');
    const u = sel && sbUsers.find(x => x.id === sel.closest('[data-uid]').dataset.uid);
    if (!u) return;
    const t = TITLES.find(x => x.key === sel.value);
    const perms = t?.perms ? titlePerms(t) : (u.laundry_perms || []);
    try {
      await rpc(db, 'laundry_set_user_perms', { p_user: u.id, p_perms: perms, p_title: t?.key || 'custom' });
      await loadStaff();
      toast('تم تعديل الوظيفة ✓');
    } catch (ex) { toast(errText(ex)); sel.value = u.laundry_title || 'custom'; }
  });
}

function titleOptions(selected) {
  return TITLES.filter(t => isMulti() || !t.multiOnly)
    .map(t => `<option value="${t.key}"${t.key === selected ? ' selected' : ''}>${titleName(t.key)}</option>`).join('');
}

function setFormPerms(perms) {
  $('#sbPerms').innerHTML = permOptions().map(o => `
    <label class="perm-opt"><input type="checkbox" name="perm" value="${o[0]}"${hasOpt(perms, o) ? ' checked' : ''}><span><b>${o[1]}</b><small>${o[2]}</small></span></label>`).join('');
}
function readFormPerms() {
  const opts = permOptions();
  return [...new Set($$('#sbPerms input[name="perm"]:checked').flatMap(x => opts.find(o => o[0] === x.value)[3]))];
}

// فتح/قفل نموذج الإضافة (لما ينفتح يختفي زر «إضافة موظف»)
function showStaffForm(open) {
  const form = $('#formStaff');
  if (!open) {
    form.reset();
    clearFieldErrors(form);
    form.elements.password.type = 'password';
  } else {
    form.elements.title.innerHTML = titleOptions('general');
    setFormPerms(titlePerms(TITLES.find(t => t.key === 'general')));
    form.elements.password.value = genPassword();
    form.elements.password.type = 'text';
  }
  form.hidden = !open;
  $('#sbActions').hidden = open;
  if (open) { form.scrollIntoView({ block: 'start', behavior: 'smooth' }); setTimeout(() => form.elements.name.focus({ preventScroll: true }), 250); }
}

function showStaffCreds(username, password, title) {
  const box = $('#sbCreds');
  const msg = `${title}\nالرابط: ${location.href.split('#')[0]}\nاسم المستخدم: ${username}\nكلمة المرور: ${password}`;
  box.innerHTML = `<div>${esc(msg)}</div><button type="button" class="btn btn-light btn-sm mt">${icon('copy')}نسخ</button>`;
  box.hidden = false;
  $('button', box).onclick = () => copyText(msg);
}

async function loadStaff() {
  const { data, error } = await db.from('profiles').select('*')
    .eq('role', 'laundry_staff').eq('branch_id', sbBranch.id).order('created_at');
  if (error) { toast(errText(error)); return; }
  sbUsers = data;
  const opts = permOptions();
  $('#sbList').innerHTML = data.length ? `
    <div class="table-wrap"><table class="table">
      <thead><tr><th>الاسم</th><th>اسم المستخدم</th><th>الوظيفة</th><th>الصلاحيات</th><th>الحالة</th><th></th></tr></thead>
      <tbody>${data.map(u => {
        const perms = u.laundry_perms || [];
        return `
        <tr data-uid="${u.id}" class="${u.active ? '' : 'row-off'}">
          <td>${esc(u.name)}${u.phone ? `<div class="cell-sub" dir="ltr">${esc(u.phone)}</div>` : ''}</td>
          <td><span dir="ltr">${esc(u.username)}</span>${u.email ? `<div class="cell-sub" dir="ltr">${esc(u.email)}</div>` : ''}</td>
          <td><select class="input input-sm" data-title aria-label="الوظيفة">${titleOptions(u.laundry_title || 'custom')}</select></td>
          <td><div class="perm-chips">${opts.map(o => {
            const on = hasOpt(perms, o);
            return `<button type="button" class="perm-chip${on ? ' on' : ''}" data-perm="${o[0]}" aria-pressed="${on}" title="اضغطوا لتشغيل أو إيقاف الصلاحية">${icon(on ? 'check' : 'x')}${o[1]}</button>`;
          }).join('')}</div></td>
          <td><span class="status-dot ${u.active ? '' : 'off'}">${u.active ? 'نشط' : 'موقوف'}</span></td>
          <td><div class="cell-actions">
            <button type="button" class="btn btn-light btn-sm" data-sb="pass">${icon('key')}كلمة مرور جديدة</button>
            <button type="button" class="btn btn-light btn-sm${u.active ? ' br-off' : ''}" data-sb="toggle">${icon('power')}${u.active ? 'إيقاف الحساب' : 'تفعيل الحساب'}</button>
          </div></td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>` : '<p class="muted-note">ما فيه موظفين في هذا الفرع بعد. اضغطوا «إضافة موظف».</p>';
}

function openStaffAccounts(b) {
  ensureStaffDialog();
  sbBranch = b;
  $('#sbTitle').textContent = `موظفين ${b.name}`;
  $('#sbCreds').hidden = true;
  showStaffForm(false);
  $('#sbList').innerHTML = '<p class="muted-note">جاري التحميل…</p>';
  $('#dlgStaff').showModal();
  loadStaff();
}
