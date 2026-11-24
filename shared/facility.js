'use strict';
/* =====================================================
   لاندريا — بيانات المنشأة والفروع (مشترك بين صفحة المغسلة وبوابة المنشآت)
   كل حساب يعبّي بيانات منشأته وفروعه بنفسه، وما أحد يشوف بيانات الثاني.
   الخريطة: Leaflet + خرائط OpenStreetMap (بدون مفتاح، وأسماء الشوارع بالعربي)
   ===================================================== */

const FACILITY_TYPES = {
  hotel: 'فندق',
  furnished_apartments: 'شقق مفروشة',
  restaurant: 'مطعم',
  laundry: 'مغسلة',
};
const HOTEL_TYPES = ['hotel', 'furnished_apartments', 'restaurant'];
const typeLabel = t => FACILITY_TYPES[t] || 'منشأة';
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

const facField = (name, label, opts = {}) => `
  <label class="field${opts.full ? ' full' : ''}">
    <span>${label}${opts.req ? ' *' : ''}${opts.hint ? ` <span class="field-hint">${opts.hint}</span>` : ''}</span>
    <input name="${name}" class="input" ${opts.type ? `type="${opts.type}"` : ''} ${opts.ltr ? 'dir="ltr"' : ''} ${opts.mode ? `inputmode="${opts.mode}"` : ''}
           maxlength="${opts.max || 100}" autocomplete="${opts.auto || 'off'}" ${opts.ph ? `placeholder="${opts.ph}"` : ''}>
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
            <label class="field full">
              <span>نوع المنشأة *</span>
              <div class="seg seg-wrap" role="radiogroup" aria-label="نوع المنشأة">
                ${types.map(t => `<label class="seg-opt"><input type="radio" name="facility_type" value="${t}"><span>${FACILITY_TYPES[t]}</span></label>`).join('')}
              </div>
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

// يقرا بيانات المنشأة من النموذج ويتحقق منها → { row } أو { error }
function readFacilityForm(form, types) {
  const f = form.elements;
  const val = k => (f[k] ? f[k].value.trim() : '');
  const digits = k => normDigits(val(k)).replace(/\s+/g, '');
  const row = {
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
  const phoneOk = p => /^(05\d{8}|\+?9665\d{8})$/.test(p);
  const mailOk = m => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m);
  if (types && !row.facility_type) return { error: 'اختر نوع المنشأة.' };
  if (!row.brand_name || !row.cr_name) return { error: 'اكتب اسم العلامة التجارية واسم السجل التجاري.' };
  if (!/^\d{10}$/.test(row.cr_number)) return { error: 'رقم السجل التجاري لازم يكون 10 أرقام.' };
  if (!/^3\d{13}3$/.test(row.vat_number)) return { error: 'الرقم الضريبي 15 رقم، يبدأ وينتهي بـ 3.' };
  if (!row.manager_name || !row.contact_name || !row.contact_title) return { error: 'اكتب اسم المدير المفوض، واسم الشخص المسؤول ومسماه الوظيفي.' };
  if (!phoneOk(row.manager_phone) || !phoneOk(row.contact_phone)) return { error: 'رقم الجوال لازم يكون مثل 05xxxxxxxx.' };
  if (!mailOk(row.manager_email) || !mailOk(row.contact_email)) return { error: 'اكتب إيميل صحيح للمدير المفوض وللشخص المسؤول.' };
  return { row };
}

// types: أنواع المنشأة المسموحة (للفندق)، أو null للمغسلة (النوع ثابت: مغسلة)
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
    const bad = msg => { err.textContent = msg; err.hidden = false; err.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
    const { row: data, error } = readFacilityForm(form, types);
    if (error) return bad(error);
    const row = { id: me.id, ...data };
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

// ---- خريطة لاختيار الموقع: ضغطة تحط الدبوس، والدبوس يتسحب ----
// mapEl: عنصر الخريطة · coordsEl: سطر يوضح الموقع · locateBtn: زر «موقعي الحالي»
function createMapPicker(mapEl, coordsEl, locateBtn) {
  let map = null;
  let marker = null;
  const say = t => { if (coordsEl) coordsEl.textContent = t; };

  const setPin = (latlng, pan = true) => {
    if (marker) marker.setLatLng(latlng);
    else {
      marker = window.L.marker(latlng, { draggable: true, icon: pinIcon() }).addTo(map);
      marker.on('dragend', () => setPin(marker.getLatLng(), false));
    }
    if (pan) map.panTo(latlng);
    const p = marker.getLatLng();
    say(`تم تحديد الموقع (${p.lat.toFixed(5)}, ${p.lng.toFixed(5)})`);
  };

  const ensure = () => {
    if (map || !window.L) return Boolean(map);
    map = window.L.map(mapEl, { zoomControl: true }).setView(RIYADH, 11);
    window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap',
    }).addTo(map);
    map.on('click', ev => setPin(ev.latlng));
    return true;
  };

  if (locateBtn) {
    locateBtn.onclick = () => {
      if (!navigator.geolocation || !map) { toast('المتصفح ما يدعم تحديد الموقع'); return; }
      navigator.geolocation.getCurrentPosition(
        pos => { map.setView([pos.coords.latitude, pos.coords.longitude], 17); setPin({ lat: pos.coords.latitude, lng: pos.coords.longitude }, false); },
        () => toast('ما قدرنا نحدد موقعك. حدده على الخريطة بنفسك.'),
        { enableHighAccuracy: true, timeout: 10000 },
      );
    };
  }

  return {
    // نعرضها بعد ما يظهر العنصر (الخريطة تحتاج مقاسها)
    show(point = null) {
      if (!ensure()) { say('تعذّر تحميل الخريطة. تأكد من الإنترنت وحاول مرة ثانية.'); return; }
      if (marker) { marker.remove(); marker = null; }
      say('ما تحدد الموقع بعد');
      setTimeout(() => {
        map.invalidateSize();
        if (point) { map.setView([point.lat, point.lng], 16); setPin(point, false); }
        else map.setView(RIYADH, 11);
      }, 60);
    },
    refresh() { if (map) setTimeout(() => map.invalidateSize(), 60); },
    get() { return marker ? marker.getLatLng() : null; },
  };
}

// حقول الفرع (الاسم + الخريطة + الشارع والحي) — تستخدمها نافذة الفرع وإنشاء الحساب
function branchFieldsHTML(prefix) {
  return `
    <label class="field mt">
      <span>اسم الفرع *</span>
      <input name="branch_name" class="input" maxlength="80" autocomplete="off" placeholder="مثال: الفرع الرئيسي">
    </label>
    <div class="field mt">
      <span>الموقع على الخريطة * <span class="field-hint">اضغط على الخريطة لتحديد موقع الفرع، أو اسحب الدبوس</span></span>
      <div class="map-wrap">
        <div id="${prefix}Map" class="map" dir="ltr"></div>
        <button type="button" class="btn btn-light btn-sm map-locate" id="${prefix}Locate">${icon('pin')}موقعي الحالي</button>
      </div>
      <span class="field-hint" id="${prefix}Coords">ما تحدد الموقع بعد</span>
    </div>
    <label class="field mt">
      <span>العنوان: الشارع والحي *</span>
      <textarea name="branch_address" class="input" rows="2" maxlength="300" placeholder="مثال: طريق الملك فهد، حي العليا، الرياض — المدخل الخلفي"></textarea>
    </label>`;
}

// يقرا الفرع ويتحقق منه → { row } أو { error }
function readBranchFields(form, picker) {
  const name = form.elements.branch_name.value.trim();
  const address = form.elements.branch_address.value.trim();
  const p = picker.get();
  if (!name) return { error: 'اكتب اسم الفرع.' };
  if (!p) return { error: 'حدد موقع الفرع على الخريطة.' };
  if (address.length < 3) return { error: 'اكتب الشارع والحي.' };
  return { row: { name, address, lat: p.lat, lng: p.lng } };
}

// ---- نافذة الفرع ----
let brPicker = null;

function ensureBranchDialog() {
  if ($('#dlgBranch')) return;
  document.body.insertAdjacentHTML('beforeend', `
    <dialog id="dlgBranch" class="dialog dialog-lg">
      <form id="formBranch" method="dialog" novalidate>
        <header class="dlg-head">
          <h2 id="brTitle">إضافة فرع</h2>
          <p>حدد موقع الفرع على الخريطة واكتب الشارع والحي.</p>
        </header>
        ${branchFieldsHTML('br')}
        <p class="form-error" id="brError" hidden></p>
        <footer class="dlg-foot">
          <button type="button" class="btn btn-light" data-close>إلغاء</button>
          <button type="submit" class="btn btn-primary">حفظ الفرع</button>
        </footer>
      </form>
    </dialog>`);
  brPicker = createMapPicker($('#brMap'), $('#brCoords'), $('#brLocate'));
}

function openBranch(db, b, onSaved) {
  ensureBranchDialog();
  const dlg = $('#dlgBranch');
  const form = $('#formBranch');
  const f = form.elements;
  form.reset();
  $('#brTitle').textContent = b ? `تعديل ${b.name}` : 'إضافة فرع';
  $('#brError').hidden = true;
  if (b) { f.branch_name.value = b.name; f.branch_address.value = b.address; }
  dlg.showModal();
  brPicker.show(b ? { lat: b.lat, lng: b.lng } : null);

  form.onsubmit = async e => {
    e.preventDefault();
    const err = $('#brError');
    const { row, error } = readBranchFields(form, brPicker);
    if (error) { err.textContent = error; err.hidden = false; return; }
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
        <div class="auth-logo">${icon('washer')}</div>
        <div>
          <h1>${laundry ? 'إنشاء حساب مغسلة في لاندريا' : 'إنشاء حساب منشأة في لاندريا'}</h1>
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
  const picker = createMapPicker($('#suMap', page), $('#suCoords', page), $('#suLocate', page));
  picker.show();
  $('#suBack', page).onclick = () => location.reload();

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('#suError', page);
    const bad = m => { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
    const fac = readFacilityForm(form, types);
    if (fac.error) return bad(fac.error);
    const br = readBranchFields(form, picker);
    if (br.error) return bad(br.error);
    const username = form.elements.username.value.trim().toLowerCase();
    const password = form.elements.password.value;
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) return bad(ERRORS.BAD_USERNAME);
    if (password.length < 8) return bad(ERRORS.BAD_PASSWORD);
    if (password !== form.elements.password2.value) return bad('كلمتين المرور مو متطابقة.');
    err.hidden = true;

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
        location.hash = laundry ? '#orders' : '#home';
        location.reload();
      } catch (ex) {
        bad(errText(ex));
      }
    });
  });
}
