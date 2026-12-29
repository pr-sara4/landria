'use strict';
/* =====================================================
   لوحة لندريا: المناديب
   لندريا تدير المناديب (مو المغاسل): إضافة مندوب لمغسلة، تعديل بياناته، نقله لمغسلة ثانية،
   كلمة مرور جديدة، وإيقاف/تفعيل. المندوب يدخل من تطبيق المناديب ويشوف طلبات مغسلته بس.
   الشوف بصلاحية «المغاسل» (laundries)، والتعديل بـ laundries.edit
   ===================================================== */

Pages.drivers = {
  icon: 'truck',
  group: 'التشغيل',
  title: () => 'المناديب',
  sub: () => 'مناديب لندريا: كل مندوب يتبع مغسلة، ويستلم ويوصّل طلباتها من تطبيق المناديب',
  allowed: () => has('laundries'),
  f: { q: '', laundry: '', status: '' },
  rows: [],
  laundries: [],
  open: new Map(),   // المندوب ← عدد مشاويره المفتوحة

  async show(el) {
    this.el = el;
    const canEdit = has('laundries.edit');
    $('#pageTools').innerHTML = canEdit ? `<button type="button" class="btn btn-primary" id="btnNewDriver">${icon('plus')}إضافة مندوب</button>` : '';
    if (canEdit) $('#btnNewDriver').onclick = () => this.form(null);
    el.innerHTML = skeleton(2);
    await this.load();
    this.draw();
  },
  async refresh() { await this.load(); this.draw(); },

  async load() {
    const [d, l, f, o] = await Promise.all([
      db.from('profiles').select('id,name,username,phone,active,created_at,laundry_id').eq('role', 'driver').order('created_at', { ascending: false }).limit(5000),
      db.from('profiles').select('id,name,active').eq('role', 'admin').is('org_id', null).limit(5000),
      db.from('facilities').select('id,brand_name').limit(5000),
      db.from('orders').select('pickup_driver_id,return_driver_id').is('cancelled_at', null).is('delivered_at', null).limit(5000),
    ]);
    for (const r of [d, l]) if (r.error) throw r.error;
    const brand = new Map((f.data || []).map(x => [x.id, x.brand_name]));
    this.laundries = l.data.map(x => ({ id: x.id, active: x.active, name: brand.get(x.id) || x.name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    this.open = new Map();
    for (const r of o.data || []) for (const id of [r.pickup_driver_id, r.return_driver_id]) if (id) this.open.set(id, (this.open.get(id) || 0) + 1);
    this.rows = d.data;
  },
  laundryName(id) { return this.laundries.find(x => x.id === id)?.name || '—'; },

  draw() {
    const f = this.f, all = this.rows, q = norm(f.q);
    const canEdit = has('laundries.edit');
    const rows = all.filter(x => (!f.laundry || x.laundry_id === f.laundry)
      && (!f.status || (f.status === 'active' ? x.active : !x.active))
      && (!q || norm(`${x.name} ${x.username} ${x.phone || ''} ${this.laundryName(x.laundry_id)}`).includes(q)))
      .sort((a, b) => Number(b.active) - Number(a.active));
    const busyCount = all.filter(x => this.open.get(x.id)).length;
    const kpis = [
      kpi({ ic: 'truck', label: 'المناديب', value: fmtNum(all.length), foot: `${fmtNum(all.filter(x => x.active).length)} نشط` }),
      kpi({ ic: 'clock', label: 'عندهم مشاوير الحين', value: fmtNum(busyCount) }),
      kpi({ ic: 'washer', label: 'مغاسل فيها مناديب', value: fmtNum(new Set(all.filter(x => x.active).map(x => x.laundry_id)).size), foot: `من ${fmtNum(this.laundries.length)} مغسلة` }),
    ].join('');
    const body = rows.map(x => `<tr data-uid="${x.id}" class="${x.active ? '' : 'row-off'}">
        <td><span class="cell-name">${esc(x.name)}</span><span class="sub-cell" dir="ltr" style="text-align:start">@${esc(x.username)}</span></td>
        <td data-label="الجوال">${telLink(x.phone)}</td>
        <td data-label="المغسلة">${esc(this.laundryName(x.laundry_id))}</td>
        <td data-label="مشاوير مفتوحة">${fmtNum(this.open.get(x.id) || 0)}</td>
        <td>${x.active ? '<span class="badge done">نشط</span>' : '<span class="badge off">موقوف</span>'}</td>
        <td>${canEdit ? `<div class="head-actions" style="flex-wrap:nowrap">
          <button type="button" class="icon-btn" data-edit title="تعديل" aria-label="تعديل">${icon('edit')}</button>
          <button type="button" class="icon-btn" data-pass title="كلمة مرور جديدة" aria-label="كلمة مرور جديدة">${icon('key')}</button>
          <button type="button" class="btn btn-light btn-sm${x.active ? ' br-off' : ''}" data-toggle>${icon('power')}${x.active ? 'إيقاف' : 'تفعيل'}</button>
        </div>` : ''}</td>
      </tr>`).join('');

    this.el.innerHTML = `
      <div class="kpi-grid">${kpis}</div>
      <div class="a-row"><section class="card a-card"><div class="card-body">
        <div class="toolbar">
          <div class="search-box">${icon('search')}<input class="input" id="dQ" type="search" placeholder="ابحثوا بالاسم أو اسم المستخدم أو الجوال" value="${esc(f.q)}"></div>
          <select class="input" id="dLaundry">${optionsHTML(this.laundries.map(l => [l.id, l.name]), f.laundry, 'كل المغاسل')}</select>
          <select class="input" id="dStatus">${optionsHTML([['active', 'النشطين'], ['off', 'الموقوفين']], f.status, 'كل الحالات')}</select>
          <span class="grow"></span><span class="count">${rows.length} من ${all.length}</span>
        </div>
        ${rows.length ? `<div class="table-wrap"><table class="table h-table"><thead><tr><th>المندوب</th><th>الجوال</th><th>المغسلة</th><th>مشاوير مفتوحة</th><th>الحالة</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`
          : emptyHTML('truck', all.length ? 'ما فيه نتائج' : 'ما فيه مناديب بعد', all.length ? 'غيّروا الفلتر' : (canEdit ? 'اضغطوا «إضافة مندوب»' : ''))}
      </div></section></div>`;

    const q$ = $('#dQ', this.el);
    q$.oninput = () => { f.q = q$.value; this.draw(); const n = $('#dQ', this.el); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
    $('#dLaundry', this.el).onchange = e => { f.laundry = e.target.value; this.draw(); };
    $('#dStatus', this.el).onchange = e => { f.status = e.target.value; this.draw(); };
    $$('tr[data-uid]', this.el).forEach(tr => {
      const x = this.rows.find(y => y.id === tr.dataset.uid);
      tr.addEventListener('click', async e => {
        if (e.target.closest('[data-edit]')) { this.form(x); return; }
        if (e.target.closest('[data-pass]')) { this.newPassword(x); return; }
        const t = e.target.closest('[data-toggle]');
        if (!t) return;
        const trips = this.open.get(x.id) || 0;
        const ok = await confirmAsk(x.active ? 'إيقاف المندوب؟' : 'تفعيل المندوب؟',
          x.active ? `${x.name} ما راح يقدر يدخل تطبيق المناديب.${trips ? ` عنده ${fmtNum(trips)} مشوار مفتوح، تأكدوا إن أحد ثاني بيكمّله.` : ''}` : `${x.name} بيرجع يدخل تطبيق المناديب.`,
          x.active ? 'إيقاف' : 'تفعيل');
        if (!ok) return;
        await busy(t, async () => {
          try { await callFunction(db, { action: 'driver_update', id: x.id, active: !x.active }); await this.refresh(); toast(x.active ? `تم إيقاف ${x.name}` : `تم تفعيل ${x.name} ✓`); }
          catch (ex) { toast(errText(ex)); }
        });
      });
    });
  },

  // إضافة مندوب أو تعديله (الاسم، الجوال، المغسلة)
  form(u) {
    const laundries = this.laundries.filter(l => l.active || l.id === u?.laundry_id).map(l => [l.id, l.name]);
    openView(`
      <form id="formDriver" novalidate>
        <header class="dlg-head"><h2>${u ? 'تعديل: ' + esc(u.name) : 'إضافة مندوب'}</h2>
          <p>${u ? 'عدّلوا بياناته، أو انقلوه لمغسلة ثانية (لو ما عنده مشوار مفتوح).' : 'المندوب يدخل بهالبيانات في تطبيق المناديب، ويشوف طلبات المغسلة اللي تختارونها بس.'}</p></header>
        <div class="form-grid" style="margin-top:14px">
          <label class="field"><span>الاسم *</span><input name="name" class="input" maxlength="80" value="${esc(u?.name || '')}"></label>
          <label class="field"><span>الجوال</span><input name="phone" class="input" dir="ltr" inputmode="tel" maxlength="20" placeholder="05xxxxxxxx" value="${esc(u?.phone || '')}"></label>
          <label class="field full"><span>المغسلة *</span><select name="laundry" class="input">${optionsHTML(laundries, u?.laundry_id || '', 'اختاروا المغسلة')}</select></label>
          ${u ? '' : `
          <label class="field"><span>اسم المستخدم * <span class="field-hint">إنجليزي صغير وأرقام</span></span><input name="username" class="input" dir="ltr" maxlength="32" autocapitalize="none" spellcheck="false" autocomplete="off"></label>
          <label class="field"><span>كلمة المرور * <span class="field-hint">8 أحرف على الأقل</span></span>
            <div class="input-row"><input name="password" class="input" dir="ltr" type="text" autocomplete="new-password" maxlength="72" value="${genPassword()}"><button type="button" class="btn btn-light btn-sm" id="drGen">توليد</button></div></label>`}
        </div>
        <p class="form-error" id="drErr" hidden></p>
        <div class="dlg-actions" style="margin-top:18px">
          <button class="btn btn-primary btn-lg" type="submit">${icon('check')}${u ? 'حفظ' : 'إضافة المندوب'}</button>
          <button class="btn btn-light btn-lg" type="button" data-close>إلغاء</button>
        </div>
      </form>`);
    const form = $('#formDriver');
    const f = form.elements;
    $('#drGen')?.addEventListener('click', () => { f.password.value = genPassword(); });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const err = $('#drErr');
      const body = { name: f.name.value.trim(), phone: normDigits(f.phone.value).trim(), laundry_id: f.laundry.value };
      const errors = [];
      if (!body.name) errors.push({ name: 'name', msg: 'اكتبوا اسم المندوب' });
      if (body.phone && !/^(05\d{8}|\+?9665\d{8})$/.test(body.phone)) errors.push({ name: 'phone', msg: 'رقم الجوال مثل 05xxxxxxxx' });
      if (!body.laundry_id) errors.push({ name: 'laundry', msg: 'اختاروا المغسلة اللي يتبعها' });
      if (!u) {
        body.username = f.username.value.trim().toLowerCase();
        body.password = f.password.value;
        if (!/^[a-z0-9._-]{3,32}$/.test(body.username)) errors.push({ name: 'username', msg: ERRORS.BAD_USERNAME });
        if (body.password.length < 8) errors.push({ name: 'password', msg: ERRORS.BAD_PASSWORD });
      }
      if (showFieldErrors(form, errors, err)) return;
      await busy(e.submitter, async () => {
        try {
          if (u) {
            const patch = { action: 'driver_update', id: u.id, name: body.name, phone: body.phone };
            if (body.laundry_id !== u.laundry_id) patch.laundry_id = body.laundry_id;
            await callFunction(db, patch);
            $('#dlgView').close();
            toast('تم حفظ التعديلات ✓');
            await this.refresh();
            return;
          }
          await callFunction(db, { action: 'driver_create', ...body });
          await this.refresh();
          this.credentials(body.name, body.username, body.password, this.laundryName(body.laundry_id));
        } catch (ex) {
          if (errCode(ex) === 'USERNAME_TAKEN') showFieldErrors(form, [{ name: 'username', msg: ERRORS.USERNAME_TAKEN }], err);
          else { err.textContent = errText(ex); err.hidden = false; }
        }
      });
    });
  },

  async newPassword(x) {
    const ok = await confirmAsk('كلمة مرور جديدة؟', `بنولّد كلمة مرور جديدة لـ ${x.name}. القديمة ما تشتغل بعدها.`, 'توليد');
    if (!ok) return;
    const pw = genPassword();
    try { await callFunction(db, { action: 'driver_update', id: x.id, password: pw }); }
    catch (ex) { toast(errText(ex)); return; }
    this.credentials(x.name, x.username, pw, this.laundryName(x.laundry_id), true);
  },

  // بيانات الدخول بعد الإضافة أو كلمة المرور الجديدة (ما تنعرض مرة ثانية)
  credentials(name, username, password, laundry, reset = false) {
    const msg = `السلام عليكم ${name}، هذي بيانات دخولكم في تطبيق مناديب لندريا (${laundry}):\nاسم المستخدم: ${username}\nكلمة المرور: ${password}`;
    openView(`
      <div class="dlg-head"><h2>${reset ? 'كلمة المرور الجديدة ✓' : 'تمت إضافة المندوب ✓'}</h2><p>أرسلوها للمندوب (واتساب مثلًا). كلمة المرور ما تنعرض مرة ثانية.</p></div>
      <dl class="dv-grid" style="margin-top:16px">${dvRow('الاسم', esc(name))}${dvRow('المغسلة', esc(laundry))}${dvRow('اسم المستخدم', `<b dir="ltr">${esc(username)}</b>`)}${dvRow('كلمة المرور', `<b dir="ltr">${esc(password)}</b>`)}${dvRow('الدخول', 'من تطبيق المناديب')}</dl>
      <div class="dv-actions"><button type="button" class="btn btn-primary" id="drCopy">${icon('copy')}نسخ الرسالة</button><button type="button" class="btn btn-light" data-close>إغلاق</button></div>`);
    $('#drCopy').onclick = () => copyText(msg);
  },
};
