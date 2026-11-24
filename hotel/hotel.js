'use strict';
/* =====================================================
   لاندريا — بوابة الفنادق (حساب أعمال)
   الرئيسية · طلبات الغسيل · طلب جديد · معلومات المنشأة · إدارة الفروع
   ===================================================== */

const db = makeClient('hotel');
const HOTEL_TYPES = ['hotel', 'furnished_apartments', 'restaurant'];
const PAGES = ['home', 'orders', 'new', 'invoices', 'facility', 'branches'];

let me = null;
let facility = null;    // بيانات المنشأة
let branches = [];      // الفروع
let types = [];         // أنواع القطع
let settings = { urgent_hours: 6 };
let active = [];        // الطلبات الجارية
let past = [];          // آخر الطلبات المنتهية
let totalCount = 0;
let lastStatus = null;  // آخر حالة لكل طلب (عشان ننبه لما تتغير)
let openOrderId = null;
let ordersFilter = 'all';
const mounted = { facility: false, branches: false };

const TRACK = ['الطلب', 'الاستلام', 'الغسيل', 'التوصيل', 'تم'];
const TRACK_AT = { requested: 0, to_hotel: 1, to_laundry: 2, washing: 2, ready: 3, return_assigned: 3, out: 3, delivered: 5 };

/* ============ البيانات ============ */

async function loadOrders() {
  const [a, b, t] = await Promise.all([
    db.from('orders').select('*').is('delivered_at', null).is('cancelled_at', null).order('id', { ascending: false }),
    db.from('orders').select('*').or('delivered_at.not.is.null,cancelled_at.not.is.null').order('id', { ascending: false }).limit(50),
    db.from('orders').select('id', { count: 'exact', head: true }).is('cancelled_at', null),
  ]);
  for (const r of [a, b, t]) if (r.error) throw r.error;
  active = a.data.map(rowToOrder);
  past = b.data.map(rowToOrder);
  totalCount = t.count || 0;
  notifyChanges();
}

async function loadSetup() {
  const [f, br, ty, st] = await Promise.all([
    loadFacility(db, me.id),
    loadBranches(db),
    db.from('price_items').select('id,name,sort').order('sort').order('id'),
    db.from('app_settings').select('urgent_hours').eq('id', 1).maybeSingle(),
  ]);
  facility = f;
  branches = br;
  if (ty.error) throw ty.error;
  types = ty.data;
  if (st.data) settings = st.data;
}

// تنبيه بسيط لما تتغير حالة طلب
function notifyChanges() {
  const all = [...active, ...past];
  const now = new Map(all.map(o => [o.id, tripStatus(o)]));
  if (lastStatus) {
    const msgs = [];
    for (const [id, st] of now) {
      const before = lastStatus.get(id);
      if (!before || before === st) continue;
      const o = all.find(x => x.id === id);
      const m = {
        to_hotel: `المندوب ${o.agent} قبل طلبكم #${id} وهو في الطريق`,
        to_laundry: `المندوب استلم الغسيل #${id}`,
        washing: before === 'to_laundry' ? `الطلب #${id} وصل المغسلة` : '',
        ready: `الطلب #${id} جاهز`,
        out: `الطلب #${id} طلع من المغسلة وفي الطريق إليكم`,
        delivered: `تم تسليم الطلب #${id} ✓`,
        cancelled: `تم إلغاء الطلب #${id}`,
      }[st];
      if (m) msgs.push(m);
    }
    if (msgs.length) { toast(msgs.join(' · ')); beep(); }
  }
  lastStatus = now;
}

/* ============ الحالة ============ */

// الشارة: بانتظار الاستلام · قيد المعالجة · قيد التوصيل · مكتمل · ملغي
function badgeOf(o) {
  const st = tripStatus(o);
  if (st === 'cancelled') return ['ملغي', 'off', 'x'];
  if (st === 'requested' || st === 'to_hotel') return ['بانتظار الاستلام', 'wait', 'truck'];
  if (st === 'out') return ['قيد التوصيل', 'deliv', 'truck'];
  if (st === 'delivered') return ['مكتمل', 'done', 'checkCircle'];
  return ['قيد المعالجة', 'proc', 'refresh'];
}
const badgeHTML = o => { const [t, tone, ic] = badgeOf(o); return `<span class="badge ${tone}">${icon(ic)}${t}</span>`; };

function statusText(o) {
  switch (tripStatus(o)) {
    case 'requested': return ['بانتظار مندوب يقبل الطلب', `أُرسل للمناديب ${ago(o.requestedAt)}`];
    case 'to_hotel': return [`المندوب ${o.agent} في الطريق إليكم`, `قبل الطلب ${ago(o.pickupAcceptedAt)}`];
    case 'to_laundry': return ['المندوب استلم الغسيل وهو في الطريق للمغسلة', `استلمه ${ago(o.collectedAt)}`];
    case 'washing': return ['الغسيل في المغسلة', `المرحلة الحالية: ${STAGES[o.stage].name}`];
    case 'ready': return ['الغسيل جاهز', 'بانتظار مندوب يستلمه من المغسلة ويوصله لكم'];
    case 'return_assigned': return ['الغسيل جاهز', `المندوب ${o.returnDriverName} بيستلمه من المغسلة ويوصله لكم`];
    case 'out': return [`المندوب ${o.returnDriverName || o.pickupAgent} في الطريق إليكم بالغسيل`, `طلع من المغسلة ${ago(o.times[4])}`];
    case 'delivered': return ['تم التسليم', fmtDateTime(o.deliveredAt)];
    case 'cancelled': return ['الطلب ملغي', fmtDateTime(o.cancelledAt)];
    default: return ['', ''];
  }
}

function currentDriver(o) {
  const st = tripStatus(o);
  if (st === 'to_hotel' || st === 'to_laundry') return { name: o.agent, phone: o.pickupDriverPhone };
  if (st === 'return_assigned' || st === 'out') return { name: o.returnDriverName, phone: o.returnDriverPhone };
  return null;
}

function tracker(o) {
  const at = TRACK_AT[tripStatus(o)] ?? 0;
  return `<ol class="tracker" aria-label="مراحل الطلب">${TRACK.map((t, i) =>
    `<li class="${i < at ? 'done' : i === at ? 'now' : ''}">${t}</li>`).join('')}</ol>`;
}

const urgentTag = o => (o.urgent ? ` <span class="chip urgent">${icon('bolt')}مستعجل</span>` : '');

/* ============ الجدول ============ */

function ordersTable(list, emptyText) {
  if (!list.length) {
    return `<div class="empty">
      <div class="empty-icon">${icon('inbox')}</div>
      <h3>${emptyText}</h3>
      <p>لما يصير عندكم غسيل، اضغطوا «إنشاء طلب غسيل جديد».</p>
      <a class="btn btn-primary" href="#new">${icon('plusCircle')}إنشاء طلب غسيل جديد</a>
    </div>`;
  }
  return `
    <div class="table-wrap"><table class="table h-table">
      <thead><tr><th>رقم الطلب</th><th>التاريخ</th><th>الأصناف</th><th>الكمية</th><th>الحالة</th><th>الإجراءات</th></tr></thead>
      <tbody>${list.map(o => `
        <tr data-id="${o.id}">
          <td class="h-id">#${o.id}${urgentTag(o)}</td>
          <td class="h-date">${fmtDateTime(o.requestedAt || o.createdAt)}</td>
          <td class="h-items" data-label="الأصناف">${esc(linesNames(o) || '—')}</td>
          <td data-label="الكمية">${piecesText(o.items)}</td>
          <td>${badgeHTML(o)}</td>
          <td><button type="button" class="btn-details" data-open>التفاصيل${icon('chevron')}</button></td>
        </tr>`).join('')}
      </tbody>
    </table></div>`;
}

/* ============ الصفحات ============ */

function renderHeader() {
  const name = facility?.brand_name || me.name;
  $('#welcomeName').textContent = name;
  $('#sideName').textContent = name;
  $('#welcomeSub').textContent = `حساب أعمال – ${FACILITY_TYPES[facility?.facility_type] || 'فندق'}`;
  $('#userName').textContent = facility?.contact_name || me.name;
  $('#userTitle').textContent = facility?.contact_title || '';
  $('#urgentHint').textContent = `يرجع خلال ${settings.urgent_hours} ساعات أو أقل · سعره أعلى`;
}

function renderHome() {
  const count = keys => active.filter(o => keys.includes(tripStatus(o))).length;
  $('#stTotal').textContent = totalCount;
  $('#stWaiting').textContent = count(['requested', 'to_hotel']);
  $('#stProcessing').textContent = count(['to_laundry', 'washing', 'ready', 'return_assigned']);
  $('#stDelivering').textContent = count(['out']);
  $('#navActive').textContent = active.length;

  // المستحق (من الفواتير)
  const s = invoiceSummary();
  $('#homeDue').innerHTML = `
    <span class="h-due-icon">${icon('wallet')}</span>
    <span class="h-due-body">
      <small>المستحق عليكم</small>
      <b>${s.dueKnown || !s.duePending ? fmtMoney(s.due) : 'بانتظار التسعير'}</b>
      <small>${ordersText(s.dueOrders)} غير مسددة${s.duePending && s.dueKnown ? ` · ${s.duePending} بانتظار التسعير` : ''}</small>
    </span>
    <span class="link-btn">الفواتير ‹</span>`;

  const recent = [...active, ...past.filter(o => !o.cancelledAt)].sort((a, b) => b.id - a.id).slice(0, 5);
  $('#recentOrders').innerHTML = ordersTable(recent, 'ما عندكم طلبات بعد');
}

function renderOrders() {
  const pick = {
    all: () => [...active, ...past],
    active: () => active,
    done: () => past.filter(o => o.deliveredAt),
    cancelled: () => past.filter(o => o.cancelledAt),
  }[ordersFilter];
  const list = pick().sort((a, b) => b.id - a.id);
  $('#ordersSub').textContent = `الجارية: ${active.length} · يظهر آخر ${past.length} طلب منتهي`;
  $('#allOrders').innerHTML = `<div class="card-body flush">${ordersTable(list, 'ما فيه طلبات هنا')}</div>`;
}

function renderAll() {
  renderHeader();
  renderHome();
  renderSetup();
  if (currentPage() === 'orders') renderOrders();
  if (currentPage() === 'invoices') renderInvoices();
  if ($('#dlgOrder').open && openOrderId) renderOrderDetails();
}

/* ============ الفواتير ============ */

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthKey = ts => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const monthName = key => { const [y, m] = key.split('-'); return `${MONTHS[Number(m) - 1]} ${y}`; };

let delivered = [];          // كل الطلبات اللي انسلمت (للفواتير)
let paidMonths = new Set();  // الشهور المسددة (تتسجل من داشبورد لاندريا)

async function loadInvoices() {
  const [o, p] = await Promise.all([
    db.from('orders').select('id,delivered_at,items,amount,urgent,lines,branch_name,requested_at')
      .not('delivered_at', 'is', null).order('delivered_at', { ascending: false }).limit(1000),
    db.from('invoice_payments').select('month'),
  ]);
  if (o.error) throw o.error;
  delivered = o.data.map(r => ({
    id: r.id, deliveredAt: Date.parse(r.delivered_at), items: r.items, urgent: r.urgent,
    amount: r.amount == null ? null : Number(r.amount), lines: r.lines, branchName: r.branch_name || '',
  }));
  paidMonths = new Set((p.data || []).map(x => String(x.month).slice(0, 7)));
}

// فاتورة لكل شهر: الطلبات اللي انسلمت فيه
function invoicesByMonth() {
  const map = new Map();
  for (const o of delivered) {
    const k = monthKey(o.deliveredAt);
    if (!map.has(k)) map.set(k, { key: k, orders: [], items: 0, amount: 0, pending: 0 });
    const m = map.get(k);
    m.orders.push(o);
    m.items += o.items;
    if (o.amount == null) m.pending++; else m.amount += o.amount;
  }
  return [...map.values()].sort((a, b) => b.key.localeCompare(a.key))
    .map(m => ({ ...m, paid: paidMonths.has(m.key) }));
}

function invoiceSummary() {
  const months = invoicesByMonth();
  const unpaid = months.filter(m => !m.paid);
  const thisMonth = months.find(m => m.key === monthKey(Date.now()));
  return {
    due: unpaid.reduce((s, m) => s + m.amount, 0),
    dueKnown: unpaid.some(m => m.orders.length > m.pending),
    duePending: unpaid.reduce((s, m) => s + m.pending, 0),
    dueOrders: unpaid.reduce((s, m) => s + m.orders.length, 0),
    monthOrders: thisMonth ? thisMonth.orders.length : 0,
    monthAmount: thisMonth ? thisMonth.amount : 0,
    totalOrders: delivered.length,
    months,
  };
}

const amountText = m => (m.pending && !(m.orders.length > m.pending) ? 'بانتظار التسعير'
  : `${fmtMoney(m.amount)}${m.pending ? ` + ${m.pending} بانتظار التسعير` : ''}`);

function renderInvoices() {
  const s = invoiceSummary();
  const card = (ic, tone, label, value) => `<div class="h-tile ${tone}"><span>${icon(ic)}</span><b>${value}</b><span>${label}</span></div>`;
  $('#invSummary').innerHTML = `
    ${card('wallet', 'amber', 'المستحق عليكم', s.dueKnown || !s.duePending ? fmtMoney(s.due) : 'بانتظار التسعير')}
    ${card('cart', 'blue', 'طلبات غير مسددة', s.dueOrders)}
    ${card('receipt', 'purple', `طلبات ${MONTHS[new Date().getMonth()]}`, s.monthOrders)}
    ${card('checkCircle', 'green', 'كل الطلبات المكتملة', s.totalOrders)}`;

  $('#invTable').innerHTML = s.months.length ? `
    <div class="table-wrap"><table class="table h-table">
      <thead><tr><th>الشهر</th><th>عدد الطلبات</th><th>القطع</th><th>المبلغ</th><th>الحالة</th><th>الإجراءات</th></tr></thead>
      <tbody>${s.months.map(m => `
        <tr data-month="${m.key}">
          <td class="h-id">${monthName(m.key)}</td>
          <td data-label="عدد الطلبات">${m.orders.length}</td>
          <td data-label="القطع">${m.items}</td>
          <td data-label="المبلغ">${amountText(m)}</td>
          <td>${m.paid ? `<span class="badge done">${icon('checkCircle')}مسددة</span>` : `<span class="badge wait">${icon('clock')}غير مسددة</span>`}</td>
          <td><button type="button" class="btn-details" data-month-open>عرض الطلبات${icon('chevron')}</button></td>
        </tr>`).join('')}
      </tbody>
    </table></div>` : `
    <div class="empty">
      <div class="empty-icon">${icon('receipt')}</div>
      <h3>ما فيه فواتير بعد</h3>
      <p>الفاتورة تطلع لما ينسلم لكم أول طلب.</p>
    </div>`;
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-month-open]');
  if (!b) return;
  const m = invoicesByMonth().find(x => x.key === b.closest('[data-month]').dataset.month);
  if (!m) return;
  $('#invoiceDoc').innerHTML = invoiceDocHTML(m);
  $('#dlgInvoice').showModal();
  $('#invoiceDoc').scrollTop = 0;
});

$('#btnPrintInvoice').addEventListener('click', () => {
  $('#printArea').innerHTML = $('#invoiceDoc').innerHTML;
  window.print();
});

const VAT_RATE = 0.15;

// الفاتورة بشكلها المعتاد (ورقة طولية A4)
function invoiceDocHTML(m) {
  const [y, mo] = m.key.split('-').map(Number);
  const isCurrent = m.key === monthKey(Date.now());
  const issued = isCurrent ? Date.now() : new Date(y, mo, 0).getTime();   // آخر يوم في الشهر
  const no = `INV-${y}${pad(mo)}-${String(me.id).slice(0, 4).toUpperCase()}`;
  const priced = m.pending === 0;
  const sub = m.amount;
  const vat = Math.round(sub * VAT_RATE * 100) / 100;
  const branch = branches[0];
  const f = facility || {};
  const money = v => (priced ? fmtMoney(v) : '—');
  const row = (label, value) => (value ? `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>` : '');

  return `
    <article class="invoice-doc">
      <header class="iv-head">
        <div class="iv-brand">
          <div class="iv-logo">${icon('washer')}</div>
          <div><b>لاندريا</b><span>Landria · خدمات الغسيل للأعمال</span></div>
        </div>
        <div class="iv-title">
          <h1>فاتورة</h1>
          <span>INVOICE</span>
        </div>
      </header>

      <dl class="iv-meta">
        ${row('رقم الفاتورة', no)}
        ${row('تاريخ الإصدار', fmtFull(issued).split(' · ')[0])}
        ${row('الفترة', monthName(m.key))}
        <div><dt>الحالة</dt><dd>${m.paid ? '<span class="badge done">مسددة</span>' : '<span class="badge wait">غير مسددة</span>'}</dd></div>
      </dl>

      <section class="iv-party">
        <h2>فاتورة إلى</h2>
        <dl>
          ${row('المنشأة', f.cr_name || me.name)}
          ${row('العلامة التجارية', f.brand_name)}
          ${row('رقم السجل التجاري', f.cr_number)}
          ${row('الرقم الضريبي', f.vat_number)}
          ${row('العنوان', branch ? `${branch.name} — ${branch.address}` : '')}
          ${row('الشخص المسؤول', [f.contact_name, f.contact_phone].filter(Boolean).join(' · '))}
        </dl>
      </section>

      <table class="iv-table">
        <thead><tr><th>#</th><th>رقم الطلب</th><th>تاريخ التسليم</th><th>الأصناف</th><th>الكمية</th><th>المبلغ</th></tr></thead>
        <tbody>${m.orders.slice().sort((a, b2) => a.deliveredAt - b2.deliveredAt).map((o, i) => `
          <tr>
            <td>${i + 1}</td>
            <td>#${o.id}${o.urgent ? ' <small>(مستعجل)</small>' : ''}</td>
            <td>${fmtFull(o.deliveredAt).split(' · ')[0]}</td>
            <td class="iv-items">${esc(linesDetail(o) || '—')}${o.branchName ? `<small>${esc(o.branchName)}</small>` : ''}</td>
            <td>${o.items}</td>
            <td>${o.amount != null ? fmtMoney(o.amount) : '—'}</td>
          </tr>`).join('')}
        </tbody>
      </table>

      <div class="iv-bottom">
        <div class="iv-note">
          ${priced ? '' : '<p><b>بانتظار التسعير:</b> المبالغ تظهر بعد ما تتحدد الأسعار من لاندريا.</p>'}
          <p>عدد الطلبات: ${m.orders.length} · عدد القطع: ${m.items}</p>
        </div>
        <dl class="iv-totals">
          <div><dt>المجموع قبل الضريبة</dt><dd>${money(sub)}</dd></div>
          <div><dt>ضريبة القيمة المضافة (15%)</dt><dd>${money(vat)}</dd></div>
          <div class="iv-grand"><dt>الإجمالي المستحق</dt><dd>${priced ? fmtMoney(sub + vat) : 'بانتظار التسعير'}</dd></div>
        </dl>
      </div>

      <footer class="iv-foot">شكرًا لتعاملكم مع لاندريا</footer>
    </article>`;
}

/* ============ إكمال البيانات (شرط قبل استخدام البوابة) ============ */

const setupDone = () => facilityComplete(facility, true) && branches.length > 0;
const SETUP_PAGES = ['facility', 'branches'];

function renderSetup() {
  const done = setupDone();
  document.body.classList.toggle('setup-mode', !done);
  const fOk = facilityComplete(facility, true);
  const bOk = branches.length > 0;
  $$('[data-setup]').forEach(el => {
    el.hidden = done;
    if (done) return;
    el.innerHTML = `
      <div>
        <b>أهلاً فيكم في لاندريا 👋</b>
        <p>قبل ما تبدأون الطلب، كمّلوا بيانات المنشأة كاملة وأضيفوا فرع واحد على الأقل.</p>
      </div>
      <ol class="setup-steps">
        <li class="${fOk ? 'ok' : ''}"><a href="#facility">${icon(fOk ? 'checkCircle' : 'building')}معلومات المنشأة</a></li>
        <li class="${bOk ? 'ok' : ''}"><a href="#branches">${icon(bOk ? 'checkCircle' : 'pin')}الفروع</a></li>
      </ol>`;
  });
}

// لما تكتمل البيانات أول مرة: نفتح البوابة
function afterSetupChange(wasDone) {
  renderAll();
  if (!wasDone && setupDone()) {
    toast('اكتملت بياناتكم ✓ تقدرون تطلبون الحين');
    location.hash = '#home';
  } else if (!setupDone() && currentPage() === 'facility' && facilityComplete(facility, true)) {
    location.hash = '#branches';
  }
}

$('#ordersFilter').addEventListener('click', e => {
  const b = e.target.closest('[data-filter]');
  if (!b) return;
  ordersFilter = b.dataset.filter;
  $$('#ordersFilter button').forEach(x => x.classList.toggle('active', x === b));
  renderOrders();
});

document.addEventListener('click', e => {
  const b = e.target.closest('[data-open]');
  if (!b) return;
  openOrder(Number(b.closest('[data-id]').dataset.id));
});

/* ============ تفاصيل الطلب ============ */

function openOrder(id) {
  openOrderId = id;
  renderOrderDetails();
  $('#dlgOrder').showModal();
}

function renderOrderDetails() {
  const o = [...active, ...past].find(x => x.id === openOrderId);
  if (!o) { $('#dlgOrder').close(); return; }
  const st = tripStatus(o);
  const [title, sub] = statusText(o);
  const d = currentDriver(o);
  const canCancel = st === 'requested' || st === 'to_hotel';
  $('#orderDetails').innerHTML = `
    <header class="dlg-head">
      <h2>الطلب #${o.id}${urgentTag(o)}</h2>
      <p>${badgeHTML(o)}</p>
    </header>
    <div class="task-status mt">${esc(title)}<small>${esc(sub)}</small></div>
    ${st === 'cancelled' ? '' : tracker(o)}
    <dl class="od-grid">
      <div><dt>الفرع</dt><dd>${esc(o.branchName || '—')}</dd></div>
      <div><dt>تاريخ الطلب</dt><dd>${fmtDateTime(o.requestedAt || o.createdAt)}</dd></div>
      <div><dt>نوع الخدمة</dt><dd>${o.urgent ? `مستعجل (خلال ${settings.urgent_hours} ساعات)` : 'عادي'}</dd></div>
      <div><dt>الكمية</dt><dd>${piecesText(o.items)}</dd></div>
      ${o.amount != null ? `<div><dt>المبلغ</dt><dd>${fmtMoney(o.amount)}</dd></div>` : ''}
      ${d ? `<div><dt>المندوب</dt><dd>${esc(d.name)}${d.phone ? ` · <a href="${telHref(d.phone)}" dir="ltr">${esc(d.phone)}</a>` : ''}</dd></div>` : ''}
    </dl>
    ${o.lines?.length ? `
      <div class="od-lines table-wrap"><table class="table">
        <thead><tr><th>الصنف</th><th>العدد</th></tr></thead>
        <tbody>${o.lines.map(l => `<tr><td>${esc(l.name)}</td><td>${l.qty}</td></tr>`).join('')}</tbody>
      </table></div>` : ''}
    ${o.notes ? `<div class="task-line">${icon('clipboard')}<span>${esc(o.notes)}</span></div>` : ''}
    <footer class="dlg-foot">
      ${canCancel ? `<button type="button" class="btn btn-light" data-cancel="${o.id}">${icon('x')}إلغاء الطلب</button>` : ''}
      ${d?.phone ? `<a class="btn btn-light" href="${telHref(d.phone)}">${icon('phone')}اتصل بالمندوب</a>` : ''}
      <button type="button" class="btn btn-primary" data-close>إغلاق</button>
    </footer>`;
}

$('#orderDetails').addEventListener('click', async e => {
  const btn = e.target.closest('[data-cancel]');
  if (!btn) return;
  const id = Number(btn.dataset.cancel);
  $('#dlgOrder').close();
  const ok = await confirmAsk('إلغاء الطلب', `متأكدين تبون تلغون الطلب #${id}؟`, 'إلغاء الطلب');
  if (!ok) return;
  try {
    await rpc(db, 'hotel_cancel', { p_id: id });
    lastStatus?.set(id, 'cancelled');
    toast(`تم إلغاء الطلب #${id}`);
  } catch (ex) {
    toast(errText(ex));
  }
  await loadOrders().catch(() => {});
  renderAll();
});

/* ============ طلب جديد ============ */

const formNew = $('#formNew');

function renderNewForm() {
  const box = $('#noBranch');
  if (!branches.length) {
    box.innerHTML = `
      <div class="h-notice">
        <p>ما عندكم فروع بعد. أضيفوا فرع (موقعه على الخريطة) عشان يعرف المندوب وين يروح.</p>
        <a class="btn btn-primary btn-sm" href="#branches">${icon('plus')}إضافة فرع</a>
      </div>`;
  } else {
    const prev = formNew.elements.branch?.value;
    box.innerHTML = `
      <label class="field">
        <span>الفرع *</span>
        <select name="branch" class="input">
          ${branches.map(b => `<option value="${b.id}">${esc(b.name)} — ${esc(b.address)}</option>`).join('')}
        </select>
      </label>`;
    if (prev && branches.some(b => String(b.id) === prev)) formNew.elements.branch.value = prev;
  }

  renderTypes();
}

// أنواع القطع: يختارون الأنواع أول، وبعدها يكتبون عدد كل نوع
const picked = new Map();   // id → العدد (نص كما انكتب)

function renderTypes() {
  $('#noTypes').innerHTML = types.map(t => `
    <button type="button" class="type-chip${picked.has(t.id) ? ' on' : ''}" data-type="${t.id}" aria-pressed="${picked.has(t.id)}">
      ${icon(picked.has(t.id) ? 'check' : 'plus')}${esc(t.name)}
    </button>`).join('');
  const rows = types.filter(t => picked.has(t.id));
  $('#noItems').innerHTML = rows.length ? rows.map(t => `
    <div class="sel-row" data-item="${t.id}">
      <span class="sel-name">${esc(t.name)}</span>
      <div class="stepper sm">
        <button type="button" data-q="1" aria-label="زيادة ${esc(t.name)}">${icon('plus')}</button>
        <input class="input" type="text" inputmode="numeric" dir="ltr" maxlength="4" value="${esc(picked.get(t.id))}" placeholder="العدد" aria-label="عدد ${esc(t.name)}">
        <button type="button" data-q="-1" aria-label="إنقاص ${esc(t.name)}">${icon('minus')}</button>
      </div>
      <button type="button" class="icon-btn" data-unpick title="شيل النوع" aria-label="شيل ${esc(t.name)}">${icon('x')}</button>
    </div>`).join('')
    : '<p class="muted-note">ما اخترتوا أي نوع. اضغطوا على الأنواع فوق.</p>';
  updateTotal();
}

function readItems() {
  return [...picked].map(([id, v]) => ({ item_id: id, qty: toInt(v) }));
}

function updateTotal() {
  const n = readItems().reduce((s, l) => s + (l.qty > 0 ? l.qty : 0), 0);
  $('#noTotal').textContent = n ? piecesText(n) : '0 قطعة';
}

$('#noTypes').addEventListener('click', e => {
  const b = e.target.closest('[data-type]');
  if (!b) return;
  const id = Number(b.dataset.type);
  if (picked.has(id)) picked.delete(id); else picked.set(id, '');
  renderTypes();
  if (picked.has(id)) $(`#noItems [data-item="${id}"] input`)?.focus();
});

$('#noItems').addEventListener('click', e => {
  const row = e.target.closest('[data-item]');
  if (!row) return;
  const id = Number(row.dataset.item);
  if (e.target.closest('[data-unpick]')) { picked.delete(id); renderTypes(); return; }
  const b = e.target.closest('[data-q]');
  if (!b) return;
  const v = Math.min(9999, Math.max(1, (toInt(picked.get(id)) || 0) + Number(b.dataset.q)));
  picked.set(id, String(v));
  $('input', row).value = v;
  updateTotal();
});
$('#noItems').addEventListener('input', e => {
  const row = e.target.closest('[data-item]');
  if (row) picked.set(Number(row.dataset.item), e.target.value);
  updateTotal();
});

formNew.addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('#noError');
  const show = m => { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  if (!branches.length) return show('أضيفوا فرع أول من «إدارة الفروع».');
  const lines = readItems();
  if (!lines.length) return show('اختاروا أنواع القطع اللي بترسلونها أول.');
  const missing = lines.filter(l => !(l.qty >= 1 && l.qty <= 9999)).map(l => types.find(t => t.id === l.item_id)?.name);
  if (missing.length) return show(`اكتبوا عدد القطع (من 1 إلى 9999) لـ: ${missing.join('، ')}`);
  err.hidden = true;

  const urgent = formNew.elements.urgent.value === '1';
  const waiting = active.find(o => tripStatus(o) === 'requested');
  if (waiting) {
    const ok = await confirmAsk('عندكم طلب بانتظار مندوب',
      `الطلب #${waiting.id} ما زال بانتظار مندوب. تبون ترسلون طلب ثاني منفصل؟`, 'أرسل طلب ثاني');
    if (!ok) return;
  }

  await busy(e.submitter, async () => {
    try {
      const row = await rpc(db, 'hotel_create_order', {
        p_branch_id: Number(formNew.elements.branch.value),
        p_lines: lines,
        p_urgent: urgent,
        p_notes: formNew.elements.notes.value.trim(),
      });
      lastStatus?.set(row.id, 'requested');
      formNew.elements.notes.value = '';
      formNew.elements.urgent.value = '0';
      picked.clear();
      renderTypes();
      await loadOrders().catch(() => {});
      renderAll();
      location.hash = '#home';
      toast(`تم إرسال الطلب #${row.id} للمندوبين ✓`);
    } catch (ex) {
      show(errText(ex));
    }
  });
});

/* ============ التنقل ============ */

function currentPage() {
  const p = location.hash.slice(1);
  return PAGES.includes(p) ? p : 'home';
}

function route() {
  let page = currentPage();
  // ما يقدر يستخدم البوابة لين يكمّل كل البيانات ويضيف فرع
  if (!setupDone() && !SETUP_PAGES.includes(page)) {
    page = facilityComplete(facility, true) ? 'branches' : 'facility';
    if (location.hash !== `#${page}`) { location.hash = `#${page}`; return; }
  }
  PAGES.forEach(p => { $(`#page-${p}`).hidden = p !== page; });
  $$('.nav a').forEach(a => a.classList.toggle('active', a.dataset.page === page));
  if (page === 'orders') renderOrders();
  if (page === 'invoices') renderInvoices();
  if (page === 'new') renderNewForm();
  if (page === 'facility' && !mounted.facility) {
    mounted.facility = true;
    renderFacilityForm($('#facilityForm'), {
      db, me, types: HOTEL_TYPES,
      onSaved: f => { const was = setupDone(); facility = f; afterSetupChange(was); },
    });
  }
  if (page === 'branches' && !mounted.branches) {
    mounted.branches = true;
    renderBranches($('#branchesBox'), {
      db,
      onChange: list => { const was = setupDone(); branches = list; afterSetupChange(was); },
    });
  }
  window.scrollTo(0, 0);
}

/* ============ إنشاء حساب جديد (الفندق يسجّل بنفسه) ============ */

function openSignup() {
  document.body.classList.add('locked');
  const page = document.createElement('div');
  page.className = 'signup-page';
  page.innerHTML = `
    <div class="signup-inner">
      <header class="signup-head">
        <div class="auth-logo">${icon('washer')}</div>
        <div>
          <h1>إنشاء حساب أعمال في لاندريا</h1>
          <p>عبّوا بيانات منشأتكم كاملة، وأول فرع، وبيانات الدخول. بعدها تقدرون تطلبون على طول.</p>
        </div>
      </header>
      <form id="formSignup" novalidate>
        ${facilitySectionsHTML(HOTEL_TYPES)}
        <section class="card fac-card">
          <header class="card-head"><div><h3>3. الفرع</h3><p>المندوب يستلم الغسيل من هذا الفرع. تقدرون تضيفون فروع ثانية بعدين.</p></div></header>
          <div class="card-body">${branchFieldsHTML('su')}</div>
        </section>
        <section class="card fac-card">
          <header class="card-head"><div><h3>4. بيانات الدخول</h3><p>تدخلون فيها كل مرة.</p></div></header>
          <div class="card-body">
            <div class="form-grid">
              ${facField('username', 'اسم المستخدم', { req: true, ltr: true, max: 32, hint: 'إنجليزي صغير وأرقام', ph: 'hotel-name', auto: 'username' })}
              <span></span>
              ${facField('password', 'كلمة المرور', { req: true, type: 'password', ltr: true, max: 72, hint: '8 أحرف على الأقل', auto: 'new-password' })}
              ${facField('password2', 'تأكيد كلمة المرور', { req: true, type: 'password', ltr: true, max: 72, auto: 'new-password' })}
            </div>
          </div>
        </section>
        <p class="form-error" id="suError" hidden></p>
        <div class="fac-actions">
          <button type="button" class="link-btn" id="suBack">عندكم حساب؟ تسجيل الدخول</button>
          <button type="submit" class="btn btn-primary btn-lg">${icon('check')}إنشاء الحساب</button>
        </div>
      </form>
    </div>`;
  document.body.append(page);
  document.body.classList.remove('booting');
  const form = $('#formSignup', page);
  const picker = createMapPicker($('#suMap', page), $('#suCoords', page), $('#suLocate', page));
  picker.show();
  $('#suBack', page).onclick = () => location.reload();

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('#suError', page);
    const bad = m => { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
    const fac = readFacilityForm(form, HOTEL_TYPES);
    if (fac.error) return bad(fac.error);
    const br = readBranchFields(form, picker);
    if (br.error) return bad(br.error);
    const username = form.elements.username.value.trim().toLowerCase();
    const password = form.elements.password.value;
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) return bad(ERRORS.BAD_USERNAME);
    if (password.length < 8) return bad(ERRORS.BAD_PASSWORD);
    if (password !== form.elements.password2.value) return bad('كلمتين المرور مو متطابقة.');
    err.hidden = true;

    await busy(e.submitter, async () => {
      try {
        const { data, error } = await db.functions.invoke('manage-users', {
          body: { action: 'signup', username, password, facility: fac.row, branch: br.row },
        });
        if (error) {
          let code = '';
          try { code = (await error.context.json()).error; } catch { /* لا شيء */ }
          throw new Error(code || error.message);
        }
        if (!data?.profile) throw new Error('SERVER_ERROR');
        const { error: e2 } = await db.auth.signInWithPassword({ email: `${username}@${EMAIL_DOMAIN}`, password });
        if (e2) throw e2;
        toast('تم إنشاء الحساب ✓');
        location.hash = '#home';
        location.reload();
      } catch (ex) {
        bad(errText(ex));
      }
    });
  });
}

/* ============ التشغيل ============ */

initIcons();
$('#btnLogout').addEventListener('click', () => signOut(db));

function setConn(on) {
  const el = $('#conn');
  el.classList.toggle('on', on);
  el.textContent = on ? 'متصل' : 'غير متصل';
}

startApp({
  db,
  role: 'hotel',
  subtitle: 'بوابة الأعمال للفنادق',
  onSignup: openSignup,
  onReady: async profile => {
    me = profile;
    try {
      await Promise.all([loadSetup(), loadOrders(), loadInvoices()]);
    } catch (e) {
      toast(errText(e));
    }
    renderAll();
    window.addEventListener('hashchange', route);
    route();   // لو البيانات ناقصة يوديهم لصفحة المنشأة أو الفروع
    watchChanges(db, async () => { await Promise.all([loadOrders(), loadInvoices()]); renderAll(); }, setConn);
    setInterval(() => { if (!document.querySelector('dialog[open]')) renderAll(); }, 30 * 1000);
  },
});
