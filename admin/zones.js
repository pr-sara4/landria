'use strict';
/* =====================================================
   مناطق التغطية — وين نخدم، وأي فرع مسؤول عن كل منطقة
   كل منطقة لها حدود مرسومة على الخريطة. لو فيه منطقة مفعّلة بحدود، الطلب من فرع منشأة
   خارج المناطق المفعّلة يترفض (العنوان خارج التغطية). والتحقق يصير في قاعدة البيانات.
   ===================================================== */

const MAP_STATUS_COLOR = s => (s === 'signed' ? '#1baf7a' : s === 'rejected' ? '#e34948' : s === 'new' ? '#898781' : '#eb6834');
const zCode = z => `Z-${String(z.id).padStart(2, '0')}`;

// نقطة داخل مضلع [[lat,lng],...] (نفس خوارزمية قاعدة البيانات)
function inPoly(lat, lng, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i], [yj, xj] = poly[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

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
  dr: null,                       // رسم الحدود: { id, pts }
  map: null,
  groups: {},
  on: { zones: true, laundry: true, facility: true, lead: true },

  async show(el) {
    this.el = el;
    this.sel = this.sel && this.zones.some(z => z.id === this.sel) ? this.sel : null;
    this.dr = null;
    $('#pageTools').innerHTML = has('zones.create') ? `<button type="button" class="btn btn-primary" id="btnNewZone">${icon('plus')}منطقة جديدة</button>` : '';
    if (has('zones.create')) $('#btnNewZone').onclick = () => this.newZone();
    el.innerHTML = `
      <div id="zKpis"></div>
      <div id="zBanner"></div>
      <div class="toolbar" style="margin-top:14px"><div class="map-layers" id="mapLayers"></div></div>
      <div id="bigMap" class="a-map" dir="ltr"></div>
      <div id="zDraw"></div>
      <div class="map-legend" id="mapLegend"></div>
      <div id="zInfo"></div>`;
    if (this.map) { this.map.remove(); this.map = null; }
    if (!window.L) { $('#bigMap').innerHTML = '<p class="muted-note">تعذّر تحميل الخريطة. تأكد من الإنترنت.</p>'; return; }
    const L = window.L;
    this.map = L.map('bigMap', { zoomControl: true, minZoom: 9 }).setView(RIYADH, 11);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles © Esri' }).addTo(this.map);
    this.map.on('click', e => this.mapClick(e.latlng));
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
      db.from('coverage_zones').select('*').order('id'),
      db.from('landria_branches').select('*').order('id'),
      hasAny('research', 'field') ? db.from('field_leads').select('id,name,status,district,lat,lng,kind').limit(5000) : Promise.resolve({ data: [] }),
      hasAny('laundries', 'facilities') ? loadEntities(true) : Promise.resolve(),
    ]);
    if (z.error) throw z.error;
    this.zones = z.data;
    this.lbranches = b.data || [];
    this.leads = l.data || [];
  },
  async refresh() { /* الخريطة ما تتحدث لحظيًا عشان ما يضيع الرسم */ },

  // ---------- المواقع داخل كل منطقة ----------
  entityBranches(kind) {
    if (!hasAny('laundries', 'facilities')) return [];
    const role = kind === 'laundry' ? 'admin' : 'hotel';
    if (!has(kind === 'laundry' ? 'laundries' : 'facilities')) return [];
    const owner = new Map(Ent.profiles.map(p => [p.id, p]));
    return Ent.branches.filter(b => b.active && b.lat != null && owner.get(b.owner_id)?.role === role)
      .map(b => ({ ...b, owner: owner.get(b.owner_id), fac: Ent.facilities.get(b.owner_id) }));
  },
  inside(z, list) { return z.polygon ? list.filter(b => inPoly(b.lat, b.lng, z.polygon)) : []; },
  coverageOn() { return this.zones.some(z => z.active && z.polygon); },
  allPoints() {
    const pts = [];
    for (const z of this.zones) if (z.polygon) pts.push(...z.polygon);
    for (const k of ['laundry', 'facility']) for (const b of this.entityBranches(k)) pts.push([b.lat, b.lng]);
    for (const l of this.leads) pts.push([l.lat, l.lng]);
    return pts;
  },

  // ---------- العرض ----------
  render() {
    this.renderInfo();
    this.renderLayers();
  },

  renderInfo() {
    const zs = this.zones, active = zs.filter(z => z.active);
    const fb = this.entityBranches('facility');
    const cover = this.coverageOn();
    const covered = cover ? fb.filter(b => active.some(z => z.polygon && inPoly(b.lat, b.lng, z.polygon))) : fb;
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
      ? `<p class="note-box" style="margin:14px 0 0">التغطية شغّالة: أي طلب من فرع منشأة خارج المناطق المفعّلة يترفض بسبب «العنوان خارج التغطية».</p>`
      : `<p class="note-box" style="margin:14px 0 0">التغطية مفتوحة: ما فيه منطقة مفعّلة بحدود، فكل الطلبات مقبولة. أول ما تفعّل منطقة وترسم حدودها، الطلبات من خارج المناطق المفعّلة تترفض تلقائيًا.</p>`;

    const laund = this.entityBranches('laundry');
    const rows = zs.map(z => {
      const br = this.lbranches.find(b => b.id === z.branch_id);
      return `<tr data-z="${z.id}" class="${this.sel === z.id ? 'sel-row' : ''}" style="cursor:pointer">
        <td><span class="cell-name">${esc(z.name)}</span><span class="sub-cell" dir="ltr" style="text-align:start">${zCode(z)}</span></td>
        <td data-label="الفرع">${esc(br?.name || '—')}</td>
        <td data-label="الأحياء">${esc((z.districts || []).join('، ') || '—')}</td>
        <td data-label="منشآت" class="num">${z.polygon && has('facilities') ? this.inside(z, fb).length : '—'}</td>
        <td data-label="مغاسل" class="num">${z.polygon && has('laundries') ? this.inside(z, laund).length : '—'}</td>
        <td data-label="الساعات">${esc(z.hours || '—')}</td>
        <td>${z.active ? '<span class="badge done">مفعّلة</span>' : '<span class="badge off">غير مفعّلة</span>'}${z.polygon ? '' : ' <span class="tag amber">بدون حدود</span>'}</td></tr>`;
    }).join('');
    const z = zs.find(x => x.id === this.sel);
    $('#zInfo').innerHTML = `
      <div class="a-row"><section class="card a-card"><header class="card-head"><div><h3>${icon('map')}المناطق</h3><p>اضغط على منطقة في الجدول أو على الخريطة لتفاصيلها</p></div></header>
        <div class="card-body">${zs.length ? `<div class="table-wrap"><table class="table h-table"><thead><tr><th>المنطقة</th><th>الفرع</th><th>الأحياء</th><th>منشآت</th><th>مغاسل</th><th>الساعات</th><th>الحالة</th></tr></thead><tbody>${rows}</tbody></table></div>`
          : emptyHTML('map', 'ما فيه مناطق بعد', has('zones.create') ? 'أضف أول منطقة وارسم حدودها على الخريطة' : '')}</div></section></div>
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
      ${z.active ? '' : '<p class="note-box">المنطقة غير مفعّلة: الطلبات من فروع المنشآت داخلها تترفض لو كانت التغطية شغّالة (فيه منطقة ثانية مفعّلة).</p>'}
      <dl class="dv-grid">
        ${dvRow('الفرع المسؤول', canE ? `<select class="input" id="zBranch" style="padding:7px 10px">${optionsHTML(this.lbranches.map(b => [b.id, b.name]), z.branch_id || '', 'ما انربطت بفرع')}</select>` : esc(br?.name || 'ما انربطت بفرع'))}
        ${dvRow('ساعات الخدمة', canE ? `<input class="input" id="zHours" maxlength="60" value="${esc(z.hours || '')}" placeholder="مثال: 8 ص – 11 م" style="padding:7px 10px">` : esc(z.hours))}
        ${dvRow('منشآت داخل المنطقة', z.polygon ? (has('facilities') ? fmtNum(inF.length) : '—') : 'ارسم الحدود أول')}
        ${dvRow('مغاسل داخل المنطقة', z.polygon ? (has('laundries') ? fmtNum(inL.length) : '—') : 'ارسم الحدود أول')}
        ${dvRow('حدود المنطقة', z.polygon ? `${z.polygon.length} نقطة` : '<span class="tag amber">ما انرسمت</span>')}
      </dl>
      <div class="dv-sec"><h4>${icon('pin')}الأحياء</h4><div class="chk-chips" style="gap:6px">${chips}</div>
        ${canE ? `<div class="input-row" style="margin-top:10px"><input class="input" id="zAdd" placeholder="اسم حي جديد…" maxlength="80"><button type="button" class="btn btn-light btn-sm" id="zAddBtn">إضافة حي</button>
          ${z.polygon ? '<button type="button" class="btn btn-light btn-sm" id="zSuggest">اقتراح من المواقع داخل الحدود</button>' : ''}</div>` : ''}</div>
      ${has('facilities') || has('laundries') ? `<div class="dv-sec"><h4>${icon('building')}داخل الحدود</h4>
        ${inF.length || inL.length ? `<ul class="dv-list">${inF.map(b => `<li><b>${esc(b.fac?.brand_name || b.owner.name)}</b> <span class="tag green">منشأة</span><span class="sub-cell">${esc(b.name)} · ${esc(b.district || '')}</span></li>`).join('')}
          ${inL.map(b => `<li><b>${esc(b.fac?.brand_name || b.owner.name)}</b> <span class="tag">مغسلة</span><span class="sub-cell">${esc(b.name)} · ${esc(b.district || '')}</span></li>`).join('')}</ul>`
          : '<p class="muted-note" style="padding:8px 0">ما فيه مواقع داخل الحدود</p>'}</div>` : ''}
      ${canE ? `<div class="dv-actions"><button type="button" class="btn btn-light" id="zDraw1">${icon('edit')}${z.polygon ? 'إعادة رسم الحدود' : 'رسم الحدود'}</button>
        ${z.polygon ? `<button type="button" class="btn btn-light" id="zClear">مسح الحدود</button>` : ''}
        <button type="button" class="btn ${z.active ? 'btn-light' : 'btn-primary'}" id="zToggle">${icon('power')}${z.active ? 'إيقاف المنطقة' : 'تفعيل المنطقة'}</button></div>` : ''}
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
    const add = () => {
      const n = $('#zAdd').value.trim();
      if (n.length < 2) return;
      const other = this.zones.find(x => x.id !== z.id && (x.districts || []).includes(n));
      if (other) { toast(`حي ${n} موجود في ${other.name}`); return; }
      if ((z.districts || []).includes(n)) { toast('الحي موجود'); return; }
      upd({ districts: [...(z.districts || []), n] }, `انضاف حي ${n}`);
    };
    $('#zAddBtn').onclick = add;
    $('#zAdd').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    $('#zSuggest')?.addEventListener('click', () => {
      const names = new Set(z.districts || []);
      for (const b of [...this.inside(z, fb), ...this.inside(z, laund)]) if (b.district) names.add(b.district.replace(/^حي\s+/, ''));
      if (names.size === (z.districts || []).length) { toast('ما فيه أحياء جديدة'); return; }
      upd({ districts: [...names] }, 'انضافت الأحياء من المواقع داخل الحدود');
    });
    $('#zDraw1').onclick = () => this.startDraw(z);
    $('#zClear')?.addEventListener('click', async () => {
      const ok = await confirmAsk('مسح حدود المنطقة؟', z.active ? 'المنطقة مفعّلة: لو مسحت حدودها ما تنحسب في التغطية.' : 'تقدر ترسمها من جديد.', 'مسح');
      if (ok) upd({ polygon: null }, 'انمسحت الحدود');
    });
    $('#zToggle').onclick = async () => {
      if (!z.active) {
        if (!z.branch_id) { toast('اربط المنطقة بفرع أول'); return; }
        if (!z.polygon) { toast('ارسم حدود المنطقة أول'); return; }
        upd({ active: true }, `تفعّلت ${z.name}`);
        return;
      }
      const others = this.zones.some(x => x.id !== z.id && x.active && x.polygon);
      const ok = await confirmAsk(`إيقاف ${z.name}؟`, others ? 'فروع المنشآت داخل هذي المنطقة ما راح يقدرون يطلبون إلا لو كانت داخل منطقة مفعّلة ثانية.' : 'هذي آخر منطقة مفعّلة: بعد الإيقاف تصير التغطية مفتوحة للكل.', 'إيقاف المنطقة');
      if (ok) upd({ active: false }, `انوقفت ${z.name}`);
    };
  },

  select(id) {
    this.sel = id;
    this.renderInfo();
    this.renderLayers();
    if (id) {
      const z = this.zones.find(x => x.id === id);
      if (z?.polygon) this.map.fitBounds(z.polygon, { padding: [50, 50], maxZoom: 14 });
      document.getElementById('zInfo').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  },

  // ---------- طبقات الخريطة ----------
  renderLayers() {
    const L = window.L, map = this.map;
    if (!L || !map) return;
    for (const g of Object.values(this.groups)) g.remove();
    this.groups = {};
    const mk = (lat, lng, color, html) => L.circleMarker([lat, lng], { radius: 8, color: '#fff', weight: 2, fillColor: color, fillOpacity: .95 }).bindPopup(`<div class="pop">${html}</div>`);
    const parts = [];

    const zl = L.layerGroup();
    for (const z of this.zones) {
      if (!z.polygon) continue;
      const sel = this.sel === z.id;
      const poly = L.polygon(z.polygon, z.active
        ? { color: '#1baf7a', weight: sel ? 4 : 2, fillColor: '#1baf7a', fillOpacity: sel ? .3 : .16 }
        : { color: '#898781', weight: sel ? 4 : 2, dashArray: '6 6', fillColor: '#898781', fillOpacity: sel ? .25 : .1 });
      poly.bindTooltip(`${z.name}${z.active ? '' : ' (غير مفعّلة)'}`, { permanent: true, direction: 'center', className: 'zone-label' });
      poly.on('click', e => { if (this.dr) return; window.L.DomEvent.stopPropagation(e); this.select(z.id); });
      poly.addTo(zl);
    }
    this.groups.zones = zl;
    parts.push(['zones', 'var(--viz-3)', 'حدود المناطق', this.zones.filter(z => z.polygon).length]);

    if (has('laundries')) {
      const arr = this.entityBranches('laundry').map(b => mk(b.lat, b.lng, '#2a78d6', `<b>${esc(b.fac?.brand_name || b.owner.name)}</b><small>${esc(b.name)}</small><small>${esc(b.address)}</small>${mapLink(b.lat, b.lng, 'فتح في خرائط قوقل')}`));
      this.groups.laundry = L.layerGroup(arr); parts.push(['laundry', 'var(--viz-1)', 'مغاسل', arr.length]);
    }
    if (has('facilities')) {
      const arr = this.entityBranches('facility').map(b => mk(b.lat, b.lng, '#7c3aed', `<b>${esc(b.fac?.brand_name || b.owner.name)}</b><small>${esc(b.name)} · ${esc(typeName(b.fac))}</small><small>${esc(b.address)}</small>${mapLink(b.lat, b.lng, 'فتح في خرائط قوقل')}`));
      this.groups.facility = L.layerGroup(arr); parts.push(['facility', '#7c3aed', 'منشآت', arr.length]);
    }
    if (hasAny('research', 'field')) {
      const arr = this.leads.map(x => mk(x.lat, x.lng, MAP_STATUS_COLOR(x.status),
        `<b>${esc(x.name)}</b><small>${esc(LEAD_KIND[x.kind] || '')}${x.district ? ` · ${esc(x.district)}` : ''}</small><small>${LEAD_STATUS[x.status]?.[0] || ''}</small>${mapLink(x.lat, x.lng, 'فتح في خرائط قوقل')}`));
      this.groups.lead = L.layerGroup(arr); parts.push(['lead', 'var(--viz-2)', 'مغاسل مرصودة', arr.length]);
    }
    for (const [k, g] of Object.entries(this.groups)) if (this.on[k]) g.addTo(map);
    $('#mapLayers').innerHTML = parts.map(([k, c, t, n]) => `<label class="layer-opt"><input type="checkbox" data-layer="${k}"${this.on[k] ? ' checked' : ''}><span class="dot" style="background:${c}"></span>${t} <span class="muted">(${n})</span></label>`).join('');
    $('#mapLayers').onchange = e => {
      const k = e.target.dataset.layer;
      if (!k) return;
      this.on[k] = e.target.checked;
      this.on[k] ? this.groups[k].addTo(map) : map.removeLayer(this.groups[k]);
    };
    $('#mapLegend').innerHTML = (hasAny('research', 'field') ? [['#898781', 'مرصودة جديدة'], ['#eb6834', 'قيد المتابعة'], ['#1baf7a', 'تم تسجيلها'], ['#e34948', 'مرفوضة']].map(([c2, t]) => `<span><i style="background:${c2}"></i>${t}</span>`).join('') + '<span class="muted">· ألوان نقاط المغاسل المرصودة</span>' : '');
    this.drawTemp();
  },

  // ---------- رسم حدود منطقة ----------
  startDraw(z) {
    this.dr = { id: z.id, name: z.name, pts: [] };
    this.on.zones = true;
    this.renderDrawBar();
    this.drawTemp();
    this.map.getContainer().style.cursor = 'crosshair';
    document.getElementById('bigMap').scrollIntoView({ behavior: 'smooth', block: 'center' });
  },
  mapClick(ll) {
    if (!this.dr) return;
    if (!inRiyadh(ll)) { toast('النقطة لازم تكون داخل الرياض'); return; }
    this.dr.pts.push([Number(ll.lat.toFixed(6)), Number(ll.lng.toFixed(6))]);
    this.renderDrawBar();
    this.drawTemp();
  },
  drawTemp() {
    const L = window.L;
    this.tempLayer?.remove();
    if (!this.dr || !L || !this.map) return;
    const pts = this.dr.pts, g = L.layerGroup();
    if (pts.length >= 3) L.polygon(pts, { color: '#2a78d6', weight: 3, fillColor: '#2a78d6', fillOpacity: .18 }).addTo(g);
    else if (pts.length === 2) L.polyline(pts, { color: '#2a78d6', weight: 3 }).addTo(g);
    pts.forEach((p, i) => L.circleMarker(p, { radius: 6, color: '#fff', weight: 2, fillColor: i === 0 ? '#e34948' : '#2a78d6', fillOpacity: 1 }).addTo(g));
    this.tempLayer = g.addTo(this.map);
  },
  renderDrawBar() {
    const d = this.dr, box = $('#zDraw');
    if (!d) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="note-box" style="margin:12px 0 0;display:flex;flex-wrap:wrap;gap:10px;align-items:center">
      <span>رسم حدود <b>${esc(d.name)}</b>: اضغط على الخريطة لإضافة نقاط حول المنطقة (${d.pts.length} نقطة، تحتاج 3 على الأقل).</span><span class="grow" style="flex:1"></span>
      <button type="button" class="btn btn-light btn-sm" id="drUndo"${d.pts.length ? '' : ' disabled'}>تراجع</button>
      <button type="button" class="btn btn-light btn-sm" id="drReset"${d.pts.length ? '' : ' disabled'}>مسح النقاط</button>
      <button type="button" class="btn btn-primary btn-sm" id="drSave"${d.pts.length >= 3 ? '' : ' disabled'}>حفظ الحدود</button>
      <button type="button" class="btn btn-light btn-sm" id="drCancel">إلغاء</button></div>`;
    $('#drUndo').onclick = () => { d.pts.pop(); this.renderDrawBar(); this.drawTemp(); };
    $('#drReset').onclick = () => { d.pts = []; this.renderDrawBar(); this.drawTemp(); };
    $('#drCancel').onclick = () => this.endDraw();
    $('#drSave').onclick = async e => {
      await busy(e.currentTarget, async () => {
        const { error } = await db.from('coverage_zones').update({ polygon: d.pts }).eq('id', d.id);
        if (error) { toast(errText(error)); return; }
        toast('تم حفظ حدود المنطقة ✓');
        this.endDraw();
        await this.load(); this.render();
      });
    };
  },
  endDraw() {
    this.dr = null;
    this.tempLayer?.remove();
    this.map.getContainer().style.cursor = '';
    $('#zDraw').innerHTML = '';
  },

  // ---------- منطقة جديدة ----------
  newZone() {
    openView(`
      <form id="formZone" novalidate>
        <header class="dlg-head"><h2>منطقة جديدة</h2><p>بعد الإضافة ارسم حدودها على الخريطة، وبعدها فعّلها.</p></header>
        <div class="form-grid">
          <label class="field"><span>اسم المنطقة *</span><input name="name" class="input" maxlength="60" placeholder="مثال: شمال الرياض"></label>
          <label class="field"><span>الفرع المسؤول</span><select name="branch" class="input">${optionsHTML(this.lbranches.map(b => [b.id, b.name]), '', 'بدون فرع')}</select></label>
          <label class="field full"><span>ساعات الخدمة</span><input name="hours" class="input" maxlength="60" placeholder="مثال: 8 ص – 11 م"></label>
        </div>
        <p class="form-error" id="znErr" hidden></p>
        <div class="dlg-actions" style="margin-top:18px"><button class="btn btn-primary btn-lg" type="submit">${icon('check')}إضافة المنطقة</button><button class="btn btn-light btn-lg" type="button" data-close>إلغاء</button></div>
      </form>`);
    const form = $('#formZone');
    form.onsubmit = async e => {
      e.preventDefault();
      const f = form.elements, err = $('#znErr');
      const name = f.name.value.trim();
      if (name.length < 2) { err.textContent = 'اكتب اسم المنطقة'; err.hidden = false; return; }
      if (this.zones.some(z => norm(z.name) === norm(name))) { err.textContent = 'هذي المنطقة موجودة'; err.hidden = false; return; }
      await busy(e.submitter, async () => {
        const { data, error } = await db.from('coverage_zones').insert({ name, branch_id: Number(f.branch.value) || null, hours: f.hours.value.trim() || null }).select('id').single();
        if (error) { err.textContent = errText(error); err.hidden = false; return; }
        $('#dlgView').close();
        toast(`انضافت ${name} ✓ ارسم حدودها الحين`);
        await this.load();
        this.sel = data.id;
        this.render();
        this.select(data.id);
      });
    };
  },
};
