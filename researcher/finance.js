'use strict';
/* =====================================================
   المالية: الأسعار (وبيانات الفاتورة الضريبية)، التقارير المالية، المصروفات
   ===================================================== */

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
            <p class="note-box">السعر يتحسب وقت إنشاء الطلب. لما تحفظون أسعار، الطلبات السابقة اللي كانت بدون سعر تتسعّر تلقائيًا (إلا الملغية، وفواتير الشهور المسددة). الصنف بدون سعر يخلي الطلب «بانتظار التسعير».</p>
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
          <header class="card-head"><div><h3>${icon('receipt')}بيانات الفاتورة الضريبية</h3><p>تطلع في فواتير المنشآت. لما تعبّون الاسم والرقم الضريبي تصير الفاتورة «ضريبية» وفيها رمز QR حسب هيئة الزكاة.</p></div></header>
          <div class="card-body">
            <form id="formTax" novalidate class="set-grid" style="grid-template-columns:minmax(0,1fr)">
              <label class="field"><span>اسم المنشأة (البائع) كما في السجل</span><input class="input" name="cname" maxlength="150" value="${esc(this.settings.company_name || '')}" placeholder="مثال: شركة لندريا للخدمات"></label>
              <label class="field"><span>الرقم الضريبي <span class="field-hint">15 رقم، يبدأ وينتهي بـ 3</span></span><input class="input" name="cvat" dir="ltr" inputmode="numeric" maxlength="15" value="${esc(this.settings.company_vat || '')}"></label>
              <label class="field"><span>رقم السجل التجاري</span><input class="input" name="ccr" dir="ltr" inputmode="numeric" maxlength="20" value="${esc(this.settings.company_cr || '')}"></label>
              <label class="field"><span>العنوان</span><input class="input" name="caddr" maxlength="300" value="${esc(this.settings.company_address || '')}" placeholder="مثال: الرياض، حي العليا، شارع…"></label>
              <p class="form-error" id="taxErr" hidden></p>
              ${has('prices.edit') ? `<div><button class="btn btn-primary" type="submit">${icon('check')}حفظ بيانات الفاتورة</button></div>` : ''}
            </form>
          </div>
        </section>` : ''}
        ${'orders_open' in this.settings ? `<section class="card a-card">
          <header class="card-head"><div><h3>${icon('cart')}استقبال الطلبات</h3><p>${this.settings.orders_open ? 'مفتوح: المنشآت تقدر ترسل طلبات غسيل' : 'مقفل: المنشآت تسجّل وتكمّل بياناتها، بس ما تقدر تطلب'}</p></div></header>
          <div class="card-body">
            <label class="sw-row"><span class="sw-t"><b>المنشآت تقدر تطلب</b><small>${this.settings.orders_open ? 'مفتوح' : 'مقفل'}</small></span>
              <input type="checkbox" class="sw" id="swOrdersOpen"${this.settings.orders_open ? ' checked' : ''}${has('prices.edit') ? '' : ' disabled'}></label>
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
      if (bad) { err.textContent = 'راجعوا الخانات الحمراء: السعر رقم من 0 إلى 100000، والاسم ما يكون فاضي'; err.hidden = false; return; }
      err.hidden = true;
      if (!changes.length) { toast('ما فيه تغييرات للحفظ'); return; }
      await busy(e.submitter, async () => {
        try {
          for (const c of changes) {
            const { error } = await db.from('price_items').update({ name: c.name, price: c.price }).eq('id', c.id);
            if (error) throw error;
          }
          const fixed = await rpc(db, 'staff_reprice_orders').catch(() => 0);
          toast(`تم حفظ ${changes.length} تغيير${fixed ? ` · انحسب سعر ${fixed} طلب سابق` : ''} ✓`);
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
      if (!name) { toast('اكتبوا اسم الصنف'); f.name.focus(); return; }
      if (raw !== '' && !(price >= 0 && price <= 100000)) { toast('السعر غير صحيح'); return; }
      if (this.items.some(x => norm(x.name) === norm(name))) { toast('هذا الصنف موجود'); return; }
      await busy(e.submitter, async () => {
        try {
          const { error } = await db.from('price_items').insert({ name, price, sort: Math.max(-1, ...this.items.map(x => x.sort)) + 1 });
          if (error) throw error;
          const fixed = await rpc(db, 'staff_reprice_orders').catch(() => 0);
          toast(`تمت إضافة الصنف${fixed ? ` · انحسب سعر ${fixed} طلب سابق` : ''} ✓`);
          await this.load(); this.draw();
        } catch (ex) { toast(errText(ex)); }
      });
    };
    $('#formTax')?.addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target.elements, err = $('#taxErr');
      const vat = normDigits(f.cvat.value).replace(/\s+/g, ''), cr = normDigits(f.ccr.value).replace(/\s+/g, '');
      if (vat && !/^3\d{13}3$/.test(vat)) { err.textContent = 'الرقم الضريبي 15 رقم، يبدأ وينتهي بـ 3'; err.hidden = false; return; }
      if (vat && !f.cname.value.trim()) { err.textContent = 'اكتبوا اسم المنشأة مع الرقم الضريبي'; err.hidden = false; return; }
      await busy(e.submitter, async () => {
        try {
          const { error } = await db.from('app_settings').update({ company_name: f.cname.value.trim() || null, company_vat: vat || null, company_cr: cr || null, company_address: f.caddr.value.trim() || null }).eq('id', 1);
          if (error) throw error;
          toast('تم حفظ بيانات الفاتورة ✓');
          await this.load(); this.draw();
        } catch (ex) { err.textContent = errText(ex); err.hidden = false; }
      });
    });
    $('#swOrdersOpen')?.addEventListener('change', async e => {
      const on = e.target.checked;
      if (!(await confirmAsk(on ? 'فتح استقبال الطلبات؟' : 'قفل استقبال الطلبات؟',
        on ? 'المنشآت بتقدر ترسل طلبات غسيل من بوابتها.' : 'المنشآت ما بتقدر ترسل طلبات جديدة (الطلبات الحالية تكمل عادي).',
        on ? 'افتحوا' : 'اقفل'))) { e.target.checked = !on; return; }
      try {
        const { error } = await db.from('app_settings').update({ orders_open: on }).eq('id', 1);
        if (error) throw error;
        toast(on ? 'استقبال الطلبات مفتوح ✓' : 'استقبال الطلبات مقفل ✓');
        await this.load(); this.draw();
      } catch (ex) { e.target.checked = !on; toast(errText(ex)); }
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
      this.el.insertAdjacentHTML('afterbegin', '<p class="note-box">للعرض بس: ما عندكم صلاحية تعديل الأسعار.</p>');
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
    if (hasExp && !exp && d.period === 'month') attention.push(['ما انسجّلت مصروفات هذا الشهر', 'المصروفات', 'receipt', 'warn', has('expenses') ? () => { location.hash = '#expenses'; } : null]);
    const list = cardHTML({ title: 'يحتاج انتباهكم', ic: 'alert', body: attention.length
      ? `<ul class="dv-list">${attention.map((a, i) => `<li style="display:flex;align-items:center;justify-content:space-between;gap:10px;border-color:${a[3] === 'bad' ? '#f3b4ae' : '#f1d9a6'}">
          <span><b>${esc(a[0])}</b><span class="sub-cell">${esc(a[1])}</span></span>${a[4] ? `<button type="button" class="btn btn-light btn-sm" data-att="${i}">افتحوا</button>` : ''}</li>`).join('')}</ul>`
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
      kpi({ ic: 'tag', label: 'طلبات بانتظار التسعير', value: fmtNum(pend(all)), foot: pend(all) ? 'حددوا الأسعار من صفحة الأسعار' : 'كل الطلبات مسعّرة', tone: pend(all) ? ['#fdeceb', '#b42318'] : ['#e6f6e6', '#1d7a3a'] }),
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
          <div class="search-box">${icon('search')}<input class="input" id="fQ" type="search" placeholder="ابحثوا باسم المنشأة" value="${esc(f.q)}"></div>
          <select class="input" id="fStatus"><option value="">كل الفواتير</option><option value="unpaid"${f.status === 'unpaid' ? ' selected' : ''}>غير مسددة</option><option value="paid"${f.status === 'paid' ? ' selected' : ''}>مسددة</option></select>
          <select class="input" id="fMonth"><option value="">كل الشهور</option>${months.map(m => `<option value="${m}"${f.month === m ? ' selected' : ''}>${esc(fmtMonthKey(m))}</option>`).join('')}</select>
          <span class="grow"></span>
          <button type="button" class="btn btn-light btn-sm" id="fCsv">${icon('download')}تصدير CSV</button>
        </div>
        ${rows.length ? `<div class="table-wrap"><table class="table h-table"><thead><tr><th>المنشأة</th><th>الشهر</th><th>الطلبات</th><th>القطع</th><th>المبلغ</th><th>الحالة</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`
          : emptyHTML('receipt', all.length ? 'ما فيه نتائج' : 'ما فيه فواتير بعد', all.length ? 'غيّروا الفلتر' : 'الفاتورة تطلع لما ينسلم أول طلب')}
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
    $('#fCsv', this.el).onclick = () => downloadCSV(`lundria-invoices-${todayStr()}.csv`, ['المنشأة', 'الشهر', 'الطلبات', 'القطع', 'المبلغ', 'بانتظار التسعير', 'الحالة'],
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
  sub: () => 'مصروفات لندريا الشهرية، وتدخل في حساب صافي الأرباح',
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
              : emptyHTML('receipt', 'ما فيه مصروفات مسجلة', 'أضيفوا أول مصروف من النموذج')}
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
      if (!f.date.value) { err.textContent = 'اختاروا التاريخ'; err.hidden = false; return; }
      if (!(amount > 0 && amount <= 100000000)) { err.textContent = 'اكتبوا مبلغ صحيح أكبر من صفر'; err.hidden = false; return; }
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
