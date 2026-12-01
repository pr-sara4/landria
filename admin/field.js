'use strict';
/* =====================================================
   الرصد الميداني — الباحث ينزل ويرصد المغاسل، والمدير يتابع الأداء
   الباحث (field) يشوف رصداته بس. من عنده (research) يشوف الكل.
   ===================================================== */

const leadPhoneOk = p => /^(05\d{8}|\+?9665\d{8}|0?1[1-7]\d{7}|\+?9661[1-7]\d{7})$/.test(p);
const starsHTML = n => `<span class="stars" aria-label="${n || 0} من 5">${[1, 2, 3, 4, 5].map(i => `<span class="${i <= (n || 0) ? 'on' : ''}">${icon('star')}</span>`).join('')}</span>`;
// بيانات خاصة بكل نوع منشأة (تتخزن في field_leads.details)
const YN = [['', 'غير محدد'], ['yes', 'نعم'], ['no', 'لا']];
const FREQ = [['', 'غير محدد'], ['daily', 'يومي'], ['weekly', 'أسبوعي'], ['as_needed', 'حسب الطلب']];
const WANT = [['', 'غير محدد'], ['yes', 'نعم'], ['no', 'لا'], ['maybe', 'محتمل']];
const BEST_TIME = [['morning', 'الصباح'], ['noon', 'الظهر'], ['evening', 'المساء']];
// أسئلة مشتركة بين الأنواع (الغسيل الحالي، المشاكل، الرغبة)
const Q = {
  inhouse: { t: 'switch', k: 'inhouse', l: 'يوجد غسيل داخلي' },
  external: { t: 'switch', k: 'external', l: 'يتعامل مع مغسلة خارجية' },
  current_price: { t: 'numu', k: 'current_price', l: 'كم يدفعون حاليًا؟', units: [['piece', 'ر.س للقطعة'], ['month', 'ر.س بالشهر']], max: 10000000, ph: '0', showIf: 'external' },
  pains: { t: 'tiles', k: 'pains', l: 'وش مشكلتهم مع المغسلة الحالية؟', showIf: 'external', lab: 1,
    opts: [['delay', 'التأخير'], ['damage', 'تلف القطع'], ['lost', 'فقدان قطع'], ['price', 'السعر'], ['quality', 'النظافة والجودة'], ['contact', 'صعوبة التواصل']] },
  freq: { t: 'seg', k: 'freq', l: 'عدد مرات الغسيل', opts: FREQ },
  volume: { t: 'num', k: 'volume', l: 'كمية الغسيل الأسبوعية', hint: 'قطعة تقريبًا', max: 1000000 },
  contract: { t: 'switch', k: 'contract', l: 'يوجد عقد حالي' },
  wants_new: { t: 'seg', k: 'wants_new', l: 'هل يرغب بالتعامل مع مغسلة جديدة؟', opts: WANT },
};
const TYPE_DETAILS = {
  hotel: { title: 'بيانات الفندق', sub: 'حجم الفندق وكيف يغسل حاليًا. كل الخانات اختيارية.', groups: [
    { title: 'حجم الفندق', sub: 'التصنيف وعدد الغرف والإشغال.', keys: ['stars', 'rooms', 'staff', 'occupancy_range'] },
    { title: 'الغسيل حاليًا', sub: 'كيف يغسلون اليوم.', half: 1, keys: ['inhouse', 'inhouse_note', 'external', 'current_price', 'pains', 'freq'] },
    { title: 'نوع المفروشات', sub: 'اختر كل اللي عندهم.', half: 1, keys: ['linen'] },
  ], fields: [
    { t: 'seg', k: 'stars', l: 'تصنيف الفندق', opts: [['1', 'نجمة'], ['2', 'نجمتين'], ['3', '3 نجوم'], ['4', '4 نجوم'], ['5', '5 نجوم']] },
    { t: 'num', k: 'rooms', l: 'عدد الغرف', max: 5000 },
    { t: 'num', k: 'staff', l: 'عدد الموظفين', hint: 'تقريبي', max: 20000 },
    { t: 'seg', k: 'occupancy_range', l: 'نسبة الإشغال التقريبية', opts: [['low', 'أقل من 50%'], ['mid', '50% – 80%'], ['high', 'أكثر من 80%']] },
    { ...Q.inhouse, l: 'يوجد قسم غسيل داخلي' },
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
    { title: 'وش يحتاجون', sub: 'اختر كل اللي يحتاجونه.', half: 1, keys: ['needs', 'sanitize', 'after_close', 'close_time', 'contract', 'wants_new'] },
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
    { title: 'وش يحتاجون', sub: 'اختر كل اللي يحتاجونه.', half: 1, keys: ['needs', 'infection_cert', 'contract', 'wants_new'] },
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
    { title: 'وش يحتاجون', sub: 'اختر كل اللي يحتاجونه.', half: 1, keys: ['needs', 'contract', 'wants_new'] },
  ], fields: [
    { t: 'num', k: 'chairs', l: 'عدد الكراسي والغرف', max: 500 }, { t: 'num', k: 'staff', l: 'عدد الموظفين', max: 2000 },
    Q.inhouse, Q.external, Q.current_price, Q.pains, Q.volume, Q.freq,
    { t: 'tiles', k: 'needs', l: 'وش يحتاجون', opts: [['towels', 'مناشف'], ['robes', 'أرواب'], ['capes', 'أغطية القص'], ['sheets', 'شراشف المساج'], ['uniforms', 'زي الموظفين']] },
    Q.contract, Q.wants_new] },
  gym: { title: 'بيانات النادي الرياضي', sub: 'الحجم وكيف يغسلون حاليًا. كل الخانات اختيارية.', groups: [
    { title: 'الحجم', sub: 'المشتركين والموظفين.', keys: ['members', 'staff'] },
    { title: 'الغسيل حاليًا', sub: 'كيف يغسلون اليوم.', half: 1, keys: ['inhouse', 'external', 'current_price', 'pains', 'volume', 'freq'] },
    { title: 'وش يحتاجون', sub: 'اختر كل اللي يحتاجونه.', half: 1, keys: ['needs', 'contract', 'wants_new'] },
  ], fields: [
    { t: 'num', k: 'members', l: 'عدد المشتركين', hint: 'تقريبي', max: 100000 }, { t: 'num', k: 'staff', l: 'عدد الموظفين', max: 2000 },
    Q.inhouse, Q.external, Q.current_price, Q.pains, Q.volume, Q.freq,
    { t: 'tiles', k: 'needs', l: 'وش يحتاجون', opts: [['towels', 'مناشف'], ['robes', 'أرواب'], ['uniforms', 'زي الموظفين'], ['mats', 'أغطية الأجهزة والفرش']] },
    Q.contract, Q.wants_new] },
  laundry: { title: 'التعامل والأسعار', sub: 'شروط التعامل وأسعار الخدمات إن وُجدت. كل الخانات اختيارية.', groups: [
    { title: 'شروط التعامل', sub: 'متى يُسلَّم الطلب، وأقل طلب تقبله المغسلة.', keys: ['turnaround', 'min_order'] },
    { title: 'قائمة الأسعار', sub: 'سعر القطعة لكل نوع. اترك الخانة فاضية إذا الخدمة غير متوفرة.', badge: 'الأسعار بالريال السعودي', list: 1,
      keys: ['price_sheet', 'price_towel', 'price_blanket', 'price_pillow', 'price_tablecloth', 'price_uniform', 'price_kg', 'delivery_fee', 'price_monthly'] },
    { title: 'العقود والمنشآت', keys: ['corp_contracts', 'corp_clients', 'special_prices', 'special_prices_note'], half: 1 },
    { title: 'طرق الدفع', sub: 'اختر كل الطرق المقبولة.', keys: ['payment'], half: 1 },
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
    { t: 'price', k: 'delivery_fee', l: 'رسوم التوصيل', sub: 'لكل طلب (لأن عندها توصيل)', max: 100000, showIf: '@has_delivery' },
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
const dueLead = l => l.next_followup && l.next_followup <= todayStr() && !['signed', 'rejected'].includes(l.status);

Pages.leads = {
  icon: 'target',
  group: 'النمو',
  title: () => 'جميع المنشآت',
  sub: () => (has('research') ? 'المنشآت اللي سجّلها الباحثون في زياراتهم الميدانية وحالة كل واحدة' : 'المنشآت اللي سجّلتها، ومتابعاتك'),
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
    box.innerHTML = (wait.length ? `<div class="obx-bar">${icon('clock')}<span><b>${fmtNum(wait.length)}</b> ${wait.length === 1 ? 'منشأة محفوظة' : 'منشآت محفوظة'} على جهازك ${navigator.onLine ? 'وجاري إرسالها' : 'وبتنرسل لحالها أول ما يرجع النت'}:
        ${wait.slice(0, 3).map(x => `«${esc(x.row.name)}»`).join('، ')}${wait.length > 3 ? ' …' : ''}</span>
        <button type="button" class="btn btn-light btn-sm" id="obxSend">${icon('refresh')}أرسل الحين</button></div>` : '')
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
      if (!await confirmAsk('حذف المنشأة من الجهاز؟', `«${x.row.name}» ما انرسلت للنظام، وبتنحذف من جهازك مع صورها.`, 'حذف')) return;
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
    return this.rows.filter(l => (!f.status || (f.status === 'no') === (l.status === 'rejected')) && (!f.type || (l.facility_type || 'laundry') === f.type) && (!f.by || l.created_by === f.by)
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
    const signed = done.filter(l => l.status === 'signed');
    const kpis = [
      kpi({ ic: 'target', label: 'جميع المنشآت', value: fmtNum(done.length), foot: `${fmtNum(done.filter(l => Date.parse(l.created_at) >= today.getTime()).length)} اليوم · ${fmtNum(done.filter(l => Date.parse(l.created_at) >= weekAgo).length)} هذا الأسبوع`, tone: ['#e0f2fe', '#0369a1'] }),
      kpi({ ic: 'clock', label: 'مسودات ناقصة', value: fmtNum(drafts), foot: drafts ? `<button type="button" class="link-btn" id="kDrafts" style="padding:0;min-height:0">${f.draft ? 'اعرض الكل' : 'اعرضها وكمّلها'}</button>` : 'ما عندك شي ناقص', tone: drafts ? ['#fdf1dc', '#a35b00'] : ['#e6f6e6', '#1d7a3a'] }),
      kpi({ ic: 'pin', label: 'الأحياء اللي زرتها', value: fmtNum(dists.size), foot: lastD ? `آخرها: حي ${esc(lastD)} · ${fmtNum(weekD)} هذا الأسبوع` : 'ما زرت أحياء بعد', tone: ['#ede9fe', '#6d28d9'] }),
      kpi({ ic: 'checkCircle', label: 'انضمت لاندريا', value: fmtNum(signed.length), foot: `${fmtNum(signed.filter(l => Date.parse(l.updated_at || l.created_at) >= monthStart).length)} هذا الشهر`, tone: ['#e6f6e6', '#1d7a3a'] }),
    ].join('');

    const statusOpts = [['yes', 'مهتم'], ['no', 'غير مهتم']].map(([k, t]) => `<option value="${k}"${f.status === k ? ' selected' : ''}>${t}</option>`).join('');
    const kindOpts = ['laundry', 'hotel', 'furnished_apartments', 'restaurant', 'hospital', 'salon', 'gym', 'other'].map(k => `<option value="${k}"${f.type === k ? ' selected' : ''}>${FACILITY_TYPES[k]}</option>`).join('');
    const byOpts = [...this.names].filter(([id]) => rows.some(l => l.created_by === id)).map(([id, n]) => `<option value="${id}"${f.by === id ? ' selected' : ''}>${esc(n)}</option>`).join('');

    const body = shown.map(l => `<tr${sel.has(l.id) ? ' class="row-sel"' : ''}>
      ${canDel ? `<td class="sel-cell"><input type="checkbox" class="sel-box" data-sel="${l.id}"${sel.has(l.id) ? ' checked' : ''} aria-label="تحديد ${esc(l.name)}"></td>` : ''}
      <td><span class="cell-name">${esc(l.name)}${l.filled_by_facility ? ' <span class="tag blue">عبّتها المنشأة</span>' : ''}${l.is_draft ? ' <span class="tag amber">مسودة</span>' : ''}</span><span class="sub-cell">${l.cr_number ? `س.ت <span dir="ltr">${esc(l.cr_number)}</span>` : esc(l.owner_name || '')}</span></td>
      <td data-label="الجوال">${telLink(l.phone)}</td>
      <td data-label="الحي">${esc(l.district || '—')}</td>
      <td>${l.status === 'signed' ? leadBadge(l.status) : l.status === 'rejected' ? '<span class="badge off">غير مهتم</span>' : '<span class="badge done">مهتم</span>'}</td>
      <td data-label="النوع"><span class="tag gray">${esc(leadType(l))}</span>${(l.facility_type || 'laundry') === 'laundry' && LEAD_KIND[l.kind] ? `<span class="sub-cell">${esc(LEAD_KIND[l.kind])}</span>` : ''}</td>
      <td data-label="الطاقة" class="num">${l.machines != null ? `${l.machines} مغاسل` : '—'}${l.capacity_kg ? `<span class="sub-cell">${fmtNum(l.capacity_kg)} كجم/يوم</span>` : ''}</td>
      ${researcher ? `<td data-label="الباحث">${esc(this.names.get(l.created_by) || '—')}</td>` : ''}
      <td data-label="تاريخ التسجيل" class="h-date">${fmtDateTime(Date.parse(l.created_at))}</td>
      <td><button type="button" class="btn-details" data-id="${l.id}">التفاصيل${icon('chevron')}</button></td></tr>`).join('');

    this.el.innerHTML = `
      <div id="lOutbox"></div>
      ${this.offline ? '<div class="obx-bar bad"><span>ما فيه اتصال بالنت. القائمة هذي آخر نسخة وصلتك، وتقدر تسجّل منشآت جديدة وتنرسل لحالها لما يرجع النت.</span></div>' : ''}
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
          : emptyHTML('target', rows.length ? 'ما فيه نتائج' : 'ما فيه منشآت مسجلة بعد', rows.length ? 'غيّر البحث أو الفلتر' : 'اضغط «تسجيل منشأة جديدة» وسجّل أول منشأة')}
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
    $('#lCsv', this.el)?.addEventListener('click', () => downloadCSV(`landria-leads-${todayStr()}.csv`,
      ['المغسلة', 'السجل التجاري', 'اسم السجل', 'الرقم الضريبي', 'المدير المفوض', 'جوال المدير', 'إيميل المدير', 'المسؤول', 'المسمى', 'جوال المسؤول', 'إيميل المسؤول', 'الحي', 'الشارع', 'رقم المبنى', 'الرمز البريدي', 'الرقم الإضافي', 'النوع', 'الحالة', 'الماكينات', 'الطاقة كجم/يوم', 'العمال', 'تخدم فنادق', 'توصيل', 'ترخيص', 'مستوى الأسعار', 'التقييم', 'المتابعة', 'الباحث', 'تاريخ الرصد', 'ملاحظات'],
      all.map(l => [l.name, l.cr_number, l.cr_name, l.vat_number, l.manager_name, l.manager_phone, l.manager_email, l.contact_name, l.contact_title, l.contact_phone, l.contact_email, l.district, l.street, l.building_no, l.postal_code, l.additional_no, LEAD_KIND[l.kind], LEAD_STATUS[l.status][0], l.machines, l.capacity_kg, l.employees,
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
    <div class="dv-actions" style="margin-top:14px;padding-top:0;border:0">${mapLink(l.lat, l.lng, 'افتح الموقع')}
      <button type="button" class="btn btn-light btn-sm" id="btnEditLead">${icon('edit')}تعديل البيانات</button>
      ${has('research') && !l.is_draft && l.status !== 'rejected' && !l.details?.account_id ? `<button type="button" class="btn btn-primary btn-sm" id="btnConvert">${icon('checkCircle')}حوّل لعميل في لاندريا</button>` : ''}
      ${l.details?.account_username ? `<span class="tag green">${icon('checkCircle')}صار عميل: <span dir="ltr">@${esc(l.details.account_username)}</span></span>` : ''}</div>

    ${l.status === 'rejected' ? `<div class="dv-sec"><h4>${icon('clipboard')}تسجيل زيارة أو متابعة</h4>
      <p class="field-hint" style="margin:-4px 0 10px">المنشأة كانت غير مهتمة. لو رجعت تابعت معها وصارت مهتمة، سجّل المتابعة هنا.</p>
      <form class="log-form" id="formLog" novalidate>
        <div class="row">
          <label class="field"><span>النوع</span><select name="kind" class="input"><option value="visit">زيارة ميدانية</option><option value="call">اتصال</option><option value="note">ملاحظة</option></select></label>
          <label class="field"><span>الحالة بعد هذي المتابعة</span><select name="status" class="input"><option value="interested">مهتم</option><option value="rejected">غير مهتم</option></select></label>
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
  if (!form) return;   // تسجيل المتابعة بس للمنشأة غير المهتمة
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

/* ============ تحويل المنشأة المرصودة لعميل في لاندريا (حساب + بيانات + أول فرع) ============ */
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
    openView(`<div class="dlg-head"><h2>بيانات ناقصة</h2><p>عشان تتحول «${esc(l.name)}» لعميل في لاندريا، كمّل هذي البيانات أول:</p></div>
      <ul class="conv-miss">${miss.map(m => `<li>${esc(m)}</li>`).join('')}</ul>
      <div class="dv-actions"><button type="button" class="btn btn-primary" id="cvEdit">${icon('edit')}كمّل البيانات</button><button type="button" class="btn btn-light" data-close>إغلاق</button></div>`);
    $('#cvEdit').onclick = () => { $('#dlgView').close(); openLeadForm(l); };
    return;
  }
  const pass = typeof genPassword === 'function' ? genPassword() : Math.random().toString(36).slice(2, 12);
  openView(`
    <form id="formConvert" novalidate>
      <header class="dlg-head"><h2>حوّل «${esc(l.name)}» لعميل</h2>
        <p>ينفتح لها حساب في ${l.facility_type === 'laundry' ? 'تطبيق المغاسل' : 'بوابة المنشآت'} ببياناتها المسجلة، وفرعها الأول من العنوان والموقع. أعطوا العميل بيانات الدخول.</p></header>
      <div class="form-grid">
        <label class="field"><span>اسم المستخدم * <span class="field-hint">إنجليزي صغير وأرقام</span></span><input name="username" class="input" dir="ltr" maxlength="32" autocapitalize="none" placeholder="مثال: alnakheel-hotel"></label>
        <label class="field"><span>كلمة المرور *</span><input name="password" class="input" dir="ltr" maxlength="72" value="${esc(pass)}"></label>
      </div>
      <p class="form-error" hidden></p>
      <div class="dlg-actions" style="margin-top:16px">
        <button type="submit" class="btn btn-primary">${icon('checkCircle')}افتح الحساب</button>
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
        const url = l.facility_type === 'laundry' ? 'landry/index.html' : 'hotel/index.html';
        $('#viewBody').innerHTML = `
          <div class="dlg-head"><h2>صارت «${esc(l.name)}» عميل في لاندريا ✓</h2><p>أعطوهم بيانات الدخول، وكلمة المرور ما تنعرض مرة ثانية.</p></div>
          <dl class="dv-grid" style="margin-top:14px">${dvRow('اسم المستخدم', `<b dir="ltr">${esc(username)}</b>`)}${dvRow('كلمة المرور', `<b dir="ltr">${esc(password)}</b>`)}</dl>
          <div class="dv-actions"><button type="button" class="btn btn-primary" id="cvCopy">${icon('copy')}نسخ البيانات</button><button type="button" class="btn btn-light" data-close>إغلاق</button></div>`;
        $('#cvCopy').onclick = () => copyText(`لاندريا — ${l.name}\nاسم المستخدم: ${username}\nكلمة المرور: ${password}\n(${url})`).then(() => toast('تم النسخ ✓'));
      } catch (ex) {
        if (errCode(ex) === 'USERNAME_TAKEN') showFieldErrors(form, [{ name: 'username', msg: ERRORS.USERNAME_TAKEN }], err);
        else { err.textContent = errText(ex); err.hidden = false; }
      }
    });
  };
}

/* ============ نموذج رصد مغسلة (جديد / تعديل) ============ */
/* ============ العمل بدون نت: صندوق صادر على الجهاز ============
   المنشأة اللي تنرسل والنت مقطوع (وصورها) تنحفظ في IndexedDB على جهاز الباحث،
   وتنرسل لحالها أول ما يرجع النت (أو كل دقيقة، أو من زر «أرسل الحين») */
const OBX = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('landria-outbox', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('leads', { keyPath: 'key', autoIncrement: true }); r.result.createObjectStore('photos'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => { dbp = null; rej(r.error); };
  }));
  const run = async (store, mode, fn) => {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req?.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  };
  return {
    putPhoto: (path, blob) => run('photos', 'readwrite', s => s.put(blob, path)),
    getPhoto: path => run('photos', 'readonly', s => s.get(path)),
    delPhoto: path => run('photos', 'readwrite', s => s.delete(path)),
    addLead: job => run('leads', 'readwrite', s => s.add(job)),
    putLead: job => run('leads', 'readwrite', s => s.put(job)),
    delLead: key => run('leads', 'readwrite', s => s.delete(key)),
    leads: async () => { try { return (await run('leads', 'readonly', s => s.getAll())).filter(x => x.user === me?.id); } catch { return []; } },
  };
})();

// خطأ بسبب النت (مو بسبب البيانات)
const isNetErr = e => !navigator.onLine || /failed to fetch|networkerror|load failed|network request failed|offline/i.test(String(e?.message || e || ''));

// يرفع الصور اللي انحفظت على الجهاز بدون نت
async function uploadPending(files) {
  for (const x of files || []) {
    if (!x.pending) continue;
    const blob = await OBX.getPhoto(x.path).catch(() => null);
    if (blob) {
      const { error } = await db.storage.from('lead-files').upload(x.path, blob, { contentType: 'image/jpeg' }).catch(e => ({ error: e }));
      if (error && !/already exists|duplicate/i.test(String(error.message))) throw error;
      await OBX.delPhoto(x.path).catch(() => {});
    }
    delete x.pending;
  }
}

// حفظ المنشأة في النظام (من الصفحة الحين، أو من صندوق الصادر بعدين)
async function saveLead(job) {
  const { row } = job;
  await uploadPending(row.details?.files);
  if (job.editId) {
    const { error } = await db.from('field_leads').update(row).eq('id', job.editId);
    if (error) throw error;
  } else {
    const { data, error } = await db.from('field_leads').insert({ ...row, created_by: me.id }).select('id').single();
    if (error) throw error;
    job.editId = data.id;   // لو انقطع النت بعدها: المرة الجاية تعديل، مو منشأة مكررة
  }
  const id = job.editId;
  if (job.event?.kind === 'visit') await db.from('lead_events').insert({ lead_id: id, by_user: me.id, kind: 'visit', note: job.event.note, status_after: row.status });
  else if (job.event?.kind === 'status') await rpc(db, 'lead_log', { p_lead: id, p_kind: 'status', p_note: null, p_status: row.status, p_followup: null });
  job.event = null;
  if (job.removed?.length) { db.storage.from('lead-files').remove(job.removed); job.removed = []; }
  return id;
}

// يرسل اللي في صندوق الصادر
let obxBusy = false;
async function flushOutbox() {
  if (obxBusy || !me || !navigator.onLine) return;
  obxBusy = true;
  let sent = 0;
  try {
    for (const job of (await OBX.leads()).filter(x => !x.error)) {
      try {
        await saveLead(job);
        await OBX.delLead(job.key);
        sent++;
      } catch (ex) {
        if (isNetErr(ex)) { await OBX.putLead(job).catch(() => {}); break; }
        // مشكلة في البيانات (مثلًا السجل مسجّل قبل): تبقى على الجهاز ويعدّلها الباحث
        job.error = /field_leads_cr_unique|duplicate key/i.test(String(ex?.message)) ? 'السجل التجاري هذا مسجّل قبل' : errText(ex);
        await OBX.putLead(job).catch(() => {});
      }
    }
  } finally { obxBusy = false; }
  if (sent) toast(`انرسلت ${fmtNum(sent)} ${sent === 1 ? 'منشأة كانت محفوظة' : 'منشآت كانت محفوظة'} على جهازك ✓`);
  const pg = Pages.leads;
  if (pg?.el?.isConnected && location.hash.startsWith('#leads')) { if (sent) pg.refresh().catch(() => {}); else pg.drawOutbox(); }
}
window.addEventListener('online', () => flushOutbox());
setInterval(() => flushOutbox(), 60000);

// نفس بيانات تسجيل المنشأة (أقسام التسجيل نفسها)، وكلها إجبارية
let ldPicker = null;
let ldFiles = [], ldRemoved = [];
const fmtSize = n => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' ميغا' : Math.max(1, Math.round(n / 1024)) + ' كيلو');
// صور المنشأة: تصوير مباشر من الكاميرا بس (بدون رفع من المعرض أو الملفات)
const MAX_PHOTOS = 12;
// مستندات قديمة (قبل ما تصير صور بس) تنعرض باسمها
const LEAD_DOCS = [['cr', 'السجل التجاري'], ['address', 'شهادة العنوان الوطني'], ['vat', 'شهادة الضريبة'], ['photo', 'صورة المنشأة']];
const docLabel = k => (LEAD_DOCS.find(d => d[0] === k) || [0, 'مرفق'])[1];
const ldThumbs = new Map();   // path → رابط العرض (ما ينحفظ مع البيانات)
async function loadThumbs() {
  // صور محفوظة على الجهاز (انصوّرت بدون نت): نعرضها من الجهاز
  for (const x of ldFiles.filter(x => x.pending && !ldThumbs.has(x.path))) {
    ldThumbs.set(x.path, '');
    OBX.getPhoto(x.path).then(b => { if (b) { ldThumbs.set(x.path, URL.createObjectURL(b)); renderFiles(); } }).catch(() => {});
  }
  const need = ldFiles.filter(x => !x.pending && (x.type || '').startsWith('image/') && !ldThumbs.has(x.path)).map(x => x.path);
  if (!need.length || !navigator.onLine) return;
  need.forEach(p => ldThumbs.set(p, ''));
  const { data } = await db.storage.from('lead-files').createSignedUrls(need, 3600);
  (data || []).forEach(d => d.signedUrl && ldThumbs.set(d.path, d.signedUrl));
  renderFiles();
}
function renderFiles() {
  const box = $('#ldDocs');
  if (!box) return;
  const full = ldFiles.length >= MAX_PHOTOS;
  box.innerHTML = `<div class="photo-grid">${ldFiles.map((x, i) => {
    const u = ldThumbs.get(x.path);
    const isImg = (x.type || '').startsWith('image/');
    return `<figure class="photo-tile${isImg ? '' : ' doc'}">
      ${isImg ? (u ? `<img src="${esc(u)}" alt="صورة ${i + 1}">` : `<span class="photo-ph">${icon('camera')}</span>`)
        : `<span class="photo-ph">${icon('clipboard')}<small>${esc(x.doc && x.doc !== 'photo' ? docLabel(x.doc) : x.name)}</small></span>`}
      <button type="button" class="photo-rm" data-rmf="${i}" aria-label="حذف الصورة ${i + 1}" title="حذف">${icon('x')}</button>
    </figure>`;
  }).join('')}
    ${full ? '' : `<button type="button" class="photo-add" id="ldShoot">${icon('camera')}<b>تصوير</b><small>${ldFiles.length ? `${ldFiles.length} من ${MAX_PHOTOS}` : 'من الكاميرا'}</small></button>`}
  </div>`;
  $$('[data-rmf]', box).forEach(b => {
    b.onclick = () => {
      const x = ldFiles.splice(Number(b.dataset.rmf), 1)[0];
      if (x.pending) OBX.delPhoto(x.path).catch(() => {});
      else if (x.fresh) db.storage.from('lead-files').remove([x.path]); else ldRemoved.push(x.path);
      renderFiles();
    };
  });
  $('#ldShoot', box)?.addEventListener('click', openLeadCamera);
  loadThumbs();
  const f = $('#formLead');
  if (f && f._steps) f._steps();
}

// رفع صورة من الكاميرا
async function uploadLeadPhoto(blob) {
  const msg = $('#ldFileMsg');
  if (ldFiles.length >= MAX_PHOTOS) { msg.textContent = `الحد ${MAX_PHOTOS} صورة`; return false; }
  const path = `${me.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const n = ldFiles.length + 1;
  msg.textContent = `جاري رفع الصورة ${n}…`;
  const { error } = navigator.onLine
    ? await db.storage.from('lead-files').upload(path, blob, { contentType: 'image/jpeg' }).catch(e => ({ error: e }))
    : { error: new Error('offline') };
  // النت مقطوع: الصورة تنحفظ على الجهاز وتنرفع لما يرجع
  let pending = false;
  if (error) {
    if (!isNetErr(error)) { msg.textContent = `ما انرفعت الصورة: ${errText(error)}`; return false; }
    try { await OBX.putPhoto(path, blob); pending = true; } catch { msg.textContent = 'ما فيه نت، وما قدرنا نحفظ الصورة على الجهاز'; return false; }
  }
  ldThumbs.set(path, URL.createObjectURL(blob));
  ldFiles.push({ path, name: `صورة ${n}.jpg`, size: blob.size, type: 'image/jpeg', doc: 'photo', fresh: true, ...(pending ? { pending: true } : {}) });
  msg.textContent = pending ? 'ما فيه نت: الصورة محفوظة على جهازك وبتنرفع لحالها لما يرجع النت' : '';
  renderFiles();
  return true;
}

// الكاميرا داخل الصفحة (getUserMedia). لو المتصفح ما يدعمها: كاميرا الجوال مباشرة (capture)
let camStream = null;
function stopLeadCamera() {
  camStream?.getTracks().forEach(t => t.stop());
  camStream = null;
}
async function openLeadCamera() {
  const msg = $('#ldFileMsg');
  msg.textContent = '';
  if (!navigator.mediaDevices?.getUserMedia) { $('#ldCapture').click(); return; }
  let dlg = $('#dlgCam');
  if (!dlg) {
    document.body.insertAdjacentHTML('beforeend', `
      <dialog id="dlgCam" class="dialog cam-dlg" aria-label="تصوير المنشأة">
        <div class="cam-view"><video id="camVideo" playsinline muted></video><div class="cam-flash"></div>
          <span class="cam-count" id="camCount"></span></div>
        <div class="cam-bar">
          <button type="button" class="btn btn-light" id="camDone">تم</button>
          <button type="button" class="cam-shutter" id="camShot" aria-label="التقاط صورة"></button>
          <button type="button" class="icon-btn cam-flip" id="camFlip" aria-label="تبديل الكاميرا" title="تبديل الكاميرا">${icon('refresh')}</button>
        </div>
      </dialog>`);
    dlg = $('#dlgCam');
    dlg.addEventListener('close', stopLeadCamera);
    $('#camDone').onclick = () => dlg.close();
    $('#camShot').onclick = async () => {
      const v = $('#camVideo');
      if (!v.videoWidth) return;
      const k = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      dlg.classList.remove('shot'); void dlg.offsetWidth; dlg.classList.add('shot');
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
      const b = $('#camShot');
      b.disabled = true;
      const ok = blob && await uploadLeadPhoto(blob);
      b.disabled = false;
      camCountText();
      if (ok && ldFiles.length >= MAX_PHOTOS) dlg.close();
    };
    $('#camFlip').onclick = () => startLeadCamera(dlg.dataset.face === 'user' ? 'environment' : 'user');
  }
  const camCountText = () => { $('#camCount').textContent = ldFiles.length ? `${ldFiles.length} صورة` : ''; };
  camCountText();
  if (await startLeadCamera('environment')) dlg.showModal();
}
async function startLeadCamera(face) {
  const dlg = $('#dlgCam'), msg = $('#ldFileMsg');
  stopLeadCamera();
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: face }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  } catch (e) {
    msg.textContent = e?.name === 'NotAllowedError' ? 'المتصفح ما سمح بالكاميرا: اسمح للموقع يستخدم الكاميرا من إعدادات المتصفح وجرّب مرة ثانية'
      : e?.name === 'NotFoundError' ? 'ما فيه كاميرا في هالجهاز' : 'ما قدرنا نفتح الكاميرا';
    if (dlg.open) dlg.close();
    return false;
  }
  dlg.dataset.face = face;
  const v = $('#camVideo');
  v.srcObject = camStream;
  await v.play().catch(() => {});
  return true;
}
let ldAutofill = null;

function buildLeadForm(host) {
  host.innerHTML = `
      <form id="formLead" class="lead-page" novalidate>
        <div class="lead-layout lead-wizard">
          <aside class="ld-side">
            <nav class="ld-steps" id="ldSteps" aria-label="خطوات التسجيل"></nav>
            <div class="ld-info">${icon('bulb')}<p>تقدر تحفظ المنشأة كمسودة وترجع تكمّلها لاحقًا من «جميع المنشآت».</p></div>
          </aside>
          <div class="lead-main">
          <div class="auto-banner" id="ldAutoBanner" hidden></div>
          <div class="pdf-fill" id="ldPdfBar">${icon('upload')}
            <span class="pdf-fill-t"><b>بيانات المنشأة عندك جاهزة؟</b> ارفع ملف PDF أو الصق النص، ونعبّي الخانات قدامك. اللي ما لقيناه يبقى فاضي تكمّله أو تحفظ مسودة.</span>
            <span class="pdf-fill-acts">
              <button type="button" class="btn btn-light btn-sm" id="ldPasteBtn">${icon('clipboard')}لصق نص</button>
              <label class="btn btn-light btn-sm">${icon('upload')}ملف PDF<input type="file" id="ldPdf" accept="application/pdf,.pdf" hidden></label>
            </span>
            <div class="pdf-paste" id="ldPasteBox" hidden>
              <textarea class="input" id="ldPasteText" rows="6" placeholder="الصق هنا بيانات المنشأة، مثلًا:
فندق الواحة
رقم السجل التجاري: 1010123456
الرقم الضريبي: 310123456700003
المدير المفوض: خالد · جوال: 0551234567"></textarea>
              <div class="pdf-paste-acts"><button type="button" class="btn btn-primary btn-sm" id="ldPasteFill">${icon('check')}عبّئ الخانات</button>
                <button type="button" class="link-btn" id="ldPasteCancel">إلغاء</button></div>
            </div>
            <p class="pdf-msg" id="ldPdfMsg" aria-live="polite"></p>
          </div>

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
            <div class="field full" hidden><span>تقييمك للجودة</span>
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
  if (cp) cp.textContent = 'اختر وش تبي تعبّي: المدير المفوض أو الشخص المسؤول.';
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
  fcards[0].querySelector('.card-head p').textContent = 'اختر نوع المنشأة، وهل هي مهتمة بالتعاقد مع لاندريا.';
  fcards[0].querySelector('.seg').insertAdjacentHTML('beforebegin', '<span class="qa-q" style="display:block;margin:14px 0 8px">هل المنشأة مهتمة؟</span>');
  fcards[0].querySelector('.card-body').insertAdjacentHTML('afterbegin', `
    <div class="field full"><span>نوع المنشأة *</span>
      <div class="seg seg-wrap" role="radiogroup" aria-label="نوع المنشأة">${['laundry', 'hotel', 'furnished_apartments', 'restaurant', 'hospital', 'salon', 'gym', 'other'].map((k, i) => `<label class="seg-opt"><input type="radio" name="ftype" value="${k}"${i === 0 ? ' checked' : ''}><span>${FACILITY_TYPES[k]}</span></label>`).join('')}</div></div>
    <label class="field full" id="ldOtherType" style="margin-top:12px" hidden><span>وش نوع المنشأة؟ *</span><input name="ftype_other" class="input" maxlength="40" placeholder="مثال: مستشفى، صالون، نادي رياضي"></label>`);
  // بيانات التواصل: اختيار وش تعبّي
  fcards[2].querySelector('.card-body').insertAdjacentHTML('afterbegin', `
    <div class="field" style="margin-bottom:14px"><span>وش تبي تعبّي؟</span>
      <div class="who-pick" role="group" aria-label="بيانات التواصل">
        <label class="who-opt"><input type="checkbox" name="who_mgr" checked><span>المدير المفوض</span></label>
        <label class="who-opt"><input type="checkbox" name="who_ct"><span>الشخص المسؤول</span></label></div></div>`);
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
    const ni = form.querySelector('input[name="interest"]:checked')?.value === 'no';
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

  // تعبئة الخانات من ملف PDF فيه بيانات المنشأة (pdf-read.js)
  const runFill = async (getData, emptyMsg) => {
    const msg = $('#ldPdfMsg');
    msg.className = 'pdf-msg';
    try {
      const { filled, kept } = fillLeadFormFromData(form, await getData(t => { msg.textContent = t; }));
      if (!filled.length) {
        msg.textContent = kept.length ? 'البيانات هذي موجودة في الخانات من قبل، ما غيّرنا شي.' : emptyMsg;
        msg.classList.add('bad');
        return;
      }
      const names = filled.map(k => SHEET_FIELD_NAMES[k]).filter(Boolean);
      msg.innerHTML = `${icon('checkCircle')}تعبّت ${fmtNum(filled.length)} ${filled.length === 1 ? 'خانة' : 'خانات'} (${esc(names.join('، '))}). الخانات المعبّاة ملوّنة، راجعها، والفاضية كمّلها أو احفظ مسودة${kept.length ? `. وما غيّرنا ${fmtNum(kept.length)} ${kept.length === 1 ? 'خانة كانت معبّاة' : 'خانات كانت معبّاة'}` : ''}.`;
      msg.classList.add('ok');
      return true;
    } catch (ex) { msg.textContent = ex.message || errText(ex); msg.classList.add('bad'); return false; }
  };
  $('#ldPdf').addEventListener('change', async e => {
    e.stopPropagation();
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    await runFill(async say => parseFacilitySheet(await pdfText(file, say)),
      'ما لقينا بيانات واضحة في الملف. لازم يكون فيه عناوين مثل «رقم السجل التجاري» و«الرقم الضريبي» و«الجوال».');
  });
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
      'ما لقينا بيانات واضحة في النص. اكتب كل معلومة مع عنوانها، مثل «الرقم الضريبي: …».');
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
    form.querySelector(`input[name="interest"][value="${lead.status === 'rejected' ? 'no' : 'yes'}"]`).checked = true;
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
    const shortAddr = val('short_address').toUpperCase().replace(/\s+/g, '');
    if (shortAddr && !/^[A-Z]{4}\d{4}$/.test(shortAddr)) errors.push({ name: 'short_address', msg: 'العنوان المختصر 4 حروف إنجليزية و4 أرقام، مثل RRRD2929' });
    const hasShort = /^[A-Z]{4}\d{4}$/.test(shortAddr);
    if (!ni) {
      if (!p) errors.push({ el: $('#ldMapWrap'), msg: 'حدد موقع المغسلة على الخريطة' });
      if (!dd.district) errors.push({ name: 'district', msg: 'اكتب الحي' });
      if (!dd.street) errors.push({ name: 'street', msg: 'اكتب الشارع' });
    }
    if (dd.b ? !/^\d{4}$/.test(dd.b) : !ni && !hasShort) errors.push({ name: 'building_no', msg: dd.b ? 'رقم المبنى 4 أرقام' : 'اكتب رقم المبنى' });
    if (dd.pc ? !/^\d{5}$/.test(dd.pc) : !ni && !hasShort) errors.push({ name: 'postal_code', msg: dd.pc ? 'الرمز البريدي 5 أرقام' : 'اكتب الرمز البريدي' });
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
      if (!brand) errors.push({ name: 'brand_name', msg: 'اكتب اسم العلامة التجارية عشان تحفظ المسودة' });
      for (const k of Object.keys(nums)) if (Number.isNaN(nums[k])) nums[k] = null;
      for (const k of Object.keys(det)) if (Number.isNaN(det[k])) det[k] = null;
    }
    if (showFieldErrors(form, errors, err)) { form._markErrors(); return; }
    // المسودة بدون نت: تبقى محفوظة على الجهاز (الحفظ التلقائي) ويكمّل بعدين
    if (!navigator.onLine && draft) {
      err.textContent = 'ما فيه اتصال بالنت. بياناتك محفوظة على جهازك، ولما يرجع النت اضغط «حفظ كمسودة» مرة ثانية.';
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
      status: ni ? 'rejected' : (old && old.status !== 'rejected' ? old.status : 'interested'),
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
      row.interest = ni ? 'no' : 'yes';
      await busy(e.submitter, async () => {
        try {
          await rpc(db, 'submit_lead_invitation', { p_token_hash: invitation.token_hash, p_lead: row });
          host.innerHTML = `<section class="card invite-done"><div class="invite-ok">${icon('checkCircle')}</div><h2>وصلتنا بياناتكم ✓</h2><p>شكرًا لكم. فريق لاندريا بيتواصل معكم قريب.</p></section>`;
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
        : old && old.status !== row.status ? { kind: 'status' } : null,
    };
    const toOutbox = async () => {
      try {
        form._autoSave();
        await OBX.addLead({ ...job, user: me.id, at: Date.now(), snap: form._autoRead() });
      } catch {
        err.textContent = 'ما فيه اتصال بالنت، وما قدرنا نحفظ على الجهاز. لا تقفل الصفحة، ولما يرجع النت اضغط «إرسال المنشأة» مرة ثانية.';
        err.hidden = false; err.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
      form._autoClear();
      ldFiles = []; ldRemoved = [];
      toast(`ما فيه نت: «${row.name}» محفوظة على جهازك وبتنرسل لحالها أول ما يرجع النت`);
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
            const msg = chk.where === 'registered' ? `${what} هذا مسجّل فعلًا في لاندريا باسم «${chk.name}».`
              : `${what} هذا مسجّل قبل: «${chk.name}» (${LEAD_STATUS[chk.status]?.[0] || ''}) سجّلها ${chk.by}.`;
            showFieldErrors(form, [{ name: chk.match === 'cr' ? 'cr_number' : 'vat_number', msg }], err);
            form._markErrors();
            return;
          }
          if (chk && !form.dataset.dupAck) {
            const w = $('#ldDup');
            w.innerHTML = `${icon('bell')} فيه منشأة مسجلة بنفس ${chk.match === 'phone' ? 'الجوال' : 'الموقع'}: <b>${esc(chk.name)}</b> (${esc(LEAD_STATUS[chk.status]?.[0] || '')}) سجّلها ${esc(chk.by)}. إذا هي منشأة ثانية اضغط «إرسال المنشأة» مرة ثانية.`;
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
  sub: () => 'نفس بيانات تسجيل المنشأة في لاندريا',
  allowed: () => hasAny('field', 'research'),
  async show(el) {
    const id = Number(location.hash.split('/')[1]) || null;
    if (!id) {
      $('#pageTools').innerHTML = `<button type="button" class="btn btn-light" id="btnInviteLead">${icon('link')}رابط تعبئة لمنشأة</button>
        <button type="button" class="btn btn-light" id="btnImportLeads">${icon('upload')}استيراد قائمة منشآت</button>`;
      $('#btnInviteLead').onclick = () => openLeadInvitationDialog();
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
