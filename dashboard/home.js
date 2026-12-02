'use strict';
/* =====================================================
   الرئيسية — لوحة المنصة: كل قسم برسم يناسبه
   - نبض المنصة: مؤشرات الشهر مع خط الاتجاه
   - التشغيل: مسار الطلبات الحين، الطلبات يوميًا (عادي/مستعجل)، جودة الخدمة، أوقات الذروة
   - المالية: الإيرادات والمصروفات شهريًا، واللي يحتاج متابعة (لمن عنده صلاحية المالية)
   - الشبكة: توزيع الطلبات على المغاسل، أنواع المنشآت، أكثر المنشآت والأحياء طلبًا
   - المناديب: المشاوير والتأخير (لمن عنده تقارير الأداء)
   - النمو: الزيارات الميدانية
   كل الأرقام تتحسب في قاعدة البيانات
   ===================================================== */

// ألوان الفئات بترتيب ثابت (مفحوصة لعمى الألوان)، والرمادي لـ«أخرى»
const VIZ = ['#2a78d6', '#eb6834', '#1baf7a'];
const VIZ_OTHER = '#b9c3d6';
// مراحل الطلب اللي لسا شغالة، بالترتيب
const PIPE = ['requested', 'to_hotel', 'to_laundry', 'washing', 'ready', 'return_assigned', 'out'];
const PIPE_IC = { requested: 'hourglass', to_hotel: 'truck', to_laundry: 'truck', washing: 'washer', ready: 'checkCircle', return_assigned: 'user', out: 'truck' };

// أول 3 بأسمائهم والباقي «أخرى» (اللون يتبع الاسم، مو الترتيب)
function foldTop(items, max = 3) {
  const s = [...items].filter(x => nz(x.n) > 0).sort((a, b) => nz(b.n) - nz(a.n));
  if (s.length <= max) return s.map((x, i) => ({ ...x, color: VIZ[i] }));
  const rest = s.slice(max - 1);
  return [...s.slice(0, max - 1).map((x, i) => ({ ...x, color: VIZ[i] })),
    { name: `أخرى (${rest.length})`, n: rest.reduce((t, x) => t + nz(x.n), 0), color: VIZ_OTHER, other: true }];
}

// حلقة نسبة (SVG) لمؤشر واحد
function ringHTML(p, { label, sub, color = 'var(--viz-1)' }) {
  const v = p == null ? null : Math.max(0, Math.min(100, p));
  const R = 30, C = 2 * Math.PI * R;
  return `<div class="ring">
    <svg viewBox="0 0 76 76" aria-hidden="true"><circle cx="38" cy="38" r="${R}" class="ring-bg"/>
      ${v == null ? '' : `<circle cx="38" cy="38" r="${R}" class="ring-fg" style="stroke:${color}" stroke-dasharray="${(C * v) / 100} ${C}" transform="rotate(-90 38 38)"/>`}</svg>
    <b class="ring-val">${v == null ? '—' : `${Math.round(v)}%`}</b>
    <span class="ring-label">${esc(label)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
}

const secHTML = (ic, title, sub) => `<div class="ov-sec"><h2>${icon(ic)}${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div>`;

Pages.overview = {
  icon: 'chart',
  group: 'التشغيل',
  title: () => 'الرئيسية',
  sub: () => 'نبض المنصة: التشغيل والمالية والشبكة والمناديب' + (has('research') ? ' والزيارات الميدانية' : ''),
  allowed: () => has('overview'),
  days: 30,
  metric: 'orders',
  data: null,

  async show(el) {
    this.el = el;
    el.innerHTML = skeleton(4);
    this.tools();
    await this.load();
    this.draw();
  },

  tools() {
    $('#pageTools').innerHTML = `
      <span class="muted ov-live" id="ovStamp"></span>
      <div class="seg sm" id="ovRange" role="group" aria-label="الفترة">
        ${[7, 30, 90].map(d => `<button type="button" data-d="${d}" class="${d === this.days ? 'active' : ''}">${d} يوم</button>`).join('')}
      </div>`;
    $('#ovRange').onclick = async e => {
      const b = e.target.closest('[data-d]');
      if (!b) return;
      this.days = Number(b.dataset.d);
      $$('#ovRange button').forEach(x => x.classList.toggle('active', x === b));
      await this.load();
      this.draw();
    };
  },

  async load() {
    const soft = p => p.catch(e => { console.warn(e); return null; });   // قسم إضافي: لو فشل تكمل الصفحة بدونه
    const [d, s, fin, drv] = await Promise.all([
      rpc(db, 'staff_overview', { p_days: this.days }),
      rpc(db, 'staff_month_summary'),
      has('finance') ? soft(rpc(db, 'staff_finance_overview', { p_period: 'month' })) : null,
      has('reports') ? soft(rpc(db, 'staff_driver_performance', { p_months: 1 })) : null,
    ]);
    Object.assign(this, { data: d, sum: s, fin, drv });
  },

  async refresh() {
    if (current !== 'overview') return;
    await this.load();
    this.draw();
  },

  ORD(extra = {}) {
    return { page: 'orders', f: { q: '', laundry: '', lname: '', day: '', urgent: false, limit: 50, status: 'valid', days: this.data.days, ...extra } };
  },

  draw() {
    const d = this.data, el = this.el;
    if (!d) return;
    const stamp = $('#ovStamp');
    if (stamp) stamp.innerHTML = `<i class="live-dot"></i>مباشر · آخر تحديث ${esc(fmtTime(Date.parse(d.generated_at)))}`;
    const period = `آخر ${d.days} يوم`;

    el.innerHTML = `
      ${this.pulseHTML()}
      ${secHTML('layers', 'التشغيل', `الطلبات وين وصلت الحين، وكيف ماشية خلال ${period}`)}
      ${this.opsHTML(period)}
      ${this.fin ? secHTML('wallet', 'المالية', 'آخر 6 شهور') + this.finHTML() : ''}
      ${secHTML('building', 'الشبكة', `المغاسل والمنشآت والأحياء · ${period}`)}
      ${this.networkHTML(period)}
      ${this.drv ? secHTML('truck', 'المناديب', 'هذا الشهر') + this.driversHTML() : ''}
      ${d.leads ? secHTML('target', 'النمو', 'الزيارات الميدانية وتسجيل المنشآت') + this.leadsHTML(d.leads, period) : ''}`;

    this.drawDaily();
    if (this.fin) this.drawFin();
    this.drawDonut('ovDonL', this.lItems);
    this.drawDonut('ovDonT', this.tItems);
    if (this.drv) this.drawDrivers();
    if (d.leads) this.drawLeads();

    $$('[data-view]', el).forEach(b => b.addEventListener('click', () => {
      const card = b.closest('.a-card');
      card.classList.toggle('show-table', b.dataset.view === 'table');
      $$('[data-view]', card).forEach(x => x.classList.toggle('active', x === b));
    }));
    $('#ovMetric')?.addEventListener('click', e => {
      const b = e.target.closest('[data-m]');
      if (!b) return;
      this.metric = b.dataset.m;
      $$('#ovMetric button').forEach(x => x.classList.toggle('active', x === b));
      this.drawDaily();
    });
  },

  /* ---------- نبض المنصة ---------- */
  pulseHTML() {
    const d = this.data, S = this.sum, l = d.laundries, daily = d.daily;
    const cur = MONTH_AR[dayDate(S.month).getMonth()], prv = MONTH_AR[dayDate(S.prev).getMonth()];
    const rev = nz(S.revenue), hasFin = S.expenses != null, exp = hasFin ? nz(S.expenses) : 0, net = rev - exp;
    const today = daily.length ? daily[daily.length - 1] : { orders: 0, pieces: 0 };
    const F = extra => ({ page: 'orders', f: { q: '', laundry: '', lname: '', day: '', urgent: false, limit: 50, days: 0, ...extra } });
    const finMo = this.fin?.monthly || [];
    return `<div class="kpi-grid">
      ${kpi({ ic: 'wallet', label: `الإيرادات (${cur})`, value: fmtNum(rev), unit: 'ر.س', go: { page: 'finance', p: { tab: 'ov' } }, trend: finMo.length > 1 ? finMo.map(m => nz(m.revenue)) : null,
        foot: nz(S.unpriced) ? `${fmtNum(S.unpriced)} طلب بانتظار التسعير` : monthDelta(rev, S.revenue_prev, prv), footTone: nz(S.unpriced) ? 'warn' : '' })}
      ${hasFin ? kpi({ ic: 'trendUp', label: 'صافي الأرباح', value: fmtNum(Math.round(net * 100) / 100), unit: 'ر.س', go: { page: 'finance', p: { tab: 'ov' } },
        foot: rev > 0 ? `<bdi dir="ltr">${Math.round((net / rev) * 1000) / 10}%</bdi> هامش الربح` : 'ما فيه إيرادات هذا الشهر', footTone: net < 0 ? 'down' : rev > 0 ? 'up' : '' })
        : kpi({ ic: 'shirt', label: `القطع (${d.days} يوم)`, value: fmtNum(d.orders.pieces_period), trend: daily.map(x => x.pieces), go: this.ORD(), foot: `${fmtNum(today.pieces)} قطعة اليوم` })}
      ${kpi({ ic: 'cart', label: `الطلبات (${cur})`, value: fmtNum(S.orders), go: F({ status: 'valid', days: 'month' }), trend: daily.map(x => x.orders), foot: monthDelta(S.orders, S.orders_prev, prv) })}
      ${kpi({ ic: 'users', label: 'العملاء', value: fmtNum(S.customers), go: { page: 'facilities' }, foot: `<bdi dir="ltr">+${fmtNum(S.customers_new)}</bdi> هذا الشهر`, footTone: nz(S.customers_new) ? 'up' : '' })}
      ${kpi({ ic: 'clock', label: 'قيد التنفيذ الحين', value: fmtNum(S.in_progress), go: F({ status: 'active' }), foot: `${fmtNum(today.orders)} طلب نزل اليوم` })}
      ${kpi({ ic: 'alert', label: 'الطلبات المتأخرة', value: fmtNum(S.late), go: F({ status: 'late' }), foot: nz(S.late) ? 'تحتاج متابعة' : 'ما فيه متأخر', footTone: nz(S.late) ? 'down' : 'up' })}
      ${hasFin ? kpi({ ic: 'receipt', label: `المصروفات (${cur})`, value: fmtNum(exp), unit: 'ر.س', go: { page: 'expenses' }, trend: finMo.length > 1 && finMo[0].expenses != null ? finMo.map(m => nz(m.expenses)) : null,
        foot: exp || nz(S.expenses_prev) ? monthDelta(exp, S.expenses_prev, prv, true) : 'ما فيه مصروفات مسجلة' })
        : kpi({ ic: 'bolt', label: `المستعجلة (${d.days} يوم)`, value: fmtNum(d.orders.urgent_period), trend: daily.map(x => x.urgent), go: this.ORD({ urgent: true }), foot: `${pct(nz(d.orders.urgent_period), nz(d.orders.period))} من الطلبات` })}
      ${kpi({ ic: 'washer', label: 'المغاسل النشطة', value: fmtNum(S.laundries), go: { page: 'laundries' }, foot: `${fmtNum(l.branches)} فرع · ${fmtNum(l.drivers)} مندوب` })}
    </div>`;
  },

  /* ---------- التشغيل ---------- */
  opsHTML(period) {
    const d = this.data, o = d.orders, daily = d.daily;
    // مسار الطلب: كم طلب في كل مرحلة الحين
    const st = d.status, pmax = Math.max(1, ...PIPE.map(s => nz(st[s])));
    const pipe = PIPE.map(s => `
      <li class="r-go${nz(st[s]) ? '' : ' zero'}" tabindex="0" role="link"${goAttr({ page: 'orders', f: { q: '', laundry: '', lname: '', day: '', urgent: false, limit: 50, status: s, days: 0 } })} title="${esc(ORDER_STATUS[s][0])}: ${nz(st[s])}">
        <span class="p-dot">${icon(PIPE_IC[s])}</span>
        <span class="p-name">${esc(ORDER_STATUS[s][0])}</span>
        <span class="p-bar"><i style="width:${(nz(st[s]) / pmax) * 100}%"></i></span>
        <b class="p-n">${fmtNum(nz(st[s]))}</b></li>`).join('');
    const live = PIPE.reduce((t, s) => t + nz(st[s]), 0);

    // جودة الخدمة
    const all = nz(o.period) + nz(o.cancelled_period);
    const cancelP = all ? (nz(o.cancelled_period) / all) * 100 : null;
    const urgP = nz(o.period) ? (nz(o.urgent_period) / nz(o.period)) * 100 : null;
    const pricedP = nz(o.period) ? (nz(o.priced_period) / nz(o.period)) * 100 : null;
    const sum = daily.reduce((t, x) => t + nz(x.orders), 0);
    const best = daily.reduce((b, x) => (nz(x.orders) > nz(b?.orders) ? x : b), null);

    return `
      <div class="a-row r-21">
        ${cardHTML({
          title: 'الطلبات يوميًا', ic: 'chart', sub: `${period} · اضغط على أي يوم لطلباته`, go: this.ORD(),
          tools: `<div class="seg sm" id="ovMetric"><button type="button" data-m="orders" class="${this.metric === 'orders' ? 'active' : ''}">الطلبات</button><button type="button" data-m="pieces" class="${this.metric === 'pieces' ? 'active' : ''}">القطع</button></div>
                  <div class="seg sm"><button type="button" class="active" data-view="chart">رسم</button><button type="button" data-view="table">جدول</button></div>`,
          body: `<div class="ov-stats">
                   <div><span>المجموع</span><b>${fmtNum(sum)}</b></div>
                   <div><span>المعدل اليومي</span><b>${Math.round((sum / Math.max(1, daily.length)) * 10) / 10}</b></div>
                   <div><span>القطع</span><b>${fmtNum(o.pieces_period)}</b></div>
                   <div><span>أعلى يوم</span><b>${best ? `${fmtNum(best.orders)} <small>${esc(fmtDay(best.d))}</small>` : '—'}</b></div>
                 </div>
                 <div class="chart-box"><canvas id="cvDaily" role="img" aria-label="الطلبات اليومية في ${esc(period)}"></canvas></div>
                 <div class="view-table">${dataTable(['اليوم', 'الطلبات', 'المستعجلة', 'القطع'], [...daily].reverse().map(x => [fmtDay(x.d), x.orders, x.urgent, x.pieces]))}</div>`,
        })}
        ${cardHTML({ title: 'مسار الطلبات الحين', ic: 'layers', sub: `${fmtNum(live)} طلب شغّال · اضغط على أي مرحلة`, cls: 'pipe-card',
          go: { page: 'orders', f: { q: '', laundry: '', lname: '', day: '', urgent: false, limit: 50, status: 'active', days: 0 } },
          body: `<ol class="pipe">${pipe}</ol>
                 <div class="pipe-foot">
                   <a href="#orders" class="pf done"${goAttr({ page: 'orders', f: { q: '', laundry: '', lname: '', day: '', urgent: false, limit: 50, status: 'delivered', days: 0 } })}>${icon('check')}مكتمل <b>${fmtNum(nz(st.delivered))}</b></a>
                   <a href="#orders" class="pf off"${goAttr({ page: 'orders', f: { q: '', laundry: '', lname: '', day: '', urgent: false, limit: 50, status: 'cancelled', days: 0 } })}>${icon('x')}ملغي <b>${fmtNum(nz(st.cancelled))}</b></a>
                 </div>` })}
      </div>
      <div class="a-row r-21">
        ${cardHTML({ title: 'أوقات الذروة', ic: 'clock', sub: `متى تنطلب الطلبات خلال الأسبوع (${period})`, go: this.ORD(), body: this.heatHTML(d.peak) })}
        ${cardHTML({ title: 'جودة الخدمة', ic: 'gauge', sub: period, body: `
          <div class="rings">
            ${ringHTML(cancelP, { label: 'نسبة الإلغاء', sub: `${fmtNum(o.cancelled_period)} طلب ملغي`, color: 'var(--viz-muted)' })}
            ${ringHTML(urgP, { label: 'المستعجل', sub: `${fmtNum(o.urgent_period)} طلب`, color: 'var(--viz-2)' })}
            ${ringHTML(pricedP, { label: 'طلبات مسعّرة', sub: `${fmtNum(o.priced_period)} من ${fmtNum(o.period)}` })}
          </div>
          <div class="ov-big"><span>${icon('timer')}متوسط مدة الطلب</span><b>${esc(fmtHours(o.avg_hours))}</b><small>من طلب المنشأة لين يوصلها الغسيل</small></div>` })}
      </div>`;
  },

  drawDaily() {
    const d = this.data, daily = d.daily;
    const titles = daily.map(x => `${WEEKDAYS[dayDate(x.d).getDay()]} ${fmtDay(x.d)}`);
    const pieces = this.metric === 'pieces';
    const thin = daily.length > 40;
    const bar = (label, data, color, top) => ({
      label, data, backgroundColor: color, hoverBackgroundColor: color, stack: 's', maxBarThickness: 22,
      borderColor: '#fff', borderWidth: { top: top ? 0 : 2 }, borderSkipped: 'bottom',
      borderRadius: top ? { topLeft: 4, topRight: 4 } : 0,
    });
    const datasets = pieces
      ? [bar('القطع', daily.map(x => x.pieces), VIZ[0], true)]
      : [bar('عادي', daily.map(x => nz(x.orders) - nz(x.urgent)), VIZ[0], false), bar('مستعجل', daily.map(x => x.urgent), VIZ[1], true)];
    const opts = baseChartOptions({ titles, legend: !pieces, suffix: pieces ? ' قطعة' : ' طلب' });
    opts.scales.x.stacked = true; opts.scales.y.stacked = true;
    if (thin) opts.scales.x.ticks.maxTicksLimit = 10;
    drawChart('daily', $('#cvDaily'), {
      type: 'bar', data: { labels: daily.map(x => fmtDay(x.d)), datasets },
      options: { ...opts, onClick: (ev, els) => { if (els[0]) goTo(this.ORD({ day: daily[els[0].index].d, days: 0 })); }, onHover: (ev, els) => { ev.native.target.style.cursor = els.length ? 'pointer' : ''; } },
    });
  },

  /* ---------- المالية ---------- */
  finHTML() {
    const f = this.fin, hasExp = f.expenses != null, un = f.unpaid || {};
    const items = foldTop((f.by_item || []).map(x => ({ name: x.name, n: Math.round(nz(x.amount)) })));
    this.iItems = items;
    const totRev = f.monthly.reduce((t, m) => t + nz(m.revenue), 0), totExp = f.monthly.reduce((t, m) => t + nz(m.expenses), 0);
    const bestM = f.monthly.reduce((b, m) => (nz(m.revenue) > nz(b?.revenue) ? m : b), null);
    const att = [
      [nz(un.amount), 'فواتير غير مدفوعة', `${fmtNum(un.n)} فاتورة${nz(un.overdue) ? ` · ${fmtNum(un.overdue)} متأخرة` : ''}`, nz(un.overdue) ? 'bad' : 'warn', 'receipt', ' ر.س'],
      [nz(f.awaiting_pricing), 'طلبات بانتظار التسعير', 'تسعّرها من صفحة الأسعار', nz(f.awaiting_pricing) ? 'warn' : 'ok', 'tag', ''],
      [nz(f.paid_in_period), 'تحصيل هذا الشهر', 'فواتير انسددت', 'ok', 'checkCircle', ' ر.س'],
    ];
    return `
      <div class="a-row r-21">
        ${cardHTML({ title: 'الإيرادات والمصروفات', ic: 'chart', sub: hasExp ? 'شهريًا · الإيراد من الطلبات المسلّمة' : 'الإيرادات شهريًا من الطلبات المسلّمة', go: { page: 'finance', p: { tab: 'ov' } },
          tools: `<div class="seg sm"><button type="button" class="active" data-view="chart">رسم</button><button type="button" data-view="table">جدول</button></div>`,
          body: `<div class="ov-stats">
                   <div><span>إيرادات 6 شهور</span><b>${fmtNum(totRev)} <small>ر.س</small></b></div>
                   ${hasExp ? `<div><span>مصروفات 6 شهور</span><b>${fmtNum(totExp)} <small>ر.س</small></b></div>
                   <div><span>الصافي</span><b class="${totRev - totExp < 0 ? 'due-late' : ''}"><bdi dir="ltr">${fmtNum(Math.round((totRev - totExp) * 100) / 100)}</bdi> <small>ر.س</small></b></div>` : ''}
                   <div><span>أفضل شهر</span><b>${bestM && nz(bestM.revenue) ? `${fmtNum(nz(bestM.revenue))} <small>${esc(fmtMonthKey(bestM.m).split(' ')[0])}</small>` : '—'}</b></div>
                 </div>
                 <div class="chart-box tall"><canvas id="cvFin" role="img" aria-label="الإيرادات والمصروفات شهريًا"></canvas></div>
                 <div class="view-table">${dataTable(hasExp ? ['الشهر', 'الإيرادات', 'المصروفات', 'الصافي'] : ['الشهر', 'الإيرادات'],
                   [...f.monthly].reverse().map(m => hasExp ? [fmtMonthKey(m.m), fmtNum(nz(m.revenue)), fmtNum(nz(m.expenses)), fmtNum(nz(m.revenue) - nz(m.expenses))] : [fmtMonthKey(m.m), fmtNum(nz(m.revenue))]))}</div>` })}
        <div class="ov-stack">
          ${cardHTML({ title: 'يحتاج متابعة', ic: 'bell', go: { page: 'finance', p: { tab: 'inv' } }, body: `<ul class="att">${att.map(([v, t, s, tone, ic, u]) => `
            <li class="att-${tone}"><span class="att-ic">${icon(ic)}</span><span class="att-t">${esc(t)}<small>${esc(s)}</small></span><b>${fmtNum(v)}${u ? `<small>${u.trim()}</small>` : ''}</b></li>`).join('')}</ul>` })}
          ${cardHTML({ title: 'الإيراد حسب الصنف', ic: 'shirt', sub: 'هذا الشهر', body: this.donutHTML('ovDonI', items, 'ر.س', 'ما فيه إيرادات هذا الشهر', true) })}
        </div>
      </div>`;
  },

  drawFin() {
    const f = this.fin, mo = f.monthly, hasExp = f.expenses != null;
    const labels = mo.map(m => fmtMonthKey(m.m).split(' ')[0]);
    const titles = mo.map(m => fmtMonthKey(m.m));
    const ds = (label, data, color) => ({ label, data, backgroundColor: color, borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: 'bottom', maxBarThickness: 26, borderColor: '#fff', borderWidth: { left: 1, right: 1 } });
    drawChart('ovFin', $('#cvFin'), {
      type: 'bar',
      data: { labels, datasets: [ds('الإيرادات', mo.map(m => nz(m.revenue)), VIZ[0]), ...(hasExp ? [ds('المصروفات', mo.map(m => nz(m.expenses)), VIZ[1])] : [])] },
      options: baseChartOptions({ titles, suffix: ' ر.س' }),
    });
    this.drawDonut('ovDonI', this.iItems, ' ر.س');
  },

  /* ---------- الشبكة ---------- */
  donutHTML(id, items, unit = 'طلب', empty = 'ما فيه بيانات في هذي الفترة', stacked = false) {
    if (!items.length) return `<p class="rank-empty">${esc(empty)}</p>`;
    const total = items.reduce((t, x) => t + nz(x.n), 0);
    return `<div class="donut${stacked ? ' v' : ''}">
      <div class="donut-box"><canvas id="${id}" role="img" aria-label="${esc(items.map(x => `${x.name}: ${x.n}`).join('، '))}"></canvas>
        <div class="donut-center"><b>${fmtNum(total)}</b><span>${esc(unit)}</span></div></div>
      <ul class="donut-legend">${items.map(x => `
        <li${canGo(x.go) ? ` class="r-go" tabindex="0" role="link"${goAttr(x.go)}` : ''}><i style="background:${x.color}"></i><span class="dl-name">${esc(x.name)}</span>
          <b>${fmtNum(x.n)}</b><small>${pct(nz(x.n), total)}</small></li>`).join('')}</ul></div>`;
  },
  drawDonut(id, items, suffix = '') {
    const cv = $('#' + id);
    if (!cv || !items?.length) return;
    drawChart(id, cv, {
      type: 'doughnut',
      data: { labels: items.map(x => x.name), datasets: [{ data: items.map(x => nz(x.n)), backgroundColor: items.map(x => x.color), borderColor: '#fff', borderWidth: 2, hoverOffset: 4, borderRadius: 4 }] },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: '70%',
        plugins: { legend: { display: false }, tooltip: { rtl: true, textDirection: 'rtl', backgroundColor: '#0f1f3d', padding: 10, cornerRadius: 10, callbacks: { label: c => ` ${c.label}: ${fmtNum(c.parsed)}${suffix}` } } },
        onClick: (ev, els) => { const it = els[0] && items[els[0].index]; if (it?.go) goTo(it.go); },
        onHover: (ev, els) => { ev.native.target.style.cursor = els[0] && items[els[0].index]?.go ? 'pointer' : ''; },
      },
    });
  },

  networkHTML(period) {
    const d = this.data, f = d.facilities;
    this.lItems = foldTop(d.by_laundry.map(x => ({ name: x.name, n: x.n, go: this.ORD({ lname: x.name }) })));
    this.tItems = foldTop(f.by_type.map(t => ({ name: FACILITY_TYPES[t.type] || t.type, n: t.n, go: { page: 'facilities' } })));
    return `
      <div class="a-row r-2">
        ${cardHTML({ title: 'توزيع الطلبات على المغاسل', ic: 'washer', sub: period, go: { page: 'laundries' }, body: this.donutHTML('ovDonL', this.lItems) })}
        ${cardHTML({ title: 'المنشآت حسب النوع', ic: 'building', sub: `${fmtNum(f.total)} منشأة · ${fmtNum(f.branches)} فرع`, go: { page: 'facilities' }, body: this.donutHTML('ovDonT', this.tItems, 'منشأة', 'ما فيه منشآت مسجلة بعد') })}
      </div>
      <div class="a-row r-2">
        ${cardHTML({ title: 'أكثر المنشآت طلبًا', ic: 'building', sub: period, go: { page: 'facilities' }, body: rank(d.by_facility.map(x => ({ name: x.name, n: x.n, go: this.ORD({ q: x.name }) })), { emptyText: 'ما فيه طلبات في هذي الفترة' }) })}
        ${cardHTML({ title: 'أكثر الأحياء طلبًا', ic: 'pin', sub: period, go: { page: 'zones' }, body: rank(d.by_district.map(x => ({ name: x.name, n: x.n, cls: x.name === 'غير محدد' ? 'muted' : '', go: x.name === 'غير محدد' ? null : { page: 'zones', f: { district: String(x.name).replace(/^حي\s+/, '').trim(), q: '' } } })), { emptyText: 'ما فيه طلبات في هذي الفترة' }) })}
      </div>`;
  },

  /* ---------- المناديب ---------- */
  driversHTML() {
    const v = this.drv, k = v.kpis;
    const latePct = k.steps ? Math.round((k.late / k.steps) * 100) : null;
    const act = v.drivers.filter(x => nz(x.pickups) + nz(x.deliveries) > 0);
    const watch = v.drivers.filter(x => nz(x.steps) > 0 && nz(x.late) > 0).sort((a, b) => b.late_pct - a.late_pct).slice(0, 4);
    const REP = { page: 'reports', p: { tab: 'drivers' } };
    return `
      <div class="a-row r-21">
        ${cardHTML({ title: 'مشاوير المناديب', ic: 'truck', sub: 'استلام من المنشآت وتوصيل لها', go: REP,
          body: act.length ? `<div class="chart-box" style="height:${Math.max(160, act.slice(0, 8).length * 42 + 60)}px"><canvas id="cvDrv" role="img" aria-label="مشاوير كل مندوب"></canvas></div>`
            : emptyHTML('truck', 'ما فيه مشاوير هذا الشهر', 'تظهر هنا أول ما يشتغل المناديب') })}
        ${cardHTML({ title: 'سرعة المناديب', ic: 'timer', go: REP, body: `
          <div class="ov-mini">
            <div><span>متوسط وقت القبول</span><b class="${k.accept_avg != null && k.accept_avg > v.accept_min ? 'due-late' : ''}">${esc(fmtMin(k.accept_avg))}</b></div>
            <div><span>الوصول للمنشأة</span><b class="${k.to_facility_avg != null && k.to_facility_avg > v.trip_min ? 'due-late' : ''}">${esc(fmtMin(k.to_facility_avg))}</b></div>
            <div><span>نسبة التأخير</span><b class="${latePct ? 'due-late' : ''}">${latePct == null ? '—' : `${latePct}%`}</b></div>
            <div><span>المشاوير</span><b>${fmtNum(k.trips)}</b></div>
          </div>
          <h4 class="ov-h4">يحتاجون متابعة</h4>
          ${watch.length ? `<ul class="watch">${watch.map(x => `<li><span>${esc(x.name)}<small>${esc(x.laundry || '')}</small></span><span class="badge ${x.late_pct >= 30 ? 'bad' : 'wait'}">${x.late_pct}% تأخير</span></li>`).join('')}</ul>`
            : `<p class="ov-ok">${icon('checkCircle')}ما فيه مندوب متأخر هذا الشهر</p>`}` })}
      </div>`;
  },
  drawDrivers() {
    const cv = $('#cvDrv');
    if (!cv) return;
    const act = this.drv.drivers.filter(x => nz(x.pickups) + nz(x.deliveries) > 0).slice(0, 8);
    const ds = (label, data, color, end) => ({ label, data, backgroundColor: color, stack: 's', maxBarThickness: 20, borderColor: '#fff', borderWidth: end ? 0 : { left: 2 }, borderSkipped: false, borderRadius: end ? { topLeft: 4, bottomLeft: 4 } : 0 });
    const opts = baseChartOptions({ suffix: ' مشوار' });
    opts.indexAxis = 'y';
    opts.interaction = { mode: 'index', intersect: false, axis: 'y' };
    opts.scales = {
      x: { stacked: true, reverse: true, beginAtZero: true, grid: { color: '#e8eef8' }, border: { display: false }, ticks: { precision: 0, maxTicksLimit: 6 } },
      y: { stacked: true, position: 'right', grid: { display: false }, border: { color: '#c3c2b7' } },
    };
    drawChart('ovDrv', cv, {
      type: 'bar',
      data: { labels: act.map(x => x.name), datasets: [ds('استلام', act.map(x => nz(x.pickups)), VIZ[0], false), ds('توصيل', act.map(x => nz(x.deliveries)), VIZ[2], true)] },
      options: opts,
    });
  },

  drawLeads() {
    const ld = this.data.leads.daily;
    drawChart('leadsDay', $('#cvLeads'), {
      type: 'bar',
      data: { labels: ld.map(x => fmtDay(x.d)), datasets: [{ label: 'منشآت مسجلة', data: ld.map(x => x.leads), backgroundColor: VIZ[0], borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: 'bottom', maxBarThickness: 18 }] },
      options: { ...baseChartOptions({ legend: false, titles: ld.map(x => `${WEEKDAYS[dayDate(x.d).getDay()]} ${fmtDay(x.d)}`) }), onClick: (ev, els) => { if (els[0]) goTo({ page: 'leads', f: { q: '', status: '', type: '', by: '', byName: '', draft: false, day: ld[els[0].index].d } }); }, onHover: (ev, els) => { ev.native.target.style.cursor = els.length ? 'pointer' : ''; } },
    });
  },

  heatHTML(peak) {
    const m = Array.from({ length: 7 }, () => Array(24).fill(0));
    let max = 0;
    for (const p of peak) { m[p.dow][p.hour] = p.n; max = Math.max(max, p.n); }
    if (!max) return '<p class="rank-empty">ما فيه طلبات في هذي الفترة</p>';
    const lvl = n => (n ? Math.min(5, Math.max(1, Math.ceil((n / max) * 5))) : 0);
    const hrs = Array.from({ length: 24 }, (_, h) => `<span class="h-hr${h % 3 === 0 ? ' show' : ''}">${h}</span>`).join('');
    const rows = m.map((r, dow) => `<span class="h-row-label">${WEEKDAYS[dow]}</span>${r.map((n, h) =>
      `<span class="cell l${lvl(n)}" title="${WEEKDAYS[dow]} ${h}:00 — ${n} طلب" aria-label="${WEEKDAYS[dow]} الساعة ${h}: ${n} طلب"></span>`).join('')}`).join('');
    return `<div class="heat" role="img" aria-label="خريطة حرارية لأوقات الطلبات">
        <span></span>${hrs}${rows}</div>
      <div class="heat-legend">أقل <i style="background:var(--heat-1)"></i><i style="background:var(--heat-2)"></i><i style="background:var(--heat-3)"></i><i style="background:var(--heat-4)"></i><i style="background:var(--heat-5)"></i> أكثر · الساعات بتوقيت 24</div>`;
  },

  leadsHTML(L, period) {
    const total = nz(L.total);
    const funnel = LEAD_FLOW.map((s, i) => {
      const n = nz(L.by_status[s]);
      return `<div class="f-row r-go" tabindex="0" role="link" title="${LEAD_STATUS[s][0]}: ${n}"${goAttr({ page: 'leads', f: { q: '', status: 'yes', type: '', by: '', byName: '', draft: false, day: '' } })}><span>${LEAD_STATUS[s][0]}</span>
        <span class="f-bar"><i class="f${i + 1}" style="width:${total ? Math.max(1.5, (n / total) * 100) : 0}%"></i></span>
        <span class="f-val">${n}<small>${pct(n, total)}</small></span></div>`;
    }).join('') + (nz(L.by_status.rejected) ? `<div class="f-row r-go" tabindex="0" role="link"${goAttr({ page: 'leads', f: { q: '', status: 'no', type: '', by: '', byName: '', draft: false, day: '' } })}><span>${LEAD_STATUS.rejected[0]}</span>
        <span class="f-bar"><i class="f-rej" style="width:${(nz(L.by_status.rejected) / total) * 100}%"></i></span>
        <span class="f-val">${L.by_status.rejected}<small>${pct(nz(L.by_status.rejected), total)}</small></span></div>` : '');
    const maxLeads = Math.max(1, ...L.by_researcher.map(r => nz(r.leads)));
    const researchers = L.by_researcher.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th>الباحث</th><th>المنشآت المسجلة</th><th>الزيارات (${period})</th><th>تم تسجيلها</th><th>التحويل</th></tr></thead>
      <tbody>${L.by_researcher.map(r => `<tr class="r-go" tabindex="0" role="link"${goAttr({ page: 'leads', f: { q: '', status: '', type: '', by: '', byName: r.name, draft: false, day: '' } })}><td class="cell-name">${esc(r.name)}</td>
        <td class="num">${r.leads}<span class="mini-bar"><i style="width:${(nz(r.leads) / maxLeads) * 100}%"></i></span></td>
        <td class="num">${r.visits}</td><td class="num">${r.signed}</td><td class="num">${pct(nz(r.signed), nz(r.leads))}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="rank-empty">ما فيه باحثين ميدانيين بعد</p>';
    return `
      <div class="a-row">
        <div class="kpi-grid">
          ${kpi({ ic: 'target', label: 'المنشآت المسجلة', value: fmtNum(L.total), go: { page: 'leads', f: { q: '', status: '', type: '', by: '', byName: '', day: '', draft: false } }, foot: `${fmtNum(L.new_in_period)} جديدة (${period})`, tone: ['#e0f2fe', '#0369a1'] })}
          ${kpi({ ic: 'pin', label: `الزيارات (${period})`, value: fmtNum(L.visits_in_period), go: { page: 'leads', f: { q: '', status: '', type: '', by: '', byName: '', day: '', draft: false } }, foot: 'زيارات ميدانية مسجلة', tone: ['#e0f2fe', '#0369a1'] })}
          ${kpi({ ic: 'x', label: 'غير مهتمة', value: fmtNum(nz(L.by_status.rejected)), foot: `${pct(nz(L.by_status.rejected), total)} من المسجلة`, go: { page: 'leads', f: { q: '', status: 'no', type: '', by: '', byName: '', day: '', draft: false } } })}
          ${kpi({ ic: 'checkCircle', label: 'تم تسجيلها في لاندريا', value: fmtNum(nz(L.by_status.signed)), go: { page: 'leads', f: { q: '', status: '', type: '', by: '', byName: '', day: '', draft: false } }, foot: `تحويل ${pct(nz(L.by_status.signed), total)} من المرصودة`, tone: ['#e6f6e6', '#1d7a3a'] })}
        </div>
      </div>
      <div class="a-row r-2">
        ${cardHTML({ title: 'الزيارات الميدانية', ic: 'target', go: { page: 'leads', f: { q: '', status: '', type: '', by: '', byName: '', draft: false, day: '' } }, body: `<div class="funnel">${funnel}</div>` })}
        ${cardHTML({ title: 'الزيارات اليومية', ic: 'chart', sub: `${period} · اضغط على أي يوم`, go: { page: 'leads', f: { q: '', status: '', type: '', by: '', byName: '', draft: false, day: '' } }, body: `<div class="chart-box sm"><canvas id="cvLeads" role="img" aria-label="المغاسل المرصودة يوميًا"></canvas></div>` })}
      </div>
      <div class="a-row">
        ${cardHTML({ title: 'أداء الباحثين الميدانيين', ic: 'users', sub: 'اضغط على أي باحث لمنشآته', go: { page: 'leads', f: { q: '', status: '', type: '', by: '', byName: '', draft: false, day: '' } }, body: researchers })}
      </div>`;
  },
};
