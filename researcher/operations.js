'use strict';
/* =====================================================
   التشغيل: صفحات المغاسل والمنشآت (تحديد، إيقاف، حذف) والطلبات
   ===================================================== */

/* ---------- بيانات المغاسل والمنشآت (تتحمل مرة وتتشارك بين الصفحات) ---------- */
const Ent = { profiles: [], facilities: new Map(), branches: [], stats: { laundries: [], facilities: [] }, at: 0 };

async function loadEntities(force = false) {
  if (!force && Date.now() - Ent.at < 20000) return;
  const [p, f, b, s] = await Promise.all([
    db.from('profiles').select('id,role,username,name,phone,email,active,created_at,laundry_id,org_id,branch_id').neq('role', 'staff').order('created_at', { ascending: false }).limit(5000),
    db.from('facilities').select('*').limit(5000),
    db.from('branches').select('*').order('created_at').limit(10000),
    hasAny('laundries', 'facilities') ? rpc(db, 'staff_entity_stats') : Promise.resolve({ laundries: [], facilities: [] }),
  ]);
  for (const r of [p, f, b]) if (r.error) throw r.error;
  Ent.profiles = p.data;
  Ent.facilities = new Map(f.data.map(x => [x.id, x]));
  Ent.branches = b.data;
  Ent.stats = s;
  Ent.at = Date.now();
}

const statOf = (kind, id) => (Ent.stats[kind] || []).find(x => x.id === id) || {};
const typeName = f => facilityTypeText(f);

// حالة المغسلة / المنشأة
function entityState(p, kind) {
  const f = Ent.facilities.get(p.id);
  const brs = Ent.branches.filter(b => b.owner_id === p.id && b.active);
  if (!p.active) return ['موقوفة', 'off'];
  if (!facilityComplete(f, true) || !brs.length) return ['بياناتها ناقصة', 'wait'];
  return [kind === 'laundry' ? 'نشطة' : 'نشطة', 'done'];
}

/* ---------- المغاسل: إعدادات التشغيل (مبسط / متعدد الأقسام) وصلاحيات الموظفين ---------- */
const LAUNDRY_STEPS = [['receive', 'الاستلام'], ['sort', 'الفرز'], ['wash', 'الغسيل والتجفيف'], ['iron', 'الكوي'],
  ['quality', 'فحص الجودة'], ['pack', 'التغليف'], ['deliver', 'التسليم']];
const LOCKED_STEPS = ['receive', 'wash', 'deliver'];
const stepText = k => (LAUNDRY_STEPS.find(s => s[0] === k) || [k, k])[1];
const staffPermsText = x => [...(x.laundry_perms || []).filter(p => p !== 'manage').map(stepText),
  ...((x.laundry_perms || []).includes('manage') ? ['الإدارة'] : [])].join('، ') || '—';

function opsSection(f, canEdit) {
  const mode = f.ops_mode || 'simple';
  const on = f.ops_steps || LAUNDRY_STEPS.map(s => s[0]);
  const summary = mode === 'multi'
    ? `تشغيل متعدد الأقسام · المراحل المفعلة (${on.length}): ${on.map(stepText).join('، ')}`
    : 'تشغيل مبسط (شاشة موحدة)';
  if (!canEdit || !f.id) return `<div class="dv-sec"><h4>${icon('layers')}إعدادات التشغيل</h4><p class="muted-note" style="padding:8px 0">${esc(summary)}</p></div>`;
  return `<form class="dv-sec ops-form" id="opsForm" novalidate><h4>${icon('layers')}إعدادات التشغيل</h4>
      <div class="ops-modes">
        <label><input type="radio" name="mode" value="simple"${mode === 'simple' ? ' checked' : ''}> تشغيل مبسط (شاشة موحدة)</label>
        <label><input type="radio" name="mode" value="multi"${mode === 'multi' ? ' checked' : ''}> تشغيل متعدد الأقسام</label>
      </div>
      <div class="ops-steps" ${mode === 'multi' ? '' : 'hidden'}><span class="muted">مراحل التشغيل المفعلة</span>
        ${LAUNDRY_STEPS.map(([k, n]) => `<label><input type="checkbox" name="step" value="${k}"${on.includes(k) || LOCKED_STEPS.includes(k) ? ' checked' : ''}${LOCKED_STEPS.includes(k) ? ' disabled' : ''}> ${n}</label>`).join('')}
        <span class="muted">المراحل المفعلة: <b data-ops-count></b></span>
      </div>
      <button type="submit" class="btn btn-light btn-sm">${icon('check')}حفظ إعدادات التشغيل</button>
    </form>`;
}

function bindOpsForm(root, laundryId, f, done) {
  const form = $('#opsForm', root);
  if (!form) return;
  const sync = () => {
    $('.ops-steps', form).hidden = form.elements.mode.value !== 'multi';
    $('[data-ops-count]', form).textContent = $('input[name="step"]:checked', form).length;
  };
  form.addEventListener('change', sync);
  sync();
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const p_steps = $('input[name="step"]:checked', form).map(x => x.value);
    if (!p_steps.some(k => ['iron', 'quality', 'pack'].includes(k))) { toast('فعّلوا الكوي أو فحص الجودة أو التغليف'); return; }
    await busy(e.submitter, async () => {
      try {
        const res = await rpc(db, 'laundry_set_ops', { p_mode: form.elements.mode.value, p_steps, p_laundry: laundryId });
        Object.assign(f, res);
        toast('تم حفظ إعدادات التشغيل ✓');
        done();
      } catch (ex) { toast(errText(ex)); }
    });
  });
}

function entityPage(kind) {
  const isL = kind === 'laundry';
  const role = isL ? 'admin' : 'hotel';
  const perm = isL ? 'laundries' : 'facilities';
  const state = { q: '', status: '', sort: 'new', sel: new Set() };   // sel: الحسابات المحددة
  const page = {
    icon: isL ? 'washer' : 'building',
    group: 'التشغيل',
    title: () => (isL ? 'المغاسل' : 'المنشآت'),
    sub: () => (isL ? 'المغاسل المسجلة في لندريا، وأداء كل مغسلة' : 'الفنادق والشقق والمطاعم المسجلة، وطلباتها'),
    allowed: () => has(perm),
    async show(el) {
      this.el = el;
      // رابط التسجيل: ترسله للمغسلة أو المنشأة وتسجّل حسابها بنفسها
      if (signupUrl(kind)) {
        $('#pageTools').innerHTML = `<button type="button" class="btn btn-primary" id="btnSignupLink">${icon('link')}رابط التسجيل</button>`;
        $('#btnSignupLink').onclick = () => openSignupLinkDialog(kind);
      }
      el.innerHTML = skeleton(3);
      await loadEntities(true);
      this.draw();
    },
    async refresh() { await loadEntities(true); this.draw(); },
    rows() {
      const list = Ent.profiles.filter(p => p.role === role && !p.org_id);
      return list.map(p => {
        const f = Ent.facilities.get(p.id) || {};
        const st = statOf(isL ? 'laundries' : 'facilities', p.id);
        return {
          p, f, st, state: entityState(p, kind),
          branches: Ent.branches.filter(b => b.owner_id === p.id && b.active).length,
          people: Ent.profiles.filter(x => x.org_id === p.id || (isL && x.laundry_id === p.id)).length,
        };
      });
    },
    draw() {
      const all = this.rows();
      const q = norm(state.q);
      let rows = all.filter(r => (!state.status || r.state[0] === state.status)
        && (!q || norm(`${r.f.brand_name || ''} ${r.p.name} ${r.p.username} ${r.p.phone || ''} ${r.f.cr_number || ''}`).includes(q)));
      rows.sort((a, b) => (state.sort === 'orders' ? nz(b.st.orders) - nz(a.st.orders) : Date.parse(b.p.created_at) - Date.parse(a.p.created_at)));
      // التحديد (لمن عنده صلاحية التعديل): نشيل اللي ما عاد يطلع بالفلتر
      const canSel = has(perm + '.edit'), sel = state.sel, shownIds = new Set(rows.map(r => r.p.id));
      for (const id of [...sel]) if (!shownIds.has(id)) sel.delete(id);
      const allOn = canSel && rows.length > 0 && rows.every(r => sel.has(r.p.id));
      const selBox = r => (canSel ? `<td class="sel-cell"><input type="checkbox" class="sel-box" data-sel="${r.p.id}"${sel.has(r.p.id) ? ' checked' : ''} aria-label="تحديد ${esc(r.f.brand_name || r.p.name)}"></td>` : '');
      const selHead = canSel ? `<th class="sel-cell"><input type="checkbox" class="sel-box" id="entSelHead"${allOn ? ' checked' : ''} aria-label="تحديد الكل" title="تحديد الكل"></th>` : '';

      const active = all.filter(r => r.state[1] === 'done').length;
      const incomplete = all.filter(r => r.state[1] === 'wait').length;
      const off = all.filter(r => !r.p.active).length;
      const orders = all.reduce((s, r) => s + nz(r.st.orders), 0);
      const kpis = [
        kpi({ ic: isL ? 'washer' : 'building', label: isL ? 'المغاسل المسجلة' : 'المنشآت المسجلة', value: fmtNum(all.length), foot: `${fmtNum(all.reduce((s, r) => s + r.branches, 0))} فرع نشط` }),
        kpi({ ic: 'checkCircle', label: 'نشطة وجاهزة', value: fmtNum(active), foot: isL ? 'تستقبل الطلبات' : 'تقدر ترسل طلبات' }),
        kpi({ ic: 'clock', label: 'بياناتها ناقصة', value: fmtNum(incomplete), foot: 'ما كمّلت التسجيل' }),
        kpi({ ic: 'cart', label: 'إجمالي الطلبات', value: fmtNum(orders), foot: `${fmtNum(off)} حساب موقوف` }),
      ].join('');

      const statusOpts = ['نشطة', 'بياناتها ناقصة', 'موقوفة'].map(s => `<option value="${s}"${state.status === s ? ' selected' : ''}>${s}</option>`).join('');
      const head = isL
        ? selHead + '<th>المغسلة</th><th>الحالة</th><th>الفروع</th><th>المناديب</th><th>الطلبات</th><th>القطع</th><th>متوسط الزمن</th><th>آخر طلب</th><th>التسجيل</th><th></th>'
        : selHead + '<th>المنشأة</th><th>النوع</th><th>الحالة</th><th>الفروع</th><th>الطلبات</th><th>المستعجلة</th><th>القطع</th><th>آخر طلب</th><th>التسجيل</th><th></th>';
      const body = rows.map(r => {
        const common = `<td data-label="الطلبات" class="num">${fmtNum(nz(r.st.orders))}${nz(r.st.active) ? `<span class="sub-cell">${r.st.active} جارية</span>` : ''}</td>`;
        const last = `<td data-label="آخر طلب" class="h-date">${r.st.last_order ? ago(Date.parse(r.st.last_order)) : '—'}</td>`;
        const reg = `<td data-label="التسجيل" class="h-date">${fmtDate(Date.parse(r.p.created_at))}</td>`;
        const open = `<td><button type="button" class="btn-details" data-open="${r.p.id}">التفاصيل${icon('chevron')}</button></td>`;
        const name = `<td><span class="cell-name">${esc(r.f.brand_name || r.p.name)}</span><span class="sub-cell" dir="ltr" style="text-align:start">@${esc(r.p.username)}</span></td>`;
        const badge = `<td><span class="badge ${r.state[1]}">${r.state[0]}</span></td>`;
        return isL
          ? `<tr${sel.has(r.p.id) ? ' class="row-sel"' : ''}>${selBox(r)}${name}${badge}<td data-label="الفروع" class="num">${r.branches}</td><td data-label="المناديب" class="num">${r.people}</td>${common}
             <td data-label="القطع" class="num">${fmtNum(nz(r.st.pieces))}</td><td data-label="متوسط الزمن" class="num">${fmtHours(r.st.avg_hours)}</td>${last}${reg}${open}</tr>`
          : `<tr${sel.has(r.p.id) ? ' class="row-sel"' : ''}>${selBox(r)}${name}<td><span class="tag">${esc(typeName(r.f))}</span></td>${badge}<td data-label="الفروع" class="num">${r.branches}</td>${common}
             <td data-label="المستعجلة" class="num">${fmtNum(nz(r.st.urgent))}</td><td data-label="القطع" class="num">${fmtNum(nz(r.st.pieces))}</td>${last}${reg}${open}</tr>`;
      }).join('');

      this.el.innerHTML = `
        <div class="kpi-grid">${kpis}</div>
        <div class="a-row"><section class="card a-card"><div class="card-body">
          <div class="toolbar">
            <div class="search-box">${icon('search')}<input class="input" id="entQ" type="search" placeholder="ابحثوا بالاسم أو الجوال أو السجل التجاري" value="${esc(state.q)}"></div>
            <select class="input" id="entStatus"><option value="">كل الحالات</option>${statusOpts}</select>
            <select class="input" id="entSort"><option value="new"${state.sort === 'new' ? ' selected' : ''}>الأحدث تسجيلًا</option><option value="orders"${state.sort === 'orders' ? ' selected' : ''}>الأكثر طلبات</option></select>
            <span class="grow"></span><span class="count">${rows.length} من ${all.length}</span>
          </div>
          ${canSel && sel.size ? `<div class="sel-bar"><span>${icon('checkCircle')}محدد <b>${fmtNum(sel.size)}</b> ${isL ? 'مغسلة' : 'منشأة'}</span>
            <span class="sel-acts"><button type="button" class="link-btn" id="entSelNone">إلغاء التحديد</button>
            <button type="button" class="btn btn-light btn-sm" data-bulk="on">${icon('power')}تفعيل</button>
            <button type="button" class="btn btn-light btn-sm br-off" data-bulk="off">${icon('power')}إيقاف</button>
            <button type="button" class="btn btn-danger btn-sm" data-bulk="del">${icon('trash')}حذف</button></span></div>` : ''}
          ${rows.length ? `<div class="table-wrap"><table class="table h-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`
            : emptyHTML(page.icon, all.length ? 'ما فيه نتائج' : (isL ? 'ما فيه مغاسل مسجلة بعد' : 'ما فيه منشآت مسجلة بعد'), all.length ? 'غيّروا البحث أو الفلتر' : 'تظهر هنا أول ما يسجّلون')}
        </div></section></div>`;

      const q$ = $('#entQ', this.el);
      q$.oninput = () => { state.q = q$.value; this.draw(); const n = $('#entQ', this.el); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
      $('#entStatus', this.el).onchange = e => { state.status = e.target.value; this.draw(); };
      $('#entSort', this.el).onchange = e => { state.sort = e.target.value; this.draw(); };
      $$('[data-open]', this.el).forEach(b => { b.onclick = () => this.open(b.dataset.open); });
      if (canSel) this.bindSelection(rows);
    },
    bindSelection(rows) {
      const sel = state.sel;
      const head = $('#entSelHead', this.el);
      if (head) head.indeterminate = sel.size > 0 && !head.checked;
      head?.addEventListener('change', () => { if (head.checked) rows.forEach(r => sel.add(r.p.id)); else sel.clear(); this.draw(); });
      $$('[data-sel]', this.el).forEach(b => b.addEventListener('change', () => { if (b.checked) sel.add(b.dataset.sel); else sel.delete(b.dataset.sel); this.draw(); }));
      $('#entSelNone', this.el)?.addEventListener('click', () => { sel.clear(); this.draw(); });
      $$('[data-bulk]', this.el).forEach(b => b.addEventListener('click', e => this.bulk(b.dataset.bulk, e.currentTarget)));
    },
    // إيقاف / تفعيل / حذف المحدد
    async bulk(act, btn) {
      const ids = [...state.sel];
      const list = ids.map(id => this.rows().find(r => r.p.id === id)).filter(Boolean);
      const names = list.slice(0, 3).map(r => r.f.brand_name || r.p.name).join('، ') + (list.length > 3 ? ` و${list.length - 3} غيرها` : '');
      const what = isL ? 'مغاسل' : 'منشآت';
      if (act === 'del') {
        const ok = await confirmAsk(`حذف ${fmtNum(list.length)} ${what} نهائيًا؟`,
          `${names}. ينحذف الحساب مع بياناته وفروعه و${isL ? 'مناديبه' : 'حسابات فروعه'}، وما يرجع. اللي عنده طلبات ما ينحذف عشان ما تضيع الفواتير، وتقدر توقفه بدل الحذف.`, 'حذف نهائي');
        if (!ok) return;
        await busy(btn, async () => {
          try {
            const r = await callFunction(db, { action: 'accounts_delete', ids });
            state.sel.clear();
            await this.refresh();
            if (r.skipped?.length) await confirmAsk(`انحذف ${fmtNum(r.deleted)}، وما انحذف ${fmtNum(r.skipped.length)}`, `عندهم طلبات مسجلة، فما ينحذفون عشان ما تضيع الفواتير: ${r.skipped.join('، ')}. تقدرون توقفونهم بدل الحذف.`, 'تمام');
            else toast(`انحذف ${fmtNum(r.deleted)} ${what}`);
          } catch (ex) { toast(errText(ex)); }
        });
        return;
      }
      const on = act === 'on';
      const todo = list.filter(r => r.p.active !== on);
      if (!todo.length) { toast(on ? 'كلها مفعّلة' : 'كلها موقوفة'); return; }
      const ok = await confirmAsk(on ? `تفعيل ${fmtNum(todo.length)} ${what}؟` : `إيقاف ${fmtNum(todo.length)} ${what}؟`,
        on ? `${names}. يرجعون يدخلون، والحسابات التابعة يفعّلها صاحب الحساب.` : `${names}. ما راح يقدرون يدخلون ولا يستقبلون طلبات، ومعهم حساباتهم التابعة.`, on ? 'تفعيل' : 'إيقاف');
      if (!ok) return;
      await busy(btn, async () => {
        let done = 0;
        for (const r of todo) { try { await callFunction(db, { action: 'staff_update', id: r.p.id, active: on }); done++; } catch { /* نكمل الباقي */ } }
        state.sel.clear();
        await this.refresh();
        toast(on ? `تم تفعيل ${fmtNum(done)}` : `تم إيقاف ${fmtNum(done)}`);
      });
    },
    open(id) {
      const r = this.rows().find(x => x.p.id === id);
      if (!r) return;
      const { p, f, st } = r;
      const brs = Ent.branches.filter(b => b.owner_id === id);
      // المغسلة: مناديبها (laundry_id) وموظفين فروعها (org_id). المنشأة: حسابات فروعها
      const people = Ent.profiles.filter(x => (isL ? x.laundry_id === id : x.org_id === id));
      const staff = isL ? Ent.profiles.filter(x => x.org_id === id && x.role === 'laundry_staff') : [];
      const canToggle = has(perm + '.edit');
      openView(`
        <div class="dv-head">
          <div><h2>${esc(f.brand_name || p.name)}</h2><span class="badge ${r.state[1]}">${r.state[0]}</span> ${isL ? '' : `<span class="tag">${esc(typeName(f))}</span>`}</div>
          <button type="button" class="btn btn-light btn-sm" data-close>إغلاق</button>
        </div>
        <dl class="dv-grid">
          ${dvRow('اسم المستخدم', `<span dir="ltr">@${esc(p.username)}</span>`)}
          ${dvRow('تاريخ التسجيل', fmtFull(Date.parse(p.created_at)))}
          ${dvRow('اسم السجل التجاري', esc(f.cr_name))}
          ${dvRow('رقم السجل التجاري', `<span dir="ltr">${esc(f.cr_number || '—')}</span>`)}
          ${dvRow('الرقم الضريبي', `<span dir="ltr">${esc(f.vat_number || '—')}</span>`)}
          ${dvRow('الإيميل', esc(p.email))}
          ${dvRow('المدير المفوض', `${esc(f.manager_name || '—')} · ${telLink(f.manager_phone)}`)}
          ${dvRow('إيميل المدير', esc(f.manager_email))}
          ${dvRow('الشخص المسؤول', `${esc(f.contact_name || '—')}${f.contact_title ? ` (${esc(f.contact_title)})` : ''} · ${telLink(f.contact_phone)}`)}
          ${dvRow('إيميل المسؤول', esc(f.contact_email))}
        </dl>
        <div class="dv-sec"><h4>${icon('chart')}الأداء</h4>
          <dl class="dv-grid">
            ${dvRow('الطلبات', `${fmtNum(nz(st.orders))} (${nz(st.active)} جارية)`)}
            ${dvRow('القطع', fmtNum(nz(st.pieces)))}
            ${isL ? dvRow('متوسط زمن التسليم', fmtHours(st.avg_hours)) : dvRow('الطلبات المستعجلة', fmtNum(nz(st.urgent)))}
            ${dvRow('آخر طلب', st.last_order ? fmtFull(Date.parse(st.last_order)) : '—')}
          </dl></div>
        <div class="dv-sec"><h4>${icon('pin')}الفروع (${brs.length})</h4>
          ${brs.length ? `<ul class="dv-list">${brs.map(b => `<li><b>${esc(b.name)}</b> ${b.active ? '' : '<span class="badge off">غير نشط</span>'}
            <span class="sub-cell">${esc(b.address)}</span>
            <span class="sub-cell">المدير: ${esc(b.manager_name || '—')} · ${telLink(b.manager_phone)}</span>
            ${mapLink(b.lat, b.lng)}</li>`).join('')}</ul>` : '<p class="muted-note" style="padding:8px 0">ما أضافوا فروع بعد</p>'}</div>
        <div class="dv-sec"><h4>${icon('users')}${isL ? `المناديب (${people.length})` : `حسابات الفروع (${people.length})`}</h4>
          ${people.length ? `<ul class="dv-list">${people.map(x => `<li><b>${esc(x.name)}</b> <span dir="ltr" class="muted">@${esc(x.username)}</span>
            ${x.active ? '' : '<span class="badge off">موقوف</span>'}${x.phone ? ` · ${telLink(x.phone)}` : ''}${canToggle ? ` <button type="button" class="link-btn" data-reset="${x.id}">كلمة مرور جديدة</button>` : ''}</li>`).join('')}</ul>` : '<p class="muted-note" style="padding:8px 0">ما فيه حسابات تابعة</p>'}</div>
        ${isL ? `<div class="dv-sec"><h4>${icon('users')}موظفين المغسلة (${staff.length})</h4>
          ${staff.length ? `<ul class="dv-list">${staff.map(x => `<li><b>${esc(x.name)}</b> <span dir="ltr" class="muted">@${esc(x.username)}</span>
            ${x.active ? '' : '<span class="badge off">موقوف</span>'} <span class="sub-cell">${esc(staffPermsText(x))}</span></li>`).join('')}</ul>` : '<p class="muted-note" style="padding:8px 0">ما أضافوا موظفين بعد</p>'}</div>
        ${opsSection(f, canToggle)}` : ''}
        ${canToggle ? `<div class="dv-actions"><button type="button" class="btn ${p.active ? 'btn-light' : 'btn-primary'}" id="btnToggle">${icon('power')}${p.active ? 'إيقاف الحساب' : 'تفعيل الحساب'}</button><button type="button" class="btn btn-light" data-reset="${p.id}">${icon('key')}كلمة مرور جديدة</button></div>` : ''}`);
      $('[data-reset]', $('#viewBody')).forEach(b => { b.onclick = () => resetAccountPassword(Ent.profiles.find(x => x.id === b.dataset.reset)); });
      if (isL) bindOpsForm($('#viewBody'), id, f, () => this.refresh());
      $('#btnToggle')?.addEventListener('click', async e => {
        const ok = await confirmAsk(p.active ? 'إيقاف الحساب؟' : 'تفعيل الحساب؟',
          p.active ? `بيوقف ${f.brand_name || p.name} مع كل حساباته التابعة (${isL ? 'المناديب' : 'حسابات الفروع'}). ما راح يقدرون يدخلون ولا يستقبلون طلبات.`
            : `بيرجع ${f.brand_name || p.name} يدخل. الحسابات التابعة يفعّلها صاحب الحساب بنفسه.`,
          p.active ? 'إيقاف' : 'تفعيل');
        if (!ok) return;
        await busy(e.currentTarget, async () => {
          try {
            await callFunction(db, { action: 'staff_update', id: p.id, active: !p.active });
            toast(p.active ? 'تم إيقاف الحساب' : 'تم تفعيل الحساب ✓');
            $('#dlgView').close();
            await this.refresh();
          } catch (ex) { toast(errText(ex)); }
        });
      });
    },
  };
  return page;
}

Pages.laundries = entityPage('laundry');
Pages.facilities = entityPage('facility');

/* ---------- الطلبات ---------- */
Pages.orders = {
  icon: 'cart',
  group: 'التشغيل',
  title: () => 'الطلبات',
  sub: () => 'كل طلبات المنشآت من خلال لندريا',
  allowed: () => has('orders'),
  f: { q: '', status: '', laundry: '', lname: '', day: '', urgent: false, days: 30, limit: 50 },
  rows: [],
  laundries: new Map(),

  async show(el) {
    this.el = el;
    el.innerHTML = skeleton(2);
    await this.load();
    this.draw();
  },
  async refresh() { await this.load(); this.draw(); },
  async load() {
    const [o, l, st] = await Promise.all([
      db.from('orders').select('*').eq('source', 'hotel').order('id', { ascending: false }).limit(1500),
      db.from('profiles').select('id,name').eq('role', 'admin').limit(2000),
      db.from('app_settings').select('urgent_hours').eq('id', 1).maybeSingle(),
    ]);
    if (o.error) throw o.error;
    this.urgentHours = Number(st?.data?.urgent_hours) || 6;
    this.laundries = new Map((l.data || []).map(x => [x.id, x.name]));
    this.rows = o.data.map(r => { const x = rowToOrder(r); x.status = tripStatus(x); return x; });
  },
  // متأخر: مستعجل فات وقته، أو عادي مفتوح أكثر من 72 ساعة (نفس حساب الرئيسية)
  isLate(o) {
    if (o.deliveredAt || o.cancelledAt) return false;
    return o.urgent ? Date.now() > (o.collectedAt || o.requestedAt) + (this.urgentHours || 6) * 3600e3 : Date.now() > o.requestedAt + 72 * 3600e3;
  },
  filtered() {
    const f = this.f, q = norm(f.q);
    const m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0);
    const since = f.days === 'month' ? m0.getTime() : f.days ? Date.now() - f.days * DAY : 0;
    const st = o => !f.status || (f.status === 'valid' ? !o.cancelledAt : f.status === 'active' ? !o.deliveredAt && !o.cancelledAt : f.status === 'late' ? this.isLate(o) : o.status === f.status);
    const dayOf = t => { const x = new Date(t); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
    return this.rows.filter(o => st(o) && (!f.laundry || o.laundryId === f.laundry)
      && (!f.lname || (this.laundries.get(o.laundryId) || 'غير موزع') === f.lname) && (!f.day || dayOf(o.requestedAt) === f.day)
      && (!f.urgent || o.urgent) && (!since || o.requestedAt >= since)
      && (!q || norm(`${o.id} ${o.customer} ${o.branchName}`).includes(q)));
  },
  draw() {
    const f = this.f, all = this.filtered();
    const shown = all.slice(0, f.limit);
    const sum = all.filter(o => o.status !== 'cancelled');
    const laundryOpts = [...this.laundries].map(([id, n]) => `<option value="${id}"${f.laundry === id ? ' selected' : ''}>${esc(n)}</option>`).join('');
    const statusOpts = [['valid', 'كل الطلبات بدون الملغية'], ['active', 'قيد التنفيذ (كلها)'], ['late', 'المتأخرة']].map(([s, t]) => `<option value="${s}"${f.status === s ? ' selected' : ''}>${t}</option>`).join('')
      + STATUS_ORDER.map(s => `<option value="${s}"${f.status === s ? ' selected' : ''}>${ORDER_STATUS[s][0]}</option>`).join('');
    const body = shown.map(o => `<tr>
      <td class="h-id">#${o.id}${o.urgent ? ` <span class="chip urgent">${icon('bolt')}مستعجل</span>` : ''}</td>
      <td><span class="cell-name">${esc(o.customer)}</span><span class="sub-cell">${esc(o.branchName)}</span></td>
      <td data-label="المغسلة">${esc(this.laundries.get(o.laundryId) || '—')}</td>
      <td>${statusBadge(o.status)}</td>
      <td data-label="القطع" class="num">${o.items}</td>
      <td data-label="المبلغ" class="num">${o.amount == null ? '<span class="muted">بانتظار التسعير</span>' : fmtMoney(o.amount)}</td>
      <td data-label="الطلب" class="h-date">${fmtDateTime(o.requestedAt)}</td>
      <td><button type="button" class="btn-details" data-id="${o.id}">التفاصيل${icon('chevron')}</button></td></tr>`).join('');
    this.el.innerHTML = `
      <div class="kpi-grid">
        ${kpi({ ic: 'cart', label: 'الطلبات (حسب الفلتر)', value: fmtNum(sum.length), foot: `${fmtNum(all.length - sum.length)} ملغي` })}
        ${kpi({ ic: 'layers', label: 'القطع', value: fmtNum(sum.reduce((s, o) => s + o.items, 0)), unit: 'قطعة' })}
        ${kpi({ ic: 'bolt', label: 'المستعجلة', value: fmtNum(sum.filter(o => o.urgent).length), foot: pct(sum.filter(o => o.urgent).length, sum.length) + ' من الطلبات' })}
        ${kpi({ ic: 'refresh', label: 'جارية الحين', value: fmtNum(sum.filter(o => !o.deliveredAt).length) })}
      </div>
      <div class="a-row"><section class="card a-card"><div class="card-body">
        ${f.day || f.lname ? `<div class="q-bar">الطلبات المعروضة: ${[f.lname ? `مغسلة «${esc(f.lname)}»` : '', f.day ? `يوم ${esc(fmtDay(f.day))}` : ''].filter(Boolean).join(' · ')}
          <button type="button" class="link-btn" id="oClearX">${icon('x')}مسح الفلتر</button></div>` : ''}
        <div class="toolbar">
          <div class="search-box">${icon('search')}<input class="input" id="oQ" type="search" placeholder="رقم الطلب أو اسم المنشأة أو الفرع" value="${esc(f.q)}"></div>
          <select class="input" id="oStatus"><option value="">كل الحالات</option>${statusOpts}</select>
          <select class="input" id="oLaundry"><option value="">كل المغاسل</option>${laundryOpts}</select>
          <select class="input" id="oDays">${[['month', 'هذا الشهر'], [7, 'آخر 7 أيام'], [30, 'آخر 30 يوم'], [90, 'آخر 90 يوم'], [0, 'كل الفترات']].map(([d, t]) => `<option value="${d}"${f.days === d ? ' selected' : ''}>${t}</option>`).join('')}</select>
          <label class="layer-opt"><input type="checkbox" id="oUrgent"${f.urgent ? ' checked' : ''}>مستعجل فقط</label>
          <span class="grow"></span>
          <button type="button" class="btn btn-light btn-sm" id="oCsv">${icon('download')}تصدير CSV</button>
        </div>
        ${shown.length ? `<div class="table-wrap"><table class="table h-table"><thead><tr><th>الطلب</th><th>المنشأة</th><th>المغسلة</th><th>الحالة</th><th>القطع</th><th>المبلغ</th><th>تاريخ الطلب</th><th></th></tr></thead><tbody>${body}</tbody></table></div>
          <div class="pager"><span>عرض ${shown.length} من ${all.length}</span>${all.length > shown.length ? '<button type="button" class="btn btn-light btn-sm" id="oMore">عرض المزيد</button>' : ''}</div>`
          : emptyHTML('cart', 'ما فيه طلبات', 'غيّروا الفلتر أو الفترة')}
      </div></section></div>`;

    const q$ = $('#oQ', this.el);
    q$.oninput = () => { f.q = q$.value; f.limit = 50; this.draw(); const n = $('#oQ', this.el); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
    $('#oStatus', this.el).onchange = e => { f.status = e.target.value; f.limit = 50; this.draw(); };
    $('#oLaundry', this.el).onchange = e => { f.laundry = e.target.value; f.limit = 50; this.draw(); };
    $('#oClearX', this.el)?.addEventListener('click', () => { f.day = ''; f.lname = ''; f.limit = 50; this.draw(); });
    $('#oDays', this.el).onchange = e => { f.days = e.target.value === 'month' ? 'month' : Number(e.target.value); f.limit = 50; this.draw(); };
    $('#oUrgent', this.el).onchange = e => { f.urgent = e.target.checked; f.limit = 50; this.draw(); };
    $('#oMore', this.el)?.addEventListener('click', () => { f.limit += 100; this.draw(); });
    $('#oCsv', this.el).onclick = () => downloadCSV(`lundria-orders-${new Date().toISOString().slice(0, 10)}.csv`,
      ['رقم الطلب', 'المنشأة', 'الفرع', 'المغسلة', 'الحالة', 'مستعجل', 'القطع', 'المبلغ', 'تاريخ الطلب', 'تاريخ التسليم'],
      all.map(o => [o.id, o.customer, o.branchName, this.laundries.get(o.laundryId) || '', ORDER_STATUS[o.status][0], o.urgent ? 'نعم' : 'لا', o.items, o.amount ?? '', fmtFull(o.requestedAt), o.deliveredAt ? fmtFull(o.deliveredAt) : '']));
    $$('[data-id]', this.el).forEach(b => { b.onclick = () => this.open(Number(b.dataset.id)); });
  },
  open(id) {
    const o = this.rows.find(x => x.id === id);
    if (!o) return;
    const steps = [
      ['تم الطلب', o.requestedAt], ['قبل المندوب الطلب', o.pickupAcceptedAt], ['استلم الغسيل من المنشأة', o.collectedAt],
      ['تعيين مندوب التوصيل', o.returnAcceptedAt], ['تم التسليم', o.deliveredAt], ['أُلغي', o.cancelledAt],
    ].filter(s => s[1]);
    openView(`
      <div class="dv-head"><div><h2>طلب #${o.id} ${o.urgent ? `<span class="chip urgent">${icon('bolt')}مستعجل</span>` : ''}</h2>${statusBadge(o.status)}</div>
        <button type="button" class="btn btn-light btn-sm" data-close>إغلاق</button></div>
      <dl class="dv-grid">
        ${dvRow('المنشأة', `${esc(o.customer)} <span class="tag gray">${esc(typeLabel(o.customerType))}</span>`)}
        ${dvRow('الفرع', esc(o.branchName))}
        ${dvRow('العنوان', esc(o.address))}
        ${dvRow('جوال التواصل', telLink(o.phone))}
        ${dvRow('المغسلة', esc(this.laundries.get(o.laundryId) || 'غير موزع') + (o.rejectedCount ? ` <span class="tag gray">رفضته ${fmtNum(o.rejectedCount)} ${o.rejectedCount === 1 ? 'مغسلة' : 'مغاسل'} قبلها</span>` : ''))}
        ${o.cancelledAt && o.cancelReason ? dvRow('سبب الإلغاء', { hotel: 'ألغته المنشأة', laundry: 'ألغته المغسلة', no_laundry: 'رفضته كل المغاسل القريبة' }[o.cancelReason] || '') : ''}
        ${dvRow('مندوب الاستلام', `${esc(o.pickupAgent || '—')}${o.pickupDriverPhone ? ` · ${telLink(o.pickupDriverPhone)}` : ''}`)}
        ${dvRow('مندوب التوصيل', `${esc(o.returnDriverName || '—')}${o.returnDriverPhone ? ` · ${telLink(o.returnDriverPhone)}` : ''}`)}
        ${dvRow('المبلغ', o.amount == null ? 'بانتظار التسعير' : fmtMoney(o.amount))}
        ${o.pickupWindow && o.pickupWindow !== 'any' ? dvRow('وقت الاستلام المفضل', esc(PICKUP_WINDOW[o.pickupWindow] || '')) : ''}
      </dl>
      <div id="ordIssues"></div>
      ${o.lines?.length ? `<div class="dv-sec"><h4>${icon('layers')}الأصناف (${piecesText(o.items)})</h4>
        <div class="table-wrap"><table class="table"><thead><tr><th>الصنف</th><th>العدد</th><th>سعر القطعة</th></tr></thead>
        <tbody>${o.lines.map(l => `<tr><td>${esc(l.name)}</td><td class="num">${l.qty}</td><td class="num">${l.price == null ? '—' : fmtMoney(l.price)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
      ${o.notes ? `<div class="dv-sec"><h4>${icon('edit')}ملاحظات المنشأة</h4><p style="margin:0">${esc(o.notes)}</p></div>` : ''}
      <div class="dv-sec"><h4>${icon('clock')}مراحل الطلب</h4>
        <ul class="timeline">${steps.map(([t, ts]) => `<li>${esc(t)}<small>${fmtFull(ts)}</small></li>`).join('')}</ul></div>`);
    this.loadOrderIssues(o.id);
  },
  // بلاغات النقص والتلف على الطلب (لو الجدول ما انضاف للحين ما يطلع شي)
  async loadOrderIssues(id) {
    const box = $('#ordIssues');
    if (!box) return;
    const { data, error } = await db.from('order_issues').select('*').eq('order_id', id).order('created_at', { ascending: false });
    if (error || !data?.length) { box.innerHTML = ''; return; }
    box.innerHTML = issuesHTML(data, await issuePhotoUrls(db, data), hasAny('orders', 'facilities'));
    $$('[data-resolve]', box).forEach(b => { b.onclick = async () => {
      try { if (await resolveIssue(db, b.dataset.resolve)) this.loadOrderIssues(id); } catch (ex) { toast(errText(ex)); }
    }; });
  },
};


// كلمة مرور جديدة لأي حساب (مغسلة، منشأة، مندوب، حساب فرع). ما أحد يقدر يشوف كلمة المرور القديمة لأنها مشفّرة.
async function resetAccountPassword(p) {
  if (!p) return;
  const ok = await confirmAsk('كلمة مرور جديدة؟', `بنولّد كلمة مرور جديدة لـ ${p.name}. كلمة المرور القديمة ما تشتغل بعدها.`, 'توليد');
  if (!ok) return;
  const pw = genPassword();
  try { await callFunction(db, { action: 'staff_update', id: p.id, password: pw }); }
  catch (ex) { toast(errText(ex)); return; }
  const url = p.role === 'admin' ? window.LAUNDRIA_CONFIG.portals.laundry : p.role === 'hotel' ? window.LAUNDRIA_CONFIG.portals.facility : '';
  openView(`
    <div class="dlg-head"><h2>كلمة المرور الجديدة ✓</h2><p>أعطها لصاحب الحساب. ما تنعرض مرة ثانية.</p></div>
    <dl class="dv-grid" style="margin-top:16px">${dvRow('الاسم', esc(p.name))}${dvRow('اسم المستخدم', `<b dir="ltr">${esc(p.username)}</b>`)}${dvRow('كلمة المرور', `<b dir="ltr">${esc(pw)}</b>`)}${url ? dvRow('رابط الدخول', `<span dir="ltr">${esc(url)}</span>`) : dvRow('الدخول', 'من تطبيق المندوب')}</dl>
    <div class="dv-actions"><button type="button" class="btn btn-primary" id="rpCopy">${icon('copy')}نسخ البيانات</button><button type="button" class="btn btn-light" data-close>إغلاق</button></div>`);
  $('#rpCopy').onclick = () => copyText(`لندريا\n${url ? 'الرابط: ' + url + '\n' : ''}اسم المستخدم: ${p.username}\nكلمة المرور: ${pw}`).then(() => toast('تم النسخ ✓'));
}
