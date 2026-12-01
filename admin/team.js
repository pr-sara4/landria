'use strict';
/* =====================================================
   الفريق والصلاحيات، الأسعار، المالية
   ===================================================== */

const genPassword = () => {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), b => chars[b % chars.length]).join('');
};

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
const lbCode = b => `BR-${String(b.id).padStart(2, '0')}`;
const iCan = perms => perms.every(p => has(p));   // هل أقدر أعطي هذا الدور؟ (ما أعطي صلاحية ما أملكها)
const optionsHTML = (list, sel, blank) => (blank ? `<option value="">${esc(blank)}</option>` : '') + list.map(([v, t, dis]) => `<option value="${v}"${String(sel) === String(v) ? ' selected' : ''}${dis ? ' disabled' : ''}>${esc(t)}</option>`).join('');

/* ============ الفريق ============ */
Pages.team = {
  icon: 'users',
  group: 'الإدارة',
  title: () => 'إدارة الموظفين',
  sub: () => 'حسابات فريق لاندريا: القسم والدور والفرع لكل موظف',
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
          <div class="search-box">${icon('search')}<input class="input" id="tQ" type="search" placeholder="ابحث بالاسم أو اسم المستخدم" value="${esc(f.q)}"></div>
          <select class="input" id="tDept">${optionsHTML(Meta.depts.map(d => [d.id, d.name]), f.dept, 'كل الأقسام')}</select>
          <select class="input" id="tRole">${optionsHTML(Meta.roles.map(r => [r.key, r.name]), f.role, 'كل الأدوار')}</select>
          <span class="grow"></span><span class="count">${rows.length} من ${all.length}</span>
        </div>
        ${rows.length ? `<div class="table-wrap"><table class="table team-table h-table"><thead><tr><th>الموظف</th><th>القسم</th><th>الدور</th><th>الحالة</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`
          : emptyHTML('users', 'ما فيه موظفين', 'غيّر الفلتر')}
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
          const ok = await confirmAsk('حذف الحساب نهائيًا؟', `بينحذف حساب ${x.name} (@${x.username}) نهائيًا وما يرجع. لو تبي توقفه مؤقتًا استخدم «إيقاف».`, 'حذف نهائي');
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
        sub: [FACILITY_TYPES[l.facility_type || 'laundry'], l.district, l.is_draft ? 'مسودة' : (LEAD_STATUS[l.status]?.[0] || '')].filter(Boolean).map(esc).join(' · ') })),
      ...events.filter(e => !AUTO.test(e.note || '')).map(e => ({ k: 'events', t: Date.parse(e.created_at), ic: e.kind === 'call' ? 'phone' : e.kind === 'status' ? 'refresh' : 'pin',
        title: `${KIND[e.kind] || 'نشاط'} على «${esc(names.get(e.lead_id) || 'منشأة')}»`, sub: [e.note, e.status_after ? `الحالة: ${LEAD_STATUS[e.status_after]?.[0] || e.status_after}` : ''].filter(Boolean).map(esc).join(' · ') })),
      ...exps.map(r => ({ k: 'exps', t: Date.parse(r.created_at), ic: 'receipt', title: `أضاف مصروف ${fmtMoney(Number(r.amount))}`, sub: [EXP_CAT[r.category] || r.category, r.note].filter(Boolean).map(esc).join(' · ') })),
      ...att.map(a => ({ k: 'hr', t: Date.parse(a.check_in || a.created_at), ic: 'clock', title: `حضور ${fmtDay(a.day)}`,
        sub: [a.check_in ? `دخل ${fmtTime(Date.parse(a.check_in))}` : '', a.check_out ? `طلع ${fmtTime(Date.parse(a.check_out))}` : '', a.late_min ? `متأخر ${a.late_min} دقيقة` : ''].filter(Boolean).join(' · ') })),
      ...lvs.map(v => ({ k: 'hr', t: Date.parse(v.created_at), ic: 'calendar', title: `طلب إجازة ${fmtNum(v.days || 0)} يوم`, sub: `${fmtDay(v.from_date)} ← ${fmtDay(v.to_date)} · ${esc(v.status === 'approved' ? 'مقبولة' : v.status === 'rejected' ? 'مرفوضة' : 'بانتظار الرد')}` })),
      ...audits.map(a => ({ k: 'audit', t: Date.parse(a.at), ...auditText(a) })),
    ].filter(i => Number.isFinite(i.t)).sort((a, b) => b.t - a.t);

    const role = roleOf(x.staff_role), d = deptOf(x.staff_dept);
    const myPerms = PERM_SECTIONS.filter(s => Object.values(s[3]).some(p => ep.has(p))).map(s => s[1]);
    const tiles = [
      doesField ? [`منشآت سجّلها`, seeLeads ? fmtNum(leads.length) : '—', seeLeads ? `${fmtNum(leads.filter(l => l.is_draft).length)} مسودة` : 'ما عندك صلاحية تشوفها'] : null,
      doesField ? [`زيارات وملاحظات`, seeLeads ? fmtNum(items.filter(i => i.k === 'events').length) : '—', ''] : null,
      doesExp || exps.length ? [`مصروفات أضافها`, seeExp ? fmtNum(exps.length) : '—', seeExp ? fmtMoney(exps.reduce((s, r) => s + Number(r.amount || 0), 0)) : 'ما عندك صلاحية تشوفها'] : null,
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
        : `<p class="muted-note">${doesField && !seeLeads ? 'ما عندك صلاحية «الزيارات الميدانية (كل الباحثين)» عشان تشوف منشآته وزياراته.' : 'ما سوّى شي مسجل للحين.'}</p>`}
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
            <small>المنشآت والزيارات والمصروفات تنتقل للموظف اللي تختاره. ${c.attendance || c.leaves ? 'حضوره وإجازاته الشخصية تنحذف.' : ''}</small>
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
        const ok = await confirmAsk('متأكد؟', `بينحذف حساب ${x.name} وكل بياناته نهائيًا، وما يمديك ترجعها.`, 'احذف نهائيًا');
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
          <p>${u ? 'عدّل البيانات، أو حط كلمة مرور جديدة.' : 'اختر الدور، وتطلع صلاحياته تحت. تقدر تزيد أو تشيل منها لهذا الموظف بالذات.'}</p></header>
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
          <label class="field"><span>${u ? 'كلمة مرور جديدة <span class="field-hint">اتركها فاضية لو ما تبي تغيّرها</span>' : 'كلمة المرور * <span class="field-hint">8 أحرف على الأقل</span>'}</span>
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
        return `<td><input type="checkbox" data-sp="${pm}" data-ssec="${sec[0]}" aria-label="${esc(sec[1])}: ${PERM_COLS[k]}"${on ? ' checked' : ''}${ok ? '' : ' disabled title="ما تقدر تعطي صلاحية ما عندك"'}></td>`;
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
          ${others ? `<button type="button" class="link-btn pm-more" data-more="1">${icon('plus')}أضف صلاحية من قسم ثاني (${others})</button>` : ''}`;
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
      if (!body.name) errors.push({ name: 'name', msg: 'اكتب الاسم' });
      if (!mailOk(body.email)) errors.push({ name: 'email', msg: body.email ? 'الإيميل غير صحيح' : 'اكتب الإيميل' });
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
              : `<p class="mail-warn">${icon('alert')}ما قدرنا نرسل الإيميل${res?.email_error === 'EMAIL_NOT_CONFIGURED' ? ' (إرسال الإيميلات مو مفعّل)' : ''}. انسخ البيانات وأرسلها له بنفسك. أول ما يدخل بيغيّر كلمة المرور.</p>`;
            $('#viewBody').innerHTML = `
              <div class="dlg-head"><h2>تم إنشاء الحساب ✓</h2>${mailNote}</div>
              <dl class="dv-grid" style="margin-top:16px">${dvRow('الاسم', esc(body.name))}${dvRow('اسم المستخدم', `<b dir="ltr">${esc(body.username)}</b>`)}${dvRow('كلمة المرور', `<b dir="ltr">${esc(pass)}</b>`)}${dvRow('رابط الدخول', `<span dir="ltr">${esc(location.href.split('#')[0])}</span>`)}</dl>
              <div class="dv-actions"><button type="button" class="btn btn-primary" id="stCopy">${icon('copy')}نسخ البيانات</button><button type="button" class="btn btn-light" data-close>إغلاق</button></div>`;
            $('#stCopy').onclick = () => copyText(`لوحة إدارة لاندريا\nالرابط: ${location.href.split('#')[0]}\nاسم المستخدم: ${body.username}\nكلمة المرور: ${pass}`).then(() => toast('تم النسخ ✓'));
          } else { $('#dlgView').close(); toast('تم الحفظ ✓'); }
        } catch (ex) {
          if (errCode(ex) === 'USERNAME_TAKEN') showFieldErrors(form, [{ name: 'username', msg: ERRORS.USERNAME_TAKEN }], err);
          else { err.textContent = errText(ex); err.hidden = false; }
        }
      });
    };
  },
};

/* ============ الأسعار ============ */
Pages.prices = {
  icon: 'coins',
  group: 'المالية',
  title: () => 'الأسعار',
  sub: () => 'سعر القطعة لكل صنف، وإعدادات الطلب المستعجل',
  allowed: () => has('prices'),
  items: [],
  settings: { urgent_multiplier: 1.5, urgent_hours: 6 },

  async show(el) {
    this.el = el;
    el.innerHTML = skeleton(2);
    await this.load();
    this.draw();
  },
  async load() {
    const [i, s] = await Promise.all([
      db.from('price_items').select('id,name,price,sort').order('sort').order('id'),
      db.from('app_settings').select('*').eq('id', 1).maybeSingle(),
    ]);
    if (i.error) throw i.error;
    this.items = i.data.map(x => ({ ...x, price: x.price == null ? null : Number(x.price) }));
    if (s.data) this.settings = { ...s.data, urgent_multiplier: Number(s.data.urgent_multiplier), urgent_hours: Number(s.data.urgent_hours) };
    this.hasTax = Boolean(s.data && 'company_vat' in s.data);   // أعمدة الفاتورة الضريبية انضافت؟
  },
  draw() {
    const noPrice = this.items.filter(x => x.price == null).length;
    const mult = this.settings.urgent_multiplier;
    this.el.innerHTML = `
      <div class="a-row r-21" style="margin-top:0">
        <section class="card a-card">
          <header class="card-head"><div><h3>${icon('coins')}أسعار الأصناف</h3><p>${this.items.length} صنف${noPrice ? ` · ${noPrice} بدون سعر` : ' · كلها مسعّرة'}</p></div></header>
          <div class="card-body">
            <p class="note-box">السعر يتحسب وقت إنشاء الطلب. لما تحفظين أسعار، الطلبات السابقة اللي كانت بدون سعر تتسعّر تلقائيًا (إلا الملغية، وفواتير الشهور المسددة). الصنف بدون سعر يخلي الطلب «بانتظار التسعير».</p>
            <form id="formPrices" novalidate>
              <div class="price-head"><span>الصنف</span><span>سعر القطعة (ر.س)</span><span>مستعجل</span></div>
              ${this.items.map(x => `<div class="price-row" data-id="${x.id}">
                <input class="input" name="name" value="${esc(x.name)}" maxlength="60" aria-label="اسم الصنف">
                <input class="input" name="price" dir="ltr" inputmode="decimal" value="${x.price == null ? '' : x.price}" placeholder="بدون سعر" aria-label="سعر ${esc(x.name)}">
                <span class="unit num" data-urgent>${x.price == null ? '—' : fmtNum(Math.round(x.price * mult * 100) / 100)}</span></div>`).join('')}
              <p class="form-error" id="prErr" hidden></p>
              <div style="margin-top:16px"><button class="btn btn-primary" type="submit">${icon('check')}حفظ الأسعار</button></div>
            </form>
            <form id="formNewItem" class="input-row" style="margin-top:22px;padding-top:18px;border-top:1px solid var(--line)" novalidate>
              <input class="input" name="name" placeholder="صنف جديد (مثال: بطانية)" maxlength="60" aria-label="اسم الصنف الجديد">
              <input class="input" name="price" dir="ltr" inputmode="decimal" placeholder="السعر (اختياري)" style="max-width:150px" aria-label="سعر الصنف الجديد">
              <button class="btn btn-light" type="submit">${icon('plus')}إضافة صنف</button>
            </form>
          </div>
        </section>
        ${this.hasTax ? `<section class="card a-card">
          <header class="card-head"><div><h3>${icon('receipt')}بيانات الفاتورة الضريبية</h3><p>تطلع في فواتير المنشآت. لما تعبي الاسم والرقم الضريبي تصير الفاتورة «ضريبية» وفيها رمز QR حسب هيئة الزكاة.</p></div></header>
          <div class="card-body">
            <form id="formTax" novalidate class="set-grid" style="grid-template-columns:minmax(0,1fr)">
              <label class="field"><span>اسم المنشأة (البائع) كما في السجل</span><input class="input" name="cname" maxlength="150" value="${esc(this.settings.company_name || '')}" placeholder="مثال: شركة لاندريا للخدمات"></label>
              <label class="field"><span>الرقم الضريبي <span class="field-hint">15 رقم، يبدأ وينتهي بـ 3</span></span><input class="input" name="cvat" dir="ltr" inputmode="numeric" maxlength="15" value="${esc(this.settings.company_vat || '')}"></label>
              <label class="field"><span>رقم السجل التجاري</span><input class="input" name="ccr" dir="ltr" inputmode="numeric" maxlength="20" value="${esc(this.settings.company_cr || '')}"></label>
              <label class="field"><span>العنوان</span><input class="input" name="caddr" maxlength="300" value="${esc(this.settings.company_address || '')}" placeholder="مثال: الرياض، حي العليا، شارع…"></label>
              <p class="form-error" id="taxErr" hidden></p>
              ${has('prices.edit') ? `<div><button class="btn btn-primary" type="submit">${icon('check')}حفظ بيانات الفاتورة</button></div>` : ''}
            </form>
          </div>
        </section>` : ''}
        <section class="card a-card">
          <header class="card-head"><div><h3>${icon('bolt')}الطلب المستعجل</h3><p>يطبق على كل الطلبات المستعجلة</p></div></header>
          <div class="card-body">
            <form id="formUrgent" novalidate class="set-grid" style="grid-template-columns:minmax(0,1fr)">
              <label class="field"><span>مضاعف السعر <span class="field-hint">مثال: 1.5 = زيادة 50%</span></span><input class="input" name="mult" dir="ltr" inputmode="decimal" value="${mult}"></label>
              <label class="field"><span>مدة التسليم <span class="field-hint">بالساعات</span></span><input class="input" name="hours" dir="ltr" inputmode="numeric" value="${this.settings.urgent_hours}"></label>
              <p class="form-error" id="urErr" hidden></p>
              <div><button class="btn btn-primary" type="submit">${icon('check')}حفظ الإعدادات</button></div>
            </form>
          </div>
        </section>
      </div>`;

    const form = $('#formPrices');
    form.addEventListener('input', e => {
      if (e.target.name !== 'price') return;
      const row = e.target.closest('.price-row');
      const v = toPrice(e.target.value);
      $('[data-urgent]', row).textContent = Number.isFinite(v) ? fmtNum(Math.round(v * this.settings.urgent_multiplier * 100) / 100) : '—';
      e.target.classList.remove('invalid');
    });
    form.onsubmit = async e => {
      e.preventDefault();
      const err = $('#prErr');
      const changes = [];
      let bad = false;
      for (const row of $$('.price-row', form)) {
        const old = this.items.find(x => x.id === Number(row.dataset.id));
        const name = $('[name=name]', row).value.trim();
        const raw = $('[name=price]', row).value.trim();
        const price = raw === '' ? null : toPrice(raw);
        const pInput = $('[name=price]', row);
        pInput.classList.remove('invalid');
        if (!name || (raw !== '' && !(price >= 0 && price <= 100000))) { bad = true; (name ? pInput : $('[name=name]', row)).classList.add('invalid'); continue; }
        if (name !== old.name || price !== old.price) changes.push({ id: old.id, name, price });
      }
      if (bad) { err.textContent = 'راجع الخانات الحمراء: السعر رقم من 0 إلى 100000، والاسم ما يكون فاضي'; err.hidden = false; return; }
      err.hidden = true;
      if (!changes.length) { toast('ما فيه تغييرات للحفظ'); return; }
      await busy(e.submitter, async () => {
        try {
          for (const c of changes) {
            const { error } = await db.from('price_items').update({ name: c.name, price: c.price }).eq('id', c.id);
            if (error) throw error;
          }
          const fixed = await rpc(db, 'staff_reprice_orders').catch(() => 0);
          toast(`تم حفظ ${changes.length} تغيير ✓${fixed ? ` · انحسب سعر ${fixed} طلب سابق` : ''}`);
          await this.load(); this.draw();
        } catch (ex) { err.textContent = errText(ex); err.hidden = false; }
      });
    };
    $('#formNewItem').onsubmit = async e => {
      e.preventDefault();
      const f = e.target.elements;
      const name = f.name.value.trim();
      const raw = f.price.value.trim();
      const price = raw === '' ? null : toPrice(raw);
      if (!name) { toast('اكتب اسم الصنف'); f.name.focus(); return; }
      if (raw !== '' && !(price >= 0 && price <= 100000)) { toast('السعر غير صحيح'); return; }
      if (this.items.some(x => norm(x.name) === norm(name))) { toast('هذا الصنف موجود'); return; }
      await busy(e.submitter, async () => {
        try {
          const { error } = await db.from('price_items').insert({ name, price, sort: Math.max(-1, ...this.items.map(x => x.sort)) + 1 });
          if (error) throw error;
          const fixed = await rpc(db, 'staff_reprice_orders').catch(() => 0);
          toast(`تمت إضافة الصنف ✓${fixed ? ` · انحسب سعر ${fixed} طلب سابق` : ''}`);
          await this.load(); this.draw();
        } catch (ex) { toast(errText(ex)); }
      });
    };
    $('#formTax')?.addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target.elements, err = $('#taxErr');
      const vat = normDigits(f.cvat.value).replace(/\s+/g, ''), cr = normDigits(f.ccr.value).replace(/\s+/g, '');
      if (vat && !/^3\d{13}3$/.test(vat)) { err.textContent = 'الرقم الضريبي 15 رقم، يبدأ وينتهي بـ 3'; err.hidden = false; return; }
      if (vat && !f.cname.value.trim()) { err.textContent = 'اكتب اسم المنشأة مع الرقم الضريبي'; err.hidden = false; return; }
      await busy(e.submitter, async () => {
        try {
          const { error } = await db.from('app_settings').update({ company_name: f.cname.value.trim() || null, company_vat: vat || null, company_cr: cr || null, company_address: f.caddr.value.trim() || null }).eq('id', 1);
          if (error) throw error;
          toast('تم حفظ بيانات الفاتورة ✓');
          await this.load(); this.draw();
        } catch (ex) { err.textContent = errText(ex); err.hidden = false; }
      });
    });
    $('#formUrgent').onsubmit = async e => {
      e.preventDefault();
      const f = e.target.elements, err = $('#urErr');
      const m = toPrice(f.mult.value), h = toInt(f.hours.value);
      if (!(m >= 1 && m <= 5)) { err.textContent = 'المضاعف رقم من 1 إلى 5'; err.hidden = false; return; }
      if (!(h >= 1 && h <= 72)) { err.textContent = 'مدة التسليم من 1 إلى 72 ساعة'; err.hidden = false; return; }
      err.hidden = true;
      await busy(e.submitter, async () => {
        try {
          const { error } = await db.from('app_settings').update({ urgent_multiplier: m, urgent_hours: h }).eq('id', 1);
          if (error) throw error;
          toast('تم حفظ إعدادات المستعجل ✓');
          await this.load(); this.draw();
        } catch (ex) { err.textContent = errText(ex); err.hidden = false; }
      });
    };
    if (!has('prices.edit')) {
      $$('input', this.el).forEach(i => { i.readOnly = true; });
      $$('button[type=submit]', this.el).forEach(x => x.remove());
      $('#formNewItem', this.el)?.remove();
      this.el.insertAdjacentHTML('afterbegin', '<p class="note-box">عرض فقط: ما عندك صلاحية تعديل الأسعار.</p>');
    }
  },
};

/* ============ المالية ============ */
Pages.finance = {
  icon: 'wallet',
  group: 'المالية',
  title: () => 'التقارير المالية',
  sub: () => 'نظرة سريعة على الوضع المالي حسب الفترة، والفواتير الشهرية وتسجيل السداد',
  allowed: () => has('finance'),
  rows: [],
  f: { status: '', month: '', q: '' },
  tab: 'ov',
  period: 'month',
  ov: null,

  async show(el) {
    this.root = el;
    el.innerHTML = skeleton(4);
    await Promise.all([this.load(), this.loadOv()]);
    this.draw();
  },
  async refresh() { await Promise.all([this.load(), this.loadOv()]); this.draw(); },
  async loadOv() { this.ov = await rpc(db, 'staff_finance_overview', { p_period: this.period }); },

  // التبويبات: نظرة عامة (لوحة المحاسبة) · الفواتير الشهرية
  draw() {
    this.root.innerHTML = `
      <div class="seg" id="fTabs">${[['ov', 'نظرة عامة'], ['inv', 'الفواتير الشهرية']].map(([t, l]) => `<button type="button" data-t="${t}" class="${t === this.tab ? 'active' : ''}">${l}</button>`).join('')}</div>
      <div id="fBody" style="margin-top:14px"></div>`;
    this.el = $('#fBody', this.root);
    $('#fTabs', this.root).onclick = e => { const b = e.target.closest('[data-t]'); if (b) { this.tab = b.dataset.t; this.draw(); } };
    if (this.tab === 'ov') this.drawOverview(); else this.drawInvoices();
  },

  drawOverview() {
    const d = this.ov, hasExp = d.expenses != null;
    const rev = nz(d.revenue), exp = hasExp ? nz(d.expenses) : 0, net = rev - exp;
    const un = d.unpaid || { amount: 0, n: 0, overdue: 0 };
    const P = { day: 'اليوم', week: 'آخر 7 أيام', month: 'الشهر', year: 'السنة' };
    const pricedN = nz(d.priced);
    const kpis = [
      kpi({ ic: 'chart', label: 'إجمالي الإيرادات', value: fmtNum(rev), unit: 'ر.س', foot: monthDelta(rev, d.revenue_prev, 'الفترة السابقة') }),
      hasExp ? kpi({ ic: 'coins', label: 'صافي الربح', value: fmtNum(Math.round(net * 100) / 100), unit: 'ر.س', foot: rev > 0 ? `هامش <bdi dir="ltr">${Math.round((net / rev) * 100)}%</bdi>` : 'ما فيه إيرادات في الفترة', footTone: net < 0 ? 'down' : rev > 0 ? 'up' : '' }) : '',
      hasExp ? kpi({ ic: 'receipt', label: 'إجمالي المصروفات', value: fmtNum(exp), unit: 'ر.س', foot: exp || nz(d.expenses_prev) ? monthDelta(exp, d.expenses_prev, 'الفترة السابقة', true) : 'ما فيه مصروفات مسجلة' }) : '',
      kpi({ ic: 'file', label: 'الفواتير غير المدفوعة', value: fmtNum(nz(un.amount)), unit: 'ر.س', foot: `${fmtNum(un.n)} ${un.n === 1 ? 'فاتورة' : 'فواتير'}${un.overdue ? ` · ${un.overdue} متأخرة` : ''}`, footTone: un.n ? 'down' : 'up' }),
      kpi({ ic: 'wallet', label: 'المدفوعات المستلمة', value: fmtNum(nz(d.paid_in_period)), unit: 'ر.س', foot: 'فواتير انسجل سدادها في الفترة' }),
      kpi({ ic: 'tag', label: 'طلبات بانتظار التسعير', value: fmtNum(nz(d.awaiting_pricing)), foot: nz(d.awaiting_pricing) ? 'تحتاج أسعار من صفحة الأسعار' : 'كل الطلبات مسعّرة', footTone: nz(d.awaiting_pricing) ? 'warn' : 'up' }),
      kpi({ ic: 'gauge', label: 'متوسط قيمة الطلب', value: pricedN ? fmtNum(Math.round((rev / pricedN) * 100) / 100) : '—', unit: pricedN ? 'ر.س' : '', foot: `من ${fmtNum(pricedN)} طلب مسعّر` }),
      kpi({ ic: 'checkCircle', label: 'الطلبات المسلّمة', value: fmtNum(nz(d.delivered)), foot: P[d.period] }),
    ].join('');

    // أعمدة مرتبة: بالمبلغ لو فيه أسعار، وإلا بعدد القطع
    const anyAmount = d => d.some(x => nz(x.amount) > 0);
    const rankOf = list => {
      const byAmt = anyAmount(list);
      return { byAmt, items: list.map(x => ({ name: x.name || '—', n: byAmt ? Math.round(nz(x.amount)) : nz(x.pieces) })).filter(x => x.n > 0).sort((a, b) => b.n - a.n) };
    };
    const money0 = n => `${fmtNum(n)} ر.س`;
    const hb = (title, ic, list) => {
      const { byAmt, items } = rankOf(list);
      const max = Math.max(1, ...items.map(i => i.n));
      return cardHTML({ title, ic, sub: byAmt ? 'بالمبلغ' : 'بعدد القطع (بانتظار التسعير)',
        body: items.length ? `<ul class="rank">${items.map(i => `<li title="${esc(i.name)}"><span class="r-name">${esc(i.name)}</span><span class="r-bar"><i style="width:${(i.n / max) * 100}%"></i></span><span class="r-val">${byAmt ? money0(i.n) : i.n + ' قطعة'}</span></li>`).join('')}</ul>` : '<p class="rank-empty">ما فيه مبيعات في هذي الفترة</p>' });
    };

    const attention = [];
    if (un.n) attention.push([`${un.n} ${un.n === 1 ? 'فاتورة غير مدفوعة' : 'فواتير غير مدفوعة'}${un.overdue ? ` (${un.overdue} متأخرة)` : ''}`, 'الفواتير الشهرية', 'file', un.overdue ? 'bad' : 'warn', () => { this.tab = 'inv'; this.f.status = 'unpaid'; this.draw(); }]);
    if (nz(d.awaiting_pricing)) attention.push([`${d.awaiting_pricing} طلب بانتظار التسعير`, 'الأسعار', 'tag', 'warn', has('prices') ? () => { location.hash = '#prices'; } : null]);
    if (hasExp && !exp && d.period === 'month') attention.push(['ما سجّلت مصروفات هذا الشهر', 'المصروفات', 'receipt', 'warn', has('expenses') ? () => { location.hash = '#expenses'; } : null]);
    const list = cardHTML({ title: 'يحتاج انتباهك', ic: 'alert', body: attention.length
      ? `<ul class="dv-list">${attention.map((a, i) => `<li style="display:flex;align-items:center;justify-content:space-between;gap:10px;border-color:${a[3] === 'bad' ? '#f3b4ae' : '#f1d9a6'}">
          <span><b>${esc(a[0])}</b><span class="sub-cell">${esc(a[1])}</span></span>${a[4] ? `<button type="button" class="btn btn-light btn-sm" data-att="${i}">افتح</button>` : ''}</li>`).join('')}</ul>`
      : emptyHTML('checkCircle', 'ما فيه شي يحتاج انتباه') });

    this.el.innerHTML = `
      <div class="seg" id="fPeriod" style="margin-bottom:14px">${Object.entries(P).map(([k, v]) => `<button type="button" data-p="${k}" class="${k === d.period ? 'active' : ''}">${v}</button>`).join('')}</div>
      <div class="kpi-grid">${kpis}</div>
      <div class="a-row r-2">
        ${cardHTML({ title: 'الإيرادات مقابل المصروفات', ic: 'chart', sub: 'آخر 6 أشهر', body: `<div class="chart-box sm"><canvas id="cvFinA" role="img" aria-label="الإيرادات مقابل المصروفات آخر 6 أشهر"></canvas></div>` })}
        ${hasExp ? cardHTML({ title: 'صافي الربح الشهري', ic: 'coins', sub: 'آخر 6 أشهر', body: `<div class="chart-box sm"><canvas id="cvFinB" role="img" aria-label="صافي الربح الشهري"></canvas></div>` }) : ''}
      </div>
      <div class="a-row r-3">${hb('المبيعات حسب الصنف', 'layers', d.by_item)}${hb('المبيعات حسب المنشأة', 'building', d.by_facility)}${list}</div>`;

    $('#fPeriod', this.root).onclick = async e => {
      const b = e.target.closest('[data-p]');
      if (!b) return;
      this.period = b.dataset.p;
      await this.loadOv(); this.draw();
    };
    $$('[data-att]', this.el).forEach(b => { b.onclick = attention[Number(b.dataset.att)][4]; });

    const mo = d.monthly, labels = mo.map(m => fmtMonthKey(m.m).split(' ')[0]);
    const opt = (sfx) => baseChartOptions({ suffix: sfx });
    drawChart('finA', $('#cvFinA'), {
      type: 'bar',
      data: { labels, datasets: [
        { label: 'الإيرادات', data: mo.map(m => nz(m.revenue)), backgroundColor: '#2a78d6', borderRadius: 4, maxBarThickness: 26 },
        ...(hasExp ? [{ label: 'المصروفات', data: mo.map(m => nz(m.expenses)), backgroundColor: '#9ec5f4', borderRadius: 4, maxBarThickness: 26 }] : []),
      ] },
      options: opt(' ر.س'),
    });
    if (hasExp) {
      const nets = mo.map(m => nz(m.revenue) - nz(m.expenses));
      drawChart('finB', $('#cvFinB'), {
        type: 'bar',
        data: { labels, datasets: [{ label: 'الربح', data: nets, backgroundColor: nets.map((_, i) => (i === nets.length - 1 ? '#2a78d6' : '#9ec5f4')), borderRadius: 4, maxBarThickness: 36 }] },
        options: { ...opt(' ر.س'), plugins: { ...opt(' ر.س').plugins, legend: { display: false } } },
      });
    }
  },
  async load() { this.rows = (await rpc(db, 'staff_finance')).map(r => ({ ...r, amount: Number(r.amount), key: `${r.hotel_id}|${r.month}` })); },
  drawInvoices() {
    const f = this.f, all = this.rows, q = norm(f.q);
    const unpaid = all.filter(r => !r.paid), paid = all.filter(r => r.paid);
    const months = [...new Set(all.map(r => r.month))];
    const rows = all.filter(r => (!f.status || (f.status === 'paid') === r.paid) && (!f.month || r.month === f.month) && (!q || norm(r.name).includes(q)));
    const sum = a => a.reduce((s, r) => s + r.amount, 0);
    const pend = a => a.reduce((s, r) => s + nz(r.pending), 0);

    const kpis = [
      kpi({ ic: 'wallet', label: 'المستحق غير المسدد', value: sum(unpaid) || !pend(unpaid) ? fmtNum(sum(unpaid)) : '<span style="font-size:19px">بانتظار التسعير</span>', unit: sum(unpaid) || !pend(unpaid) ? 'ر.س' : '', foot: `${fmtNum(unpaid.length)} فاتورة${pend(unpaid) ? ` · ${pend(unpaid)} طلب بانتظار التسعير` : ''}`, tone: ['#fdf1dc', '#a35b00'] }),
      kpi({ ic: 'checkCircle', label: 'المسدد', value: fmtNum(sum(paid)), unit: 'ر.س', foot: `${fmtNum(paid.length)} فاتورة`, tone: ['#e6f6e6', '#1d7a3a'] }),
      kpi({ ic: 'receipt', label: 'الفواتير الشهرية', value: fmtNum(all.length), foot: `${fmtNum(months.length)} شهر` }),
      kpi({ ic: 'tag', label: 'طلبات بانتظار التسعير', value: fmtNum(pend(all)), foot: pend(all) ? 'حدد الأسعار من صفحة الأسعار' : 'كل الطلبات مسعّرة', tone: pend(all) ? ['#fdeceb', '#b42318'] : ['#e6f6e6', '#1d7a3a'] }),
    ].join('');

    const body = rows.map(r => `<tr>
      <td><span class="cell-name">${esc(r.name)}</span>${r.facility_type ? `<span class="sub-cell">${esc(FACILITY_TYPES[r.facility_type] || r.facility_type)}</span>` : ''}</td>
      <td data-label="الشهر">${esc(fmtMonthKey(r.month))}</td>
      <td data-label="الطلبات" class="num">${r.orders}</td><td data-label="القطع" class="num">${fmtNum(r.pieces)}</td>
      <td data-label="المبلغ" class="num">${r.pending && !r.amount ? '<span class="muted">بانتظار التسعير</span>' : fmtMoney(r.amount) + (r.pending ? `<span class="sub-cell">+ ${r.pending} بانتظار التسعير</span>` : '')}</td>
      <td>${r.paid ? `<span class="badge done">${icon('checkCircle')}مسددة</span>` : `<span class="badge wait">${icon('clock')}غير مسددة</span>`}</td>
      <td>${has('finance.approve') ? `<button type="button" class="btn btn-sm ${r.paid ? 'btn-light' : 'btn-primary'}" data-key="${r.key}">${r.paid ? 'إلغاء السداد' : 'تسجيل السداد'}</button>` : ''}</td></tr>`).join('');

    this.el.innerHTML = `
      <div class="kpi-grid">${kpis}</div>
      <div class="a-row">${cardHTML({
        title: 'الطلبات المسلّمة شهريًا', ic: 'chart', sub: 'مقسومة حسب حالة سداد الفاتورة', id: 'finCard',
        tools: `<div class="seg sm"><button type="button" class="active" data-view="chart">رسم</button><button type="button" data-view="table">جدول</button></div>`,
        body: `<div class="chart-box sm"><canvas id="cvFin" role="img" aria-label="الطلبات المسلمة شهريا حسب السداد"></canvas></div><div class="view-table"></div>`,
      })}</div>
      <div class="a-row"><section class="card a-card"><div class="card-body">
        <div class="toolbar">
          <div class="search-box">${icon('search')}<input class="input" id="fQ" type="search" placeholder="ابحث باسم المنشأة" value="${esc(f.q)}"></div>
          <select class="input" id="fStatus"><option value="">كل الفواتير</option><option value="unpaid"${f.status === 'unpaid' ? ' selected' : ''}>غير مسددة</option><option value="paid"${f.status === 'paid' ? ' selected' : ''}>مسددة</option></select>
          <select class="input" id="fMonth"><option value="">كل الشهور</option>${months.map(m => `<option value="${m}"${f.month === m ? ' selected' : ''}>${esc(fmtMonthKey(m))}</option>`).join('')}</select>
          <span class="grow"></span>
          <button type="button" class="btn btn-light btn-sm" id="fCsv">${icon('download')}تصدير CSV</button>
        </div>
        ${rows.length ? `<div class="table-wrap"><table class="table h-table"><thead><tr><th>المنشأة</th><th>الشهر</th><th>الطلبات</th><th>القطع</th><th>المبلغ</th><th>الحالة</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`
          : emptyHTML('receipt', all.length ? 'ما فيه نتائج' : 'ما فيه فواتير بعد', all.length ? 'غيّر الفلتر' : 'الفاتورة تطلع لما ينسلم أول طلب')}
      </div></section></div>`;

    // الرسم: مجموع الطلبات لكل شهر (مسدد / غير مسدد)
    const ms = [...months].sort().slice(-12);
    const by = (m, p) => all.filter(r => r.month === m && r.paid === p).reduce((s, r) => s + r.orders, 0);
    if (ms.length) {
      drawChart('fin', $('#cvFin'), {
        type: 'bar',
        data: { labels: ms.map(fmtMonthKey), datasets: [
          { label: 'غير مسددة', data: ms.map(m => by(m, false)), backgroundColor: '#2a78d6', borderColor: '#fff', borderWidth: 2, borderRadius: 4, maxBarThickness: 46 },
          { label: 'مسددة', data: ms.map(m => by(m, true)), backgroundColor: '#1baf7a', borderColor: '#fff', borderWidth: 2, borderRadius: 4, maxBarThickness: 46 },
        ] },
        options: (() => { const o = baseChartOptions({ suffix: ' طلب' }); o.scales.x.stacked = true; o.scales.y.stacked = true; return o; })(),
      });
      $('#finCard .view-table').innerHTML = dataTable(['الشهر', 'غير مسددة', 'مسددة'], [...ms].reverse().map(m => [fmtMonthKey(m), by(m, false), by(m, true)]));
    } else { $('#finCard .chart-box').innerHTML = '<p class="rank-empty">ما فيه بيانات بعد</p>'; }
    $$('[data-view]', this.el).forEach(b => b.addEventListener('click', () => {
      const card = b.closest('.a-card');
      card.classList.toggle('show-table', b.dataset.view === 'table');
      $$('[data-view]', card).forEach(x => x.classList.toggle('active', x === b));
    }));

    const q$ = $('#fQ', this.el);
    q$.oninput = () => { f.q = q$.value; this.draw(); const n = $('#fQ', this.el); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
    $('#fStatus', this.el).onchange = e => { f.status = e.target.value; this.draw(); };
    $('#fMonth', this.el).onchange = e => { f.month = e.target.value; this.draw(); };
    $('#fCsv', this.el).onclick = () => downloadCSV(`landria-invoices-${todayStr()}.csv`, ['المنشأة', 'الشهر', 'الطلبات', 'القطع', 'المبلغ', 'بانتظار التسعير', 'الحالة'],
      rows.map(r => [r.name, fmtMonthKey(r.month), r.orders, r.pieces, r.amount, r.pending, r.paid ? 'مسددة' : 'غير مسددة']));
    $$('[data-key]', this.el).forEach(b => {
      b.onclick = async () => {
        const r = this.rows.find(x => x.key === b.dataset.key);
        const ok = await confirmAsk(r.paid ? 'إلغاء تسجيل السداد؟' : 'تسجيل السداد؟', `${r.name} — ${fmtMonthKey(r.month)}`, r.paid ? 'إلغاء السداد' : 'تسجيل');
        if (!ok) return;
        await busy(b, async () => {
          try { await rpc(db, 'staff_set_paid', { p_hotel: r.hotel_id, p_month: r.month, p_paid: !r.paid }); await this.load(); this.draw(); toast('تم التحديث ✓'); }
          catch (ex) { toast(errText(ex)); }
        });
      };
    });
  },
};

/* ============ المصروفات ============ */
const EXP_CAT = { salaries: 'رواتب', marketing: 'تسويق وإعلانات', rent: 'إيجار', transport: 'نقل ومناديب', tech: 'تقنية واشتراكات', other: 'أخرى' };

Pages.expenses = {
  icon: 'receipt',
  group: 'المالية',
  title: () => 'المصروفات',
  sub: () => 'مصروفات لاندريا الشهرية، وتدخل في حساب صافي الأرباح',
  allowed: () => has('expenses'),
  rows: [],
  month: '',

  async show(el) {
    this.el = el;
    el.innerHTML = skeleton(2);
    await this.load();
    this.draw();
  },
  async load() {
    const { data, error } = await db.from('expenses').select('*').order('spent_on', { ascending: false }).order('id', { ascending: false }).limit(2000);
    if (error) throw error;
    this.rows = data.map(r => ({ ...r, amount: Number(r.amount) }));
  },
  draw() {
    const all = this.rows;
    const mk = d => String(d).slice(0, 7);
    const nowKey = mk(todayStr());
    const prevKey = mk(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 15).toISOString());
    const months = [...new Set([nowKey, ...all.map(r => mk(r.spent_on))])].sort().reverse();
    if (!this.month || !months.includes(this.month)) this.month = nowKey;
    const rows = all.filter(r => mk(r.spent_on) === this.month);
    const total = a => a.reduce((s, r) => s + r.amount, 0);
    const cur = total(rows), prev = total(all.filter(r => mk(r.spent_on) === prevKey));
    const byCat = Object.keys(EXP_CAT).map(k => ({ name: EXP_CAT[k], n: Math.round(total(rows.filter(r => r.category === k))) })).filter(x => x.n > 0).sort((x, y) => y.n - x.n);
    const mName = key => fmtMonthKey(key + '-01');
    const kpis = [
      kpi({ ic: 'receipt', label: `مصروفات ${mName(this.month)}`, value: fmtNum(cur), unit: 'ر.س', foot: this.month === nowKey ? monthDelta(cur, prev, MONTH_AR[Number(prevKey.slice(5)) - 1], true) : '' }),
      kpi({ ic: 'layers', label: 'عدد القيود', value: fmtNum(rows.length) }),
      kpi({ ic: 'tag', label: 'أكبر بند', value: byCat[0] ? esc(byCat[0].name) : '—', foot: byCat[0] ? fmtMoney(byCat[0].n) : '' }),
    ].join('');
    const body = rows.map(r => `<tr>
      <td data-label="التاريخ" class="h-date">${fmtDay(r.spent_on)}</td>
      <td><span class="tag">${esc(EXP_CAT[r.category] || r.category)}</span></td>
      <td data-label="المبلغ" class="num">${fmtMoney(r.amount)}</td>
      <td data-label="ملاحظة">${esc(r.note || '—')}</td>
      <td>${has('expenses.delete') ? `<button type="button" class="icon-btn" data-del="${r.id}" title="حذف" aria-label="حذف">${icon('trash')}</button>` : ''}</td></tr>`).join('');

    this.el.innerHTML = `
      <div class="kpi-grid c3">${kpis}</div>
      <div class="a-row r-21">
        <section class="card a-card"><header class="card-head"><div><h3>${icon('receipt')}قيود ${esc(mName(this.month))}</h3></div>
          <div class="card-tools"><select class="input" id="exMonth" style="width:auto;padding-block:7px;padding-inline-start:10px">${months.map(m => `<option value="${m}"${m === this.month ? ' selected' : ''}>${esc(mName(m))}</option>`).join('')}</select></div></header>
          <div class="card-body">
            ${rows.length ? `<div class="table-wrap"><table class="table h-table"><thead><tr><th>التاريخ</th><th>البند</th><th>المبلغ</th><th>ملاحظة</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`
              : emptyHTML('receipt', 'ما فيه مصروفات مسجلة', 'أضف أول مصروف من النموذج')}
          </div></section>
        <div style="display:flex;flex-direction:column;gap:14px;min-width:0">
          <section class="card a-card"><header class="card-head"><div><h3>${icon('plus')}إضافة مصروف</h3></div></header>
            <div class="card-body"><form id="formExp" novalidate class="set-grid" style="grid-template-columns:minmax(0,1fr)">
              <label class="field"><span>التاريخ</span><input class="input" type="date" name="date" dir="ltr" value="${todayStr()}"></label>
              <label class="field"><span>البند</span><select class="input" name="cat">${Object.entries(EXP_CAT).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
              <label class="field"><span>المبلغ (ر.س)</span><input class="input" name="amount" dir="ltr" inputmode="decimal" placeholder="0"></label>
              <label class="field"><span>ملاحظة <span class="field-hint">اختياري</span></span><input class="input" name="note" maxlength="200"></label>
              <p class="form-error" id="exErr" hidden></p>
              <div><button class="btn btn-primary" type="submit">${icon('check')}حفظ المصروف</button></div>
            </form></div></section>
          ${cardHTML({ title: 'المصروفات حسب البند', ic: 'chart', sub: mName(this.month), body: rank(byCat, { unit: 'ر.س', emptyText: 'ما فيه مصروفات في هذا الشهر' }) })}
        </div>
      </div>`;

    $('#exMonth', this.el).onchange = e => { this.month = e.target.value; this.draw(); };
    if (!has('expenses.create')) $('#formExp', this.el).closest('.card').remove();
    const fexp = $('#formExp', this.el);
    if (fexp) fexp.onsubmit = async e => {
      e.preventDefault();
      const f = e.target.elements, err = $('#exErr', this.el);
      const amount = toPrice(f.amount.value);
      if (!f.date.value) { err.textContent = 'اختر التاريخ'; err.hidden = false; return; }
      if (!(amount > 0 && amount <= 100000000)) { err.textContent = 'اكتب مبلغ صحيح أكبر من صفر'; err.hidden = false; return; }
      err.hidden = true;
      await busy(e.submitter, async () => {
        try {
          const { error } = await db.from('expenses').insert({ spent_on: f.date.value, category: f.cat.value, amount, note: f.note.value.trim() || null, created_by: me.id });
          if (error) throw error;
          toast('تم حفظ المصروف ✓');
          this.month = mk(f.date.value);
          await this.load(); this.draw();
        } catch (ex) { err.textContent = errText(ex); err.hidden = false; }
      });
    };
    $$('[data-del]', this.el).forEach(b => {
      b.onclick = async () => {
        const r = this.rows.find(x => x.id === Number(b.dataset.del));
        const ok = await confirmAsk('حذف المصروف؟', `${EXP_CAT[r.category]} — ${fmtMoney(r.amount)}`, 'حذف');
        if (!ok) return;
        await busy(b, async () => {
          try {
            const { error } = await db.from('expenses').delete().eq('id', r.id);
            if (error) throw error;
            toast('تم الحذف'); await this.load(); this.draw();
          } catch (ex) { toast(errText(ex)); }
        });
      };
    });
  },
};
