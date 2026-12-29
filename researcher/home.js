'use strict';
/* =====================================================
   الرئيسية — لوحة المنصة (تصميم بطاقات «بنتو»)
   - المؤشرات: الإيرادات، الأرباح، الطلبات، قيد التنفيذ، المتأخر (مع نسبة التغيّر)
   - الطلبات: منحنى الطلبات يوميًا، تقويم الشهر، أيام الأسبوع
   - التشغيل: مسار الطلبات الحين، جودة الخدمة، أنواع المنشآت، أوقات الذروة، أكثر المنشآت
   - المالية والمناديب والزيارات الميدانية (حسب الصلاحيات)
   كل الأرقام تتحسب في قاعدة البيانات
   ===================================================== */

// ألوان الفئات بترتيب ثابت (مفحوصة لعمى الألوان): أزرق لندريا، برتقالي، أخضر — والرمادي لـ«أخرى».
// من متغيرات CSS (dashboard.css) وتنقرا وقت الرسم عشان الوضع الداكن
const VIZ = () => ['--viz-a', '--viz-b', '--viz-c'].map(themeVar);
const VIZ_OTHER = () => themeVar('--viz-other');
const PIPE = ['requested', 'to_hotel', 'to_laundry', 'washing', 'ready', 'return_assigned', 'out'];
const PIPE_IC = { requested: 'hourglass', to_hotel: 'truck', to_laundry: 'truck', washing: 'washer', ready: 'checkCircle', return_assigned: 'user', out: 'truck' };
const CAL_DAYS = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];
const ORDERS_F = (extra = {}) => ({ page: 'orders', f: { q: '', laundry: '', lname: '', day: '', urgent: false, limit: 50, status: 'valid', days: 0, ...extra } });
const LEADS_F = (extra = {}) => ({ page: 'leads', f: { q: '', status: '', type: '', by: '', byName: '', draft: false, day: '', ...extra } });
const initials = s => String(s || '؟').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('');

// أول 3 بأسمائهم والباقي «أخرى» (اللون يتبع الاسم، مو الترتيب)
function foldTop(items, max = 3) {
  const s = [...items].filter(x => nz(x.n) > 0).sort((a, b) => nz(b.n) - nz(a.n));
  if (s.length <= max) return s.map((x, i) => ({ ...x, color: VIZ()[i] || VIZ_OTHER() }));
  const rest = s.slice(max - 1);
  return [...s.slice(0, max - 1).map((x, i) => ({ ...x, color: VIZ()[i] || VIZ_OTHER() })),
    { name: `أخرى (${rest.length})`, n: rest.reduce((t, x) => t + nz(x.n), 0), color: VIZ_OTHER() }];
}

// شارة التغيّر: ↗ 12% خضراء، ↘ حمراء (inverse = الزيادة سيئة)
function deltaPill(cur, prev, inverse = false) {
  cur = nz(cur); prev = nz(prev);
  if (!prev) return cur ? '<span class="dp up">جديد</span>' : '';
  const d = Math.round(((cur - prev) / prev) * 1000) / 10;
  if (!d) return '<span class="dp">0%</span>';
  const good = inverse ? d < 0 : d > 0;
  return `<span class="dp ${good ? 'up' : 'down'}">${icon(d > 0 ? 'trendUp' : 'trendDown')}<bdi dir="ltr">${Math.abs(d)}%</bdi></span>`;
}

// خط عمودي متقطع عند النقطة اللي عليها الماوس
const crosshair = {
  id: 'ovCross',
  afterDatasetsDraw(c) {
    const a = c.tooltip?.getActiveElements?.();
    if (!a?.length) return;
    const x = a[0].element.x, { top, bottom } = c.chartArea, g = c.ctx;
    g.save(); g.setLineDash([4, 4]); g.strokeStyle = themeVar('--viz-ref'); g.lineWidth = 1;
    g.beginPath(); g.moveTo(x, top); g.lineTo(x, bottom); g.stroke(); g.restore();
  },
};
// تعبئة متدرجة تحت المنحنى
const fadeFill = hex => ctx => {
  const { chart } = ctx, area = chart.chartArea;
  if (!area) return hex + '22';
  const gr = chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
  gr.addColorStop(0, hex + '40'); gr.addColorStop(1, hex + '00');
  return gr;
};
const smoothLine = (label, data, color, fill = true) => ({
  label, data, borderColor: color, backgroundColor: fill ? fadeFill(color) : color, fill, tension: .42, cubicInterpolationMode: 'monotone', borderWidth: 2.5,
  pointRadius: 0, pointHoverRadius: 6, pointHoverBackgroundColor: color, pointHoverBorderColor: themeVar('--surface'), pointHoverBorderWidth: 2,
});
function lineOptions({ titles = [], suffix = '', legend = true } = {}) {
  const o = baseChartOptions({ titles, suffix, legend });
  Object.assign(o.plugins.tooltip, { backgroundColor: themeVar('--night'), cornerRadius: 12, padding: { x: 12, y: 9 }, usePointStyle: true });
  o.scales.y.grid = { color: themeVar('--grid') };
  o.scales.x.border = { display: false };
  return o;
}

const card = ({ title, ic, sub, tools = '', body, cls = '', go }) => cardHTML({ title, ic, sub, tools, body, cls: `bx ${cls}`, go });

Pages.overview = {
  icon: 'chart',
  group: 'التشغيل',
  title: () => 'الرئيسية',
  sub: () => `${new Date().getHours() < 12 ? 'صباح الخير' : 'مساء الخير'}${me?.name ? `، ${me.name}` : ''} · هذي أرقام لندريا`,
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
      <div class="seg sm pill-seg" id="ovRange" role="group" aria-label="الفترة">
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

  ORD(extra = {}) { return ORDERS_F({ days: this.data.days, ...extra }); },

  draw() {
    const d = this.data, el = this.el;
    if (!d) return;
    const stamp = $('#ovStamp');
    if (stamp) stamp.innerHTML = `<i class="live-dot"></i>مباشر · ${esc(fmtTime(Date.parse(d.generated_at)))}`;
    const period = `آخر ${d.days} يوم`;

    el.innerHTML = `<div class="ov">
      ${this.kpisHTML()}
      <div class="bento b-hero">${this.trendHTML(period)}${this.calendarHTML()}${this.weekHTML(period)}</div>
      <div class="bento b-ops">${this.pipeHTML()}${this.qualityHTML(period)}${this.typesHTML()}</div>
      <div class="bento b-wide">
        ${card({ title: 'أوقات الذروة', ic: 'clock', sub: `متى تنطلب الطلبات خلال الأسبوع · ${period}`, go: this.ORD(), body: this.heatHTML(d.peak) })}
        ${this.placesHTML(period)}
      </div>
      ${this.fin ? `<h2 class="ov-sec">${icon('wallet')}المالية</h2>${this.finHTML()}` : ''}
      ${this.drv ? `<h2 class="ov-sec">${icon('truck')}المناديب <small>هذا الشهر</small></h2>${this.driversHTML()}` : ''}
      ${d.leads ? `<h2 class="ov-sec">${icon('target')}الزيارات الميدانية</h2>${this.leadsHTML(d.leads, period)}` : ''}
    </div>`;

    this.drawTrend();
    if (this.fin) this.drawFin();
    if (d.leads) this.drawLeads();

    $('#ovMetric')?.addEventListener('click', e => {
      const b = e.target.closest('[data-m]');
      if (!b) return;
      this.metric = b.dataset.m;
      $$('#ovMetric button').forEach(x => x.classList.toggle('active', x === b));
      this.drawTrend();
    });
  },

  /* ---------- المؤشرات ---------- */
  kpisHTML() {
    const S = this.sum, d = this.data;
    const cur = MONTH_AR[dayDate(S.month).getMonth()];
    const rev = nz(S.revenue), hasFin = S.expenses != null, net = rev - (hasFin ? nz(S.expenses) : 0);
    const tile = ({ ic, label, value, unit, pill, foot, go, tone = '' }) => `
      <a class="kt ${tone}" href="#${go.page}"${goAttr(go)}>
        <span class="kt-label">${icon(ic)}${esc(label)}</span>
        <span class="kt-row"><b>${value}${unit ? `<small>${esc(unit)}</small>` : ''}</b>${pill || ''}</span>
        <span class="kt-foot">${foot}</span></a>`;
    return `<div class="kt-grid">
      ${tile({ ic: 'wallet', label: 'الإيرادات', value: fmtNum(rev), unit: 'ر.س', pill: deltaPill(rev, S.revenue_prev), foot: nz(S.unpriced) ? `${fmtNum(S.unpriced)} طلب بانتظار التسعير` : `${cur} · مقارنة بالشهر اللي قبله`, go: { page: 'finance', p: { tab: 'ov' } } })}
      ${hasFin ? tile({ ic: 'trendUp', label: 'صافي الأرباح', value: `<bdi dir="ltr">${fmtNum(Math.round(net * 100) / 100)}</bdi>`, unit: 'ر.س', pill: rev > 0 ? `<span class="dp ${net < 0 ? 'down' : 'up'}"><bdi dir="ltr">${Math.round((net / rev) * 1000) / 10}%</bdi></span>` : '', foot: 'هامش الربح من الإيرادات', go: { page: 'finance', p: { tab: 'ov' } } })
        : tile({ ic: 'users', label: 'العملاء', value: fmtNum(S.customers), pill: nz(S.customers_new) ? `<span class="dp up">+${fmtNum(S.customers_new)}</span>` : '', foot: 'منشآت مسجلة في لندريا', go: { page: 'facilities' } })}
      ${tile({ ic: 'cart', label: 'طلبات الشهر', value: fmtNum(S.orders), pill: deltaPill(S.orders, S.orders_prev), foot: `${cur} · مقارنة بالشهر اللي قبله`, go: ORDERS_F({ days: 'month' }) })}
      ${tile({ ic: 'clock', label: 'قيد التنفيذ', value: fmtNum(S.in_progress), foot: `${fmtNum(d.laundries.active)} مغسلة نشطة · ${fmtNum(d.laundries.drivers)} مندوب`, go: ORDERS_F({ status: 'active' }) })}
      ${tile({ ic: 'alert', label: 'المتأخرة', value: fmtNum(S.late), pill: nz(S.late) ? '<span class="dp down">تحتاج متابعة</span>' : '<span class="dp up">ممتاز</span>', foot: 'طلبات عدّت وقتها', go: ORDERS_F({ status: 'late' }), tone: nz(S.late) ? 'warn' : '' })}
    </div>`;
  },

  /* ---------- الطلبات: المنحنى ---------- */
  trendHTML(period) {
    const d = this.data, o = d.orders, daily = d.daily;
    const best = daily.reduce((b, x) => (nz(x.orders) > nz(b?.orders) ? x : b), null);
    return card({
      title: 'الطلبات', ic: 'chart', cls: 'span-2', go: this.ORD(),
      tools: `<div class="seg sm pill-seg" id="ovMetric"><button type="button" data-m="orders" class="${this.metric === 'orders' ? 'active' : ''}">الطلبات</button><button type="button" data-m="pieces" class="${this.metric === 'pieces' ? 'active' : ''}">القطع</button></div>`,
      body: `<div class="big-row">
          <div><span class="big-l"><b class="big">${fmtNum(o.period)}</b>${deltaPill(o.period, o.prev)}</span><span class="big-sub">طلب · ${esc(period)}</span></div>
          <div><span class="big-l"><b class="big">${fmtNum(o.pieces_period)}</b>${deltaPill(o.pieces_period, o.pieces_prev)}</span><span class="big-sub">قطعة</span></div>
          <div class="hide-sm"><b class="big">${fmtNum(o.urgent_period)}</b><span class="big-sub">مستعجل</span></div>
          <div class="hide-sm"><b class="big">${best && nz(best.orders) ? fmtNum(best.orders) : '—'}</b><span class="big-sub">أعلى يوم${best && nz(best.orders) ? ` (${esc(fmtDay(best.d))})` : ''}</span></div>
        </div>
        <div class="chart-box"><canvas id="cvTrend" role="img" aria-label="الطلبات يوميًا ${esc(period)}"></canvas></div>`,
    });
  },
  drawTrend() {
    const daily = this.data.daily, pieces = this.metric === 'pieces';
    const titles = daily.map(x => `${WEEKDAYS[dayDate(x.d).getDay()]} ${fmtDay(x.d)}`);
    const datasets = pieces
      ? [smoothLine('القطع', daily.map(x => nz(x.pieces)), VIZ()[0])]
      : [smoothLine('كل الطلبات', daily.map(x => nz(x.orders)), VIZ()[0]), smoothLine('المستعجلة', daily.map(x => nz(x.urgent)), VIZ()[1], false)];
    const opts = lineOptions({ titles, suffix: pieces ? ' قطعة' : ' طلب', legend: !pieces });
    if (daily.length > 40) opts.scales.x.ticks.maxTicksLimit = 9;
    drawChart('trend', $('#cvTrend'), {
      type: 'line', data: { labels: daily.map(x => fmtDay(x.d)), datasets }, plugins: [crosshair],
      options: { ...opts, onClick: (ev, els) => { if (els[0]) goTo(this.ORD({ day: daily[els[0].index].d, days: 0 })); }, onHover: (ev, els) => { ev.native.target.style.cursor = els.length ? 'pointer' : ''; } },
    });
  },

  /* ---------- تقويم الشهر ---------- */
  calendarHTML() {
    const daily = this.data.daily;
    const byDay = new Map(daily.map(x => [String(x.d).slice(0, 10), x]));
    const m0 = dayDate(this.sum.month), y = m0.getFullYear(), m = m0.getMonth();
    const days = new Date(y, m + 1, 0).getDate(), lead = new Date(y, m, 1).getDay();
    const t = new Date(), tKey = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    const max = Math.max(1, ...daily.map(x => nz(x.orders)));
    let cells = Array.from({ length: lead }, () => '<span class="cd pad"></span>').join(''), monthOrders = 0, active = 0;
    for (let i = 1; i <= days; i++) {
      const key = `${y}-${String(m + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
      const x = byDay.get(key), n = nz(x?.orders);
      monthOrders += n; if (n) active++;
      const lv = n ? Math.min(4, Math.ceil((n / max) * 4)) : 0;
      cells += n
        ? `<a class="cd l${lv}${key === tKey ? ' today' : ''}" href="#orders"${goAttr(ORDERS_F({ day: key }))} title="${i} ${MONTH_AR[m]}: ${n} طلب${x.urgent ? ` (${x.urgent} مستعجل)` : ''}">${i}${x.urgent ? '<i></i>' : ''}</a>`
        : `<span class="cd${key > tKey ? ' fut' : ''}${key === tKey ? ' today' : ''}">${i}</span>`;
    }
    return card({
      title: `${MONTH_AR[m]} ${y}`, ic: 'calendar', go: ORDERS_F({ days: 'month' }),
      body: `<div class="cal">${CAL_DAYS.map(w => `<span class="cw">${w}</span>`).join('')}${cells}</div>
        <div class="cal-foot"><div><b class="big">${fmtNum(monthOrders)}</b><span class="big-sub">طلب هذا الشهر · ${fmtNum(active)} يوم فيه طلبات</span></div>
          <span class="cal-key">أقل<i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i>أكثر</span></div>`,
    });
  },

  /* ---------- أيام الأسبوع ---------- */
  weekHTML(period) {
    const d = this.data, by = Array(7).fill(0);
    for (const p of d.peak) by[p.dow] += nz(p.n);
    const total = by.reduce((a, b) => a + b, 0), max = Math.max(1, ...by), top = by.indexOf(Math.max(...by));
    const cols = by.map((n, i) => `
      <div class="wk${total && i === top ? ' top' : ''}" title="${WEEKDAYS[i]}: ${n} طلب">
        <span class="wk-track"><i style="height:${n ? Math.max(10, (n / max) * 100) : 0}%"></i>${n ? `<em style="bottom:calc(${Math.max(10, (n / max) * 100)}% + 4px)">${n}</em>` : ''}</span>
        <span class="wk-day">${WEEKDAYS_SHORT[i]}</span></div>`).join('');
    return card({
      title: 'أيام الأسبوع', ic: 'chart', sub: period, go: this.ORD(),
      body: `<div class="wk-head"><div><b class="big">${total ? WEEKDAYS[top] : '—'}</b><span class="big-sub">أكثر يوم طلبات</span></div>
          <div class="chips"><span class="chip-stat c1">${icon('cart')}${fmtNum(d.orders.period)}<small>طلب</small></span><span class="chip-stat c2">${icon('bolt')}${fmtNum(d.orders.urgent_period)}<small>مستعجل</small></span></div></div>
        ${total ? `<div class="wk-cols">${cols}</div>` : '<p class="rank-empty">ما فيه طلبات في هذي الفترة</p>'}`,
    });
  },

  /* ---------- مسار الطلبات ---------- */
  pipeHTML() {
    const st = this.data.status, pmax = Math.max(1, ...PIPE.map(s => nz(st[s])));
    const live = PIPE.reduce((t, s) => t + nz(st[s]), 0);
    const rows = PIPE.map(s => `
      <li class="r-go${nz(st[s]) ? '' : ' zero'}" tabindex="0" role="link"${goAttr(ORDERS_F({ status: s }))} title="${esc(ORDER_STATUS[s][0])}: ${nz(st[s])}">
        <span class="p-dot">${icon(PIPE_IC[s])}</span><span class="p-name">${esc(ORDER_STATUS[s][0])}</span>
        <span class="p-bar"><i style="width:${(nz(st[s]) / pmax) * 100}%"></i></span><b class="p-n">${fmtNum(nz(st[s]))}</b></li>`).join('');
    return card({
      title: 'مسار الطلبات الحين', ic: 'layers', sub: `${fmtNum(live)} طلب شغّال`, go: ORDERS_F({ status: 'active' }),
      body: `<ol class="pipe">${rows}</ol>
        <div class="pipe-foot">
          <a href="#orders" class="pf done"${goAttr(ORDERS_F({ status: 'delivered' }))}>${icon('check')}مكتمل <b>${fmtNum(nz(st.delivered))}</b></a>
          <a href="#orders" class="pf off"${goAttr(ORDERS_F({ status: 'cancelled' }))}>${icon('x')}ملغي <b>${fmtNum(nz(st.cancelled))}</b></a></div>`,
    });
  },

  /* ---------- جودة الخدمة: مؤشر نصف دائري من شرائح ---------- */
  qualityHTML(period) {
    const o = this.data.orders;
    const all = nz(o.period) + nz(o.cancelled_period);
    const ok = all ? Math.round((nz(o.period) / all) * 100) : null;
    const N = 26, on = ok == null ? 0 : Math.round((ok / 100) * N);
    const cx = 100, cy = 98, pt = (a, r) => [(cx + r * Math.cos(a)).toFixed(1), (cy - r * Math.sin(a)).toFixed(1)];
    const seg = Array.from({ length: N }, (_, i) => {
      const a = Math.PI - (i + .5) * (Math.PI / N), [x1, y1] = pt(a, 64), [x2, y2] = pt(a, 90);
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${i < on ? 'on' : ''}"/>`;
    }).join('');
    const urgP = nz(o.period) ? Math.round((nz(o.urgent_period) / nz(o.period)) * 100) : null;
    const prcP = nz(o.period) ? Math.round((nz(o.priced_period) / nz(o.period)) * 100) : null;
    return card({
      title: 'جودة الخدمة', ic: 'gauge', sub: period,
      body: `<div class="gauge"><svg viewBox="0 0 200 104" aria-hidden="true">${seg}</svg>
          <div class="gauge-val"><b>${ok == null ? '—' : `${ok}%`}</b><span>طلبات بدون إلغاء</span></div></div>
        <div class="q-grid">
          <div><span>متوسط مدة الطلب</span><b>${esc(fmtHours(o.avg_hours))}</b></div>
          <div><span>المستعجل</span><b>${urgP == null ? '—' : `${urgP}%`}</b></div>
          <div><span>طلبات مسعّرة</span><b>${prcP == null ? '—' : `${prcP}%`}</b></div>
          <div><span>ملغية</span><b>${fmtNum(o.cancelled_period)}</b></div>
        </div>`,
    });
  },

  /* ---------- أنواع المنشآت: فقاعات ---------- */
  typesHTML() {
    const f = this.data.facilities;
    const items = foldTop(f.by_type.map(t => ({ name: FACILITY_TYPES[t.type] || t.type, n: t.n })), 4);
    const total = items.reduce((t, x) => t + nz(x.n), 0), max = Math.max(1, ...items.map(x => nz(x.n)));
    const spots = [[36, 58], [76, 30], [74, 78], [52, 14]];   // مكان كل فقاعة (٪ من العرض والارتفاع)
    const bubbles = items.map((x, i) => {
      const size = Math.round(52 + 96 * Math.sqrt(nz(x.n) / max));
      const [l, t] = spots[i];
      return `<div class="bub" style="--s:${size}px;left:${l}%;top:${t}%;background:${x.color}" title="${esc(x.name)}: ${x.n}">
        <b>${pct(nz(x.n), total)}</b>${size > 80 ? `<span>${esc(x.name)}</span>` : ''}</div>`;
    }).join('');
    return card({
      title: 'المنشآت حسب النوع', ic: 'building', sub: `${fmtNum(f.total)} منشأة · ${fmtNum(f.branches)} فرع`, go: { page: 'facilities' },
      body: items.length ? `<div class="bubbles">${bubbles}</div>
          <ul class="legend-row">${items.map(x => `<li><i style="background:${x.color}"></i>${esc(x.name)} <b>${fmtNum(x.n)}</b></li>`).join('')}</ul>`
        : '<p class="rank-empty">ما فيه منشآت مسجلة بعد</p>',
    });
  },

  /* ---------- المنشآت والمغاسل والأحياء ---------- */
  placesHTML(period) {
    const d = this.data;
    const total = d.by_facility.reduce((t, x) => t + nz(x.n), 0);
    const facs = d.by_facility.slice(0, 4).map((x, i) => `
      <li class="r-go" tabindex="0" role="link"${goAttr(this.ORD({ q: x.name }))}>
        <span class="av a${i % 3}">${esc(initials(x.name))}</span>
        <span class="lr-name">${esc(x.name)}<small>${fmtNum(x.pieces)} قطعة · ${pct(nz(x.n), total)} من الطلبات</small></span>
        <b class="val-pill">${fmtNum(x.n)}</b></li>`).join('');
    const mini = (list, ic, goOf) => {
      const mx = Math.max(1, ...list.map(x => nz(x.n)));
      return list.slice(0, 4).map(x => { const go = goOf(x); return `
        <li${go ? ` class="r-go" tabindex="0" role="link"${goAttr(go)}` : ''}><span class="lr-ic">${icon(ic)}</span>
          <span class="lr-name">${esc(x.name)}<span class="lr-bar"><i style="width:${(nz(x.n) / mx) * 100}%"></i></span></span><b>${fmtNum(x.n)}</b></li>`; }).join('');
    };
    const ls = mini(d.by_laundry, 'washer', x => this.ORD({ lname: x.name }));
    const ds = mini(d.by_district, 'pin', x => (x.name === 'غير محدد' ? null : { page: 'zones', f: { district: String(x.name).replace(/^حي\s+/, '').trim(), q: '' } }));
    return card({
      title: 'أكثر المنشآت طلبًا', ic: 'building', sub: period, go: { page: 'facilities' },
      body: `${facs ? `<ul class="lr">${facs}</ul>` : '<p class="rank-empty">ما فيه طلبات في هذي الفترة</p>'}
        <div class="lr-split">
          <div><h4>المغاسل</h4>${ls ? `<ul class="lr sm">${ls}</ul>` : '<p class="muted-note">—</p>'}</div>
          <div><h4>الأحياء</h4>${ds ? `<ul class="lr sm">${ds}</ul>` : '<p class="muted-note">—</p>'}</div>
        </div>`,
    });
  },

  /* ---------- المالية ---------- */
  finHTML() {
    const f = this.fin, hasExp = f.expenses != null, un = f.unpaid || {};
    const mo = f.monthly, totRev = mo.reduce((t, m) => t + nz(m.revenue), 0), totExp = mo.reduce((t, m) => t + nz(m.expenses), 0);
    const last = mo[mo.length - 1] || {}, prev = mo[mo.length - 2] || {};
    const items = foldTop((f.by_item || []).map(x => ({ name: x.name, n: Math.round(nz(x.amount)) })));
    const itTotal = items.reduce((t, x) => t + nz(x.n), 0);
    const goals = [
      ['c1', 'غير مدفوعة', fmtNum(un.amount), `ر.س · ${fmtNum(un.n)} فاتورة${nz(un.overdue) ? ` · ${fmtNum(un.overdue)} متأخرة` : ''}`, { page: 'finance', p: { tab: 'inv' } }],
      ['c2', 'بانتظار التسعير', fmtNum(f.awaiting_pricing), 'طلب', { page: 'prices' }],
      ['c3', 'التحصيل', fmtNum(f.paid_in_period), 'ر.س هذا الشهر', { page: 'finance', p: { tab: 'inv' } }],
    ];
    return `<div class="bento b-fin">
      ${card({ title: 'الإيرادات والمصروفات', ic: 'chart', sub: 'آخر 6 شهور', cls: 'span-2', go: { page: 'finance', p: { tab: 'ov' } },
        body: `<div class="big-row">
            <div><span class="big-l"><b class="big">${fmtNum(totRev)}<small>ر.س</small></b>${deltaPill(last.revenue, prev.revenue)}</span><span class="big-sub">الإيرادات</span></div>
            ${hasExp ? `<div><b class="big">${fmtNum(totExp)}<small>ر.س</small></b><span class="big-sub">المصروفات</span></div>
            <div><b class="big${totRev - totExp < 0 ? ' neg' : ''}"><bdi dir="ltr">${fmtNum(Math.round((totRev - totExp) * 100) / 100)}</bdi><small>ر.س</small></b><span class="big-sub">الصافي</span></div>` : ''}
          </div>
          <div class="chart-box"><canvas id="cvFin" role="img" aria-label="الإيرادات والمصروفات شهريًا"></canvas></div>` })}
      <div class="bx-stack">
        ${card({ title: 'يحتاج متابعة', ic: 'bell', body: `<div class="goals">${goals.map(([c, t, v, s, go]) => `
          <a class="goal ${c}" href="#${go.page}"${goAttr(go)}><span>${esc(t)}</span><b>${v}</b><small>${esc(s)}</small></a>`).join('')}</div>` })}
        ${card({ title: 'الإيراد حسب الصنف', ic: 'shirt', sub: 'هذا الشهر', body: items.length ? `
          <div class="stackbar">${items.map(x => `<i style="flex:${nz(x.n)};background:${x.color}" title="${esc(x.name)}: ${fmtNum(x.n)} ر.س"></i>`).join('')}</div>
          <ul class="legend-row stack">${items.map(x => `<li><i style="background:${x.color}"></i>${esc(x.name)} <b>${fmtNum(x.n)}</b><small>${pct(nz(x.n), itTotal)}</small></li>`).join('')}</ul>`
          : '<p class="rank-empty">ما فيه إيرادات هذا الشهر</p>' })}
      </div></div>`;
  },
  drawFin() {
    const f = this.fin, mo = f.monthly, hasExp = f.expenses != null;
    drawChart('ovFin', $('#cvFin'), {
      type: 'line', plugins: [crosshair],
      data: { labels: mo.map(m => fmtMonthKey(m.m).split(' ')[0]), datasets: [smoothLine('الإيرادات', mo.map(m => nz(m.revenue)), VIZ()[0]), ...(hasExp ? [smoothLine('المصروفات', mo.map(m => nz(m.expenses)), VIZ()[1], false)] : [])] },
      options: lineOptions({ titles: mo.map(m => fmtMonthKey(m.m)), suffix: ' ر.س' }),
    });
  },

  /* ---------- المناديب ---------- */
  driversHTML() {
    const v = this.drv, k = v.kpis;
    const latePct = k.steps ? Math.round((k.late / k.steps) * 100) : null;
    const act = v.drivers.filter(x => nz(x.pickups) + nz(x.deliveries) > 0);
    const mx = Math.max(1, ...act.map(x => nz(x.pickups) + nz(x.deliveries)));
    const REP = { page: 'reports', p: { tab: 'drivers' } };
    const rows = act.slice(0, 6).map((x, i) => `
      <li><span class="av a${i % 3}">${esc(initials(x.name))}</span>
        <span class="lr-name">${esc(x.name)}<small>${esc(x.laundry || '')} · ${fmtNum(x.pickups)} استلام · ${fmtNum(x.deliveries)} توصيل</small>
          <span class="lr-bar two"><i style="width:${(nz(x.pickups) / mx) * 100}%"></i><i class="c2" style="width:${(nz(x.deliveries) / mx) * 100}%"></i></span></span>
        <span class="lr-end"><b class="val-pill">${fmtNum(nz(x.pickups) + nz(x.deliveries))}</b>${x.late_pct == null ? '' : `<span class="badge ${x.late_pct >= 30 ? 'bad' : x.late_pct > 0 ? 'wait' : 'done'}">${x.late_pct}% تأخير</span>`}</span></li>`).join('');
    const stat = (label, val, bad) => `<div class="ds${bad ? ' bad' : ''}"><span>${esc(label)}</span><b>${val}</b></div>`;
    return `<div class="bento b-drv">
      ${card({ title: 'سرعة المناديب', ic: 'timer', go: REP, body: `<div class="ds-grid">
          ${stat('متوسط وقت القبول', esc(fmtMin(k.accept_avg)), k.accept_avg != null && k.accept_avg > v.accept_min)}
          ${stat('الوصول للمنشأة', esc(fmtMin(k.to_facility_avg)), k.to_facility_avg != null && k.to_facility_avg > v.trip_min)}
          ${stat('التوصيل للمنشأة', esc(fmtMin(k.to_deliver_avg)), k.to_deliver_avg != null && k.to_deliver_avg > v.trip_min)}
          ${stat('نسبة التأخير', latePct == null ? '—' : `${latePct}%`, !!latePct)}
        </div><p class="ds-note">المطلوب: القبول خلال ${v.accept_min} دقيقة، والمشوار خلال ${v.trip_min} دقيقة</p>` })}
      ${card({ title: 'ترتيب المناديب', ic: 'truck', sub: `${fmtNum(k.trips)} مشوار هذا الشهر`, cls: 'span-2', go: REP,
        body: rows ? `<p class="lr-key"><i class="c1"></i>استلام <i class="c2"></i>توصيل</p><ul class="lr">${rows}</ul>` : emptyHTML('truck', 'ما فيه مشاوير هذا الشهر', 'تظهر هنا أول ما يشتغل المناديب') })}
    </div>`;
  },

  /* ---------- الزيارات الميدانية ---------- */
  leadsHTML(L, period) {
    const total = nz(L.total), bs = {};
    for (const [s, n] of Object.entries(L.by_status || {})) bs[leadSt(s)] = (bs[leadSt(s)] || 0) + nz(n);
    const conv = nz(L.converted ?? (L.by_status || {}).signed);
    const steps = [
      ['كل المنشآت', total, LEADS_F(), 'base'],
      [LEAD_STATUS.interested[0], nz(bs.interested), LEADS_F({ status: 'interested' }), 'c1'],
      [LEAD_STATUS.follow_up[0], nz(bs.follow_up), LEADS_F({ status: 'follow_up' }), 'c2'],
      [LEAD_STATUS.rejected[0], nz(bs.rejected), LEADS_F({ status: 'rejected' }), 'c0'],
      ['صارت عملاء', conv, LEADS_F(), 'c3'],
    ];
    const funnel = steps.map(([t, n, go, c]) => `
      <a class="fn ${c}" href="#leads"${goAttr(go)} title="${esc(t)}: ${n}">
        <span class="fn-val"><b>${fmtNum(n)}</b><small>${pct(n, total)}</small></span>
        <span class="fn-col"><i style="height:${total && n ? Math.max(4, (n / total) * 100) : 0}%"></i></span>
        <span class="fn-name">${esc(t)}</span></a>`).join('');
    const maxLeads = Math.max(1, ...L.by_researcher.map(r => nz(r.leads)));
    const researchers = L.by_researcher.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th>الباحث</th><th>المنشآت المسجلة</th><th>الزيارات (${period})</th><th>صارت عملاء</th><th>التحويل</th></tr></thead>
      <tbody>${L.by_researcher.map(r => `<tr class="r-go" tabindex="0" role="link"${goAttr(LEADS_F({ byName: r.name }))}><td class="cell-name">${esc(r.name)}</td>
        <td class="num">${r.leads}<span class="mini-bar"><i style="width:${(nz(r.leads) / maxLeads) * 100}%"></i></span></td>
        <td class="num">${r.visits}</td><td class="num">${r.signed}</td><td class="num">${pct(nz(r.signed), nz(r.leads))}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="rank-empty">ما فيه باحثين ميدانيين بعد</p>';
    return `<div class="bento b-leads">
      ${card({ title: 'حالات المنشآت', ic: 'target', sub: `${fmtNum(L.new_in_period)} جديدة · ${fmtNum(L.visits_in_period)} زيارة (${period})`, cls: 'span-2', go: LEADS_F(), body: `<div class="funnel-v">${funnel}</div>` })}
      ${card({ title: 'التسجيل يوميًا', ic: 'chart', sub: period, go: LEADS_F(), body: `<div class="chart-box sm"><canvas id="cvLeads" role="img" aria-label="المنشآت المسجلة يوميًا"></canvas></div>` })}
    </div>
    <div class="bento b-one">${card({ title: 'أداء الباحثين الميدانيين', ic: 'users', sub: 'اضغطوا على أي باحث عشان تشوفون منشآته', go: LEADS_F(), body: researchers })}</div>`;
  },
  drawLeads() {
    const ld = this.data.leads.daily;
    const opts = lineOptions({ legend: false, titles: ld.map(x => `${WEEKDAYS[dayDate(x.d).getDay()]} ${fmtDay(x.d)}`), suffix: ' منشأة' });
    drawChart('leadsDay', $('#cvLeads'), {
      type: 'bar',
      data: { labels: ld.map(x => fmtDay(x.d)), datasets: [{ label: 'منشآت مسجلة', data: ld.map(x => x.leads), backgroundColor: VIZ()[0], hoverBackgroundColor: themeVar('--blue-900'), borderRadius: 6, borderSkipped: false, maxBarThickness: 14 }] },
      options: { ...opts, onClick: (ev, els) => { if (els[0]) goTo(LEADS_F({ day: ld[els[0].index].d })); }, onHover: (ev, els) => { ev.native.target.style.cursor = els.length ? 'pointer' : ''; } },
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
};
