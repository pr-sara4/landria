'use strict';
/* =====================================================
   الفريق: الموظفين والصلاحيات وسجل نشاطهم (الأسعار والمالية في finance.js)
   ===================================================== */

/* ============ بيانات مشتركة: الأدوار والأقسام والفروع وأعضاء الفريق ============ */
const Meta = { roles: [], depts: [], staff: [] };
async function loadMeta() {
  const [r, d, s] = await Promise.all([
    db.from('staff_roles').select('*').order('sort'),
    db.from('staff_departments').select('*').order('id'),
    db.from('profiles').select('*').eq('role', 'staff').order('created_at'),
  ]);
  for (const x of [r, d, s]) if (x.error) throw x.error;
  Meta.roles = r.data; Meta.depts = d.data; Meta.staff = s.data;
}
// ---- سجل التدقيق: وصف الحركة بالعربي ----
const AUDIT_ENT = {
  price_items: ['صنف', 'coins'], app_settings: ['إعدادات المستعجل', 'clock'], staff_roles: ['دور', 'shield'], staff_departments: ['قسم', 'layers'],
  coverage_zones: ['منطقة تغطية', 'map'], field_leads: ['منشأة', 'target'], expenses: ['مصروف', 'receipt'], invoice_payments: ['فاتورة', 'receipt'],
};
const AUDIT_FIELD = {
  name: 'الاسم', price: 'السعر', sort: 'الترتيب', urgent_multiplier: 'معامل المستعجل', urgent_hours: 'مدة المستعجل', perms: 'الصلاحيات', note: 'الوصف',
  active: 'التفعيل', districts: 'الأحياء', hours: 'الساعات', manager_id: 'المدير', status: 'الحالة', paid: 'السداد', amount: 'المبلغ', category: 'البند',
  spent_on: 'التاريخ', is_draft: 'مسودة', details: 'البيانات', phone: 'الجوال', district: 'الحي', notes: 'الملاحظات',
};
const auditVal = v => (v == null || v === '' ? '—' : typeof v === 'boolean' ? (v ? 'نعم' : 'لا') : Array.isArray(v) ? `${v.length}` : typeof v === 'object' ? 'تغيّر' : String(v).slice(0, 40));
function auditText(a) {
  if (a.summary) return { ic: /delete/.test(a.action) ? 'trash' : /staff|password/.test(a.action) ? 'users' : 'shield', title: esc(a.summary), sub: '' };
  const [label, ic] = AUDIT_ENT[a.entity] || [a.entity, 'edit'];
  const d = a.details || {};
  if (a.entity === 'invoice_payments') return { ic, title: a.action === 'delete' ? 'ألغى سداد فاتورة' : 'سجّل سداد فاتورة', sub: d.month ? `شهر ${esc(String(d.month).slice(0, 7))}` : '' };
  const nm = d._name?.to ?? d.name ?? (a.entity === 'expenses' ? EXP_CAT[d.category] : null);
  const named = nm ? ` «${esc(nm)}»` : '';
  if (a.action === 'insert') return { ic, title: `أضاف ${label}${named}`, sub: a.entity === 'price_items' && d.price != null ? `السعر ${esc(d.price)} ر.س` : '' };
  if (a.action === 'delete') return { ic: 'trash', title: `حذف ${label}${named}`, sub: a.entity === 'expenses' ? esc(fmtMoney(Number(d.amount || 0))) : '' };
  const parts = Object.entries(d).filter(([k]) => k !== '_name').map(([k, v]) => {
    if (k === 'perms' && Array.isArray(v?.from) && Array.isArray(v?.to)) {
      const add = v.to.filter(p => !v.from.includes(p)).length, rm = v.from.filter(p => !v.to.includes(p)).length;
      return `الصلاحيات${add ? ` +${add}` : ''}${rm ? ` −${rm}` : ''}`;
    }
    return `${AUDIT_FIELD[k] || k}: ${auditVal(v?.from)} ← ${auditVal(v?.to)}`;
  });
  return { ic, title: `عدّل ${label}${named}`, sub: esc(parts.slice(0, 4).join(' · ')) + (parts.length > 4 ? ' …' : '') };
}

const roleOf = key => Meta.roles.find(r => r.key === key);
const deptOf = id => Meta.depts.find(d => d.id === id);
const staffOf = id => Meta.staff.find(s => s.id === id);
const iCan = perms => perms.every(p => has(p));   // هل أقدر أعطي هذا الدور؟ (ما أعطي صلاحية ما أملكها)
const optionsHTML = (list, sel, blank) => (blank ? `<option value="">${esc(blank)}</option>` : '') + list.map(([v, t, dis]) => `<option value="${v}"${String(sel) === String(v) ? ' selected' : ''}${dis ? ' disabled' : ''}>${esc(t)}</option>`).join('');

/* ============ الفريق ============ */
Pages.team = {
  icon: 'users',
  group: 'الإدارة',
  title: () => 'إدارة الموظفين',
  sub: () => 'حسابات فريق لندريا: القسم والدور والفرع لكل موظف',
  allowed: () => has('team'),
  f: { q: '', dept: '', role: '' },

  async show(el) {
    this.el = el;
    $('#pageTools').innerHTML = has('team.create') ? `<button type="button" class="btn btn-primary" id="btnNewStaff">${icon('plus')}إضافة موظف</button>` : '';
    if (has('team.create')) $('#btnNewStaff').onclick = () => this.form(null);
    el.innerHTML = skeleton(2);
    await loadMeta();
    this.draw();
  },
  async refresh() { await loadMeta(); this.draw(); },
  draw() {
    const f = this.f, all = Meta.staff, q = norm(f.q);
    const rows = all.filter(x => (!f.dept || String(x.staff_dept) === f.dept) && (!f.role || x.staff_role === f.role)
      && (!q || norm(`${x.name} ${x.username} ${x.email || ''} ${x.staff_title || ''}`).includes(q)))
      .sort((a, b) => Number(b.active) - Number(a.active));   // النشطين فوق والموقوفين تحت
    const kpis = [
      kpi({ ic: 'users', label: 'الموظفون', value: fmtNum(all.length), foot: `${fmtNum(all.filter(x => x.active).length)} نشط` }),
      kpi({ ic: 'layers', label: 'الأقسام', value: fmtNum(Meta.depts.filter(d => d.active).length) }),
      kpi({ ic: 'shield', label: 'الأدوار', value: fmtNum(Meta.roles.length) }),
      kpi({ ic: 'target', label: 'باحثون ميدانيون', value: fmtNum(all.filter(x => (x.staff_perms || []).includes('field')).length) }),
    ].join('');
    const body = rows.map(x => {
      const role = roleOf(x.staff_role), d = deptOf(x.staff_dept);
      return `<tr data-uid="${x.id}">
        <td><span class="cell-name">${esc(x.name)}</span><span class="sub-cell" dir="ltr" style="text-align:start">@${esc(x.username)}</span></td>
        <td data-label="القسم">${esc(d?.name || '—')}</td>
        <td data-label="الدور"><span class="tag">${esc(role?.name || 'مخصص')}</span>${x.staff_custom ? ' <span class="tag amber">مخصّصة</span>' : ''}${x.staff_title ? `<span class="sub-cell">${esc(x.staff_title)}</span>` : ''}</td>
        <td>${x.active ? '<span class="badge done">نشط</span>' : '<span class="badge off">موقوف</span>'}</td>
        <td>${has('team.edit') ? `<div class="head-actions" style="flex-wrap:nowrap">
          <button type="button" class="btn btn-light btn-sm" data-act>${icon('chart')}النشاط</button>
          <button type="button" class="icon-btn" data-edit title="تعديل" aria-label="تعديل">${icon('edit')}</button>
          ${x.id === me.id ? '' : `<button type="button" class="btn btn-light btn-sm${x.active ? ' br-off' : ''}" data-toggle>${icon('power')}${x.active ? 'إيقاف' : 'تفعيل'}</button>`}
          ${x.id === me.id || !iCan(x.staff_perms || []) ? '' : `<button type="button" class="icon-btn st-del" data-del title="حذف الحساب نهائيًا" aria-label="حذف حساب ${esc(x.name)} نهائيًا">${icon('trash')}</button>`}</div>` : ''}</td></tr>`;
    }).join('');

    this.el.innerHTML = `
      <div class="kpi-grid">${kpis}</div>
      <div class="a-row"><section class="card a-card"><div class="card-body">
        <div class="toolbar">
          <div class="search-box">${icon('search')}<input class="input" id="tQ" type="search" placeholder="ابحثوا بالاسم أو اسم المستخدم" value="${esc(f.q)}"></div>
          <select class="input" id="tDept">${optionsHTML(Meta.depts.map(d => [d.id, d.name]), f.dept, 'كل الأقسام')}</select>
          <select class="input" id="tRole">${optionsHTML(Meta.roles.map(r => [r.key, r.name]), f.role, 'كل الأدوار')}</select>
          <span class="grow"></span><span class="count">${rows.length} من ${all.length}</span>
        </div>
        ${rows.length ? `<div class="table-wrap"><table class="table team-table h-table"><thead><tr><th>الموظف</th><th>القسم</th><th>الدور</th><th>الحالة</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`
          : emptyHTML('users', 'ما فيه موظفين', 'غيّروا الفلتر')}
      </div></section></div>`;

    const q$ = $('#tQ', this.el);
    q$.oninput = () => { f.q = q$.value; this.draw(); const n = $('#tQ', this.el); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
    $('#tDept', this.el).onchange = e => { f.dept = e.target.value; this.draw(); };
    $('#tRole', this.el).onchange = e => { f.role = e.target.value; this.draw(); };
    $$('tr[data-uid]', this.el).forEach(tr => {
      const x = Meta.staff.find(y => y.id === tr.dataset.uid);
      tr.addEventListener('click', async e => {
        if (e.target.closest('[data-edit]')) { this.form(x); return; }
        if (e.target.closest('[data-act]') || e.target.closest('.cell-name')) { this.activity(x); return; }
        const del = e.target.closest('[data-del]');
        if (del) {
          const ok = await confirmAsk('حذف الحساب نهائيًا؟', `بينحذف حساب ${x.name} (@${x.username}) نهائيًا وما يرجع. لو تبون توقفونه مؤقتًا استخدموا «إيقاف».`, 'حذف نهائي');
          if (!ok) return;
          await busy(del, async () => {
            try { await callFunction(db, { action: 'staff_delete', id: x.id }); await this.refresh(); toast(`انحذف حساب ${x.name}`); }
            catch (ex) {
              if (errCode(ex) !== 'HAS_RECORDS') { toast(errText(ex)); return; }
              this.removeWithData(x, ex.data?.counts || {});   // له بيانات: يختار ينقلها أو تنحذف معه
            }
          });
          return;
        }
        const t = e.target.closest('[data-toggle]');
        if (!t) return;
        const ok = await confirmAsk(x.active ? 'إيقاف الحساب؟' : 'تفعيل الحساب؟', x.active ? `${x.name} ما راح يقدر يدخل لوحة الإدارة.` : `${x.name} بيرجع يدخل.`, x.active ? 'إيقاف' : 'تفعيل');
        if (!ok) return;
        await busy(t, async () => {
          try { await callFunction(db, { action: 'staff_update', id: x.id, active: !x.active }); await this.refresh(); toast('تم التحديث ✓'); }
          catch (ex) { toast(errText(ex)); }
        });
      });
    });
  },

  // نشاط الموظف: وش سوّى، حسب صلاحياته (والأقسام اللي أقدر أنا أشوفها)
  // + سجل التدقيق: كل تعديل باسمه (الأسعار، الصلاحيات، الأقسام، المناطق، الحسابات…)
  async activity(x) {
    const ep = new Set(x.staff_perms || []);
    const doesField = ep.has('field') || ep.has('research'), doesExp = ep.has('expenses.create');
    const seeLeads = has('research') || x.id === me.id, seeExp = has('expenses'), seeHR = has('hr') || x.id === me.id;
    openView(`<div class="act-load">${skeleton(1)}</div>`);
    const none = Promise.resolve({ data: [] });
    const seeAudit = hasAny('team', 'reports') || x.id === me.id;
    const [L, E, X, A, V, G] = await Promise.all([
      doesField && seeLeads ? db.from('field_leads').select('id,name,created_at,status,is_draft,facility_type,district').eq('created_by', x.id).order('created_at', { ascending: false }).limit(500) : none,
      doesField && seeLeads ? db.from('lead_events').select('id,lead_id,kind,note,status_after,created_at').eq('by_user', x.id).order('created_at', { ascending: false }).limit(500) : none,
      seeExp ? db.from('expenses').select('id,spent_on,category,amount,note,created_at').eq('created_by', x.id).order('created_at', { ascending: false }).limit(500) : none,
      seeHR ? db.from('staff_attendance').select('id,day,check_in,check_out,status,late_min,created_at').eq('staff_id', x.id).order('day', { ascending: false }).limit(200) : none,
      seeHR ? db.from('staff_leaves').select('id,type,from_date,to_date,days,status,created_at').eq('staff_id', x.id).order('created_at', { ascending: false }).limit(200) : none,
      // سجل التدقيق (لو الجدول مو موجود للحين يرجع خطأ ونتجاهله)
      seeAudit ? db.from('audit_log').select('*').eq('actor', x.id).order('at', { ascending: false }).limit(300) : none,
    ]);
    const leads = L.data || [], events = E.data || [], exps = X.data || [], att = A.data || [], lvs = V.data || [];
    const audits = G.error ? [] : (G.data || []).filter(a => !(a.action === 'insert' && ['field_leads', 'expenses'].includes(a.entity)));   // التسجيل والمصروف ظاهرين من فوق
    // أسماء المنشآت للزيارات (بعضها على منشآت سجّلها غيره)
    const names = new Map(leads.map(l => [l.id, l.name]));
    const miss = [...new Set(events.map(e => e.lead_id).filter(id => !names.has(id)))];
    if (miss.length) { const { data } = await db.from('field_leads').select('id,name').in('id', miss.slice(0, 300)); (data || []).forEach(l => names.set(l.id, l.name)); }

    const KIND = { visit: 'زيارة', call: 'اتصال', note: 'ملاحظة', status: 'غيّر الحالة' };
    const AUTO = /^(رصد أولي|بدأ التسجيل \(مسودة\))$/;   // تنضاف تلقائيًا مع التسجيل
    const items = [
      ...leads.map(l => ({ k: 'leads', t: Date.parse(l.created_at), ic: 'target', title: `سجّل منشأة «${esc(l.name)}»`,
        sub: [FACILITY_TYPES[l.facility_type || 'laundry'], l.district, l.is_draft ? 'مسودة' : leadLabel(l.status)].filter(Boolean).map(esc).join(' · ') })),
      ...events.filter(e => !AUTO.test(e.note || '')).map(e => ({ k: 'events', t: Date.parse(e.created_at), ic: e.kind === 'call' ? 'phone' : e.kind === 'status' ? 'refresh' : 'pin',
        title: `${KIND[e.kind] || 'نشاط'} على «${esc(names.get(e.lead_id) || 'منشأة')}»`, sub: [e.note, e.status_after ? `الحالة: ${leadLabel(e.status_after)}` : ''].filter(Boolean).map(esc).join(' · ') })),
      ...exps.map(r => ({ k: 'exps', t: Date.parse(r.created_at), ic: 'receipt', title: `أضاف مصروف ${fmtMoney(Number(r.amount))}`, sub: [EXP_CAT[r.category] || r.category, r.note].filter(Boolean).map(esc).join(' · ') })),
      ...att.map(a => ({ k: 'hr', t: Date.parse(a.check_in || a.created_at), ic: 'clock', title: `حضور ${fmtDay(a.day)}`,
        sub: [a.check_in ? `دخل ${fmtTime(Date.parse(a.check_in))}` : '', a.check_out ? `طلع ${fmtTime(Date.parse(a.check_out))}` : '', a.late_min ? `متأخر ${a.late_min} دقيقة` : ''].filter(Boolean).join(' · ') })),
      ...lvs.map(v => ({ k: 'hr', t: Date.parse(v.created_at), ic: 'calendar', title: `طلب إجازة ${fmtNum(v.days || 0)} يوم`, sub: `${fmtDay(v.from_date)} ← ${fmtDay(v.to_date)} · ${esc(v.status === 'approved' ? 'مقبولة' : v.status === 'rejected' ? 'مرفوضة' : 'بانتظار الرد')}` })),
      ...audits.map(a => ({ k: 'audit', t: Date.parse(a.at), ...auditText(a) })),
    ].filter(i => Number.isFinite(i.t)).sort((a, b) => b.t - a.t);

    const role = roleOf(x.staff_role), d = deptOf(x.staff_dept);
    const myPerms = PERM_SECTIONS.filter(s => Object.values(s[3]).some(p => ep.has(p))).map(s => s[1]);
    const tiles = [
      doesField ? [`منشآت سجّلها`, seeLeads ? fmtNum(leads.length) : '—', seeLeads ? `${fmtNum(leads.filter(l => l.is_draft).length)} مسودة` : 'ما عندكم صلاحية تشوفونها'] : null,
      doesField ? [`زيارات وملاحظات`, seeLeads ? fmtNum(items.filter(i => i.k === 'events').length) : '—', ''] : null,
      doesExp || exps.length ? [`مصروفات أضافها`, seeExp ? fmtNum(exps.length) : '—', seeExp ? fmtMoney(exps.reduce((s, r) => s + Number(r.amount || 0), 0)) : 'ما عندكم صلاحية تشوفونها'] : null,
      att.length ? [`أيام حضور`, fmtNum(att.length), ''] : null,
    ].filter(Boolean);
    const groups = [['all', 'الكل'], ['audit', 'التعديلات'], ['leads', 'المنشآت'], ['events', 'الزيارات'], ['exps', 'المصروفات'], ['hr', 'الحضور والإجازات']]
      .filter(([k]) => k === 'all' || items.some(i => i.k === k));
    const last = items[0]?.t;

    openView(`
      <div class="act-head">
        <div><h2>${esc(x.name)} ${x.active ? '<span class="badge done">نشط</span>' : '<span class="badge off">موقوف</span>'}</h2>
          <p class="muted"><span dir="ltr">@${esc(x.username)}</span> · ${esc(role?.name || 'مخصص')}${d ? ` · ${esc(d.name)}` : ''}${x.staff_title ? ` · ${esc(x.staff_title)}` : ''}</p></div>
        <button type="button" class="btn btn-light btn-sm" data-close>إغلاق</button>
      </div>
      <dl class="dv-grid act-meta">
        ${dvRow('أُضيف للفريق', fmtDay(x.created_at))}
        ${dvRow('آخر نشاط', last ? `${fmtDateTime(last)} (${ago(last)})` : 'ما فيه نشاط مسجل')}
      </dl>
      <div class="act-perms"><b>وش يقدر يسوي:</b> ${myPerms.length ? myPerms.map(p => `<span class="tag">${esc(p)}</span>`).join(' ') : '<span class="muted">ما عنده صلاحيات</span>'}</div>
      ${tiles.length ? `<div class="act-tiles">${tiles.map(([l, v, s]) => `<div class="act-tile"><span>${l}</span><b>${v}</b>${s ? `<small>${s}</small>` : ''}</div>`).join('')}</div>` : ''}
      <h3 class="act-h">${icon('clock')}سجل النشاط</h3>
      ${items.length ? `${groups.length > 2 ? `<div class="seg-mini act-filter">${groups.map(([k, t], i) => `<button type="button" data-g="${k}" class="${i ? '' : 'on'}">${t} <small>${fmtNum(k === 'all' ? items.length : items.filter(x => x.k === k).length)}</small></button>`).join('')}</div>` : ''}
        <ol class="act-list">${items.slice(0, 300).map(i => `<li data-k="${i.k}"><span class="act-ic">${icon(i.ic)}</span>
          <div><b>${i.title}</b>${i.sub ? `<small>${i.sub}</small>` : ''}</div><time>${fmtDateTime(i.t)}</time></li>`).join('')}</ol>`
        : `<p class="muted-note">${doesField && !seeLeads ? 'ما عندكم صلاحية «الزيارات الميدانية (كل الباحثين)» عشان تشوفون منشآته وزياراته.' : 'ما سوّى شي مسجل للحين.'}</p>`}
    `);
    $$('.act-filter [data-g]').forEach(b => { b.onclick = () => {
      $$('.act-filter [data-g]').forEach(y => y.classList.toggle('on', y === b));
      $$('.act-list li').forEach(li => { li.hidden = b.dataset.g !== 'all' && li.dataset.k !== b.dataset.g; });
    }; });
  },

  // حذف موظف له بيانات: تنتقل لموظف ثاني، أو تنحذف معه
  removeWithData(x, c) {
    const parts = [[c.leads, 'منشأة مسجلة', 'منشآت مسجلة'], [c.events, 'زيارة/ملاحظة', 'زيارات وملاحظات'], [c.expenses, 'مصروف', 'مصروفات'],
      [c.attendance, 'سجل حضور', 'سجلات حضور'], [c.leaves, 'إجازة', 'إجازات']]
      .filter(([n]) => n > 0).map(([n, one, many]) => `<li><b>${fmtNum(n)}</b> ${n === 1 ? one : many}</li>`).join('');
    const others = Meta.staff.filter(s => s.active && s.id !== x.id);
    const canMove = c.leads || c.events || c.expenses;
    openView(`
      <form id="formRm" novalidate>
        <header class="dlg-head"><h2>حذف حساب ${esc(x.name)}</h2><p>هالموظف له بيانات مسجلة:</p></header>
        <ul class="rm-counts">${parts}</ul>
        <div class="rm-opts">
          ${canMove ? `<label class="rm-opt"><input type="radio" name="mode" value="transfer" checked>
            <span><b>انقل بياناته لموظف ثاني، واحذف الحساب</b>
            <small>المنشآت والزيارات والمصروفات تنتقل للموظف اللي تختارونه. ${c.attendance || c.leaves ? 'حضوره وإجازاته الشخصية تنحذف.' : ''}</small>
            <select name="to" class="input">${others.map(s => `<option value="${s.id}"${s.id === me.id ? ' selected' : ''}>${esc(s.name)} (@${esc(s.username)})</option>`).join('')}</select></span></label>` : ''}
          <label class="rm-opt danger"><input type="radio" name="mode" value="purge"${canMove ? '' : ' checked'}>
            <span><b>احذف الحساب مع كل بياناته نهائيًا</b>
            <small>كل البيانات اللي فوق تنحذف وما ترجع${c.leads ? '، والمنشآت تختفي من «جميع المنشآت» مع صورها' : ''}${c.expenses ? '، والمصروفات تنشال من التقارير المالية' : ''}.</small></span></label>
        </div>
        <p class="form-error" hidden></p>
        <div class="dlg-actions" style="margin-top:18px">
          <button type="submit" class="btn btn-danger">${icon('trash')}حذف الحساب</button>
          <button type="button" class="btn btn-light" data-close>إلغاء</button>
        </div>
      </form>`);
    const form = $('#formRm'), f = form.elements;
    const sync = () => { if (f.to) f.to.disabled = f.mode.value !== 'transfer'; };
    $$('input[name="mode"]', form).forEach(r => r.addEventListener('change', sync));
    sync();
    form.onsubmit = async e => {
      e.preventDefault();
      const mode = f.mode.value;
      if (mode === 'purge') {
        const ok = await confirmAsk('متأكدين؟', `بينحذف حساب ${x.name} وكل بياناته نهائيًا، وما يمديكم ترجعونها.`, 'احذف نهائيًا');
        if (!ok) return;
      }
      const err = $('.form-error', form);
      await busy(e.submitter, async () => {
        try {
          await callFunction(db, { action: 'staff_delete', id: x.id, mode, ...(mode === 'transfer' ? { to: f.to.value } : {}) });
          $('#dlgView').close();
          await this.refresh();
          toast(mode === 'transfer' ? `انحذف حساب ${x.name} وانتقلت بياناته ✓` : `انحذف حساب ${x.name} مع بياناته`);
        } catch (ex) { err.textContent = errText(ex); err.hidden = false; }
      });
    };
  },

  // نموذج الإضافة والتعديل (نفس النافذة)
  form(u) {
    const roleOpts = Meta.roles.map(r => [r.key, `${r.name} (${r.perms.length} صلاحية)`, !iCan(r.perms)]);
    openView(`
      <form id="formStaff" novalidate>
        <header class="dlg-head"><h2>${u ? 'تعديل: ' + esc(u.name) : 'إضافة موظف'}</h2>
          <p>${u ? 'عدّلوا البيانات، أو حطوا كلمة مرور جديدة.' : 'اختاروا الدور، وتطلع صلاحياته تحت. تقدرون تزيدون أو تشيلون منها لهذا الموظف بالذات.'}</p></header>
        <section class="st-sec"><h3><span class="st-n">1</span>بيانات الموظف</h3><div class="form-grid">
          <label class="field"><span>الاسم *</span><input name="name" class="input" maxlength="80" value="${esc(u?.name || '')}"></label>
          <label class="field"><span>الجوال</span><input name="phone" class="input" dir="ltr" inputmode="tel" maxlength="20" placeholder="05xxxxxxxx" value="${esc(u?.phone || '')}"></label>
          <label class="field full"><span>الإيميل * <span class="field-hint">لاستعادة كلمة المرور</span></span><input name="email" class="input" dir="ltr" inputmode="email" maxlength="150" value="${esc(u?.email || '')}"></label>
        </div></section>
        <section class="st-sec"><h3><span class="st-n">2</span>الوظيفة</h3><div class="form-grid">
          <label class="field"><span>الدور *</span><select name="role_key" class="input">${optionsHTML(roleOpts, u?.staff_role || (Meta.roles.find(r => r.key === 'researcher') ? 'researcher' : Meta.roles[0]?.key))}</select></label>
          <label class="field"><span>القسم</span><select name="dept" class="input">${optionsHTML(Meta.depts.filter(d => d.active || d.id === u?.staff_dept).map(d => [d.id, d.name]), u?.staff_dept || '', 'بدون قسم')}</select></label>
          <label class="field"><span>المسمى الوظيفي</span><input name="title" class="input" maxlength="60" placeholder="مثال: باحث ميداني" value="${esc(u?.staff_title || '')}"></label>
        </div></section>
        <section class="st-sec"><h3><span class="st-n">3</span>الصلاحيات <span class="tag amber" id="stCustom" hidden>مخصّصة لهذا الموظف</span></h3>
          <div class="st-perm-head"><p class="field-hint" id="stPermNote"></p><button type="button" class="link-btn" id="stReset" hidden>رجّع صلاحيات الدور</button></div>
          <div id="stPerms" class="st-perms"></div></section>
        <section class="st-sec"><h3><span class="st-n">4</span>بيانات الدخول</h3><div class="form-grid">
          <label class="field"><span>اسم المستخدم * <span class="field-hint">إنجليزي صغير وأرقام</span></span><input name="username" class="input" dir="ltr" maxlength="32" autocapitalize="none" value="${esc(u?.username || '')}"${u ? ' readonly' : ''}></label>
          <label class="field"><span>${u ? 'كلمة مرور جديدة <span class="field-hint">اتركوها فاضية لو ما تبون تغيّرونها</span>' : 'كلمة المرور * <span class="field-hint">8 أحرف على الأقل</span>'}</span>
            <div class="input-row"><input name="password" class="input" dir="ltr" type="password" autocomplete="new-password" maxlength="72"><button type="button" class="btn btn-light btn-sm" id="stGen">توليد</button></div></label>
        </div></section>
        <p class="form-error" id="stErr" hidden></p>
        <div class="dlg-actions" style="margin-top:18px">
          <button class="btn btn-primary btn-lg" type="submit">${icon('check')}${u ? 'حفظ' : 'إضافة الموظف'}</button>
          <button class="btn btn-light btn-lg" type="button" data-close>إلغاء</button>
        </div>
      </form>`);
    const form = $('#formStaff');
    const f = form.elements;
    $('#stGen').onclick = () => { f.password.value = genPassword(); f.password.type = 'text'; };
    // الموظف الجديد: كلمة مرور مؤقتة جاهزة (تنرسل على إيميله ويغيّرها أول ما يدخل)
    if (!u) { f.password.value = genPassword(); f.password.type = 'text'; }
    // الصلاحيات: تبدأ من الدور، وكل ضغطة تزيد أو تشيل للموظف هذا بس
    let perms = new Set(u ? (u.staff_perms || []) : (roleOf(f.role_key.value)?.perms || []));
    let pg = PERM_SECTIONS[0][2];   // القسم المفتوح من التبويبات
    let showAll = false;            // افتراضيًا: أقسام الدور بس
    const drawPerms = () => {
      const role = roleOf(f.role_key.value), rp = role?.perms || [];
      const custom = !(rp.length === perms.size && rp.every(p => perms.has(p)));
      $('#stCustom').hidden = !custom;
      $('#stReset').hidden = !custom;
      $('#stPermNote').textContent = role ? `${custom ? 'معدّلة عن صلاحيات' : 'صلاحيات'} دور «${role.name}». شيل الصح عن اللي ما تبيه.` : '';
      const cols = Object.keys(PERM_COLS);
      const groups = [...new Set(PERM_SECTIONS.map(x => x[2]))];
      const cell = (sec, k) => {
        const pm = sec[3][k];
        if (!pm) return '<td class="pm-na" aria-hidden="true">–</td>';
        const on = perms.has(pm), ok = on || has(pm);
        return `<td><input type="checkbox" data-sp="${pm}" data-ssec="${sec[0]}" aria-label="${esc(sec[1])}: ${PERM_COLS[k]}"${on ? ' checked' : ''}${ok ? '' : ' disabled title="ما تقدرون تعطون صلاحية ما عندكم"'}></td>`;
      };
      const cnt = g => { const ps = PERM_SECTIONS.filter(x => x[2] === g).flatMap(x => Object.values(x[3])); return [ps.filter(p => perms.has(p)).length, ps.length]; };
      const row = sec => {
        const all = Object.values(sec[3]), nOn = all.filter(x => perms.has(x)).length;
        const canAll = all.every(x => perms.has(x) || has(x));
        return `<tr${nOn ? ' class="on"' : ''}><th scope="row">${esc(sec[1])}</th>${cols.map(k => cell(sec, k)).join('')}<td><input type="checkbox" data-sall="${sec[0]}" aria-label="كل صلاحيات ${esc(sec[1])}"${nOn === all.length ? ' checked' : ''}${canAll ? '' : ' disabled'}></td></tr>`;
      };
      const table = secs => `<div class="pm-wrap"><table class="pm-table">
        <thead><tr><th scope="col">القسم</th>${cols.map(k => `<th scope="col">${PERM_COLS[k]}</th>`).join('')}<th scope="col">الكل</th></tr></thead>
        <tbody>${secs.map(row).join('')}</tbody></table></div>`;
      // أقسام الدور: اللي فيها صلاحية من الدور (أو أضفتها للموظف)
      const mine = PERM_SECTIONS.filter(x => Object.values(x[3]).some(p => rp.includes(p) || perms.has(p)));
      const others = PERM_SECTIONS.length - mine.length;
      if (!showAll) {
        $('#stPerms').innerHTML = `${table(mine)}
          ${others ? `<button type="button" class="link-btn pm-more" data-more="1">${icon('plus')}أضيفوا صلاحية من قسم ثاني (${others})</button>` : ''}`;
      } else {
        $('#stPerms').innerHTML = `<div class="pm-tabs" role="tablist">${groups.map(g => { const [n, t] = cnt(g); return `<button type="button" role="tab" class="pm-tab${g === pg ? ' sel' : ''}" aria-selected="${g === pg}" data-pg="${esc(g)}">${esc(g)}<span class="pm-c${n ? ' on' : ''}">${n}/${t}</span></button>`; }).join('')}</div>
          ${table(PERM_SECTIONS.filter(x => x[2] === pg))}
          <button type="button" class="link-btn pm-more" data-more="0">اعرض أقسام الدور بس</button>`;
      }
      $$('[data-sall]', $('#stPerms')).forEach(x => {
        const all = Object.values(PERM_SECTIONS.find(y => y[0] === x.dataset.sall)[3]), n = all.filter(p => perms.has(p)).length;
        x.indeterminate = n > 0 && n < all.length;
      });
    };
    $('#stPerms').onclick = e => {
      const b = e.target.closest('[data-pg]'), m = e.target.closest('[data-more]');
      if (b) { pg = b.dataset.pg; drawPerms(); }
      else if (m) { showAll = m.dataset.more === '1'; drawPerms(); }
    };
    $('#stPerms').onchange = e => {
      const t = e.target;
      if (t.dataset.sall) {
        const sec = PERM_SECTIONS.find(x => x[0] === t.dataset.sall);
        Object.values(sec[3]).forEach(p => { if (!t.checked) perms.delete(p); else if (has(p)) perms.add(p); });
      } else if (t.dataset.sp) {
        const pm = t.dataset.sp, sec = PERM_SECTIONS.find(x => x[0] === t.dataset.ssec);
        if (!t.checked) {
          perms.delete(pm);
          if (pm === sec[3].v) Object.values(sec[3]).forEach(x => perms.delete(x));   // إلغاء العرض يلغي إجراءات القسم
        } else {
          perms.add(pm);
          if (sec[3].v && has(sec[3].v)) perms.add(sec[3].v);                           // الإجراء يحتاج العرض
        }
      } else return;
      drawPerms();
    };
    f.role_key.onchange = () => { perms = new Set(roleOf(f.role_key.value)?.perms || []); showAll = false; drawPerms(); };
    $('#stReset').onclick = () => { perms = new Set(roleOf(f.role_key.value)?.perms || []); drawPerms(); };
    drawPerms();
    form.onsubmit = async e => {
      e.preventDefault();
      const err = $('#stErr');
      const body = { name: f.name.value.trim(), title: f.title.value.trim(), role_key: f.role_key.value, dept: f.dept.value || null,
        email: f.email.value.trim().toLowerCase(), phone: normDigits(f.phone.value).trim() };
      const errors = [];
      if (!body.name) errors.push({ name: 'name', msg: 'اكتبوا الاسم' });
      if (!mailOk(body.email)) errors.push({ name: 'email', msg: body.email ? 'الإيميل غير صحيح' : 'اكتبوا الإيميل' });
      if (body.phone && !phoneOk(body.phone)) errors.push({ name: 'phone', msg: 'رقم الجوال مثل 05xxxxxxxx' });
      body.perms = [...perms];
      if (!body.perms.length) errors.push({ name: 'role_key', msg: 'لازم يكون للموظف صلاحية وحدة على الأقل' });
      const pass = f.password.value;
      if (!u) {
        body.username = f.username.value.trim().toLowerCase();
        if (!/^[a-z0-9._-]{3,32}$/.test(body.username)) errors.push({ name: 'username', msg: ERRORS.BAD_USERNAME });
        if (pass.length < 8) errors.push({ name: 'password', msg: ERRORS.BAD_PASSWORD });
      } else if (pass && pass.length < 8) errors.push({ name: 'password', msg: ERRORS.BAD_PASSWORD });
      if (showFieldErrors(form, errors, err)) return;
      if (pass) body.password = pass;
      await busy(e.submitter, async () => {
        try {
          let res = null;
          if (u) await callFunction(db, { action: 'staff_update', id: u.id, ...body });
          else res = await callFunction(db, { action: 'staff_create', ...body, login_url: location.href.split('#')[0] });
          await this.refresh();
          if (!u) {
            const mailNote = res?.emailed
              ? `<p class="mail-ok">${icon('checkCircle')}انرسلت بيانات الدخول على إيميله <b dir="ltr">${esc(body.email)}</b>، وأول ما يدخل بيغيّر كلمة المرور.</p>`
              : `<p class="mail-warn">${icon('alert')}ما قدرنا نرسل الإيميل${res?.email_error === 'EMAIL_NOT_CONFIGURED' ? ' (إرسال الإيميلات مو مفعّل)' : ''}. انسخوا البيانات وأرسلوها له بأنفسكم. أول ما يدخل بيغيّر كلمة المرور.</p>`;
            $('#viewBody').innerHTML = `
              <div class="dlg-head"><h2>تم إنشاء الحساب ✓</h2>${mailNote}</div>
              <dl class="dv-grid" style="margin-top:16px">${dvRow('الاسم', esc(body.name))}${dvRow('اسم المستخدم', `<b dir="ltr">${esc(body.username)}</b>`)}${dvRow('كلمة المرور', `<b dir="ltr">${esc(pass)}</b>`)}${dvRow('رابط الدخول', `<span dir="ltr">${esc(location.href.split('#')[0])}</span>`)}</dl>
              <div class="dv-actions"><button type="button" class="btn btn-primary" id="stCopy">${icon('copy')}نسخ البيانات</button><button type="button" class="btn btn-light" data-close>إغلاق</button></div>`;
            $('#stCopy').onclick = () => copyText(`لوحة إدارة لندريا\nالرابط: ${location.href.split('#')[0]}\nاسم المستخدم: ${body.username}\nكلمة المرور: ${pass}`).then(() => toast('تم النسخ ✓'));
          } else { $('#dlgView').close(); toast('تم الحفظ ✓'); }
        } catch (ex) {
          if (errCode(ex) === 'USERNAME_TAKEN') showFieldErrors(form, [{ name: 'username', msg: ERRORS.USERNAME_TAKEN }], err);
          else { err.textContent = errText(ex); err.hidden = false; }
        }
      });
    };
  },
};

