'use strict';
/* نموذج تسجيل منشأة (جديد / تعديل) وصفحته */
let ldAutofill = null;

function buildLeadForm(host) {
  host.innerHTML = `
      <form id="formLead" class="lead-page" novalidate>
        <div class="lead-layout lead-wizard">
          <aside class="ld-side">
            <nav class="ld-steps" id="ldSteps" aria-label="خطوات التسجيل"></nav>
            <div class="ld-info">${icon('bulb')}<p>تقدرون تحفظون المنشأة كمسودة وترجعون تكمّلونها لاحقًا من «جميع المنشآت».</p></div>
          </aside>
          <div class="lead-main">
          <div class="auto-banner" id="ldAutoBanner" hidden></div>
          <div class="fill-bar" id="ldFillBar">${icon('upload')}
            <span class="fill-text"><b>بيانات المنشأة عندكم جاهزة؟</b> الصقوا النص ونعبّي الخانات قدامكم. اللي ما لقيناه يبقى فاضي تكمّلونه أو تحفظونه مسودة.</span>
            <span class="fill-acts">
              <button type="button" class="btn btn-light btn-sm" id="ldPasteBtn">${icon('clipboard')}لصق نص</button>
            </span>
            <div class="paste-box" id="ldPasteBox" hidden>
              <textarea class="input" id="ldPasteText" rows="6" placeholder="الصقوا هنا بيانات المنشأة، مثلًا:
فندق الواحة
رقم السجل التجاري: 1010123456
الرقم الضريبي: 310123456700003
المدير المفوض: خالد · جوال: 0551234567"></textarea>
              <div class="paste-acts"><button type="button" class="btn btn-primary btn-sm" id="ldPasteFill">${icon('check')}عبّوا الخانات</button>
                <button type="button" class="link-btn" id="ldPasteCancel">إلغاء</button></div>
            </div>
            <p class="fill-msg" id="ldFillMsg" aria-live="polite"></p>
          </div>

        <section class="card fac-card">
          <header class="card-head"><div><h3>الحالة</h3><p>هل المنشأة مهتمة بالتعاقد مع لندريا؟</p></div></header>
          <div class="card-body">
            <div class="seg" role="radiogroup" aria-label="الحالة">
              <label class="seg-opt"><input type="radio" name="interest" value="yes" checked><span>مهتم</span></label>
              <label class="seg-opt" id="ldFollowOpt"><input type="radio" name="interest" value="follow"><span>متابعة</span></label>
              <label class="seg-opt"><input type="radio" name="interest" value="no"><span>غير مهتم</span></label>
            </div>
            <p class="field-hint" id="ldNiHint" style="margin:10px 0 0" hidden>يكفي اسم العلامة التجارية واسم السجل التجاري، والباقي اختياري.</p>
          </div>
        </section>

        ${facilitySectionsHTML(null, [1, 2])}

        <section class="card fac-card">
          <header class="card-head"><div><h3>3. بيانات المغسلة</h3><p>وش تقدمه المغسلة وطاقتها.</p></div></header>
          <div class="card-body"><div class="form-grid">
            <div class="field full"><span>نوع المغسلة *</span>
              <div class="seg seg-wrap" role="radiogroup">${Object.entries(LEAD_KIND).filter(([k]) => k !== 'self_service').map(([k, t], i) => `<label class="seg-opt"><input type="radio" name="kind" value="${k}"${i === 0 ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
            <div class="field full"><span>الخدمات</span>
              <div class="chk-chips">${Object.entries(LEAD_SERVICES).map(([k, t]) => `<label class="chk-chip"><input type="checkbox" name="svc" value="${k}"><span>${t}</span></label>`).join('')}</div></div>
            ${facField('hours', 'ساعات العمل', { full: true, max: 100, ph: 'مثال: 8 ص – 11 م، كل الأسبوع' })}
            ${facField('machines', 'عدد المغاسل', { ltr: true, mode: 'numeric', max: 4, ph: '0' })}
            ${facField('dryers', 'عدد النشافات', { ltr: true, mode: 'numeric', max: 4, ph: '0' })}
            ${facField('capacity_kg', 'الطاقة اليومية', { ltr: true, mode: 'numeric', max: 7, hint: 'كجم في اليوم', ph: '0' })}
            ${facField('employees', 'عدد العمال', { ltr: true, mode: 'numeric', max: 4, ph: '0' })}
            <div class="field"><span>مستوى الأسعار</span>
              <div class="seg" role="radiogroup">${[['', 'غير محدد'], ['low', 'منخفضة'], ['mid', 'متوسطة'], ['high', 'مرتفعة']].map(([k, t], i) => `<label class="seg-opt"><input type="radio" name="price_level" value="${k}"${i === 0 ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
            <div class="field full"><div class="toggle-row">
              <label class="toggle-opt"><input type="checkbox" name="serves_hotels">تخدم فنادق ومنشآت</label>
              <label class="toggle-opt"><input type="checkbox" name="has_delivery">عندها توصيل</label>
              <label class="toggle-opt"><input type="checkbox" name="has_license">عندها ترخيص نظامي</label></div></div>
            <div class="field full" hidden><span>تقييمكم للجودة</span>
              <div class="star-pick" id="ldStars">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-s="${i}" aria-label="${i} من 5">${icon('star')}</button>`).join('')}</div>
              <input type="hidden" name="rating"></div>
          </div></div>
        </section>

        <section class="card fac-card">
          <header class="card-head"><div><h3>4. الموقع والعنوان الوطني</h3><p>الموقع من الخريطة، والحي والشارع والرمز البريدي يتعبّون تلقائيًا. راجعهم وكمّل الناقص.</p></div></header>
          <div class="card-body">
            <div class="field">
              <span>الموقع على الخريطة * <span class="field-hint">اضغطوا على المكان، أو استخدموا موقعكم الحالي وأنتم عند المنشأة</span></span>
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
              ${facField('short_address', 'العنوان الوطني المختصر', { ltr: true, max: 8, hint: 'اختياري: 4 حروف و4 أرقام، ويغني عن رقم المبنى والرمز البريدي', ph: 'RRRD2929' })}
            </div>
          </div>
        </section>

        <div class="dup-warn" id="ldDup" hidden></div>
        <p class="form-error" id="ldErr" hidden></p>
        </div></div>
        <div class="wiz-bar">
          <button class="btn btn-light" type="button" id="ldCancel">إلغاء</button>
          <span class="wiz-status" id="ldStatus"></span>
          <div class="wiz-btns">
            <button class="btn btn-light" type="submit" id="ldDraft">حفظ كمسودة</button>
            <button class="btn btn-light" type="button" id="ldPrev">${icon('chevron')}السابق</button>
            <button class="btn btn-primary" type="submit" id="ldNext">التالي</button>
          </div>
        </div>
      </form>`;
  initIcons(host);

  const form = $('#formLead');
  // أمثلة داخل الخانات
  const ph = { brand_name: 'مثال: الغسيل السريع', cr_name: 'مثال: شركة النظافة الحديثة', cr_number: 'أدخل رقم السجل التجاري', vat_number: 'أدخل الرقم الضريبي',
    manager_name: 'مثال: أحمد محمد', contact_name: 'مثال: أحمد محمد', contact_title: 'مثال: مدير العمليات' };
  for (const [k, v] of Object.entries(ph)) if (form.elements[k]) form.elements[k].placeholder = v;
  // بيانات التواصل: واحد منهم يكفي (المدير المفوض أو الشخص المسؤول)
  $$('fieldset .field > span', form).forEach(sp => { sp.innerHTML = sp.innerHTML.replace(' *', ''); });
  $$('.fac-card', form)[2]?.querySelector('.card-body').insertAdjacentHTML('beforeend', `
    <div class="qa" style="margin-top:14px"><span class="qa-q">أفضل وقت للتواصل</span><div class="qa-opts" role="radiogroup" aria-label="أفضل وقت للتواصل">
      ${BEST_TIME.map(([v, t]) => `<label class="qa-opt"><input type="radio" name="best_time" value="${v}"><span>${t}</span></label>`).join('')}</div></div>`);
  const cp = $$('.card-head p', form)[2];
  if (cp) cp.textContent = 'اختاروا وش تبون تعبّون: المدير المفوض أو الشخص المسؤول.';
  const fcards = $$('.fac-card', form);
  fcards[3].insertAdjacentHTML('afterend', ['laundry', ...SPECIAL_TYPES].map(typeCardHTML).join(''));
  fcards[4].insertAdjacentHTML('afterend', `
        <section class="card fac-card" id="ldFilesCard">
          <header class="card-head"><div><h3>صور المنشأة</h3><p>صوّر المنشأة من الكاميرا مباشرة (الواجهة، المكان، المعدات…). اختيارية.</p></div></header>
          <div class="card-body">
            <div id="ldDocs"></div>
            <input type="file" id="ldCapture" accept="image/*" capture="environment" hidden>
            <p class="field-hint" id="ldFileMsg" style="margin:8px 0 0"></p>
          </div>
        </section>`);
  // نوع المنشأة + الحالة: أول بطاقة (أول قرار)
  fcards[0].querySelector('h3').textContent = 'نوع المنشأة والحالة';
  fcards[0].querySelector('.card-head p').textContent = 'اختاروا نوع المنشأة، وهل هي مهتمة بالتعاقد مع لندريا.';
  fcards[0].querySelector('.seg').insertAdjacentHTML('beforebegin', '<span class="qa-q" style="display:block;margin:14px 0 8px">هل المنشأة مهتمة؟</span>');
  fcards[0].querySelector('.card-body').insertAdjacentHTML('afterbegin', `
    <div class="field full"><span>نوع المنشأة *</span>
      <div class="seg seg-wrap" role="radiogroup" aria-label="نوع المنشأة">${['laundry', 'hotel', 'furnished_apartments', 'restaurant', 'hospital', 'salon', 'gym', 'other'].map((k, i) => `<label class="seg-opt"><input type="radio" name="ftype" value="${k}"${i === 0 ? ' checked' : ''}><span>${FACILITY_TYPES[k]}</span></label>`).join('')}</div></div>
    <label class="field full" id="ldOtherType" style="margin-top:12px" hidden><span>وش نوع المنشأة؟ *</span><input name="ftype_other" class="input" maxlength="40" placeholder="مثال: مستشفى، صالون، نادي رياضي"></label>`);
  // بيانات التواصل: اختيار وش تعبّي
  fcards[2].querySelector('.card-body').insertAdjacentHTML('afterbegin', `
    <div class="field" style="margin-bottom:14px"><span>وش تبون تعبّون؟</span>
      <div class="who-pick" role="group" aria-label="بيانات التواصل">
        <label class="who-opt"><input type="checkbox" name="who_mgr" checked><span>المدير المفوض</span></label>
        <label class="who-opt"><input type="checkbox" name="who_ct"><span>الشخص المسؤول</span></label></div></div>`);
  // علامة * تظهر بس لما يكون «مهتم» (غير مهتم يكفي اسم العلامة واسم السجل)
  const starSpans = ['cr_number', 'vat_number', 'district', 'street', 'building_no', 'postal_code']
    .map(n => form.elements[n].closest('.field').firstElementChild);
  starSpans.push($('#ldMapWrap').closest('.field').firstElementChild);
  starSpans.forEach(sp => { sp.dataset.with = sp.innerHTML; sp.dataset.without = sp.innerHTML.replace(' *', ''); });
  form._sync = () => {
    const ni = form.querySelector('input[name="interest"]:checked').value !== 'yes';   // متابعة أو غير مهتم: البيانات المطلوبة أقل
    $('#ldNiHint').hidden = !ni;
    starSpans.forEach(sp => { sp.innerHTML = ni ? sp.dataset.without : sp.dataset.with; });
    const fsets = fcards[2].querySelectorAll('fieldset');
    fsets[0].hidden = !form.elements.who_mgr.checked; fsets[1].hidden = !form.elements.who_ct.checked;
    const ft = form.querySelector('input[name="ftype"]:checked').value;
    fcards[3].hidden = ft !== 'laundry';
    $$('[data-tcard]', form).forEach(c => { c.hidden = c.dataset.tcard !== ft; });
    $('#ldOtherType').hidden = ft !== 'other';
    syncConds(form);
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
    if (nx) nx.focus(); else $('#ldNext').focus();
  });

  // ---------- خانات الأعداد: أزرار + و − ----------
  const NO_STEP = new Set(['cr_number', 'vat_number', 'building_no', 'postal_code', 'additional_no']);
  $$('input[inputmode="numeric"], input[inputmode="decimal"]', form).forEach(inp => {
    if (NO_STEP.has(inp.name) || /phone/.test(inp.name) || inp.hasAttribute('data-nostep')) return;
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

  // ---------- الخطوات: كلها ظاهرة، والشريط الجانبي يتبع مكانك ----------
  $$('.fac-card', form).forEach(c => {
    const h = c.querySelector('h3');
    h.textContent = h.textContent.replace(/^\d+\.\s*/, '');
    c.dataset.title = h.textContent;
    c.querySelector('.card-head > div').insertAdjacentHTML('afterbegin', '<span class="ld-stepno"></span>');
  });
  const nav = $('#ldSteps');
  let active = 0;
  const visCards = () => $$('.fac-card', form).filter(c => !c.hidden);
  // الخانات الإجبارية في الخطوة (حسب الحالة الحالية): [] = الخطوة اختيارية
  const reqItems = c => {
    const ni = form.querySelector('input[name="interest"]:checked')?.value !== 'yes';
    const items = [];
    for (const fld of c.querySelectorAll('.field')) {
      if (fld.closest('[hidden]')) continue;
      const sp = fld.querySelector(':scope > span');
      if (!sp || !sp.textContent.includes('*')) continue;
      if (fld.querySelector('#ldMapWrap')) { items.push(!!(ldPicker && ldPicker.get())); continue; }
      const radios = fld.querySelectorAll('input[type=radio]');
      if (radios.length) { items.push([...radios].some(r => r.checked)); continue; }
      const inp = fld.querySelector('input.input, textarea');
      if (inp) items.push(!!inp.value.trim());
    }
    if (!ni) for (const inp of c.querySelectorAll('fieldset:not([hidden]) input.input')) items.push(!!inp.value.trim());
    return items;
  };
  form._steps = () => {
    const vis = visCards(), n = vis.length;
    if (active >= n) active = n - 1;
    const ft = form.querySelector('input[name="ftype"]:checked')?.value;
    const typeTxt = ft === 'other' ? (form.elements.ftype_other.value.trim() || 'أخرى') : FACILITY_TYPES[ft];
    nav.innerHTML = `
      <div class="ld-side-head"><b>${form.dataset.invitation === '1' ? 'تسجيل المنشأة' : form.dataset.id && form.dataset.draft !== '1' ? 'تعديل منشأة' : 'إضافة منشأة'}</b><span dir="ltr">${active + 1} / ${n}</span></div>
      <div class="ld-bar"><i style="width:${((active + 1) / n) * 100}%"></i></div>
      <small class="ld-type">نوع المنشأة: ${esc(typeTxt || '')}${form.dataset.draft === '1' ? ' · <span class="tag amber">مسودة</span>' : ''}</small>
      ${vis.map((c, i) => {
        const req = reqItems(c), optional = !req.length, done = !optional && req.every(Boolean);
        return `<button type="button" class="ld-step${i === active ? ' on' : ''}${done ? ' done' : ''}" data-i="${i}">
          <span class="ld-n">${done && i !== active ? icon('check') : i + 1}</span><span class="ld-t">${esc(c.dataset.title)}</span>
          ${optional ? '<span class="st-badge opt">اختيارية</span>' : done ? '<span class="st-badge ok">مكتملة</span>' : ''}</button>`;
      }).join('')}`;
    // الجوال: الخطوة الحالية تكون في نص الشريط
    if (nav.scrollWidth > nav.clientWidth + 2) {
      const on = nav.querySelector('.ld-step.on');
      if (on) { const nr = nav.getBoundingClientRect(), or = on.getBoundingClientRect(); nav.scrollLeft += (or.left + or.width / 2) - (nr.left + nr.width / 2); }
    }
    vis.forEach((c, i) => { c.querySelector('.ld-stepno').textContent = `الخطوة ${i + 1} من ${n}`; });
    // شريط الأزرار
    $('#ldPrev').hidden = true;
    $('#ldNext').innerHTML = `${icon('check')}${form.dataset.id && form.dataset.draft !== '1' ? 'حفظ التعديلات' : 'إرسال المنشأة'}`;
    const req = vis.flatMap(reqItems), miss = req.filter(x => !x).length;
    const extra = [];
    if (form._autoAt) extra.push(`محفوظ على الجهاز ${new Date(form._autoAt).toLocaleTimeString('ar-SA-u-nu-latn', { hour: 'numeric', minute: '2-digit' })}`);
    $('#ldStatus').textContent = [miss ? `باقي ${miss} ${miss > 10 ? 'خانة إجبارية' : miss > 2 ? 'خانات إجبارية' : miss === 2 ? 'خانتين إجباريتين' : 'خانة إجبارية واحدة'}` : 'الخانات الإجبارية مكتملة ✓', ...extra].join(' · ');
    nav.onclick = e => { const b = e.target.closest('[data-i]'); if (b) form._go(Number(b.dataset.i)); };
  };
  form._go = i => {
    const vis = visCards();
    active = Math.max(0, Math.min(vis.length - 1, i));
    lockSpy = Date.now() + 900;
    form._steps();
    vis[active].scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  // نتابع وين وصلت بالتمرير
  let lockSpy = 0;
  const onScroll = () => {
    if (!document.body.contains(form)) { document.removeEventListener('scroll', onScroll, true); return; }
    if (Date.now() < lockSpy) return;
    const vis = visCards(), se = document.scrollingElement;
    let a = 0;
    vis.forEach((c, i) => { if (c.getBoundingClientRect().top <= 180) a = i; });
    if (se.scrollTop + window.innerHeight >= se.scrollHeight - 8) a = vis.length - 1;
    if (a !== active) { active = a; form._steps(); }
  };
  if (window._ldScroll) document.removeEventListener('scroll', window._ldScroll, true);
  window._ldScroll = onScroll;
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  form._stepOf = el => visCards().indexOf(el.closest('.fac-card'));
  let stT = null;
  form.addEventListener('input', () => { clearTimeout(stT); stT = setTimeout(form._steps, 250); });
  form.addEventListener('change', e => {
    if (e.target.classList.contains('sw')) syncSwitch(e.target);
    syncConds(form);
    clearTimeout(stT); stT = setTimeout(form._steps, 100);
  });

  // ---------- حفظ تلقائي على الجهاز (لو النت ضعيف ما تضيع البيانات) ----------
  const autoKey = () => 'ld-auto-' + (form.dataset.id || 'new');
  let autoT = null;
  form._autoSave = () => {
    try {
      const vals = [...form.elements].filter(el => el.name && el.type !== 'file').map(el => [el.name, el.type, el.value, el.checked]);
      const at = Date.now();
      localStorage.setItem(autoKey(), JSON.stringify({ at, vals, pt: ldPicker?.get() || null, files: ldFiles, rating: form.rating.value }));
      form._autoAt = at;
      form._steps();
    } catch { /* التخزين مقفل: عادي */ }
  };
  form._autoClear = () => { try { localStorage.removeItem('ld-auto-new'); if (form.dataset.id) localStorage.removeItem('ld-auto-' + form.dataset.id); } catch { /* */ } };
  form._autoRead = () => { try { return JSON.parse(localStorage.getItem(autoKey()) || 'null'); } catch { return null; } };
  form._autoRestore = s => {
    for (const [name, type, value, checked] of s.vals) {
      if (type === 'radio' || type === 'checkbox') {
        const el = [...form.querySelectorAll(`[name="${name}"]`)].find(x => x.value === value);
        if (el) el.checked = checked;
      } else if (form.elements[name] && form.elements[name].tagName) form.elements[name].value = value;
    }
    form._setStars(Number(s.rating) || 0);
    ldFiles = s.files || [];
    renderFiles();
    $$('.sw', form).forEach(syncSwitch);
    syncConds(form);
    form._sync();
    if (s.pt) ldPicker.show(s.pt);
  };
  const queueAuto = () => { if (form.dataset.invitation === '1') return; clearTimeout(autoT); autoT = setTimeout(form._autoSave, 1200); };
  form.addEventListener('input', queueAuto);
  form.addEventListener('change', queueAuto);

  // ---------- المرفقات ----------
  // احتياط للمتصفحات اللي ما تدعم الكاميرا داخل الصفحة: كاميرا الجوال مباشرة، ونحوّل الصورة لـ JPEG مصغّرة
  $('#ldCapture').addEventListener('change', async e => {
    e.stopPropagation();
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
      if (blob) await uploadLeadPhoto(blob);
    } catch { $('#ldFileMsg').textContent = 'ما قدرنا نقرأ الصورة'; }
  });

  // تعبئة الخانات من نص ملصوق فيه بيانات المنشأة (text-fill.js)
  const runFill = async (getData, emptyMsg) => {
    const msg = $('#ldFillMsg');
    msg.className = 'fill-msg';
    try {
      const { filled, kept } = fillLeadFormFromData(form, await getData(t => { msg.textContent = t; }));
      if (!filled.length) {
        msg.textContent = kept.length ? 'البيانات هذي موجودة في الخانات من قبل، ما غيّرنا شي.' : emptyMsg;
        msg.classList.add('bad');
        return;
      }
      const names = filled.map(k => SHEET_FIELD_NAMES[k]).filter(Boolean);
      msg.innerHTML = `${icon('checkCircle')}تعبّت ${fmtNum(filled.length)} ${filled.length === 1 ? 'خانة' : 'خانات'} (${esc(names.join('، '))}). الخانات المعبّاة ملوّنة، راجعوها، والفاضية كمّلوها أو احفظوها مسودة${kept.length ? `. وما غيّرنا ${fmtNum(kept.length)} ${kept.length === 1 ? 'خانة كانت معبّاة' : 'خانات كانت معبّاة'}` : ''}.`;
      msg.classList.add('ok');
      return true;
    } catch (ex) { msg.textContent = ex.message || errText(ex); msg.classList.add('bad'); return false; }
  };
  // لصق نص (من واتساب أو إيميل…)
  const pasteBox = $('#ldPasteBox'), pasteText = $('#ldPasteText');
  $('#ldPasteBtn').onclick = () => { pasteBox.hidden = !pasteBox.hidden; if (!pasteBox.hidden) pasteText.focus(); };
  $('#ldPasteCancel').onclick = () => { pasteBox.hidden = true; pasteText.value = ''; };
  pasteText.addEventListener('input', e => e.stopPropagation());
  pasteText.addEventListener('change', e => e.stopPropagation());
  $('#ldPasteFill').onclick = async () => {
    const t = pasteText.value.trim();
    if (!t) { pasteText.focus(); return; }
    const ok = await runFill(async () => parseFacilitySheet(t, { nameFromFirstLine: true }),
      'ما لقينا بيانات واضحة في النص. اكتبوا كل معلومة مع عنوانها، مثل «الرقم الضريبي: …».');
    if (ok) { pasteBox.hidden = true; pasteText.value = ''; }
  };

  form._markErrors = () => {
    const bad = form.querySelector('.invalid');
    if (!bad) return;
    bad.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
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
    } catch { coords.textContent = `${before} · اكتبوا العنوان بأنفسكم`; }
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
  $('#ldCancel').onclick = () => {
    form._autoClear();
    const fresh = ldFiles.filter(x => x.fresh && !x.pending).map(x => x.path);
    if (fresh.length) db.storage.from('lead-files').remove(fresh);
    ldFiles.filter(x => x.pending).forEach(x => OBX.delPhoto(x.path).catch(() => {}));
    location.hash = '#leads';
  };
}

// يفتح صفحة التسجيل (جديد) أو التعديل
function openLeadForm(lead) { location.hash = '#newlead' + (lead ? `/${lead.id}` : ''); }

// invitation: لما المنشأة نفسها تعبّي من رابط الدعوة ({ token_hash, facility_type, name })
async function setupLeadForm(host, lead, invitation = null) {
  buildLeadForm(host);
  const form = $('#formLead');
  if (invitation) form.dataset.invitation = '1';
  form.reset();
  clearFieldErrors(form);
  form._typed.clear();
  form._setStars(lead?.rating || 0);
  ldFiles = (lead?.details?.files || []).map(x => ({ ...x }));
  ldRemoved = [];
  renderFiles();
  $('#ldErr').hidden = true;
  $('#ldDup').hidden = true;
  form.dataset.dupAck = '';
  form.dataset.id = lead ? lead.id : '';
  form.dataset.draft = lead?.is_draft ? '1' : '';
  const f = form.elements;
  if (lead) {
    f.brand_name.value = lead.name || '';
    for (const k of ['cr_name', 'cr_number', 'vat_number', 'manager_name', 'manager_phone', 'manager_email', 'contact_name', 'contact_title', 'contact_phone', 'contact_email',
      'hours', 'machines', 'capacity_kg', 'employees', 'district', 'street', 'building_no', 'postal_code', 'additional_no']) f[k].value = lead[k] ?? '';
    form.querySelector(`input[name="interest"][value="${{ interested: 'yes', follow_up: 'follow', rejected: 'no' }[leadSt(lead.status)]}"]`).checked = true;
    form.querySelector(`input[name="ftype"][value="${lead.facility_type || 'laundry'}"]`).checked = true;
    f.ftype_other.value = lead.facility_type_other || '';
    const hasM = ['manager_name', 'manager_phone', 'manager_email'].some(k => lead[k]), hasC = ['contact_name', 'contact_phone', 'contact_email', 'contact_title'].some(k => lead[k]);
    f.who_mgr.checked = hasM || !hasC; f.who_ct.checked = hasC;
    if (TYPE_DETAILS[lead.facility_type || 'laundry']) fillDetails(form, lead.facility_type || 'laundry', lead.details);
    (form.querySelector(`input[name="kind"][value="${lead.kind}"]`) || form.querySelector('input[name="kind"][value="other"]')).checked = true;
    form.querySelector(`input[name="price_level"][value="${lead.price_level || ''}"]`).checked = true;
    $$('input[name="svc"]', form).forEach(x => { x.checked = (lead.services || []).includes(x.value); });
    f.dryers.value = lead.details?.dryers ?? '';
    f.short_address.value = lead.details?.short_address || '';
    $$('input[name="best_time"]', form).forEach(x => { x.checked = x.value === lead.details?.best_time; });
    f.serves_hotels.checked = lead.serves_hotels; f.has_delivery.checked = lead.has_delivery; f.has_license.checked = lead.has_license;
    ['district', 'street', 'postal_code', 'building_no'].forEach(n => { if (f[n].value) form._typed.add(n); });
  }
  form._sync();
  const pre = !lead && !invitation && window._ldPrefill;
  window._ldPrefill = null;
  if (pre) {
    f.brand_name.value = pre.name || '';
    const r = form.querySelector(`input[name="ftype"][value="${pre.type}"]`);
    if (r) { r.checked = true; form._sync(); }
  }
  const startPt = lead && lead.lat != null ? { lat: lead.lat, lng: lead.lng } : pre && pre.lat != null ? { lat: pre.lat, lng: pre.lng } : null;
  ldPicker.show(startPt);
  if (pre && startPt) setTimeout(() => ldAutofill && ldAutofill(startPt), 400);
  else if (!lead && !invitation) setTimeout(() => ldPicker.locate(true), 300);
  if (invitation) {
    f.brand_name.value = invitation.name || '';
    const chosen = form.querySelector(`input[name="ftype"][value="${invitation.facility_type}"]`);
    // النوع اللي اختاره الموظف يطلع محدد، والمنشأة تقدر تغيّره لو غلط
    if (chosen) chosen.checked = true;
    $('#ldFollowOpt')?.remove();   // المنشأة نفسها: مهتم أو غير مهتم بس
    form.querySelector('.ld-info')?.remove();
    $('#ldFilesCard')?.setAttribute('hidden', '');
    $('#ldDraft')?.setAttribute('hidden', '');
    $('#ldCancel')?.setAttribute('hidden', '');
    form._sync();
  }
  if (!lead) f.brand_name.focus();
  // بيانات محفوظة على الجهاز وما انرسلت؟
  const saved = invitation ? null : form._autoRead();
  if (saved && saved.vals?.length) {
    const b = $('#ldAutoBanner');
    b.innerHTML = `${icon('bell')}<span>فيه بيانات محفوظة على الجهاز من ${esc(new Date(saved.at).toLocaleString('ar-SA-u-nu-latn', { weekday: 'short', hour: 'numeric', minute: '2-digit' }))} ما انحفظت في النظام.</span>
      <button type="button" class="btn btn-primary btn-sm" id="ldAutoYes">استرجاعها</button><button type="button" class="btn btn-light btn-sm" id="ldAutoNo">تجاهل</button>`;
    b.hidden = false;
    $('#ldAutoYes').onclick = () => { form._autoRestore(saved); b.hidden = true; toast('رجعت البيانات ✓'); };
    $('#ldAutoNo').onclick = () => { form._autoClear(); b.hidden = true; };
  }
  form._steps();

  form.onsubmit = async e => {
    e.preventDefault();
    const draft = e.submitter?.id === 'ldDraft';
    const err = $('#ldErr');
    const ni = form.querySelector('input[name="interest"]:checked').value !== 'yes';   // متابعة أو غير مهتم: البيانات المطلوبة أقل
    const val = k => f[k].value.trim();
    const dig = k => normDigits(f[k].value).replace(/\s+/g, '');
    const num = k => { const v = dig(k); return v === '' ? null : /^\d+$/.test(v) ? Number(v) : NaN; };
    const p = ldPicker.get();
    const errors = [];
    const ftype = form.querySelector('input[name="ftype"]:checked').value;
    const ftypeOther = val('ftype_other');
    if (ftype === 'other' && !ftypeOther) errors.push({ name: 'ftype_other', msg: 'اكتبوا نوع المنشأة' });
    const useMgr = f.who_mgr.checked, useCt = f.who_ct.checked;
    const brand = val('brand_name'), crName = val('cr_name'), crNo = dig('cr_number'), vat = dig('vat_number');
    if (!brand) errors.push({ name: 'brand_name', msg: 'اكتبوا اسم العلامة التجارية' });
    if (!crName) errors.push({ name: 'cr_name', msg: 'اكتبوا اسم السجل التجاري' });
    if (crNo ? !/^\d{10}$/.test(crNo) : !ni) errors.push({ name: 'cr_number', msg: crNo ? 'رقم السجل التجاري 10 أرقام' : 'اكتبوا رقم السجل التجاري' });
    if (vat ? !/^3\d{13}3$/.test(vat) : !ni) errors.push({ name: 'vat_number', msg: vat ? 'الرقم الضريبي 15 رقم، يبدأ وينتهي بـ 3' : 'اكتبوا الرقم الضريبي' });
    // التواصل: واحد منهم يكفي. اللي ينكتب منه جزء لازم يكتمل
    const mgr = useMgr ? { name: val('manager_name'), phone: dig('manager_phone'), email: val('manager_email').toLowerCase() } : { name: '', phone: '', email: '' };
    const ct = useCt ? { name: val('contact_name'), title: val('contact_title'), phone: dig('contact_phone'), email: val('contact_email').toLowerCase() } : { name: '', title: '', phone: '', email: '' };
    const any = o => Object.values(o).some(Boolean);
    const block = (pre, o, needTitle) => {
      if (!o.name) errors.push({ name: pre + '_name', msg: 'اكتبوا الاسم' });
      if (needTitle && !o.title) errors.push({ name: 'contact_title', msg: 'اكتبوا المسمى الوظيفي' });
      if (!phoneOk(o.phone)) errors.push({ name: pre + '_phone', msg: o.phone ? 'رقم الجوال مثل 05xxxxxxxx' : 'اكتبوا رقم الجوال' });
      if (!mailOk(o.email)) errors.push({ name: pre + '_email', msg: o.email ? 'الإيميل غير صحيح' : 'اكتبوا الإيميل' });
    };
    if (useMgr && (!ni || any(mgr))) block('manager', mgr, false);
    if (useCt && (!ni || any(ct))) block('contact', ct, true);
    // العنوان: إجباري لـ «مهتم»، واختياري (بس صحيح) لـ «غير مهتم»
    const dd = { district: val('district'), street: val('street'), b: dig('building_no'), pc: dig('postal_code'), add: dig('additional_no') };
    const shortAddr = val('short_address').toUpperCase().replace(/\s+/g, '');
    if (shortAddr && !/^[A-Z]{4}\d{4}$/.test(shortAddr)) errors.push({ name: 'short_address', msg: 'العنوان المختصر 4 حروف إنجليزية و4 أرقام، مثل RRRD2929' });
    const hasShort = /^[A-Z]{4}\d{4}$/.test(shortAddr);
    if (!ni) {
      if (!p) errors.push({ el: $('#ldMapWrap'), msg: 'حددوا موقع المغسلة على الخريطة' });
      if (!dd.district) errors.push({ name: 'district', msg: 'اكتبوا الحي' });
      if (!dd.street) errors.push({ name: 'street', msg: 'اكتبوا الشارع' });
    }
    if (dd.b ? !/^\d{4}$/.test(dd.b) : !ni && !hasShort) errors.push({ name: 'building_no', msg: dd.b ? 'رقم المبنى 4 أرقام' : 'اكتبوا رقم المبنى' });
    if (dd.pc ? !/^\d{5}$/.test(dd.pc) : !ni && !hasShort) errors.push({ name: 'postal_code', msg: dd.pc ? 'الرمز البريدي 5 أرقام' : 'اكتبوا الرمز البريدي' });
    if (dd.add && !/^\d{4}$/.test(dd.add)) errors.push({ name: 'additional_no', msg: 'الرقم الإضافي 4 أرقام' });
    const nums = { machines: num('machines'), capacity_kg: num('capacity_kg'), employees: num('employees') };
    const dryers = num('dryers');
    if (dryers !== null && !(dryers >= 0 && dryers <= 1000) && !draft) errors.push({ name: 'dryers', msg: 'رقم من 0 إلى 1,000' });
    for (const [k, max] of [['machines', 1000], ['capacity_kg', 1000000], ['employees', 5000]]) {
      if (nums[k] !== null && !(nums[k] >= 0 && nums[k] <= max)) errors.push({ name: k, msg: `رقم من 0 إلى ${fmtNum(max)}` });
    }
    const det = TYPE_DETAILS[ftype] ? readDetails(form, ftype) : {};
    for (const f of (TYPE_DETAILS[ftype]?.fields || []).filter(x => NUMERIC_T.includes(x.t))) {
      const v = det[f.k];
      if (v != null && !(Number.isFinite(v) && v >= 0 && v <= f.max)) errors.push({ name: 'd_' + ftype + '_' + f.k, msg: 'رقم من 0 إلى ' + fmtNum(f.max) });
    }
    if (draft) {
      errors.length = 0;
      if (!brand) errors.push({ name: 'brand_name', msg: 'اكتبوا اسم العلامة التجارية عشان تحفظون المسودة' });
      for (const k of Object.keys(nums)) if (Number.isNaN(nums[k])) nums[k] = null;
      for (const k of Object.keys(det)) if (Number.isNaN(det[k])) det[k] = null;
    }
    if (showFieldErrors(form, errors, err)) { form._markErrors(); return; }
    // المسودة بدون نت: تبقى محفوظة على الجهاز (الحفظ التلقائي) ويكمّل بعدين
    if (!navigator.onLine && draft) {
      err.textContent = 'ما فيه اتصال بالنت. بياناتكم محفوظة على جهازكم، ولما يرجع النت اضغطوا «حفظ كمسودة» مرة ثانية.';
      err.hidden = false; err.scrollIntoView({ block: 'center', behavior: 'smooth' });
      form._autoSave?.();
      return;
    }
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
      status: { yes: 'interested', follow: 'follow_up', no: 'rejected' }[form.querySelector('input[name="interest"]:checked').value],
      district: dd.district || null, street: dd.street || null, building_no: dd.b || null, postal_code: dd.pc || null, additional_no: dd.add || null,
      lat: p ? p.lat : null, lng: p ? p.lng : null,
      address: dd.district || dd.street ? `${dd.street ? dd.street + '، ' : ''}${dist}${dist ? '، ' : ''}الرياض${dd.pc ? ' ' + dd.pc : ''}${dd.b ? ' · مبنى ' + dd.b : ''}` : null,
    };

    row.facility_type = ftype;
    row.details = { ...det, dryers: ftype === 'laundry' && Number.isFinite(dryers) ? dryers : null, files: ldFiles.map(({ fresh, ...x }) => x),
      short_address: hasShort ? shortAddr : null, best_time: form.querySelector('input[name="best_time"]:checked')?.value || null };
    row.facility_type_other = ftype === 'other' ? ftypeOther : null;
    if (ftype !== 'laundry') Object.assign(row, { kind: 'other', services: [], machines: null, capacity_kg: null, employees: null, serves_hotels: false, has_delivery: false, has_license: false, hours: null, price_level: null, rating: null });
    row.is_draft = draft;
    if (draft) {
      if (!/^\d{10}$/.test(row.cr_number || '')) row.cr_number = null;
      if (!/^3\d{13}3$/.test(row.vat_number || '')) row.vat_number = null;
    }
    if (invitation) {
      if (draft) return;
      row.interest = row.status === 'rejected' ? 'no' : 'yes';
      await busy(e.submitter, async () => {
        try {
          await rpc(db, 'submit_lead_invitation', { p_token_hash: invitation.token_hash, p_lead: row });
          host.innerHTML = `<section class="card invite-done"><div class="invite-ok">${icon('checkCircle')}</div><h2>وصلتنا بياناتكم ✓</h2><p>شكرًا لكم. فريق لندريا بيتواصل معكم قريب.</p></section>`;
          window.scrollTo(0, 0);
        } catch (ex) {
          err.textContent = /INVITATION_INVALID_OR_USED/.test(String(ex?.message)) ? 'هذا الرابط منتهي أو انستخدم قبل. تواصلوا مع اللي أرسله لكم.' : errText(ex);
          err.hidden = false;
          err.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      });
      return;
    }
    const wasDraft = form.dataset.draft === '1';
    const editId = Number(form.dataset.id) || null;
    // الحفظ كـ«مهمة»: نفسها تنرسل الحين، أو تنحفظ على الجهاز وتنرسل لما يرجع النت
    const job = {
      editId, row, draft, removed: [...ldRemoved],
      event: !editId || (!draft && wasDraft) ? { kind: 'visit', note: draft ? 'بدأ التسجيل (مسودة)' : 'رصد أولي' }
        : old && leadSt(old.status) !== row.status ? { kind: 'status' } : null,
    };
    const toOutbox = async () => {
      try {
        form._autoSave();
        await OBX.addLead({ ...job, user: me.id, at: Date.now(), snap: form._autoRead() });
      } catch {
        err.textContent = 'ما فيه اتصال بالنت، وما قدرنا نحفظ على الجهاز. لا تقفلون الصفحة، ولما يرجع النت اضغطوا «إرسال المنشأة» مرة ثانية.';
        err.hidden = false; err.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
      form._autoClear();
      ldFiles = []; ldRemoved = [];
      toast(`ما فيه نت: «${row.name}» محفوظة على جهازكم وبتنرسل لحالها أول ما يرجع النت`);
      location.hash = '#leads';
    };
    if (!navigator.onLine) { await toOutbox(); return; }
    await busy(e.submitter, async () => {
      try {
        let id = editId;
        if (!id && !draft) {
          const chk = await rpc(db, 'lead_check', { p_cr: row.cr_number, p_vat: row.vat_number, p_phone: row.phone, p_lat: row.lat, p_lng: row.lng });
          if (chk && (chk.match === 'cr' || chk.match === 'vat')) {
            const what = chk.match === 'cr' ? 'السجل التجاري' : 'الرقم الضريبي';
            const msg = chk.where === 'registered' ? `${what} هذا مسجّل فعلًا في لندريا باسم «${chk.name}».`
              : `${what} هذا مسجّل قبل: «${chk.name}» (${leadLabel(chk.status)}) سجّلها ${chk.by}.`;
            showFieldErrors(form, [{ name: chk.match === 'cr' ? 'cr_number' : 'vat_number', msg }], err);
            form._markErrors();
            return;
          }
          if (chk && !form.dataset.dupAck) {
            const w = $('#ldDup');
            w.innerHTML = `${icon('bell')} فيه منشأة مسجلة بنفس ${chk.match === 'phone' ? 'الجوال' : 'الموقع'}: <b>${esc(chk.name)}</b> (${esc(leadLabel(chk.status))}) سجّلها ${esc(chk.by)}. إذا هي منشأة ثانية اضغطوا «إرسال المنشأة» مرة ثانية.`;
            w.hidden = false;
            form.dataset.dupAck = '1';
            w.scrollIntoView({ block: 'center', behavior: 'smooth' });
            return;
          }
        }
        id = await saveLead(job);
        ldRemoved = [];
        form._autoClear();
        form._autoAt = null;
        if (draft) {
          // تبقى في الصفحة: المسودة انحفظت وتقدر تكمّل
          form.dataset.id = id;
          form.dataset.draft = '1';
          ldFiles.forEach(x => { x.fresh = false; delete x.pending; });
          history.replaceState(null, '', '#newlead/' + id);
          form._steps();
          $('#ldStatus').textContent = `تم الحفظ كمسودة ${new Date().toLocaleTimeString('ar-SA-u-nu-latn', { hour: 'numeric', minute: '2-digit' })} ✓`;
          toast('تم الحفظ كمسودة ✓');
          return;
        }
        toast(wasDraft || !old ? `تم إرسال «${row.name}» ✓` : 'تم حفظ التعديلات ✓');
        ldFiles = [];
        location.hash = '#leads';
      } catch (ex) {
        // انقطع النت في النص (وما هي مسودة): تنحفظ على الجهاز وتكمل لحالها
        if (isNetErr(ex) && !draft) { await toOutbox(); return; }
        if (/field_leads_cr_unique|duplicate key/i.test(String(ex?.message))) { showFieldErrors(form, [{ name: 'cr_number', msg: 'السجل التجاري هذا مسجّل قبل' }], err); form._markErrors(); }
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
  sub: () => 'نفس بيانات تسجيل المنشأة في لندريا',
  allowed: () => hasAny('field', 'research'),
  async show(el) {
    const id = Number(location.hash.split('/')[1]) || null;
    if (!id) {
      $('#pageTools').innerHTML = `<button type="button" class="btn btn-light" id="btnImportLeads">${icon('upload')}استيراد قائمة منشآت</button>`;
      $('#btnImportLeads').onclick = () => openLeadImportDialog();
    }
    let lead = null;
    if (id) {
      const { data } = await db.from('field_leads').select('*').eq('id', id).maybeSingle();
      lead = data;
      if (!lead) { el.innerHTML = `<div class="card">${emptyHTML('target', 'ما لقينا هذي المنشأة')}</div>`; return; }
    }
    await setupLeadForm(el, lead);
  },
};