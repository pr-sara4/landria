'use strict';
/* =====================================================
   المغاسل والمنشآت والطلبات والخريطة
   ===================================================== */

/* ---------- بيانات المغاسل والمنشآت (تتحمل مرة وتتشارك بين الصفحات) ---------- */
const Ent = { profiles: [], facilities: new Map(), branches: [], stats: { laundries: [], facilities: [] }, at: 0 };

async function loadEntities(force = false) {
  if (!force && Date.now() - Ent.at < 20000) return;
  const [p, f, b, s] = await Promise.all([
    db.from('profiles').select('id,role,username,name,phone,email,active,created_at,laundry_id,org_id,branch_id').in('role', ['admin', 'hotel', 'driver']).order('created_at', { ascending: false }).limit(5000),
    db.from('facilities').select('*').limit(5000),
    db.from('branches').select('*').order('created_at').limit(10000),
    hasAny('laundries', 'facilities') ? rpc(db, 'staff_entity_stats') : Promise.resolve({ laundries: [], facilities: [] }),
  ]);
  for (const r of [p, f, b]) if (r.error) throw r.error;
  Ent.profiles = p.data;
  Ent.facilities = new Map(f.data.map(x => [x.id, x]));
  Ent.branches = b.data;
  Ent.stats = s;
  Ent.at = Date.now();
}

const statOf = (kind, id) => (Ent.stats[kind] || []).find(x => x.id === id) || {};
const typeName = f => facilityTypeText(f);

// حالة المغسلة / المنشأة
function entityState(p, kind) {
  const f = Ent.facilities.get(p.id);
  const brs = Ent.branches.filter(b => b.owner_id === p.id && b.active);
  if (!p.active) return ['موقوفة', 'off'];
  if (!facilityComplete(f, true) || !brs.length) return ['بياناتها ناقصة', 'wait'];
  return [kind === 'laundry' ? 'نشطة' : 'نشطة', 'done'];
}

function entityPage(kind) {
  const isL = kind === 'laundry';
  const role = isL ? 'admin' : 'hotel';
  const perm = isL ? 'laundries' : 'facilities';
  const state = { q: '', status: '', sort: 'new' };
  const page = {
    icon: isL ? 'washer' : 'building',
    group: 'التشغيل',
    title: () => (isL ? 'المغاسل' : 'المنشآت'),
    sub: () => (isL ? 'المغاسل المسجلة في لاندريا، وأداء كل مغسلة' : 'الفنادق والشقق والمطاعم المسجلة، وطلباتها'),
    allowed: () => has(perm),
    async show(el) {
      this.el = el;
      el.innerHTML = skeleton(3);
      await loadEntities(true);
      this.draw();
    },
    async refresh() { await loadEntities(true); this.draw(); },
    rows() {
      const list = Ent.profiles.filter(p => p.role === role && !p.org_id);
      return list.map(p => {
        const f = Ent.facilities.get(p.id) || {};
        const st = statOf(isL ? 'laundries' : 'facilities', p.id);
        return {
          p, f, st, state: entityState(p, kind),
          branches: Ent.branches.filter(b => b.owner_id === p.id && b.active).length,
          people: Ent.profiles.filter(x => (isL ? x.laundry_id === p.id : x.org_id === p.id)).length,
        };
      });
    },
    draw() {
      const all = this.rows();
      const q = norm(state.q);
      let rows = all.filter(r => (!state.status || r.state[0] === state.status)
        && (!q || norm(`${r.f.brand_name || ''} ${r.p.name} ${r.p.username} ${r.p.phone || ''} ${r.f.cr_number || ''}`).includes(q)));
      rows.sort((a, b) => (state.sort === 'orders' ? nz(b.st.orders) - nz(a.st.orders) : Date.parse(b.p.created_at) - Date.parse(a.p.created_at)));

      const active = all.filter(r => r.state[1] === 'done').length;
      const incomplete = all.filter(r => r.state[1] === 'wait').length;
      const off = all.filter(r => !r.p.active).length;
      const orders = all.reduce((s, r) => s + nz(r.st.orders), 0);
      const kpis = [
        kpi({ ic: isL ? 'washer' : 'building', label: isL ? 'المغاسل المسجلة' : 'المنشآت المسجلة', value: fmtNum(all.length), foot: `${fmtNum(all.reduce((s, r) => s + r.branches, 0))} فرع نشط` }),
        kpi({ ic: 'checkCircle', label: 'نشطة وجاهزة', value: fmtNum(active), foot: isL ? 'تستقبل الطلبات' : 'تقدر ترسل طلبات', tone: ['#e6f6e6', '#1d7a3a'] }),
        kpi({ ic: 'clock', label: 'بياناتها ناقصة', value: fmtNum(incomplete), foot: 'ما كمّلت التسجيل', tone: ['#fdf1dc', '#a35b00'] }),
        kpi({ ic: 'cart', label: 'إجمالي الطلبات', value: fmtNum(orders), foot: `${fmtNum(off)} حساب موقوف`, tone: ['#ede9fe', '#6d28d9'] }),
      ].join('');

      const statusOpts = ['نشطة', 'بياناتها ناقصة', 'موقوفة'].map(s => `<option value="${s}"${state.status === s ? ' selected' : ''}>${s}</option>`).join('');
      const head = isL
        ? '<th>المغسلة</th><th>الحالة</th><th>الفروع</th><th>المناديب</th><th>الطلبات</th><th>القطع</th><th>متوسط الزمن</th><th>آخر طلب</th><th>التسجيل</th><th></th>'
        : '<th>المنشأة</th><th>النوع</th><th>الحالة</th><th>الفروع</th><th>الطلبات</th><th>المستعجلة</th><th>القطع</th><th>آخر طلب</th><th>التسجيل</th><th></th>';
      const body = rows.map(r => {
        const common = `<td data-label="الطلبات" class="num">${fmtNum(nz(r.st.orders))}${nz(r.st.active) ? `<span class="sub-cell">${r.st.active} جارية</span>` : ''}</td>`;
        const last = `<td data-label="آخر طلب" class="h-date">${r.st.last_order ? ago(Date.parse(r.st.last_order)) : '—'}</td>`;
        const reg = `<td data-label="التسجيل" class="h-date">${fmtDate(Date.parse(r.p.created_at))}</td>`;
        const open = `<td><button type="button" class="btn-details" data-open="${r.p.id}">التفاصيل${icon('chevron')}</button></td>`;
        const name = `<td><span class="cell-name">${esc(r.f.brand_name || r.p.name)}</span><span class="sub-cell" dir="ltr" style="text-align:start">@${esc(r.p.username)}</span></td>`;
        const badge = `<td><span class="badge ${r.state[1]}">${r.state[0]}</span></td>`;
        return isL
          ? `<tr>${name}${badge}<td data-label="الفروع" class="num">${r.branches}</td><td data-label="المناديب" class="num">${r.people}</td>${common}
             <td data-label="القطع" class="num">${fmtNum(nz(r.st.pieces))}</td><td data-label="متوسط الزمن" class="num">${fmtHours(r.st.avg_hours)}</td>${last}${reg}${open}</tr>`
          : `<tr>${name}<td><span class="tag">${esc(typeName(r.f))}</span></td>${badge}<td data-label="الفروع" class="num">${r.branches}</td>${common}
             <td data-label="المستعجلة" class="num">${fmtNum(nz(r.st.urgent))}</td><td data-label="القطع" class="num">${fmtNum(nz(r.st.pieces))}</td>${last}${reg}${open}</tr>`;
      }).join('');

      this.el.innerHTML = `
        <div class="kpi-grid">${kpis}</div>
        <div class="a-row"><section class="card a-card"><div class="card-body">
          <div class="toolbar">
            <div class="search-box">${icon('search')}<input class="input" id="entQ" type="search" placeholder="ابحث بالاسم أو الجوال أو السجل التجاري" value="${esc(state.q)}"></div>
            <select class="input" id="entStatus"><option value="">كل الحالات</option>${statusOpts}</select>
            <select class="input" id="entSort"><option value="new"${state.sort === 'new' ? ' selected' : ''}>الأحدث تسجيلًا</option><option value="orders"${state.sort === 'orders' ? ' selected' : ''}>الأكثر طلبات</option></select>
            <span class="grow"></span><span class="count">${rows.length} من ${all.length}</span>
          </div>
          ${rows.length ? `<div class="table-wrap"><table class="table h-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`
            : emptyHTML(page.icon, all.length ? 'ما فيه نتائج' : (isL ? 'ما فيه مغاسل مسجلة بعد' : 'ما فيه منشآت مسجلة بعد'), all.length ? 'غيّر البحث أو الفلتر' : 'تظهر هنا أول ما يسجّلون')}
        </div></section></div>`;

      const q$ = $('#entQ', this.el);
      q$.oninput = () => { state.q = q$.value; this.draw(); const n = $('#entQ', this.el); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
      $('#entStatus', this.el).onchange = e => { state.status = e.target.value; this.draw(); };
      $('#entSort', this.el).onchange = e => { state.sort = e.target.value; this.draw(); };
      $$('[data-open]', this.el).forEach(b => { b.onclick = () => this.open(b.dataset.open); });
    },
    open(id) {
      const r = this.rows().find(x => x.p.id === id);
      if (!r) return;
      const { p, f, st } = r;
      const brs = Ent.branches.filter(b => b.owner_id === id);
      const people = Ent.profiles.filter(x => (isL ? x.laundry_id === id : x.org_id === id));
      const canToggle = has(perm);
      openView(`
        <div class="dv-head">
          <div><h2>${esc(f.brand_name || p.name)}</h2><span class="badge ${r.state[1]}">${r.state[0]}</span> ${isL ? '' : `<span class="tag">${esc(typeName(f))}</span>`}</div>
          <button type="button" class="btn btn-light btn-sm" data-close>إغلاق</button>
        </div>
        <dl class="dv-grid">
          ${dvRow('اسم المستخدم', `<span dir="ltr">@${esc(p.username)}</span>`)}
          ${dvRow('تاريخ التسجيل', fmtFull(Date.parse(p.created_at)))}
          ${dvRow('اسم السجل التجاري', esc(f.cr_name))}
          ${dvRow('رقم السجل التجاري', `<span dir="ltr">${esc(f.cr_number || '—')}</span>`)}
          ${dvRow('الرقم الضريبي', `<span dir="ltr">${esc(f.vat_number || '—')}</span>`)}
          ${dvRow('الإيميل', esc(p.email))}
          ${dvRow('المدير المفوض', `${esc(f.manager_name || '—')} · ${telLink(f.manager_phone)}`)}
          ${dvRow('إيميل المدير', esc(f.manager_email))}
          ${dvRow('الشخص المسؤول', `${esc(f.contact_name || '—')}${f.contact_title ? ` (${esc(f.contact_title)})` : ''} · ${telLink(f.contact_phone)}`)}
          ${dvRow('إيميل المسؤول', esc(f.contact_email))}
        </dl>
        <div class="dv-sec"><h4>${icon('chart')}الأداء</h4>
          <dl class="dv-grid">
            ${dvRow('الطلبات', `${fmtNum(nz(st.orders))} (${nz(st.active)} جارية)`)}
            ${dvRow('القطع', fmtNum(nz(st.pieces)))}
            ${isL ? dvRow('متوسط زمن التسليم', fmtHours(st.avg_hours)) : dvRow('الطلبات المستعجلة', fmtNum(nz(st.urgent)))}
            ${dvRow('آخر طلب', st.last_order ? fmtFull(Date.parse(st.last_order)) : '—')}
          </dl></div>
        <div class="dv-sec"><h4>${icon('pin')}الفروع (${brs.length})</h4>
          ${brs.length ? `<ul class="dv-list">${brs.map(b => `<li><b>${esc(b.name)}</b> ${b.active ? '' : '<span class="badge off">غير نشط</span>'}
            <span class="sub-cell">${esc(b.address)}</span>
            <span class="sub-cell">المدير: ${esc(b.manager_name || '—')} · ${telLink(b.manager_phone)}</span>
            ${mapLink(b.lat, b.lng)}</li>`).join('')}</ul>` : '<p class="muted-note" style="padding:8px 0">ما أضافوا فروع بعد</p>'}</div>
        <div class="dv-sec"><h4>${icon('users')}${isL ? `المناديب (${people.length})` : `حسابات الفروع (${people.length})`}</h4>
          ${people.length ? `<ul class="dv-list">${people.map(x => `<li><b>${esc(x.name)}</b> <span dir="ltr" class="muted">@${esc(x.username)}</span>
            ${x.active ? '' : '<span class="badge off">موقوف</span>'}${x.phone ? ` · ${telLink(x.phone)}` : ''}</li>`).join('')}</ul>` : '<p class="muted-note" style="padding:8px 0">ما فيه حسابات تابعة</p>'}</div>
        ${canToggle ? `<div class="dv-actions"><button type="button" class="btn ${p.active ? 'btn-light' : 'btn-primary'}" id="btnToggle">${icon('power')}${p.active ? 'إيقاف الحساب' : 'تفعيل الحساب'}</button></div>` : ''}`);
      $('#btnToggle')?.addEventListener('click', async e => {
        const ok = await confirmAsk(p.active ? 'إيقاف الحساب؟' : 'تفعيل الحساب؟',
          p.active ? `بيوقف ${f.brand_name || p.name} مع كل حساباته التابعة (${isL ? 'المناديب' : 'حسابات الفروع'}). ما راح يقدرون يدخلون ولا يستقبلون طلبات.`
            : `بيرجع ${f.brand_name || p.name} يدخل. الحسابات التابعة يفعّلها صاحب الحساب بنفسه.`,
          p.active ? 'إيقاف' : 'تفعيل');
        if (!ok) return;
        await busy(e.currentTarget, async () => {
          try {
            await callFunction(db, { action: 'staff_update', id: p.id, active: !p.active });
            toast(p.active ? 'تم إيقاف الحساب' : 'تم تفعيل الحساب ✓');
            $('#dlgView').close();
            await this.refresh();
          } catch (ex) { toast(errText(ex)); }
        });
      });
    },
  };
  return page;
}

Pages.laundries = entityPage('laundry');
Pages.facilities = entityPage('facility');

/* ---------- الطلبات ---------- */
Pages.orders = {
  icon: 'cart',
  group: 'التشغيل',
  title: () => 'الطلبات',
  sub: () => 'كل طلبات المنشآت عبر لاندريا',
  allowed: () => has('orders'),
  f: { q: '', status: '', laundry: '', urgent: false, days: 30, limit: 50 },
  rows: [],
  laundries: new Map(),

  async show(el) {
    this.el = el;
    el.innerHTML = skeleton(2);
    await this.load();
    this.draw();
  },
  async refresh() { await this.load(); this.draw(); },
  async load() {
    const [o, l] = await Promise.all([
      db.from('orders').select('*').eq('source', 'hotel').order('id', { ascending: false }).limit(1500),
      db.from('profiles').select('id,name').eq('role', 'admin').limit(2000),
    ]);
    if (o.error) throw o.error;
    this.laundries = new Map((l.data || []).map(x => [x.id, x.name]));
    this.rows = o.data.map(r => { const x = rowToOrder(r); x.status = tripStatus(x); return x; });
  },
  filtered() {
    const f = this.f, q = norm(f.q);
    const since = f.days ? Date.now() - f.days * DAY : 0;
    return this.rows.filter(o => (!f.status || o.status === f.status) && (!f.laundry || o.laundryId === f.laundry)
      && (!f.urgent || o.urgent) && (!since || o.requestedAt >= since)
      && (!q || norm(`${o.id} ${o.customer} ${o.branchName}`).includes(q)));
  },
  draw() {
    const f = this.f, all = this.filtered();
    const shown = all.slice(0, f.limit);
    const sum = all.filter(o => o.status !== 'cancelled');
    const laundryOpts = [...this.laundries].map(([id, n]) => `<option value="${id}"${f.laundry === id ? ' selected' : ''}>${esc(n)}</option>`).join('');
    const statusOpts = STATUS_ORDER.map(s => `<option value="${s}"${f.status === s ? ' selected' : ''}>${ORDER_STATUS[s][0]}</option>`).join('');
    const body = shown.map(o => `<tr>
      <td class="h-id">#${o.id}${o.urgent ? ` <span class="chip urgent">${icon('bolt')}مستعجل</span>` : ''}</td>
      <td><span class="cell-name">${esc(o.customer)}</span><span class="sub-cell">${esc(o.branchName)}</span></td>
      <td data-label="المغسلة">${esc(this.laundries.get(o.laundryId) || '—')}</td>
      <td>${statusBadge(o.status)}</td>
      <td data-label="القطع" class="num">${o.items}</td>
      <td data-label="المبلغ" class="num">${o.amount == null ? '<span class="muted">بانتظار التسعير</span>' : fmtMoney(o.amount)}</td>
      <td data-label="الطلب" class="h-date">${fmtDateTime(o.requestedAt)}</td>
      <td><button type="button" class="btn-details" data-id="${o.id}">التفاصيل${icon('chevron')}</button></td></tr>`).join('');
    this.el.innerHTML = `
      <div class="kpi-grid">
        ${kpi({ ic: 'cart', label: 'الطلبات (حسب الفلتر)', value: fmtNum(sum.length), foot: `${fmtNum(all.length - sum.length)} ملغي` })}
        ${kpi({ ic: 'layers', label: 'القطع', value: fmtNum(sum.reduce((s, o) => s + o.items, 0)), unit: 'قطعة' })}
        ${kpi({ ic: 'bolt', label: 'المستعجلة', value: fmtNum(sum.filter(o => o.urgent).length), foot: pct(sum.filter(o => o.urgent).length, sum.length) + ' من الطلبات', tone: ['#fdeceb', '#b42318'] })}
        ${kpi({ ic: 'refresh', label: 'جارية الآن', value: fmtNum(sum.filter(o => !o.deliveredAt).length), tone: ['#e0f2fe', '#0369a1'] })}
      </div>
      <div class="a-row"><section class="card a-card"><div class="card-body">
        <div class="toolbar">
          <div class="search-box">${icon('search')}<input class="input" id="oQ" type="search" placeholder="رقم الطلب أو اسم المنشأة أو الفرع" value="${esc(f.q)}"></div>
          <select class="input" id="oStatus"><option value="">كل الحالات</option>${statusOpts}</select>
          <select class="input" id="oLaundry"><option value="">كل المغاسل</option>${laundryOpts}</select>
          <select class="input" id="oDays">${[[7, 'آخر 7 أيام'], [30, 'آخر 30 يوم'], [90, 'آخر 90 يوم'], [0, 'كل الفترات']].map(([d, t]) => `<option value="${d}"${f.days === d ? ' selected' : ''}>${t}</option>`).join('')}</select>
          <label class="layer-opt"><input type="checkbox" id="oUrgent"${f.urgent ? ' checked' : ''}>مستعجل فقط</label>
          <span class="grow"></span>
          <button type="button" class="btn btn-light btn-sm" id="oCsv">${icon('download')}تصدير CSV</button>
        </div>
        ${shown.length ? `<div class="table-wrap"><table class="table h-table"><thead><tr><th>الطلب</th><th>المنشأة</th><th>المغسلة</th><th>الحالة</th><th>القطع</th><th>المبلغ</th><th>تاريخ الطلب</th><th></th></tr></thead><tbody>${body}</tbody></table></div>
          <div class="pager"><span>عرض ${shown.length} من ${all.length}</span>${all.length > shown.length ? '<button type="button" class="btn btn-light btn-sm" id="oMore">عرض المزيد</button>' : ''}</div>`
          : emptyHTML('cart', 'ما فيه طلبات', 'غيّر الفلتر أو الفترة')}
      </div></section></div>`;

    const q$ = $('#oQ', this.el);
    q$.oninput = () => { f.q = q$.value; f.limit = 50; this.draw(); const n = $('#oQ', this.el); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
    $('#oStatus', this.el).onchange = e => { f.status = e.target.value; f.limit = 50; this.draw(); };
    $('#oLaundry', this.el).onchange = e => { f.laundry = e.target.value; f.limit = 50; this.draw(); };
    $('#oDays', this.el).onchange = e => { f.days = Number(e.target.value); f.limit = 50; this.draw(); };
    $('#oUrgent', this.el).onchange = e => { f.urgent = e.target.checked; f.limit = 50; this.draw(); };
    $('#oMore', this.el)?.addEventListener('click', () => { f.limit += 100; this.draw(); });
    $('#oCsv', this.el).onclick = () => downloadCSV(`landria-orders-${new Date().toISOString().slice(0, 10)}.csv`,
      ['رقم الطلب', 'المنشأة', 'الفرع', 'المغسلة', 'الحالة', 'مستعجل', 'القطع', 'المبلغ', 'تاريخ الطلب', 'تاريخ التسليم'],
      all.map(o => [o.id, o.customer, o.branchName, this.laundries.get(o.laundryId) || '', ORDER_STATUS[o.status][0], o.urgent ? 'نعم' : 'لا', o.items, o.amount ?? '', fmtFull(o.requestedAt), o.deliveredAt ? fmtFull(o.deliveredAt) : '']));
    $$('[data-id]', this.el).forEach(b => { b.onclick = () => this.open(Number(b.dataset.id)); });
  },
  open(id) {
    const o = this.rows.find(x => x.id === id);
    if (!o) return;
    const steps = [
      ['تم الطلب', o.requestedAt], ['قبل المندوب الطلب', o.pickupAcceptedAt], ['استلم الغسيل من المنشأة', o.collectedAt],
      ['تعيين مندوب التوصيل', o.returnAcceptedAt], ['تم التسليم', o.deliveredAt], ['أُلغي', o.cancelledAt],
    ].filter(s => s[1]);
    openView(`
      <div class="dv-head"><div><h2>طلب #${o.id} ${o.urgent ? `<span class="chip urgent">${icon('bolt')}مستعجل</span>` : ''}</h2>${statusBadge(o.status)}</div>
        <button type="button" class="btn btn-light btn-sm" data-close>إغلاق</button></div>
      <dl class="dv-grid">
        ${dvRow('المنشأة', `${esc(o.customer)} <span class="tag gray">${esc(typeLabel(o.customerType))}</span>`)}
        ${dvRow('الفرع', esc(o.branchName))}
        ${dvRow('العنوان', esc(o.address))}
        ${dvRow('جوال التواصل', telLink(o.phone))}
        ${dvRow('المغسلة', esc(this.laundries.get(o.laundryId) || 'غير موزع'))}
        ${dvRow('مندوب الاستلام', `${esc(o.pickupAgent || '—')}${o.pickupDriverPhone ? ` · ${telLink(o.pickupDriverPhone)}` : ''}`)}
        ${dvRow('مندوب التوصيل', `${esc(o.returnDriverName || '—')}${o.returnDriverPhone ? ` · ${telLink(o.returnDriverPhone)}` : ''}`)}
        ${dvRow('المبلغ', o.amount == null ? 'بانتظار التسعير' : fmtMoney(o.amount))}
      </dl>
      ${o.lines?.length ? `<div class="dv-sec"><h4>${icon('layers')}الأصناف (${piecesText(o.items)})</h4>
        <div class="table-wrap"><table class="table"><thead><tr><th>الصنف</th><th>العدد</th><th>سعر القطعة</th></tr></thead>
        <tbody>${o.lines.map(l => `<tr><td>${esc(l.name)}</td><td class="num">${l.qty}</td><td class="num">${l.price == null ? '—' : fmtMoney(l.price)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
      ${o.notes ? `<div class="dv-sec"><h4>${icon('edit')}ملاحظات المنشأة</h4><p style="margin:0">${esc(o.notes)}</p></div>` : ''}
      <div class="dv-sec"><h4>${icon('clock')}مراحل الطلب</h4>
        <ul class="timeline">${steps.map(([t, ts]) => `<li>${esc(t)}<small>${fmtFull(ts)}</small></li>`).join('')}</ul></div>`);
  },
};

/* ---------- الخريطة ---------- */
const MAP_STATUS_COLOR = (s) => (s === 'signed' ? '#1baf7a' : s === 'rejected' ? '#e34948' : s === 'new' ? '#898781' : '#eb6834');

Pages.map = {
  icon: 'map',
  group: 'التشغيل',
  title: () => 'الخريطة',
  sub: () => 'مواقع المغاسل والمنشآت والمغاسل المرصودة في الرياض',
  allowed: () => hasAny('laundries', 'facilities', 'research', 'field'),
  map: null,
  layers: {},
  on: { laundry: true, facility: true, lead: true },

  async show(el) {
    this.el = el;
    const parts = [];
    if (has('laundries')) parts.push(['laundry', 'var(--viz-1)', 'مغاسل مسجلة']);
    if (has('facilities')) parts.push(['facility', 'var(--viz-3)', 'منشآت']);
    if (hasAny('research', 'field')) parts.push(['lead', 'var(--viz-2)', 'مغاسل مرصودة']);
    el.innerHTML = `
      <div class="toolbar"><div class="map-layers" id="mapLayers">${parts.map(([k, c, t]) => `
        <label class="layer-opt"><input type="checkbox" data-layer="${k}"${this.on[k] ? ' checked' : ''}><span class="dot" style="background:${c}"></span>${t} <span class="muted" data-cnt="${k}"></span></label>`).join('')}</div></div>
      <div id="bigMap" class="a-map" dir="ltr"></div>
      <div class="map-legend" id="mapLegend"></div>`;
    if (this.map) { this.map.remove(); this.map = null; }
    const L = window.L;
    if (!L) { $('#bigMap').innerHTML = '<p class="muted-note">تعذّر تحميل الخريطة. تأكد من الإنترنت.</p>'; return; }
    this.map = L.map('bigMap', { zoomControl: true, minZoom: 9 }).setView(RIYADH, 11);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles © Esri' }).addTo(this.map);
    await this.load();
    $('#mapLayers').onchange = e => {
      const k = e.target.dataset.layer;
      if (!k) return;
      this.on[k] = e.target.checked;
      this.layers[k] && (this.on[k] ? this.layers[k].addTo(this.map) : this.map.removeLayer(this.layers[k]));
    };
  },

  async load() {
    const L = window.L;
    const pts = [];
    const mk = (lat, lng, color, html) => L.circleMarker([lat, lng], { radius: 8, color: '#fff', weight: 2, fillColor: color, fillOpacity: .95 }).bindPopup(`<div class="pop">${html}</div>`);
    for (const k of Object.keys(this.layers)) this.layers[k].remove();
    this.layers = {};

    if (hasAny('laundries', 'facilities')) {
      await loadEntities(true);
      const owner = new Map(Ent.profiles.map(p => [p.id, p]));
      const groups = { laundry: [], facility: [] };
      for (const b of Ent.branches.filter(x => x.active)) {
        const o = owner.get(b.owner_id);
        if (!o) continue;
        const kind = o.role === 'admin' ? 'laundry' : 'facility';
        if (!has(kind === 'laundry' ? 'laundries' : 'facilities') || b.lat == null) continue;
        const f = Ent.facilities.get(o.id);
        groups[kind].push(mk(b.lat, b.lng, kind === 'laundry' ? '#2a78d6' : '#1baf7a',
          `<b>${esc(f?.brand_name || o.name)}</b><small>${esc(b.name)}${kind === 'facility' ? ` · ${esc(typeName(f))}` : ''}</small><small>${esc(b.address)}</small>${mapLink(b.lat, b.lng, 'فتح في خرائط قوقل')}`));
        pts.push([b.lat, b.lng]);
      }
      for (const [k, arr] of Object.entries(groups)) {
        if (!arr.length && !has(k === 'laundry' ? 'laundries' : 'facilities')) continue;
        this.layers[k] = L.layerGroup(arr);
        if (this.on[k]) this.layers[k].addTo(this.map);
        const c = $(`[data-cnt="${k}"]`); if (c) c.textContent = `(${arr.length})`;
      }
    }
    if (hasAny('research', 'field')) {
      const { data, error } = await db.from('field_leads').select('id,name,status,district,lat,lng,phone,kind').limit(5000);
      if (error) throw error;
      const arr = data.map(x => { pts.push([x.lat, x.lng]); return mk(x.lat, x.lng, MAP_STATUS_COLOR(x.status),
        `<b>${esc(x.name)}</b><small>${esc(LEAD_KIND[x.kind] || '')}${x.district ? ` · ${esc(x.district)}` : ''}</small><small>${LEAD_STATUS[x.status]?.[0] || ''}</small>${mapLink(x.lat, x.lng, 'فتح في خرائط قوقل')}`); });
      this.layers.lead = L.layerGroup(arr);
      if (this.on.lead) this.layers.lead.addTo(this.map);
      const c = $('[data-cnt="lead"]'); if (c) c.textContent = `(${arr.length})`;
      $('#mapLegend').innerHTML = [['#898781', 'مرصودة جديدة'], ['#eb6834', 'قيد المتابعة'], ['#1baf7a', 'تم تسجيلها'], ['#e34948', 'مرفوضة']]
        .map(([c2, t]) => `<span><i style="background:${c2}"></i>${t}</span>`).join('') + '<span class="muted">· ألوان نقاط المغاسل المرصودة</span>';
    }
    setTimeout(() => {
      this.map.invalidateSize();
      if (pts.length) this.map.fitBounds(pts, { padding: [40, 40], maxZoom: 14 });
    }, 80);
  },
};
