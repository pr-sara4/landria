'use strict';
/* =====================================================
   لاندريا — بيانات المنشأة والفروع (مشترك بين صفحة المغسلة وبوابة الفنادق)
   كل حساب يعبّي بيانات منشأته وفروعه بنفسه، وما أحد يشوف بيانات الثاني.
   الخريطة: Leaflet + خرائط OpenStreetMap (بدون مفتاح، وأسماء الشوارع بالعربي)
   ===================================================== */

const FACILITY_TYPES = {
  hotel: 'فندق',
  furnished_apartments: 'شقق مفروشة',
  restaurant: 'مطعم',
  laundry: 'مغسلة',
};
const RIYADH = [24.7136, 46.6753];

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
  return need.every(k => f[k] && String(f[k]).trim());
}

/* ============ نموذج بيانات المنشأة ============ */

// types: أنواع المنشأة المسموحة (للفندق)، أو null للمغسلة (النوع ثابت: مغسلة)
function renderFacilityForm(container, { db, me, types, onSaved }) {
  const field = (name, label, opts = {}) => `
    <label class="field${opts.full ? ' full' : ''}">
      <span>${label}${opts.req ? ' *' : ''}${opts.hint ? ` <span class="field-hint">${opts.hint}</span>` : ''}</span>
      <input name="${name}" class="input" ${opts.ltr ? 'dir="ltr"' : ''} ${opts.mode ? `inputmode="${opts.mode}"` : ''}
             maxlength="${opts.max || 100}" autocomplete="off" ${opts.ph ? `placeholder="${opts.ph}"` : ''}>
    </label>`;
  const person = (prefix, title, withJob) => `
    <fieldset class="fs">
      <legend>${title}</legend>
      <div class="form-grid">
        ${field(`${prefix}_name`, 'الاسم', { req: true })}
        ${withJob ? field('contact_title', 'المسمى الوظيفي', { req: true, ph: 'مثال: مدير العمليات' }) : ''}
        ${field(`${prefix}_phone`, 'رقم الجوال', { req: true, ltr: true, mode: 'tel', max: 20, ph: '05xxxxxxxx' })}
        ${field(`${prefix}_email`, 'الإيميل', { req: true, ltr: true, mode: 'email', max: 150, ph: 'name@company.com' })}
      </div>
    </fieldset>`;

  container.innerHTML = `
    <form class="facility-form" novalidate>
      <section class="card fac-card">
        <header class="card-head"><div><h3>1. بيانات المنشأة</h3><p>كما هي في السجل التجاري.</p></div></header>
        <div class="card-body">
          <div class="form-grid">
            ${types ? `
              <label class="field full">
                <span>نوع المنشأة *</span>
                <div class="seg seg-wrap" role="radiogroup" aria-label="نوع المنشأة">
                  ${types.map(t => `<label class="seg-opt"><input type="radio" name="facility_type" value="${t}"><span>${FACILITY_TYPES[t]}</span></label>`).join('')}
                </div>
              </label>` : ''}
            ${field('brand_name', 'اسم العلامة التجارية', { req: true, max: 120 })}
            ${field('cr_name', 'اسم السجل التجاري', { req: true, max: 150 })}
            ${field('cr_number', 'رقم السجل التجاري', { req: true, ltr: true, mode: 'numeric', max: 10, hint: '10 أرقام' })}
            ${field('vat_number', 'الرقم الضريبي', { req: true, ltr: true, mode: 'numeric', max: 15, hint: '15 رقم' })}
          </div>
        </div>
      </section>
      <section class="card fac-card">
        <header class="card-head"><div><h3>2. بيانات التواصل</h3><p>المدير المفوض والشخص المسؤول عن الطلبات.</p></div></header>
        <div class="card-body">
          ${person('manager', 'المدير المفوض', false)}
          ${person('contact', 'الشخص المسؤول', true)}
        </div>
      </section>
      <p class="form-error" hidden></p>
      <div class="fac-actions">
        <span class="muted fac-saved"></span>
        <button type="submit" class="btn btn-primary btn-lg">${icon('check')}حفظ البيانات</button>
      </div>
    </form>`;

  const form = $('form', container);
  const err = $('.form-error', form);
  const f = form.elements;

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
    if (data.updated_at) $('.fac-saved', form).textContent = `آخر تحديث: ${fmtDateTime(Date.parse(data.updated_at))}`;
  }).catch(e => toast(errText(e)));

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const val = k => (f[k] ? f[k].value.trim() : '');
    const digits = k => normDigits(val(k)).replace(/\s+/g, '');
    const row = {
      id: me.id,
      facility_type: types ? (form.querySelector('input[name="facility_type"]:checked')?.value || '') : 'laundry',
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
    const bad = msg => { err.textContent = msg; err.hidden = false; err.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
    if (types && !row.facility_type) return bad('اختر نوع المنشأة.');
    if (!row.brand_name || !row.cr_name) return bad('اكتب اسم العلامة التجارية واسم السجل التجاري.');
    if (!/^\d{10}$/.test(row.cr_number)) return bad('رقم السجل التجاري لازم يكون 10 أرقام.');
    if (!/^3\d{13}3$/.test(row.vat_number)) return bad('الرقم الضريبي 15 رقم، يبدأ وينتهي بـ 3.');
    if (!row.manager_name || !row.contact_name || !row.contact_title) return bad('اكتب اسم المدير المفوض، واسم الشخص المسؤول ومسماه الوظيفي.');
    const phoneOk = p => /^(05\d{8}|\+?9665\d{8})$/.test(p);
    if (!phoneOk(row.manager_phone) || !phoneOk(row.contact_phone)) return bad('رقم الجوال لازم يكون مثل 05xxxxxxxx.');
    const mailOk = m => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m);
    if (!mailOk(row.manager_email) || !mailOk(row.contact_email)) return bad('اكتب إيميل صحيح للمدير المفوض وللشخص المسؤول.');
    for (const k of Object.keys(row)) if (row[k] === '') row[k] = null;
    err.hidden = true;

    await busy(e.submitter, async () => {
      const { data, error } = await db.from('facilities').upsert(row, { onConflict: 'id' }).select().single();
      if (error) { bad(errText(error)); return; }
      $('.fac-saved', form).textContent = `آخر تحديث: ${fmtDateTime(Date.parse(data.updated_at))}`;
      toast('تم حفظ بيانات المنشأة ✓');
      onSaved?.(data);
    });
  });
}

/* ============ الفروع ============ */

const pinIcon = () => window.L.divIcon({
  className: 'map-pin',
  html: '<svg viewBox="0 0 24 24" width="34" height="34"><path d="M12 22s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 15.9 12 22 12 22z" fill="#1d4ed8" stroke="#fff" stroke-width="1.5"/><circle cx="12" cy="10.5" r="2.6" fill="#fff"/></svg>',
  iconSize: [34, 34],
  iconAnchor: [17, 32],
});
const mapsLink = b => `https://www.google.com/maps/search/?api=1&query=${b.lat},${b.lng}`;

function renderBranches(container, { db, onChange }) {
  let branches = [];

  const draw = () => {
    container.innerHTML = `
      <div class="br-head">
        <p class="muted">${branches.length ? `عدد الفروع: ${branches.length}` : 'ما فيه فروع بعد.'}</p>
        <button type="button" class="btn btn-primary" data-br="add">${icon('plus')}إضافة فرع</button>
      </div>
      ${branches.length ? `<div class="br-list">${branches.map(b => `
        <article class="card br-card" data-id="${b.id}">
          <div class="br-icon">${icon('pin')}</div>
          <div class="br-body">
            <b>${esc(b.name)}</b>
            <span>${esc(b.address)}</span>
            <a href="${mapsLink(b)}" target="_blank" rel="noopener">عرض على الخريطة</a>
          </div>
          <div class="cell-actions">
            <button type="button" class="icon-btn" data-br="edit" title="تعديل" aria-label="تعديل الفرع">${icon('edit')}</button>
            <button type="button" class="icon-btn" data-br="delete" title="حذف الفرع" aria-label="حذف الفرع">${icon('trash')}</button>
          </div>
        </article>`).join('')}</div>` : `
        <div class="card empty">
          <div class="empty-icon">${icon('pin')}</div>
          <h3>أضف أول فرع</h3>
          <p>حدد موقع الفرع على الخريطة واكتب الشارع والحي، عشان يعرف المندوب وين يروح.</p>
          <button type="button" class="btn btn-primary" data-br="add">${icon('plus')}إضافة فرع</button>
        </div>`}`;
  };

  const reload = async () => {
    try { branches = await loadBranches(db); } catch (e) { toast(errText(e)); }
    draw();
    onChange?.(branches);
  };

  container.addEventListener('click', async e => {
    const btn = e.target.closest('[data-br]');
    if (!btn) return;
    const b = branches.find(x => x.id === Number(btn.closest('[data-id]')?.dataset.id));
    if (btn.dataset.br === 'add') openBranch(db, null, reload);
    else if (btn.dataset.br === 'edit' && b) openBranch(db, b, reload);
    else if (btn.dataset.br === 'delete' && b) {
      const ok = await confirmAsk('حذف الفرع', `حذف «${b.name}»؟ الطلبات القديمة من هذا الفرع تبقى زي ما هي.`, 'حذف');
      if (!ok) return;
      const { error } = await db.from('branches').delete().eq('id', b.id);
      if (error) { toast(errText(error)); return; }
      toast(`تم حذف ${b.name}`);
      reload();
    }
  });

  reload();
  return { reload };
}

// ---- نافذة الفرع: الاسم + الخريطة + الشارع والحي ----
let brMap = null;
let brMarker = null;

function ensureBranchDialog() {
  if ($('#dlgBranch')) return;
  document.body.insertAdjacentHTML('beforeend', `
    <dialog id="dlgBranch" class="dialog dialog-lg">
      <form id="formBranch" method="dialog" novalidate>
        <header class="dlg-head">
          <h2 id="brTitle">إضافة فرع</h2>
          <p>اضغط على الخريطة لتحديد موقع الفرع، أو اسحب الدبوس.</p>
        </header>
        <label class="field mt">
          <span>اسم الفرع *</span>
          <input name="name" class="input" maxlength="80" autocomplete="off" placeholder="مثال: الفرع الرئيسي">
        </label>
        <div class="field mt">
          <span>الموقع على الخريطة *</span>
          <div class="map-wrap">
            <div id="brMap" class="map" dir="ltr"></div>
            <button type="button" class="btn btn-light btn-sm map-locate" id="brLocate">${icon('pin')}موقعي الحالي</button>
          </div>
          <span class="field-hint" id="brCoords">ما تحدد الموقع بعد</span>
        </div>
        <label class="field mt">
          <span>العنوان: الشارع والحي *</span>
          <textarea name="address" class="input" rows="2" maxlength="300" placeholder="مثال: طريق الملك فهد، حي العليا، الرياض — المدخل الخلفي"></textarea>
        </label>
        <p class="form-error" id="brError" hidden></p>
        <footer class="dlg-foot">
          <button type="button" class="btn btn-light" data-close>إلغاء</button>
          <button type="submit" class="btn btn-primary">حفظ الفرع</button>
        </footer>
      </form>
    </dialog>`);
}

function setPin(latlng, pan = true) {
  if (brMarker) brMarker.setLatLng(latlng);
  else {
    brMarker = window.L.marker(latlng, { draggable: true, icon: pinIcon() }).addTo(brMap);
    brMarker.on('dragend', () => setPin(brMarker.getLatLng(), false));
  }
  if (pan) brMap.panTo(latlng);
  const p = brMarker.getLatLng();
  $('#brCoords').textContent = `تم تحديد الموقع (${p.lat.toFixed(5)}, ${p.lng.toFixed(5)})`;
}

function openBranch(db, b, onSaved) {
  ensureBranchDialog();
  const dlg = $('#dlgBranch');
  const form = $('#formBranch');
  const f = form.elements;
  form.reset();
  $('#brTitle').textContent = b ? `تعديل ${b.name}` : 'إضافة فرع';
  $('#brError').hidden = true;
  if (b) { f.name.value = b.name; f.address.value = b.address; }
  dlg.showModal();

  if (!window.L) {
    $('#brCoords').textContent = 'تعذّر تحميل الخريطة. تأكد من الإنترنت وحاول مرة ثانية.';
  } else {
    if (!brMap) {
      brMap = window.L.map('brMap', { zoomControl: true }).setView(RIYADH, 11);
      window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap',
      }).addTo(brMap);
      brMap.on('click', ev => setPin(ev.latlng));
    }
    if (brMarker) { brMarker.remove(); brMarker = null; }
    $('#brCoords').textContent = 'ما تحدد الموقع بعد';
    setTimeout(() => {
      brMap.invalidateSize();
      if (b) { brMap.setView([b.lat, b.lng], 16); setPin({ lat: b.lat, lng: b.lng }, false); }
      else brMap.setView(RIYADH, 11);
    }, 60);
  }

  $('#brLocate').onclick = () => {
    if (!navigator.geolocation || !brMap) { toast('المتصفح ما يدعم تحديد الموقع'); return; }
    navigator.geolocation.getCurrentPosition(
      pos => { brMap.setView([pos.coords.latitude, pos.coords.longitude], 17); setPin({ lat: pos.coords.latitude, lng: pos.coords.longitude }, false); },
      () => toast('ما قدرنا نحدد موقعك. حدده على الخريطة بنفسك.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  form.onsubmit = async e => {
    e.preventDefault();
    const err = $('#brError');
    const show = m => { err.textContent = m; err.hidden = false; };
    const name = f.name.value.trim();
    const address = f.address.value.trim();
    if (!name) return show('اكتب اسم الفرع.');
    if (!brMarker) return show('حدد موقع الفرع على الخريطة.');
    if (address.length < 3) return show('اكتب الشارع والحي.');
    const { lat, lng } = brMarker.getLatLng();
    const row = { name, address, lat, lng };
    await busy(e.submitter, async () => {
      const q = b ? db.from('branches').update(row).eq('id', b.id) : db.from('branches').insert(row);
      const { error } = await q;
      if (error) { show(errText(error)); return; }
      dlg.close();
      toast(b ? 'تم حفظ الفرع ✓' : `تمت إضافة ${name} ✓`);
      onSaved?.();
    });
  };
}
