'use strict';
/* حقول المنشأة: الخيارات وأسئلة كل نوع (TYPE_DETAILS) وقراءتها وتعبئتها — يستخدمها النموذج والقائمة */
const starsHTML = n => `<span class="stars" aria-label="${n || 0} من 5">${[1, 2, 3, 4, 5].map(i => `<span class="${i <= (n || 0) ? 'on' : ''}">${icon('star')}</span>`).join('')}</span>`;
// بيانات خاصة بكل نوع منشأة (تتخزن في field_leads.details)
const FREQ = [['', 'غير محدد'], ['daily', 'يومي'], ['weekly', 'أسبوعي'], ['as_needed', 'حسب الطلب']];
const WANT = [['', 'غير محدد'], ['yes', 'نعم'], ['no', 'لا'], ['maybe', 'محتمل']];
const BEST_TIME = [['morning', 'الصباح'], ['noon', 'الظهر'], ['evening', 'المساء']];
// أسئلة مشتركة بين الأنواع (الغسيل الحالي، المشاكل، الرغبة)
const Q = {
  inhouse: { t: 'switch', k: 'inhouse', l: 'فيه غسيل داخلي' },
  external: { t: 'switch', k: 'external', l: 'يتعامل مع مغسلة خارجية' },
  current_price: { t: 'numu', k: 'current_price', l: 'كم يدفعون حاليًا؟', units: [['piece', 'ر.س للقطعة'], ['month', 'ر.س بالشهر']], max: 10000000, ph: '0', showIf: 'external' },
  pains: { t: 'tiles', k: 'pains', l: 'وش مشكلتهم مع المغسلة الحالية؟', showIf: 'external', lab: 1,
    opts: [['delay', 'التأخير'], ['damage', 'تلف القطع'], ['lost', 'فقدان قطع'], ['price', 'السعر'], ['quality', 'النظافة والجودة'], ['contact', 'صعوبة التواصل']] },
  freq: { t: 'seg', k: 'freq', l: 'عدد مرات الغسيل', opts: FREQ },
  volume: { t: 'num', k: 'volume', l: 'كمية الغسيل الأسبوعية', hint: 'قطعة تقريبًا', max: 1000000 },
  contract: { t: 'switch', k: 'contract', l: 'فيه عقد حالي' },
  wants_new: { t: 'seg', k: 'wants_new', l: 'هل يرغب بالتعامل مع مغسلة جديدة؟', opts: WANT },
};
const TYPE_DETAILS = {
  hotel: { title: 'بيانات الفندق', sub: 'حجم الفندق وكيف يغسل حاليًا. كل الخانات اختيارية.', groups: [
    { title: 'حجم الفندق', sub: 'التصنيف وعدد الغرف والإشغال.', keys: ['stars', 'rooms', 'staff', 'occupancy_range'] },
    { title: 'الغسيل حاليًا', sub: 'كيف يغسلون اليوم.', half: 1, keys: ['inhouse', 'inhouse_note', 'external', 'current_price', 'pains', 'freq'] },
    { title: 'نوع المفروشات', sub: 'اختاروا كل اللي عندهم.', half: 1, keys: ['linen'] },
  ], fields: [
    { t: 'seg', k: 'stars', l: 'تصنيف الفندق', opts: [['1', 'نجمة'], ['2', 'نجمتين'], ['3', '3 نجوم'], ['4', '4 نجوم'], ['5', '5 نجوم']] },
    { t: 'num', k: 'rooms', l: 'عدد الغرف', max: 5000 },
    { t: 'num', k: 'staff', l: 'عدد الموظفين', hint: 'تقريبي', max: 20000 },
    { t: 'seg', k: 'occupancy_range', l: 'نسبة الإشغال التقريبية', opts: [['low', 'أقل من 50%'], ['mid', '50% – 80%'], ['high', 'أكثر من 80%']] },
    { ...Q.inhouse, l: 'فيه قسم غسيل داخلي' },
    { t: 'text', k: 'inhouse_note', l: 'وش يغسلون داخليًا؟', ph: 'مثال: المناشف بس، أو كل شي', showIf: 'inhouse', full: 1 },
    Q.external, Q.current_price, Q.pains,
    { ...Q.freq, l: 'عدد مرات طلب الغسيل' },
    { t: 'tiles', k: 'linen', l: 'نوع المفروشات', opts: [['sheets', 'شراشف'], ['towels', 'مناشف'], ['covers', 'أغطية'], ['other', 'أخرى']] }] },
  furnished_apartments: { title: 'بيانات الشقق المفروشة', sub: 'عدد الوحدات وكيف يغسلون حاليًا. كل الخانات اختيارية.', groups: [
    { title: 'الوحدات', sub: 'عدد الوحدات ونوعها.', keys: ['units', 'unit_types'] },
    { title: 'الغسيل حاليًا', sub: 'كيف يغسلون اليوم.', half: 1, keys: ['inhouse', 'guest_service', 'guest_service_by', 'external', 'current_price', 'pains', 'freq', 'volume'] },
    { title: 'المفروشات والعقد', sub: 'وش عندهم، ووضع العقد.', half: 1, keys: ['linen', 'contract'] },
  ], fields: [
    { t: 'num', k: 'units', l: 'عدد الوحدات', max: 5000 },
    { t: 'tiles', k: 'unit_types', l: 'نوع الوحدات', lab: 1, opts: [['studio', 'استوديو'], ['one', 'شقق غرفة'], ['two', 'غرفتين'], ['multi', 'متعددة']] },
    Q.inhouse,
    { t: 'switch', k: 'guest_service', l: 'يوفرون خدمة غسيل للنزلاء' },
    { t: 'text', k: 'guest_service_by', l: 'مين يغسل للنزلاء؟', ph: 'داخلي أو اسم المغسلة', showIf: 'guest_service', full: 1 },
    Q.external, Q.current_price, Q.pains, Q.freq, Q.volume,
    { t: 'tiles', k: 'linen', l: 'نوع المفروشات', lab: 1, opts: [['sheets', 'شراشف'], ['towels', 'مناشف'], ['covers', 'أغطية ولحف'], ['curtains', 'ستائر'], ['other', 'أخرى']] },
    Q.contract] },
  restaurant: { title: 'بيانات المطعم', sub: 'حجم المطعم وكيف يغسل حاليًا. كل الخانات اختيارية.', groups: [
    { title: 'حجم المطعم', sub: 'الفروع والموظفين.', keys: ['branches', 'staff'] },
    { title: 'الغسيل حاليًا', sub: 'كيف يغسلون اليوم.', half: 1, keys: ['inhouse', 'external', 'current_price', 'pains', 'volume', 'freq'] },
    { title: 'وش يحتاجون', sub: 'اختاروا كل اللي يحتاجونه.', half: 1, keys: ['needs', 'sanitize', 'after_close', 'close_time', 'contract', 'wants_new'] },
  ], fields: [
    { t: 'num', k: 'branches', l: 'عدد الفروع', max: 500 },
    { t: 'num', k: 'staff', l: 'عدد الموظفين اللي عندهم زي', max: 5000 },
    Q.inhouse, Q.external, Q.current_price, Q.pains, Q.volume, Q.freq,
    { t: 'tiles', k: 'needs', l: 'وش يحتاجون', opts: [['uniforms', 'ملابس الموظفين'], ['tablecloths', 'مفارش الطاولات'], ['napkins', 'المناديل'], ['kitchen', 'مناشف المطبخ'], ['aprons', 'المرايل']] },
    { t: 'switch', k: 'sanitize', l: 'يحتاجون تعقيم بحرارة عالية (مناشف المطبخ)' },
    { t: 'switch', k: 'after_close', l: 'يحتاجون الاستلام بعد وقت الإغلاق' },
    { t: 'text', k: 'close_time', l: 'وقت الإغلاق', ph: 'مثال: 1 الفجر', showIf: 'after_close', full: 1 },
    Q.contract, Q.wants_new] },
  hospital: { title: 'بيانات المستشفى / العيادة', sub: 'الحجم وكيف يغسلون حاليًا. كل الخانات اختيارية.', groups: [
    { title: 'الحجم', sub: 'الأسرّة والأقسام والموظفين.', keys: ['beds', 'clinics', 'staff'] },
    { title: 'الغسيل حاليًا', sub: 'كيف يغسلون اليوم.', half: 1, keys: ['inhouse', 'external', 'current_price', 'pains', 'volume', 'freq'] },
    { title: 'وش يحتاجون', sub: 'اختاروا كل اللي يحتاجونه.', half: 1, keys: ['needs', 'infection_cert', 'contract', 'wants_new'] },
  ], fields: [
    { t: 'num', k: 'beds', l: 'عدد الأسرّة', max: 5000 }, { t: 'num', k: 'clinics', l: 'عدد العيادات والأقسام', max: 500 },
    { t: 'num', k: 'staff', l: 'عدد الموظفين', hint: 'تقريبي', max: 20000 },
    Q.inhouse, Q.external, Q.current_price, Q.pains, Q.volume, Q.freq,
    { t: 'tiles', k: 'needs', l: 'وش يحتاجون', opts: [['sheets', 'شراشف ومفارش الأسرّة'], ['gowns', 'أردية المرضى'], ['scrubs', 'ملابس الطاقم الطبي'], ['towels', 'مناشف'], ['curtains', 'ستائر الغرف']] },
    { t: 'switch', k: 'infection_cert', l: 'يشترطون شهادة مكافحة العدوى من المغسلة' },
    Q.contract, Q.wants_new] },
  salon: { title: 'بيانات الصالون / السبا', sub: 'الحجم وكيف يغسلون حاليًا. كل الخانات اختيارية.', groups: [
    { title: 'الحجم', sub: 'الكراسي والموظفين.', keys: ['chairs', 'staff'] },
    { title: 'الغسيل حاليًا', sub: 'كيف يغسلون اليوم.', half: 1, keys: ['inhouse', 'external', 'current_price', 'pains', 'volume', 'freq'] },
    { title: 'وش يحتاجون', sub: 'اختاروا كل اللي يحتاجونه.', half: 1, keys: ['needs', 'contract', 'wants_new'] },
  ], fields: [
    { t: 'num', k: 'chairs', l: 'عدد الكراسي والغرف', max: 500 }, { t: 'num', k: 'staff', l: 'عدد الموظفين', max: 2000 },
    Q.inhouse, Q.external, Q.current_price, Q.pains, Q.volume, Q.freq,
    { t: 'tiles', k: 'needs', l: 'وش يحتاجون', opts: [['towels', 'مناشف'], ['robes', 'أرواب'], ['capes', 'أغطية القص'], ['sheets', 'شراشف المساج'], ['uniforms', 'زي الموظفين']] },
    Q.contract, Q.wants_new] },
  gym: { title: 'بيانات النادي الرياضي', sub: 'الحجم وكيف يغسلون حاليًا. كل الخانات اختيارية.', groups: [
    { title: 'الحجم', sub: 'المشتركين والموظفين.', keys: ['members', 'staff'] },
    { title: 'الغسيل حاليًا', sub: 'كيف يغسلون اليوم.', half: 1, keys: ['inhouse', 'external', 'current_price', 'pains', 'volume', 'freq'] },
    { title: 'وش يحتاجون', sub: 'اختاروا كل اللي يحتاجونه.', half: 1, keys: ['needs', 'contract', 'wants_new'] },
  ], fields: [
    { t: 'num', k: 'members', l: 'عدد المشتركين', hint: 'تقريبي', max: 100000 }, { t: 'num', k: 'staff', l: 'عدد الموظفين', max: 2000 },
    Q.inhouse, Q.external, Q.current_price, Q.pains, Q.volume, Q.freq,
    { t: 'tiles', k: 'needs', l: 'وش يحتاجون', opts: [['towels', 'مناشف'], ['robes', 'أرواب'], ['uniforms', 'زي الموظفين'], ['mats', 'أغطية الأجهزة والفرش']] },
    Q.contract, Q.wants_new] },
  laundry: { title: 'التعامل والأسعار', sub: 'شروط التعامل وأسعار الخدمات لو موجودة. كل الخانات اختيارية.', groups: [
    { title: 'شروط التعامل', sub: 'متى ينسلم الطلب، وأقل طلب تقبله المغسلة.', keys: ['turnaround', 'min_order'] },
    { title: 'قائمة الأسعار', sub: 'سعر القطعة لكل نوع. اتركوا الخانة فاضية إذا الخدمة غير متوفرة.', badge: 'الأسعار بالريال السعودي', list: 1,
      keys: ['price_sheet', 'price_towel', 'price_blanket', 'price_pillow', 'price_tablecloth', 'price_uniform', 'price_kg', 'delivery_fee', 'price_monthly'] },
    { title: 'العقود والمنشآت', keys: ['corp_contracts', 'corp_clients', 'special_prices', 'special_prices_note'], half: 1 },
    { title: 'طرق الدفع', sub: 'اختاروا كل الطرق المقبولة.', keys: ['payment'], half: 1 },
    { title: 'التوصيل والشهادات', sub: 'السيارات والشهادات النظامية.', keys: ['vehicles', 'civil_defense', 'infection_cert'] },
  ], fields: [
    { t: 'numu', k: 'turnaround', l: 'متوسط مدة تنفيذ الطلب', units: [['hour', 'ساعة'], ['day', 'يوم']], max: 1000, ph: '24' },
    { t: 'numu', k: 'min_order', l: 'الحد الأدنى للطلب', units: [['kg', 'كجم'], ['sar', 'ر.س']], max: 1000000, ph: '50' },
    { t: 'price', k: 'price_sheet', l: 'شرشف / مفرش سرير', sub: 'لكل قطعة', max: 100000 },
    { t: 'price', k: 'price_towel', l: 'منشفة / فوطة', sub: 'لكل قطعة', max: 100000 },
    { t: 'price', k: 'price_blanket', l: 'بطانية / لحاف', sub: 'لكل قطعة', max: 100000 },
    { t: 'price', k: 'price_pillow', l: 'كيس مخدة', sub: 'لكل قطعة', max: 100000 },
    { t: 'price', k: 'price_tablecloth', l: 'مفرش طاولة', sub: 'لكل قطعة', max: 100000 },
    { t: 'price', k: 'price_uniform', l: 'زي موظف', sub: 'لكل قطعة (غسيل وكوي)', max: 100000 },
    { t: 'price', k: 'price_kg', l: 'الغسيل بالكيلو', sub: 'لكل كيلوغرام', max: 100000 },
    { t: 'price', k: 'delivery_fee', l: 'رسوم التوصيل', sub: 'لكل طلب (عشان عندها توصيل)', max: 100000, showIf: '@has_delivery' },
    { t: 'price', k: 'price_monthly', l: 'العقود الشهرية', sub: 'اشتراك شهري للمنشأة', max: 10000000, showIf: 'corp_contracts' },
    { t: 'switch', k: 'corp_contracts', l: 'تستقبل عقود شركات وفنادق' },
    { t: 'text', k: 'corp_clients', l: 'مين تخدم حاليًا من الشركات والفنادق؟', ph: 'مثال: فندق النخيل، شركة…', showIf: 'corp_contracts' },
    { t: 'switch', k: 'special_prices', l: 'لديها أسعار خاصة للمنشآت' },
    { t: 'text', k: 'special_prices_note', l: 'وش الأسعار الخاصة؟', ph: 'مثال: خصم 15% للعقود الشهرية', showIf: 'special_prices' },
    { t: 'tiles', k: 'payment', l: 'طرق الدفع', opts: [['cash', 'نقدي'], ['transfer', 'تحويل بنكي'], ['credit', 'آجل'], ['online', 'دفع إلكتروني']] },
    { t: 'num', k: 'vehicles', l: 'عدد سيارات التوصيل', max: 500, showIf: '@has_delivery' },
    { t: 'switch', k: 'civil_defense', l: 'عندها شهادة الدفاع المدني' },
    { t: 'switch', k: 'infection_cert', l: 'عندها شهادة مكافحة العدوى (للمستشفيات)' }] },
};
const SPECIAL_TYPES = ['hotel', 'furnished_apartments', 'restaurant', 'hospital', 'salon', 'gym'];
const condName = (ty, x) => (x.startsWith('@') ? x.slice(1) : 'd_' + ty + '_' + x);
const NUMERIC_T = ['num', 'numu', 'price'];
const detailFieldHTML = (ty, f, idx) => {
  if (f.showIf) return `<div class="cond" data-if="${condName(ty, f.showIf)}" hidden>${detailFieldHTML(ty, { ...f, showIf: null }, idx)}</div>`;
  const n = 'd_' + ty + '_' + f.k, full = f.full ? ' full' : '';
  if (f.t === 'num') return `<label class="field${full}"><span>${f.l}${f.hint ? ` <span class="field-hint">${f.hint}</span>` : ''}</span><input name="${n}" class="input" dir="ltr" inputmode="${f.dec ? 'decimal' : 'numeric'}" maxlength="8" placeholder="0"></label>`;
  if (f.t === 'numu') return `<div class="field"><span>${f.l}</span><div class="unit-input"><input name="${n}" class="input" dir="ltr" inputmode="decimal" maxlength="8" placeholder="${f.ph || '0'}" data-nostep aria-label="${f.l}"><div class="unit-seg" role="radiogroup">${f.units.map(([v, t], i) => `<label><input type="radio" name="${n}_unit" value="${v}"${i === 0 ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div></div></div>`;
  if (f.t === 'price') return `<div class="price-row"><span class="pr-n"></span><div class="pr-t"><b>${f.l}</b><small>${f.sub || ''}</small></div><label class="pr-in"><input name="${n}" class="input" dir="ltr" inputmode="decimal" maxlength="9" placeholder="0.00" data-nostep aria-label="${f.l}"><span>ر.س</span></label></div>`;
  if (f.t === 'switch') return `<label class="sw-row"><span class="sw-t"><b>${f.l}</b><small data-swtxt>لا</small></span><input type="checkbox" name="${n}" class="sw"></label>`;
  if (f.t === 'tiles') return `${f.lab ? `<span class="qa-q tiles-l">${f.l}</span>` : ''}<div class="tiles">${f.opts.map(([v, t]) => `<label class="tile"><input type="checkbox" name="${n}" value="${v}"><span>${t}</span></label>`).join('')}</div>`;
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
  const byK = k => d.fields.find(f => f.k === k);
  const body = d.groups
    ? `<div class="sub-stack">${d.groups.map(g => `<section class="sub-card${g.half ? ' half' : ''}"><header><div><h4>${g.title}</h4>${g.sub ? `<p>${g.sub}</p>` : ''}</div>${g.badge ? `<span class="sub-badge">${g.badge}</span>` : ''}</header>
        <div class="${g.list ? 'price-list' : g.half ? 'sub-body' : 'form-grid'}">${g.keys.map((k, i) => detailFieldHTML(ty, byK(k), i + 1)).join('')}</div></section>`).join('')}</div>`
    : `<div class="form-grid">${d.fields.filter(f => f.t === 'num' || f.t === 'text').map(f => detailFieldHTML(ty, f)).join('')}</div>
            <div class="qa-grid">${d.fields.filter(f => f.t === 'seg').map(f => detailFieldHTML(ty, f)).join('')}</div>
            <div class="form-grid" style="margin-top:14px">${d.fields.filter(f => f.t === 'chips' || f.t === 'tog').map(f => detailFieldHTML(ty, f)).join('')}</div>`;
  return `
        <section class="card fac-card${d.groups ? ' plain-card' : ''}" data-tcard="${ty}" hidden>
          <header class="card-head"><div><h3>${d.title}</h3><p>${d.sub}</p></div></header>
          <div class="card-body">${body}</div>
        </section>`;
};
const readNum = (raw, dec) => { const v = normDigits(raw).replace(/\s+/g, ''); return v === '' ? null : (dec ? /^\d+(\.\d+)?$/ : /^\d+$/).test(v) ? Number(v) : NaN; };
const readDetails = (form, ty) => {
  const out = {};
  for (const f of TYPE_DETAILS[ty].fields) {
    const n = 'd_' + ty + '_' + f.k;
    if (!form.querySelector('[name="' + n + '"]')) continue;
    if (f.showIf && !form.elements[condName(ty, f.showIf)]?.checked) { out[f.k] = null; continue; }
    if (f.t === 'num') out[f.k] = readNum(form.elements[n].value, f.dec);
    else if (f.t === 'numu') { out[f.k] = readNum(form.elements[n].value, true); out[f.k + '_unit'] = form.querySelector(`input[name="${n}_unit"]:checked`)?.value || null; }
    else if (f.t === 'price') out[f.k] = readNum(form.elements[n].value, true);
    else if (f.t === 'switch') out[f.k] = form.elements[n].checked ? 'yes' : 'no';
    else if (f.t === 'text') out[f.k] = form.elements[n].value.trim() || null;
    else if (f.t === 'seg') out[f.k] = form.querySelector('input[name="' + n + '"]:checked')?.value || null;
    else if (f.t === 'chips' || f.t === 'tiles') out[f.k] = $$('input[name="' + n + '"]:checked', form).map(x => x.value);
    else out[f.k] = form.elements[n].checked;
  }
  return out;
};
const fillDetails = (form, ty, d) => {
  d = d || {};
  for (const f of TYPE_DETAILS[ty].fields) {
    const n = 'd_' + ty + '_' + f.k, v = d[f.k];
    if (!form.querySelector('[name="' + n + '"]')) continue;
    if (f.t === 'num' || f.t === 'text' || f.t === 'price') form.elements[n].value = v ?? '';
    else if (f.t === 'numu') {
      form.elements[n].value = typeof v === 'number' ? v : '';
      const u = form.querySelector(`input[name="${n}_unit"][value="${d[f.k + '_unit'] || f.units[0][0]}"]`);
      if (u) u.checked = true;
    } else if (f.t === 'switch') form.elements[n].checked = v === 'yes' || v === true;
    else if (f.t === 'seg') $$('input[name="' + n + '"]', form).forEach(x => { x.checked = v != null && x.value === String(v); });
    else if (f.t === 'chips' || f.t === 'tiles') $$('input[name="' + n + '"]', form).forEach(x => { x.checked = (v || []).includes(x.value); });
    else form.elements[n].checked = !!v;
  }
  $$('.sw', form).forEach(syncSwitch);
  syncConds(form);
};
const syncSwitch = sw => { const t = sw.closest('.sw-row')?.querySelector('[data-swtxt]'); if (t) t.textContent = sw.checked ? 'نعم' : 'لا'; };
const syncConds = form => $$('[data-if]', form).forEach(el => { el.hidden = !form.elements[el.dataset.if]?.checked; });
const detailRowsHTML = (ty, d) => {
  d = d || {};
  const T = TYPE_DETAILS[ty], shown = T.groups ? new Set(T.groups.flatMap(g => g.keys)) : null;
  return T.fields.filter(f => !shown || shown.has(f.k)).map(f => {
    const v = d[f.k], opt = x => (f.opts || []).find(o => o[0] === String(x));
    let out = '';
    if (f.t === 'num') out = v == null ? '' : fmtNum(v) + (f.hint ? ' ' + f.hint : '');
    else if (f.t === 'numu') out = typeof v === 'number' ? `${fmtNum(v)} ${(f.units.find(u => u[0] === d[f.k + '_unit']) || f.units[0])[1]}` : esc(typeof v === 'string' ? v : '');
    else if (f.t === 'price') out = v == null ? '' : `${fmtNum(v)} ر.س`;
    else if (f.t === 'switch') out = v === 'yes' || v === true ? '<span class="tag green">نعم</span>' : v === 'no' || v === false ? '<span class="tag gray">لا</span>' : '';
    else if (f.t === 'text') out = esc(v || '');
    else if (f.t === 'seg') out = v && opt(v) ? esc(opt(v)[1]) : '';
    else if (f.t === 'chips' || f.t === 'tiles') out = (v || []).map(x => '<span class="tag">' + esc(opt(x) ? opt(x)[1] : x) + '</span>').join(' ');
    else out = v ? '<span class="tag green">نعم</span>' : '<span class="tag gray">لا</span>';
    return dvRow(f.l, out);
  }).join('');
};
const leadType = l => (l.facility_type === 'other' && l.facility_type_other ? l.facility_type_other : FACILITY_TYPES[l.facility_type] || 'مغسلة');
const todayStr = () => new Date().toISOString().slice(0, 10);
const dueLead = l => l.next_followup && l.next_followup <= todayStr() && leadSt(l.status) !== 'rejected' && !leadClient(l);
