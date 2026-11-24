'use strict';
/* =====================================================
   إدارة الأقسام، إدارة الفروع، الأدوار والصلاحيات، تقارير الأداء
   ===================================================== */

const staffOptions = () => Meta.staff.filter(s => s.active).map(s => [s.id, s.name]);

/* ============ الأقسام ============ */
Pages.departments = {
  icon: 'layers',
  group: 'الإدارة',
  title: () => 'إدارة الأقسام',
  sub: () => 'كل قسم له مدير وموظفين وصلاحيات حسب أدوارهم',
  allowed: () => has('departments'),

  async show(el) {
    this.el = el;
    $('#pageTools').innerHTML = has('departments.create') ? `<button type="button" class="btn btn-primary" id="btnNewDept">${icon('plus')}إضافة قسم</button>` : '';
    if (has('departments.create')) $('#btnNewDept').onclick = () => this.form(null);
    el.innerHTML = skeleton(3);
    await loadMeta();
    this.draw();
  },
  draw() {
    const cards = Meta.depts.map(d => {
      const members = Meta.staff.filter(s => s.staff_dept === d.id);
      const mgr = staffOf(d.manager_id);
      const roles = [...new Set(members.map(m => roleOf(m.staff_role)?.name || 'مخصص'))];
      return `<div class="dept-card">
        <div class="dc-top"><h3>${icon('layers')}${esc(d.name)}</h3>
          ${!d.active ? '<span class="badge off">موقوف</span>' : members.length ? '<span class="badge done">نشط</span>' : '<span class="badge off">بدون موظفين</span>'}</div>
        <div class="dc-sub">مدير القسم: ${esc(mgr?.name || 'شاغر')}</div>
        <div class="dc-val">${members.length} <small style="font-size:14px;font-weight:500;color:var(--ink-3)">موظف</small></div>
        <div class="dc-sub">الأدوار: ${esc(roles.join('، ') || '—')}</div>
        <div class="dc-actions">
          ${has('team') ? `<button type="button" class="btn btn-light btn-sm" data-members="${d.id}">عرض الموظفين</button>` : ''}
          ${has('departments.edit') ? `<button type="button" class="btn btn-light btn-sm" data-edit="${d.id}">${icon('edit')}تعديل</button>` : ''}</div></div>`;
    }).join('');
    this.el.innerHTML = Meta.depts.length ? `<div class="dept-grid">${cards}</div>` : `<div class="card">${emptyHTML('layers', 'ما فيه أقسام بعد')}</div>`;
    $$('[data-members]', this.el).forEach(b => { b.onclick = () => { Pages.team.f.dept = b.dataset.members; Pages.team.f.role = ''; location.hash = '#team'; }; });
    $$('[data-edit]', this.el).forEach(b => { b.onclick = () => this.form(deptOf(Number(b.dataset.edit))); });
  },
  form(d) {
    openView(`
      <form id="formDept" novalidate>
        <header class="dlg-head"><h2>${d ? 'تعديل قسم' : 'قسم جديد'}</h2></header>
        <div class="form-grid">
          <label class="field"><span>اسم القسم *</span><input name="name" class="input" maxlength="60" value="${esc(d?.name || '')}"></label>
          <label class="field"><span>مدير القسم</span><select name="mgr" class="input">${optionsHTML(staffOptions(), d?.manager_id || '', 'شاغر')}</select></label>
          ${d ? `<label class="field full"><label class="toggle-opt"><input type="checkbox" name="active"${d.active ? ' checked' : ''}>القسم نشط</label></label>` : ''}
        </div>
        <p class="form-error" id="dpErr" hidden></p>
        <div class="dlg-actions" style="margin-top:18px"><button class="btn btn-primary btn-lg" type="submit">${icon('check')}${d ? 'حفظ' : 'إنشاء القسم'}</button><button class="btn btn-light btn-lg" type="button" data-close>إلغاء</button></div>
      </form>`);
    const form = $('#formDept');
    form.onsubmit = async e => {
      e.preventDefault();
      const f = form.elements, err = $('#dpErr');
      const name = f.name.value.trim();
      if (name.length < 2) { err.textContent = 'اكتب اسم القسم'; err.hidden = false; return; }
      if (Meta.depts.some(x => x.id !== d?.id && norm(x.name) === norm(name))) { err.textContent = 'هذا القسم موجود'; err.hidden = false; return; }
      const row = { name, manager_id: f.mgr.value || null, ...(d ? { active: f.active.checked } : {}) };
      await busy(e.submitter, async () => {
        const { error } = d ? await db.from('staff_departments').update(row).eq('id', d.id) : await db.from('staff_departments').insert(row);
        if (error) { err.textContent = errText(error); err.hidden = false; return; }
        $('#dlgView').close(); toast(d ? 'تم الحفظ ✓' : `انضاف قسم ${name} ✓`);
        await loadMeta(); this.draw();
      });
    };
  },
};

/* ============ الفروع ============ */
Pages.branches = {
  icon: 'building',
  group: 'الإدارة',
  title: () => 'إدارة الفروع',
  sub: () => 'فروع لاندريا ومديرينها، وكل فرع وش المناطق اللي يخدمها',
  allowed: () => has('branches'),
  zones: [],

  async show(el) {
    this.el = el;
    $('#pageTools').innerHTML = has('branches.create') ? `<button type="button" class="btn btn-primary" id="btnNewBr">${icon('plus')}إضافة فرع</button>` : '';
    if (has('branches.create')) $('#btnNewBr').onclick = () => this.form(null);
    el.innerHTML = skeleton(2);
    await this.load();
    this.draw();
  },
  async load() {
    await loadMeta();
    this.zones = has('zones') ? ((await db.from('coverage_zones').select('id,branch_id,active')).data || []) : null;
  },
  draw() {
    const rows = Meta.lbranches.map(b => {
      const mgr = staffOf(b.manager_id);
      const staff = Meta.staff.filter(s => s.staff_branch === b.id).length;
      const zs = this.zones ? this.zones.filter(z => z.branch_id === b.id) : null;
      return `<tr>
        <td class="h-id" dir="ltr" style="text-align:start">${lbCode(b)}</td>
        <td><span class="cell-name">${esc(b.name)}</span>${b.hq ? '<span class="sub-cell">المركز الرئيسي للإدارة</span>' : ''}</td>
        <td data-label="المدينة">${esc(b.city)}</td>
        <td data-label="مدير الفرع">${esc(mgr?.name || 'شاغر')}</td>
        <td data-label="الموظفين" class="num">${staff}</td>
        <td data-label="المناطق" class="num">${zs ? `${zs.filter(z => z.active).length} / ${zs.length}` : '—'}</td>
        <td>${b.status === 'active' ? '<span class="badge done">يعمل</span>' : '<span class="badge wait">قيد التجهيز</span>'}</td>
        <td><div class="head-actions" style="flex-wrap:nowrap">
          ${has('branches.edit') && b.status === 'setup' ? `<button type="button" class="btn btn-sm btn-primary" data-run="${b.id}">تشغيل الفرع</button>` : ''}
          ${has('team') ? `<button type="button" class="btn btn-sm btn-light" data-staff="${b.id}">الموظفين</button>` : ''}
          ${has('branches.edit') ? `<button type="button" class="icon-btn" data-edit="${b.id}" title="تعديل" aria-label="تعديل">${icon('edit')}</button>` : ''}</div></td></tr>`;
    }).join('');
    this.el.innerHTML = `
      <div class="kpi-grid c3">
        ${kpi({ ic: 'building', label: 'الفروع', value: fmtNum(Meta.lbranches.length), foot: `${fmtNum(Meta.lbranches.filter(b => b.status === 'active').length)} تعمل` })}
        ${kpi({ ic: 'clock', label: 'قيد التجهيز', value: fmtNum(Meta.lbranches.filter(b => b.status === 'setup').length) })}
        ${kpi({ ic: 'users', label: 'موظفين مربوطين بفروع', value: fmtNum(Meta.staff.filter(s => s.staff_branch).length) })}
      </div>
      <div class="a-row"><section class="card a-card"><div class="card-body">
        <div class="table-wrap"><table class="table h-table"><thead><tr><th>الرقم</th><th>الفرع</th><th>المدينة</th><th>مدير الفرع</th><th>الموظفين</th><th>المناطق (مفعّلة / الكل)</th><th>الحالة</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      </div></section></div>`;
    $$('[data-edit]', this.el).forEach(b => { b.onclick = () => this.form(lbOf(Number(b.dataset.edit))); });
    $$('[data-staff]', this.el).forEach(b => { b.onclick = () => { Pages.team.f = { q: '', dept: '', role: '', branch: b.dataset.staff }; location.hash = '#team'; }; });
    $$('[data-run]', this.el).forEach(b => {
      b.onclick = async () => {
        const br = lbOf(Number(b.dataset.run));
        await busy(b, async () => {
          const { error } = await db.from('landria_branches').update({ status: 'active' }).eq('id', br.id);
          if (error) { toast(errText(error)); return; }
          toast(`اشتغل فرع ${br.name} ✓`); await this.load(); this.draw();
        });
      };
    });
  },
  form(b) {
    openView(`
      <form id="formBr" novalidate>
        <header class="dlg-head"><h2>${b ? 'تعديل فرع' : 'فرع جديد'}</h2></header>
        <div class="form-grid">
          <label class="field"><span>اسم الفرع *</span><input name="name" class="input" maxlength="60" value="${esc(b?.name || '')}"></label>
          <label class="field"><span>المدينة</span><select name="city" class="input">${optionsHTML(['الرياض', 'جدة', 'الدمام'].map(c => [c, c]), b?.city || 'الرياض')}</select></label>
          <label class="field"><span>مدير الفرع</span><select name="mgr" class="input">${optionsHTML(staffOptions(), b?.manager_id || '', 'شاغر')}</select></label>
          ${b ? `<label class="field"><span>الحالة</span><select name="status" class="input">${optionsHTML([['active', 'يعمل'], ['setup', 'قيد التجهيز']], b.status)}</select></label>` : ''}
        </div>
        <p class="form-error" id="brErr" hidden></p>
        <div class="dlg-actions" style="margin-top:18px"><button class="btn btn-primary btn-lg" type="submit">${icon('check')}${b ? 'حفظ' : 'إضافة الفرع'}</button><button class="btn btn-light btn-lg" type="button" data-close>إلغاء</button></div>
      </form>`);
    const form = $('#formBr');
    form.onsubmit = async e => {
      e.preventDefault();
      const f = form.elements, err = $('#brErr');
      const name = f.name.value.trim();
      if (name.length < 2) { err.textContent = 'اكتب اسم الفرع'; err.hidden = false; return; }
      if (Meta.lbranches.some(x => x.id !== b?.id && norm(x.name) === norm(name))) { err.textContent = 'هذا الفرع موجود'; err.hidden = false; return; }
      const row = { name, city: f.city.value, manager_id: f.mgr.value || null, ...(b ? { status: f.status.value } : {}) };
      await busy(e.submitter, async () => {
        const { error } = b ? await db.from('landria_branches').update(row).eq('id', b.id) : await db.from('landria_branches').insert(row);
        if (error) { err.textContent = errText(error); err.hidden = false; return; }
        $('#dlgView').close(); toast(b ? 'تم الحفظ ✓' : `انضاف فرع ${name} (قيد التجهيز) ✓`);
        await this.load(); this.draw();
      });
    };
  },
};

/* ============ الأدوار والصلاحيات ============ */
// وصف مختصر لكل قسم + أيقونته (عشان الصفحة تنقرأ بسهولة)
const SEC_META = {
  overview: ['chart', 'الأرقام والرسوم البيانية للمنصة'],
  zones: ['map', 'وين نخدم، وحدود المناطق وتفعيلها'],
  laundries: ['washer', 'المغاسل المسجلة وأداؤها وإيقافها'],
  facilities: ['building', 'الفنادق والمطاعم والمنشآت المسجلة'],
  orders: ['cart', 'كل طلبات المنصة وتفاصيلها'],
  finance: ['wallet', 'الفواتير الشهرية وتسجيل السداد'],
  expenses: ['receipt', 'مصروفات لاندريا وصافي الأرباح'],
  prices: ['coins', 'أسعار الأصناف وإعدادات المستعجل'],
  research: ['target', 'رصد كل الباحثين وأداءهم'],
  field: ['pin', 'يرصد المغاسل ويتابع رصداته بنفسه'],
  team: ['users', 'حسابات الموظفين وبياناتهم'],
  hr: ['clock', 'حضور الموظفين وطلبات الإجازة'],
  departments: ['layers', 'أقسام الشركة ومديريها'],
  branches: ['building', 'فروع لاندريا ومديريها'],
  roles: ['shield', 'الأدوار وصلاحيات كل دور'],
  reports: ['gauge', 'تقارير الأداء والتصدير'],
};
const SEC_LEVEL = (sec, perms) => {
  const all = Object.values(sec[3]), on = all.filter(p => perms.includes(p));
  if (!on.length) return ['none', 'بدون وصول'];
  if (on.length === all.length) return ['full', all.length === 1 ? 'مسموح' : 'صلاحية كاملة'];
  if (on.length === 1 && sec[3].v && on[0] === sec[3].v) return ['view', 'عرض فقط'];
  return ['part', 'جزئي'];
};

Pages.roles = {
  icon: 'shield',
  group: 'الإدارة',
  title: () => 'الأدوار والصلاحيات',
  sub: () => 'اختر دور، وحدد وش يقدر يشوف ويسوي في كل قسم. التغيير يتطبق على كل موظفي الدور فورًا',
  allowed: () => has('roles'),
  sel: null,
  q: '',

  async show(el) {
    this.el = el;
    el.innerHTML = skeleton(2);
    await loadMeta();
    if (!roleOf(this.sel)) this.sel = (Meta.roles.find(r => !r.locked) || Meta.roles[0])?.key;
    this.draw();
  },

  async save(role, set, btn) {
    if (!set.size) { toast('لازم يبقى للدور صلاحية وحدة على الأقل'); return; }
    await busy(btn, async () => {
      try {
        await rpc(db, 'staff_save_role', { p_key: role.key, p_perms: [...set] });
        await loadMeta(); this.draw();
        toast(`تم تعديل صلاحيات ${role.name} ✓`);
      } catch (ex) { toast(errText(ex)); }
    });
  },

  draw() {
    const role = roleOf(this.sel);
    if (!role) { this.el.innerHTML = `<div class="card">${emptyHTML('shield', 'ما فيه أدوار')}</div>`; return; }
    const canEdit = has('roles.edit') && !role.locked;
    const total = PERM_SECTIONS.reduce((s, x) => s + Object.keys(x[3]).length, 0);
    const members = Meta.staff.filter(s => s.staff_role === role.key);
    const q = norm(this.q);

    const list = Meta.roles.map(r => {
      const n = PERM_SECTIONS.reduce((s, x) => s + Object.values(x[3]).filter(p => r.perms.includes(p)).length, 0);
      return `<button type="button" class="role-card${r.key === this.sel ? ' sel' : ''}" data-r="${r.key}">
        <span class="rc-top"><b>${esc(r.name)}</b>${r.locked ? `<span class="tag gray">${icon('shield')}مقفول</span>` : ''}</span>
        <span class="rc-note">${esc(r.note || '')}</span>
        <span class="rc-bar" aria-hidden="true"><i style="width:${Math.round((n / total) * 100)}%"></i></span>
        <span class="rc-meta"><span>${n} من ${total} صلاحية</span><span>${Meta.staff.filter(s => s.staff_role === r.key).length} موظف</span></span></button>`;
    }).join('');

    const groups = [...new Set(PERM_SECTIONS.map(s => s[2]))];
    const body = groups.map(g => {
      const secs = PERM_SECTIONS.filter(s => s[2] === g && (!q || norm(`${s[1]} ${SEC_META[s[0]]?.[1] || ''}`).includes(q)));
      if (!secs.length) return '';
      const cards = secs.map(s => {
        const [ic, desc] = SEC_META[s[0]] || ['layers', ''];
        const [lvl, lvlText] = SEC_LEVEL(s, role.perms);
        const pills = Object.keys(PERM_COLS).filter(k => s[3][k]).map(k => {
          const perm = s[3][k], on = role.perms.includes(perm);
          const can = canEdit && (on || has(perm));
          return `<button type="button" class="perm-pill${on ? ' on' : ''}" data-perm="${perm}" data-sec="${s[0]}" aria-pressed="${on}"${can ? '' : ' disabled'}>${icon(on ? 'check' : 'plus')}${PERM_COLS[k]}</button>`;
        }).join('');
        const quick = canEdit ? `<span class="ps-quick"><button type="button" class="link-btn" data-all="${s[0]}">الكل</button><button type="button" class="link-btn" data-none="${s[0]}">بدون</button></span>` : '';
        return `<div class="perm-sec lvl-${lvl}">
          <div class="ps-top"><span class="ps-ic">${icon(ic)}</span><div class="ps-name"><b>${esc(s[1])}</b><small>${esc(desc)}</small></div><span class="lvl lvl-${lvl}">${lvlText}</span></div>
          <div class="ps-pills">${pills}${quick}</div></div>`;
      }).join('');
      const have = PERM_SECTIONS.filter(s => s[2] === g).reduce((n, s) => n + Object.values(s[3]).filter(p => role.perms.includes(p)).length, 0);
      const of = PERM_SECTIONS.filter(s => s[2] === g).reduce((n, s) => n + Object.keys(s[3]).length, 0);
      return `<section class="perm-group"><h3>${esc(g)} <span class="muted">${have} من ${of}</span></h3><div class="perm-secs">${cards}</div></section>`;
    }).join('');

    const nOn = PERM_SECTIONS.reduce((s, x) => s + Object.values(x[3]).filter(p => role.perms.includes(p)).length, 0);
    this.el.innerHTML = `
      <div class="roles-layout">
        <aside class="roles-list" aria-label="الأدوار">${list}</aside>
        <div class="roles-main">
          <section class="card a-card role-head">
            <div class="rh-top"><div><h2>${esc(role.name)}</h2><p>${esc(role.note || '')}</p></div>
              <div class="rh-stats"><div><b>${nOn}</b><span>صلاحية</span></div><div><b>${members.length}</b><span>موظف</span></div></div></div>
            ${members.length ? `<div class="rh-members">${members.map(m => `<span class="tag">${esc(m.name)}</span>`).join(' ')}</div>` : ''}
            <p class="note-box" style="margin:12px 0 0">${role.locked ? 'هذا الدور مفتوح بالكامل دايمًا وما يتعدّل.'
              : canEdit ? 'اضغط على الصلاحية لتشغيلها أو إيقافها. «الكل» و«بدون» لكل القسم. تقدر تعطي بس صلاحيات تملكها أنت.'
              : 'عرض فقط: ما عندك صلاحية تعديل الأدوار.'}</p>
            <div class="search-box" style="margin-top:12px;width:100%">${icon('search')}<input class="input" id="rlQ" type="search" placeholder="ابحث عن قسم…" value="${esc(this.q)}"></div>
          </section>
          ${body || '<p class="rank-empty">ما فيه أقسام تطابق البحث</p>'}
          <p class="note-box" style="margin:6px 0 0">الصلاحيات تتحقق منها قاعدة البيانات نفسها قبل أي عملية، مو بس إخفاء الأزرار. حتى لو أحد فتح الصفحة برابط مباشر ما يقدر يسوي شي بدون الصلاحية.</p>
        </div>
      </div>`;

    $$('[data-r]', this.el).forEach(x => { x.onclick = () => { this.sel = x.dataset.r; this.draw(); }; });
    const q$ = $('#rlQ', this.el);
    q$.oninput = () => { this.q = q$.value; this.draw(); const n = $('#rlQ', this.el); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
    $$('[data-perm]', this.el).forEach(b => {
      b.onclick = () => {
        const perm = b.dataset.perm, sec = PERM_SECTIONS.find(s => s[0] === b.dataset.sec);
        const set = new Set(role.perms);
        if (set.has(perm)) {
          set.delete(perm);
          if (perm === sec[3].v) Object.values(sec[3]).forEach(p => set.delete(p));     // إلغاء العرض يلغي إجراءات القسم
        } else {
          set.add(perm);
          if (sec[3].v) set.add(sec[3].v);                                              // الإجراء يحتاج العرض
        }
        this.save(role, set, b);
      };
    });
    $$('[data-all]', this.el).forEach(b => {
      b.onclick = () => { const sec = PERM_SECTIONS.find(s => s[0] === b.dataset.all); const set = new Set(role.perms); Object.values(sec[3]).filter(p => has(p)).forEach(p => set.add(p)); this.save(role, set, b); };
    });
    $$('[data-none]', this.el).forEach(b => {
      b.onclick = () => { const sec = PERM_SECTIONS.find(s => s[0] === b.dataset.none); const set = new Set(role.perms); Object.values(sec[3]).forEach(p => set.delete(p)); this.save(role, set, b); };
    });
  },
};

/* ============ تقارير الأداء ============ */
Pages.reports = {
  icon: 'gauge',
  group: 'الإدارة',
  title: () => 'تقارير الأداء',
  sub: () => 'أداء المغاسل والمناديب والمنشآت والباحثين الميدانيين',
  allowed: () => has('reports'),
  months: 6,
  tab: 'general',
  data: null,

  async show(el) {
    this.el = el;
    $('#pageTools').innerHTML = `<div class="seg sm" id="rpRange">${[3, 6, 12].map(m => `<button type="button" data-m="${m}" class="${m === this.months ? 'active' : ''}">${m} شهور</button>`).join('')}</div>
      <button type="button" class="btn btn-light btn-sm" id="rpCsv">${icon('download')}تصدير CSV</button>`;
    $('#rpRange').onclick = async e => {
      const b = e.target.closest('[data-m]');
      if (!b) return;
      this.months = Number(b.dataset.m);
      $$('#rpRange button').forEach(x => x.classList.toggle('active', x === b));
      await this.load(); this.draw();
    };
    $('#rpCsv').onclick = () => this.csv();
    el.innerHTML = skeleton(3);
    await this.load();
    this.draw();
  },
  async load() { this.data = await rpc(db, 'staff_performance', { p_months: this.months }); },

  tables() {
    const d = this.data;
    return {
      laundries: { head: ['المغسلة', 'الطلبات', 'المسلّمة', 'الملغية', 'متوسط التجهيز', 'في الوقت'], rows: d.laundries.map(x => [x.name, x.orders, x.delivered, x.cancelled, fmtHours(x.avg_hours), x.on_time_pct == null ? '—' : `${x.on_time_pct}%`]) },
      drivers: { head: ['المندوب', 'استلامات', 'توصيلات', 'متوسط وقت الاستلام'], rows: d.drivers.map(x => [x.name, x.pickups, x.deliveries, x.avg_pickup_min == null ? '—' : `${x.avg_pickup_min} د`]) },
      facilities: { head: ['المنشأة', 'الطلبات', 'القطع', 'المستعجلة', 'نسبة الإلغاء'], rows: d.facilities.map(x => [x.name, x.orders, x.pieces, x.urgent, x.cancel_pct == null ? '—' : `${x.cancel_pct}%`]) },
      researchers: d.researchers ? { head: ['الباحث', 'المرصودة', 'الزيارات', 'تم تسجيلها', 'التحويل'], rows: d.researchers.map(x => [x.name, x.leads, x.visits, x.signed, pct(nz(x.signed), nz(x.leads))]) } : null,
    };
  },
  csv() {
    const t = this.tables()[this.tab];
    if (!t) { toast('اختر تبويب فيه جدول'); return; }
    downloadCSV(`landria-report-${this.tab}-${todayStr()}.csv`, t.head, t.rows);
  },
  draw() {
    const d = this.data, k = d.kpis;
    const tabs = [['general', 'عام'], ['laundries', 'المغاسل'], ['drivers', 'المناديب'], ['facilities', 'المنشآت']].concat(d.researchers ? [['researchers', 'الرصد الميداني']] : []);
    if (!tabs.some(t => t[0] === this.tab)) this.tab = 'general';
    const kpis = [
      kpi({ ic: 'timer', label: 'متوسط وقت التسليم', value: fmtHours(k.avg_hours), foot: 'من الطلب حتى التسليم' }),
      kpi({ ic: 'checkCircle', label: 'التسليم في الوقت', value: k.on_time_pct == null ? '—' : `${k.on_time_pct}%`, foot: 'المستعجل خلال مدته، والعادي 72 ساعة' }),
      kpi({ ic: 'cart', label: 'طلبات مسلّمة', value: fmtNum(k.delivered), foot: `آخر ${d.months} شهور` }),
      kpi({ ic: 'x', label: 'نسبة الإلغاء', value: d.cancel_pct == null ? '—' : `${d.cancel_pct}%`, foot: d.urgent_pct == null ? '' : `المستعجل ${d.urgent_pct}% من الطلبات` }),
    ].join('');
    const tbl = this.tables()[this.tab];
    let body = '';
    if (this.tab === 'general') {
      const ot = d.laundries.filter(x => x.on_time_pct != null).map(x => ({ name: x.name, n: x.on_time_pct }));
      body = `<div class="a-row r-21">
        ${cardHTML({ title: 'الطلبات شهريًا', ic: 'chart', sub: 'المطلوبة والمسلّمة', id: 'rpCard',
          tools: `<div class="seg sm"><button type="button" class="active" data-view="chart">رسم</button><button type="button" data-view="table">جدول</button></div>`,
          body: `<div class="chart-box"><canvas id="cvRp" role="img" aria-label="الطلبات المطلوبة والمسلمة شهريا"></canvas></div><div class="view-table">${dataTable(['الشهر', 'المطلوبة', 'المسلّمة'], [...d.monthly].reverse().map(m => [fmtMonthKey(m.m), m.ordered, m.delivered]))}</div>` })}
        ${cardHTML({ title: 'الالتزام بالوقت حسب المغسلة', ic: 'gauge', sub: 'نسبة الطلبات المسلّمة في وقتها',
          body: ot.length ? `<ul class="rank">${ot.map(x => `<li title="${esc(x.name)}: ${x.n}%"><span class="r-name">${esc(x.name)}</span><span class="r-bar"><i style="width:${Math.max(2, x.n)}%"></i></span><span class="r-val">${x.n}%</span></li>`).join('')}</ul>` : '<p class="rank-empty">ما فيه طلبات مسلّمة بعد</p>' })}
      </div>`;
    } else if (tbl) {
      body = `<div class="a-row"><section class="card a-card"><div class="card-body">${tbl.rows.length
        ? `<div class="table-wrap"><table class="table h-table"><thead><tr>${tbl.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${tbl.rows.map(r => `<tr>${r.map((c, i) => `<td${i ? ` data-label="${esc(tbl.head[i])}" class="num"` : ' class="cell-name"'}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
        : emptyHTML('chart', 'ما فيه بيانات', 'تظهر هنا أول ما يصير نشاط')}</div></section></div>`;
    }
    this.el.innerHTML = `
      <div class="kpi-grid">${kpis}</div>
      <div class="seg" id="rpTabs" style="margin-top:14px">${tabs.map(([t, l]) => `<button type="button" data-t="${t}" class="${t === this.tab ? 'active' : ''}">${l}</button>`).join('')}</div>
      ${body}`;
    $('#rpTabs').onclick = e => { const b = e.target.closest('[data-t]'); if (b) { this.tab = b.dataset.t; this.draw(); } };
    if (this.tab === 'general') {
      drawChart('rp', $('#cvRp'), {
        type: 'bar',
        data: { labels: d.monthly.map(m => fmtMonthKey(m.m).split(' ')[0]), datasets: [
          { label: 'مطلوبة', data: d.monthly.map(m => m.ordered), backgroundColor: '#9ec5f4', borderRadius: 4, maxBarThickness: 28 },
          { label: 'مسلّمة', data: d.monthly.map(m => m.delivered), backgroundColor: '#2a78d6', borderRadius: 4, maxBarThickness: 28 },
        ] },
        options: baseChartOptions({ suffix: ' طلب' }),
      });
      $$('[data-view]', this.el).forEach(b => b.addEventListener('click', () => {
        const card = b.closest('.a-card');
        card.classList.toggle('show-table', b.dataset.view === 'table');
        $$('[data-view]', card).forEach(x => x.classList.toggle('active', x === b));
      }));
    }
  },
};
