'use strict';
/* =====================================================
   الرصد الميداني — الباحث ينزل ويرصد المغاسل، والمدير يتابع الأداء
   الباحث (field) يشوف رصداته بس. من عنده (research) يشوف الكل.
   ===================================================== */

const leadPhoneOk = p => /^(05\d{8}|\+?9665\d{8}|0?1[1-7]\d{7}|\+?9661[1-7]\d{7})$/.test(p);
const starsHTML = n => `<span class="stars" aria-label="${n || 0} من 5">${[1, 2, 3, 4, 5].map(i => `<span class="${i <= (n || 0) ? 'on' : ''}">${icon('star')}</span>`).join('')}</span>`;
// بيانات خاصة بكل نوع منشأة (تتخزن في field_leads.details)
const YN = [['', 'غير محدد'], ['yes', 'نعم'], ['no', 'لا']];
const FREQ = [['', 'غير محدد'], ['daily', 'يومي'], ['weekly', 'أسبوعي'], ['as_needed', 'حسب الحاجة']];
const WANT = [['', 'غير محدد'], ['yes', 'نعم'], ['no', 'لا'], ['maybe', 'محتمل']];
const TYPE_DETAILS = {
  hotel: { title: 'بيانات الفندق', sub: 'حجم الفندق وكيف يغسل حاليًا. كل الخانات اختيارية.', fields: [
    { t: 'seg', k: 'stars', l: 'تصنيف الفندق', opts: [['none', 'غير مصنف'], ['1', 'نجمة'], ['2', 'نجمتين'], ['3', '3 نجوم'], ['4', '4 نجوم'], ['5', '5 نجوم']], full: 1 },
    { t: 'num', k: 'rooms', l: 'عدد الغرف', max: 5000 }, { t: 'num', k: 'suites', l: 'عدد الأجنحة', max: 2000 },
    { t: 'num', k: 'floors', l: 'عدد الأدوار', max: 200 }, { t: 'num', k: 'staff', l: 'عدد الموظفين', hint: 'تقريبي', max: 20000 },
    { t: 'num', k: 'occupancy', l: 'نسبة الإشغال', hint: '% إذا توفرت', max: 100 },
    { t: 'seg', k: 'inhouse', l: 'هل يوجد قسم غسيل داخلي؟', opts: YN, full: 1 },
    { t: 'seg', k: 'external', l: 'هل يتعامل مع مغسلة خارجية؟', opts: YN, full: 1 },
    { t: 'text', k: 'provider', l: 'اسم المغسلة المتعاقد معها', ph: 'إن وجدت', full: 1 },
    { t: 'seg', k: 'freq', l: 'عدد مرات طلب الغسيل', opts: FREQ, full: 1 },
    { t: 'chips', k: 'linen', l: 'نوع المفروشات', opts: [['sheets', 'شراشف'], ['towels', 'مناشف'], ['covers', 'أغطية'], ['other', 'أخرى']] },
    { t: 'seg', k: 'wants_new', l: 'هل يرغب بالتعامل مع مغسلة جديدة؟', opts: WANT, full: 1 },
    { t: 'text', k: 'contract_person', l: 'الشخص المسؤول عن التعاقد', ph: 'الاسم والمسمى', full: 1 }] },
  furnished_apartments: { title: 'بيانات الشقق المفروشة', sub: 'عدد الوحدات وكيف يغسلون حاليًا. كل الخانات اختيارية.', fields: [
    { t: 'chips', k: 'unit_types', l: 'نوع الوحدات', opts: [['studio', 'استوديو'], ['one', 'شقق غرفة'], ['two', 'غرفتين'], ['multi', 'متعددة']] },
    { t: 'num', k: 'units', l: 'عدد الوحدات', max: 5000 }, { t: 'num', k: 'buildings', l: 'عدد المباني', max: 500 },
    { t: 'seg', k: 'inhouse', l: 'هل يوجد غسيل داخلي؟', opts: YN, full: 1 },
    { t: 'seg', k: 'guest_service', l: 'هل يتم توفير خدمة غسيل للنزلاء؟', opts: YN, full: 1 },
    { t: 'seg', k: 'external', l: 'هل تتعامل مع مغسلة خارجية؟', opts: YN, full: 1 },
    { t: 'text', k: 'provider', l: 'اسم المغسلة الحالية', ph: 'إن وجدت', full: 1 },
    { t: 'seg', k: 'freq', l: 'عدد مرات الغسيل', opts: FREQ, full: 1 },
    { t: 'seg', k: 'linen_service', l: 'هل تحتاج خدمة غسيل المفروشات؟', opts: YN, full: 1 },
    { t: 'seg', k: 'contract', l: 'هل يوجد عقد حالي؟', opts: YN, full: 1 },
    { t: 'text', k: 'contract_len', l: 'مدة العقد', ph: 'مثال: سنة', full: 1 },
    { t: 'seg', k: 'interest', l: 'الرغبة بالتعاقد', opts: [['', 'غير محدد'], ['yes', 'مهتم'], ['no', 'غير مهتم'], ['follow', 'يحتاج متابعة']], full: 1 }] },
  restaurant: { title: 'بيانات المطعم', sub: 'حجم المطعم وكيف يغسل حاليًا. كل الخانات اختيارية.', fields: [
    { t: 'num', k: 'branches', l: 'عدد الفروع', max: 500 }, { t: 'num', k: 'staff', l: 'عدد الموظفين', max: 5000 },
    { t: 'num', k: 'seats', l: 'عدد المقاعد', max: 5000 },
    { t: 'seg', k: 'inhouse', l: 'هل يوجد غسيل داخلي؟', opts: YN, full: 1 },
    { t: 'seg', k: 'external', l: 'هل يتعامل مع مغسلة خارجية؟', opts: YN, full: 1 },
    { t: 'text', k: 'provider', l: 'اسم المغسلة الحالية', ph: 'إن وجدت', full: 1 },
    { t: 'num', k: 'volume', l: 'كمية الغسيل الأسبوعية', hint: 'قطعة', max: 1000000 },
    { t: 'seg', k: 'freq', l: 'عدد مرات الغسيل', opts: FREQ, full: 1 },
    { t: 'chips', k: 'needs', l: 'وش يحتاجون', opts: [['uniforms', 'ملابس الموظفين'], ['tablecloths', 'مفارش الطاولات'], ['napkins', 'المناديل'], ['kitchen', 'مناشف المطبخ'], ['aprons', 'المرايل']] },
    { t: 'seg', k: 'contract', l: 'هل يوجد عقد حالي؟', opts: YN, full: 1 },
    { t: 'seg', k: 'wants_new', l: 'هل يرغب بالتعامل مع مغسلة جديدة؟', opts: WANT, full: 1 }] },
  laundry: { title: 'التعامل والأسعار', sub: 'شروط التعامل وأسعار الخدمات إذا كانت متاحة. كل الخانات اختيارية.', fields: [
    { t: 'seg', k: 'corp_contracts', l: 'هل تستقبل عقود شركات وفنادق؟', opts: YN, full: 1 },
    { t: 'seg', k: 'special_prices', l: 'هل لديها أسعار خاصة للمنشآت؟', opts: YN, full: 1 },
    { t: 'text', k: 'turnaround', l: 'متوسط مدة تنفيذ الطلب', ph: 'مثال: 24 ساعة أو يومين' },
    { t: 'text', k: 'min_order', l: 'الحد الأدنى للطلب', ph: 'كمية أو مبلغ، مثال: 50 كجم' },
    { t: 'chips', k: 'payment', l: 'طريقة الدفع', opts: [['cash', 'نقدي'], ['transfer', 'تحويل'], ['credit', 'آجل'], ['online', 'إلكتروني']] },
    { t: 'num', k: 'price_piece', l: 'سعر غسل وكوي القطعة', hint: 'ر.س', max: 100000, dec: 1 },
    { t: 'num', k: 'price_kg', l: 'سعر الكيلو', hint: 'ر.س', max: 100000, dec: 1 },
    { t: 'num', k: 'price_bedding', l: 'سعر المفروشات', hint: 'ر.س', max: 100000, dec: 1 },
    { t: 'num', k: 'price_monthly', l: 'أسعار العقود الشهرية', hint: 'ر.س', max: 10000000, dec: 1 },
    { t: 'num', k: 'delivery_fee', l: 'رسوم التوصيل', hint: 'ر.س', max: 100000, dec: 1 }] },
};
const SPECIAL_TYPES = ['hotel', 'furnished_apartments', 'restaurant'];
const detailFieldHTML = (ty, f) => {
  const n = 'd_' + ty + '_' + f.k, full = f.full ? ' full' : '';
  if (f.t === 'num') return `<label class="field${full}"><span>${f.l}${f.hint ? ` <span class="field-hint">${f.hint}</span>` : ''}</span><input name="${n}" class="input" dir="ltr" inputmode="${f.dec ? 'decimal' : 'numeric'}" maxlength="8" placeholder="0"></label>`;
  if (f.t === 'text') return `<label class="field${full}"><span>${f.l}</span><input name="${n}" class="input" maxlength="80" placeholder="${f.ph || ''}"></label>`;
  if (f.t === 'seg') {
    const opts = f.opts.filter(([v]) => v !== '');
    return `<div class="qa${opts.length > 3 ? ' wide' : ''}"><span class="qa-q">${f.l}</span><div class="qa-opts" role="radiogroup" aria-label="${f.l}">${opts.map(([v, t]) => `<label class="qa-opt"><input type="radio" name="${n}" value="${v}"><span>${t}</span></label>`).join('')}</div></div>`;
  }
  if (f.t === 'chips') return `<div class="field full"><span>${f.l}</span><div class="chk-chips">${f.opts.map(([v, t]) => `<label class="chk-chip"><input type="checkbox" name="${n}" value="${v}"><span>${t}</span></label>`).join('')}</div></div>`;
  return `<div class="field full"><div class="toggle-row"><label class="toggle-opt"><input type="checkbox" name="${n}">${f.l}</label></div></div>`;
};
const typeCardHTML = ty => {
  const d = TYPE_DETAILS[ty];
  return `
        <section class="card fac-card" data-tcard="${ty}" hidden>
          <header class="card-head"><div><h3>${d.no || 3}. ${d.title}</h3><p>${d.sub}</p></div></header>
          <div class="card-body">
            <div class="form-grid">${d.fields.filter(f => f.t === 'num' || f.t === 'text').map(f => detailFieldHTML(ty, f)).join('')}</div>
            <div class="qa-grid">${d.fields.filter(f => f.t === 'seg').map(f => detailFieldHTML(ty, f)).join('')}</div>
            <div class="form-grid" style="margin-top:14px">${d.fields.filter(f => f.t === 'chips' || f.t === 'tog').map(f => detailFieldHTML(ty, f)).join('')}</div>
          </div>
        </section>`;
};
const readDetails = (form, ty) => {
  const out = {};
  for (const f of TYPE_DETAILS[ty].fields) {
    const n = 'd_' + ty + '_' + f.k;
    if (f.t === 'num') { const v = normDigits(form.elements[n].value).replace(/\s+/g, ''); out[f.k] = v === '' ? null : (f.dec ? /^\d+(\.\d+)?$/ : /^\d+$/).test(v) ? Number(v) : NaN; }
    else if (f.t === 'text') out[f.k] = form.elements[n].value.trim() || null;
    else if (f.t === 'seg') out[f.k] = form.querySelector('input[name="' + n + '"]:checked')?.value || null;
    else if (f.t === 'chips') out[f.k] = $$('input[name="' + n + '"]:checked', form).map(x => x.value);
    else out[f.k] = form.elements[n].checked;
  }
  return out;
};
const fillDetails = (form, ty, d) => {
  d = d || {};
  for (const f of TYPE_DETAILS[ty].fields) {
    const n = 'd_' + ty + '_' + f.k, v = d[f.k];
    if (f.t === 'num' || f.t === 'text') form.elements[n].value = v ?? '';
    else if (f.t === 'seg') $$('input[name="' + n + '"]', form).forEach(x => { x.checked = v != null && x.value === String(v); });
    else if (f.t === 'chips') $$('input[name="' + n + '"]', form).forEach(x => { x.checked = (v || []).includes(x.value); });
    else form.elements[n].checked = !!v;
  }
};
const detailRowsHTML = (ty, d) => {
  d = d || {};
  return TYPE_DETAILS[ty].fields.map(f => {
    const v = d[f.k], opt = x => (f.opts || []).find(o => o[0] === String(x));
    let out = '';
    if (f.t === 'num') out = v == null ? '' : fmtNum(v) + (f.hint ? ' ' + f.hint : '');
    else if (f.t === 'text') out = esc(v || '');
    else if (f.t === 'seg') out = v && opt(v) ? esc(opt(v)[1]) : '';
    else if (f.t === 'chips') out = (v || []).map(x => '<span class="tag">' + esc(opt(x) ? opt(x)[1] : x) + '</span>').join(' ');
    else out = v ? '<span class="tag green">نعم</span>' : '<span class="tag gray">لا</span>';
    return dvRow(f.l, out);
  }).join('');
};
const leadType = l => (l.facility_type === 'other' && l.facility_type_other ? l.facility_type_other : FACILITY_TYPES[l.facility_type] || 'مغسلة');
const todayStr = () => new Date().toISOString().slice(0, 10);
const dueLead = l => l.next_followup && l.next_followup <= todayStr() && !['signed', 'rejected'].includes(l.status);

Pages.leads = {
  icon: 'target',
  group: 'النمو',
  title: () => 'جميع المنشآت',
  sub: () => (has('research') ? 'المنشآت اللي سجّلها الباحثون في زياراتهم الميدانية وحالة كل واحدة' : 'المنشآت اللي سجّلتها، ومتابعاتك'),
  allowed: () => hasAny('field', 'research'),
  rows: [],
  names: new Map(),
  f: { q: '', status: '', kind: '', by: '', due: false, limit: 50 },

  async show(el) {
    this.el = el;
    $('#pageTools').innerHTML = `<button type="button" class="btn btn-primary" id="btnNewLead">${icon('plus')}تسجيل منشأة جديدة</button>`;
    $('#btnNewLead').onclick = () => openLeadForm(null);
    el.innerHTML = skeleton(2);
    await this.load();
    this.draw();
  },
  async refresh() { await this.load(); this.draw(); },
  async load() {
    const [l, p] = await Promise.all([
      db.from('field_leads').select('*').order('created_at', { ascending: false }).limit(3000),
      has('research') ? db.from('profiles').select('id,name').eq('role', 'staff').limit(500) : Promise.resolve({ data: [] }),
    ]);
    if (l.error) throw l.error;
    this.rows = l.data;
    this.names = new Map([[me.id, me.name], ...(p.data || []).map(x => [x.id, x.name])]);
  },
  filtered() {
    const f = this.f, q = norm(f.q);
    return this.rows.filter(l => (!f.status || l.status === f.status) && (!f.kind || l.kind === f.kind) && (!f.by || l.created_by === f.by)
      && (!f.due || dueLead(l)) && (!q || norm(`${l.name} ${l.owner_name || ''} ${l.phone || ''} ${l.district || ''}`).includes(q)));
  },
  draw() {
    const f = this.f, all = this.filtered(), shown = all.slice(0, f.limit);
    const rows = this.rows, researcher = has('research');
    const weekAgo = Date.now() - 7 * DAY;
    const kpis = [
      kpi({ ic: 'target', label: researcher ? 'المنشآت المسجلة' : 'منشآتي', value: fmtNum(rows.length), foot: `${fmtNum(rows.filter(l => Date.parse(l.created_at) >= weekAgo).length)} هذا الأسبوع`, tone: ['#e0f2fe', '#0369a1'] }),
      kpi({ ic: 'calendar', label: 'متابعات مستحقة', value: fmtNum(rows.filter(dueLead).length), foot: 'موعدها اليوم أو فات', tone: rows.some(dueLead) ? ['#fdeceb', '#b42318'] : ['#e6f6e6', '#1d7a3a'] }),
      kpi({ ic: 'star', label: 'مهتمة / قيد التفاوض', value: fmtNum(rows.filter(l => ['interested', 'negotiating'].includes(l.status)).length), tone: ['#fdf1dc', '#a35b00'] }),
      kpi({ ic: 'checkCircle', label: 'تم تسجيلها في لاندريا', value: fmtNum(rows.filter(l => l.status === 'signed').length), foot: `تحويل ${pct(rows.filter(l => l.status === 'signed').length, rows.length)}`, tone: ['#e6f6e6', '#1d7a3a'] }),
    ].join('');

    const statusOpts = Object.entries(LEAD_STATUS).map(([k, [t]]) => `<option value="${k}"${f.status === k ? ' selected' : ''}>${t}</option>`).join('');
    const kindOpts = Object.entries(LEAD_KIND).map(([k, t]) => `<option value="${k}"${f.kind === k ? ' selected' : ''}>${t}</option>`).join('');
    const byOpts = [...this.names].filter(([id]) => rows.some(l => l.created_by === id)).map(([id, n]) => `<option value="${id}"${f.by === id ? ' selected' : ''}>${esc(n)}</option>`).join('');

    const body = shown.map(l => `<tr>
      <td><span class="cell-name">${esc(l.name)}</span><span class="sub-cell">${l.cr_number ? `س.ت <span dir="ltr">${esc(l.cr_number)}</span>` : esc(l.owner_name || '')}</span></td>
      <td data-label="الجوال">${telLink(l.phone)}</td>
      <td data-label="الحي">${esc(l.district || '—')}</td>
      <td>${leadBadge(l.status)}</td>
      <td data-label="النوع"><span class="tag gray">${esc(leadType(l))}</span>${(l.facility_type || 'laundry') === 'laundry' && LEAD_KIND[l.kind] ? `<span class="sub-cell">${esc(LEAD_KIND[l.kind])}</span>` : ''}</td>
      <td data-label="التقييم">${l.rating ? starsHTML(l.rating) : '—'}</td>
      <td data-label="الطاقة" class="num">${l.machines != null ? `${l.machines} ماكينة` : '—'}${l.capacity_kg ? `<span class="sub-cell">${fmtNum(l.capacity_kg)} كجم/يوم</span>` : ''}</td>
      <td data-label="المتابعة" class="${dueLead(l) ? 'due-late' : ''}">${l.next_followup ? fmtDay(l.next_followup) : '—'}</td>
      ${researcher ? `<td data-label="الباحث">${esc(this.names.get(l.created_by) || '—')}</td>` : ''}
      <td data-label="الرصد" class="h-date">${fmtDateTime(Date.parse(l.created_at))}</td>
      <td><button type="button" class="btn-details" data-id="${l.id}">التفاصيل${icon('chevron')}</button></td></tr>`).join('');

    this.el.innerHTML = `
      <div class="kpi-grid">${kpis}</div>
      <div class="a-row"><section class="card a-card"><div class="card-body">
        <div class="toolbar">
          <div class="search-box">${icon('search')}<input class="input" id="lQ" type="search" placeholder="اسم المغسلة أو المالك أو الجوال أو الحي" value="${esc(f.q)}"></div>
          <select class="input" id="lStatus"><option value="">كل الحالات</option>${statusOpts}</select>
          <select class="input" id="lKind"><option value="">كل الأنواع</option>${kindOpts}</select>
          ${researcher ? `<select class="input" id="lBy"><option value="">كل الباحثين</option>${byOpts}</select>` : ''}
          <label class="layer-opt"><input type="checkbox" id="lDue"${f.due ? ' checked' : ''}>متابعات مستحقة</label>
          <span class="grow"></span>
          ${researcher ? `<button type="button" class="btn btn-light btn-sm" id="lCsv">${icon('download')}تصدير CSV</button>` : ''}
        </div>
        ${shown.length ? `<div class="table-wrap"><table class="table h-table"><thead><tr>
            <th>المغسلة</th><th>الجوال</th><th>الحي</th><th>الحالة</th><th>النوع</th><th>التقييم</th><th>الطاقة</th><th>المتابعة</th>${researcher ? '<th>الباحث</th>' : ''}<th>الرصد</th><th></th>
          </tr></thead><tbody>${body}</tbody></table></div>
          <div class="pager"><span>عرض ${shown.length} من ${all.length}</span>${all.length > shown.length ? '<button type="button" class="btn btn-light btn-sm" id="lMore">عرض المزيد</button>' : ''}</div>`
          : emptyHTML('target', rows.length ? 'ما فيه نتائج' : 'ما فيه منشآت مسجلة بعد', rows.length ? 'غيّر البحث أو الفلتر' : 'اضغط «تسجيل منشأة جديدة» وسجّل أول منشأة')}
      </div></section></div>`;

    const q$ = $('#lQ', this.el);
    q$.oninput = () => { f.q = q$.value; f.limit = 50; this.draw(); const n = $('#lQ', this.el); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
    $('#lStatus', this.el).onchange = e => { f.status = e.target.value; f.limit = 50; this.draw(); };
    $('#lKind', this.el).onchange = e => { f.kind = e.target.value; f.limit = 50; this.draw(); };
    $('#lBy', this.el)?.addEventListener('change', e => { f.by = e.target.value; f.limit = 50; this.draw(); });
    $('#lDue', this.el).onchange = e => { f.due = e.target.checked; f.limit = 50; this.draw(); };
    $('#lMore', this.el)?.addEventListener('click', () => { f.limit += 100; this.draw(); });
    $('#lCsv', this.el)?.addEventListener('click', () => downloadCSV(`landria-leads-${todayStr()}.csv`,
      ['المغسلة', 'السجل التجاري', 'اسم السجل', 'الرقم الضريبي', 'المدير المفوض', 'جوال المدير', 'إيميل المدير', 'المسؤول', 'المسمى', 'جوال المسؤول', 'إيميل المسؤول', 'الحي', 'الشارع', 'رقم المبنى', 'الرمز البريدي', 'الرقم الإضافي', 'النوع', 'الحالة', 'الماكينات', 'الطاقة كجم/يوم', 'العمال', 'تخدم فنادق', 'توصيل', 'ترخيص', 'مستوى الأسعار', 'التقييم', 'المتابعة', 'الباحث', 'تاريخ الرصد', 'ملاحظات'],
      all.map(l => [l.name, l.cr_number, l.cr_name, l.vat_number, l.manager_name, l.manager_phone, l.manager_email, l.contact_name, l.contact_title, l.contact_phone, l.contact_email, l.district, l.street, l.building_no, l.postal_code, l.additional_no, LEAD_KIND[l.kind], LEAD_STATUS[l.status][0], l.machines, l.capacity_kg, l.employees,
        l.serves_hotels ? 'نعم' : 'لا', l.has_delivery ? 'نعم' : 'لا', l.has_license ? 'نعم' : 'لا', PRICE_LEVEL[l.price_level] || '', l.rating || '', l.next_followup || '',
        this.names.get(l.created_by) || '', fmtFull(Date.parse(l.created_at)), l.notes])));
    $$('[data-id]', this.el).forEach(b => { b.onclick = () => openLead(Number(b.dataset.id)); });
  },
};

/* ============ تفاصيل المغسلة المرصودة + سجل الزيارات ============ */
async function openLead(id) {
  const P = Pages.leads;
  const l = P.rows.find(x => x.id === id);
  if (!l) return;
  const { data: events, error } = await db.from('lead_events').select('*').eq('lead_id', id).order('created_at', { ascending: false });
  if (error) { toast(errText(error)); return; }
  const who = uid => P.names.get(uid) || 'باحث';
  const KIND = { visit: 'زيارة', call: 'اتصال', note: 'ملاحظة', status: 'تغيير حالة' };
  const svc = (l.services || []).map(s => `<span class="tag">${esc(LEAD_SERVICES[s] || s)}</span>`).join(' ') || '—';
  const yn = v => (v ? '<span class="tag green">نعم</span>' : '<span class="tag gray">لا</span>');
  const statusOpts = Object.entries(LEAD_STATUS).map(([k, [t]]) => `<option value="${k}"${l.status === k ? ' selected' : ''}>${t}</option>`).join('');

  let filesHTML = '';
  const fl = l.details?.files || [];
  if (fl.length) {
    const { data: su } = await db.storage.from('lead-files').createSignedUrls(fl.map(x => x.path), 3600);
    const urlOf = p => (su || []).find(x => x.path === p)?.signedUrl;
    filesHTML = `<div class="dv-sec"><h4>${icon('upload')}المرفقات (${fl.length})</h4><div class="file-grid">${fl.map(x => {
      const u = urlOf(x.path);
      if (!u) return `<span class="file-tile">${esc(x.name)}</span>`;
      return (x.type || '').startsWith('image/')
        ? `<a class="file-tile img" href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="${esc(x.name)}" loading="lazy"></a>`
        : `<a class="file-tile" href="${u}" target="_blank" rel="noopener">${icon('clipboard')}${esc(x.name)}</a>`;
    }).join('')}</div></div>`;
  }
  openView(`
    <div class="dv-head">
      <div><h2>${esc(l.name)}</h2>${leadBadge(l.status)} <span class="tag gray">${esc(leadType(l))}</span> ${starsHTML(l.rating)}</div>
      <button type="button" class="btn btn-light btn-sm" data-close>إغلاق</button>
    </div>
    <div class="dv-sec" style="margin-top:0"><h4>${icon('building')}بيانات التسجيل</h4>
    <dl class="dv-grid">
      ${dvRow('اسم السجل التجاري', esc(l.cr_name))}
      ${dvRow('رقم السجل التجاري', l.cr_number ? `<span dir="ltr">${esc(l.cr_number)}</span>` : '')}
      ${dvRow('الرقم الضريبي', l.vat_number ? `<span dir="ltr">${esc(l.vat_number)}</span>` : '')}
      ${dvRow('المدير المفوض', l.manager_name ? `${esc(l.manager_name)} · ${telLink(l.manager_phone)}` : esc(l.owner_name))}
      ${dvRow('إيميل المدير', esc(l.manager_email))}
      ${dvRow('الشخص المسؤول', l.contact_name ? `${esc(l.contact_name)}${l.contact_title ? ` (${esc(l.contact_title)})` : ''} · ${telLink(l.contact_phone)}` : telLink(l.phone))}
      ${dvRow('إيميل المسؤول', esc(l.contact_email))}
    </dl></div>
    <div class="dv-sec"><h4>${icon('pin')}العنوان</h4>
    <dl class="dv-grid">
      ${dvRow('الحي', esc(l.district))}
      ${dvRow('الشارع', esc(l.street))}
      ${dvRow('رقم المبنى', l.building_no)}
      ${dvRow('الرمز البريدي', l.postal_code)}
      ${dvRow('الرقم الإضافي', l.additional_no)}
    </dl></div>
    <div class="dv-sec"><h4>${icon('washer')}${SPECIAL_TYPES.includes(l.facility_type) ? TYPE_DETAILS[l.facility_type].title : 'عن المغسلة'}</h4>
    <dl class="dv-grid">
      ${SPECIAL_TYPES.includes(l.facility_type) ? detailRowsHTML(l.facility_type, l.details) : `
      ${dvRow('ساعات العمل', esc(l.hours))}
      ${dvRow('مستوى الأسعار', esc(PRICE_LEVEL[l.price_level]))}
      ${dvRow('الماكينات', l.machines)}
      ${dvRow('الطاقة اليومية', l.capacity_kg ? `${fmtNum(l.capacity_kg)} كجم` : '')}
      ${dvRow('عدد العمال', l.employees)}
      ${dvRow('تخدم الفنادق', yn(l.serves_hotels))}
      ${dvRow('عندها توصيل', yn(l.has_delivery))}
      ${dvRow('عندها ترخيص', yn(l.has_license))}
      ${dvRow('الخدمات', svc)}`}
      ${dvRow('الباحث', esc(who(l.created_by)))}
      ${dvRow('تاريخ الرصد', fmtFull(Date.parse(l.created_at)))}
      ${dvRow('المتابعة القادمة', l.next_followup ? `<span class="${dueLead(l) ? 'due-late' : ''}">${fmtDay(l.next_followup)}</span>` : '')}
    </dl></div>
    ${(l.facility_type || 'laundry') === 'laundry' ? `<div class="dv-sec"><h4>${icon('coins')}التعامل والأسعار</h4><dl class="dv-grid">${detailRowsHTML('laundry', l.details)}</dl></div>` : ''}
    ${filesHTML}
    ${l.notes ? `<div class="dv-sec"><h4>${icon('edit')}ملاحظات</h4><p style="margin:0">${esc(l.notes)}</p></div>` : ''}
    <div class="dv-actions" style="margin-top:14px;padding-top:0;border:0">${mapLink(l.lat, l.lng, 'افتح الموقع')}
      <button type="button" class="btn btn-light btn-sm" id="btnEditLead">${icon('edit')}تعديل البيانات</button></div>

    <div class="dv-sec"><h4>${icon('clipboard')}تسجيل زيارة أو متابعة</h4>
      <form class="log-form" id="formLog" novalidate>
        <div class="row">
          <label class="field"><span>النوع</span><select name="kind" class="input"><option value="visit">زيارة ميدانية</option><option value="call">اتصال</option><option value="note">ملاحظة</option></select></label>
          <label class="field"><span>الحالة بعد هذي المتابعة</span><select name="status" class="input">${statusOpts}</select></label>
        </div>
        <div class="row">
          <label class="field"><span>موعد المتابعة القادمة <span class="field-hint">اختياري</span></span><input name="followup" type="date" class="input" dir="ltr" value="${l.next_followup || ''}"></label>
          <span></span>
        </div>
        <label class="field"><span>وش صار؟</span><textarea name="note" class="input" rows="2" maxlength="500" placeholder="مثال: قابلت المالك، مهتم بالتعاقد، يبي عرض أسعار"></textarea></label>
        <p class="form-error" hidden></p>
        <div><button class="btn btn-primary" type="submit">${icon('check')}حفظ</button></div>
      </form></div>

    <div class="dv-sec"><h4>${icon('clock')}سجل المتابعات (${events.length})</h4>
      ${events.length ? `<ul class="timeline">${events.map(e => `<li><b>${KIND[e.kind] || e.kind}</b>${e.status_after ? ` ${leadBadge(e.status_after)}` : ''}${e.note ? `<span> — ${esc(e.note)}</span>` : ''}
        <small>${esc(who(e.by_user))} · ${fmtFull(Date.parse(e.created_at))}</small></li>`).join('')}</ul>` : '<p class="muted-note" style="padding:8px 0">ما فيه متابعات مسجلة</p>'}</div>`);

  $('#btnEditLead').onclick = () => { $('#dlgView').close(); openLeadForm(l); };
  const form = $('#formLog');
  form.onsubmit = async e => {
    e.preventDefault();
    const err = $('.form-error', form);
    const note = form.note.value.trim();
    const status = form.status.value;
    if (!note && status === l.status && form.followup.value === (l.next_followup || '')) { err.textContent = 'اكتب وش صار، أو غيّر الحالة أو موعد المتابعة'; err.hidden = false; return; }
    await busy(e.submitter, async () => {
      try {
        await rpc(db, 'lead_log', { p_lead: id, p_kind: form.kind.value, p_note: note || null, p_status: status, p_followup: form.followup.value || null });
        toast('تم تسجيل المتابعة ✓');
        await P.load();
        if (current === 'leads') P.draw();
        await openLead(id);
      } catch (ex) { err.textContent = errText(ex); err.hidden = false; }
    });
  };
}

/* ============ نموذج رصد مغسلة (جديد / تعديل) ============ */
// نفس بيانات تسجيل المنشأة (أقسام التسجيل نفسها)، وكلها إجبارية
let ldPicker = null;
let ldFiles = [], ldRemoved = [];
const fmtSize = n => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' ميغا' : Math.max(1, Math.round(n / 1024)) + ' كيلو');
function renderFiles() {
  const ul = $('#ldFileList');
  if (!ul) return;
  ul.innerHTML = ldFiles.map((x, i) => `<li><span class="fl-ic">${icon((x.type || '').startsWith('image/') ? 'eye' : 'clipboard')}</span><span class="fl-name">${esc(x.name)}<small>${fmtSize(x.size || 0)}</small></span><button type="button" class="link-btn" data-rmf="${i}" aria-label="حذف ${esc(x.name)}">${icon('x')}</button></li>`).join('');
  $$('[data-rmf]', ul).forEach(b => {
    b.onclick = () => {
      const x = ldFiles.splice(Number(b.dataset.rmf), 1)[0];
      if (x.fresh) db.storage.from('lead-files').remove([x.path]); else ldRemoved.push(x.path);
      renderFiles();
    };
  });
  const f = $('#formLead');
  if (f && f._steps) f._steps();
}
let ldAutofill = null;

function buildLeadForm(host) {
  host.innerHTML = `
      <form id="formLead" class="lead-page" novalidate>
        <div class="card lead-head">
          <button type="button" class="btn btn-light btn-sm" id="ldBack">رجوع</button>
          <span class="lh-ic">${icon('building')}</span>
          <div><h2 id="ldHeadTitle">تسجيل منشأة جديدة</h2><p id="ldHeadType"></p></div>
        </div>
        <div class="lead-layout"><nav class="ld-steps" id="ldSteps" aria-label="خطوات التسجيل"></nav><div class="lead-main">

        <section class="card fac-card">
          <header class="card-head"><div><h3>الحالة</h3><p>هل المنشأة مهتمة بالتعاقد مع لاندريا؟</p></div></header>
          <div class="card-body">
            <div class="seg" role="radiogroup" aria-label="الحالة">
              <label class="seg-opt"><input type="radio" name="interest" value="yes" checked><span>مهتم</span></label>
              <label class="seg-opt"><input type="radio" name="interest" value="no"><span>غير مهتم</span></label>
            </div>
            <p class="field-hint" id="ldNiHint" style="margin:10px 0 0" hidden>غير مهتم: يكفي اسم العلامة التجارية واسم السجل التجاري، والباقي اختياري.</p>
          </div>
        </section>

        ${facilitySectionsHTML(null, [1, 2])}

        <section class="card fac-card">
          <header class="card-head"><div><h3>3. بيانات المغسلة</h3><p>وش تقدمه المغسلة وطاقتها.</p></div></header>
          <div class="card-body"><div class="form-grid">
            <div class="field full"><span>نوع المغسلة *</span>
              <div class="seg seg-wrap" role="radiogroup">${Object.entries(LEAD_KIND).map(([k, t], i) => `<label class="seg-opt"><input type="radio" name="kind" value="${k}"${i === 0 ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
            <div class="field full"><span>الخدمات</span>
              <div class="chk-chips">${Object.entries(LEAD_SERVICES).map(([k, t]) => `<label class="chk-chip"><input type="checkbox" name="svc" value="${k}"><span>${t}</span></label>`).join('')}</div></div>
            ${facField('hours', 'ساعات العمل', { full: true, max: 100, ph: 'مثال: 8 ص – 11 م، كل الأسبوع' })}
            ${facField('machines', 'عدد الماكينات', { ltr: true, mode: 'numeric', max: 4, ph: '0' })}
            ${facField('capacity_kg', 'الطاقة اليومية', { ltr: true, mode: 'numeric', max: 7, hint: 'كجم في اليوم', ph: '0' })}
            ${facField('employees', 'عدد العمال', { ltr: true, mode: 'numeric', max: 4, ph: '0' })}
            <div class="field"><span>مستوى الأسعار</span>
              <div class="seg" role="radiogroup">${[['', 'غير محدد'], ['low', 'منخفضة'], ['mid', 'متوسطة'], ['high', 'مرتفعة']].map(([k, t], i) => `<label class="seg-opt"><input type="radio" name="price_level" value="${k}"${i === 0 ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
            <div class="field full"><div class="toggle-row">
              <label class="toggle-opt"><input type="checkbox" name="serves_hotels">تخدم فنادق ومنشآت</label>
              <label class="toggle-opt"><input type="checkbox" name="has_delivery">عندها توصيل</label>
              <label class="toggle-opt"><input type="checkbox" name="has_license">عندها ترخيص نظامي</label></div></div>
            <div class="field full"><span>تقييمك للجودة</span>
              <div class="star-pick" id="ldStars">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-s="${i}" aria-label="${i} من 5">${icon('star')}</button>`).join('')}</div>
              <input type="hidden" name="rating"></div>
          </div></div>
        </section>

        <section class="card fac-card">
          <header class="card-head"><div><h3>4. الموقع والعنوان الوطني</h3><p>الموقع من الخريطة، والحي والشارع والرمز البريدي يتعبّون تلقائيًا. راجعهم وكمّل الناقص.</p></div></header>
          <div class="card-body">
            <div class="field">
              <span>الموقع على الخريطة * <span class="field-hint">اضغط على المكان، أو استخدم موقعك الحالي وأنت عند المنشأة</span></span>
              <div class="map-wrap" id="ldMapWrap">
                <div id="ldMap" class="map" dir="ltr"></div>
                <button type="button" class="btn btn-light btn-sm map-locate" id="ldLocate">${icon('pin')}موقعي الحالي</button>
              </div>
              <span class="field-hint" id="ldCoords">ما تحدد الموقع بعد</span>
            </div>
            <div class="form-grid addr-grid">
              ${facField('district', 'الحي', { req: true, max: 80, ph: 'يتعبى من الخريطة' })}
              ${facField('street', 'الشارع', { req: true, max: 120, ph: 'يتعبى من الخريطة' })}
              ${facField('building_no', 'رقم المبنى', { req: true, ltr: true, mode: 'numeric', max: 4, hint: '4 أرقام', ph: '0000' })}
              ${facField('postal_code', 'الرمز البريدي', { req: true, ltr: true, mode: 'numeric', max: 5, hint: '5 أرقام', ph: '00000' })}
              ${facField('additional_no', 'الرقم الإضافي', { ltr: true, mode: 'numeric', max: 4, hint: 'اختياري، 4 أرقام', ph: '0000' })}
            </div>
          </div>
        </section>

        <div class="dup-warn" id="ldDup" hidden></div>
        <p class="form-error" id="ldErr" hidden></p>
        <div class="lead-actions">
          <button class="btn btn-primary btn-lg" type="submit" id="ldSave">${icon('check')}حفظ</button>
          <button class="btn btn-light btn-lg" type="button" id="ldCancel">إلغاء</button>
        </div>
        </div></div>
      </form>`;
  initIcons(host);

  const form = $('#formLead');
  // أمثلة داخل الخانات
  const ph = { brand_name: 'مثال: الغسيل السريع', cr_name: 'مثال: شركة النظافة الحديثة', cr_number: 'أدخل رقم السجل التجاري', vat_number: 'أدخل الرقم الضريبي',
    manager_name: 'مثال: أحمد محمد', contact_name: 'مثال: أحمد محمد', contact_title: 'مثال: مدير العمليات' };
  for (const [k, v] of Object.entries(ph)) if (form.elements[k]) form.elements[k].placeholder = v;
  // بيانات التواصل: واحد منهم يكفي (المدير المفوض أو الشخص المسؤول)
  $$('fieldset .field > span', form).forEach(sp => { sp.innerHTML = sp.innerHTML.replace(' *', ''); });
  const cp = $$('.card-head p', form)[2];
  if (cp) cp.textContent = 'اختر وش تبي تعبّي: المدير المفوض أو الشخص المسؤول.';
  const fcards = $$('.fac-card', form);
  fcards[3].insertAdjacentHTML('afterend', ['laundry', ...SPECIAL_TYPES].map(typeCardHTML).join(''));
  fcards[4].insertAdjacentHTML('afterend', `
        <section class="card fac-card" id="ldFilesCard">
          <header class="card-head"><div><h3>المرفقات</h3><p>صور المنشأة أو مستندات مثل السجل التجاري أو العقد. اختياري، والحد 10 ميغا للملف.</p></div></header>
          <div class="card-body">
            <label class="file-drop" for="ldFileIn">${icon('upload')}<b>اختر صور أو ملفات</b><small>صور، PDF، Word</small></label>
            <input id="ldFileIn" type="file" multiple accept="image/*,.pdf,.doc,.docx" hidden>
            <p class="field-hint" id="ldFileMsg" style="margin:8px 0 0"></p>
            <ul class="file-list" id="ldFileList"></ul>
          </div>
        </section>`);
  // نوع المنشأة + الحالة: أول بطاقة (أول قرار)
  fcards[0].querySelector('h3').textContent = 'نوع المنشأة والحالة';
  fcards[0].querySelector('.card-head p').textContent = 'اختر نوع المنشأة، وهل هي مهتمة بالتعاقد مع لاندريا.';
  fcards[0].querySelector('.seg').insertAdjacentHTML('beforebegin', '<span class="qa-q" style="display:block;margin:14px 0 8px">هل المنشأة مهتمة؟</span>');
  fcards[0].querySelector('.card-body').insertAdjacentHTML('afterbegin', `
    <div class="field full"><span>نوع المنشأة *</span>
      <div class="seg seg-wrap" role="radiogroup" aria-label="نوع المنشأة">${['laundry', 'hotel', 'furnished_apartments', 'restaurant', 'other'].map((k, i) => `<label class="seg-opt"><input type="radio" name="ftype" value="${k}"${i === 0 ? ' checked' : ''}><span>${FACILITY_TYPES[k]}</span></label>`).join('')}</div></div>
    <label class="field full" id="ldOtherType" style="margin-top:12px" hidden><span>وش نوع المنشأة؟ *</span><input name="ftype_other" class="input" maxlength="40" placeholder="مثال: مستشفى، صالون، نادي رياضي"></label>`);
  // بيانات التواصل: اختيار وش تعبّي
  fcards[2].querySelector('.card-body').insertAdjacentHTML('afterbegin', `
    <div class="field" style="margin-bottom:14px"><span>وش تبي تعبّي؟</span>
      <div class="seg seg-wrap" role="group" aria-label="بيانات التواصل">
        <label class="seg-opt"><input type="checkbox" name="who_mgr" checked><span>المدير المفوض</span></label>
        <label class="seg-opt"><input type="checkbox" name="who_ct"><span>الشخص المسؤول</span></label></div></div>`);
  // علامة * تظهر بس لما يكون «مهتم» (غير مهتم يكفي اسم العلامة واسم السجل)
  const starSpans = ['cr_number', 'vat_number', 'district', 'street', 'building_no', 'postal_code']
    .map(n => form.elements[n].closest('.field').firstElementChild);
  starSpans.push($('#ldMapWrap').closest('.field').firstElementChild);
  starSpans.forEach(sp => { sp.dataset.with = sp.innerHTML; sp.dataset.without = sp.innerHTML.replace(' *', ''); });
  form._sync = () => {
    const ni = form.querySelector('input[name="interest"]:checked').value === 'no';
    $('#ldNiHint').hidden = !ni;
    starSpans.forEach(sp => { sp.innerHTML = ni ? sp.dataset.without : sp.dataset.with; });
    const fsets = fcards[2].querySelectorAll('fieldset');
    fsets[0].hidden = !form.elements.who_mgr.checked; fsets[1].hidden = !form.elements.who_ct.checked;
    const ft = form.querySelector('input[name="ftype"]:checked').value;
    fcards[3].hidden = ft !== 'laundry';
    $$('[data-tcard]', form).forEach(c => { c.hidden = c.dataset.tcard !== ft; });
    $('#ldOtherType').hidden = ft !== 'other';
    $('#ldHeadType').textContent = 'نوع المنشأة: ' + (ft === 'other' ? (form.elements.ftype_other.value.trim() || 'أخرى') : FACILITY_TYPES[ft]);
    if (form._steps) form._steps();
  };
  form.addEventListener('change', e => {
    // لازم يبقى واحد منهم على الأقل
    if (['who_mgr', 'who_ct'].includes(e.target.name) && !form.elements.who_mgr.checked && !form.elements.who_ct.checked) e.target.checked = true;
    if (['interest', 'who_mgr', 'who_ct', 'ftype'].includes(e.target.name)) form._sync();
  });

  // ---------- ضغطات أقل ----------
  // السؤال: ضغطة تختار، وضغطة ثانية على نفس الجواب تشيله
  form.addEventListener('pointerdown', e => {
    const lb = e.target.closest('.qa-opt');
    if (lb) lb.dataset.was = lb.querySelector('input').checked ? '1' : '';
  });
  form.addEventListener('click', e => {
    const lb = e.target.closest('.qa-opt');
    if (!lb || e.target.tagName !== 'INPUT') return;
    if (lb.dataset.was === '1') { e.target.checked = false; lb.dataset.was = ''; form._steps && form._steps(); }
  });
  // Enter ينقلك للخانة اللي بعدها بدل ما يحفظ
  form.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT' || e.target.type === 'radio' || e.target.type === 'checkbox' || e.target.id === 'zAdd') return;
    e.preventDefault();
    const all = $$('input.input, textarea', form).filter(x => !x.closest('[hidden]') && x.offsetParent);
    const nx = all[all.indexOf(e.target) + 1];
    if (nx) nx.focus(); else $('#ldSave').focus();
  });

  // ---------- خانات الأعداد: أزرار + و − ----------
  const NO_STEP = new Set(['cr_number', 'vat_number', 'building_no', 'postal_code', 'additional_no']);
  $$('input[inputmode="numeric"], input[inputmode="decimal"]', form).forEach(inp => {
    if (NO_STEP.has(inp.name) || /phone/.test(inp.name)) return;
    inp.dataset.step = /capacity|volume|price_monthly/.test(inp.name) ? 10 : /occupancy/.test(inp.name) ? 5 : 1;
    if (!inp.id) inp.id = 'n_' + inp.name;
    const lab = inp.closest('label');
    if (lab) lab.htmlFor = inp.id;
    const w = document.createElement('div');
    w.className = 'num-step';
    inp.parentNode.insertBefore(w, inp);
    w.insertAdjacentHTML('beforeend', `<button type="button" class="ns-btn" data-d="1" aria-label="زيادة">${icon('plus')}</button>`);
    w.appendChild(inp);
    w.insertAdjacentHTML('beforeend', `<button type="button" class="ns-btn" data-d="-1" aria-label="نقص">${icon('minus')}</button>`);
  });
  form.addEventListener('click', e => {
    const b = e.target.closest('.ns-btn');
    if (!b) return;
    e.preventDefault();
    const inp = b.parentNode.querySelector('input');
    const cur = Number(normDigits(inp.value).replace(/\s+/g, '')) || 0;
    inp.value = Math.max(0, +(cur + Number(inp.dataset.step) * Number(b.dataset.d)).toFixed(2));
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  });

  // ---------- الشريط الجانبي: الخطوات (تتعلّم ✓ لما تنزل عنها أو تعبّيها) ----------
  const STEP_IC = [['نوع المنشأة', 'checkCircle'], ['بيانات المنشأة', 'building'], ['بيانات التواصل', 'users'], ['بيانات المغسلة', 'washer'], ['التعامل والأسعار', 'coins'], ['الموقع', 'pin'], ['المرفقات', 'upload']];
  $$('.fac-card', form).forEach(c => {
    const h = c.querySelector('h3');
    h.textContent = h.textContent.replace(/^\d+\.\s*/, '');
    c.dataset.title = h.textContent;
    c.querySelector('.card-head').insertAdjacentHTML('afterbegin', '<span class="step-badge"></span>');
  });
  const nav = $('#ldSteps');
  let active = 0;
  const filled = c => {
    if (c.id === 'ldFilesCard') return ldFiles.length > 0;
    if (c.contains($('#ldMap')) && ldPicker && ldPicker.get()) return true;
    return [...c.querySelectorAll('input.input, textarea')].some(i => !i.closest('[hidden]') && i.value.trim());
  };
  form._steps = () => {
    const vis = $$('.fac-card', form).filter(c => !c.hidden);
    const n = vis.length;
    if (active >= n) active = n - 1;
    nav.innerHTML = vis.map((c, i) => {
      const done = i !== active && (i < active || filled(c));
      const ic = (STEP_IC.find(([t]) => c.dataset.title.startsWith(t)) || [0, 'building'])[1];
      c.querySelector('.step-badge').textContent = `الخطوة ${i + 1} من ${n}`;
      return `<button type="button" class="ld-step${i === active ? ' on' : ''}${done ? ' done' : ''}" data-i="${i}">
        <span class="ld-n">${done ? icon('check') : i + 1}</span><span class="ld-t">${esc(c.dataset.title)}${done ? '<small>مكتملة ✓</small>' : ''}</span><span class="ld-ic">${icon(ic)}</span></button>`;
    }).join('') + `<div class="ld-info"><b>${icon('bulb')}معلومة مهمة</b><p>تقدر تحفظ المنشأة وترجع تكمّل بياناتها لاحقًا من «جميع المنشآت».</p></div>`;
    nav.onclick = e => {
      const b = e.target.closest('[data-i]');
      if (!b) return;
      active = Number(b.dataset.i);
      vis[active].scrollIntoView({ behavior: 'smooth', block: 'start' });
      form._steps();
    };
  };
  const onScroll = () => {
    if (!document.body.contains(form)) { document.removeEventListener('scroll', onScroll, true); return; }
    const vis = $$('.fac-card', form).filter(c => !c.hidden);
    const se = document.scrollingElement;
    let a = 0;
    vis.forEach((c, i) => { if (c.getBoundingClientRect().top <= 170) a = i; });
    const atEnd = vis.length && vis[vis.length - 1].getBoundingClientRect().bottom <= window.innerHeight + 4 && se.scrollTop + window.innerHeight >= se.scrollHeight - 8;
    if (atEnd) a = vis.length - 1;
    if (a !== active) { active = a; form._steps(); }
  };
  if (window._ldScroll) document.removeEventListener('scroll', window._ldScroll, true);
  window._ldScroll = onScroll;
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  let stT = null;
  form.addEventListener('input', () => { clearTimeout(stT); stT = setTimeout(form._steps, 250); });

  // ---------- المرفقات ----------
  const fileIn = $('#ldFileIn');
  fileIn.onchange = async () => {
    const msg = $('#ldFileMsg');
    msg.textContent = '';
    const files = [...fileIn.files];
    fileIn.value = '';
    for (const file of files) {
      if (ldFiles.length >= 12) { msg.textContent = 'الحد 12 ملف'; break; }
      if (file.size > 10 * 1024 * 1024) { msg.textContent = `«${file.name}» أكبر من 10 ميغا`; continue; }
      const ext = (file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'bin';
      const path = `${me.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      msg.textContent = `جاري رفع «${file.name}»…`;
      const { error } = await db.storage.from('lead-files').upload(path, file, { contentType: file.type || undefined });
      if (error) { msg.textContent = `ما انرفع «${file.name}»: ${/mime|type/i.test(error.message) ? 'نوع الملف غير مدعوم (صور، PDF، Word)' : errText(error)}`; continue; }
      ldFiles.push({ path, name: file.name, size: file.size, type: file.type || '', fresh: true });
      msg.textContent = '';
      renderFiles();
    }
  };

  form._markErrors = () => { form.querySelector('.invalid')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  ldPicker = createMapPicker($('#ldMap'), $('#ldCoords'), $('#ldLocate'), p => { if (ldAutofill) ldAutofill(p); });
  const typed = new Set();
  const auto = ['district', 'street', 'postal_code', 'building_no'];
  auto.forEach(n => form.elements[n].addEventListener('input', () => typed.add(n)));
  ldAutofill = async p => {
    const coords = $('#ldCoords');
    const before = coords.textContent;
    coords.textContent = `${before} · جاري تعبئة العنوان…`;
    try {
      const a = await reverseGeocode(p);
      const put = (n, v) => {
        const el = form.elements[n];
        if (v && (!el.value || !typed.has(n))) { el.value = v; clearOneField({ target: el }); }
      };
      put('district', a.district); put('street', a.street); put('postal_code', a.postal); put('building_no', a.building);
      coords.textContent = `${before} · تعبّى العنوان، راجعه وكمّل الناقص`;
    } catch { coords.textContent = `${before} · اكتب العنوان بنفسك`; }
  };
  form._typed = typed;

  const setStars = n => {
    form.rating.value = n || '';
    $$('#ldStars button').forEach(b => b.classList.toggle('on', Number(b.dataset.s) <= n));
  };
  form._setStars = setStars;
  $('#ldStars').addEventListener('click', e => {
    const b = e.target.closest('[data-s]');
    if (!b) return;
    const n = Number(b.dataset.s);
    setStars(Number(form.rating.value) === n ? 0 : n);
  });
  $('#ldCancel').onclick = $('#ldBack').onclick = () => {
    const fresh = ldFiles.filter(x => x.fresh).map(x => x.path);
    if (fresh.length) db.storage.from('lead-files').remove(fresh);
    location.hash = '#leads';
  };
}

// يفتح صفحة التسجيل (جديد) أو التعديل
function openLeadForm(lead) { location.hash = '#newlead' + (lead ? `/${lead.id}` : ''); }

async function setupLeadForm(host, lead) {
  buildLeadForm(host);
  const form = $('#formLead');
  form.reset();
  clearFieldErrors(form);
  form._typed.clear();
  form._setStars(lead?.rating || 0);
  ldFiles = (lead?.details?.files || []).map(x => ({ ...x }));
  ldRemoved = [];
  renderFiles();
  $('#ldHeadTitle').textContent = lead ? 'تعديل منشأة' : 'تسجيل منشأة جديدة';
  $('#ldErr').hidden = true;
  $('#ldDup').hidden = true;
  form.dataset.dupAck = '';
  $('#ldSave').lastChild.textContent = lead ? 'حفظ التعديلات' : 'حفظ المنشأة';
  form.dataset.id = lead ? lead.id : '';
  const f = form.elements;
  if (lead) {
    f.brand_name.value = lead.name || '';
    for (const k of ['cr_name', 'cr_number', 'vat_number', 'manager_name', 'manager_phone', 'manager_email', 'contact_name', 'contact_title', 'contact_phone', 'contact_email',
      'hours', 'machines', 'capacity_kg', 'employees', 'district', 'street', 'building_no', 'postal_code', 'additional_no']) f[k].value = lead[k] ?? '';
    form.querySelector(`input[name="interest"][value="${lead.status === 'rejected' ? 'no' : 'yes'}"]`).checked = true;
    form.querySelector(`input[name="ftype"][value="${lead.facility_type || 'laundry'}"]`).checked = true;
    f.ftype_other.value = lead.facility_type_other || '';
    const hasM = ['manager_name', 'manager_phone', 'manager_email'].some(k => lead[k]), hasC = ['contact_name', 'contact_phone', 'contact_email', 'contact_title'].some(k => lead[k]);
    f.who_mgr.checked = hasM || !hasC; f.who_ct.checked = hasC;
    if (TYPE_DETAILS[lead.facility_type || 'laundry']) fillDetails(form, lead.facility_type || 'laundry', lead.details);
    form.querySelector(`input[name="kind"][value="${lead.kind}"]`).checked = true;
    form.querySelector(`input[name="price_level"][value="${lead.price_level || ''}"]`).checked = true;
    $$('input[name="svc"]', form).forEach(x => { x.checked = (lead.services || []).includes(x.value); });
    f.serves_hotels.checked = lead.serves_hotels; f.has_delivery.checked = lead.has_delivery; f.has_license.checked = lead.has_license;
    ['district', 'street', 'postal_code', 'building_no'].forEach(n => { if (f[n].value) form._typed.add(n); });
  }
  form._sync();
  const pre = !lead && window._ldPrefill;
  window._ldPrefill = null;
  if (pre) {
    f.brand_name.value = pre.name || '';
    const r = form.querySelector(`input[name="ftype"][value="${pre.type}"]`);
    if (r) { r.checked = true; form._sync(); }
  }
  const startPt = lead && lead.lat != null ? { lat: lead.lat, lng: lead.lng } : pre && pre.lat != null ? { lat: pre.lat, lng: pre.lng } : null;
  ldPicker.show(startPt);
  if (pre && startPt) setTimeout(() => ldAutofill && ldAutofill(startPt), 400);
  else if (!lead) setTimeout(() => ldPicker.locate(true), 300);
  if (!lead) f.brand_name.focus();

  form.onsubmit = async e => {
    e.preventDefault();
    const err = $('#ldErr');
    const ni = form.querySelector('input[name="interest"]:checked').value === 'no';
    const val = k => f[k].value.trim();
    const dig = k => normDigits(f[k].value).replace(/\s+/g, '');
    const num = k => { const v = dig(k); return v === '' ? null : /^\d+$/.test(v) ? Number(v) : NaN; };
    const p = ldPicker.get();
    const errors = [];
    const ftype = form.querySelector('input[name="ftype"]:checked').value;
    const ftypeOther = val('ftype_other');
    if (ftype === 'other' && !ftypeOther) errors.push({ name: 'ftype_other', msg: 'اكتب نوع المنشأة' });
    const useMgr = f.who_mgr.checked, useCt = f.who_ct.checked;
    const brand = val('brand_name'), crName = val('cr_name'), crNo = dig('cr_number'), vat = dig('vat_number');
    if (!brand) errors.push({ name: 'brand_name', msg: 'اكتب اسم العلامة التجارية' });
    if (!crName) errors.push({ name: 'cr_name', msg: 'اكتب اسم السجل التجاري' });
    if (crNo ? !/^\d{10}$/.test(crNo) : !ni) errors.push({ name: 'cr_number', msg: crNo ? 'رقم السجل التجاري 10 أرقام' : 'اكتب رقم السجل التجاري' });
    if (vat ? !/^3\d{13}3$/.test(vat) : !ni) errors.push({ name: 'vat_number', msg: vat ? 'الرقم الضريبي 15 رقم، يبدأ وينتهي بـ 3' : 'اكتب الرقم الضريبي' });
    // التواصل: واحد منهم يكفي. اللي ينكتب منه جزء لازم يكتمل
    const mgr = useMgr ? { name: val('manager_name'), phone: dig('manager_phone'), email: val('manager_email').toLowerCase() } : { name: '', phone: '', email: '' };
    const ct = useCt ? { name: val('contact_name'), title: val('contact_title'), phone: dig('contact_phone'), email: val('contact_email').toLowerCase() } : { name: '', title: '', phone: '', email: '' };
    const any = o => Object.values(o).some(Boolean);
    const block = (pre, o, needTitle) => {
      if (!o.name) errors.push({ name: pre + '_name', msg: 'اكتب الاسم' });
      if (needTitle && !o.title) errors.push({ name: 'contact_title', msg: 'اكتب المسمى الوظيفي' });
      if (!phoneOk(o.phone)) errors.push({ name: pre + '_phone', msg: o.phone ? 'رقم الجوال مثل 05xxxxxxxx' : 'اكتب رقم الجوال' });
      if (!mailOk(o.email)) errors.push({ name: pre + '_email', msg: o.email ? 'الإيميل غير صحيح' : 'اكتب الإيميل' });
    };
    if (useMgr && (!ni || any(mgr))) block('manager', mgr, false);
    if (useCt && (!ni || any(ct))) block('contact', ct, true);
    // العنوان: إجباري لـ «مهتم»، واختياري (بس صحيح) لـ «غير مهتم»
    const dd = { district: val('district'), street: val('street'), b: dig('building_no'), pc: dig('postal_code'), add: dig('additional_no') };
    if (!ni) {
      if (!p) errors.push({ el: $('#ldMapWrap'), msg: 'حدد موقع المغسلة على الخريطة' });
      if (!dd.district) errors.push({ name: 'district', msg: 'اكتب الحي' });
      if (!dd.street) errors.push({ name: 'street', msg: 'اكتب الشارع' });
    }
    if (dd.b ? !/^\d{4}$/.test(dd.b) : !ni) errors.push({ name: 'building_no', msg: dd.b ? 'رقم المبنى 4 أرقام' : 'اكتب رقم المبنى' });
    if (dd.pc ? !/^\d{5}$/.test(dd.pc) : !ni) errors.push({ name: 'postal_code', msg: dd.pc ? 'الرمز البريدي 5 أرقام' : 'اكتب الرمز البريدي' });
    if (dd.add && !/^\d{4}$/.test(dd.add)) errors.push({ name: 'additional_no', msg: 'الرقم الإضافي 4 أرقام' });
    const nums = { machines: num('machines'), capacity_kg: num('capacity_kg'), employees: num('employees') };
    for (const [k, max] of [['machines', 1000], ['capacity_kg', 1000000], ['employees', 5000]]) {
      if (nums[k] !== null && !(nums[k] >= 0 && nums[k] <= max)) errors.push({ name: k, msg: `رقم من 0 إلى ${fmtNum(max)}` });
    }
    const det = TYPE_DETAILS[ftype] ? readDetails(form, ftype) : {};
    for (const f of (TYPE_DETAILS[ftype]?.fields || []).filter(x => x.t === 'num')) {
      const v = det[f.k];
      if (v !== null && !(Number.isFinite(v) && v >= 0 && v <= f.max)) errors.push({ name: 'd_' + ftype + '_' + f.k, msg: 'رقم من 0 إلى ' + fmtNum(f.max) });
    }
    if (showFieldErrors(form, errors, err)) { form._markErrors(); return; }
    const old = lead;
    const dist = dd.district ? (/^حي\s/.test(dd.district) ? dd.district : `حي ${dd.district}`) : '';
    const row = {
      name: brand, cr_name: crName, cr_number: crNo || null, vat_number: vat || null,
      manager_name: mgr.name || null, manager_phone: mgr.phone || null, manager_email: mgr.email || null,
      contact_name: ct.name || null, contact_title: ct.title || null, contact_phone: ct.phone || null, contact_email: ct.email || null,
      owner_name: mgr.name || ct.name || null, phone: ct.phone || mgr.phone || null,
      kind: form.querySelector('input[name="kind"]:checked').value,
      services: $$('input[name="svc"]:checked', form).map(x => x.value),
      ...nums,
      serves_hotels: f.serves_hotels.checked, has_delivery: f.has_delivery.checked, has_license: f.has_license.checked,
      hours: val('hours') || null, price_level: form.querySelector('input[name="price_level"]:checked').value || null,
      rating: Number(f.rating.value) || null,
      status: ni ? 'rejected' : (old && old.status !== 'rejected' ? old.status : 'interested'),
      district: dd.district || null, street: dd.street || null, building_no: dd.b || null, postal_code: dd.pc || null, additional_no: dd.add || null,
      lat: p ? p.lat : null, lng: p ? p.lng : null,
      address: dd.district || dd.street ? `${dd.street ? dd.street + '، ' : ''}${dist}${dist ? '، ' : ''}الرياض${dd.pc ? ' ' + dd.pc : ''}${dd.b ? ' · مبنى ' + dd.b : ''}` : null,
    };

    row.facility_type = ftype;
    row.details = { ...det, files: ldFiles.map(({ fresh, ...x }) => x) };
    row.facility_type_other = ftype === 'other' ? ftypeOther : null;
    if (ftype !== 'laundry') Object.assign(row, { kind: 'other', services: [], machines: null, capacity_kg: null, employees: null, serves_hotels: false, has_delivery: false, has_license: false, hours: null, price_level: null, rating: null });
    await busy(e.submitter, async () => {
      try {
        const id = Number(form.dataset.id) || null;
        if (!id) {
          const chk = await rpc(db, 'lead_check', { p_cr: row.cr_number, p_vat: row.vat_number, p_phone: row.phone, p_lat: row.lat, p_lng: row.lng });
          if (chk && (chk.match === 'cr' || chk.match === 'vat')) {
            const what = chk.match === 'cr' ? 'السجل التجاري' : 'الرقم الضريبي';
            const msg = chk.where === 'registered' ? `${what} هذا مسجّل فعلًا في لاندريا باسم «${chk.name}».`
              : `${what} هذا مسجّل قبل: «${chk.name}» (${LEAD_STATUS[chk.status]?.[0] || ''}) سجّلها ${chk.by}.`;
            showFieldErrors(form, [{ name: chk.match === 'cr' ? 'cr_number' : 'vat_number', msg }], err);
            return;
          }
          if (chk && !form.dataset.dupAck) {
            const w = $('#ldDup');
            w.innerHTML = `${icon('bell')} فيه منشأة مسجلة بنفس ${chk.match === 'phone' ? 'الجوال' : 'الموقع'}: <b>${esc(chk.name)}</b> (${esc(LEAD_STATUS[chk.status]?.[0] || '')}) سجّلها ${esc(chk.by)}. إذا هي مغسلة ثانية اضغط «حفظ» مرة ثانية.`;
            w.hidden = false;
            form.dataset.dupAck = '1';
            w.scrollIntoView({ block: 'center', behavior: 'smooth' });
            return;
          }
        }
        if (id) {
          const { error } = await db.from('field_leads').update(row).eq('id', id);
          if (error) throw error;
          if (old && old.status !== row.status) await rpc(db, 'lead_log', { p_lead: id, p_kind: 'status', p_note: null, p_status: row.status, p_followup: null });
          toast('تم حفظ التعديلات ✓');
        } else {
          const { data, error } = await db.from('field_leads').insert({ ...row, created_by: me.id }).select('id').single();
          if (error) throw error;
          await db.from('lead_events').insert({ lead_id: data.id, by_user: me.id, kind: 'visit', note: 'رصد أولي', status_after: row.status });
          toast(`تم رصد «${row.name}» ✓`);
        }
        if (ldRemoved.length) db.storage.from('lead-files').remove(ldRemoved);
        ldFiles = [];
        location.hash = '#leads';
      } catch (ex) {
        if (/field_leads_cr_unique|duplicate key/i.test(String(ex?.message))) showFieldErrors(form, [{ name: 'cr_number', msg: 'السجل التجاري هذا مسجّل قبل' }], err);
        else { err.textContent = errText(ex); err.hidden = false; }
      }
    });
  };
}

/* ============ صفحة: تسجيل منشأة جديدة (وتعديل) ============ */
Pages.newlead = {
  icon: 'plusCircle',
  group: 'النمو',
  title: () => (location.hash.includes('/') ? 'تعديل منشأة' : 'تسجيل منشأة جديدة'),
  navTitle: () => 'تسجيل منشأة',
  sub: () => 'نفس بيانات تسجيل المنشأة في لاندريا',
  allowed: () => hasAny('field', 'research'),
  async show(el) {
    const id = Number(location.hash.split('/')[1]) || null;
    let lead = null;
    if (id) {
      const { data } = await db.from('field_leads').select('*').eq('id', id).maybeSingle();
      lead = data;
      if (!lead) { el.innerHTML = `<div class="card">${emptyHTML('target', 'ما لقينا هذي المنشأة')}</div>`; return; }
    }
    await setupLeadForm(el, lead);
  },
};
