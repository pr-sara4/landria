'use strict';
/* =====================================================
   لندريا — بيانات المنشأة والفروع (مشترك بين صفحة المغسلة وبوابة المنشآت)
   كل حساب يعبّي بيانات منشأته وفروعه بنفسه، وما أحد يشوف بيانات الثاني.
   الخريطة: Leaflet + خرائط Esri (بدون مفتاح)، محصورة على الرياض.
   تحديد الموقع على الخريطة يعبّي الحي والشارع والرمز البريدي تلقائيًا (Esri reverse geocode).
   ===================================================== */

const FACILITY_TYPES = {
  hotel: 'فندق',
  furnished_apartments: 'شقق مفروشة',
  restaurant: 'مطعم',
  hospital: 'مستشفى / عيادة',
  salon: 'صالون / سبا',
  gym: 'نادي رياضي',
  other: 'أخرى',
  laundry: 'مغسلة',
};
const HOTEL_TYPES = ['hotel', 'furnished_apartments', 'restaurant', 'hospital', 'salon', 'gym', 'other'];
// اسم النوع للعرض: «أخرى» تعرض النص اللي كتبته المنشأة
const facilityTypeText = f => (f?.facility_type === 'other' && f.facility_type_other ? f.facility_type_other : FACILITY_TYPES[f?.facility_type]) || 'منشأة';
// نوع الطلب: القيم المعروفة لها اسم، وغيرها هو نص كتبته المنشأة (نفس الشي يوم يكون «أخرى»)
const typeLabel = t => FACILITY_TYPES[t] || t || 'منشأة';
const RIYADH = [24.7136, 46.6753];
// أحياء الرياض (للاختيار في مناطق التغطية والبحث)
const RIYADH_DISTRICTS = [...new Set(`العليا السليمانية الملز الورود الملقا النرجس الياسمين الصحافة العقيق الربيع النخيل الغدير حطين الرحمانية المروج المرسلات النزهة التعاون الازدهار المصيف الواحة الفلاح الوادي الندى النفل القيروان العارض الرمال اليرموك غرناطة قرطبة الحمراء الروضة الريان الخليج الربوة السلي الجزيرة الفيحاء المنار الروابي الشفا العزيزية المنصورة الشميسي البطحاء المربع الديرة الوشام الناصرية عليشة السويدي الحزم العريجاء شبرا الدريهمية نمار عرقة الخزامى السفارات الرائد المعذر المحمدية الأندلس القدس الوزارات الفاروق المرقب منفوحة الفوطة جرير الصالحية الضباط الخالدية العود اليمامة أحد السلام النظيم الجنادرية المونسية الشهداء اشبيلية المعيزلة طويق ديراب البديعة سلطانة الزهرة لبن بنبان الرفيعة المصانع الجرادية عتيقة غبيرة الدفاع المنصورية السعادة النهضة الصفا المشاعل طيبة المصفاة الندوة المهدية العمارية الفيصلية الواحة الملك_فهد الملك_فيصل الملك_عبدالعزيز الملك_عبدالله النسيم_الشرقي النسيم_الغربي الدار_البيضاء السويدي_الغربي ظهرة_لبن ظهرة_نمار العريجاء_الغربية العريجاء_الوسطى أم_الحمام_الشرقي أم_الحمام_الغربي المعذر_الشمالي منفوحة_الجديدة هجرة_وادي_لبن القادسية الرماية العوالي المغرزات الملك_سلمان الحمراء`.split(/\s+/).map(d => d.replace(/_/g, ' ')))].sort((a, b) => a.localeCompare(b, 'ar'));
const RIYADH_BOUNDS = [[24.30, 46.20], [25.20, 47.30]];   // نفس حدود قاعدة البيانات
const inRiyadh = p => p.lat >= 24.30 && p.lat <= 25.20 && p.lng >= 46.20 && p.lng <= 47.30;

async function loadFacility(db, id) {
  const { data, error } = await db.from('facilities').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

async function loadBranches(db) {
  const { data, error } = await db.from('branches').select('*').order('created_at');
  if (error) throw error;
  return data;
}

// هل البيانات الأساسية مكتملة؟
function facilityComplete(f, withType) {
  if (!f) return false;
  const need = ['brand_name', 'cr_name', 'cr_number', 'vat_number', 'manager_name', 'manager_phone', 'manager_email',
    'contact_name', 'contact_phone', 'contact_email', 'contact_title'];
  if (withType) need.push('facility_type');
  if (withType && f.facility_type === 'other') need.push('facility_type_other');
  return need.every(k => f[k] && String(f[k]).trim());
}

/* ============ نموذج بيانات المنشأة ============ */

const facField = (name, label, opts = {}) => `
  <label class="field${opts.full ? ' full' : ''}">
    <span>${label}${opts.req ? ' *' : ''}${opts.hint ? ` <span class="field-hint">${opts.hint}</span>` : ''}</span>
    <input name="${name}" class="input" ${opts.type ? `type="${opts.type}"` : ''} ${opts.ltr ? 'dir="ltr"' : ''} ${opts.mode ? `inputmode="${opts.mode}"` : ''}
           maxlength="${opts.max || 100}" autocomplete="${opts.auto || 'off'}" ${opts.ph ? `placeholder="${opts.ph}"` : ''}
           ${opts.value ? `value="${esc(opts.value)}"` : ''} ${opts.readonly ? 'readonly' : ''}>
  </label>`;

// القسم 1: بيانات المنشأة · القسم 2: بيانات التواصل (يستخدمها نموذج المنشأة وإنشاء الحساب)
function facilitySectionsHTML(types, nums = [1, 2]) {
  const person = (prefix, title, withJob) => `
    <fieldset class="fs">
      <legend>${title}</legend>
      <div class="form-grid">
        ${facField(`${prefix}_name`, 'الاسم', { req: true })}
        ${withJob ? facField('contact_title', 'المسمى الوظيفي', { req: true, ph: 'مثال: مدير العمليات' }) : ''}
        ${facField(`${prefix}_phone`, 'رقم الجوال', { req: true, ltr: true, mode: 'tel', max: 20, ph: '05xxxxxxxx' })}
        ${facField(`${prefix}_email`, 'الإيميل', { req: true, ltr: true, mode: 'email', max: 150, ph: 'name@company.com' })}
      </div>
    </fieldset>`;
  return `
    <section class="card fac-card">
      <header class="card-head"><div><h3>${nums[0]}. بيانات المنشأة</h3><p>كما هي في السجل التجاري.</p></div></header>
      <div class="card-body">
        <div class="form-grid">
          ${types ? `
            <div class="field full">
              <span>نوع المنشأة *</span>
              <div class="seg seg-wrap" role="radiogroup" aria-label="نوع المنشأة">
                ${types.map(t => `<label class="seg-opt"><input type="radio" name="facility_type" value="${t}"><span>${FACILITY_TYPES[t]}</span></label>`).join('')}
              </div>
            </div>
            <label class="field full" data-other hidden>
              <span>وش نوع منشأتكم؟ *</span>
              <input name="facility_type_other" class="input" maxlength="40" autocomplete="off" placeholder="مثال: مستشفى، صالون، نادي رياضي">
            </label>` : ''}
          ${facField('brand_name', 'اسم العلامة التجارية', { req: true, max: 120 })}
          ${facField('cr_name', 'اسم السجل التجاري', { req: true, max: 150 })}
          ${facField('cr_number', 'رقم السجل التجاري', { req: true, ltr: true, mode: 'numeric', max: 10, hint: '10 أرقام' })}
          ${facField('vat_number', 'الرقم الضريبي', { req: true, ltr: true, mode: 'numeric', max: 15, hint: '15 رقم' })}
        </div>
      </div>
    </section>
    <section class="card fac-card">
      <header class="card-head"><div><h3>${nums[1]}. بيانات التواصل</h3><p>المدير المفوض والشخص المسؤول عن الطلبات.</p></div></header>
      <div class="card-body">
        ${person('manager', 'المدير المفوض', false)}
        ${person('contact', 'الشخص المسؤول', true)}
      </div>
    </section>`;
}

const phoneOk = p => /^(05\d{8}|\+?9665\d{8})$/.test(p);
const mailOk = m => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m);

// يقرا بيانات المنشأة ويتحقق من كل خانة → { row, errors: [{ name, msg }] }
function bindOtherType(form) {
  const sync = () => {
    const other = form.querySelector('input[name="facility_type"]:checked')?.value === 'other';
    const box = form.querySelector('[data-other]');
    if (!box) return;
    box.hidden = !other;
    if (other && document.activeElement?.name === 'facility_type') box.querySelector('input').focus();
  };
  form.addEventListener('change', e => { if (e.target.name === 'facility_type') sync(); });
  return sync;
}

function readFacilityForm(form, types) {
  const f = form.elements;
  const val = k => (f[k] ? f[k].value.trim() : '');
  const digits = k => normDigits(val(k)).replace(/\s+/g, '');
  const row = {
    facility_type: types ? (form.querySelector('input[name="facility_type"]:checked')?.value || '') : 'laundry',
    facility_type_other: '',
    brand_name: val('brand_name'),
    cr_name: val('cr_name'),
    cr_number: digits('cr_number'),
    vat_number: digits('vat_number'),
    manager_name: val('manager_name'),
    manager_phone: digits('manager_phone'),
    manager_email: val('manager_email').toLowerCase(),
    contact_name: val('contact_name'),
    contact_phone: digits('contact_phone'),
    contact_email: val('contact_email').toLowerCase(),
    contact_title: val('contact_title'),
  };
  const errors = [];
  const need = (name, ok, msg) => { if (!ok) errors.push({ name, msg }); };
  if (row.facility_type === 'other') row.facility_type_other = val('facility_type_other');
  if (types) need('facility_type', row.facility_type, 'اختاروا نوع المنشأة');
  if (row.facility_type === 'other') need('facility_type_other', row.facility_type_other, 'اكتبوا نوع المنشأة');
  need('brand_name', row.brand_name, 'اكتبوا اسم العلامة التجارية');
  need('cr_name', row.cr_name, 'اكتبوا اسم السجل التجاري');
  need('cr_number', /^\d{10}$/.test(row.cr_number), row.cr_number ? 'رقم السجل التجاري 10 أرقام' : 'اكتبوا رقم السجل التجاري');
  need('vat_number', /^3\d{13}3$/.test(row.vat_number), row.vat_number ? 'الرقم الضريبي 15 رقم، يبدأ وينتهي بـ 3' : 'اكتبوا الرقم الضريبي');
  for (const p of ['manager', 'contact']) {
    need(`${p}_name`, row[`${p}_name`], 'اكتبوا الاسم');
    need(`${p}_phone`, phoneOk(row[`${p}_phone`]), row[`${p}_phone`] ? 'رقم الجوال مثل 05xxxxxxxx' : 'اكتبوا رقم الجوال');
    need(`${p}_email`, mailOk(row[`${p}_email`]), row[`${p}_email`] ? 'الإيميل غير صحيح' : 'اكتبوا الإيميل');
  }
  need('contact_title', row.contact_title, 'اكتبوا المسمى الوظيفي');
  return { row, errors };
}

// types: أنواع المنشأة المسموحة (للمنشآت)، أو null للمغسلة (النوع ثابت: مغسلة)
function renderFacilityForm(container, { db, me, types, onSaved }) {
  container.innerHTML = `
    <form class="facility-form" novalidate>
      ${facilitySectionsHTML(types)}
      <p class="form-error" hidden></p>
      <div class="fac-actions">
        <span class="muted fac-saved"></span>
        <button type="submit" class="btn btn-primary btn-lg">${icon('check')}حفظ البيانات</button>
      </div>
    </form>`;

  const form = $('form', container);
  const err = $('.form-error', form);
  const f = form.elements;
  const syncOther = bindOtherType(form);

  loadFacility(db, me.id).then(data => {
    if (!data) return;
    for (const [k, v] of Object.entries(data)) {
      if (k === 'facility_type' && types) {
        const r = form.querySelector(`input[name="facility_type"][value="${v}"]`);
        if (r) r.checked = true;
      } else if (f[k] && f[k].tagName === 'INPUT' && v != null) {
        f[k].value = v;
      }
    }
    syncOther();
    if (data.updated_at) $('.fac-saved', form).textContent = `آخر تحديث: ${fmtDateTime(Date.parse(data.updated_at))}`;
  }).catch(e => toast(errText(e)));

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const { row: data, errors } = readFacilityForm(form, types);
    if (showFieldErrors(form, errors, err)) return;
    const row = { id: me.id, ...data };

    await busy(e.submitter, async () => {
      const { data: saved, error } = await db.from('facilities').upsert(row, { onConflict: 'id' }).select().single();
      if (error) { err.textContent = errText(error); err.hidden = false; return; }
      $('.fac-saved', form).textContent = `آخر تحديث: ${fmtDateTime(Date.parse(saved.updated_at))}`;
      toast('تم حفظ بيانات المنشأة ✓');
      onSaved?.(saved);
    });
  });
}

/* ============ الفروع ============ */

const pinIcon = () => window.L.divIcon({
  className: 'map-pin',
  html: '<svg viewBox="0 0 24 24" width="34" height="34"><path d="M12 22s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 15.9 12 22 12 22z" fill="var(--blue-700)" stroke="var(--on-accent)" stroke-width="1.5"/><circle cx="12" cy="10.5" r="2.6" fill="var(--on-accent)"/></svg>',
  iconSize: [34, 34],
  iconAnchor: [17, 32],
});
const mapsLink = b => `https://www.google.com/maps/search/?api=1&query=${b.lat},${b.lng}`;

// اسم الحي للبطاقة (الفروع القديمة ما فيها خانة الحي: ناخذه من نص العنوان)
function branchDistrict(b) {
  const d = (b.district || '').trim() || ((b.address || '').match(/حي\s*([^،,]+)/) || [])[1]?.trim() || '';
  return d ? (/^حي\s/.test(d) ? d : 'حي ' + d) : '';
}

// تفاصيل العنوان الوطني للعرض

// onAccounts(branch): زر «حسابات الفرع» (للحساب الرئيسي للمنشأة)
function renderBranches(container, { db, onChange, onAccounts, accountsLabel = 'حسابات الفرع' }) {
  let branches = [];

  const card = br => `
    <article class="card br-card${br.active ? '' : ' off'}" data-id="${br.id}">
      <div class="br-icon">${icon('pin')}</div>
      <div class="br-body">
        <b>${esc(br.name)}${br.active ? '' : ' <span class="chip muted">موقوف</span>'}</b>
        ${branchDistrict(br) ? `<small class="br-line">${icon('pin')}${esc(branchDistrict(br))}</small>` : '<small class="br-warn">الحي ناقص</small>'}
        ${br.manager_name ? `<small class="br-line">${icon('user')}مدير الفرع: ${esc(br.manager_name)}</small>` : '<small class="br-warn">ما تحدد مدير الفرع</small>'}
        <a href="${mapsLink(br)}" target="_blank" rel="noopener">عرض على الخريطة</a>
      </div>
      <div class="br-actions">
        ${br.active ? `<button type="button" class="icon-btn" data-br="edit" title="تعديل" aria-label="تعديل الفرع">${icon('edit')}</button>` : ''}
        ${br.active && onAccounts ? `<button type="button" class="btn btn-light btn-sm" data-br="accounts">${icon('users')}${accountsLabel}</button>` : ''}
        ${br.active
          ? `<button type="button" class="btn btn-light btn-sm br-off" data-br="off">${icon('power')}إيقاف الفرع</button>`
          : `<button type="button" class="btn btn-light btn-sm" data-br="on">${icon('power')}تفعيل</button>`}
      </div>
    </article>`;

  const draw = () => {
    const on = branches.filter(x => x.active);
    const off = branches.filter(x => !x.active);
    container.innerHTML = `
      <div class="br-head">
        <h3 class="br-title">الفروع النشطة <span class="badge">${on.length}</span></h3>
        <button type="button" class="btn btn-primary" data-br="add">${icon('plus')}إضافة فرع</button>
      </div>
      ${on.length ? `<div class="br-list">${on.map(card).join('')}</div>` : `
        <div class="card empty">
          <div class="empty-icon">${icon('pin')}</div>
          <h3>ما فيه فروع نشطة</h3>
          <p>حددوا موقع الفرع على الخريطة، وخانات العنوان تتعبى تلقائيًا. عشان يعرف المندوب وين يروح.</p>
          <button type="button" class="btn btn-primary" data-br="add">${icon('plus')}إضافة فرع</button>
        </div>`}
      ${off.length ? `
        <h3 class="br-title br-title-off">الفروع غير النشطة <span class="badge off">${off.length}</span></h3>
        <p class="muted br-off-note">الفرع الموقوف ما ينطلب منه وما يدخل عليه حساباته. تقدرون ترجعون تفعّلونه متى ما تبون.</p>
        <div class="br-list">${off.map(card).join('')}</div>` : ''}`;
  };

  const reload = async () => {
    try { branches = await loadBranches(db); } catch (e) { toast(errText(e)); }
    draw();
    onChange?.(branches);
  };

  container.addEventListener('click', async e => {
    const btn = e.target.closest('[data-br]');
    if (!btn) return;
    const br = branches.find(x => x.id === Number(btn.closest('[data-id]')?.dataset.id));
    const act = btn.dataset.br;
    if (act === 'add') openBranch(db, null, reload);
    else if (act === 'edit' && br) openBranch(db, br, reload);
    else if (act === 'accounts' && br) onAccounts?.(br);
    else if ((act === 'off' || act === 'on') && br) {
      const on = act === 'on';
      if (!on) {
        const ok = await confirmAsk('إيقاف الفرع', `إيقاف «${br.name}»؟ ما ينحذف، بس ينزل للفروع غير النشطة: ما ينطلب منه وحساباته ما تدخل، وتقدرون ترجعون تفعّلونه.`, 'إيقاف');
        if (!ok) return;
      }
      await busy(btn, async () => {
        const { error } = await db.from('branches').update({ active: on }).eq('id', br.id);
        if (error) { toast(errText(error)); return; }
        toast(on ? `تم تفعيل ${br.name} ✓` : `تم إيقاف ${br.name}`);
        await reload();
      });
    }
  });

  reload();
  return { reload };
}

// ---- العنوان من موقع الدبوس (Esri) ----
async function reverseGeocode(p) {
  const url = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode?location=${p.lng},${p.lat}&f=json&langCode=ar`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('geocode');
  const a = (await res.json()).address || {};
  return {
    district: (a.District || a.Neighborhood || '').trim(),
    street: (a.Address || a.ShortLabel || '').replace(/^\d+\s*/, '').trim(),
    postal: /^\d{5}$/.test(a.Postal || '') ? a.Postal : '',
    building: /^\d{4}$/.test(a.AddNum || '') ? a.AddNum : '',
  };
}

// ---- خريطة لاختيار الموقع: ضغطة تحط الدبوس، والدبوس يتسحب (داخل الرياض بس) ----
// mapEl: عنصر الخريطة · coordsEl: سطر يوضح الموقع · locateBtn: زر «موقعي الحالي» · onPick(latlng)
function createMapPicker(mapEl, coordsEl, locateBtn, onPick) {
  let map = null;
  let marker = null;
  const say = t => { if (coordsEl) coordsEl.textContent = t; };

  const setPin = (latlng, pan = true, user = true) => {
    if (!inRiyadh(latlng)) { toast('الموقع لازم يكون داخل الرياض'); return; }
    if (marker) marker.setLatLng(latlng);
    else {
      marker = window.L.marker(latlng, { draggable: true, icon: pinIcon() }).addTo(map);
      marker.on('dragend', () => {
        const p = marker.getLatLng();
        if (!inRiyadh(p)) { toast('الموقع لازم يكون داخل الرياض'); return; }
        setPin(p, false);
      });
    }
    if (pan) map.panTo(latlng);
    const p = marker.getLatLng();
    say(`تم تحديد الموقع (${p.lat.toFixed(5)}, ${p.lng.toFixed(5)})`);
    clearOneField({ target: mapEl });
    if (user) onPick?.(p);
  };

  const ensure = () => {
    if (map || !window.L) return Boolean(map);
    const bounds = window.L.latLngBounds(RIYADH_BOUNDS);
    map = window.L.map(mapEl, { zoomControl: true, minZoom: 10, maxBounds: bounds.pad(0.05), maxBoundsViscosity: 1 })
      .setView(RIYADH, 11);
    window.L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: 'Tiles © Esri',
    }).addTo(map);
    map.on('click', ev => setPin(ev.latlng));
    return true;
  };

  const locate = silent => {
    if (!navigator.geolocation || !map) { if (!silent) toast('المتصفح ما يدعم تحديد الموقع'); return; }
    navigator.geolocation.getCurrentPosition(
      pos => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (!inRiyadh(p)) { if (!silent) toast('موقعكم الحالي برا الرياض. حددوا موقع الفرع على الخريطة.'); return; }
        if (silent && marker) return; // المستخدم حدد الموقع بنفسه قبل لا يوصل موقعه
        map.setView([p.lat, p.lng], 17);
        setPin(p, false);
      },
      () => { if (!silent) toast('ما قدرنا نحدد موقعكم. حددوه على الخريطة بأنفسكم.'); },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };
  if (locateBtn) locateBtn.onclick = () => locate(false);

  return {
    // نعرضها بعد ما يظهر العنصر (الخريطة تحتاج مقاسها)
    show(point = null) {
      if (!ensure()) { say('تعذّر تحميل الخريطة. تأكدوا من الإنترنت وحاولوا مرة ثانية.'); return; }
      if (marker) { map.removeLayer(marker); marker = null; }
      say('ما تحدد الموقع بعد. اضغطوا على الخريطة.');
      setTimeout(() => {
        map.invalidateSize();
        if (point && inRiyadh(point)) { map.setView([point.lat, point.lng], 16); setPin(point, false, false); }
        else map.setView(RIYADH, 11);
      }, 60);
    },
    get() { return marker ? marker.getLatLng() : null; },
    locate(silent = true) { locate(silent); },
    refresh() { if (!map) return; setTimeout(() => { map.invalidateSize(); if (marker) map.setView(marker.getLatLng(), Math.max(map.getZoom(), 16)); }, 60); },
  };
}

// حقول الفرع: الاسم + الخريطة + العنوان الوطني (تتعبى من الخريطة) — نافذة الفرع وإنشاء الحساب
function branchFieldsHTML(prefix) {
  const ph = { district: 'تتعبى من الخريطة', street: 'تتعبى من الخريطة', note: 'مثال: المدخل الخلفي، بجانب الصيدلية' };
  return `
    <div class="form-grid mgr-grid">
      ${facField('branch_name', 'اسم الفرع', { req: true, max: 80, ph: 'مثال: الفرع الرئيسي', full: true })}
      ${facField('br_mgr_name', 'مدير الفرع', { req: true, max: 100, ph: 'اسم مدير الفرع' })}
      ${facField('br_mgr_phone', 'جوال مدير الفرع', { req: true, ltr: true, mode: 'tel', max: 20, ph: '05xxxxxxxx' })}
    </div>
    <div class="field mt">
      <span>الموقع على الخريطة * <span class="field-hint">اضغطوا على مكان الفرع، أو اسحبوا الدبوس. العنوان يتعبى تلقائيًا</span></span>
      <div class="map-wrap" id="${prefix}MapWrap">
        <div id="${prefix}Map" class="map" dir="ltr"></div>
        <button type="button" class="btn btn-light btn-sm map-locate" id="${prefix}Locate">${icon('pin')}موقعي الحالي</button>
      </div>
      <span class="field-hint" id="${prefix}Coords">ما تحدد الموقع بعد</span>
    </div>
    <div class="form-grid addr-grid">
      ${facField('br_city', 'المدينة', { value: 'الرياض', readonly: true })}
      ${facField('br_district', 'الحي', { req: true, max: 80, ph: ph.district })}
      ${facField('br_street', 'الشارع', { req: true, max: 120, ph: ph.street })}
      ${facField('br_building', 'رقم المبنى', { req: true, ltr: true, mode: 'numeric', max: 4, hint: '4 أرقام', ph: '0000' })}
      ${facField('br_postal', 'الرمز البريدي', { req: true, ltr: true, mode: 'numeric', max: 5, hint: '5 أرقام', ph: '00000' })}
      ${facField('br_additional', 'الرقم الإضافي', { ltr: true, mode: 'numeric', max: 4, hint: 'اختياري، 4 أرقام', ph: '0000' })}
      ${facField('br_note', 'وصف إضافي', { full: true, max: 200, hint: 'اختياري', ph: ph.note })}
    </div>`;
}

// ربط الخريطة بخانات العنوان: لما يتحدد الموقع تتعبى الخانات اللي ما كتب فيها المستخدم بنفسه
function bindAddressAutofill(form, coordsEl) {
  const auto = ['br_district', 'br_street', 'br_postal', 'br_building'];
  auto.forEach(n => form.elements[n].addEventListener('input', () => { form.elements[n].dataset.typed = '1'; }));
  return async p => {
    const before = coordsEl?.textContent;
    if (coordsEl) coordsEl.textContent = `${before} · جاري تعبئة العنوان…`;
    try {
      const a = await reverseGeocode(p);
      const put = (n, v) => {
        const el = form.elements[n];
        if (v && (!el.value || !el.dataset.typed)) {
          el.value = v;
          clearOneField({ target: el });
        }
      };
      put('br_district', a.district);
      put('br_street', a.street);
      put('br_postal', a.postal);
      put('br_building', a.building);
      if (coordsEl) coordsEl.textContent = `${before} · تعبّت خانات العنوان، راجعوها وكمّلوا الناقص`;
    } catch {
      if (coordsEl) coordsEl.textContent = `${before} · ما قدرنا نجيب العنوان، اكتبوه بأنفسكم`;
    }
  };
}

function fillBranchFields(form, b) {
  const f = form.elements;
  f.branch_name.value = b.name || '';
  f.br_mgr_name.value = b.manager_name || '';
  f.br_mgr_phone.value = b.manager_phone || '';
  f.br_district.value = b.district || '';
  f.br_street.value = b.street || '';
  f.br_building.value = b.building_no || '';
  f.br_postal.value = b.postal_code || '';
  f.br_additional.value = b.additional_no || '';
  f.br_note.value = b.address_note || (b.district ? '' : b.address || '');
  ['br_district', 'br_street', 'br_postal', 'br_building'].forEach(n => { f[n].dataset.typed = f[n].value ? '1' : ''; });
}

// يقرا الفرع ويتحقق من كل خانة → { row, errors }
function readBranchFields(form, picker, mapWrap) {
  const f = form.elements;
  const val = n => f[n].value.trim();
  const dig = n => normDigits(val(n)).replace(/\s+/g, '');
  const p = picker.get();
  const row = {
    name: val('branch_name'),
    manager_name: val('br_mgr_name'),
    manager_phone: dig('br_mgr_phone'),
    city: 'الرياض',
    district: val('br_district'),
    street: val('br_street'),
    building_no: dig('br_building'),
    postal_code: dig('br_postal'),
    additional_no: dig('br_additional') || null,
    address_note: val('br_note') || null,
  };
  const errors = [];
  const need = (name, ok, msg) => { if (!ok) errors.push({ name, msg }); };
  need('branch_name', row.name, 'اكتبوا اسم الفرع');
  need('br_mgr_name', row.manager_name, 'اكتبوا اسم مدير الفرع');
  need('br_mgr_phone', phoneOk(row.manager_phone), row.manager_phone ? 'رقم الجوال مثل 05xxxxxxxx' : 'اكتبوا جوال مدير الفرع');
  if (!p) errors.push({ el: mapWrap, msg: 'حددوا موقع الفرع على الخريطة' });
  need('br_district', row.district, 'اكتبوا الحي');
  need('br_street', row.street, 'اكتبوا الشارع');
  need('br_building', /^\d{4}$/.test(row.building_no), row.building_no ? 'رقم المبنى 4 أرقام' : 'اكتبوا رقم المبنى');
  need('br_postal', /^\d{5}$/.test(row.postal_code), row.postal_code ? 'الرمز البريدي 5 أرقام' : 'اكتبوا الرمز البريدي');
  need('br_additional', !row.additional_no || /^\d{4}$/.test(row.additional_no), 'الرقم الإضافي 4 أرقام');
  if (p) { row.lat = p.lat; row.lng = p.lng; }
  const dist = /^حي\s/.test(row.district) ? row.district : `حي ${row.district}`;
  row.address = `${row.street}، ${dist}، ${row.city} ${row.postal_code}`.trim()
    + (row.building_no ? ` · مبنى ${row.building_no}` : '')
    + (row.address_note ? ` — ${row.address_note}` : '');
  return { row, errors };
}

// ---- نافذة الفرع ----
let brPicker = null;
let brAutofill = null;

function ensureBranchDialog() {
  if ($('#dlgBranch')) return;
  document.body.insertAdjacentHTML('beforeend', `
    <dialog id="dlgBranch" class="dialog dialog-lg">
      <form id="formBranch" method="dialog" novalidate>
        <header class="dlg-head">
          <h2 id="brTitle">إضافة فرع</h2>
          <p>حددوا موقع الفرع على الخريطة، وخانات العنوان تتعبى تلقائيًا. راجعوها وكمّلوا الناقص.</p>
        </header>
        ${branchFieldsHTML('br')}
        <p class="form-error" id="brError" hidden></p>
        <footer class="dlg-foot">
          <button type="button" class="btn btn-light" data-close>إلغاء</button>
          <button type="submit" class="btn btn-primary">حفظ الفرع</button>
        </footer>
      </form>
    </dialog>`);
  brAutofill = bindAddressAutofill($('#formBranch'), $('#brCoords'));
  brPicker = createMapPicker($('#brMap'), $('#brCoords'), $('#brLocate'), p => brAutofill(p));
}

function openBranch(db, b, onSaved) {
  ensureBranchDialog();
  const dlg = $('#dlgBranch');
  const form = $('#formBranch');
  form.reset();
  clearFieldErrors(form);
  form.elements.br_city.value = 'الرياض';
  ['br_district', 'br_street', 'br_postal', 'br_building'].forEach(n => { form.elements[n].dataset.typed = ''; });
  $('#brTitle').textContent = b ? `تعديل ${b.name}` : 'إضافة فرع';
  $('#brError').hidden = true;
  if (b) fillBranchFields(form, b);
  dlg.showModal();
  brPicker.show(b ? { lat: b.lat, lng: b.lng } : null);

  form.onsubmit = async e => {
    e.preventDefault();
    const err = $('#brError');
    const { row, errors } = readBranchFields(form, brPicker, $('#brMapWrap'));
    if (showFieldErrors(form, errors, err)) return;
    await busy(e.submitter, async () => {
      const q = b ? db.from('branches').update(row).eq('id', b.id) : db.from('branches').insert(row);
      const { error: e2 } = await q;
      if (e2) { err.textContent = errText(e2); err.hidden = false; return; }
      dlg.close();
      toast(b ? 'تم حفظ الفرع ✓' : `تمت إضافة ${row.name} ✓`);
      onSaved?.();
    });
  };
}

/* ============ إنشاء حساب (المنشأة أو المغسلة تسجّل بنفسها) ============ */

function openSignupPage({ db, kind }) {
  const laundry = kind === 'laundry';
  const types = laundry ? null : HOTEL_TYPES;
  document.body.classList.add('locked');
  const page = document.createElement('div');
  page.className = 'signup-page';
  page.innerHTML = `
    <div class="signup-inner">
      <header class="signup-head">
        <img class="auth-brand" src="../shared/brand/logo-blue.png" alt="لندريا LUNDRIA" width="720" height="190">
        <div>
          <h1>${laundry ? 'إنشاء حساب مغسلة في لندريا' : 'إنشاء حساب منشأة في لندريا'}</h1>
          <p>${laundry ? 'عبّوا بيانات المغسلة كاملة، وأول فرع، وبيانات الدخول. الطلبات توصلكم من المنشآت القريبة من فروعكم.' : 'عبّوا بيانات منشأتكم كاملة، وأول فرع، وبيانات الدخول. بعدها تقدرون تطلبون على طول.'}</p>
        </div>
      </header>
      <form id="formSignup" novalidate>
        ${facilitySectionsHTML(types)}
        <section class="card fac-card">
          <header class="card-head"><div><h3>3. الفرع</h3><p>${laundry ? 'الطلبات تروح لأقرب فرع مغسلة لموقع المنشأة. تقدرون تضيفون فروع ثانية بعدين.' : 'المندوب يستلم الغسيل من هذا الفرع. تقدرون تضيفون فروع ثانية بعدين.'}</p></div></header>
          <div class="card-body">${branchFieldsHTML('su')}</div>
        </section>
        <section class="card fac-card">
          <header class="card-head"><div><h3>4. بيانات الدخول</h3><p>تدخلون فيها كل مرة.</p></div></header>
          <div class="card-body">
            <div class="form-grid">
              ${facField('username', 'اسم المستخدم', { req: true, ltr: true, max: 32, hint: 'إنجليزي صغير وأرقام', ph: laundry ? 'laundry-name' : 'hotel-name', auto: 'username' })}
              <span></span>
              ${facField('password', 'كلمة المرور', { req: true, type: 'password', ltr: true, max: 72, hint: '8 أحرف على الأقل', auto: 'new-password' })}
              ${facField('password2', 'تأكيد كلمة المرور', { req: true, type: 'password', ltr: true, max: 72, auto: 'new-password' })}
            </div>
          </div>
        </section>
        <p class="form-error" id="suError" hidden></p>
        <div class="fac-actions">
          <button type="button" class="link-btn" id="suBack">عندكم حساب؟ تسجيل الدخول</button>
          <button type="submit" class="btn btn-primary btn-lg">${icon('check')}إنشاء الحساب</button>
        </div>
      </form>
    </div>`;
  document.body.append(page);
  document.body.classList.remove('booting');
  const form = $('#formSignup', page);
  bindOtherType(form);
  const autofill = bindAddressAutofill(form, $('#suCoords', page));
  const picker = createMapPicker($('#suMap', page), $('#suCoords', page), $('#suLocate', page), p => autofill(p));
  picker.show();
  // نرجع لصفحة الدخول (ونشيل ?signup لو جا من رابط التسجيل)
  $('#suBack', page).onclick = () => { if (location.search) location.href = location.pathname; else location.reload(); };

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('#suError', page);
    const fac = readFacilityForm(form, types);
    const br = readBranchFields(form, picker, $('#suMapWrap', page));
    const username = form.elements.username.value.trim().toLowerCase();
    const password = form.elements.password.value;
    const errors = [...fac.errors, ...br.errors];
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) errors.push({ name: 'username', msg: username ? 'حروف إنجليزية صغيرة وأرقام، من 3 إلى 32' : 'اكتبوا اسم المستخدم' });
    if (password.length < 8) errors.push({ name: 'password', msg: password ? 'كلمة المرور 8 أحرف على الأقل' : 'اكتبوا كلمة المرور' });
    else if (password !== form.elements.password2.value) errors.push({ name: 'password2', msg: 'كلمتين المرور مو متطابقة' });
    if (showFieldErrors(form, errors, err)) return;

    await busy(e.submitter, async () => {
      try {
        const { data, error } = await db.functions.invoke('manage-users', {
          body: { action: 'signup', kind, username, password, facility: fac.row, branch: br.row },
        });
        if (error) {
          let code = '';
          try { code = (await error.context.json()).error; } catch { /* لا شيء */ }
          throw new Error(code || error.message);
        }
        if (!data?.profile) throw new Error('SERVER_ERROR');
        const { error: e2 } = await db.auth.signInWithPassword({ email: `${username}@${EMAIL_DOMAIN}`, password });
        if (e2) throw e2;
        toast('تم إنشاء الحساب ✓');
        const home = laundry ? '#orders' : '#home';
        if (location.search) location.href = location.pathname + home;
        else { location.hash = home; location.reload(); }
      } catch (ex) {
        const code = errCode(ex);
        if (code === 'USERNAME_TAKEN') showFieldErrors(form, [{ name: 'username', msg: ERRORS.USERNAME_TAKEN }], err);
        else { err.textContent = errText(ex); err.hidden = false; err.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      }
    });
  });
}
