'use strict';
/* =====================================================
   الحضور والإجازات — كل موظف يسجّل حضوره وانصرافه ويطلب إجازة
   من عنده «hr» يتابع الكل، و«hr.edit» يسجّل يدوي، و«hr.approve» يعتمد الإجازات
   الدوام يبدأ 9 ص (الرياض)، وبعد 9:15 يتحسب تأخير. الوقت من السيرفر.
   ===================================================== */

const ATT_STATUS = {
  present: ['حاضر', 'done'], late: ['متأخر', 'wait'], absent: ['غائب', 'red'], excused: ['غياب بعذر', 'off'], leave: ['إجازة', 'proc'], none: ['لم يسجّل بعد', 'off'],
};
const LEAVE_TYPE = { annual: 'سنوية', sick: 'مرضية', emergency: 'اضطرارية' };
const LEAVE_STATUS = { pending: ['بانتظار الاعتماد', 'wait'], approved: ['معتمدة', 'done'], rejected: ['مرفوضة', 'off'] };
const riyadhToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' });
const riyadhHour = () => Number(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Riyadh', hour: '2-digit', hour12: false }));
const hhmm = ts => (ts ? new Date(ts).toLocaleTimeString('ar-SA', { timeZone: 'Asia/Riyadh', hour: 'numeric', minute: '2-digit' }) : '—');
const attBadge = (s, late) => { const [t, tone] = ATT_STATUS[s] || [s, 'off']; return `<span class="badge ${tone === 'red' ? 'off' : tone}"${tone === 'red' ? ' style="background:var(--t-red-bg);color:var(--t-red)"' : ''}>${esc(t)}${late ? ` ${late} د` : ''}</span>`; };

Pages.hr = {
  icon: 'clock',
  group: 'الإدارة',
  title: () => 'الحضور والإجازات',
  sub: () => (has('hr') ? 'حضور الموظفين اليوم، وطلبات الإجازة وأرصدتها' : 'سجّل حضورك وانصرافك، واطلب إجازة'),
  allowed: () => true,
  tab: 'att',
  staff: [],
  att: [],
  leaves: [],
  year: new Date().getFullYear(),

  async show(el) {
    this.el = el;
    $('#pageTools').innerHTML = `<button type="button" class="btn btn-primary" id="btnLeave">${icon('calendar')}طلب إجازة</button>`;
    $('#btnLeave').onclick = () => this.leaveForm();
    el.innerHTML = skeleton(3);
    await this.load();
    this.draw();
  },
  async refresh() { await this.load(); this.draw(); },

  async load() {
    const today = riyadhToday();
    const [s, a, l] = await Promise.all([
      db.from('profiles').select('id,name,username,staff_title,staff_dept,leave_days,active').eq('role', 'staff').limit(500),
      db.from('staff_attendance').select('*').gte('day', today).lte('day', today),
      db.from('staff_leaves').select('*').order('id', { ascending: false }).limit(1000),
    ]);
    for (const x of [s, a, l]) if (x.error) throw x.error;
    this.staff = s.data; this.att = a.data; this.leaves = l.data;
    if (has('hr')) { try { await loadMeta(); } catch { /* */ } }
  },

  // حالة موظف اليوم
  todayOf(id) {
    const today = riyadhToday();
    const row = this.att.find(x => x.staff_id === id);
    if (row && (row.check_in || ['absent', 'excused'].includes(row.status))) return { s: row.status, row };
    if (this.leaves.some(x => x.staff_id === id && x.status === 'approved' && today >= x.from_date && today <= x.to_date)) return { s: 'leave', row: null };
    return { s: 'none', row: row || null };
  },
  usedAnnual(id) {
    return this.leaves.filter(x => x.staff_id === id && x.type === 'annual' && x.status === 'approved' && String(x.from_date).startsWith(String(this.year))).reduce((n, x) => n + x.days, 0);
  },
  pendingAnnual(id) {
    return this.leaves.filter(x => x.staff_id === id && x.type === 'annual' && x.status === 'pending' && String(x.from_date).startsWith(String(this.year))).reduce((n, x) => n + x.days, 0);
  },

  draw() {
    const meRow = this.staff.find(x => x.id === me.id) || me;
    const mine = this.todayOf(me.id);
    const balance = nz(meRow.leave_days ?? 21);
    const used = this.usedAnnual(me.id), pend = this.pendingAnnual(me.id);
    const canIn = !mine.row?.check_in && mine.s !== 'leave';
    const canOut = mine.row?.check_in && !mine.row?.check_out;

    const myCard = cardHTML({
      title: 'حضوري اليوم', ic: 'clock', sub: `الدوام يبدأ 9 ص، وبعد 9:15 يتحسب تأخير`,
      body: `<div class="hr-me">
        <div class="hr-me-st">${attBadge(mine.s, mine.row?.late_min)}
          <span class="muted">الدخول ${hhmm(mine.row?.check_in)} · الانصراف ${hhmm(mine.row?.check_out)}</span></div>
        <div class="hr-me-actions">
          <button type="button" class="btn btn-primary" id="btnIn"${canIn ? '' : ' disabled'}>${icon('check')}تسجيل الحضور</button>
          <button type="button" class="btn btn-light" id="btnOut"${canOut ? '' : ' disabled'}>${icon('logout')}تسجيل الانصراف</button></div>
        <div class="hr-me-bal"><span>رصد إجازتي السنوية</span><b>${Math.max(0, balance - used)} يوم متبقي</b><small class="muted">من ${balance} · مستخدم ${used}${pend ? ` · بانتظار الاعتماد ${pend}` : ''}</small></div></div>`,
    });

    let admin = '';
    if (has('hr')) {
      const active = this.staff.filter(x => x.active);
      const states = active.map(x => ({ x, ...this.todayOf(x.id) }));
      const presentN = states.filter(r => r.s === 'present' || r.s === 'late').length;
      const lateN = states.filter(r => r.s === 'late').length;
      const absentN = states.filter(r => r.s === 'absent' || (r.s === 'none' && riyadhHour() >= 12)).length;
      const pendingN = this.leaves.filter(x => x.status === 'pending').length;
      const kpis = [
        kpi({ ic: 'checkCircle', label: 'حاضرين اليوم', value: `${presentN} من ${active.length}` }),
        kpi({ ic: 'clock', label: 'متأخرين', value: fmtNum(lateN) }),
        kpi({ ic: 'alert', label: 'غياب / لم يسجّلوا', value: fmtNum(absentN), footTone: absentN ? 'down' : '' , foot: riyadhHour() < 12 ? 'يحتسب بعد 12 ظهرًا' : '' }),
        kpi({ ic: 'calendar', label: 'طلبات إجازة جديدة', value: fmtNum(pendingN) }),
      ].join('');
      const tabs = [['att', 'حضور اليوم'], ['lv', `طلبات الإجازة${pendingN ? ` (${pendingN})` : ''}`], ['bal', 'أرصدة الإجازات']];
      admin = `<div class="kpi-grid" style="margin-top:14px">${kpis}</div>
        <div class="seg" id="hrTabs" style="margin-top:14px">${tabs.map(([t, l]) => `<button type="button" data-t="${t}" class="${t === this.tab ? 'active' : ''}">${l}</button>`).join('')}</div>
        ${this.tab === 'att' ? this.attHTML(states) : this.tab === 'lv' ? this.leavesHTML() : this.balHTML(active)}`;
    } else {
      admin = `<div class="a-row">${this.myLeavesHTML()}</div>`;
    }
    this.el.innerHTML = `<div class="a-row" style="margin-top:0">${myCard}</div>${admin}`;

    $('#btnIn').onclick = e => this.act(e.currentTarget, 'staff_check_in', r => `تم تسجيل حضورك ${hhmm(r.check_in)}${r.late_min ? ` · متأخر ${r.late_min} دقيقة` : ''}`);
    $('#btnOut').onclick = e => this.act(e.currentTarget, 'staff_check_out', r => `تم تسجيل انصرافك ${hhmm(r.check_out)}`);
    $('#hrTabs', this.el)?.addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) { this.tab = b.dataset.t; this.draw(); } });
    $$('[data-att]', this.el).forEach(b => { b.onclick = () => this.setAtt(b.dataset.id, b.dataset.att, b); });
    $$('[data-dec]', this.el).forEach(b => { b.onclick = () => this.decide(Number(b.dataset.id), b.dataset.dec === 'ok', b); });
  },

  async act(btn, fn, msg) {
    await busy(btn, async () => {
      try { const r = await rpc(db, fn); toast(msg(r)); await this.load(); this.draw(); }
      catch (ex) { toast(errText(ex)); }
    });
  },

  attHTML(states) {
    const canE = has('hr.edit');
    const rows = states.map(({ x, s, row }) => {
      const d = deptOf(x.staff_dept);
      const acts = canE && !['present', 'late', 'leave'].includes(s) ? `<div class="head-actions" style="flex-wrap:nowrap">
        <button type="button" class="btn btn-light btn-sm" data-att="present" data-id="${x.id}">تسجيل حضور يدوي</button>
        <button type="button" class="btn btn-light btn-sm" data-att="excused" data-id="${x.id}">غياب بعذر</button>
        <button type="button" class="btn btn-light btn-sm" data-att="absent" data-id="${x.id}">غياب</button></div>` : '';
      return `<tr><td><span class="cell-name">${esc(x.name)}</span>${x.staff_title ? `<span class="sub-cell">${esc(x.staff_title)}</span>` : ''}</td>
        <td data-label="القسم">${esc(d?.name || '—')}</td><td data-label="الدخول" class="num">${hhmm(row?.check_in)}</td><td data-label="الانصراف" class="num">${hhmm(row?.check_out)}</td>
        <td>${attBadge(s, row?.late_min)}${row?.note ? `<span class="sub-cell">${esc(row.note)}</span>` : ''}</td><td>${acts}</td></tr>`;
    }).join('');
    return `<div class="a-row"><section class="card a-card"><div class="card-body">${rows
      ? `<div class="table-wrap"><table class="table h-table"><thead><tr><th>الموظف</th><th>القسم</th><th>الدخول</th><th>الانصراف</th><th>الحالة</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
      : emptyHTML('users', 'ما فيه موظفين')}</div></section></div>`;
  },

  leavesHTML() {
    const name = id => this.staff.find(x => x.id === id)?.name || '—';
    const canA = has('hr.approve');
    const rows = this.leaves.map(l => {
      const [st, tone] = LEAVE_STATUS[l.status];
      const left = nz(this.staff.find(x => x.id === l.staff_id)?.leave_days ?? 21) - this.usedAnnual(l.staff_id);
      const acts = l.status === 'pending' && canA && l.staff_id !== me.id ? `<div class="head-actions" style="flex-wrap:nowrap">
        <button type="button" class="btn btn-sm btn-primary" data-dec="ok" data-id="${l.id}">اعتماد</button>
        <button type="button" class="btn btn-sm btn-light" data-dec="no" data-id="${l.id}">رفض</button></div>` : '';
      return `<tr><td class="h-id" dir="ltr" style="text-align:start">LV-${String(l.id).padStart(3, '0')}</td>
        <td><span class="cell-name">${esc(name(l.staff_id))}</span>${l.type === 'annual' ? `<span class="sub-cell">رصيده ${left} يوم</span>` : ''}</td>
        <td data-label="النوع">${LEAVE_TYPE[l.type]}</td><td data-label="من" dir="ltr">${fmtDay(l.from_date)}</td><td data-label="إلى" dir="ltr">${fmtDay(l.to_date)}</td>
        <td data-label="الأيام" class="num">${l.days}</td><td data-label="ملاحظة">${esc(l.note || '—')}</td>
        <td><span class="badge ${tone}">${st}</span></td><td>${acts}</td></tr>`;
    }).join('');
    return `<div class="a-row"><section class="card a-card"><div class="card-body">${rows
      ? `<div class="table-wrap"><table class="table h-table"><thead><tr><th>الرقم</th><th>الموظف</th><th>النوع</th><th>من</th><th>إلى</th><th>الأيام</th><th>ملاحظة</th><th>الحالة</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
      : emptyHTML('calendar', 'ما فيه طلبات إجازة')}</div></section></div>`;
  },

  balHTML(active) {
    const rows = active.map(x => {
      const ent = nz(x.leave_days ?? 21), used = this.usedAnnual(x.id), left = ent - used;
      const sick = this.leaves.filter(l => l.staff_id === x.id && l.type === 'sick' && l.status === 'approved').reduce((n, l) => n + l.days, 0);
      return `<tr><td><span class="cell-name">${esc(x.name)}</span><span class="sub-cell">${esc(deptOf(x.staff_dept)?.name || '')}</span></td>
        <td data-label="الاستحقاق السنوي" class="num">${ent} يوم</td><td data-label="المستخدم" class="num">${used} يوم</td>
        <td data-label="المتبقي"><span class="badge ${left < 5 ? 'off' : 'done'}"${left < 5 ? ' style="background:var(--t-red-bg);color:var(--t-red)"' : ''}>${left} يوم</span></td>
        <td data-label="مرضية" class="num">${sick} يوم</td></tr>`;
    }).join('');
    return `<div class="a-row"><section class="card a-card"><div class="card-body"><div class="table-wrap"><table class="table h-table"><thead><tr><th>الموظف</th><th>الاستحقاق السنوي</th><th>المستخدم</th><th>المتبقي</th><th>إجازات مرضية</th></tr></thead><tbody>${rows}</tbody></table></div></div></section></div>`;
  },

  myLeavesHTML() {
    const mineL = this.leaves.filter(l => l.staff_id === me.id);
    const rows = mineL.map(l => { const [st, tone] = LEAVE_STATUS[l.status]; return `<tr><td>${LEAVE_TYPE[l.type]}</td><td dir="ltr">${fmtDay(l.from_date)}</td><td dir="ltr">${fmtDay(l.to_date)}</td><td class="num">${l.days}</td><td>${esc(l.note || '—')}</td><td><span class="badge ${tone}">${st}</span></td></tr>`; }).join('');
    return cardHTML({ title: 'طلبات إجازتي', ic: 'calendar', body: rows ? `<div class="table-wrap"><table class="table"><thead><tr><th>النوع</th><th>من</th><th>إلى</th><th>الأيام</th><th>ملاحظة</th><th>الحالة</th></tr></thead><tbody>${rows}</tbody></table></div>` : emptyHTML('calendar', 'ما قدمت أي طلب إجازة') });
  },

  async setAtt(id, status, btn) {
    const who = this.staff.find(x => x.id === id)?.name || '';
    await busy(btn, async () => {
      try {
        await rpc(db, 'hr_set_attendance', { p_staff: id, p_day: riyadhToday(), p_status: status, p_note: null });
        toast(`${status === 'present' ? 'انسجل حضور' : status === 'excused' ? 'انسجل غياب بعذر لـ' : 'انسجل غياب'} ${who}`);
        await this.load(); this.draw();
      } catch (ex) { toast(errText(ex)); }
    });
  },

  async decide(id, ok, btn) {
    const l = this.leaves.find(x => x.id === id);
    const who = this.staff.find(x => x.id === l.staff_id)?.name || '';
    if (!ok && !(await confirmAsk(`رفض إجازة ${who}؟`, 'بيتغير حالة الطلب إلى «مرفوضة».', 'رفض الطلب'))) return;
    await busy(btn, async () => {
      try { await rpc(db, 'hr_decide_leave', { p_id: id, p_ok: ok }); toast(ok ? `اعتُمدت إجازة ${who} · ${l.days} أيام` : `انرفض الطلب`); await this.load(); this.draw(); }
      catch (ex) { toast(errText(ex)); }
    });
  },

  leaveForm() {
    openView(`
      <form id="formLeave" novalidate>
        <header class="dlg-head"><h2>طلب إجازة</h2><p>الطلب يوصل لمن يعتمد الإجازات. الإجازة السنوية ما تتعدى رصيدك.</p></header>
        <div class="form-grid">
          <label class="field full"><span>نوع الإجازة</span><select name="type" class="input">${optionsHTMLSimple(LEAVE_TYPE)}</select></label>
          <label class="field"><span>من *</span><input name="from" type="date" class="input" dir="ltr" min="${riyadhToday()}"></label>
          <label class="field"><span>إلى *</span><input name="to" type="date" class="input" dir="ltr" min="${riyadhToday()}"></label>
          <p class="field full muted" id="lvDays" style="margin:0"></p>
          <label class="field full"><span>ملاحظة <span class="field-hint">اختياري</span></span><input name="note" class="input" maxlength="200" placeholder="مثال: سفر عائلي"></label>
        </div>
        <p class="form-error" id="lvErr" hidden></p>
        <div class="dlg-actions" style="margin-top:18px"><button class="btn btn-primary btn-lg" type="submit">${icon('check')}إرسال الطلب</button><button class="btn btn-light btn-lg" type="button" data-close>إلغاء</button></div>
      </form>`);
    const form = $('#formLeave'), f = form.elements;
    const days = () => { const a = f.from.value, b = f.to.value; return a && b && b >= a ? Math.round((Date.parse(b) - Date.parse(a)) / DAY) + 1 : 0; };
    form.addEventListener('input', () => { const n = days(); $('#lvDays').textContent = n ? `المدة: ${n} ${n === 1 ? 'يوم' : 'أيام'}` : ''; if (f.from.value && (!f.to.value || f.to.value < f.from.value)) f.to.min = f.from.value; });
    form.onsubmit = async e => {
      e.preventDefault();
      const err = $('#lvErr');
      const errors = [];
      if (!f.from.value) errors.push({ name: 'from', msg: 'اختر تاريخ البداية' });
      if (!f.to.value) errors.push({ name: 'to', msg: 'اختر تاريخ النهاية' });
      else if (f.from.value && f.to.value < f.from.value) errors.push({ name: 'to', msg: 'النهاية قبل البداية' });
      if (showFieldErrors(form, errors, err)) return;
      await busy(e.submitter, async () => {
        try {
          await rpc(db, 'staff_request_leave', { p_type: f.type.value, p_from: f.from.value, p_to: f.to.value, p_note: f.note.value.trim() || null });
          $('#dlgView').close(); toast('انرسل طلب الإجازة ✓');
          await this.load(); this.draw();
        } catch (ex) { err.textContent = errText(ex); err.hidden = false; }
      });
    };
  },
};

const optionsHTMLSimple = obj => Object.entries(obj).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
