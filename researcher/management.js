'use strict';
/* =====================================================
   إدارة الأقسام، الأدوار والصلاحيات، تقارير الأداء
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
      if (name.length < 2) { err.textContent = 'اكتبوا اسم القسم'; err.hidden = false; return; }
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

/* ============ الأدوار والصلاحيات ============ */
// وصف مختصر لكل قسم + أيقونته (عشان الصفحة تنقرأ بسهولة)
const SEC_META = {
  overview: ['chart', 'الأرقام والرسوم البيانية للمنصة'],
  zones: ['map', 'وين نخدم، وحدود المناطق وتفعيلها'],
  laundries: ['washer', 'المغاسل المسجلة وأداؤها وإيقافها'],
  facilities: ['building', 'الفنادق والمطاعم والمنشآت المسجلة'],
  orders: ['cart', 'كل طلبات المنصة وتفاصيلها'],
  finance: ['wallet', 'الفواتير الشهرية وتسجيل السداد'],
  expenses: ['receipt', 'مصروفات لندريا وصافي الأرباح'],
  prices: ['coins', 'أسعار الأصناف وإعدادات المستعجل'],
  research: ['target', 'زيارات كل الباحثين وأداءهم'],
  field: ['pin', 'يسجّل المنشآت ويتابع زياراته بنفسه'],
  team: ['users', 'حسابات الموظفين وبياناتهم'],
  departments: ['layers', 'أقسام الشركة ومديريها'],
  roles: ['shield', 'الأدوار وصلاحيات كل دور'],
  reports: ['gauge', 'تقارير الأداء والتصدير'],
};
const SEC_LEVEL = (sec, perms) => {
  const all = Object.values(sec[3]), on = all.filter(p => perms.includes(p));
  if (!on.length) return ['none', 'بدون وصول'];
  if (on.length === all.length) return ['full', all.length === 1 ? 'مسموح' : 'صلاحية كاملة'];
  if (on.length === 1 && sec[3].v && on[0] === sec[3].v) return ['view', 'للعرض بس'];
  return ['part', 'جزئي'];
};

Pages.roles = {
  icon: 'shield',
  group: 'الإدارة',
  title: () => 'الأدوار والصلاحيات',
  sub: () => 'اختاروا دور، وحددوا وش يقدر يشوف ويسوي في كل قسم. التغيير يتطبق على كل موظفي الدور فورًا',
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
              : canEdit ? 'اضغطوا على الصلاحية لتشغيلها أو إيقافها. «الكل» و«بدون» لكل القسم. تقدرون تعطون بس صلاحيات عندكم.'
              : 'للعرض بس: ما عندكم صلاحية تعديل الأدوار.'}</p>
            <div class="search-box" style="margin-top:12px;width:100%">${icon('search')}<input class="input" id="rlQ" type="search" placeholder="ابحثوا عن قسم…" value="${esc(this.q)}"></div>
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
  async load() {
    const [d, drv] = await Promise.all([
      rpc(db, 'staff_performance', { p_months: this.months }),
      // أداء المناديب بالتفصيل (لو ملف قاعدة البيانات ما انشغّل بعد، نرجع للجدول البسيط)
      rpc(db, 'staff_driver_performance', { p_months: this.months, p_accept_min: this.accMin, p_trip_min: this.tripMin }).catch(e => { console.warn(e); return null; }),
    ]);
    this.data = d; this.drv = drv;
  },
  accMin: 15,
  tripMin: 60,
  drv: null,

  tables() {
    const d = this.data, v = this.drv;
    const wash = new Map((v?.laundries || []).map(x => [x.name, x]));
    return {
      laundries: { head: ['المغسلة', 'الطلبات', 'المسلّمة', 'الملغية', 'متوسط التجهيز', 'مدة الغسيل', 'في الوقت'], rows: d.laundries.map(x => [x.name, x.orders, x.delivered, x.cancelled, fmtHours(x.avg_hours), fmtHours(wash.get(x.name)?.wash_hours), x.on_time_pct == null ? '—' : `${x.on_time_pct}%`]) },
      drivers: v
        ? { head: ['المندوب', 'المغسلة', 'مشاوير', 'قبول الاستلام', 'الوصول للمنشأة', 'التسليم للمغسلة', 'قبول التوصيل', 'التوصيل للمنشأة', 'التأخير', 'معه الحين'],
            rows: v.drivers.map(x => [x.name, x.laundry || '—', nz(x.pickups) + nz(x.deliveries), fmtMin(x.accept_pickup), fmtMin(x.to_facility), fmtMin(x.to_laundry), fmtMin(x.accept_return), fmtMin(x.to_deliver), x.late_pct == null ? '—' : `${x.late_pct}% (${x.late} من ${x.steps})`, x.open_now]) }
        : { head: ['المندوب', 'استلامات', 'توصيلات', 'متوسط وقت الاستلام'], rows: d.drivers.map(x => [x.name, x.pickups, x.deliveries, x.avg_pickup_min == null ? '—' : `${x.avg_pickup_min} د`]) },
      facilities: { head: ['المنشأة', 'الطلبات', 'القطع', 'المستعجلة', 'نسبة الإلغاء'], rows: d.facilities.map(x => [x.name, x.orders, x.pieces, x.urgent, x.cancel_pct == null ? '—' : `${x.cancel_pct}%`]) },
      researchers: d.researchers ? { head: ['الباحث', 'المنشآت المسجلة', 'الزيارات', 'تم تسجيلها', 'التحويل'], rows: d.researchers.map(x => [x.name, x.leads, x.visits, x.signed, pct(nz(x.signed), nz(x.leads))]) } : null,
    };
  },
  csv() {
    const t = this.tables()[this.tab];
    if (!t) { toast('اختاروا تبويب فيه جدول'); return; }
    downloadCSV(`lundria-report-${this.tab}-${todayStr()}.csv`, t.head, t.rows);
  },
  /* ---------- أداء المناديب ---------- */
  // خلية وقت: حمراء لو أطول من الحد
  late(min, lim) { return min != null && Number(min) > lim; },
  tCell(min, lim, label) {
    const bad = this.late(min, lim);
    return `<td data-label="${esc(label)}" class="num${bad ? ' due-late' : ''}"${bad ? ' title="أطول من المطلوب"' : ''}>${esc(fmtMin(min))}</td>`;
  },
  driversHTML() {
    const v = this.drv, k = v.kpis, A = v.accept_min, T = v.trip_min;
    const latePct = k.steps ? Math.round((k.late / k.steps) * 100) : null;
    const opt = (vals, cur) => vals.map(x => `<option value="${x}"${x === cur ? ' selected' : ''}>${x} دقيقة</option>`).join('');
    const kpis = [
      kpi({ ic: 'hourglass', label: 'متوسط وقت القبول', value: esc(fmtMin(k.accept_avg)), foot: 'من نزول الطلب لين يقبله مندوب', footTone: this.late(k.accept_avg, A) ? 'down' : '' }),
      kpi({ ic: 'truck', label: 'متوسط الوصول للمنشأة', value: esc(fmtMin(k.to_facility_avg)), foot: 'من القبول لين يستلم الغسيل', footTone: this.late(k.to_facility_avg, T) ? 'down' : '' }),
      kpi({ ic: 'timer', label: 'متوسط التوصيل', value: esc(fmtMin(k.to_deliver_avg)), foot: 'من المغسلة لين يسلّم المنشأة', footTone: this.late(k.to_deliver_avg, T) ? 'down' : '' }),
      kpi({ ic: 'alert', label: 'نسبة التأخير', value: latePct == null ? '—' : `${latePct}%`, foot: `${fmtNum(k.late)} خطوة متأخرة من ${fmtNum(k.steps)} · ${fmtNum(k.trips)} مشوار`, footTone: latePct ? 'down' : '' }),
    ].join('');
    const head = ['المندوب', 'مشاوير', 'قبول الاستلام', 'الوصول للمنشأة', 'التسليم للمغسلة', 'قبول التوصيل', 'التوصيل للمنشأة', 'التأخير', 'معه الحين'];
    const rows = v.drivers.map(x => `<tr class="rp-drv" data-drv="${esc(x.id)}" tabindex="0" role="button" title="اضغطوا عشان تشوفون مشاويره">
      <td class="cell-name"><b>${esc(x.name)}</b>${x.active ? '' : ' <span class="badge off">موقوف</span>'}<small class="muted rp-sub">${esc(x.laundry || '—')}${x.last_at ? ` · آخر نشاط ${esc(fmtDateTime(Date.parse(x.last_at)))}` : ''}</small></td>
      <td data-label="مشاوير" class="num">${fmtNum(nz(x.pickups) + nz(x.deliveries))}<small class="muted rp-sub">${fmtNum(x.pickups)} استلام · ${fmtNum(x.deliveries)} توصيل</small></td>
      ${this.tCell(x.accept_pickup, A, 'قبول الاستلام')}${this.tCell(x.to_facility, T, 'الوصول للمنشأة')}${this.tCell(x.to_laundry, T, 'التسليم للمغسلة')}
      ${this.tCell(x.accept_return, A, 'قبول التوصيل')}${this.tCell(x.to_deliver, T, 'التوصيل للمنشأة')}
      <td data-label="التأخير" class="num">${x.late_pct == null ? '—' : `<span class="badge ${x.late_pct >= 30 ? 'bad' : x.late_pct > 0 ? 'wait' : 'done'}">${x.late_pct}%</span><small class="muted rp-sub">${fmtNum(x.late)} من ${fmtNum(x.steps)}</small>`}</td>
      <td data-label="معه الحين" class="num">${fmtNum(x.open_now)}</td></tr>`).join('');
    return `
      <div class="kpi-grid" style="margin-top:14px">${kpis}</div>
      <div class="a-row"><section class="card a-card">
        <header class="card-head"><div><h3>${icon('truck')}أداء كل مندوب</h3><p>متوسط الوقت في كل خطوة. الأحمر أطول من المطلوب، واضغطوا على المندوب عشان تشوفون مشاويره وحدة وحدة.</p></div>
          <div class="card-tools rp-lims">
            <label>القبول خلال <select id="rpAcc" class="input input-sm">${opt([5, 10, 15, 20, 30, 45, 60], A)}</select></label>
            <label>المشوار خلال <select id="rpTrip" class="input input-sm">${opt([30, 45, 60, 90, 120, 180], T)}</select></label>
          </div></header>
        <div class="card-body">${v.drivers.length
          ? `<div class="table-wrap"><table class="table h-table rp-table"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`
          : emptyHTML('truck', 'ما فيه مناديب', 'يظهرون هنا أول ما تضيفهم المغاسل')}</div></section></div>`;
  },
  bindDrivers() {
    const reload = async () => {
      this.accMin = Number($('#rpAcc').value); this.tripMin = Number($('#rpTrip').value);
      try { this.drv = await rpc(db, 'staff_driver_performance', { p_months: this.months, p_accept_min: this.accMin, p_trip_min: this.tripMin }); this.draw(); }
      catch (e) { toast(errText(e)); }
    };
    $('#rpAcc').onchange = reload;
    $('#rpTrip').onchange = reload;
    $$('.rp-drv', this.el).forEach(tr => {
      const go = () => this.openDriver(tr.dataset.drv);
      tr.onclick = go;
      tr.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
    });
  },
  async openDriver(id) {
    const x = this.drv.drivers.find(d => d.id === id);
    if (!x) return;
    const A = this.drv.accept_min, T = this.drv.trip_min;
    openView(`<div class="dv-head"><div><h2>${esc(x.name)}</h2><span class="muted">${esc(x.laundry || '')}</span></div><button type="button" class="btn btn-light btn-sm" data-close>إغلاق</button></div>${skeleton(1)}`);
    let trips;
    try { trips = await rpc(db, 'staff_driver_trips', { p_driver: id, p_months: this.months }); }
    catch (e) { $('#viewBody .skeleton')?.parentElement.replaceWith(Object.assign(document.createElement('p'), { textContent: errText(e) })); return; }
    const t = ts => (ts ? esc(fmtDateTime(Date.parse(ts))) : '—');
    const step = (min, lim) => `<span class="${this.late(min, lim) ? 'due-late' : ''}">${esc(fmtMin(min))}</span>`;
    const rows = trips.map(r => {
      const pick = r.kind === 'pickup';
      return `<tr>
        <td class="cell-name"><b dir="ltr">#${esc(r.order_id)}</b> ${r.urgent ? '<span class="badge bad">مستعجل</span>' : ''}${r.cancelled ? ' <span class="badge off">ملغي</span>' : ''}<small class="muted rp-sub">${esc(r.customer)}${r.branch ? ` · ${esc(r.branch)}` : ''}</small></td>
        <td data-label="المشوار"><span class="badge ${pick ? 'proc' : 'deliv'}">${pick ? 'استلام' : 'توصيل'}</span></td>
        <td data-label="${pick ? 'نزل الطلب' : 'جهز'}" class="num">${t(r.start_at)}</td>
        <td data-label="القبول" class="num">${step(r.accept_min, A)}</td>
        <td data-label="${pick ? 'الوصول للمنشأة' : 'أخذه من المغسلة'}" class="num">${pick ? step(r.pick_min, T) : esc(fmtMin(r.pick_min))}</td>
        <td data-label="${pick ? 'التسليم للمغسلة' : 'التوصيل للمنشأة'}" class="num">${pick ? esc(fmtMin(r.done_min)) : step(r.done_min, T)}</td></tr>`;
    }).join('');
    $('#viewBody').innerHTML = `
      <div class="dv-head"><div><h2>${esc(x.name)}</h2><span class="muted">${esc(x.laundry || '')} · آخر ${this.months} شهور</span></div><button type="button" class="btn btn-light btn-sm" data-close>إغلاق</button></div>
      <p class="field-hint">الأحمر متأخر: القبول أكثر من ${A} دقيقة، أو المشوار أكثر من ${T} دقيقة.</p>
      ${trips.length ? `<div class="table-wrap"><table class="table h-table rp-table"><thead><tr><th>الطلب</th><th>المشوار</th><th>نزل / جهز</th><th>القبول</th><th>الوصول / الأخذ</th><th>التسليم</th></tr></thead><tbody>${rows}</tbody></table></div>`
        : emptyHTML('truck', 'ما عنده مشاوير', `ما قبل طلبات في آخر ${this.months} شهور`)}`;
  },

  draw() {
    const d = this.data, k = d.kpis;
    const tabs = [['general', 'عام'], ['laundries', 'المغاسل'], ['drivers', 'المناديب'], ['facilities', 'المنشآت']].concat(d.researchers ? [['researchers', 'الزيارات الميدانية']] : []);
    if (!tabs.some(t => t[0] === this.tab)) this.tab = 'general';
    const kpis = [
      kpi({ ic: 'timer', label: 'متوسط وقت التسليم', value: fmtHours(k.avg_hours), foot: 'من الطلب لين التسليم' }),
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
    } else if (this.tab === 'drivers' && this.drv) {
      body = this.driversHTML();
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
    if (this.tab === 'drivers' && this.drv) this.bindDrivers();
    if (this.tab === 'general') {
      drawChart('rp', $('#cvRp'), {
        type: 'bar',
        data: { labels: d.monthly.map(m => fmtMonthKey(m.m).split(' ')[0]), datasets: [
          { label: 'مطلوبة', data: d.monthly.map(m => m.ordered), backgroundColor: themeVar('--viz-1-soft'), borderRadius: 4, maxBarThickness: 28 },
          { label: 'مسلّمة', data: d.monthly.map(m => m.delivered), backgroundColor: themeVar('--viz-1'), borderRadius: 4, maxBarThickness: 28 },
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
