'use strict';
/* =====================================================
   مناطق التغطية — وين نخدم، وأي فرع مسؤول عن كل منطقة
   المنطقة = اسم + فرع + ساعات + قائمة أحياء + تفعيل.
   لو فيه منطقة مفعّلة: الطلب يُقبل بس من فرع منشأة حيّه ضمن أحياء منطقة مفعّلة
   (غير كذا يترفض: العنوان خارج التغطية). والتحقق يصير في قاعدة البيانات.
   ===================================================== */

const MAP_STATUS_COLOR = s => (s === 'signed' ? '#1baf7a' : s === 'rejected' ? '#e34948' : s === 'new' ? '#898781' : '#eb6834');
const TYPE_COLOR = { laundry: '#2a78d6', hotel: '#7c3aed', furnished_apartments: '#0e9aa7', restaurant: '#eb6834', other: '#898781' };
const MAP_TYPES = ['laundry', 'hotel', 'furnished_apartments', 'restaurant'];
const GOOGLE_BAD_MSG = 'مفتاح خرائط قوقل مرفوض من قوقل (ما عنده صلاحية). فعّلي «Places API (New)» في نفس مشروع المفتاح، وتأكدي إن المفتاح مو مقيّد على خدمات ثانية. للحين تشتغل الخريطة المجانية.';
const FREE_LIMIT_MSG = 'خلص البحث المجاني في قوقل لهذا الشهر، ووقفناه عشان ما يصير أي دفع. يرجع أول الشهر الجاي، وللحين تشتغل الخريطة المجانية.';
// نص للبحث: بدون تشكيل، والألف والتاء المربوطة والياء موحّدة، وبدون «حي»
// مفتاح فرز الأسماء: بدون رموز أو أرقام في أولها، والأماكن بدون اسم آخر شي
const nameKey = n => (/اسمها مو مكتوب|^بدون اسم$/.test(n) ? '￿' : String(n).replace(/^[^\p{L}]+/u, '') || '￿');
const KIND_BY_NAME = [
  // سلاسل فنادق معروفة (حتى لو اسمها فيه Suites)
  ['hotel', /novotel|marriott|hilton|radisson|holiday inn|crowne plaza|sheraton|hyatt|four seasons|m[oö]venpick|ibis|intercontinental|ritz|fairmont|kempinski|rotana|mercure|swiss[oô]tel|nobu|narcissus|نوفوتيل|ماريوت|هيلتون|راديسون|شيراتون|موفنبيك|إنتركونتيننتال|انتركونتيننتال|كراون بلازا|روتانا|ميركيور|نارسيس/i],
  ['furnished_apartments', /شقق|شقه|شقة|أجنح|اجنح|وحدات سكني|سكن مفروش|استراح|شاليه|apartment|suites?\b|furnished|residence|flats?\b/i],
  ['laundry', /مغسل|مغاسل|غسيل|كوي|دراي ?كلين|laundry|laundromat|dry ?clean/i],
  ['hotel', /فندق|فنادق|نزل|موتيل|hotel|\binn\b|motel|resort|منتجع/i],
  ['restaurant', /مطعم|مطاعم|مطبخ|مطابخ|مشويات|مندي|بوفيه|كافيه|كوفي|مقهى|restaurant|grill|kitchen|cafe|coffee|burger|pizza|shawarma|شاورما|برجر|بيتزا/i],
];
const kindByName = n => (KIND_BY_NAME.find(([, re]) => re.test(String(n || ''))) || [null])[0];
const nrmAr = s => String(s || '').toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/^حي\s+/, '').replace(/\s+/g, ' ').trim();
// OpenStreetMap (مجاني، بدون مفتاح): كل الأماكن من الأنواع المطلوبة داخل مربع الخريطة
const OSM_Q = {
  laundry: ['["shop"~"^(laundry|dry_cleaning)$"]', t => /^(laundry|dry_cleaning)$/.test(t.shop || '')],
  hotel: ['["tourism"="hotel"]', t => t.tourism === 'hotel'],
  furnished_apartments: ['["tourism"~"^(apartment|guest_house|hostel|motel)$"]', t => /^(apartment|guest_house|hostel|motel)$/.test(t.tourism || '')],
  restaurant: ['["amenity"~"^(restaurant|fast_food)$"]', t => /^(restaurant|fast_food)$/.test(t.amenity || '')],
};
const OSM_BOX = [24.30, 46.20, 25.20, 47.30]; // الرياض كلها
// كل الأماكن من الأنواع المطلوبة في الرياض كلها، وكل مكان ينحسب على أقرب حي
async function osmPlaces(types) {
  const bb = `(${OSM_BOX.join(',')})`;
  const q = `[out:json][timeout:90];(${types.map(t => `nwr${OSM_Q[t][0]}${bb};`).join('')}node["place"~"^(suburb|neighbourhood|quarter)$"]${bb};);out tags center 20000;`;
  for (const url of ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter']) {
    try {
      const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(90000) });
      if (!r.ok) continue;
      const j = await r.json();
      const out = {}, dists = [];
      for (const el of j.elements || []) {
        const tg = el.tags || {};
        const lat = el.lat ?? el.center?.lat, lng = el.lon ?? el.center?.lon;
        if (lat == null) continue;
        if (tg.place) { const n = normD(tg['name:ar'] || tg.name || ''); if (/[؀-ۿ]/.test(n)) dists.push({ n, lat, lng }); continue; }
        const t = types.find(k => OSM_Q[k][1](tg));
        if (!t) continue;
        (out[t] = out[t] || []).push({
          id: `osm-${el.type}-${el.id}`, name: tg['name:ar'] || tg.name || tg['name:en'] || tg.brand || tg['brand:ar'] || tg.operator || tg.official_name || '', lat, lng,
          address: [tg['addr:street'], tg['addr:suburb'] || tg['addr:district']].filter(Boolean).join('، ') || null,
          rating: null, reviews: null, phone: tg.phone || tg['contact:phone'] || null, url: null,
          district: normD(tg['addr:suburb'] || tg['addr:district'] || ''),
        });
      }
      // الحي: من العنوان لو موجود، وإلا أقرب مركز حي (لين 3 كم تقريبًا)
      for (const t of types) for (const p of out[t] || []) {
        if (p.district) continue;
        let best = null, bd = 0.03 * 0.03;
        for (const d of dists) { const dd = (d.lat - p.lat) ** 2 + ((d.lng - p.lng) * 0.91) ** 2; if (dd < bd) { bd = dd; best = d.n; } }
        p.district = best || '';
      }
      return { places: out, dists };
    } catch { /* الخادم اللي بعده */ }
  }
  throw new Error('MAP_SOURCE_BUSY');
}

const zCode = z => `Z-${String(z.id).padStart(2, '0')}`;
const normD = s => String(s || '').replace(/^حي\s+/, '').trim();

Pages.zones = {
  icon: 'map',
  group: 'التشغيل',
  title: () => 'مناطق التغطية',
  sub: () => 'وين نخدم، وأي فرع مسؤول عن كل منطقة، ووين المغاسل والمنشآت',
  allowed: () => has('zones'),
  zones: [],
  lbranches: [],
  leads: [],
  sel: null,
  map: null,
  groups: {},
  on: { laundry: true, facility: true, lead: true },

  async show(el) {
    this.el = el;
    this.sel = this.sel && this.zones.some(z => z.id === this.sel) ? this.sel : null;
    $('#pageTools').innerHTML = has('zones.create') ? `<button type="button" class="btn btn-primary" id="btnNewZone">${icon('plus')}منطقة جديدة</button>` : '';
    if (has('zones.create')) $('#btnNewZone').onclick = () => this.newZone();
    el.innerHTML = `
      <section class="card a-card"><header class="card-head"><div><h3>${icon('pin')}كل المواقع</h3><p>المسجلة عندنا وكل الموجود على الخريطة (زرناه أو لا). اختر النوع والحي وتطلع لك على الخريطة وتحتها.</p></div></header>
        <div class="card-body">
          <div class="search-box"><span class="sb-ic">${icon('search')}</span>
            <input id="fSearch" class="input" type="search" placeholder="ابحث باسم حي أو اسم مكان…" autocomplete="off" aria-label="بحث عن حي أو مكان">
            <div class="sb-list" id="fSugg" role="listbox" hidden></div></div>
          <div id="fQBar"></div>
          <div id="finder"></div>
        </div></section>
      <div id="bigMap" class="a-map" dir="ltr" style="margin-top:14px"></div>
      <div class="map-legend" id="mapLegend"></div>
      <div id="locList"></div>
      <h2 style="margin:28px 0 10px;font-size:20px">مناطق التغطية</h2>
      <div id="zKpis"></div>
      <div id="zBanner"></div>
      <div id="zInfo"></div>
      <datalist id="zDistList"></datalist>`;
    if (this.map) { this.map.remove(); this.map = null; }
    if (!window.L) { $('#bigMap').innerHTML = '<p class="muted-note">تعذّر تحميل الخريطة. تأكد من الإنترنت.</p>'; return; }
    const L = window.L;
    this.map = L.map('bigMap', { zoomControl: true, minZoom: 9, preferCanvas: true }).setView(RIYADH, 11);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles © Esri' }).addTo(this.map);
    await this.load();
    this.render();
    this.bindSearch();
    this.fetchMap();
    setTimeout(() => {
      this.map.invalidateSize();
      const pts = this.allPoints();
      if (pts.length) this.map.fitBounds(pts, { padding: [40, 40], maxZoom: 13 });
    }, 80);
  },

  async load() {
    const [z, b, l] = await Promise.all([
      db.from('coverage_zones').select('id,name,branch_id,districts,hours,active,created_at').order('id'),
      db.from('landria_branches').select('*').order('id'),
      hasAny('research', 'field') ? db.from('field_leads').select('id,name,status,district,address,lat,lng,kind,facility_type,facility_type_other').limit(5000) : Promise.resolve({ data: [] }),
      hasAny('laundries', 'facilities') ? loadEntities(true) : Promise.resolve(),
    ]);
    if (z.error) throw z.error;
    this.zones = z.data;
    this.lbranches = b.data || [];
    this.leads = l.data || [];
  },
  async refresh() { /* الخريطة ما تتحدث لحظيًا */ },

  // ---------- المواقع (مغاسل / منشآت) وأحياء كل منطقة ----------
  entityBranches(kind) {
    if (!hasAny('laundries', 'facilities')) return [];
    if (!has(kind === 'laundry' ? 'laundries' : 'facilities')) return [];
    const role = kind === 'laundry' ? 'admin' : 'hotel';
    const owner = new Map(Ent.profiles.map(p => [p.id, p]));
    return Ent.branches.filter(b => b.active && owner.get(b.owner_id)?.role === role)
      .map(b => ({ ...b, owner: owner.get(b.owner_id), fac: Ent.facilities.get(b.owner_id) }));
  },
  inside(z, list) { const ds = (z.districts || []).map(normD); return list.filter(b => ds.includes(normD(b.district))); },
  coverageOn() { return this.zones.some(z => z.active); },
  allPoints() {
    const pts = [];
    for (const k of ['laundry', 'facility']) for (const b of this.entityBranches(k)) if (b.lat != null) pts.push([b.lat, b.lng]);
    for (const l of this.leads) if (l.lat != null) pts.push([l.lat, l.lng]);
    return pts;
  },

  render() { this.fillDistList(); this.renderInfo(); this.renderLayers(false); },
  fillDistList() {
    const used = new Set(this.zones.flatMap(z => (z.districts || []).map(normD)));
    const dl = $('#zDistList');
    if (dl) dl.innerHTML = RIYADH_DISTRICTS.filter(d => !used.has(d)).map(d => `<option value="${esc(d)}">`).join('');
  },

  renderInfo() {
    const zs = this.zones, active = zs.filter(z => z.active);
    const fb = this.entityBranches('facility');
    const cover = this.coverageOn();
    const covered = cover ? fb.filter(b => active.some(z => this.inside(z, [b]).length)) : fb;
    const kp = [
      kpi({ ic: 'map', label: 'المناطق المفعّلة', value: fmtNum(active.length), foot: `من ${fmtNum(zs.length)} منطقة` }),
      kpi({ ic: 'clock', label: 'مناطق غير مفعّلة', value: fmtNum(zs.length - active.length) }),
    ];
    if (has('facilities')) {
      kp.push(kpi({ ic: 'checkCircle', label: 'فروع منشآت داخل التغطية', value: fmtNum(covered.length), foot: cover ? '' : 'التغطية مفتوحة للكل' }));
      kp.push(kpi({ ic: 'alert', label: 'فروع منشآت خارج التغطية', value: fmtNum(fb.length - covered.length), foot: fb.length - covered.length ? 'طلباتها تترفض' : 'ما فيه', footTone: fb.length - covered.length ? 'down' : 'up' }));
    }
    $('#zKpis').innerHTML = `<div class="kpi-grid">${kp.join('')}</div>`;
    $('#zBanner').innerHTML = cover
      ? `<p class="note-box" style="margin:14px 0 0">التغطية شغّالة: أي طلب من فرع منشأة حيّه خارج أحياء المناطق المفعّلة يترفض بسبب «العنوان خارج التغطية».</p>`
      : `<p class="note-box" style="margin:14px 0 0">التغطية مفتوحة: ما فيه منطقة مفعّلة، فكل الطلبات مقبولة. أول ما تفعّل منطقة، الطلبات من أحياء ثانية تترفض تلقائيًا.</p>`;

    const laund = this.entityBranches('laundry');
    const rows = zs.map(z => {
      const br = this.lbranches.find(b => b.id === z.branch_id);
      return `<tr data-z="${z.id}" class="${this.sel === z.id ? 'sel-row' : ''}" style="cursor:pointer">
        <td><span class="cell-name">${esc(z.name)}</span><span class="sub-cell" dir="ltr" style="text-align:start">${zCode(z)}</span></td>
        <td data-label="الفرع">${esc(br?.name || '—')}</td>
        <td data-label="الأحياء">${esc((z.districts || []).join('، ') || '—')}</td>
        <td data-label="منشآت" class="num">${has('facilities') ? this.inside(z, fb).length : '—'}</td>
        <td data-label="مغاسل" class="num">${has('laundries') ? this.inside(z, laund).length : '—'}</td>
        <td data-label="الساعات">${esc(z.hours || '—')}</td>
        <td>${z.active ? '<span class="badge done">مفعّلة</span>' : '<span class="badge off">غير مفعّلة</span>'}</td></tr>`;
    }).join('');
    const z = zs.find(x => x.id === this.sel);
    $('#zInfo').innerHTML = `
      <div class="a-row"><section class="card a-card"><header class="card-head"><div><h3>${icon('map')}المناطق</h3><p>اضغط على منطقة في الجدول عشان تضيف أحياءها وتفعّلها</p></div></header>
        <div class="card-body">${zs.length ? `<div class="table-wrap"><table class="table h-table"><thead><tr><th>المنطقة</th><th>الفرع</th><th>الأحياء</th><th>منشآت</th><th>مغاسل</th><th>الساعات</th><th>الحالة</th></tr></thead><tbody>${rows}</tbody></table></div>`
          : emptyHTML('map', 'ما فيه مناطق بعد', has('zones.create') ? 'أضف أول منطقة وحط أحياءها' : '')}</div></section></div>
      ${z ? this.detailHTML(z, fb, laund) : ''}`;
    $$('tr[data-z]', $('#zInfo')).forEach(tr => { tr.onclick = () => this.select(Number(tr.dataset.z)); });
    if (z) this.bindDetail(z, fb, laund);
  },

  detailHTML(z, fb, laund) {
    const br = this.lbranches.find(b => b.id === z.branch_id);
    const inF = this.inside(z, fb), inL = this.inside(z, laund);
    const canE = has('zones.edit');
    const chips = (z.districts || []).map(d => `<span class="tag">${esc(d)}${canE ? ` <button type="button" class="link-btn" style="padding:0 2px;min-height:0" data-rmd="${esc(d)}" aria-label="حذف ${esc(d)}">×</button>` : ''}</span>`).join(' ') || '<span class="muted">ما أضفت أحياء</span>';
    return `<div class="a-row"><section class="card a-card"><div class="card-body" id="zDetail">
      <div class="dv-head"><div><h2>${esc(z.name)}</h2>${z.active ? '<span class="badge done">مفعّلة</span>' : '<span class="badge off">غير مفعّلة</span>'} <span class="tag gray" dir="ltr">${zCode(z)}</span></div>
        <button type="button" class="btn btn-light btn-sm" id="zClose">إغلاق</button></div>
      ${z.active ? '' : '<p class="note-box">المنطقة غير مفعّلة: الطلبات من أحيائها تترفض لو كانت التغطية شغّالة (فيه منطقة ثانية مفعّلة).</p>'}
      <dl class="dv-grid">
        ${dvRow('الفرع المسؤول', canE ? `<select class="input" id="zBranch" style="padding-block:7px;padding-inline-start:10px">${optionsHTML(this.lbranches.map(b => [b.id, b.name]), z.branch_id || '', 'ما انربطت بفرع')}</select>` : esc(br?.name || 'ما انربطت بفرع'))}
        ${dvRow('ساعات الخدمة', canE ? `<input class="input" id="zHours" maxlength="60" value="${esc(z.hours || '')}" placeholder="مثال: 8 ص – 11 م" style="padding:7px 10px">` : esc(z.hours))}
        ${dvRow('منشآت في أحيائها', has('facilities') ? fmtNum(inF.length) : '—')}
        ${dvRow('مغاسل في أحيائها', has('laundries') ? fmtNum(inL.length) : '—')}
      </dl>
      <div class="dv-sec"><h4>${icon('pin')}الأحياء</h4><div class="chk-chips" style="gap:6px">${chips}</div>
        ${canE ? `<div class="input-row" style="margin-top:10px"><input class="input" id="zAdd" list="zDistList" placeholder="اكتب أو اختر الحي…" maxlength="80" autocomplete="off"><button type="button" class="btn btn-light btn-sm" id="zAddBtn">إضافة حي</button>
          <button type="button" class="btn btn-light btn-sm" id="zSuggest">أضف أحياء المنشآت والمغاسل</button></div>` : ''}</div>
      ${inF.length || inL.length ? `<div class="dv-sec"><h4>${icon('building')}في أحياء المنطقة</h4><ul class="dv-list">
        ${inF.map(b => `<li><b>${esc(b.fac?.brand_name || b.owner.name)}</b> <span class="tag green">منشأة</span><span class="sub-cell">${esc(b.name)} · ${esc(b.district || '')}</span></li>`).join('')}
        ${inL.map(b => `<li><b>${esc(b.fac?.brand_name || b.owner.name)}</b> <span class="tag">مغسلة</span><span class="sub-cell">${esc(b.name)} · ${esc(b.district || '')}</span></li>`).join('')}</ul></div>` : ''}
      ${canE ? `<div class="dv-actions"><button type="button" class="btn ${z.active ? 'btn-light' : 'btn-primary'}" id="zToggle">${icon('power')}${z.active ? 'إيقاف المنطقة' : 'تفعيل المنطقة'}</button></div>` : ''}
    </div></section></div>`;
  },

  bindDetail(z, fb, laund) {
    $('#zClose').onclick = () => this.select(null);
    if (!has('zones.edit')) return;
    const upd = async (patch, msg) => {
      const { error } = await db.from('coverage_zones').update(patch).eq('id', z.id);
      if (error) { toast(errText(error)); return false; }
      await this.load(); this.render(); if (msg) toast(msg);
      return true;
    };
    $('#zBranch').onchange = e => upd({ branch_id: Number(e.target.value) || null }, 'تم ربط المنطقة بالفرع ✓');
    $('#zHours').onchange = e => upd({ hours: e.target.value.trim() || null }, 'تم حفظ الساعات ✓');
    $$('[data-rmd]', $('#zDetail')).forEach(b => { b.onclick = () => upd({ districts: (z.districts || []).filter(d => d !== b.dataset.rmd) }); });
    const taken = n => this.zones.find(x => x.id !== z.id && (x.districts || []).map(normD).includes(normD(n)));
    const add = () => {
      const n = $('#zAdd').value.trim();
      if (n.length < 2) return;
      const other = taken(n);
      if (other) { toast(`حي ${n} موجود في ${other.name}`); return; }
      if ((z.districts || []).map(normD).includes(normD(n))) { toast('الحي موجود'); return; }
      upd({ districts: [...(z.districts || []), n] }, `انضاف حي ${n}`);
    };
    $('#zAddBtn').onclick = add;
    $('#zAdd').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    $('#zSuggest').onclick = () => {
      const have = new Set((z.districts || []).map(normD));
      const add2 = [];
      for (const b of [...this.entityBranches('facility'), ...this.entityBranches('laundry')]) {
        const d = normD(b.district);
        if (d && !have.has(d) && !taken(d) && !add2.includes(d)) add2.push(d);
      }
      if (!add2.length) { toast('ما فيه أحياء جديدة'); return; }
      upd({ districts: [...(z.districts || []), ...add2] }, `انضافت ${add2.length} أحياء`);
    };
    $('#zToggle').onclick = async () => {
      if (!z.active) {
        if (!z.branch_id) { toast('اربط المنطقة بفرع أول'); return; }
        if (!(z.districts || []).length) { toast('أضف حي واحد على الأقل أول'); return; }
        upd({ active: true }, `تفعّلت ${z.name}`);
        return;
      }
      const others = this.zones.some(x => x.id !== z.id && x.active);
      const ok = await confirmAsk(`إيقاف ${z.name}؟`, others ? 'فروع المنشآت في أحياء هذي المنطقة ما راح يقدرون يطلبون إلا لو كان حيّهم ضمن منطقة مفعّلة ثانية.' : 'هذي آخر منطقة مفعّلة: بعد الإيقاف تصير التغطية مفتوحة للكل.', 'إيقاف المنطقة');
      if (ok) upd({ active: false }, `انوقفت ${z.name}`);
    };
  },

  select(id) {
    this.sel = id;
    this.renderInfo();
    if (id) document.getElementById('zInfo').scrollIntoView({ behavior: 'smooth', block: 'start' });
  },

  // ---------- باحث المواقع: حي + نوع المنشأة → خريطة وقائمة تحتها ----------
  f: { district: '', types: new Set(Object.keys(TYPE_COLOR)), src: { active: true, lead: true, map: true } },
  mapCache: new Map(),   // `${type}|osm` → كل الرياض، `${type}|g:${حي}` → قوقل لحي معيّن
  mapMsg: '',
  distCenters: [],

  // كل الأماكن الموجودة على الخريطة (زرناها أو لا)، والحي محسوب لكل مكان
  mapItems(known) {
    const f = this.f;
    if (!f.src.map) return [];
    const near = (a, b) => Math.abs(a.lat - b.lat) < 0.0007 && Math.abs(a.lng - b.lng) < 0.0007;
    const out = [], seen = new Set();
    for (const t of MAP_TYPES) {
      const g = [...this.mapCache.keys()].filter(k => k.startsWith(`${t}|g:`)).flatMap(k => this.mapCache.get(k));
      for (const p of g.concat(this.mapCache.get(`${t}|osm`) || [])) {
        if (seen.has(p.id) || p.lat == null) continue;
        seen.add(p.id);
        const tt = kindByName(p.name) || t; // نصحح النوع من الاسم لو الخريطة غلطانة
        if (known.some(k => k.lat != null && k.type === tt && near(k, p))) continue; // مسجلة عندنا
        if (p.id.startsWith('osm-') && g.some(q => near(q, p))) continue;          // موجودة من قوقل
        out.push({ src: 'map', type: tt, typeText: FACILITY_TYPES[tt], name: p.name || `${FACILITY_TYPES[tt]} (اسمها مو مكتوب في الخريطة)`, sub: [p.rating ? `⭐ ${p.rating}${p.reviews ? ` (${fmtNum(p.reviews)})` : ''}` : '', p.phone || ''].filter(Boolean).join(' · '), district: p.district || '', address: p.address, lat: p.lat, lng: p.lng, url: p.url, phone: p.phone });
      }
    }
    return out;
  },

  items() {
    const out = [];
    for (const b of this.entityBranches('laundry')) out.push({ src: 'active', type: 'laundry', typeText: 'مغسلة', name: b.fac?.brand_name || b.owner.name, sub: b.name, district: normD(b.district), address: b.address, lat: b.lat, lng: b.lng });
    for (const b of this.entityBranches('facility')) {
      const t = TYPE_COLOR[b.fac?.facility_type] ? b.fac.facility_type : 'other';
      out.push({ src: 'active', type: t, typeText: typeName(b.fac), name: b.fac?.brand_name || b.owner.name, sub: b.name, district: normD(b.district), address: b.address, lat: b.lat, lng: b.lng });
    }
    for (const l of this.leads) {
      const t = TYPE_COLOR[l.facility_type || 'laundry'] ? (l.facility_type || 'laundry') : 'other';
      out.push({ src: 'lead', type: t, typeText: leadType(l), name: l.name, sub: LEAD_STATUS[l.status]?.[0] || '', district: normD(l.district), address: l.address, lat: l.lat, lng: l.lng });
    }
    return out;
  },

  async fetchMap() {
    const f = this.f;
    if (!f.src.map) return;
    const needOsm = MAP_TYPES.filter(t => f.types.has(t) && !this.mapCache.has(`${t}|osm`));
    const needG = f.district && !this.noGoogle ? MAP_TYPES.filter(t => f.types.has(t) && !this.mapCache.has(`${t}|g:${f.district}`)) : [];
    if (!needOsm.length && !needG.length) return;
    this.mapMsg = 'جاري جلب الأماكن…';
    this.renderLayers(false);
    let fail = '';
    const jobs = [];
    // 1) خرائط قوقل للحي المختار (لو المفتاح مركّب)
    if (needG.length) jobs.push(Promise.all(needG.map(async t => {
      const dist = f.district;
      const { data, error } = await db.functions.invoke('places-search', { body: { type: t, district: dist } });
      if (error) {
        let code = '';
        try { code = (await error.context.json()).error; } catch { /* */ }
        if (code === 'NO_GOOGLE') { this.noGoogle = true; return; }
        if (code === 'FREE_LIMIT') { this.noGoogle = true; fail = FREE_LIMIT_MSG; return; }
        if (code === 'GOOGLE_ERROR') { this.noGoogle = true; this.googleBad = true; return; }
        fail = 'تعذّر جلب الأماكن من قوقل، حاول بعد شوي.';
        return;
      }
      this.mapCache.set(`${t}|g:${dist}`, (data.places || []).map(p => ({ ...p, district: dist })));
    })));
    // 2) OpenStreetMap المجانية: الرياض كلها مرة وحدة، وتنحفظ على الجهاز يوم كامل
    if (needOsm.length) jobs.push((async () => {
      const KEY = 'ld_osm_v2', DAY = 864e5;
      let stash = null;
      try { stash = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* */ }
      if (stash && Date.now() - stash.at < DAY && needOsm.every(t => stash.places[t])) {
        for (const t of needOsm) this.mapCache.set(`${t}|osm`, stash.places[t]);
        return;
      }
      try {
        const got = await osmPlaces(needOsm);
        for (const t of needOsm) this.mapCache.set(`${t}|osm`, got.places[t] || []);
        this.distCenters = got.dists;
        const places = {};
        for (const t of MAP_TYPES) if (this.mapCache.has(`${t}|osm`)) places[t] = this.mapCache.get(`${t}|osm`);
        try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), places, dists: got.dists })); } catch { /* المساحة */ }
      } catch { fail = fail || 'خادم الخريطة المجانية مشغول، حاول بعد دقيقة.'; }
    })());
    await Promise.all(jobs);
    if (!this.distCenters.length) { try { this.distCenters = JSON.parse(localStorage.getItem('ld_osm_v2') || '{}').dists || []; } catch { /* */ } }
    this.mapMsg = fail;
    this.renderLayers(true);
  },

  renderLayers(fit) {
    const L = window.L, map = this.map, f = this.f;
    if (!L || !map) return;
    const known = this.items();
    const all = known.concat(this.mapItems(known));
    const withPlaces = [...new Set(all.map(i => i.district).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ar'));
    const restD = RIYADH_DISTRICTS.filter(d => !withPlaces.includes(d));
    const base = all.filter(i => (!f.district || i.district === f.district) && f.src[i.src]);
    $('#finder').innerHTML = `
      <div class="form-grid" style="align-items:end">
        <label class="field"><span>الحي</span><select id="fDist" class="input"><option value="">كل الأحياء</option>${withPlaces.length ? `<optgroup label="أحياء فيها أماكن">${withPlaces.map(d => `<option value="${esc(d)}"${d === f.district ? ' selected' : ''}>${esc(d)} (${fmtNum(all.filter(i => i.district === d && f.types.has(i.type) && f.src[i.src]).length)})</option>`).join('')}</optgroup>` : ''}<optgroup label="أحياء ثانية">${restD.map(d => `<option value="${esc(d)}"${d === f.district ? ' selected' : ''}>${esc(d)}</option>`).join('')}</optgroup></select></label>
        <div class="field full"><span>نوع المنشأة</span><div class="chk-chips">${Object.keys(TYPE_COLOR).map(t => `<label class="chk-chip"><input type="checkbox" data-type="${t}"${f.types.has(t) ? ' checked' : ''}><span><i class="dot" style="background:${TYPE_COLOR[t]};display:inline-block;width:9px;height:9px;border-radius:50%;margin-inline-end:6px"></i>${esc(FACILITY_TYPES[t] || 'أخرى')} (${fmtNum(base.filter(i => i.type === t).length)})</span></label>`).join('')}</div></div>
      </div>
      ${f.src.map ? `<p class="field-hint" style="margin:12px 0 0">${esc(this.mapMsg || (this.googleBad ? GOOGLE_BAD_MSG : f.district
        ? (this.noGoogle ? `كل الموجود في حي ${f.district} على الخريطة المجانية (OpenStreetMap). بياناتها ناقصة، وبتصير كاملة أول ما يتركب مفتاح قوقل.` : `كل الموجود في حي ${f.district} من خرائط قوقل، زرته أو لا.`)
        : 'كل الأحياء: كل الموجود في الرياض على الخريطة المجانية (OpenStreetMap). اختر حي عشان تشوف أماكنه بس.'))}</p>` : ''}`;
    let list = base.filter(i => f.types.has(i.type));
    // البحث: نتائج قوقل باسم المكان، أو تصفية بالكلمة المكتوبة
    if (this.gq) list = this.gq.items.filter(i => f.types.has(i.type));
    else if (f.q) { const q = nrmAr(f.q); list = list.filter(i => nrmAr(`${i.name} ${i.district} ${i.address || ''}`).includes(q)); }
    // تصفية: سجّلناها / ما سجّلناها، وفرز
    const regN = { all: list.length, yes: list.filter(i => i.src !== 'map').length, no: list.filter(i => i.src === 'map').length };
    if (f.reg === 'yes') list = list.filter(i => i.src !== 'map');
    else if (f.reg === 'no') list = list.filter(i => i.src === 'map');
    const SORTS = { reg: (a, b) => (a.src === 'map') - (b.src === 'map'), name: (a, b) => nameKey(a.name).localeCompare(nameKey(b.name), 'ar'), district: (a, b) => (a.district || 'ي').localeCompare(b.district || 'ي', 'ar') };
    list = [...list].sort(SORTS[f.sort] || SORTS.reg);
    this._list = list;
    $('#fQBar').innerHTML = this.gq || f.q
      ? `<div class="q-bar">${this.gq ? `نتائج البحث عن «${esc(this.gq.q)}» في خرائط قوقل (${fmtNum(list.length)})` : `الأماكن اللي فيها «${esc(f.q)}» (${fmtNum(list.length)})`}
          <button type="button" class="link-btn" id="fQClear">${icon('x')}مسح البحث</button></div>`
      : '';
    if ($('#fQClear')) $('#fQClear').onclick = () => { this.gq = null; f.q = ''; this.mapMsg = ''; $('#fSearch').value = ''; this.renderLayers(true); };

    // الخريطة
    if (this.mg) this.mg.remove();
    this.mg = L.layerGroup();
    const gLink = i => (/^https:\/\//.test(i.url || '') ? `<a class="link-btn" target="_blank" rel="noopener" href="${esc(i.url)}">${icon('pin')}خرائط قوقل</a>` : mapLink(i.lat, i.lng, 'خرائط قوقل'));
    this.markers = list.map((i, n) => {
      if (i.lat == null) return null;
      const st = i.src === 'map' ? { radius: 6, color: TYPE_COLOR[i.type], weight: 2, fillColor: TYPE_COLOR[i.type], fillOpacity: .35, dashArray: '3 2' }
        : { radius: 8, color: i.src === 'lead' ? TYPE_COLOR[i.type] : '#fff', weight: i.src === 'lead' ? 2.5 : 2, fillColor: i.src === 'lead' ? '#fff' : TYPE_COLOR[i.type], fillOpacity: .95 };
      return L.circleMarker([i.lat, i.lng], st)
        .bindPopup(`<div class="pop"><b>${esc(i.name)}</b><small>${esc(i.typeText)}${i.district ? ` · حي ${esc(i.district)}` : ''}</small>${i.sub ? `<small>${esc(i.sub)}</small>` : ''}${i.address ? `<small>${esc(i.address)}</small>` : ''}${gLink(i)}${i.src === 'map' && hasAny('field', 'research') ? ` <button type="button" class="link-btn" data-reg="${n}">${icon('plus')}سجّلها</button>` : ''}</div>`).addTo(this.mg);
    });
    this.mg.addTo(map);
    const pts = list.filter(i => i.lat != null).map(i => [i.lat, i.lng]);
    const dc = f.district && this.distCenters.find(d => d.n === f.district);
    if (fit && pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 });
    else if (fit && dc) map.setView([dc.lat, dc.lng], 14);
    $('#mapLegend').innerHTML = '<span><i style="background:#2a78d6"></i>ممتلئة: حساب في لاندريا</span><span><i style="background:#fff;border:2px solid #2a78d6"></i>فاضية: سجّلها باحث</span><span><i style="background:rgba(42,120,214,.35);border:2px dashed #2a78d6"></i>باهتة: موجودة على الخريطة وما سجّلناها</span><span class="muted">· اللون حسب نوع المنشأة</span>';

    // القائمة تحت الخريطة
    const MAX = 300;
    const SRC_TAG = { active: '<span class="tag green">حساب لاندريا</span>', lead: '<span class="tag gray">زيارة ميدانية</span>', map: '<span class="tag" style="background:#fff4e5;color:#b45309">ما سجّلناها</span>' };
    $('#locList').innerHTML = `
      <section class="card a-card" style="margin-top:14px"><header class="card-head loc-head"><div><h3>${icon('pin')}المواقع (${fmtNum(list.length)})</h3><p>اضغط «على الخريطة» أو افتح الموقع في خرائط قوقل</p></div>
        <div class="loc-tools">
          <div class="seg-mini" role="radiogroup" aria-label="تصفية">${[['all', 'الكل'], ['yes', 'سجّلناها'], ['no', 'ما سجّلناها']].map(([k, t]) => `<button type="button" class="${(f.reg || 'all') === k ? 'on' : ''}" data-reg-f="${k}">${t} <small>${fmtNum(regN[k])}</small></button>`).join('')}</div>
          <label class="sort-pick">${icon('filter')}<select class="input" id="locSort" aria-label="الفرز">${[['reg', 'المسجلة أول'], ['name', 'الاسم'], ['district', 'الحي']].map(([k, t]) => `<option value="${k}"${(f.sort || 'reg') === k ? ' selected' : ''}>فرز: ${t}</option>`).join('')}</select></label>
        </div></header>
        <div class="card-body">${list.length ? `<div class="table-wrap"><table class="table h-table"><thead><tr><th>الاسم</th><th>النوع</th><th>الحالة</th><th>الحي</th><th>العنوان</th><th></th></tr></thead><tbody>
          ${list.slice(0, MAX).map((i, n) => `<tr><td><span class="cell-name">${esc(i.name)}</span>${i.sub ? `<span class="sub-cell">${esc(i.sub)}</span>` : ''}</td>
            <td data-label="النوع"><span class="tag" style="border-inline-start:3px solid ${TYPE_COLOR[i.type]}">${esc(i.typeText)}</span></td>
            <td data-label="الحالة">${SRC_TAG[i.src]}</td>
            <td data-label="الحي">${esc(i.district || '—')}</td>
            <td data-label="العنوان">${esc(i.address || '—')}</td>
            <td style="white-space:nowrap">${i.lat == null ? '<span class="muted">ما تحدد موقعها</span>' : `<button type="button" class="link-btn" data-pin="${n}">على الخريطة</button> ${gLink(i)}${i.src === 'map' && hasAny('field', 'research') ? ` <button type="button" class="link-btn" data-reg="${n}">${icon('plus')}سجّلها</button>` : ''}`}</td></tr>`).join('')}</tbody></table></div>
          ${list.length > MAX ? `<p class="muted-note">يعرض أول ${MAX} موقع، ضيّق الحي أو النوع لباقي المواقع.</p>` : ''}`
          : emptyHTML('map', 'ما فيه مواقع بهذا الاختيار', this.mapMsg ? '' : 'غيّر الحي أو النوع')}</div></section>`;
    $$('[data-reg-f]', $('#locList')).forEach(b => { b.onclick = () => { f.reg = b.dataset.regF; this.renderLayers(true); }; });
    $('#locSort').onchange = e => { f.sort = e.target.value; this.renderLayers(false); };
    $$('[data-pin]', $('#locList')).forEach(b => {
      b.onclick = () => {
        const n = Number(b.dataset.pin), i = list[n];
        $('#bigMap').scrollIntoView({ behavior: 'smooth', block: 'center' });
        map.setView([i.lat, i.lng], 17);
        this.markers[n].openPopup();
      };
    });
    // سجّلها: يفتح صفحة التسجيل معبّاة بالاسم والنوع والموقع
    const reg = n => {
      const i = list[n];
      window._ldPrefill = { name: i.name === 'بدون اسم' || i.name.includes('اسمها مو مكتوب') ? '' : i.name, type: i.type, lat: i.lat, lng: i.lng };
      location.hash = '#newlead';
    };
    this.el.onclick = e => { const b = e.target.closest('[data-reg]'); if (b) reg(Number(b.dataset.reg)); };
    map.off('popupopen').on('popupopen', ev => {
      const b = ev.popup.getElement()?.querySelector('[data-reg]');
      if (b) b.onclick = () => reg(Number(b.dataset.reg));
    });
    const fe = $('#finder');
    fe.onchange = e => {
      const t = e.target;
      if (t.id === 'fDist') { f.district = t.value; this.mapMsg = ''; this.gq = null; }
      else if (t.dataset.type) t.checked ? f.types.add(t.dataset.type) : f.types.delete(t.dataset.type);
      else if (t.dataset.src) f.src[t.dataset.src] = t.checked;
      else return;
      this.renderLayers(true);
      this.fetchMap();
    };
  },

  // ---------- مربع البحث: حي أو اسم مكان ----------
  pickDistrict(d) {
    this.f.district = d; this.f.q = ''; this.gq = null; this.mapMsg = '';
    $('#fSearch').value = '';
    this.renderLayers(true);
    this.fetchMap();
  },
  pickPlace(i) {
    this.f.q = i.name; this.gq = null;
    $('#fSearch').value = i.name;
    this.renderLayers(true);
    const n = (this._list || []).findIndex(x => x.lat === i.lat && x.lng === i.lng);
    if (n >= 0 && this.markers[n]) { this.map.setView([i.lat, i.lng], 17); this.markers[n].openPopup(); }
  },
  async googleQuery(q) {
    if (this.googleBad) { this.gq = null; this.f.q = q; this.renderLayers(true); return; }
    this.mapMsg = 'جاري البحث في خرائط قوقل…';
    this.renderLayers(false);
    const { data, error } = await db.functions.invoke('places-search', { body: { query: q } });
    this.mapMsg = '';
    if (error) {
      let code = '';
      try { code = (await error.context.json()).error; } catch { /* */ }
      if (code === 'NO_GOOGLE') this.mapMsg = 'البحث في خرائط قوقل يشتغل أول ما يتركب المفتاح. الحين البحث يشمل الأماكن المسجلة واللي على الخريطة المجانية.';
      else if (code === 'FREE_LIMIT') this.mapMsg = FREE_LIMIT_MSG;
      else if (code === 'GOOGLE_ERROR') { this.noGoogle = true; this.googleBad = true; }
      else this.mapMsg = 'تعذّر البحث في قوقل، حاول بعد شوي.';
      this.f.q = q;
      this.renderLayers(true);
      return;
    }
    this.gq = {
      q, items: (data.places || []).map(p => {
        const t = kindByName(p.name) || (TYPE_COLOR[p.type] ? p.type : 'other');
        return { src: 'map', type: t, typeText: FACILITY_TYPES[t] || 'أخرى', name: p.name || 'بدون اسم', sub: '', district: '', address: p.address, lat: p.lat, lng: p.lng, url: p.url };
      }),
    };
    this.f.q = '';
    this.renderLayers(true);
  },
  bindSearch() {
    const inp = $('#fSearch'), box = $('#fSugg');
    let timer = null, opts = [], hi = -1;
    const close = () => { box.hidden = true; hi = -1; };
    const draw = () => {
      const raw = inp.value.trim(), q = nrmAr(raw);
      if (!q) { close(); return; }
      const all = this.items().concat(this.mapItems(this.items()));
      const dists = [...new Set(RIYADH_DISTRICTS.concat(all.map(i => i.district).filter(Boolean)))].filter(d => nrmAr(d).includes(q)).slice(0, 5);
      const places = all.filter(i => i.lat != null && nrmAr(i.name).includes(q)).slice(0, 6);
      opts = [...dists.map(d => ({ k: 'd', d })), ...places.map(i => ({ k: 'p', i })), { k: 'g', q: raw }];
      box.innerHTML = opts.map((o, n) => `<button type="button" role="option" class="sb-opt${n === hi ? ' on' : ''}" data-n="${n}">${
        o.k === 'd' ? `${icon('map')}<span>حي ${esc(o.d)}</span><small>الحي</small>`
          : o.k === 'p' ? `${icon('pin')}<span>${esc(o.i.name)}</span><small>${esc(o.i.typeText)}${o.i.district ? ` · ${esc(o.i.district)}` : ''}</small>`
            : `${icon('search')}<span>ابحث عن «${esc(o.q)}» في خرائط قوقل</span><small>بالاسم</small>`}</button>`).join('');
      box.hidden = false;
    };
    const choose = o => {
      close();
      if (!o) return;
      if (o.k === 'd') this.pickDistrict(o.d);
      else if (o.k === 'p') this.pickPlace(o.i);
      else this.googleQuery(o.q);
    };
    inp.oninput = () => {
      hi = -1;
      clearTimeout(timer);
      timer = setTimeout(() => { draw(); this.gq = null; this.f.q = inp.value.trim(); this.renderLayers(false); }, 220);
    };
    inp.onkeydown = e => {
      if (box.hidden && e.key !== 'Enter') return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); hi = (hi + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length; draw(); }
      else if (e.key === 'Escape') close();
      else if (e.key === 'Enter') {
        e.preventDefault();
        if (hi >= 0) { choose(opts[hi]); return; }
        const exact = RIYADH_DISTRICTS.find(d => nrmAr(d) === nrmAr(inp.value));
        if (exact) { choose({ k: 'd', d: exact }); return; }
        close();
        this.f.q = inp.value.trim();
        this.renderLayers(true);
      }
    };
    box.onmousedown = e => { const b = e.target.closest('[data-n]'); if (b) { e.preventDefault(); choose(opts[Number(b.dataset.n)]); } };
    inp.onblur = () => setTimeout(close, 150);
    inp.onfocus = () => { if (inp.value.trim()) draw(); };
  },

  // ---------- منطقة جديدة ----------
  newZone() {
    openView(`
      <form id="formZone" novalidate>
        <header class="dlg-head"><h2>منطقة جديدة</h2><p>اختر الأحياء اللي تغطيها، وبعد الإضافة فعّلها.</p></header>
        <div class="form-grid">
          <label class="field"><span>اسم المنطقة *</span><input name="name" class="input" maxlength="60" placeholder="مثال: شمال الرياض"></label>
          <label class="field"><span>الفرع المسؤول</span><select name="branch" class="input">${optionsHTML(this.lbranches.map(b => [b.id, b.name]), '', 'بدون فرع')}</select></label>
          <label class="field full"><span>ساعات الخدمة</span><input name="hours" class="input" maxlength="60" placeholder="مثال: 8 ص – 11 م"></label>
          <div class="field full"><span>الأحياء</span>
            <div class="input-row"><input class="input" id="znDist" list="zDistList" placeholder="اكتب أو اختر الحي…" maxlength="80" autocomplete="off"><button type="button" class="btn btn-light btn-sm" id="znDistAdd">إضافة</button></div>
            <div class="chk-chips" id="znChips" style="gap:6px;margin-top:8px"></div></div>
        </div>
        <p class="form-error" id="znErr" hidden></p>
        <div class="dlg-actions" style="margin-top:18px"><button class="btn btn-primary btn-lg" type="submit">${icon('check')}إضافة المنطقة</button><button class="btn btn-light btn-lg" type="button" data-close>إلغاء</button></div>
      </form>`);
    const form = $('#formZone');
    const picked = [];
    const taken = n => this.zones.find(x => (x.districts || []).map(normD).includes(normD(n)));
    const drawChips = () => {
      $('#znChips').innerHTML = picked.map((d, i) => `<span class="tag">${esc(d)} <button type="button" class="link-btn" style="padding:0 2px;min-height:0" data-rmz="${i}" aria-label="حذف ${esc(d)}">×</button></span>`).join('') || '<span class="muted">ما اخترت أحياء بعد، تقدر تضيفها بعدين</span>';
      $$('[data-rmz]', form).forEach(b => { b.onclick = () => { picked.splice(Number(b.dataset.rmz), 1); drawChips(); }; });
    };
    const addD = () => {
      const n = normD($('#znDist').value);
      if (n.length < 2) return;
      const other = taken(n);
      if (other) { toast(`حي ${n} موجود في ${other.name}`); return; }
      if (!picked.includes(n)) picked.push(n);
      $('#znDist').value = '';
      drawChips();
    };
    $('#znDistAdd').onclick = addD;
    $('#znDist').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addD(); } };
    $('#znDist').onchange = () => { if (RIYADH_DISTRICTS.includes(normD($('#znDist').value))) addD(); };
    drawChips();
    form.onsubmit = async e => {
      e.preventDefault();
      const f = form.elements, err = $('#znErr');
      const name = f.name.value.trim();
      if (name.length < 2) { err.textContent = 'اكتب اسم المنطقة'; err.hidden = false; return; }
      if (this.zones.some(z => norm(z.name) === norm(name))) { err.textContent = 'هذي المنطقة موجودة'; err.hidden = false; return; }
      await busy(e.submitter, async () => {
        const { data, error } = await db.from('coverage_zones').insert({ name, branch_id: Number(f.branch.value) || null, hours: f.hours.value.trim() || null, districts: picked }).select('id').single();
        if (error) { err.textContent = errText(error); err.hidden = false; return; }
        $('#dlgView').close();
        toast(picked.length ? `انضافت ${name} ✓ فعّلها من تفاصيلها` : `انضافت ${name} ✓ حط أحياءها الحين`);
        await this.load();
        this.sel = data.id;
        this.render();
        this.select(data.id);
      });
    };
  },
};
