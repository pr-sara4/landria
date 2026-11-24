'use strict';
/* =====================================================
   الفريق والصلاحيات، الأسعار، المالية
   ===================================================== */

const genPassword = () => {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), b => chars[b % chars.length]).join('');
};

/* ============ الفريق ============ */
Pages.team = {
  icon: 'shield',
  group: 'الإدارة',
  title: () => 'الفريق والصلاحيات',
  sub: () => 'حسابات فريق لاندريا، وكل شخص وش يقدر يشوف ويسوي',
  allowed: () => has('team'),
  users: [],

  async show(el) {
    this.el = el;
    $('#pageTools').innerHTML = `<button type="button" class="btn btn-primary" id="btnNewStaff">${icon('plus')}إضافة عضو</button>`;
    $('#btnNewStaff').onclick = () => this.form(null);
    el.innerHTML = skeleton(2);
    await this.load();
    this.draw();
  },
  async load() {
    const { data, error } = await db.from('profiles').select('*').eq('role', 'staff').order('created_at');
    if (error) throw error;
    this.users = data;
  },
  draw() {
    const u = this.users;
    const kpis = [
      kpi({ ic: 'users', label: 'أعضاء الفريق', value: fmtNum(u.length), foot: `${fmtNum(u.filter(x => x.active).length)} نشط` }),
      kpi({ ic: 'target', label: 'باحثون ميدانيون', value: fmtNum(u.filter(x => (x.staff_perms || []).includes('field')).length), tone: ['#e0f2fe', '#0369a1'] }),
      kpi({ ic: 'shield', label: 'مدراء النظام', value: fmtNum(u.filter(x => (x.staff_perms || []).includes('team')).length), tone: ['#ede9fe', '#6d28d9'] }),
    ].join('');
    const rows = u.map(x => `<tr data-uid="${x.id}">
      <td><span class="cell-name">${esc(x.name)}</span><span class="sub-cell" dir="ltr" style="text-align:start">@${esc(x.username)}</span></td>
      <td data-label="المسمى">${esc(x.staff_title || '—')}${x.email ? `<span class="sub-cell" dir="ltr" style="text-align:start">${esc(x.email)}</span>` : ''}</td>
      <td><div class="perm-chips">${PERM_ORDER.map(p => {
        const on = (x.staff_perms || []).includes(p);
        const locked = x.id === me.id && p === 'team';
        return `<button type="button" class="perm-chip${on ? ' on' : ''}" data-perm="${p}" aria-pressed="${on}" title="${esc(PERM_INFO[p][1])}"${locked ? ' disabled style="opacity:.6;cursor:not-allowed"' : ''}>${icon(on ? 'check' : 'x')}${esc(PERM_INFO[p][0])}</button>`;
      }).join('')}</div></td>
      <td>${x.active ? '<span class="badge done">نشط</span>' : '<span class="badge off">موقوف</span>'}</td>
      <td><div class="head-actions" style="flex-wrap:nowrap">
        <button type="button" class="icon-btn" data-edit title="تعديل / كلمة مرور جديدة" aria-label="تعديل">${icon('edit')}</button>
        ${x.id === me.id ? '' : `<button type="button" class="icon-btn" data-toggle title="${x.active ? 'إيقاف' : 'تفعيل'}" aria-label="${x.active ? 'إيقاف' : 'تفعيل'}">${icon('power')}</button>`}
      </div></td></tr>`).join('');

    this.el.innerHTML = `
      <div class="kpi-grid c3">${kpis}</div>
      <div class="a-row"><section class="card a-card"><div class="card-body">
        <p class="note-box" style="margin-bottom:12px">اضغط على أي صلاحية لتشغيلها أو إيقافها. التغيير يمشي على طول، وما يحتاج الشخص يعيد الدخول.</p>
        <div class="table-wrap"><table class="table team-table h-table"><thead><tr><th>العضو</th><th>المسمى</th><th>الصلاحيات</th><th>الحالة</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      </div></section></div>`;

    $$('tr[data-uid]', this.el).forEach(tr => {
      const x = this.users.find(y => y.id === tr.dataset.uid);
      tr.addEventListener('click', async e => {
        const chip = e.target.closest('[data-perm]');
        if (chip && !chip.disabled) {
          const set = new Set(x.staff_perms || []);
          set.has(chip.dataset.perm) ? set.delete(chip.dataset.perm) : set.add(chip.dataset.perm);
          if (!set.size) { toast('لازم يبقى للعضو صلاحية وحدة على الأقل'); return; }
          await busy(chip, async () => {
            try {
              await callFunction(db, { action: 'staff_update', id: x.id, perms: PERM_ORDER.filter(p => set.has(p)) });
              await this.load(); this.draw(); toast('تم تعديل الصلاحيات ✓');
            } catch (ex) { toast(errText(ex)); }
          });
          return;
        }
        if (e.target.closest('[data-edit]')) { this.form(x); return; }
        const t = e.target.closest('[data-toggle]');
        if (t) {
          const ok = await confirmAsk(x.active ? 'إيقاف الحساب؟' : 'تفعيل الحساب؟', x.active ? `${x.name} ما راح يقدر يدخل لوحة الإدارة.` : `${x.name} بيرجع يدخل.`, x.active ? 'إيقاف' : 'تفعيل');
          if (!ok) return;
          await busy(t, async () => {
            try { await callFunction(db, { action: 'staff_update', id: x.id, active: !x.active }); await this.load(); this.draw(); toast('تم التحديث ✓'); }
            catch (ex) { toast(errText(ex)); }
          });
        }
      });
    });
  },

  // نموذج الإضافة والتعديل (نفس النافذة)
  form(u) {
    const permBoxes = PERM_ORDER.map(p => `<label class="perm-opt"><input type="checkbox" name="perm" value="${p}"${(u?.staff_perms || (u ? [] : ['field'])).includes(p) ? ' checked' : ''}${u && u.id === me.id && p === 'team' ? ' disabled' : ''}><span><b>${esc(PERM_INFO[p][0])}</b><small>${esc(PERM_INFO[p][1])}</small></span></label>`).join('');
    openView(`
      <form id="formStaff" novalidate>
        <header class="dlg-head"><h2>${u ? 'تعديل: ' + esc(u.name) : 'إضافة عضو للفريق'}</h2>
          <p>${u ? 'عدّل البيانات، أو حط كلمة مرور جديدة.' : 'يدخل بالحساب هذا من صفحة لوحة الإدارة.'}</p></header>
        <div class="form-grid">
          <label class="field"><span>الاسم *</span><input name="name" class="input" maxlength="80" value="${esc(u?.name || '')}"></label>
          <label class="field"><span>المسمى الوظيفي</span><input name="title" class="input" maxlength="60" placeholder="مثال: باحث ميداني" value="${esc(u?.staff_title || '')}"></label>
          <label class="field"><span>الإيميل * <span class="field-hint">لاستعادة كلمة المرور</span></span><input name="email" class="input" dir="ltr" inputmode="email" maxlength="150" value="${esc(u?.email || '')}"></label>
          <label class="field"><span>الجوال</span><input name="phone" class="input" dir="ltr" inputmode="tel" maxlength="20" value="${esc(u?.phone || '')}"></label>
          <label class="field"><span>اسم المستخدم * <span class="field-hint">إنجليزي صغير وأرقام</span></span><input name="username" class="input" dir="ltr" maxlength="32" autocapitalize="none" value="${esc(u?.username || '')}"${u ? ' readonly' : ''}></label>
          <label class="field"><span>${u ? 'كلمة مرور جديدة <span class="field-hint">اتركها فاضية لو ما تبي تغيّرها</span>' : 'كلمة المرور * <span class="field-hint">8 أحرف على الأقل</span>'}</span>
            <div class="input-row"><input name="password" class="input" dir="ltr" type="password" autocomplete="new-password" maxlength="72"><button type="button" class="btn btn-light btn-sm" id="stGen">توليد</button></div></label>
        </div>
        <div class="field mt"><span>الصلاحيات *</span>
          <div class="presets" id="stPresets">${Object.entries(PRESETS).map(([k, p]) => `<button type="button" class="btn btn-light btn-sm" data-preset="${k}">${esc(p.label)}</button>`).join('')}</div></div>
        <div class="perm-grid mt-s" style="margin-top:10px" id="stPerms">${permBoxes}</div>
        <p class="form-error" id="stErr" hidden></p>
        <div class="dlg-actions" style="margin-top:18px">
          <button class="btn btn-primary btn-lg" type="submit">${icon('check')}${u ? 'حفظ' : 'إضافة العضو'}</button>
          <button class="btn btn-light btn-lg" type="button" data-close>إلغاء</button>
        </div>
      </form>`);
    const form = $('#formStaff');
    $('#stGen').onclick = () => { form.password.value = genPassword(); form.password.type = 'text'; };
    $('#stPresets').onclick = e => {
      const b = e.target.closest('[data-preset]');
      if (!b) return;
      const set = new Set(PRESETS[b.dataset.preset].perms);
      $$('input[name="perm"]', form).forEach(x => { if (!x.disabled) x.checked = set.has(x.value); });
      if (!form.elements.title.value && b.dataset.preset !== 'owner') form.elements.title.value = PRESETS[b.dataset.preset].label;
    };
    form.onsubmit = async e => {
      e.preventDefault();
      const err = $('#stErr');
      const f = form.elements;
      const perms = $$('input[name="perm"]', form).filter(x => x.checked || x.disabled).map(x => x.value);
      const body = { name: f.name.value.trim(), title: f.title.value.trim(), email: f.email.value.trim().toLowerCase(), phone: normDigits(f.phone.value).trim(), perms };
      const errors = [];
      if (!body.name) errors.push({ name: 'name', msg: 'اكتب الاسم' });
      if (!mailOk(body.email)) errors.push({ name: 'email', msg: body.email ? 'الإيميل غير صحيح' : 'اكتب الإيميل' });
      if (body.phone && !phoneOk(body.phone)) errors.push({ name: 'phone', msg: 'رقم الجوال مثل 05xxxxxxxx' });
      const pass = f.password.value;
      if (!u) {
        body.username = f.username.value.trim().toLowerCase();
        if (!/^[a-z0-9._-]{3,32}$/.test(body.username)) errors.push({ name: 'username', msg: ERRORS.BAD_USERNAME });
        if (pass.length < 8) errors.push({ name: 'password', msg: ERRORS.BAD_PASSWORD });
      } else if (pass && pass.length < 8) errors.push({ name: 'password', msg: ERRORS.BAD_PASSWORD });
      if (!perms.length) errors.push({ el: $('#stPerms'), msg: 'اختر صلاحية وحدة على الأقل' });
      if (showFieldErrors(form, errors, err)) return;
      if (pass) body.password = pass;
      await busy(e.submitter, async () => {
        try {
          if (u) await callFunction(db, { action: 'staff_update', id: u.id, ...body });
          else await callFunction(db, { action: 'staff_create', ...body });
          await this.load(); this.draw();
          if (!u) {
            $('#viewBody').innerHTML = `
              <div class="dlg-head"><h2>تم إنشاء الحساب ✓</h2><p>أعطِ العضو هذي البيانات. كلمة المرور ما تنعرض مرة ثانية.</p></div>
              <dl class="dv-grid" style="margin-top:16px">${dvRow('الاسم', esc(body.name))}${dvRow('اسم المستخدم', `<b dir="ltr">${esc(body.username)}</b>`)}${dvRow('كلمة المرور', `<b dir="ltr">${esc(pass)}</b>`)}${dvRow('رابط الدخول', `<span dir="ltr">${esc(location.href.split('#')[0])}</span>`)}</dl>
              <div class="dv-actions"><button type="button" class="btn btn-primary" id="stCopy">${icon('copy')}نسخ البيانات</button><button type="button" class="btn btn-light" data-close>إغلاق</button></div>`;
            $('#stCopy').onclick = () => copyText(`لوحة إدارة لاندريا\nالرابط: ${location.href.split('#')[0]}\nاسم المستخدم: ${body.username}\nكلمة المرور: ${pass}`).then(() => toast('تم النسخ ✓'));
          } else { $('#dlgView').close(); toast('تم الحفظ ✓'); }
        } catch (ex) {
          if (errCode(ex) === 'USERNAME_TAKEN') showFieldErrors(form, [{ name: 'username', msg: ERRORS.USERNAME_TAKEN }], err);
          else { err.textContent = errText(ex); err.hidden = false; }
        }
      });
    };
  },
};

/* ============ الأسعار ============ */
Pages.prices = {
  icon: 'coins',
  group: 'المالية',
  title: () => 'الأسعار',
  sub: () => 'سعر القطعة لكل صنف، وإعدادات الطلب المستعجل',
  allowed: () => has('prices'),
  items: [],
  settings: { urgent_multiplier: 1.5, urgent_hours: 6 },

  async show(el) {
    this.el = el;
    el.innerHTML = skeleton(2);
    await this.load();
    this.draw();
  },
  async load() {
    const [i, s] = await Promise.all([
      db.from('price_items').select('id,name,price,sort').order('sort').order('id'),
      db.from('app_settings').select('urgent_multiplier,urgent_hours').eq('id', 1).maybeSingle(),
    ]);
    if (i.error) throw i.error;
    this.items = i.data.map(x => ({ ...x, price: x.price == null ? null : Number(x.price) }));
    if (s.data) this.settings = { urgent_multiplier: Number(s.data.urgent_multiplier), urgent_hours: Number(s.data.urgent_hours) };
  },
  draw() {
    const noPrice = this.items.filter(x => x.price == null).length;
    const mult = this.settings.urgent_multiplier;
    this.el.innerHTML = `
      <div class="a-row r-21" style="margin-top:0">
        <section class="card a-card">
          <header class="card-head"><div><h3>${icon('coins')}أسعار الأصناف</h3><p>${this.items.length} صنف${noPrice ? ` · ${noPrice} بدون سعر` : ' · كلها مسعّرة'}</p></div></header>
          <div class="card-body">
            <p class="note-box">السعر يتحسب وقت إنشاء الطلب، فالطلبات القديمة ما تتغير. الصنف بدون سعر يخلي الطلب «بانتظار التسعير».</p>
            <form id="formPrices" novalidate>
              <div class="price-head"><span>الصنف</span><span>سعر القطعة (ر.س)</span><span>مستعجل</span></div>
              ${this.items.map(x => `<div class="price-row" data-id="${x.id}">
                <input class="input" name="name" value="${esc(x.name)}" maxlength="60" aria-label="اسم الصنف">
                <input class="input" name="price" dir="ltr" inputmode="decimal" value="${x.price == null ? '' : x.price}" placeholder="بدون سعر" aria-label="سعر ${esc(x.name)}">
                <span class="unit num" data-urgent>${x.price == null ? '—' : fmtNum(Math.round(x.price * mult * 100) / 100)}</span></div>`).join('')}
              <p class="form-error" id="prErr" hidden></p>
              <div style="margin-top:16px"><button class="btn btn-primary" type="submit">${icon('check')}حفظ الأسعار</button></div>
            </form>
            <form id="formNewItem" class="input-row" style="margin-top:22px;padding-top:18px;border-top:1px solid var(--line)" novalidate>
              <input class="input" name="name" placeholder="صنف جديد (مثال: بطانية)" maxlength="60" aria-label="اسم الصنف الجديد">
              <input class="input" name="price" dir="ltr" inputmode="decimal" placeholder="السعر (اختياري)" style="max-width:150px" aria-label="سعر الصنف الجديد">
              <button class="btn btn-light" type="submit">${icon('plus')}إضافة صنف</button>
            </form>
          </div>
        </section>
        <section class="card a-card">
          <header class="card-head"><div><h3>${icon('bolt')}الطلب المستعجل</h3><p>يطبق على كل الطلبات المستعجلة</p></div></header>
          <div class="card-body">
            <form id="formUrgent" novalidate class="set-grid" style="grid-template-columns:minmax(0,1fr)">
              <label class="field"><span>مضاعف السعر <span class="field-hint">مثال: 1.5 = زيادة 50%</span></span><input class="input" name="mult" dir="ltr" inputmode="decimal" value="${mult}"></label>
              <label class="field"><span>مدة التسليم <span class="field-hint">بالساعات</span></span><input class="input" name="hours" dir="ltr" inputmode="numeric" value="${this.settings.urgent_hours}"></label>
              <p class="form-error" id="urErr" hidden></p>
              <div><button class="btn btn-primary" type="submit">${icon('check')}حفظ الإعدادات</button></div>
            </form>
          </div>
        </section>
      </div>`;

    const form = $('#formPrices');
    form.addEventListener('input', e => {
      if (e.target.name !== 'price') return;
      const row = e.target.closest('.price-row');
      const v = toPrice(e.target.value);
      $('[data-urgent]', row).textContent = Number.isFinite(v) ? fmtNum(Math.round(v * this.settings.urgent_multiplier * 100) / 100) : '—';
      e.target.classList.remove('invalid');
    });
    form.onsubmit = async e => {
      e.preventDefault();
      const err = $('#prErr');
      const changes = [];
      let bad = false;
      for (const row of $$('.price-row', form)) {
        const old = this.items.find(x => x.id === Number(row.dataset.id));
        const name = $('[name=name]', row).value.trim();
        const raw = $('[name=price]', row).value.trim();
        const price = raw === '' ? null : toPrice(raw);
        const pInput = $('[name=price]', row);
        pInput.classList.remove('invalid');
        if (!name || (raw !== '' && !(price >= 0 && price <= 100000))) { bad = true; (name ? pInput : $('[name=name]', row)).classList.add('invalid'); continue; }
        if (name !== old.name || price !== old.price) changes.push({ id: old.id, name, price });
      }
      if (bad) { err.textContent = 'راجع الخانات الحمراء: السعر رقم من 0 إلى 100000، والاسم ما يكون فاضي'; err.hidden = false; return; }
      err.hidden = true;
      if (!changes.length) { toast('ما فيه تغييرات للحفظ'); return; }
      await busy(e.submitter, async () => {
        try {
          for (const c of changes) {
            const { error } = await db.from('price_items').update({ name: c.name, price: c.price }).eq('id', c.id);
            if (error) throw error;
          }
          toast(`تم حفظ ${changes.length} تغيير ✓`);
          await this.load(); this.draw();
        } catch (ex) { err.textContent = errText(ex); err.hidden = false; }
      });
    };
    $('#formNewItem').onsubmit = async e => {
      e.preventDefault();
      const f = e.target.elements;
      const name = f.name.value.trim();
      const raw = f.price.value.trim();
      const price = raw === '' ? null : toPrice(raw);
      if (!name) { toast('اكتب اسم الصنف'); f.name.focus(); return; }
      if (raw !== '' && !(price >= 0 && price <= 100000)) { toast('السعر غير صحيح'); return; }
      if (this.items.some(x => norm(x.name) === norm(name))) { toast('هذا الصنف موجود'); return; }
      await busy(e.submitter, async () => {
        try {
          const { error } = await db.from('price_items').insert({ name, price, sort: Math.max(-1, ...this.items.map(x => x.sort)) + 1 });
          if (error) throw error;
          toast('تمت إضافة الصنف ✓');
          await this.load(); this.draw();
        } catch (ex) { toast(errText(ex)); }
      });
    };
    $('#formUrgent').onsubmit = async e => {
      e.preventDefault();
      const f = e.target.elements, err = $('#urErr');
      const m = toPrice(f.mult.value), h = toInt(f.hours.value);
      if (!(m >= 1 && m <= 5)) { err.textContent = 'المضاعف رقم من 1 إلى 5'; err.hidden = false; return; }
      if (!(h >= 1 && h <= 72)) { err.textContent = 'مدة التسليم من 1 إلى 72 ساعة'; err.hidden = false; return; }
      err.hidden = true;
      await busy(e.submitter, async () => {
        try {
          const { error } = await db.from('app_settings').update({ urgent_multiplier: m, urgent_hours: h }).eq('id', 1);
          if (error) throw error;
          toast('تم حفظ إعدادات المستعجل ✓');
          await this.load(); this.draw();
        } catch (ex) { err.textContent = errText(ex); err.hidden = false; }
      });
    };
  },
};

/* ============ المالية ============ */
Pages.finance = {
  icon: 'wallet',
  group: 'المالية',
  title: () => 'المالية',
  sub: () => 'الفواتير الشهرية للمنشآت، وتسجيل السداد',
  allowed: () => has('finance'),
  rows: [],
  f: { status: '', month: '', q: '' },

  async show(el) {
    this.el = el;
    el.innerHTML = skeleton(3);
    await this.load();
    this.draw();
  },
  async refresh() { await this.load(); this.draw(); },
  async load() { this.rows = (await rpc(db, 'staff_finance')).map(r => ({ ...r, amount: Number(r.amount), key: `${r.hotel_id}|${r.month}` })); },
  draw() {
    const f = this.f, all = this.rows, q = norm(f.q);
    const unpaid = all.filter(r => !r.paid), paid = all.filter(r => r.paid);
    const months = [...new Set(all.map(r => r.month))];
    const rows = all.filter(r => (!f.status || (f.status === 'paid') === r.paid) && (!f.month || r.month === f.month) && (!q || norm(r.name).includes(q)));
    const sum = a => a.reduce((s, r) => s + r.amount, 0);
    const pend = a => a.reduce((s, r) => s + nz(r.pending), 0);

    const kpis = [
      kpi({ ic: 'wallet', label: 'المستحق غير المسدد', value: sum(unpaid) || !pend(unpaid) ? fmtNum(sum(unpaid)) : '<span style="font-size:19px">بانتظار التسعير</span>', unit: sum(unpaid) || !pend(unpaid) ? 'ر.س' : '', foot: `${fmtNum(unpaid.length)} فاتورة${pend(unpaid) ? ` · ${pend(unpaid)} طلب بانتظار التسعير` : ''}`, tone: ['#fdf1dc', '#a35b00'] }),
      kpi({ ic: 'checkCircle', label: 'المسدد', value: fmtNum(sum(paid)), unit: 'ر.س', foot: `${fmtNum(paid.length)} فاتورة`, tone: ['#e6f6e6', '#1d7a3a'] }),
      kpi({ ic: 'receipt', label: 'الفواتير الشهرية', value: fmtNum(all.length), foot: `${fmtNum(months.length)} شهر` }),
      kpi({ ic: 'tag', label: 'طلبات بانتظار التسعير', value: fmtNum(pend(all)), foot: pend(all) ? 'حدد الأسعار من صفحة الأسعار' : 'كل الطلبات مسعّرة', tone: pend(all) ? ['#fdeceb', '#b42318'] : ['#e6f6e6', '#1d7a3a'] }),
    ].join('');

    const body = rows.map(r => `<tr>
      <td><span class="cell-name">${esc(r.name)}</span>${r.facility_type ? `<span class="sub-cell">${esc(FACILITY_TYPES[r.facility_type] || r.facility_type)}</span>` : ''}</td>
      <td data-label="الشهر">${esc(fmtMonthKey(r.month))}</td>
      <td data-label="الطلبات" class="num">${r.orders}</td><td data-label="القطع" class="num">${fmtNum(r.pieces)}</td>
      <td data-label="المبلغ" class="num">${r.pending && !r.amount ? '<span class="muted">بانتظار التسعير</span>' : fmtMoney(r.amount) + (r.pending ? `<span class="sub-cell">+ ${r.pending} بانتظار التسعير</span>` : '')}</td>
      <td>${r.paid ? `<span class="badge done">${icon('checkCircle')}مسددة</span>` : `<span class="badge wait">${icon('clock')}غير مسددة</span>`}</td>
      <td><button type="button" class="btn btn-sm ${r.paid ? 'btn-light' : 'btn-primary'}" data-key="${r.key}">${r.paid ? 'إلغاء السداد' : 'تسجيل السداد'}</button></td></tr>`).join('');

    this.el.innerHTML = `
      <div class="kpi-grid">${kpis}</div>
      <div class="a-row">${cardHTML({
        title: 'الطلبات المسلّمة شهريًا', ic: 'chart', sub: 'مقسومة حسب حالة سداد الفاتورة', id: 'finCard',
        tools: `<div class="seg sm"><button type="button" class="active" data-view="chart">رسم</button><button type="button" data-view="table">جدول</button></div>`,
        body: `<div class="chart-box sm"><canvas id="cvFin" role="img" aria-label="الطلبات المسلمة شهريا حسب السداد"></canvas></div><div class="view-table"></div>`,
      })}</div>
      <div class="a-row"><section class="card a-card"><div class="card-body">
        <div class="toolbar">
          <div class="search-box">${icon('search')}<input class="input" id="fQ" type="search" placeholder="ابحث باسم المنشأة" value="${esc(f.q)}"></div>
          <select class="input" id="fStatus"><option value="">كل الفواتير</option><option value="unpaid"${f.status === 'unpaid' ? ' selected' : ''}>غير مسددة</option><option value="paid"${f.status === 'paid' ? ' selected' : ''}>مسددة</option></select>
          <select class="input" id="fMonth"><option value="">كل الشهور</option>${months.map(m => `<option value="${m}"${f.month === m ? ' selected' : ''}>${esc(fmtMonthKey(m))}</option>`).join('')}</select>
          <span class="grow"></span>
          <button type="button" class="btn btn-light btn-sm" id="fCsv">${icon('download')}تصدير CSV</button>
        </div>
        ${rows.length ? `<div class="table-wrap"><table class="table h-table"><thead><tr><th>المنشأة</th><th>الشهر</th><th>الطلبات</th><th>القطع</th><th>المبلغ</th><th>الحالة</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`
          : emptyHTML('receipt', all.length ? 'ما فيه نتائج' : 'ما فيه فواتير بعد', all.length ? 'غيّر الفلتر' : 'الفاتورة تطلع لما ينسلم أول طلب')}
      </div></section></div>`;

    // الرسم: مجموع الطلبات لكل شهر (مسدد / غير مسدد)
    const ms = [...months].sort().slice(-12);
    const by = (m, p) => all.filter(r => r.month === m && r.paid === p).reduce((s, r) => s + r.orders, 0);
    if (ms.length) {
      drawChart('fin', $('#cvFin'), {
        type: 'bar',
        data: { labels: ms.map(fmtMonthKey), datasets: [
          { label: 'غير مسددة', data: ms.map(m => by(m, false)), backgroundColor: '#2a78d6', borderColor: '#fff', borderWidth: 2, borderRadius: 4, maxBarThickness: 46 },
          { label: 'مسددة', data: ms.map(m => by(m, true)), backgroundColor: '#1baf7a', borderColor: '#fff', borderWidth: 2, borderRadius: 4, maxBarThickness: 46 },
        ] },
        options: (() => { const o = baseChartOptions({ suffix: ' طلب' }); o.scales.x.stacked = true; o.scales.y.stacked = true; return o; })(),
      });
      $('#finCard .view-table').innerHTML = dataTable(['الشهر', 'غير مسددة', 'مسددة'], [...ms].reverse().map(m => [fmtMonthKey(m), by(m, false), by(m, true)]));
    } else { $('#finCard .chart-box').innerHTML = '<p class="rank-empty">ما فيه بيانات بعد</p>'; }
    $$('[data-view]', this.el).forEach(b => b.addEventListener('click', () => {
      const card = b.closest('.a-card');
      card.classList.toggle('show-table', b.dataset.view === 'table');
      $$('[data-view]', card).forEach(x => x.classList.toggle('active', x === b));
    }));

    const q$ = $('#fQ', this.el);
    q$.oninput = () => { f.q = q$.value; this.draw(); const n = $('#fQ', this.el); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
    $('#fStatus', this.el).onchange = e => { f.status = e.target.value; this.draw(); };
    $('#fMonth', this.el).onchange = e => { f.month = e.target.value; this.draw(); };
    $('#fCsv', this.el).onclick = () => downloadCSV(`landria-invoices-${todayStr()}.csv`, ['المنشأة', 'الشهر', 'الطلبات', 'القطع', 'المبلغ', 'بانتظار التسعير', 'الحالة'],
      rows.map(r => [r.name, fmtMonthKey(r.month), r.orders, r.pieces, r.amount, r.pending, r.paid ? 'مسددة' : 'غير مسددة']));
    $$('[data-key]', this.el).forEach(b => {
      b.onclick = async () => {
        const r = this.rows.find(x => x.key === b.dataset.key);
        const ok = await confirmAsk(r.paid ? 'إلغاء تسجيل السداد؟' : 'تسجيل السداد؟', `${r.name} — ${fmtMonthKey(r.month)}`, r.paid ? 'إلغاء السداد' : 'تسجيل');
        if (!ok) return;
        await busy(b, async () => {
          try { await rpc(db, 'staff_set_paid', { p_hotel: r.hotel_id, p_month: r.month, p_paid: !r.paid }); await this.load(); this.draw(); toast('تم التحديث ✓'); }
          catch (ex) { toast(errText(ex)); }
        });
      };
    });
  },
};

/* ============ المصروفات ============ */
const EXP_CAT = { salaries: 'رواتب', marketing: 'تسويق وإعلانات', rent: 'إيجار', transport: 'نقل ومناديب', tech: 'تقنية واشتراكات', other: 'أخرى' };

Pages.expenses = {
  icon: 'receipt',
  group: 'المالية',
  title: () => 'المصروفات',
  sub: () => 'مصروفات لاندريا الشهرية، وتدخل في حساب صافي الأرباح',
  allowed: () => has('finance'),
  rows: [],
  month: '',

  async show(el) {
    this.el = el;
    el.innerHTML = skeleton(2);
    await this.load();
    this.draw();
  },
  async load() {
    const { data, error } = await db.from('expenses').select('*').order('spent_on', { ascending: false }).order('id', { ascending: false }).limit(2000);
    if (error) throw error;
    this.rows = data.map(r => ({ ...r, amount: Number(r.amount) }));
  },
  draw() {
    const all = this.rows;
    const mk = d => String(d).slice(0, 7);
    const nowKey = mk(todayStr());
    const prevKey = mk(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 15).toISOString());
    const months = [...new Set([nowKey, ...all.map(r => mk(r.spent_on))])].sort().reverse();
    if (!this.month || !months.includes(this.month)) this.month = nowKey;
    const rows = all.filter(r => mk(r.spent_on) === this.month);
    const total = a => a.reduce((s, r) => s + r.amount, 0);
    const cur = total(rows), prev = total(all.filter(r => mk(r.spent_on) === prevKey));
    const byCat = Object.keys(EXP_CAT).map(k => ({ name: EXP_CAT[k], n: Math.round(total(rows.filter(r => r.category === k))) })).filter(x => x.n > 0).sort((x, y) => y.n - x.n);
    const mName = key => fmtMonthKey(key + '-01');
    const kpis = [
      kpi({ ic: 'receipt', label: `مصروفات ${mName(this.month)}`, value: fmtNum(cur), unit: 'ر.س', foot: this.month === nowKey ? monthDelta(cur, prev, MONTH_AR[Number(prevKey.slice(5)) - 1], true) : '' }),
      kpi({ ic: 'layers', label: 'عدد القيود', value: fmtNum(rows.length) }),
      kpi({ ic: 'tag', label: 'أكبر بند', value: byCat[0] ? esc(byCat[0].name) : '—', foot: byCat[0] ? fmtMoney(byCat[0].n) : '' }),
    ].join('');
    const body = rows.map(r => `<tr>
      <td data-label="التاريخ" class="h-date">${fmtDay(r.spent_on)}</td>
      <td><span class="tag">${esc(EXP_CAT[r.category] || r.category)}</span></td>
      <td data-label="المبلغ" class="num">${fmtMoney(r.amount)}</td>
      <td data-label="ملاحظة">${esc(r.note || '—')}</td>
      <td><button type="button" class="icon-btn" data-del="${r.id}" title="حذف" aria-label="حذف">${icon('trash')}</button></td></tr>`).join('');

    this.el.innerHTML = `
      <div class="kpi-grid c3">${kpis}</div>
      <div class="a-row r-21">
        <section class="card a-card"><header class="card-head"><div><h3>${icon('receipt')}قيود ${esc(mName(this.month))}</h3></div>
          <div class="card-tools"><select class="input" id="exMonth" style="width:auto;padding:7px 10px">${months.map(m => `<option value="${m}"${m === this.month ? ' selected' : ''}>${esc(mName(m))}</option>`).join('')}</select></div></header>
          <div class="card-body">
            ${rows.length ? `<div class="table-wrap"><table class="table h-table"><thead><tr><th>التاريخ</th><th>البند</th><th>المبلغ</th><th>ملاحظة</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`
              : emptyHTML('receipt', 'ما فيه مصروفات مسجلة', 'أضف أول مصروف من النموذج')}
          </div></section>
        <div style="display:flex;flex-direction:column;gap:14px;min-width:0">
          <section class="card a-card"><header class="card-head"><div><h3>${icon('plus')}إضافة مصروف</h3></div></header>
            <div class="card-body"><form id="formExp" novalidate class="set-grid" style="grid-template-columns:minmax(0,1fr)">
              <label class="field"><span>التاريخ</span><input class="input" type="date" name="date" dir="ltr" value="${todayStr()}"></label>
              <label class="field"><span>البند</span><select class="input" name="cat">${Object.entries(EXP_CAT).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
              <label class="field"><span>المبلغ (ر.س)</span><input class="input" name="amount" dir="ltr" inputmode="decimal" placeholder="0"></label>
              <label class="field"><span>ملاحظة <span class="field-hint">اختياري</span></span><input class="input" name="note" maxlength="200"></label>
              <p class="form-error" id="exErr" hidden></p>
              <div><button class="btn btn-primary" type="submit">${icon('check')}حفظ المصروف</button></div>
            </form></div></section>
          ${cardHTML({ title: 'المصروفات حسب البند', ic: 'chart', sub: mName(this.month), body: rank(byCat, { unit: 'ر.س', emptyText: 'ما فيه مصروفات في هذا الشهر' }) })}
        </div>
      </div>`;

    $('#exMonth', this.el).onchange = e => { this.month = e.target.value; this.draw(); };
    $('#formExp', this.el).onsubmit = async e => {
      e.preventDefault();
      const f = e.target.elements, err = $('#exErr', this.el);
      const amount = toPrice(f.amount.value);
      if (!f.date.value) { err.textContent = 'اختر التاريخ'; err.hidden = false; return; }
      if (!(amount > 0 && amount <= 100000000)) { err.textContent = 'اكتب مبلغ صحيح أكبر من صفر'; err.hidden = false; return; }
      err.hidden = true;
      await busy(e.submitter, async () => {
        try {
          const { error } = await db.from('expenses').insert({ spent_on: f.date.value, category: f.cat.value, amount, note: f.note.value.trim() || null, created_by: me.id });
          if (error) throw error;
          toast('تم حفظ المصروف ✓');
          this.month = mk(f.date.value);
          await this.load(); this.draw();
        } catch (ex) { err.textContent = errText(ex); err.hidden = false; }
      });
    };
    $$('[data-del]', this.el).forEach(b => {
      b.onclick = async () => {
        const r = this.rows.find(x => x.id === Number(b.dataset.del));
        const ok = await confirmAsk('حذف المصروف؟', `${EXP_CAT[r.category]} — ${fmtMoney(r.amount)}`, 'حذف');
        if (!ok) return;
        await busy(b, async () => {
          try {
            const { error } = await db.from('expenses').delete().eq('id', r.id);
            if (error) throw error;
            toast('تم الحذف'); await this.load(); this.draw();
          } catch (ex) { toast(errText(ex)); }
        });
      };
    });
  },
};
