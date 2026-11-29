'use strict';
/* =====================================================
   مناطق التغطية — وين نخدم، وأي فرع مسؤول عن كل منطقة
   المنطقة = اسم + فرع + ساعات + قائمة أحياء + تفعيل.
   لو فيه منطقة مفعّلة: الطلب يُقبل بس من فرع منشأة حيّه ضمن أحياء منطقة مفعّلة
   (غير كذا يترفض: العنوان خارج التغطية). والتحقق يصير في قاعدة البيانات.
   ===================================================== */

const MAP_STATUS_COLOR = s => (s === 'signed' ? '#1baf7a' : s === 'rejected' ? '#e34948' : s === 'new' ? '#898781' : '#eb6834');
const TYPE_COLOR = { laundry: '#2a78d6', hotel: '#7c3aed', furnished_apartments: '#0e9aa7', restaurant: '#eb6834', other: '#898781' };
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
      <div id="zKpis"></div>
      <div id="zBanner"></div>
      <section class="card a-card" style="margin-top:14px"><header class="card-head"><div><h3>${icon('pin')}مواقع المغاسل والمنشآت</h3><p>اختر الحي ونوع المنشأة، وتطلع لك على الخريطة وتحتها مع بعض.</p></div></header>
        <div class="card-body" id="finder"></div></section>
      <div id="bigMap" class="a-map" dir="ltr" style="margin-top:14px"></div>
      <div class="map-legend" id="mapLegend"></div>
      <div id="locList"></div>
      <div id="zInfo"></div>
      <datalist id="zDistList"></datalist>`;
    if (this.map) { this.map.remove(); this.map = null; }
    if (!window.L) { $('#bigMap').innerHTML = '<p class="muted-note">تعذّر تحميل الخريطة. تأكد من الإنترنت.</p>'; return; }
    const L = window.L;
    this.map = L.map('bigMap', { zoomControl: true, minZoom: 9 }).setView(RIYADH, 11);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles © Esri' }).addTo(this.map);
    await this.load();
    this.render();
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
    this.leads = (l.data || []).filter(x => x.lat != null);
  },
  async refresh() { /* الخريطة ما تتحدث لحظيًا */ },

  // ---------- المواقع (مغاسل / منشآت) وأحياء كل منطقة ----------
  entityBranches(kind) {
    if (!hasAny('laundries', 'facilities')) return [];
    if (!has(kind === 'laundry' ? 'laundries' : 'facilities')) return [];
    const role = kind === 'laundry' ? 'admin' : 'hotel';
    const owner = new Map(Ent.profiles.map(p => [p.id, p]));
    return Ent.branches.filter(b => b.active && b.lat != null && owner.get(b.owner_id)?.role === role)
      .map(b => ({ ...b, owner: owner.get(b.owner_id), fac: Ent.facilities.get(b.owner_id) }));
  },
  inside(z, list) { const ds = (z.districts || []).map(normD); return list.filter(b => ds.includes(normD(b.district))); },
  coverageOn() { return this.zones.some(z => z.active); },
  allPoints() {
    const pts = [];
    for (const k of ['laundry', 'facility']) for (const b of this.entityBranches(k)) pts.push([b.lat, b.lng]);
    for (const l of this.leads) pts.push([l.lat, l.lng]);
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
        ${dvRow('الفرع المسؤول', canE ? `<select class="input" id="zBranch" style="padding:7px 10px">${optionsHTML(this.lbranches.map(b => [b.id, b.name]), z.branch_id || '', 'ما انربطت بفرع')}</select>` : esc(br?.name || 'ما انربطت بفرع'))}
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
  f: { district: '', types: new Set(Object.keys(TYPE_COLOR)), src: { active: true, lead: true } },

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

  renderLayers(fit) {
    const L = window.L, map = this.map, f = this.f;
    if (!L || !map) return;
    const all = this.items();
    const withPlaces = [...new Set(all.map(i => i.district).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ar'));
    const restD = RIYADH_DISTRICTS.filter(d => !withPlaces.includes(d));
    const base = all.filter(i => (!f.district || i.district === f.district) && f.src[i.src]);
    const hasActive = all.some(i => i.src === 'active'), hasLead = all.some(i => i.src === 'lead');
    const typeKeys = Object.keys(TYPE_COLOR).filter(t => all.some(i => i.type === t));
    const zone = f.district ? this.zones.find(z => z.active && (z.districts || []).map(normD).includes(f.district)) : null;
    $('#finder').innerHTML = `
      <div class="form-grid" style="align-items:end">
        <label class="field"><span>الحي</span><select id="fDist" class="input"><option value="">كل الأحياء (${fmtNum(all.length)})</option>${withPlaces.length ? `<optgroup label="أحياء فيها مواقع">${withPlaces.map(d => `<option value="${esc(d)}"${d === f.district ? ' selected' : ''}>${esc(d)} (${fmtNum(all.filter(i => i.district === d).length)})</option>`).join('')}</optgroup>` : ''}<optgroup label="كل أحياء الرياض">${restD.map(d => `<option value="${esc(d)}"${d === f.district ? ' selected' : ''}>${esc(d)}</option>`).join('')}</optgroup></select></label>
        ${hasActive && hasLead ? `<div class="field"><span>المصدر</span><div class="chk-chips">
          <label class="chk-chip"><input type="checkbox" data-src="active"${f.src.active ? ' checked' : ''}><span>حسابات لاندريا</span></label>
          <label class="chk-chip"><input type="checkbox" data-src="lead"${f.src.lead ? ' checked' : ''}><span>زيارات ميدانية</span></label></div></div>` : ''}
        <div class="field full"><span>نوع المنشأة</span><div class="chk-chips">${typeKeys.map(t => `<label class="chk-chip"><input type="checkbox" data-type="${t}"${f.types.has(t) ? ' checked' : ''}><span><i class="dot" style="background:${TYPE_COLOR[t]};display:inline-block;width:9px;height:9px;border-radius:50%;margin-inline-end:6px"></i>${esc(FACILITY_TYPES[t] || 'أخرى')} (${fmtNum(base.filter(i => i.type === t).length)})</span></label>`).join('')}</div></div>
      </div>
      ${f.district ? `<p class="note-box" style="margin:12px 0 0">${zone ? `حي ${esc(f.district)} ضمن منطقة التغطية «${esc(zone.name)}».` : this.coverageOn() ? `حي ${esc(f.district)} خارج مناطق التغطية المفعّلة.` : 'التغطية مفتوحة للكل، ما فيه منطقة مفعّلة.'}</p>` : ''}`;
    const list = base.filter(i => f.types.has(i.type));

    // الخريطة
    if (this.mg) this.mg.remove();
    this.mg = L.layerGroup();
    this.markers = list.map(i => L.circleMarker([i.lat, i.lng], { radius: 8, color: TYPE_COLOR[i.type], weight: i.src === 'lead' ? 2.5 : 2, fillColor: i.src === 'lead' ? '#fff' : TYPE_COLOR[i.type], fillOpacity: .95 })
      .bindPopup(`<div class="pop"><b>${esc(i.name)}</b><small>${esc(i.typeText)}${i.district ? ` · حي ${esc(i.district)}` : ''}</small>${i.sub ? `<small>${esc(i.sub)}</small>` : ''}${i.address ? `<small>${esc(i.address)}</small>` : ''}${mapLink(i.lat, i.lng, 'فتح في خرائط قوقل')}</div>`).addTo(this.mg));
    this.mg.addTo(map);
    if (fit && list.length) map.fitBounds(list.map(i => [i.lat, i.lng]), { padding: [40, 40], maxZoom: 15 });
    $('#mapLegend').innerHTML = '<span><i style="background:#2a78d6"></i>دائرة ممتلئة: حساب مسجّل في لاندريا</span><span><i style="background:#fff;border:2px solid #2a78d6"></i>دائرة فاضية: منشأة سجّلها باحث في زيارة</span><span class="muted">· اللون حسب نوع المنشأة</span>';

    // القائمة تحت الخريطة
    const MAX = 200;
    $('#locList').innerHTML = `
      <section class="card a-card" style="margin-top:14px"><header class="card-head"><div><h3>${icon('pin')}المواقع (${fmtNum(list.length)})</h3><p>اضغط «على الخريطة» أو افتح الموقع في خرائط قوقل</p></div></header>
        <div class="card-body">${list.length ? `<div class="table-wrap"><table class="table h-table"><thead><tr><th>الاسم</th><th>النوع</th><th>المصدر</th><th>الحي</th><th>العنوان</th><th></th></tr></thead><tbody>
          ${list.slice(0, MAX).map((i, n) => `<tr><td><span class="cell-name">${esc(i.name)}</span>${i.sub ? `<span class="sub-cell">${esc(i.sub)}</span>` : ''}</td>
            <td data-label="النوع"><span class="tag" style="border-inline-start:3px solid ${TYPE_COLOR[i.type]}">${esc(i.typeText)}</span></td>
            <td data-label="المصدر">${i.src === 'active' ? '<span class="tag green">حساب لاندريا</span>' : '<span class="tag gray">زيارة ميدانية</span>'}</td>
            <td data-label="الحي">${esc(i.district || '—')}</td>
            <td data-label="العنوان">${esc(i.address || '—')}</td>
            <td style="white-space:nowrap"><button type="button" class="link-btn" data-pin="${n}">على الخريطة</button> ${mapLink(i.lat, i.lng, 'خرائط قوقل')}</td></tr>`).join('')}</tbody></table></div>
          ${list.length > MAX ? `<p class="muted-note">يعرض أول ${MAX} موقع، ضيّق الحي أو النوع لباقي المواقع.</p>` : ''}`
          : emptyHTML('map', 'ما فيه مواقع بهذا الاختيار', 'غيّر الحي أو النوع')}</div></section>`;
    $$('[data-pin]', $('#locList')).forEach(b => {
      b.onclick = () => {
        const n = Number(b.dataset.pin), i = list[n];
        $('#bigMap').scrollIntoView({ behavior: 'smooth', block: 'center' });
        map.setView([i.lat, i.lng], 16);
        this.markers[n].openPopup();
      };
    });
    const fe = $('#finder');
    fe.onchange = e => {
      const t = e.target;
      if (t.id === 'fDist') f.district = t.value;
      else if (t.dataset.type) t.checked ? f.types.add(t.dataset.type) : f.types.delete(t.dataset.type);
      else if (t.dataset.src) f.src[t.dataset.src] = t.checked;
      else return;
      this.renderLayers(true);
    };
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
