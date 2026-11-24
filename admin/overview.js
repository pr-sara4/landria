'use strict';
/* =====================================================
   نظرة عامة — كل الأرقام تتحسب في قاعدة البيانات (staff_overview)
   ===================================================== */

Pages.overview = {
  icon: 'chart',
  group: 'التشغيل',
  title: () => 'نظرة عامة',
  sub: () => 'أرقام المنصة والاتجاهات: الطلبات، المغاسل، المنشآت' + (has('research') ? '، والرصد الميداني' : ''),
  allowed: () => has('overview'),
  days: 30,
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
      <span class="muted" id="ovStamp" style="font-size:13px"></span>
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
    this.data = await rpc(db, 'staff_overview', { p_days: this.days });
  },

  async refresh() {
    if (current !== 'overview') return;
    await this.load();
    this.draw();
  },

  draw() {
    const d = this.data, el = this.el;
    if (!d) return;
    const o = d.orders, l = d.laundries, f = d.facilities, daily = d.daily;
    const stamp = $('#ovStamp');
    if (stamp) stamp.textContent = `آخر تحديث ${fmtTime(Date.parse(d.generated_at))}`;
    const period = `آخر ${d.days} يوم`;
    const pricedAll = nz(o.priced_period) > 0;
    const urgentShare = pct(nz(o.urgent_period), nz(o.period));

    const kpis = [
      kpi({ ic: 'cart', label: `الطلبات (${period})`, value: fmtNum(o.period), delta: deltaChip(o.period, o.prev), foot: `من ${fmtNum(o.total)} طلب إجمالي`, sparkValues: daily.map(x => x.orders) }),
      kpi({ ic: 'layers', label: 'القطع المعالجة', value: fmtNum(o.pieces_period), unit: 'قطعة', delta: deltaChip(o.pieces_period, o.pieces_prev), foot: `بمتوسط ${o.period ? Math.round(nz(o.pieces_period) / o.period) : 0} قطعة للطلب`, sparkValues: daily.map(x => x.pieces) }),
      kpi({ ic: 'refresh', label: 'قيد التنفيذ الآن', value: fmtNum(o.active), foot: `${fmtNum(o.delivered)} طلب مكتمل حتى الآن` }),
      kpi({ ic: 'timer', label: 'متوسط زمن التسليم', value: fmtHours(o.avg_hours), foot: 'من الطلب حتى التسليم' }),
      kpi({ ic: 'wallet', label: `الإيرادات (${period})`, value: pricedAll ? fmtNum(o.amount_period) : '<span style="font-size:19px">بانتظار التسعير</span>', unit: pricedAll ? 'ر.س' : '', foot: `${fmtNum(o.priced_period)} من ${fmtNum(o.period)} طلب مسعّر`, tone: ['#fdf1dc', '#a35b00'] }),
      kpi({ ic: 'washer', label: 'المغاسل', value: fmtNum(l.active), unit: `نشطة من ${fmtNum(l.total)}`, foot: `${fmtNum(l.ready)} جاهزة · ${fmtNum(l.branches)} فرع · ${fmtNum(l.drivers)} مندوب`, tone: ['#e6f6e6', '#1d7a3a'] }),
      kpi({ ic: 'building', label: 'المنشآت', value: fmtNum(f.active), unit: `نشطة من ${fmtNum(f.total)}`, foot: `${fmtNum(f.branches)} فرع`, tone: ['#ede9fe', '#6d28d9'] }),
      kpi({ ic: 'bolt', label: 'الطلبات المستعجلة', value: fmtNum(o.urgent_period), foot: `${urgentShare} من طلبات الفترة · ${fmtNum(o.cancelled_period)} ملغي`, tone: ['#fdeceb', '#b42318'] }),
    ].join('');

    const statusItems = STATUS_ORDER.filter(s => nz(d.status[s]) > 0)
      .map(s => ({ name: ORDER_STATUS[s][0], n: d.status[s], cls: s === 'cancelled' ? 'muted' : '' }));
    const typeItems = f.by_type.map(t => ({ name: FACILITY_TYPES[t.type] || t.type, n: t.n }));

    el.innerHTML = `
      <div class="kpi-grid">${kpis}</div>

      <div class="a-row r-21">
        ${cardHTML({
          title: 'الطلبات يوميًا', ic: 'chart', sub: `${period} · الطلبات الجديدة والمستعجلة منها`, id: 'ovDailyCard',
          tools: `<div class="seg sm"><button type="button" class="active" data-view="chart">رسم</button><button type="button" data-view="table">جدول</button></div>`,
          body: `<div class="chart-box"><canvas id="cvDaily" role="img" aria-label="الطلبات اليومية في آخر ${d.days} يوم"></canvas></div>
                 <div class="view-table">${dataTable(['اليوم', 'الطلبات', 'المستعجلة', 'القطع'], [...daily].reverse().map(x => [fmtDay(x.d), x.orders, x.urgent, x.pieces]))}</div>`,
        })}
        ${cardHTML({ title: 'حالة الطلبات', ic: 'layers', sub: 'كل الطلبات حسب مرحلتها الحالية', body: rank(statusItems, { emptyText: 'ما فيه طلبات بعد' }) })}
      </div>

      <div class="a-row r-3">
        ${cardHTML({ title: 'أكثر المنشآت طلبًا', ic: 'building', sub: period, body: rank(d.by_facility.map(x => ({ name: x.name, n: x.n })), { emptyText: 'ما فيه طلبات في هذي الفترة' }) })}
        ${cardHTML({ title: 'توزيع الطلبات على المغاسل', ic: 'washer', sub: period, body: rank(d.by_laundry.map(x => ({ name: x.name, n: x.n })), { emptyText: 'ما فيه طلبات في هذي الفترة' }) })}
        ${cardHTML({ title: 'أكثر الأحياء طلبًا', ic: 'pin', sub: period, body: rank(d.by_district.map(x => ({ name: x.name, n: x.n })), { emptyText: 'ما فيه طلبات في هذي الفترة' }) })}
      </div>

      <div class="a-row r-21">
        ${cardHTML({ title: 'أوقات الذروة', ic: 'clock', sub: `متى تنطلب الطلبات خلال الأسبوع (${period})`, body: this.heatHTML(d.peak) })}
        ${cardHTML({ title: 'المنشآت حسب النوع', ic: 'building', sub: `${fmtNum(f.total)} منشأة مسجلة`, body: rank(typeItems, { emptyText: 'ما فيه منشآت مسجلة بعد' }) })}
      </div>

      ${d.leads ? this.leadsHTML(d.leads, period) : ''}`;

    // الرسم الرئيسي
    const titles = daily.map(x => `${WEEKDAYS[dayDate(x.d).getDay()]} ${fmtDay(x.d)}`);
    drawChart('daily', $('#cvDaily'), {
      type: 'line',
      data: {
        labels: daily.map(x => fmtDay(x.d)),
        datasets: [
          { label: 'الطلبات', data: daily.map(x => x.orders), borderColor: '#2a78d6', backgroundColor: 'rgba(42,120,214,.12)', fill: true, tension: .3, borderWidth: 2, pointRadius: daily.length > 40 ? 0 : 3, pointHoverRadius: 5, pointBackgroundColor: '#2a78d6', pointBorderColor: '#fff', pointBorderWidth: 1.5 },
          { label: 'مستعجلة', data: daily.map(x => x.urgent), borderColor: '#eb6834', backgroundColor: '#eb6834', tension: .3, borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, pointBorderColor: '#fff', pointBorderWidth: 1.5 },
        ],
      },
      options: baseChartOptions({ titles }),
    });
    if (d.leads) {
      const ld = d.leads.daily;
      drawChart('leadsDay', $('#cvLeads'), {
        type: 'bar',
        data: { labels: ld.map(x => fmtDay(x.d)), datasets: [{ label: 'مغاسل مرصودة', data: ld.map(x => x.leads), backgroundColor: '#2a78d6', borderRadius: { topLeft: 4, topRight: 4 }, maxBarThickness: 18 }] },
        options: { ...baseChartOptions({ legend: false, titles: ld.map(x => `${WEEKDAYS[dayDate(x.d).getDay()]} ${fmtDay(x.d)}`) }) },
      });
    }

    $$('[data-view]', el).forEach(b => b.addEventListener('click', () => {
      const card = b.closest('.a-card');
      card.classList.toggle('show-table', b.dataset.view === 'table');
      $$('[data-view]', card).forEach(x => x.classList.toggle('active', x === b));
    }));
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
      return `<div class="f-row" title="${LEAD_STATUS[s][0]}: ${n}"><span>${LEAD_STATUS[s][0]}</span>
        <span class="f-bar"><i class="f${i + 1}" style="width:${total ? Math.max(1.5, (n / total) * 100) : 0}%"></i></span>
        <span class="f-val">${n}<small>${pct(n, total)}</small></span></div>`;
    }).join('') + (nz(L.by_status.rejected) ? `<div class="f-row"><span>${LEAD_STATUS.rejected[0]}</span>
        <span class="f-bar"><i class="f-rej" style="width:${(nz(L.by_status.rejected) / total) * 100}%"></i></span>
        <span class="f-val">${L.by_status.rejected}<small>${pct(nz(L.by_status.rejected), total)}</small></span></div>` : '');
    const maxLeads = Math.max(1, ...L.by_researcher.map(r => nz(r.leads)));
    const researchers = L.by_researcher.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th>الباحث</th><th>المرصودة</th><th>الزيارات (${period})</th><th>تم تسجيلها</th><th>التحويل</th></tr></thead>
      <tbody>${L.by_researcher.map(r => `<tr><td class="cell-name">${esc(r.name)}</td>
        <td class="num">${r.leads}<span class="mini-bar"><i style="width:${(nz(r.leads) / maxLeads) * 100}%"></i></span></td>
        <td class="num">${r.visits}</td><td class="num">${r.signed}</td><td class="num">${pct(nz(r.signed), nz(r.leads))}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="rank-empty">ما فيه باحثين ميدانيين بعد</p>';
    return `
      <div class="a-row">
        <div class="kpi-grid">
          ${kpi({ ic: 'target', label: 'المغاسل المرصودة', value: fmtNum(L.total), foot: `${fmtNum(L.new_in_period)} جديدة (${period})`, tone: ['#e0f2fe', '#0369a1'] })}
          ${kpi({ ic: 'pin', label: `الزيارات (${period})`, value: fmtNum(L.visits_in_period), foot: 'زيارات ميدانية مسجلة', tone: ['#e0f2fe', '#0369a1'] })}
          ${kpi({ ic: 'calendar', label: 'متابعات مستحقة', value: fmtNum(L.followups_due), foot: L.followups_due ? 'موعدها اليوم أو فات' : 'ما فيه متأخر', tone: L.followups_due ? ['#fdeceb', '#b42318'] : ['#e6f6e6', '#1d7a3a'] })}
          ${kpi({ ic: 'checkCircle', label: 'تم تسجيلها في لاندريا', value: fmtNum(nz(L.by_status.signed)), foot: `تحويل ${pct(nz(L.by_status.signed), total)} من المرصودة`, tone: ['#e6f6e6', '#1d7a3a'] })}
        </div>
      </div>
      <div class="a-row r-2">
        ${cardHTML({ title: 'قمع الرصد الميداني', ic: 'target', sub: 'وين وصلت المغاسل المرصودة', body: `<div class="funnel">${funnel}</div>` })}
        ${cardHTML({ title: 'الرصد اليومي', ic: 'chart', sub: period, body: `<div class="chart-box sm"><canvas id="cvLeads" role="img" aria-label="المغاسل المرصودة يوميًا"></canvas></div>` })}
      </div>
      <div class="a-row">
        ${cardHTML({ title: 'أداء الباحثين الميدانيين', ic: 'users', body: researchers })}
      </div>`;
  },
};
