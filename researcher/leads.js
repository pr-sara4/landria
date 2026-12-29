'use strict';
/* =====================================================
   الباحث الميداني: صفحة «جميع المنشآت» وتفاصيل المنشأة وتحويلها لعميل.
   باقي الأجزاء: lead-fields.js (الحقول) · lead-outbox.js (بدون نت) · lead-photos.js (الصور) · lead-form.js (النموذج)
   الباحث (field) يشوف رصداته بس. من عنده (research) يشوف الكل.
   ===================================================== */

Pages.leads = {
  icon: 'target',
  group: 'النمو',
  title: () => 'جميع المنشآت',
  sub: () => (has('research') ? 'المنشآت اللي سجّلها الباحثون في زياراتهم الميدانية وحالة كل واحدة' : 'المنشآت اللي سجّلتوها، ومتابعاتكم'),
  allowed: () => hasAny('field', 'research'),
  rows: [],
  names: new Map(),
  f: { q: '', status: '', type: '', by: '', byName: '', day: '', draft: false, limit: 50 },
  sel: new Set(),   // المنشآت المحددة للحذف

  async show(el) {
    this.el = el;
    $('#pageTools').innerHTML = `<button type="button" class="btn btn-primary" id="btnNewLead">${icon('plus')}تسجيل منشأة جديدة</button>`;
    $('#btnNewLead').onclick = () => openLeadForm(null);
    el.innerHTML = skeleton(2);
    await this.load();
    this.draw();
    flushOutbox();
  },
  async refresh() { await this.load(); this.draw(); },
  // المنشآت المحفوظة على الجهاز وما انرسلت
  async drawOutbox() {
    const box = $('#lOutbox', this.el);
    if (!box) return;
    const items = await OBX.leads();
    const wait = items.filter(x => !x.error), bad = items.filter(x => x.error);
    box.innerHTML = (wait.length ? `<div class="obx-bar">${icon('clock')}<span><b>${fmtNum(wait.length)}</b> ${wait.length === 1 ? 'منشأة محفوظة' : 'منشآت محفوظة'} على جهازكم ${navigator.onLine ? 'وجاري إرسالها' : 'وبتنرسل لحالها أول ما يرجع النت'}:
        ${wait.slice(0, 3).map(x => `«${esc(x.row.name)}»`).join('، ')}${wait.length > 3 ? ' …' : ''}</span>
        <button type="button" class="btn btn-light btn-sm" id="obxSend">${icon('refresh')}أرسلوا الحين</button></div>` : '')
      + bad.map(x => `<div class="obx-bar bad">${icon('alert')}<span>«${esc(x.row.name)}» ما انرسلت: ${esc(x.error)}</span>
        <span class="sel-acts"><button type="button" class="btn btn-primary btn-sm" data-obx-open="${x.key}">افتحها وعدّلها</button>
        <button type="button" class="link-btn" data-obx-del="${x.key}">حذف</button></span></div>`).join('');
    $('#obxSend', box)?.addEventListener('click', e => busy(e.currentTarget, async () => {
      if (!navigator.onLine) { toast('ما فيه نت للحين'); return; }
      await flushOutbox();
    }));
    $$('[data-obx-open]', box).forEach(b => b.addEventListener('click', async () => {
      const x = items.find(i => String(i.key) === b.dataset.obxOpen);
      // نرجّعها للنموذج (الحفظ التلقائي) ونشيلها من الصادر
      try { localStorage.setItem('ld-auto-' + (x.editId || 'new'), JSON.stringify(x.snap)); } catch { toast('ما قدرنا نفتحها'); return; }
      await OBX.delLead(x.key).catch(() => {});
      location.hash = '#newlead' + (x.editId ? '/' + x.editId : '');
    }));
    $$('[data-obx-del]', box).forEach(b => b.addEventListener('click', async () => {
      const x = items.find(i => String(i.key) === b.dataset.obxDel);
      if (!await confirmAsk('حذف المنشأة من الجهاز؟', `«${x.row.name}» ما انرسلت للنظام، وبتنحذف من جهازكم مع صورها.`, 'حذف')) return;
      for (const f of x.row.details?.files || []) if (f.pending) await OBX.delPhoto(f.path).catch(() => {});
      await OBX.delLead(x.key).catch(() => {});
      this.drawOutbox();
    }));
  },
  async load() {
    if (!navigator.onLine) { this.offline = true; this.rows = this.rows || []; return; }
    const [l, p] = await Promise.all([
      db.from('field_leads').select('*').order('created_at', { ascending: false }).limit(3000),
      has('research') ? db.from('profiles').select('id,name').eq('role', 'staff').limit(500) : Promise.resolve({ data: [] }),
    ]);
    // بدون نت: نعرض آخر قائمة وصلتنا (والمحفوظ على الجهاز يطلع فوق)
    this.offline = Boolean(l.error && isNetErr(l.error));
    if (l.error && !this.offline) throw l.error;
    if (this.offline) { this.rows = this.rows || []; return; }
    this.rows = l.data;
    this.names = new Map([[me.id, me.name], ...(p.data || []).map(x => [x.id, x.name])]);
  },
  filtered() {
    const f = this.f, q = norm(f.q);
    const fs = { yes: 'interested', no: 'rejected' }[f.status] || f.status;
    return this.rows.filter(l => (!fs || leadSt(l.status) === fs) && (!f.type || (l.facility_type || 'laundry') === f.type) && (!f.by || l.created_by === f.by)
      && (!f.draft || l.is_draft) && (!f.byName || this.names.get(l.created_by) === f.byName)
      && (!f.day || new Date(l.created_at).toLocaleDateString('en-CA') === f.day) && (!q || norm(`${l.name} ${l.owner_name || ''} ${l.phone || ''} ${l.district || ''}`).includes(q)));
  },
  draw() {
    const f = this.f, all = this.filtered(), shown = all.slice(0, f.limit);
    const rows = this.rows, researcher = has('research');
    // التحديد للحذف (لمن عنده «كل الباحثين»): نشيل من التحديد اللي ما عاد يطلع بالفلتر
    const canDel = researcher, sel = this.sel, inAll = new Set(all.map(l => l.id));
    for (const id of [...sel]) if (!inAll.has(id)) sel.delete(id);
    const allOn = canDel && all.length > 0 && all.every(l => sel.has(l.id));
    const weekAgo = Date.now() - 7 * DAY;
    const done = rows.filter(l => !l.is_draft);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1).getTime();
    const drafts = rows.filter(l => l.is_draft).length;
    const dKey = l => String(l.district || '').replace(/^حي\s+/, '').trim();
    const dists = new Set(done.map(dKey).filter(Boolean));
    const lastD = dKey(done.find(l => dKey(l)) || {});
    const weekD = new Set(done.filter(l => Date.parse(l.created_at) >= weekAgo).map(dKey).filter(Boolean)).size;
    const signed = done.filter(leadClient);
    const kpis = [
      kpi({ ic: 'target', label: 'جميع المنشآت', value: fmtNum(done.length), foot: `${fmtNum(done.filter(l => Date.parse(l.created_at) >= today.getTime()).length)} اليوم · ${fmtNum(done.filter(l => Date.parse(l.created_at) >= weekAgo).length)} هذا الأسبوع` }),
      kpi({ ic: 'clock', label: 'مسودات ناقصة', value: fmtNum(drafts), foot: drafts ? `<button type="button" class="link-btn" id="kDrafts" style="padding:0;min-height:0">${f.draft ? 'اعرض الكل' : 'اعرضها وكمّلها'}</button>` : 'ما عندكم شي ناقص' }),
      kpi({ ic: 'pin', label: 'الأحياء اللي زرتها', value: fmtNum(dists.size), foot: lastD ? `آخرها: حي ${esc(lastD)} · ${fmtNum(weekD)} هذا الأسبوع` : 'ما زرت أحياء بعد' }),
      kpi({ ic: 'checkCircle', label: 'انضمت لندريا', value: fmtNum(signed.length), foot: `${fmtNum(signed.filter(l => Date.parse(l.updated_at || l.created_at) >= monthStart).length)} هذا الشهر` }),
    ].join('');

    const fsel = { yes: 'interested', no: 'rejected' }[f.status] || f.status;
    const statusOpts = LEAD_FLOW.map(k => `<option value="${k}"${fsel === k ? ' selected' : ''}>${LEAD_STATUS[k][0]}</option>`).join('');
    const kindOpts = ['laundry', 'hotel', 'furnished_apartments', 'restaurant', 'hospital', 'salon', 'gym', 'other'].map(k => `<option value="${k}"${f.type === k ? ' selected' : ''}>${FACILITY_TYPES[k]}</option>`).join('');
    const byOpts = [...this.names].filter(([id]) => rows.some(l => l.created_by === id)).map(([id, n]) => `<option value="${id}"${f.by === id ? ' selected' : ''}>${esc(n)}</option>`).join('');

    const body = shown.map(l => `<tr${sel.has(l.id) ? ' class="row-sel"' : ''}>
      ${canDel ? `<td class="sel-cell"><input type="checkbox" class="sel-box" data-sel="${l.id}"${sel.has(l.id) ? ' checked' : ''} aria-label="تحديد ${esc(l.name)}"></td>` : ''}
      <td><span class="cell-name">${esc(l.name)}${l.filled_by_facility ? ' <span class="tag blue">عبّتها المنشأة</span>' : ''}${l.is_draft ? ' <span class="tag amber">مسودة</span>' : ''}</span><span class="sub-cell">${l.cr_number ? `س.ت <span dir="ltr">${esc(l.cr_number)}</span>` : esc(l.owner_name || '')}</span></td>
      <td data-label="الجوال">${telLink(l.phone)}</td>
      <td data-label="الحي">${esc(l.district || '—')}</td>
      <td>${leadBadge(l.status)}${leadClient(l) ? ' <span class="tag green">عميل</span>' : ''}</td>
      <td data-label="النوع"><span class="tag gray">${esc(leadType(l))}</span>${(l.facility_type || 'laundry') === 'laundry' && LEAD_KIND[l.kind] ? `<span class="sub-cell">${esc(LEAD_KIND[l.kind])}</span>` : ''}</td>
      <td data-label="الطاقة" class="num">${l.machines != null ? `${l.machines} مغاسل` : '—'}${l.capacity_kg ? `<span class="sub-cell">${fmtNum(l.capacity_kg)} كجم/يوم</span>` : ''}</td>
      ${researcher ? `<td data-label="الباحث">${esc(this.names.get(l.created_by) || '—')}</td>` : ''}
      <td data-label="تاريخ التسجيل" class="h-date">${fmtDateTime(Date.parse(l.created_at))}</td>
      <td><button type="button" class="btn-details" data-id="${l.id}">التفاصيل${icon('chevron')}</button></td></tr>`).join('');

    this.el.innerHTML = `
      <div id="lOutbox"></div>
      ${this.offline ? '<div class="obx-bar bad"><span>ما فيه اتصال بالنت. القائمة هذي آخر نسخة وصلتكم، وتقدرون تسجّلون منشآت جديدة وتنرسل لحالها لما يرجع النت.</span></div>' : ''}
      <div class="kpi-grid">${kpis}</div>
      <div class="a-row"><section class="card a-card"><div class="card-body">
        ${f.day || f.byName ? `<div class="q-bar">المنشآت المعروضة: ${[f.byName ? `الباحث «${esc(f.byName)}»` : '', f.day ? `المسجلة يوم ${esc(fmtDay(f.day))}` : ''].filter(Boolean).join(' · ')}
          <button type="button" class="link-btn" id="lClearX">${icon('x')}مسح الفلتر</button></div>` : ''}
        <div class="toolbar">
          <div class="search-box">${icon('search')}<input class="input" id="lQ" type="search" placeholder="اسم المنشأة أو المالك أو الجوال أو الحي" value="${esc(f.q)}"></div>
          <select class="input" id="lStatus"><option value="">كل الحالات</option>${statusOpts}</select>
          <select class="input" id="lKind"><option value="">كل الأنواع</option>${kindOpts}</select>
          ${researcher ? `<select class="input" id="lBy"><option value="">كل الباحثين</option>${byOpts}</select>` : ''}
          <label class="layer-opt"><input type="checkbox" id="lDraft"${f.draft ? ' checked' : ''}>المسودات بس</label>
          <span class="grow"></span>
          ${researcher ? `<button type="button" class="btn btn-light btn-sm" id="lCsv">${icon('download')}تصدير CSV</button>` : ''}
        </div>
        ${canDel && sel.size ? `<div class="sel-bar"><span>${icon('checkCircle')}محدد <b>${fmtNum(sel.size)}</b> ${sel.size === 1 ? 'منشأة' : 'منشآت'}${!allOn && all.length > sel.size ? ` · <button type="button" class="link-btn" id="lSelAll">تحديد كل النتائج (${fmtNum(all.length)})</button>` : ''}</span>
          <span class="sel-acts"><button type="button" class="link-btn" id="lSelNone">إلغاء التحديد</button>
          <button type="button" class="btn btn-danger btn-sm" id="lDelSel">${icon('trash')}حذف المحدد</button></span></div>` : ''}
        ${shown.length ? `<div class="table-wrap"><table class="table h-table"><thead><tr>
            ${canDel ? `<th class="sel-cell"><input type="checkbox" class="sel-box" id="lSelHead"${allOn ? ' checked' : ''} aria-label="تحديد الكل" title="تحديد الكل"></th>` : ''}<th>المنشأة</th><th>الجوال</th><th>الحي</th><th>الحالة</th><th>النوع</th><th>الطاقة</th>${researcher ? '<th>الباحث</th>' : ''}<th>تاريخ التسجيل</th><th></th>
          </tr></thead><tbody>${body}</tbody></table></div>
          <div class="pager"><span>عرض ${shown.length} من ${all.length}</span>${all.length > shown.length ? '<button type="button" class="btn btn-light btn-sm" id="lMore">عرض المزيد</button>' : ''}</div>`
          : emptyHTML('target', rows.length ? 'ما فيه نتائج' : 'ما فيه منشآت مسجلة بعد', rows.length ? 'غيّروا البحث أو الفلتر' : 'اضغطوا «تسجيل منشأة جديدة» وسجّلوا أول منشأة')}
      </div></section></div>`;

    const q$ = $('#lQ', this.el);
    q$.oninput = () => { f.q = q$.value; f.limit = 50; this.draw(); const n = $('#lQ', this.el); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
    $('#lClearX', this.el)?.addEventListener('click', () => { f.day = ''; f.byName = ''; f.limit = 50; this.draw(); });
    $('#lStatus', this.el).onchange = e => { f.status = e.target.value; f.limit = 50; this.draw(); };
    $('#lKind', this.el).onchange = e => { f.type = e.target.value; f.limit = 50; this.draw(); };
    $('#lBy', this.el)?.addEventListener('change', e => { f.by = e.target.value; f.limit = 50; this.draw(); });
    $('#lDraft', this.el).onchange = e => { f.draft = e.target.checked; f.limit = 50; this.draw(); };
    $('#kDrafts', this.el)?.addEventListener('click', () => { f.draft = !f.draft; f.limit = 50; this.draw(); });
    $('#lMore', this.el)?.addEventListener('click', () => { f.limit += 100; this.draw(); });
    $('#lCsv', this.el)?.addEventListener('click', () => downloadCSV(`lundria-leads-${todayStr()}.csv`,
      ['المغسلة', 'السجل التجاري', 'اسم السجل', 'الرقم الضريبي', 'المدير المفوض', 'جوال المدير', 'إيميل المدير', 'المسؤول', 'المسمى', 'جوال المسؤول', 'إيميل المسؤول', 'الحي', 'الشارع', 'رقم المبنى', 'الرمز البريدي', 'الرقم الإضافي', 'النوع', 'الحالة', 'الماكينات', 'الطاقة كجم/يوم', 'العمال', 'تخدم فنادق', 'توصيل', 'ترخيص', 'مستوى الأسعار', 'التقييم', 'المتابعة', 'الباحث', 'تاريخ الرصد', 'ملاحظات'],
      all.map(l => [l.name, l.cr_number, l.cr_name, l.vat_number, l.manager_name, l.manager_phone, l.manager_email, l.contact_name, l.contact_title, l.contact_phone, l.contact_email, l.district, l.street, l.building_no, l.postal_code, l.additional_no, LEAD_KIND[l.kind], leadLabel(l.status), l.machines, l.capacity_kg, l.employees,
        l.serves_hotels ? 'نعم' : 'لا', l.has_delivery ? 'نعم' : 'لا', l.has_license ? 'نعم' : 'لا', PRICE_LEVEL[l.price_level] || '', l.rating || '', l.next_followup || '',
        this.names.get(l.created_by) || '', fmtFull(Date.parse(l.created_at)), l.notes])));
    $$('[data-id]', this.el).forEach(b => { b.onclick = () => openLead(Number(b.dataset.id)); });
    if (canDel) this.bindSelection(all);
    this.drawOutbox();
  },

  // التحديد والحذف
  bindSelection(all) {
    const sel = this.sel;
    const head = $('#lSelHead', this.el);
    if (head) head.indeterminate = sel.size > 0 && !head.checked;
    // تحديد الكل = كل النتائج حسب الفلتر (مو بس المعروضة)
    head?.addEventListener('change', () => { if (head.checked) all.forEach(l => sel.add(l.id)); else sel.clear(); this.draw(); });
    $$('[data-sel]', this.el).forEach(b => b.addEventListener('change', () => {
      const id = Number(b.dataset.sel);
      if (b.checked) sel.add(id); else sel.delete(id);
      this.draw();
    }));
    $('#lSelAll', this.el)?.addEventListener('click', () => { all.forEach(l => sel.add(l.id)); this.draw(); });
    $('#lSelNone', this.el)?.addEventListener('click', () => { sel.clear(); this.draw(); });
    $('#lDelSel', this.el)?.addEventListener('click', async e => {
      const ids = [...sel], n = ids.length;
      const names = ids.slice(0, 3).map(id => this.rows.find(l => l.id === id)?.name).filter(Boolean);
      const ok = await confirmAsk(`حذف ${fmtNum(n)} ${n === 1 ? 'منشأة' : 'منشآت'}؟`,
        `${names.join('، ')}${n > 3 ? ` و${fmtNum(n - 3)} غيرها` : ''}. بتنحذف مع زياراتها وصورها نهائيًا، وما ترجع.`, 'احذف نهائيًا');
      if (!ok) return;
      await busy(e.currentTarget, async () => {
        try {
          const r = await callFunction(db, { action: 'leads_delete', ids });
          sel.clear();
          await this.refresh();
          toast(`انحذفت ${fmtNum(r?.deleted ?? n)} ${(r?.deleted ?? n) === 1 ? 'منشأة' : 'منشآت'}`);
        } catch (ex) { toast(errText(ex)); }
      });
    });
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

  let filesHTML = '';
  const fl = l.details?.files || [];
  if (fl.length) {
    const { data: su } = await db.storage.from('lead-files').createSignedUrls(fl.map(x => x.path), 3600);
    const urlOf = p => (su || []).find(x => x.path === p)?.signedUrl;
    filesHTML = `<div class="dv-sec"><h4>${icon('camera')}صور المنشأة (${fl.length})</h4><div class="file-grid">${fl.map(x => {
      const u = urlOf(x.path);
      if (!u) return `<span class="file-tile">${esc(x.doc ? docLabel(x.doc) : x.name)}</span>`;
      return (x.type || '').startsWith('image/')
        ? `<a class="file-tile img" href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="${esc(x.name)}" loading="lazy"></a>`
        : `<a class="file-tile" href="${u}" target="_blank" rel="noopener">${icon('clipboard')}${esc(x.name)}</a>`;
    }).join('')}</div></div>`;
  }
  openView(`
    <div class="dv-head">
      <div><h2>${esc(l.name)}</h2>${l.is_draft ? '<span class="tag amber">مسودة</span> ' : ''}${leadBadge(l.status)} <span class="tag gray">${esc(leadType(l))}</span> ${starsHTML(l.rating)}</div>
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
      ${l.details?.best_time ? dvRow('أفضل وقت للتواصل', esc((BEST_TIME.find(x => x[0] === l.details.best_time) || [0, ''])[1])) : ''}
    </dl></div>
    <div class="dv-sec"><h4>${icon('pin')}العنوان</h4>
    <dl class="dv-grid">
      ${dvRow('الحي', esc(l.district))}
      ${dvRow('الشارع', esc(l.street))}
      ${dvRow('رقم المبنى', l.building_no)}
      ${dvRow('الرمز البريدي', l.postal_code)}
      ${dvRow('الرقم الإضافي', l.additional_no)}
      ${l.details?.short_address ? dvRow('العنوان المختصر', `<span dir="ltr">${esc(l.details.short_address)}</span>`) : ''}
    </dl></div>
    <div class="dv-sec"><h4>${icon('washer')}${SPECIAL_TYPES.includes(l.facility_type) ? TYPE_DETAILS[l.facility_type].title : 'عن المغسلة'}</h4>
    <dl class="dv-grid">
      ${SPECIAL_TYPES.includes(l.facility_type) ? detailRowsHTML(l.facility_type, l.details) : `
      ${dvRow('ساعات العمل', esc(l.hours))}
      ${dvRow('مستوى الأسعار', esc(PRICE_LEVEL[l.price_level]))}
      ${dvRow('عدد المغاسل', l.machines)}
      ${dvRow('عدد النشافات', esc(l.details?.dryers ?? ''))}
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
    <div class="dv-actions" style="margin-top:14px;padding-top:0;border:0">${mapLink(l.lat, l.lng, 'افتحوا الموقع')}
      <button type="button" class="btn btn-light btn-sm" id="btnEditLead">${icon('edit')}تعديل البيانات</button>
      ${has('research') && !l.is_draft && l.status !== 'rejected' && !l.details?.account_id ? `<button type="button" class="btn btn-primary btn-sm" id="btnConvert">${icon('checkCircle')}حوّل لعميل في لندريا</button>` : ''}
      ${l.details?.account_username ? `<span class="tag green">${icon('checkCircle')}صار عميل: <span dir="ltr">@${esc(l.details.account_username)}</span></span>` : ''}</div>

    ${!leadClient(l) ? `<div class="dv-sec"><h4>${icon('clipboard')}تسجيل زيارة أو متابعة</h4>
      <p class="field-hint" style="margin:-4px 0 10px">سجّل وش صار مع المنشأة، وحدّث حالتها: مهتم، متابعة، أو غير مهتم.</p>
      <form class="log-form" id="formLog" novalidate>
        <div class="row">
          <label class="field"><span>النوع</span><select name="kind" class="input"><option value="visit">زيارة ميدانية</option><option value="call">اتصال</option><option value="note">ملاحظة</option></select></label>
          <label class="field"><span>الحالة بعد هذي المتابعة</span><select name="status" class="input">${LEAD_FLOW.map(k => `<option value="${k}"${leadSt(l.status) === k ? ' selected' : ''}>${LEAD_STATUS[k][0]}</option>`).join('')}</select></label>
        </div>
        <div class="row">
          <label class="field"><span>موعد المتابعة القادمة <span class="field-hint">اختياري</span></span><input name="followup" type="date" class="input" dir="ltr" value="${l.next_followup || ''}"></label>
          <span></span>
        </div>
        <label class="field"><span>وش صار؟</span><textarea name="note" class="input" rows="2" maxlength="500" placeholder="مثال: قابلت المالك، مهتم بالتعاقد، يبي عرض أسعار"></textarea></label>
        <p class="form-error" hidden></p>
        <div><button class="btn btn-primary" type="submit">${icon('check')}حفظ</button></div>
      </form></div>` : ''}

    <div class="dv-sec"><h4>${icon('clock')}سجل المتابعات (${events.length})</h4>
      ${events.length ? `<ul class="timeline">${events.map(e => `<li><b>${KIND[e.kind] || e.kind}</b>${e.status_after ? ` ${leadBadge(e.status_after)}` : ''}${e.note ? `<span> — ${esc(e.note)}</span>` : ''}
        <small>${esc(who(e.by_user))} · ${fmtFull(Date.parse(e.created_at))}</small></li>`).join('')}</ul>` : '<p class="muted-note" style="padding:8px 0">ما فيه متابعات مسجلة</p>'}</div>`);

  $('#btnEditLead').onclick = () => { $('#dlgView').close(); openLeadForm(l); };
  $('#btnConvert')?.addEventListener('click', () => convertLead(l));
  const form = $('#formLog');
  if (!form) return;   // المنشأة اللي صارت عميل ما تحتاج متابعة هنا
  form.onsubmit = async e => {
    e.preventDefault();
    const err = $('.form-error', form);
    const note = form.note.value.trim();
    const status = form.status.value;
    if (!note && status === leadSt(l.status) && form.followup.value === (l.next_followup || '')) { err.textContent = 'اكتبوا وش صار، أو غيّروا الحالة أو موعد المتابعة'; err.hidden = false; return; }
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

/* ============ تحويل المنشأة المرصودة لعميل في لندريا (حساب + بيانات + أول فرع) ============ */
// وش ناقص عشان ينفتح لها حساب (نفس شروط التسجيل الذاتي)
function convertMissing(l) {
  const miss = [];
  const okPhone = p => /^(05\d{8}|\+?9665\d{8})$/.test(p || '');
  if (!l.name) miss.push('اسم العلامة التجارية');
  if (!l.cr_name) miss.push('اسم السجل التجاري');
  if (!/^\d{10}$/.test(l.cr_number || '')) miss.push('رقم السجل التجاري');
  if (!/^3\d{13}3$/.test(l.vat_number || '')) miss.push('الرقم الضريبي');
  if (!(l.manager_name || l.contact_name)) miss.push('اسم المدير المفوض أو الشخص المسؤول');
  if (!okPhone(l.manager_phone || l.contact_phone)) miss.push('جوال المسؤول (05xxxxxxxx)');
  if (!mailOk(l.contact_email || l.manager_email || '')) miss.push('الإيميل');
  if (l.facility_type === 'other' && !l.facility_type_other) miss.push('نوع المنشأة');
  if (l.lat == null || l.lng == null) miss.push('الموقع على الخريطة');
  if (!l.district || !l.street) miss.push('الحي والشارع');
  if (!/^\d{4}$/.test(l.building_no || '')) miss.push('رقم المبنى');
  if (!/^\d{5}$/.test(l.postal_code || '')) miss.push('الرمز البريدي');
  return miss;
}
function convertLead(l) {
  const miss = convertMissing(l);
  if (miss.length) {
    openView(`<div class="dlg-head"><h2>بيانات ناقصة</h2><p>عشان تتحول «${esc(l.name)}» لعميل في لندريا، كمّلوا هذي البيانات أول:</p></div>
      <ul class="conv-miss">${miss.map(m => `<li>${esc(m)}</li>`).join('')}</ul>
      <div class="dv-actions"><button type="button" class="btn btn-primary" id="cvEdit">${icon('edit')}كمّلوا البيانات</button><button type="button" class="btn btn-light" data-close>إغلاق</button></div>`);
    $('#cvEdit').onclick = () => { $('#dlgView').close(); openLeadForm(l); };
    return;
  }
  // الافتراضي: اسم المستخدم = رقم السجل التجاري، وكلمة مرور مؤقتة عشوائية (يغيّرها العميل أول ما يدخل)
  const tempPass = genPassword();
  const crUser = /^\d{10}$/.test(l.cr_number || '') ? l.cr_number : '';
  openView(`
    <form id="formConvert" novalidate>
      <header class="dlg-head"><h2>حوّل «${esc(l.name)}» لعميل</h2>
        <p>ينفتح لها حساب في ${l.facility_type === 'laundry' ? 'تطبيق المغاسل' : 'بوابة المنشآت'} ببياناتها المسجلة، وفرعها الأول من العنوان والموقع. أعطوا العميل بيانات الدخول، وأول ما يدخل يطلب منه يغيّر كلمة المرور.</p></header>
      <div class="form-grid">
        <label class="field"><span>اسم المستخدم * <span class="field-hint">إنجليزي صغير وأرقام</span></span><input name="username" class="input" dir="ltr" maxlength="32" autocapitalize="none" placeholder="مثال: alnakheel-hotel" value="${esc(crUser)}"></label>
        <label class="field"><span>كلمة المرور * <span class="field-hint">مؤقتة، يغيّرها أول دخول</span></span><input name="password" class="input" dir="ltr" maxlength="72" value="${tempPass}"></label>
      </div>
      <p class="form-error" hidden></p>
      <div class="dlg-actions" style="margin-top:16px">
        <button type="submit" class="btn btn-primary">${icon('checkCircle')}افتحوا الحساب</button>
        <button type="button" class="btn btn-light" data-close>إلغاء</button>
      </div>
    </form>`);
  const form = $('#formConvert');
  form.onsubmit = async e => {
    e.preventDefault();
    const err = $('.form-error', form);
    const username = form.username.value.trim().toLowerCase(), password = form.password.value;
    const errors = [];
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) errors.push({ name: 'username', msg: ERRORS.BAD_USERNAME });
    if (password.length < 8) errors.push({ name: 'password', msg: ERRORS.BAD_PASSWORD });
    if (showFieldErrors(form, errors, err)) return;
    await busy(e.submitter, async () => {
      try {
        await callFunction(db, { action: 'lead_convert', id: l.id, username, password });
        await Pages.leads.load();
        if (current === 'leads') Pages.leads.draw();
        const link = window.LAUNDRIA_CONFIG.portals[l.facility_type === 'laundry' ? 'laundry' : 'facility'];
        $('#viewBody').innerHTML = `
          <div class="dlg-head"><h2>صارت «${esc(l.name)}» عميل في لندريا ✓</h2><p>أعطوهم بيانات الدخول. أول ما يدخلون يطلب منهم يغيّرون كلمة المرور.</p></div>
          <dl class="dv-grid" style="margin-top:14px">${dvRow('اسم المستخدم', `<b dir="ltr">${esc(username)}</b>`)}${dvRow('كلمة المرور', `<b dir="ltr">${esc(password)}</b>`)}</dl>
          <div class="dv-actions"><button type="button" class="btn btn-primary" id="cvCopy">${icon('copy')}نسخ البيانات</button><button type="button" class="btn btn-light" data-close>إغلاق</button></div>`;
        $('#cvCopy').onclick = () => copyText(`لندريا — ${l.name}\nاسم المستخدم: ${username}\nكلمة المرور المؤقتة: ${password}\n(تتغيّر أول ما تدخلون)\n${link}`).then(() => toast('تم النسخ ✓'));
      } catch (ex) {
        if (errCode(ex) === 'USERNAME_TAKEN') showFieldErrors(form, [{ name: 'username', msg: ERRORS.USERNAME_TAKEN }], err);
        else { err.textContent = errText(ex); err.hidden = false; }
      }
    });
  };
}
