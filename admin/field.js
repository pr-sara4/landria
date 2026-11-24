'use strict';
/* =====================================================
   الرصد الميداني — الباحث ينزل ويرصد المغاسل، والمدير يتابع الأداء
   الباحث (field) يشوف رصداته بس. من عنده (research) يشوف الكل.
   ===================================================== */

const leadPhoneOk = p => /^(05\d{8}|\+?9665\d{8}|0?1[1-7]\d{7}|\+?9661[1-7]\d{7})$/.test(p);
const starsHTML = n => `<span class="stars" aria-label="${n || 0} من 5">${[1, 2, 3, 4, 5].map(i => `<span class="${i <= (n || 0) ? 'on' : ''}">${icon('star')}</span>`).join('')}</span>`;
const todayStr = () => new Date().toISOString().slice(0, 10);
const dueLead = l => l.next_followup && l.next_followup <= todayStr() && !['signed', 'rejected'].includes(l.status);

Pages.leads = {
  icon: 'target',
  group: 'النمو',
  title: () => (has('research') ? 'الرصد الميداني' : 'رصداتي'),
  sub: () => (has('research') ? 'المغاسل اللي رصدها الباحثون الميدانيون وحالة كل واحدة' : 'المغاسل اللي رصدتها، ومتابعاتك'),
  allowed: () => hasAny('field', 'research'),
  rows: [],
  names: new Map(),
  f: { q: '', status: '', kind: '', by: '', due: false, limit: 50 },

  async show(el) {
    this.el = el;
    $('#pageTools').innerHTML = `<button type="button" class="btn btn-primary" id="btnNewLead">${icon('plus')}رصد مغسلة جديدة</button>`;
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
      kpi({ ic: 'target', label: researcher ? 'المغاسل المرصودة' : 'رصداتي', value: fmtNum(rows.length), foot: `${fmtNum(rows.filter(l => Date.parse(l.created_at) >= weekAgo).length)} هذا الأسبوع`, tone: ['#e0f2fe', '#0369a1'] }),
      kpi({ ic: 'calendar', label: 'متابعات مستحقة', value: fmtNum(rows.filter(dueLead).length), foot: 'موعدها اليوم أو فات', tone: rows.some(dueLead) ? ['#fdeceb', '#b42318'] : ['#e6f6e6', '#1d7a3a'] }),
      kpi({ ic: 'star', label: 'مهتمة / قيد التفاوض', value: fmtNum(rows.filter(l => ['interested', 'negotiating'].includes(l.status)).length), tone: ['#fdf1dc', '#a35b00'] }),
      kpi({ ic: 'checkCircle', label: 'تم تسجيلها في لاندريا', value: fmtNum(rows.filter(l => l.status === 'signed').length), foot: `تحويل ${pct(rows.filter(l => l.status === 'signed').length, rows.length)}`, tone: ['#e6f6e6', '#1d7a3a'] }),
    ].join('');

    const statusOpts = Object.entries(LEAD_STATUS).map(([k, [t]]) => `<option value="${k}"${f.status === k ? ' selected' : ''}>${t}</option>`).join('');
    const kindOpts = Object.entries(LEAD_KIND).map(([k, t]) => `<option value="${k}"${f.kind === k ? ' selected' : ''}>${t}</option>`).join('');
    const byOpts = [...this.names].filter(([id]) => rows.some(l => l.created_by === id)).map(([id, n]) => `<option value="${id}"${f.by === id ? ' selected' : ''}>${esc(n)}</option>`).join('');

    const body = shown.map(l => `<tr>
      <td><span class="cell-name">${esc(l.name)}</span><span class="sub-cell">${esc(l.owner_name || '')}</span></td>
      <td data-label="الجوال">${telLink(l.phone)}</td>
      <td data-label="الحي">${esc(l.district || '—')}</td>
      <td>${leadBadge(l.status)}</td>
      <td data-label="النوع"><span class="tag gray">${esc(LEAD_KIND[l.kind] || '')}</span></td>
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
          : emptyHTML('target', rows.length ? 'ما فيه نتائج' : 'ما فيه مغاسل مرصودة بعد', rows.length ? 'غيّر البحث أو الفلتر' : 'اضغط «رصد مغسلة جديدة» وسجّل أول مغسلة')}
      </div></section></div>`;

    const q$ = $('#lQ', this.el);
    q$.oninput = () => { f.q = q$.value; f.limit = 50; this.draw(); const n = $('#lQ', this.el); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
    $('#lStatus', this.el).onchange = e => { f.status = e.target.value; f.limit = 50; this.draw(); };
    $('#lKind', this.el).onchange = e => { f.kind = e.target.value; f.limit = 50; this.draw(); };
    $('#lBy', this.el)?.addEventListener('change', e => { f.by = e.target.value; f.limit = 50; this.draw(); });
    $('#lDue', this.el).onchange = e => { f.due = e.target.checked; f.limit = 50; this.draw(); };
    $('#lMore', this.el)?.addEventListener('click', () => { f.limit += 100; this.draw(); });
    $('#lCsv', this.el)?.addEventListener('click', () => downloadCSV(`landria-leads-${todayStr()}.csv`,
      ['المغسلة', 'المالك', 'الجوال', 'الحي', 'الشارع', 'النوع', 'الحالة', 'الماكينات', 'الطاقة كجم/يوم', 'العمال', 'تخدم فنادق', 'توصيل', 'ترخيص', 'مستوى الأسعار', 'التقييم', 'المتابعة', 'الباحث', 'تاريخ الرصد', 'ملاحظات'],
      all.map(l => [l.name, l.owner_name, l.phone, l.district, l.street, LEAD_KIND[l.kind], LEAD_STATUS[l.status][0], l.machines, l.capacity_kg, l.employees,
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

  openView(`
    <div class="dv-head">
      <div><h2>${esc(l.name)}</h2>${leadBadge(l.status)} <span class="tag gray">${esc(LEAD_KIND[l.kind] || '')}</span> ${starsHTML(l.rating)}</div>
      <button type="button" class="btn btn-light btn-sm" data-close>إغلاق</button>
    </div>
    <dl class="dv-grid">
      ${dvRow('المالك / المسؤول', esc(l.owner_name))}
      ${dvRow('الجوال', telLink(l.phone))}
      ${dvRow('الحي', esc(l.district))}
      ${dvRow('الشارع', esc(l.street))}
      ${dvRow('ساعات العمل', esc(l.hours))}
      ${dvRow('مستوى الأسعار', esc(PRICE_LEVEL[l.price_level]))}
      ${dvRow('الماكينات', l.machines)}
      ${dvRow('الطاقة اليومية', l.capacity_kg ? `${fmtNum(l.capacity_kg)} كجم` : '')}
      ${dvRow('عدد العمال', l.employees)}
      ${dvRow('تخدم الفنادق', yn(l.serves_hotels))}
      ${dvRow('عندها توصيل', yn(l.has_delivery))}
      ${dvRow('عندها ترخيص', yn(l.has_license))}
      ${dvRow('الخدمات', svc)}
      ${dvRow('الباحث', esc(who(l.created_by)))}
      ${dvRow('تاريخ الرصد', fmtFull(Date.parse(l.created_at)))}
      ${dvRow('المتابعة القادمة', l.next_followup ? `<span class="${dueLead(l) ? 'due-late' : ''}">${fmtDay(l.next_followup)}</span>` : '')}
    </dl>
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
let ldPicker = null;
let ldAutofill = null;

function ensureLeadDialog() {
  if ($('#dlgLead')) return;
  document.body.insertAdjacentHTML('beforeend', `
    <dialog id="dlgLead" class="dialog dialog-lg">
      <form id="formLead" method="dialog" novalidate>
        <header class="dlg-head"><h2 id="ldTitle">رصد مغسلة جديدة</h2>
          <p>سجّل بيانات المغسلة وهو قدامك. الموقع من الخريطة، والحي والشارع يتعبّون تلقائيًا.</p></header>

        <h4 class="dv-sec" style="margin-bottom:0">1. بيانات المغسلة</h4>
        <div class="form-grid">
          <label class="field full"><span>اسم المغسلة *</span><input name="name" class="input" maxlength="120" autocomplete="off"></label>
          <label class="field"><span>اسم المالك / المسؤول</span><input name="owner_name" class="input" maxlength="100" autocomplete="off"></label>
          <label class="field"><span>الجوال *</span><input name="phone" class="input" dir="ltr" inputmode="tel" maxlength="20" placeholder="05xxxxxxxx أو 011xxxxxxx" autocomplete="off"></label>
          <div class="field full"><span>نوع المغسلة *</span>
            <div class="seg seg-wrap" role="radiogroup">${Object.entries(LEAD_KIND).map(([k, t], i) => `<label class="seg-opt"><input type="radio" name="kind" value="${k}"${i === 0 ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
          <div class="field full"><span>الخدمات</span>
            <div class="chk-chips">${Object.entries(LEAD_SERVICES).map(([k, t]) => `<label class="chk-chip"><input type="checkbox" name="svc" value="${k}"><span>${t}</span></label>`).join('')}</div></div>
          <label class="field full"><span>ساعات العمل</span><input name="hours" class="input" maxlength="100" placeholder="مثال: 8 ص – 11 م، كل الأسبوع"></label>
        </div>

        <h4 class="dv-sec" style="margin-bottom:0">2. الطاقة والإمكانيات</h4>
        <div class="form-grid">
          <label class="field"><span>عدد الماكينات</span><input name="machines" class="input" dir="ltr" inputmode="numeric" maxlength="4" placeholder="0"></label>
          <label class="field"><span>الطاقة اليومية <span class="field-hint">كجم في اليوم</span></span><input name="capacity_kg" class="input" dir="ltr" inputmode="numeric" maxlength="7" placeholder="0"></label>
          <label class="field"><span>عدد العمال</span><input name="employees" class="input" dir="ltr" inputmode="numeric" maxlength="4" placeholder="0"></label>
          <div class="field"><span>مستوى الأسعار</span>
            <div class="seg" role="radiogroup">${[['', 'غير محدد'], ['low', 'منخفضة'], ['mid', 'متوسطة'], ['high', 'مرتفعة']].map(([k, t], i) => `<label class="seg-opt"><input type="radio" name="price_level" value="${k}"${i === 0 ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
          <div class="field full"><div class="toggle-row">
            <label class="toggle-opt"><input type="checkbox" name="serves_hotels">تخدم فنادق ومنشآت</label>
            <label class="toggle-opt"><input type="checkbox" name="has_delivery">عندها توصيل</label>
            <label class="toggle-opt"><input type="checkbox" name="has_license">عندها ترخيص نظامي</label></div></div>
          <div class="field full"><span>تقييمك للجودة</span>
            <div class="star-pick" id="ldStars">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-s="${i}" aria-label="${i} من 5">${icon('star')}</button>`).join('')}</div>
            <input type="hidden" name="rating"></div>
        </div>

        <h4 class="dv-sec" style="margin-bottom:0">3. الموقع</h4>
        <div class="field mt">
          <span>الموقع على الخريطة * <span class="field-hint">اضغط على المكان، أو استخدم موقعك الحالي وأنت عند المغسلة</span></span>
          <div class="map-wrap" id="ldMapWrap">
            <div id="ldMap" class="map" dir="ltr"></div>
            <button type="button" class="btn btn-light btn-sm map-locate" id="ldLocate">${icon('pin')}موقعي الحالي</button>
          </div>
          <span class="field-hint" id="ldCoords">ما تحدد الموقع بعد</span>
        </div>
        <div class="form-grid">
          <label class="field"><span>الحي *</span><input name="district" class="input" maxlength="80" placeholder="يتعبى من الخريطة"></label>
          <label class="field"><span>الشارع</span><input name="street" class="input" maxlength="120" placeholder="يتعبى من الخريطة"></label>
        </div>

        <h4 class="dv-sec" style="margin-bottom:0">4. المتابعة</h4>
        <div class="form-grid">
          <label class="field"><span>الحالة</span><select name="status" class="input">${Object.entries(LEAD_STATUS).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
          <label class="field"><span>موعد المتابعة القادمة <span class="field-hint">اختياري</span></span><input name="next_followup" type="date" class="input" dir="ltr"></label>
          <label class="field full"><span>ملاحظات</span><textarea name="notes" class="input" rows="3" maxlength="1000" placeholder="أي شي مهم: انطباعك، شروط المالك، منافسين، ..."></textarea></label>
        </div>

        <div class="dup-warn" id="ldDup" hidden></div>
        <p class="form-error" id="ldErr" hidden></p>
        <div class="dlg-actions" style="margin-top:18px">
          <button class="btn btn-primary btn-lg" type="submit" id="ldSave">${icon('check')}حفظ</button>
          <button class="btn btn-light btn-lg" type="button" id="ldCancel">إلغاء</button>
        </div>
      </form>
    </dialog>`);
  initIcons($('#dlgLead'));

  const dlg = $('#dlgLead');
  const form = $('#formLead');
  ldPicker = createMapPicker($('#ldMap'), $('#ldCoords'), $('#ldLocate'), async p => {
    if (ldAutofill) ldAutofill(p);
  });
  const typed = new Set();
  ['district', 'street'].forEach(n => form.elements[n].addEventListener('input', () => typed.add(n)));
  ldAutofill = async p => {
    const coords = $('#ldCoords');
    const before = coords.textContent;
    coords.textContent = `${before} · جاري تعبئة العنوان…`;
    try {
      const a = await reverseGeocode(p);
      if (a.district && (!form.district.value || !typed.has('district'))) { form.district.value = a.district; clearOneField({ target: form.district }); }
      if (a.street && (!form.street.value || !typed.has('street'))) { form.street.value = a.street; clearOneField({ target: form.street }); }
      coords.textContent = `${before} · تعبّى العنوان، راجعه`;
    } catch { coords.textContent = `${before} · اكتب الحي والشارع بنفسك`; }
  };
  form.dataset.typedReset = '';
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
  $('#ldCancel').onclick = () => dlg.close();
}

async function openLeadForm(lead) {
  ensureLeadDialog();
  const dlg = $('#dlgLead'), form = $('#formLead');
  form.reset();
  clearFieldErrors(form);
  form._typed.clear();
  form._setStars(lead?.rating || 0);
  $('#ldErr').hidden = true;
  $('#ldDup').hidden = true;
  form.dataset.dupAck = '';
  $('#ldTitle').textContent = lead ? `تعديل: ${lead.name}` : 'رصد مغسلة جديدة';
  $('#ldSave').lastChild.textContent = lead ? 'حفظ التعديلات' : 'حفظ الرصد';
  form.dataset.id = lead ? lead.id : '';
  const f = form.elements;
  if (lead) {
    for (const k of ['name', 'owner_name', 'phone', 'hours', 'machines', 'capacity_kg', 'employees', 'district', 'street', 'notes', 'status', 'next_followup']) f[k].value = lead[k] ?? '';
    form.querySelector(`input[name="kind"][value="${lead.kind}"]`).checked = true;
    form.querySelector(`input[name="price_level"][value="${lead.price_level || ''}"]`).checked = true;
    $$('input[name="svc"]', form).forEach(x => { x.checked = (lead.services || []).includes(x.value); });
    f.serves_hotels.checked = lead.serves_hotels; f.has_delivery.checked = lead.has_delivery; f.has_license.checked = lead.has_license;
    ['district', 'street'].forEach(n => { if (f[n].value) form._typed.add(n); });
  }
  dlg.showModal();
  ldPicker.show(lead ? { lat: lead.lat, lng: lead.lng } : null);
  if (!lead) f.name.focus();

  form.onsubmit = async e => {
    e.preventDefault();
    const err = $('#ldErr');
    const num = k => { const v = normDigits(f[k].value).replace(/\s+/g, ''); return v === '' ? null : /^\d+$/.test(v) ? Number(v) : NaN; };
    const phone = normDigits(f.phone.value).replace(/[\s-]+/g, '');
    const p = ldPicker.get();
    const row = {
      name: f.name.value.trim(), owner_name: f.owner_name.value.trim() || null, phone,
      kind: form.querySelector('input[name="kind"]:checked').value,
      services: $$('input[name="svc"]:checked', form).map(x => x.value),
      machines: num('machines'), capacity_kg: num('capacity_kg'), employees: num('employees'),
      serves_hotels: f.serves_hotels.checked, has_delivery: f.has_delivery.checked, has_license: f.has_license.checked,
      hours: f.hours.value.trim() || null, price_level: form.querySelector('input[name="price_level"]:checked').value || null,
      rating: Number(f.rating.value) || null, status: f.status.value, next_followup: f.next_followup.value || null,
      district: f.district.value.trim(), street: f.street.value.trim() || null, notes: f.notes.value.trim() || null,
    };
    const errors = [];
    if (row.name.length < 2) errors.push({ name: 'name', msg: 'اكتب اسم المغسلة' });
    if (!leadPhoneOk(row.phone)) errors.push({ name: 'phone', msg: row.phone ? 'رقم غير صحيح: جوال 05xxxxxxxx أو ثابت 011xxxxxxx' : 'اكتب رقم الجوال' });
    for (const [k, max] of [['machines', 1000], ['capacity_kg', 1000000], ['employees', 5000]]) {
      if (row[k] !== null && !(row[k] >= 0 && row[k] <= max)) errors.push({ name: k, msg: `رقم من 0 إلى ${fmtNum(max)}` });
    }
    if (!p) errors.push({ el: $('#ldMapWrap'), msg: 'حدد موقع المغسلة على الخريطة' });
    if (!row.district) errors.push({ name: 'district', msg: 'اكتب الحي' });
    if (showFieldErrors(form, errors, err)) return;
    if (p) { row.lat = p.lat; row.lng = p.lng; }
    row.address = `${row.street ? row.street + '، ' : ''}${/^حي\s/.test(row.district) ? row.district : 'حي ' + row.district}، الرياض`;

    await busy(e.submitter, async () => {
      try {
        const id = Number(form.dataset.id) || null;
        if (!id && !form.dataset.dupAck) {
          const dup = await rpc(db, 'lead_duplicate', { p_phone: row.phone, p_lat: row.lat, p_lng: row.lng });
          if (dup) {
            const w = $('#ldDup');
            w.innerHTML = `${icon('bell')} فيه مغسلة مرصودة بنفس الرقم أو الموقع: <b>${esc(dup.name)}</b> (${esc(LEAD_STATUS[dup.status]?.[0] || '')}) رصدها ${esc(dup.by)}. إذا هي مغسلة ثانية اضغط «حفظ» مرة ثانية.`;
            w.hidden = false;
            form.dataset.dupAck = '1';
            w.scrollIntoView({ block: 'center', behavior: 'smooth' });
            return;
          }
        }
        if (id) {
          const old = Pages.leads.rows.find(x => x.id === id);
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
        dlg.close();
        if (current === 'leads') await Pages.leads.refresh();
        else if (current === 'map') Pages.map.show($('#page-map'));
      } catch (ex) {
        err.textContent = /field_leads_phone|duplicate/i.test(String(ex?.message)) ? 'هذي المغسلة مرصودة من قبل' : errText(ex);
        err.hidden = false;
      }
    });
  };
}
