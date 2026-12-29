'use strict';
<html lang="ar" dir="rtl" data-i18n="1"></html>
/* =====================================================
   لاندريا — بوابة المنشآت (فنادق، شقق مفروشة، مطاعم، مستشفيات…)
   الرئيسية · طلبات الغسيل · طلب جديد · معلومات المنشأة · إدارة الفروع
   ===================================================== */

const db = makeClient('hotel');
const PAGES = ['home', 'orders', 'new', 'invoices', 'facility', 'branches'];

let me = null;
let people = new Map();  // id → اسم (للي يقدر يشوفهم: الحساب الرئيسي يشوف حسابات فروعه)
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
let branchView = null;   // الفرع المختار في الرئيسية للحساب الرئيسي (null = كل الفروع)

// حساب الفرع: يدخل على فرع واحد ويشوف طلباته بس
const isBranchUser = () => Boolean(me?.branch_id);
const orgId = () => me.org_id || me.id;
const activeBranches = () => branches.filter(b => b.active);
const viewBranch = () => (isBranchUser() ? me.branch_id : branchView);
// صلاحيات حساب الفرع (الحساب الرئيسي عنده كل شي)
const PERMS = {
  orders: ['الطلبات', 'يشوف الطلبات ويتابعها'],
  new: ['طلب جديد', 'يرسل طلبات ويلغيها'],
  invoices: ['الفواتير', 'يشوف الفواتير والمستحق'],
};
const PAGE_PERM = { orders: 'orders', new: 'new', invoices: 'invoices' };
// استقبال الطلبات: يفتحه فريق لاندريا من لوحة الإدارة (الحين مقفل، نجمع المنشآت أول)
const ordersOpen = () => settings.orders_open === true;
const can = p => (p !== 'new' || ordersOpen()) && (!isBranchUser() || (me.perms || []).includes(p));
const scoped = q => { const b = viewBranch(); return b ? q.eq('branch_id', b) : q; };

const TRACK = ['الطلب', 'الاستلام', 'الغسيل', 'التوصيل', 'تم'];
const TRACK_AT = { requested: 0, to_hotel: 1, to_laundry: 2, washing: 2, ready: 3, return_assigned: 3, out: 3, delivered: 5 };

/* ============ البيانات ============ */

async function loadOrders() {
  const [a, b, t] = await Promise.all([
    scoped(db.from('orders').select('*').is('delivered_at', null).is('cancelled_at', null)).order('id', { ascending: false }),
    scoped(db.from('orders').select('*').or('delivered_at.not.is.null,cancelled_at.not.is.null')).order('id', { ascending: false }).limit(50),
    scoped(db.from('orders').select('id', { count: 'exact', head: true }).is('cancelled_at', null)),
  ]);
  for (const r of [a, b, t]) if (r.error) throw r.error;
  active = a.data.map(rowToOrder);
  past = b.data.map(rowToOrder);
  totalCount = t.count || 0;
  notifyChanges();
}

async function loadSetup() {
  const [f, br, ty, st, pp] = await Promise.all([
    loadFacility(db, orgId()),
    loadBranches(db),
    db.from('price_items').select('id,name,sort').order('sort').order('id'),
    db.from('app_settings').select('*').eq('id', 1).maybeSingle(),
    db.from('profiles').select('id,name'),   // الحساب الرئيسي يشوف أسماء حسابات فروعه، وحساب الفرع يشوف نفسه
  ]);
  people = new Map((pp.data || []).map(p => [p.id, p.name]));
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

// الشارة: بانتظار الاستلام · قيد التوصيل (من الاستلام لين يوصل) · مكتمل · ملغي
function badgeOf(o) {
  const st = tripStatus(o);
  if (st === 'cancelled') return ['ملغي', 'off', 'x'];
  if (st === 'requested' || st === 'to_hotel') return ['بانتظار الاستلام', 'wait', 'truck'];
  if (st === 'delivered') return ['مكتمل', 'done', 'checkCircle'];
  return ['قيد التوصيل', 'deliv', 'truck'];
}
// مين سوّى الطلب. الطلبات القديمة (قبل حسابات الفروع) ما فيها اسم، وكلها من الحساب الرئيسي
function requesterOf(o) {
  const id = o.orderedBy;
  if (!id || id === orgId()) return 'الحساب الرئيسي';
  if (id === me.id) return me.name;
  return people.get(id) || 'حساب فرع';
}
const badgeHTML = o =>{ const [t, tone, ic] = badgeOf(o); return `<span class="badge ${tone}">${icon(ic)}${t}</span>`; };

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
    case 'cancelled': return ['الطلب ملغي', o.cancelReason === 'no_laundry' ? `ما توفرت مغسلة قريبة تستقبله حاليًا · ${fmtDateTime(o.cancelledAt)}` : fmtDateTime(o.cancelledAt)];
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
      ${can('new') ? `<p>لما يصير عندكم غسيل، اضغطوا «إنشاء طلب غسيل جديد».</p>
      <a class="btn btn-primary" href="#new">${icon('plusCircle')}إنشاء طلب غسيل جديد</a>` : '<p>استقبال الطلبات يبدأ قريب، وبنبلغكم أول ما يفتح.</p>'}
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
  const type = facilityTypeText(facility);
  if (isBranchUser()) {
    const myBranch = branches.find(b => b.id === me.branch_id);
    $('#welcomeSub').textContent = `حساب فرع – ${myBranch ? myBranch.name : type}`;
    $('#userName').textContent = me.name;
    $('#userTitle').textContent = 'حساب الفرع';
  } else {
    $('#welcomeSub').textContent = `حساب أعمال – ${type}`;
    $('#userName').textContent = facility?.contact_name || me.name;
    $('#userTitle').textContent = facility?.contact_title || '';
    // قائمة الفروع: الحساب الرئيسي يختار فرع ويشوف بياناته
    const sel = $('#branchView');
    const list = activeBranches();
    sel.hidden = false;   // مكان «متصل»: الحساب الرئيسي يختار الفرع
    sel.innerHTML = '<option value="">كل الفروع</option>'
      + list.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
    sel.value = branchView ? String(branchView) : '';
  }
  $('#urgentHint').textContent = `يرجع خلال ${settings.urgent_hours} ساعات أو أقل · سعره أعلى`;
}

function renderHome() {
  const count = keys => active.filter(o => keys.includes(tripStatus(o))).length;
  $('#stTotal').textContent = totalCount;
  $('#stWaiting').textContent = count(['requested', 'to_hotel']);
  $('#stUrgent').textContent = active.filter(o => o.urgent).length;
  $('#stDelivering').textContent = count(['out']);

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
    scoped(db.from('orders').select('id,delivered_at,items,amount,urgent,lines,branch_name,requested_at')
      .not('delivered_at', 'is', null)).order('delivered_at', { ascending: false }).limit(1000),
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
    ${card('checkCircle', 'green', 'جميع الفواتير المستحقة', s.totalOrders)}`;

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
// الفاتورة تصير «ضريبية» لما تنعبّى بيانات لاندريا (الاسم والرقم الضريبي) من لوحة الإدارة ← الأسعار
const taxInfoReady = () => Boolean(settings.company_name && /^3\d{13}3$/.test(settings.company_vat || ''));
// رمز QR حسب هيئة الزكاة (المرحلة الأولى): TLV بالـ base64 للاسم والرقم الضريبي والوقت والإجمالي والضريبة
function zatcaQrSvg(name, vatNo, ts, total, vatAmt) {
  if (typeof qrcode !== 'function') return '';
  const enc = new TextEncoder(), bytes = [];
  [[1, name], [2, vatNo], [3, new Date(ts).toISOString()], [4, total.toFixed(2)], [5, vatAmt.toFixed(2)]].forEach(([t, v]) => {
    const b = enc.encode(String(v));
    bytes.push(t, b.length, ...b);
  });
  const qr = qrcode(0, 'M');
  qr.addData(btoa(String.fromCharCode(...bytes)));
  qr.make();
  return qr.createSvgTag({ cellSize: 3, margin: 0, scalable: true });
}

// الفاتورة بشكلها المعتاد (ورقة طولية A4)
function invoiceDocHTML(m) {
  const [y, mo] = m.key.split('-').map(Number);
  const isCurrent = m.key === monthKey(Date.now());
  const issued = isCurrent ? Date.now() : new Date(y, mo, 0).getTime();   // آخر يوم في الشهر
  const no = `INV-${y}${pad(mo)}-${String(me.id).slice(0, 4).toUpperCase()}`;
  const priced = m.pending === 0;
  const taxReady = taxInfoReady();
  const sub = m.amount;
  const vat = Math.round(sub * VAT_RATE * 100) / 100;
  const branch = branches.find(b => b.id === viewBranch()) || activeBranches()[0];
  const f = facility || {};
  const money = v => (priced ? fmtMoney(v) : '—');
  const row = (label, value) => (value ? `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>` : '');

  return `
    <article class="invoice-doc" translate="no" lang="ar" dir="rtl">
      <header class="iv-head">
        <div class="iv-brand">
          <img class="iv-logo" src="../shared/brand/wordmark-blue.png" alt="لاندريا LUNDRIA" width="560" height="101">
          <div><span>Laundry in one click · خدمات الغسيل للأعمال</span></div>
        </div>
        <div class="iv-title">
          <h1>${taxReady ? 'فاتورة ضريبية' : 'فاتورة'}</h1>
          <span>${taxReady ? 'TAX INVOICE' : 'INVOICE'}</span>
        </div>
      </header>

      <dl class="iv-meta">
        ${row('رقم الفاتورة', no)}
        ${row('تاريخ الإصدار', fmtFull(issued).split(' · ')[0])}
        ${row('الفترة', monthName(m.key))}
        <div><dt>الحالة</dt><dd>${m.paid ? '<span class="badge done">مسددة</span>' : '<span class="badge wait">غير مسددة</span>'}</dd></div>
      </dl>

      ${taxReady ? `<section class="iv-party">
        <h2>من</h2>
        <dl>
          ${row('البائع', settings.company_name)}
          ${row('الرقم الضريبي', settings.company_vat)}
          ${row('رقم السجل التجاري', settings.company_cr)}
          ${row('العنوان', settings.company_address)}
        </dl>
      </section>` : ''}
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
          ${taxReady && priced ? `<div class="iv-qr" aria-label="رمز الفاتورة الضريبية">${zatcaQrSvg(settings.company_name, settings.company_vat, issued, sub + vat, vat)}</div>` : ''}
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

const setupDone = () => isBranchUser() || (facilityComplete(facility, true) && activeBranches().length > 0);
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

$('#branchView').addEventListener('change', async e => {
  branchView = e.target.value ? Number(e.target.value) : null;
  lastStatus = null;   // ما ننبه على تغيّر القائمة نفسها
  try { await Promise.all([loadOrders(), loadInvoices()]); } catch (ex) { toast(errText(ex)); }
  renderAll();
  if (currentPage() === 'new') renderNewForm();
});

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
  const canCancel = (st === 'requested' || st === 'to_hotel') && can('new');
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
      ${o.pickupWindow && o.pickupWindow !== 'any' ? `<div><dt>وقت الاستلام</dt><dd>${esc(PICKUP_WINDOW[o.pickupWindow] || '')}</dd></div>` : ''}
      <div><dt>طلبه</dt><dd>${esc(requesterOf(o))}</dd></div>
      ${d ? `<div><dt>المندوب</dt><dd>${esc(d.name)}${d.phone ? ` · <a href="${telHref(d.phone)}" dir="ltr">${esc(d.phone)}</a>` : ''}</dd></div>` : ''}
    </dl>
    ${o.lines?.length ? `
      <div class="od-lines table-wrap"><table class="table">
        <thead><tr><th>الصنف</th><th>العدد</th></tr></thead>
        <tbody>${o.lines.map(l => `<tr><td>${esc(l.name)}</td><td>${l.qty}</td></tr>`).join('')}</tbody>
      </table></div>` : ''}
    ${o.notes ? `<div class="task-line">${icon('clipboard')}<span>${esc(o.notes)}</span></div>` : ''}
    <div id="odIssues"></div>
    <footer class="dlg-foot">
      ${canCancel ? `<button type="button" class="btn btn-light" data-cancel="${o.id}">${icon('x')}إلغاء الطلب</button>` : ''}
      ${o.collectedAt && !o.cancelledAt ? `<button type="button" class="btn btn-light" data-issue="${o.id}">${icon('alert')}بلّغ عن نقص أو تلف</button>` : ''}
      ${o.lines?.length && can('new') && st !== 'requested' ? `<button type="button" class="btn btn-light" data-reorder="${o.id}">${icon('refresh')}اطلب نفس الطلب</button>` : ''}
      ${d?.phone ? `<a class="btn btn-light" href="${telHref(d.phone)}">${icon('phone')}اتصل بالمندوب</a>` : ''}
      <button type="button" class="btn btn-primary" data-close>إغلاق</button>
    </footer>`;
  loadIssues(o);
}

/* ---------- بلاغات النقص والتلف ---------- */
async function loadIssues(o) {
  const box = $('#odIssues');
  if (!box) return;
  const { data, error } = await db.from('order_issues').select('*').eq('order_id', o.id).order('created_at', { ascending: false });
  if (error || !data?.length) { box.innerHTML = ''; return; }   // الجدول ما انضاف للحين، أو ما فيه بلاغات
  box.innerHTML = issuesHTML(data, await issuePhotoUrls(db, data));
}

function openIssueForm(o) {
  let dlg = $('#dlgIssue');
  if (!dlg) {
    document.body.insertAdjacentHTML('beforeend', '<dialog id="dlgIssue" class="dialog"><div class="dialog-body" id="issueBody"></div></dialog>');
    dlg = $('#dlgIssue');
  }
  const items = (o.lines || []).map(l => l.name);
  $('#issueBody').innerHTML = `
    <form id="formIssue" novalidate>
      <header class="dlg-head"><h2>بلاغ عن الطلب #${o.id}</h2><p>وضّحوا المشكلة، وتوصل للمغسلة وفريق لاندريا.</p></header>
      <div class="field"><span>وش المشكلة؟</span>
        <div class="seg seg-wrap" role="radiogroup">${Object.entries(ISSUE_KIND).map(([k, t], i) => `<label class="seg-opt"><input type="radio" name="kind" value="${k}"${i ? '' : ' checked'}><span>${t}</span></label>`).join('')}</div></div>
      <div class="form-grid" style="margin-top:12px">
        <label class="field"><span>القطعة</span><select name="item" class="input"><option value="">—</option>${items.map(n => `<option value="${esc(n)}">${esc(n)}</option><option>${esc(n)}</option>`).join('')}</select></label>
        <label class="field"><span>العدد</span><input name="qty" class="input" dir="ltr" inputmode="numeric" maxlength="4" placeholder="1"></label>
      </div>
      <label class="field" style="margin-top:12px"><span>تفاصيل <span class="field-hint">اختياري</span></span><textarea name="note" class="input" rows="2" maxlength="500" placeholder="مثال: ناقص شرشفين من الطلب"></textarea></label>
      <label class="field" style="margin-top:12px"><span>صور <span class="field-hint">اختياري، حتى 3 صور</span></span>
        <input type="file" name="photos" accept="image/*" multiple class="input"></label>
      <p class="form-error" hidden></p>
      <footer class="dlg-foot">
        <button type="button" class="btn btn-light" data-iss-close>إلغاء</button>
        <button type="submit" class="btn btn-primary">${icon('check')}أرسل البلاغ</button>
      </footer>
    </form>`;
  const form = $('#formIssue');
  $('[data-iss-close]', form).onclick = () => dlg.close();
  form.onsubmit = async e => {
    e.preventDefault();
    const err = $('.form-error', form);
    const q = normDigits(form.qty.value).trim();
    if (q && !/^\d{1,4}$/.test(q)) { err.textContent = 'العدد لازم يكون رقم'; err.hidden = false; return; }
    const files = [...form.photos.files].slice(0, 3);
    await busy(e.submitter, async () => {
      try {
        const photos = [];
        for (const file of files) {
          const blob = await shrinkImage(file);
          const path = `${me.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
          const { error } = await db.storage.from('issue-files').upload(path, blob, { contentType: 'image/jpeg' });
          if (error) throw error;
          photos.push(path);
        }
        await rpc(db, 'hotel_report_issue', { p_order: o.id, p_kind: form.kind.value, p_item: form.item.value || null, p_qty: q ? Number(q) : null, p_note: form.note.value.trim() || null, p_photos: photos });
        dlg.close();
        toast('تم إرسال البلاغ ✓');
        loadIssues(o);
      } catch (ex) {
        err.textContent = /order_issues|hotel_report_issue|issue-files|bucket/i.test(String(ex?.message || '')) ? 'البلاغات تحتاج تحديث من فريق لاندريا، جرّبوا بعدين' : errText(ex);
        err.hidden = false;
      }
    });
  };
  dlg.showModal();
}

// تصغير الصورة قبل الرفع (JPEG، أقصى ضلع 1600)
async function shrinkImage(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
}

// «اطلب نفس الطلب»: نعبي الطلب الجديد بنفس الفرع والخدمة والكميات
function reorder(o) {
  qty.clear();
  for (const l of o.lines || []) if (l.item_id != null && types.some(t => t.id === l.item_id)) qty.set(l.item_id, String(l.qty));
  $('#dlgOrder').close();
  location.hash = '#new';
  setTimeout(() => {
    const sel = formNew.elements.branch;
    if (o.branchId && sel?.options && [...sel.options].some(x => x.value === String(o.branchId))) sel.value = String(o.branchId);
    if (formNew.elements.urgent) formNew.elements.urgent.value = o.urgent ? '1' : '0';
    renderTypes();
    toast('عبّينا الطلب بنفس الكميات، راجعوها وأرسلوا');
  }, 80);
}

$('#orderDetails').addEventListener('click', async e => {
  const findO = id => [...active, ...past].find(x => x.id === Number(id));
  const iss = e.target.closest('[data-issue]');
  if (iss) { const o = findO(iss.dataset.issue); if (o) openIssueForm(o); return; }
  const ro = e.target.closest('[data-reorder]');
  if (ro) { const o = findO(ro.dataset.reorder); if (o) reorder(o); return; }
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
          ${activeBranches().map(b => `<option value="${b.id}">${esc(b.name)} — ${esc(b.address)}</option>`).join('')}
        </select>
      </label>`;
    if (viewBranch()) formNew.elements.branch.value = String(viewBranch());
    else if (prev && activeBranches().some(b => String(b.id) === prev)) formNew.elements.branch.value = prev;
  }

  renderTypes();
}

// أنواع القطع: كل الأنواع ظاهرة، ويحددون عدد كل نوع
const qty = new Map();   // id → العدد (نص كما انكتب)

// رسمة لكل نوع (حسب الاسم)، والافتراضي قميص
const ITEM_ART = {
  bed: '<path class="f" d="M5 23v-9a3 3 0 0 1 3-3h16a3 3 0 0 1 3 3v9z"/><rect x="8" y="13" width="7" height="4" rx="1.5"/><rect x="17" y="13" width="7" height="4" rx="1.5"/><path d="M5 19h22M5 23v3M27 23v3"/>',
  pillow: '<path class="f" d="M7 9c3-1.6 15-1.6 18 0 1.7 3 1.7 11 0 14-3 1.6-15 1.6-18 0-1.7-3-1.7-11 0-14z"/><path d="M7 9 5 7M25 9l2-2M7 23l-2 2M25 23l2 2"/>',
  towels: '<rect class="f" x="5" y="17" width="22" height="7" rx="3.5"/><rect class="f" x="7" y="9" width="20" height="7" rx="3.5"/><path d="M9 20.5h11M11 12.5h10"/>',
  robe: '<path class="f" d="M11.5 4h9l6 5-3 5-2.5-1.2V28h-10V12.8L8.5 14l-3-5z"/><path d="m11.5 4 4.5 8 4.5-8M16 12v16M11 19h10"/>',
  table: '<path class="f" d="M4 11l4-4h16l4 4v8l-3 2-3-2-3 2-3-2-3 2-3-2-3 2-3-2z"/><path d="M4 11h24M11 21v5M21 21v5"/>',
  napkin: '<path class="f" d="M6 8h20v16H6z"/><path d="M6 8l20 16M16 8v6"/>',
  curtain: '<path d="M4 5h24"/><path class="f" d="M6 5h7c0 7-1.5 15 1 21H7C5 20 6 10 6 5zM26 5h-7c0 7 1.5 15-1 21h7c2-6 1-16 1-21z"/><path d="M7.5 16h5M19.5 16h5"/>',
  chair: '<path class="f" d="M10 4h12v11H10zM8 15h16v4H8z"/><path d="M9 19v9M23 19v9"/>',
  shirt: '<path class="f" d="M11 4 5 7l-2 6 4 1.5V28h18V14.5l4-1.5-2-6-6-3a5 5 0 0 1-10 0z"/><path d="M16 9v19M13 6.5 16 9l3-2.5"/>',
};
function itemArt(name) {
  const n = String(name || '');
  const k = /أسر|سرير/.test(n) ? 'bed' : /مخد/.test(n) ? 'pillow' : /منشف|مناشف/.test(n) ? 'towels'
    : /روب|برنس/.test(n) ? 'robe' : /طاول/.test(n) ? 'table' : /مناديل|منديل/.test(n) ? 'napkin'
    : /ستار|ستائر/.test(n) ? 'curtain' : /كراس|كرسي/.test(n) ? 'chair' : 'shirt';
  return `<svg class="art" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ITEM_ART[k]}</svg>`;
}

function renderTypes() {
  $('#noItems').innerHTML = types.length ? types.map(t => {
    const v = qty.get(t.id) || '';
    return `
    <div class="qty-card${toInt(v) > 0 ? ' on' : ''}" data-item="${t.id}">
      <span class="qty-art">${itemArt(t.name)}</span>
      <span class="qty-name">${esc(t.name)}</span>
      <div class="qty-step">
        <button type="button" class="qty-plus" data-q="1" aria-label="زيادة ${esc(t.name)}">${icon('plus')}</button>
        <input class="input" type="text" inputmode="numeric" dir="ltr" maxlength="4" value="${esc(v)}" placeholder="0" aria-label="عدد ${esc(t.name)}">
        <button type="button" class="qty-minus" data-q="-1" aria-label="إنقاص ${esc(t.name)}">${icon('minus')}</button>
      </div>
    </div>`;
  }).join('') : '<p class="muted-note">ما فيه أنواع قطع بعد.</p>';
  updateTotal();
}

// الأنواع اللي انكتب لها عدد (الصفر ينشال)
function readItems() {
  const out = [];
  for (const t of types) {
    const raw = (qty.get(t.id) || '').trim();
    if (!raw) continue;
    const n = toInt(raw);
    if (n !== 0) out.push({ item_id: t.id, qty: n });
  }
  return out;
}

function updateTotal() {
  const n = readItems().reduce((s, l) => s + (l.qty > 0 ? l.qty : 0), 0);
  $('#noTotal').textContent = n ? piecesText(n) : '0 قطعة';
}

function setQty(card, v) {
  qty.set(Number(card.dataset.item), v);
  card.classList.toggle('on', toInt(v) > 0);
  card.classList.remove('invalid');
  $('#noItems').classList.remove('invalid');
  $('#noError').hidden = true;
  updateTotal();
}

$('#noItems').addEventListener('click', e => {
  const b = e.target.closest('[data-q]');
  const card = b?.closest('[data-item]');
  if (!card) return;
  const cur = toInt(qty.get(Number(card.dataset.item)) || '0') || 0;
  const v = Math.min(9999, Math.max(0, cur + Number(b.dataset.q)));
  $('input', card).value = v ? v : '';
  setQty(card, v ? String(v) : '');
});
$('#noItems').addEventListener('input', e => {
  const card = e.target.closest('[data-item]');
  if (!card) return;
  const v = normDigits(e.target.value);
  if (v !== e.target.value) e.target.value = v;
  setQty(card, v);
});

formNew.addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('#noError');
  const show = m => { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  if (!branches.length) return show('أضيفوا فرع أول من «إدارة الفروع».');
  const lines = readItems();
  const bad = lines.filter(l => !(l.qty >= 1 && l.qty <= 9999));
  const errors = [];
  if (bad.length) errors.push({ el: $('#noItems'), msg: 'العدد لازم يكون رقم من 1 إلى 9999 (المحدد بالأحمر)' });
  else if (!lines.length) errors.push({ el: $('#noItems'), msg: 'حددوا عدد القطع، نوع واحد على الأقل' });
  const stop = showFieldErrors(formNew, errors, err);
  for (const l of bad) $(`#noItems [data-item="${l.item_id}"]`).classList.add('invalid');
  if (stop) return;

  const urgent = formNew.elements.urgent.value === '1';
  const waiting = active.find(o => tripStatus(o) === 'requested');
  if (waiting) {
    const ok = await confirmAsk('عندكم طلب بانتظار مندوب',
      `الطلب #${waiting.id} ما زال بانتظار مندوب. تبون ترسلون طلب ثاني منفصل؟`, 'أرسل طلب ثاني');
    if (!ok) return;
  }

  await busy(e.submitter, async () => {
    try {
      const args = {
        p_branch_id: Number(formNew.elements.branch.value),
        p_lines: lines,
        p_urgent: urgent,
        p_notes: formNew.elements.notes.value.trim(),
      };
      const pickup = formNew.elements.pickup?.value || 'any';
      let row;
      // وقت الاستلام (لو قاعدة البيانات ما تحدّثت للحين: نرسله ضمن الملاحظات)
      try { row = await rpc(db, 'hotel_create_order', { ...args, p_pickup: pickup }); } catch (ex) {
        if (!/hotel_create_order|p_pickup|PGRST202/i.test(String(ex?.message || ''))) throw ex;
        row = await rpc(db, 'hotel_create_order', { ...args, p_notes: [args.p_notes, pickup !== 'any' ? `وقت الاستلام: ${PICKUP_WINDOW[pickup]}` : ''].filter(Boolean).join(' · ') });
      }
      lastStatus?.set(row.id, 'requested');
      formNew.elements.notes.value = '';
      formNew.elements.urgent.value = '0';
      if (formNew.elements.pickup) formNew.elements.pickup.value = 'any';
      qty.clear();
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

/* ============ حسابات الفرع (الحساب الرئيسي يضيفها) ============ */

let buBranch = null;
let buUsers = [];

function genPass() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), b => chars[b % chars.length]).join('');
}

function ensureBranchUsersDialog() {
  if ($('#dlgBranchUsers')) return;
  document.body.insertAdjacentHTML('beforeend', `
    <dialog id="dlgBranchUsers" class="dialog dialog-lg">
      <div class="dialog-body">
        <header class="dlg-head">
          <h2 id="buTitle"></h2>
          <p>الحسابات هذي تدخل على الفرع بس: تطلب له، وتشوف طلباته وفواتيره. ما تقدر تعدّل بيانات المنشأة أو الفروع.</p>
        </header>
        <div id="buList" class="bu-list"></div>
        <div class="cred-box" id="buCreds" hidden></div>
        <footer class="dlg-foot bu-actions" id="buActions">
          <button type="button" class="btn btn-light" data-close>إغلاق</button>
          <button type="button" class="btn btn-primary" id="buAddBtn">${icon('plus')}إضافة حساب جديد</button>
        </footer>
        <form id="formBU" class="bu-form" novalidate hidden>
          <h3>إضافة حساب للفرع</h3>
          <div class="form-grid">
            ${facField('name', 'الاسم', { req: true, max: 80 })}
            ${facField('email', 'الإيميل', { req: true, ltr: true, mode: 'email', max: 150, hint: 'لاستعادة كلمة المرور', ph: 'name@company.com' })}
            ${facField('username', 'اسم المستخدم', { req: true, ltr: true, max: 32, hint: 'إنجليزي صغير وأرقام' })}
            ${facField('phone', 'الجوال', { ltr: true, mode: 'tel', max: 20, ph: '05xxxxxxxx' })}
            <label class="field full">
              <span>كلمة المرور * <span class="field-hint">8 أحرف على الأقل</span></span>
              <span class="input-row">
                <input name="password" type="password" class="input" dir="ltr" maxlength="72" autocomplete="new-password">
                <button type="button" class="btn btn-light btn-sm" data-gen>توليد</button>
              </span>
            </label>
            <div class="field full">
              <span>الصلاحيات * <span class="field-hint">وش يقدر يشوف ويسوي هذا الحساب</span></span>
              <div class="perm-opts">${Object.entries(PERMS).map(([k, [t, d]]) => `
                <label class="perm-opt"><input type="checkbox" name="perm" value="${k}" checked><span><b>${t}</b><small>${d}</small></span></label>`).join('')}
              </div>
            </div>
          </div>
          <p class="form-error" hidden></p>
          <footer class="dlg-foot">
            <button type="button" class="btn btn-light" data-bu-cancel>إلغاء</button>
            <button type="submit" class="btn btn-primary">${icon('plus')}إضافة الحساب</button>
          </footer>
        </form>
      </div>
    </dialog>`);
  const form = $('#formBU');
  $('#buAddBtn').onclick = () => showBUForm(true);
  $('[data-bu-cancel]', form).onclick = () => showBUForm(false);
  $('[data-gen]', form).onclick = () => { form.elements.password.value = genPass(); form.elements.password.type = 'text'; };
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const f = form.elements;
    const err = $('.form-error', form);
    const body = {
      action: 'branch_user_create',
      branch_id: buBranch.id,
      name: f.name.value.trim(),
      email: f.email.value.trim().toLowerCase(),
      username: f.username.value.trim().toLowerCase(),
      phone: normDigits(f.phone.value).trim(),
      password: f.password.value,
    };
    const errors = [];
    if (!body.name) errors.push({ name: 'name', msg: 'اكتبوا الاسم' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) errors.push({ name: 'email', msg: body.email ? 'الإيميل غير صحيح' : 'اكتبوا الإيميل' });
    if (!/^[a-z0-9._-]{3,32}$/.test(body.username)) errors.push({ name: 'username', msg: ERRORS.BAD_USERNAME });
    if (body.phone && !/^(05\d{8}|\+?9665\d{8})$/.test(body.phone)) errors.push({ name: 'phone', msg: 'رقم الجوال مثل 05xxxxxxxx' });
    if (body.password.length < 8) errors.push({ name: 'password', msg: ERRORS.BAD_PASSWORD });
    const perms = $$('input[name="perm"]:checked', form).map(x => x.value);
    if (!perms.length) errors.push({ el: $('.perm-opts', form), msg: 'اختاروا صلاحية وحدة على الأقل' });
    if (showFieldErrors(form, errors, err)) return;
    await busy(e.submitter, async () => {
      try {
        const res = await callFunction(db, body);
        if (perms.length < Object.keys(PERMS).length) await rpc(db, 'hotel_set_user_perms', { p_user: res.profile.id, p_perms: perms });
        showBranchCreds(body.username, body.password, `تم إنشاء حساب ${body.name} ✓`);
        form.reset();
        $$('input[name="perm"]', form).forEach(x => { x.checked = true; });
        f.password.type = 'password';
        showBUForm(false);
        await loadBranchUsers();
        $('#buCreds').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } catch (ex) {
        if (errCode(ex) === 'USERNAME_TAKEN') showFieldErrors(form, [{ name: 'username', msg: ERRORS.USERNAME_TAKEN }], err);
        else { err.textContent = errText(ex); err.hidden = false; }
      }
    });
  });
  $('#buList').addEventListener('click', async e => {
    const chip = e.target.closest('[data-perm]');
    if (chip) {
      const u = buUsers.find(x => x.id === chip.closest('[data-uid]').dataset.uid);
      if (!u) return;
      const set = new Set(u.perms || []);
      if (set.has(chip.dataset.perm)) set.delete(chip.dataset.perm); else set.add(chip.dataset.perm);
      if (!set.size) { toast('لازم يبقى للحساب صلاحية وحدة على الأقل'); return; }
      await busy(chip, async () => {
        try {
          await rpc(db, 'hotel_set_user_perms', { p_user: u.id, p_perms: [...set] });
          await loadBranchUsers();
          toast('تم تعديل الصلاحيات ✓');
        } catch (ex) { toast(errText(ex)); }
      });
      return;
    }
    const btn = e.target.closest('[data-bu]');
    if (!btn) return;
    const u = buUsers.find(x => x.id === btn.closest('[data-uid]').dataset.uid);
    if (!u) return;
    if (btn.dataset.bu === 'pass') {
      const ok = await confirmAsk('كلمة مرور جديدة', `نسوي كلمة مرور جديدة لحساب ${u.name}؟ القديمة ما تشتغل بعدها.`, 'سوّ كلمة مرور جديدة');
      if (!ok) return;
      const password = genPass();
      await busy(btn, async () => {
        try {
          await callFunction(db, { action: 'branch_user_update', id: u.id, password });
          showBranchCreds(u.username, password, `كلمة المرور الجديدة لحساب ${u.name}`);
        } catch (ex) { toast(errText(ex)); }
      });
    } else {
      if (u.active) {
        const ok = await confirmAsk('إيقاف الحساب', `إيقاف حساب ${u.name}؟ ما يقدر يدخل لين تفعّلونه.`, 'إيقاف');
        if (!ok) return;
      }
      await busy(btn, async () => {
        try {
          await callFunction(db, { action: 'branch_user_update', id: u.id, active: !u.active });
          await loadBranchUsers();
          toast(u.active ? `تم إيقاف حساب ${u.name}` : `تم تفعيل حساب ${u.name} ✓`);
        } catch (ex) { toast(errText(ex)); }
      });
    }
  });
}

// فتح/قفل نموذج الإضافة (لما ينفتح يختفي زر «إضافة حساب جديد»)
function showBUForm(open) {
  const form = $('#formBU');
  if (!open) { form.reset(); clearFieldErrors(form); $$('input[name="perm"]', form).forEach(x => { x.checked = true; }); form.elements.password.type = 'password'; }
  form.hidden = !open;
  $('#buActions').hidden = open;
  if (open) { form.scrollIntoView({ block: 'start', behavior: 'smooth' }); setTimeout(() => form.elements.name.focus({ preventScroll: true }), 250); }
}

function showBranchCreds(username, password, title) {
  const box = $('#buCreds');
  const msg = `${title}\nالرابط: ${location.href.split('#')[0]}\nاسم المستخدم: ${username}\nكلمة المرور: ${password}`;
  box.innerHTML = `<div>${esc(msg)}</div><button type="button" class="btn btn-light btn-sm mt">${icon('copy')}نسخ</button>`;
  box.hidden = false;
  $('button', box).onclick = () => copyText(msg);
}

async function loadBranchUsers() {
  const { data, error } = await db.from('profiles').select('*').eq('branch_id', buBranch.id).order('created_at');
  if (error) { toast(errText(error)); return; }
  buUsers = data;
  $('#buList').innerHTML = data.length ? `
    <div class="table-wrap"><table class="table">
      <thead><tr><th>الاسم</th><th>اسم المستخدم</th><th>الصلاحيات</th><th>الحالة</th><th></th></tr></thead>
      <tbody>${data.map(u => `
        <tr data-uid="${u.id}" class="${u.active ? '' : 'row-off'}">
          <td>${esc(u.name)}${u.phone ? `<div class="cell-sub" dir="ltr">${esc(u.phone)}</div>` : ''}</td>
          <td><span dir="ltr">${esc(u.username)}</span>${u.email ? `<div class="cell-sub" dir="ltr">${esc(u.email)}</div>` : ''}</td>
          <td><div class="perm-chips">${Object.entries(PERMS).map(([k, [t]]) => `
            <button type="button" class="perm-chip${(u.perms || []).includes(k) ? ' on' : ''}" data-perm="${k}" aria-pressed="${(u.perms || []).includes(k)}" title="اضغط لتشغيل أو إيقاف الصلاحية">${icon((u.perms || []).includes(k) ? 'check' : 'x')}${t}</button>`).join('')}
          </div></td>
          <td><span class="status-dot ${u.active ? '' : 'off'}">${u.active ? 'نشط' : 'موقوف'}</span></td>
          <td><div class="cell-actions">
            <button type="button" class="btn btn-light btn-sm" data-bu="pass">${icon('key')}كلمة مرور جديدة</button>
            <button type="button" class="btn btn-light btn-sm${u.active ? ' br-off' : ''}" data-bu="toggle">${icon('power')}${u.active ? 'إيقاف الحساب' : 'تفعيل الحساب'}</button>
          </div></td>
        </tr>`).join('')}</tbody>
    </table></div>` : '<p class="muted-note">ما فيه حسابات لهذا الفرع بعد. اضغطوا «إضافة حساب جديد».</p>';
}

function openBranchAccounts(b) {
  ensureBranchUsersDialog();
  buBranch = b;
  $('#buTitle').textContent = `حسابات ${b.name}`;
  $('#buCreds').hidden = true;
  showBUForm(false);
  $('#buList').innerHTML = '<p class="muted-note">جاري التحميل…</p>';
  $('#dlgBranchUsers').showModal();
  loadBranchUsers();
}

/* ============ التنقل ============ */

function currentPage() {
  const p = location.hash.slice(1);
  return PAGES.includes(p) ? p : 'home';
}

function route() {
  let page = currentPage();
  if ((isBranchUser() && SETUP_PAGES.includes(page)) || (PAGE_PERM[page] && !can(PAGE_PERM[page]))) {
    if (location.hash !== '#home') { location.hash = '#home'; return; }
    page = 'home';
  }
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
      onAccounts: openBranchAccounts,
    });
  }
  window.scrollTo(0, 0);
}

/* ============ التشغيل ============ */

initIcons();
$('#btnLogout').addEventListener('click', () => signOut(db));

function setConn(on) {
  const el = $('#conn');
  if (!el) return;
  el.classList.toggle('on', on);
  el.textContent = on ? 'متصل' : 'غير متصل';
}

startApp({
  db,
  role: 'hotel',
  subtitle: 'بوابة الأعمال للمنشآت',
  onSignup: () => openSignupPage({ db, kind: 'hotel' }),
  onReady: async profile => {
    me = profile;
    document.body.classList.toggle('branch-user', isBranchUser());
    const applyPerms = () => {
      for (const p of Object.keys(PERMS)) document.body.classList.toggle(`no-${p}`, !can(p));
      $('#ordersClosed').hidden = ordersOpen();
    };
    applyPerms();
    try {
      await Promise.all([loadSetup(), loadOrders(), loadInvoices()]);
    } catch (e) {
      toast(errText(e));
    }
    applyPerms();   // بعد ما توصل الإعدادات (هل الطلبات مفتوحة)
    renderAll();
    window.addEventListener('hashchange', route);
    route();   // لو البيانات ناقصة يوديهم لصفحة المنشأة أو الفروع
    watchChanges(db, async () => { await Promise.all([loadOrders(), loadInvoices()]); renderAll(); }, setConn);
    setInterval(() => { if (!document.querySelector('dialog[open]')) renderAll(); }, 30 * 1000);
  },
});
