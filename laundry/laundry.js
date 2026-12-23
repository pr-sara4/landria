'use strict';
/* =====================================================
   لاندريا — صفحة المغسلة
   البيانات في Supabase وتتحدث لحظيًا بين كل الأجهزة
   (الأدوات المشتركة في shared/common.js)
   كل مغسلة تشوف طلباتها بس (الطلب يروح لأقرب مغسلة لفرع المنشأة): تستلم وتجهّز
   وتطبع الفاتورة اللي يمسحها المندوب، أو ترفض الطلب فيروح لمغسلة ثانية.
   ===================================================== */

// الفترات بين المراحل (للإحصائيات)
const STEP_NAMES = ['انتظار قبل الغسيل', 'الغسيل', 'الكوي والتغليف', 'انتظار المندوب'];

const PAGES = ['orders', 'dashboard', 'history', 'accounts', 'facility'];

// حالة الواجهة
const state = {
  range: 7,
  search: '',
  histSearch: '',
  views: { income: 'chart', customers: 'chart', daily: 'chart', stages: 'chart', agents: 'chart' },
};

const db = makeClient('admin');
let me = null;          // حساب المغسلة الحالي
let orders = [];        // كل الطلبات
let profiles = [];      // مناديب المغسلة
let priceItems = [];    // أنواع القطع (الأسعار تتحدد من داشبورد لاندريا)
let settings = { urgent_hours: 6, urgent_multiplier: 1.5 };
let lastSync = 0;       // آخر updated_at وصلنا
let lastFull = 0;       // آخر تحميل كامل
let facilityReady = false;

/* ============ البيانات ============ */

const findOrder = id => orders.find(o => o.id === id);
const inLaundry = o => o.stage != null;                             // وصل المغسلة
const isActive = o => o.stage != null && o.stage < BOARD_STAGES;    // قيد التجهيز (في اللوحة)
const isDone = o => o.stage >= BOARD_STAGES;                        // جاهز (انطبعت فاتورته) أو استلمه المندوب
const isWaiting = o => o.stage === 3;                               // جاهز وبانتظار المندوب
const isIncoming = o => o.source === 'hotel' && o.stage == null && !o.cancelledAt;
const drivers = () => profiles.filter(p => p.role === 'driver');

function upsertRows(rows) {
  for (const r of rows) {
    const o = rowToOrder(r);
    const i = orders.findIndex(x => x.id === o.id);
    // طلب رفضناه وراح لمغسلة ثانية: يطلع من عندنا
    if (me && r.laundry_id && r.laundry_id !== me.id) { if (i !== -1) orders.splice(i, 1); continue; }
    if (i === -1) orders.push(o); else orders[i] = o;
    if (o.updatedAt > lastSync) lastSync = o.updatedAt;
  }
}

async function loadAllOrders() {
  const all = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    const { data, error } = await db.from('orders').select('*').order('id').range(from, from + size - 1);
    if (error) throw error;
    all.push(...data);
    if (data.length < size) break;
  }
  orders = [];
  lastSync = 0;
  upsertRows(all);
  lastFull = Date.now();
}

// نجيب بس اللي تغيّر من آخر مرة (والتحميل الكامل كل 10 دقائق عشان المحذوف من أجهزة ثانية)
async function syncOrders() {
  if (Date.now() - lastFull > 10 * MIN) { await loadAllOrders(); return; }
  const since = new Date((lastSync || Date.now()) - 15 * 1000).toISOString();
  const { data, error } = await db.from('orders').select('*').gte('updated_at', since).order('updated_at');
  if (error) throw error;
  upsertRows(data);
}

async function loadProfiles() {
  const { data, error } = await db.from('profiles').select('*').order('created_at');
  if (error) throw error;
  profiles = data;
}

async function loadTypes() {
  const [t, s] = await Promise.all([
    db.from('price_items').select('id,name,sort').order('sort').order('id'),
    db.from('app_settings').select('*').eq('id', 1).maybeSingle(),
  ]);
  if (t.error) throw t.error;
  priceItems = t.data;
  if (s.data) settings = s.data;
}

// فيه طلبات انحسب لها مبلغ؟ (الأسعار تتحدد من لاندريا، وقبلها نخفي الأرباح)
const hasPrices = () => orders.some(o => o.amount != null);

// تنفيذ إجراء على الطلب: يعطّل الزر، يحدّث الطلب، ويعرض رسالة
function run(btn, fn, okMsg) {
  return busy(btn, async () => {
    try {
      const row = await fn();
      if (row && row.id) upsertRows([row]);
      renderAll();
      if (okMsg) toast(typeof okMsg === 'function' ? okMsg(rowToOrder(row)) : okMsg);
      return row || true;
    } catch (e) {
      toast(errText(e));
      if (['STALE', 'BAD_STATE'].includes(errCode(e))) {
        await syncOrders().catch(() => {});
        renderAll();
      }
      return null;
    }
  });
}

function matches(o, q) {
  if (!q) return true;
  return norm(`${o.id} #${o.id} ${o.customer} ${o.agent} ${o.pickupAgent} ${o.returnDriverName}`).includes(q);
}

/* ============ التنقل بين الصفحات ============ */

function currentPage() {
  const p = location.hash.slice(1);
  return PAGES.includes(p) ? p : 'orders';
}

// المغسلة ما تقدر تستخدم الصفحة لين تكمّل بياناتها وتضيف فرع (الطلبات تتوزع حسب موقع الفروع)
let myFacility = null;
let myBranches = [];
const setupDone = () => facilityComplete(myFacility, true) && myBranches.some(b => b.active);

function renderSetup() {
  const done = setupDone();
  document.body.classList.toggle('setup-mode', !done);
  const bar = $('#setupBar');
  bar.hidden = done;
  if (done) return;
  const fOk = facilityComplete(myFacility, true);
  const bOk = myBranches.some(b => b.active);
  bar.innerHTML = `
    <div>
      <b>أهلاً فيكم في لاندريا 👋</b>
      <p>قبل ما توصلكم الطلبات، كمّلوا بيانات المغسلة كاملة وأضيفوا فرع واحد على الأقل. الطلبات تروح لأقرب فرع مغسلة لموقع العميل.</p>
    </div>
    <ol class="setup-steps">
      <li class="${fOk ? 'ok' : ''}"><a href="#facility">${icon(fOk ? 'checkCircle' : 'building')}بيانات المغسلة</a></li>
      <li class="${bOk ? 'ok' : ''}"><a href="#facility" data-scroll="branchesTitle">${icon(bOk ? 'checkCircle' : 'pin')}الفروع</a></li>
    </ol>`;
}

document.addEventListener('click', e => {
  const l = e.target.closest('[data-scroll]');
  if (!l) return;
  e.preventDefault();
  document.getElementById(l.dataset.scroll)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

function afterSetupChange(wasDone) {
  renderSetup();
  if (!wasDone && setupDone()) {
    toast('اكتملت بيانات المغسلة ✓ الطلبات بتوصلكم الحين');
    location.hash = '#orders';
  }
}

function route() {
  let page = currentPage();
  if (!setupDone() && page !== 'facility') {
    if (location.hash !== '#facility') { location.hash = '#facility'; return; }
    page = 'facility';
  }
  PAGES.forEach(p => { $(`#page-${p}`).hidden = p !== page; });
  $$('.nav a').forEach(a => a.classList.toggle('active', a.dataset.page === page));
  hideTip();
  renderAll();
  window.scrollTo(0, 0);
  if (page === 'accounts') loadProfiles().then(renderAccounts).catch(e => toast(errText(e)));
  if (page === 'facility' && !facilityReady) {
    facilityReady = true;
    renderFacilityForm($('#facilityForm'), {
      db, me, types: null,
      onSaved: f => { const was = setupDone(); myFacility = f; afterSetupChange(was); },
    });
    renderBranches($('#facilityBranches'), {
      db,
      onChange: list => { const was = setupDone(); myBranches = list; afterSetupChange(was); },
    });
  }
}

function renderAll() {
  updateChrome();
  renderSetup();
  const page = currentPage();
  if (page === 'orders') { renderBoard(); loadIssuesBox(); }
  else if (page === 'dashboard') renderDashboard();
  else if (page === 'history') renderHistory();
  else if (page === 'accounts') renderAccounts();
}

// الأشياء المشتركة: عدد الطلبات في القائمة + أسماء المناديب للاقتراح
function updateChrome() {
  $('#navActiveCount').textContent = orders.filter(o => isActive(o) || isIncoming(o)).length;

  const agents = [...new Set([
    ...drivers().filter(d => d.active).map(d => d.name),
    ...orders.flatMap(o => [o.agent, o.pickupAgent]),
  ].filter(Boolean))];
  const list = $('#agentList');
  list.replaceChildren(...agents.map(a => { const op = document.createElement('option'); op.value = a; return op; }));
}

/* ============ بلاغات المنشآت (نقص أو تلف) على طلبات المغسلة ============ */
let issuesBusy = false;
async function loadIssuesBox() {
  const box = $('#issuesBox');
  if (!box || issuesBusy) return;
  issuesBusy = true;
  try {
    const { data, error } = await db.from('order_issues').select('*').eq('status', 'open').order('created_at', { ascending: false }).limit(50);
    if (error || !data?.length) { box.hidden = true; box.innerHTML = ''; return; }   // الجدول ما انضاف للحين، أو ما فيه بلاغات
    data.forEach(i => { i._order = i.order_id; });
    box.innerHTML = issuesHTML(data, await issuePhotoUrls(db, data), true, 'بلاغات المنشآت المفتوحة');
    box.hidden = false;
  } finally { issuesBusy = false; }
}
document.addEventListener('click', async e => {
  const b = e.target.closest('#issuesBox [data-resolve]');
  if (!b) return;
  try { if (await resolveIssue(db, b.dataset.resolve)) loadIssuesBox(); } catch (ex) { toast(errText(ex)); }
});

/* ============ صفحة الطلبات (المراحل) ============ */

/* ============ الخانات الأربع فوق صفحة الطلبات ============ */
let countView = 'prep';   // prep = لوحة المراحل، والباقي قائمة
const isCompleted = o => o.stage > 3;   // استلمه المندوب
const COUNT_BOXES = [
  { key: 'all', label: 'جميع الطلبات', icon: 'clipboard', test: o => !o.cancelledAt && (inLaundry(o) || isIncoming(o)) },
  { key: 'done', label: 'الطلبات المكتملة', icon: 'check', test: o => !o.cancelledAt && isCompleted(o) },
  { key: 'prep', label: 'قيد التجهيز', icon: 'clock', test: o => !o.cancelledAt && isActive(o) },
  { key: 'ready', label: 'الطلبات الجاهزة', icon: 'truck', test: o => !o.cancelledAt && isWaiting(o) },
];
const countStatus = o => o.stage == null ? 'في الطريق للمغسلة' : isActive(o) ? STAGES[o.stage].name : isWaiting(o) ? 'جاهز' : 'مكتمل';

function renderCounts() {
  $('#orderCounts').innerHTML = COUNT_BOXES.map(b => `
    <button type="button" class="stat" data-count="${b.key}" aria-pressed="${b.key === countView}">
      <div class="stat-icon">${icon(b.icon)}</div>
      <div class="stat-label">${b.label}</div>
      <div class="stat-value">${orders.filter(b.test).length}</div>
    </button>`).join('');

  const box = COUNT_BOXES.find(b => b.key === countView);
  const prep = countView === 'prep';
  $('#board').hidden = !prep;
  $('#countList').hidden = prep;
  if (prep) return;
  const q = norm(state.search);
  const list = orders.filter(o => box.test(o) && matches(o, q)).sort((a, b) => b.id - a.id);
  $('#countList').innerHTML = !list.length
    ? '<p class="muted-note">لا توجد طلبات</p>'
    : `<div class="table-wrap"><table class="table">
      <thead><tr><th>الطلب</th><th>العميل</th><th>القطع</th><th>الحالة</th></tr></thead>
      <tbody>${list.slice(0, 200).map(o => `
        <tr><td><span class="pill">#${o.id}</span></td><td>${esc(o.customer)}</td><td>${o.items ?? '—'}</td><td><span class="chip">${countStatus(o)}</span></td></tr>`).join('')}
      </tbody></table></div>
      ${list.length > 200 ? `<p class="table-note">يظهر أحدث 200 طلب من ${list.length}</p>` : ''}`;
}
$('#orderCounts').addEventListener('click', e => {
  const b = e.target.closest('[data-count]');
  if (!b) return;
  countView = b.dataset.count;
  renderCounts();
});

function renderBoard() {
  renderCounts();
  const all = orders.filter(isActive);
  const incoming = orders.filter(isIncoming);
  const waiting = orders.filter(isWaiting).length;
  $('#ordersSub').innerHTML = all.length || incoming.length || waiting
    ? `قيد التجهيز الآن: ${all.length}`
      + (waiting ? ` · <a href="#history">جاهز بانتظار المندوب: ${waiting}</a>` : '')
      + (incoming.length ? ` · في الطريق من المنشآت: ${incoming.length}` : '')
    : 'لا توجد طلبات حالية. طلبات المنشآت تظهر هنا أول ما تنطلب.';

  const q = norm(state.search);
  const now = Date.now();
  renderIncoming(incoming.filter(o => matches(o, q)), incoming.length);

  const active = all.filter(o => matches(o, q));
  $('#board').innerHTML = STAGES.slice(0, BOARD_STAGES).map((stage, i) => {
    // المستعجل أول، وبعدها الأقدم
    const list = active.filter(o => o.stage === i)
      .sort((a, b) => (b.urgent - a.urgent) || (a.times[i] - b.times[i]));
    const body = list.length
      ? list.map(o => orderCard(o, now)).join('')
      : `<div class="col-empty">${q ? 'لا توجد نتائج' : stage.empty}</div>`;
    return `
      <section class="col" aria-label="${stage.name}">
        <header class="col-head">
          <span class="col-dot s${i}"></span>
          <h2>${stage.name}</h2>
          <span class="col-count">${list.length}</span>
        </header>
        <div class="col-body">${body}</div>
      </section>`;
  }).join('') + deliveredColumn(q);
}

// العمود الرابع: الجاهز ينتظر هنا، ولما يستلمه المندوب يضغطون الزر ويصير «تم التسليم»
function deliveredColumn(q) {
  const waiting = orders.filter(o => !o.cancelledAt && isWaiting(o) && matches(o, q)).sort((a, b) => a.id - b.id);
  const all = orders.filter(o => !o.cancelledAt && isCompleted(o));
  const list = all.filter(o => matches(o, q)).sort((a, b) => b.id - a.id);
  const card = (o, foot) => `
      <article class="order-card" data-id="${o.id}">
        <div class="oc-top"><span class="oc-id">#${o.id}</span></div>
        <div class="oc-name">${esc(o.customer)}</div>
        <div class="oc-meta">${itemsMeta(o)}</div>
        ${foot}
      </article>`;
  const body = [
    ...waiting.map(o => card(o, '<button class="btn btn-primary btn-sm" data-act="handover">استلمه المندوب</button>')),
    ...list.slice(0, 20).map(o => card(o, '<span class="chip">تم التسليم</span>')),
  ].join('') || `<div class="col-empty">${q ? 'لا توجد نتائج' : 'ما فيه طلبات'}</div>`;
  return `
    <section class="col" aria-label="تم التسليم">
      <header class="col-head">
        <span class="col-dot" style="background: var(--blue-600)"></span>
        <h2>تم التسليم</h2>
        <span class="col-count">${list.length}</span>
      </header>
      <div class="col-body">${body}</div>
    </section>`;
}

// نوع العميل حسب ما سجّل: فندق / شقق مفروشة / مطعم
const customerChip = o => `<span class="chip">${icon('building')}${esc(typeLabel(o.customerType))}</span>`;

// شارة «مستعجل» مع موعد الرجوع، وتصير «متأخر» إذا عدّى الوقت
function urgentChip(o, withDue = true) {
  if (!o.urgent) return '';
  const due = withDue ? urgentDue(o, settings.urgent_hours) : null;
  if (!due) return `<span class="chip urgent">${icon('bolt')}مستعجل</span>`;
  const late = Date.now() > due && !(o.stage >= 3);
  return `<span class="chip urgent${late ? ' late' : ''}" title="يرجع قبل ${fmtDateTime(due)}">${icon('bolt')}${late ? 'متأخر' : `قبل ${fmtTime(due)}`}</span>`;
}

// الأصناف والمبلغ (المبلغ يظهر بس إذا تحددت الأسعار)
function itemsMeta(o) {
  return `
    <span>${icon('shirt')}${piecesText(o.items)}</span>
    ${o.amount != null ? `<span>${icon('tag')}${fmtMoney(o.amount)}</span>` : ''}`;
}
const linesBlock = o => (o.lines?.length ? `<div class="oc-lines">${esc(linesDetail(o))}</div>` : '');

function orderCard(o, now) {
  const s = o.stage;
  const hotel = o.source === 'hotel';
  const last = s === BOARD_STAGES - 1;   // آخر مرحلة: الزر يجهّز الطلب ويطبع الفاتورة
  return `
    <article class="order-card${o.urgent ? ' is-urgent' : ''}" data-id="${o.id}">
      <div class="oc-top">
        <span class="oc-tags"><span class="oc-id">#${o.id}</span>${hotel ? customerChip(o) : ''}${urgentChip(o)}</span>
        <span title="وقت الاستلام: ${esc(fmtDateTime(o.times[0]))}">منذ ${fmtDur(now - o.times[0])}</span>
      </div>
      <div class="oc-name">${esc(o.customer)}${o.branchName ? ` <span class="muted">· ${esc(o.branchName)}</span>` : ''}</div>
      <div class="oc-meta">
        ${itemsMeta(o)}
        ${o.agent ? `<span>${icon('truck')}${esc(o.agent)}</span>` : ''}
      </div>
      ${linesBlock(o)}
      ${o.notes ? `<div class="oc-notes">${esc(o.notes)}</div>` : ''}
      <div class="oc-progress" role="img" aria-label="المرحلة ${s + 1} من ${BOARD_STAGES}">
        ${STAGES.slice(0, BOARD_STAGES).map((_, i) => `<span class="${i <= s ? 'on' : ''}"></span>`).join('')}
      </div>
      <div class="oc-stage-time">في هذه المرحلة منذ ${fmtDur(now - o.times[s])}</div>
      <div class="oc-actions">
        <button class="btn btn-primary btn-sm" data-act="next">${last ? icon('printer') : ''}${STAGES[s].action}</button>
        ${priceItems.length ? `<button class="icon-btn" data-act="lines" title="تعديل القطع" aria-label="تعديل القطع">${icon('clipboard')}</button>` : ''}
        ${s > 0 ? `<button class="icon-btn" data-act="back" title="إرجاع للمرحلة السابقة" aria-label="إرجاع للمرحلة السابقة">${icon('undo')}</button>` : ''}
      </div>
    </article>`;
}

$('#board').addEventListener('click', e => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const o = findOrder(Number(btn.closest('[data-id]').dataset.id));
  if (!o) return;

  const act = btn.dataset.act;
  if (act === 'handover') { openHandover(o); return; }
  if (act === 'next') {
    if (o.stage === BOARD_STAGES - 1) { markReady(btn, o); return; }
    run(btn, () => rpc(db, 'admin_advance', { p_id: o.id, p_from: o.stage }),
      x => `الطلب #${x.id} ← ${STAGES[x.stage].name}`);
  } else if (act === 'lines') {
    openLines(o);
  } else if (act === 'back') {
    run(btn, () => rpc(db, 'admin_back', { p_id: o.id, p_from: o.stage }),
      x => `تم إرجاع الطلب #${x.id} إلى «${STAGES[x.stage].name}»`);
  }
});

// «جاهز»: الطلب يطلع من اللوحة وتنطبع فاتورته
async function markReady(btn, o) {
  const row = await run(btn, () => rpc(db, 'admin_advance', { p_id: o.id, p_from: BOARD_STAGES - 1 }),
    x => `الطلب #${x.id} جاهز ✓ — حط الفاتورة على الغسيل`);
  if (row && row.id) printInvoice(findOrder(row.id));
}

$('#orderSearch').addEventListener('input', e => { state.search = e.target.value; renderBoard(); });

/* ============ طلبات المنشآت قبل وصولها للمغسلة ============ */

function renderIncoming(list, total) {
  const box = $('#incoming');
  box.hidden = !total;
  if (!total) { box.innerHTML = ''; return; }
  list.sort((a, b) => (b.urgent - a.urgent) || (a.requestedAt - b.requestedAt));
  box.innerHTML = `
    <header class="incoming-head">
      ${icon('building')}
      <h2>طلبات المنشآت قبل وصولها للمغسلة</h2>
      <span class="col-count">${list.length}</span>
    </header>
    <div class="incoming-list">
      ${list.length ? list.map(incomingCard).join('') : '<div class="col-empty">لا توجد نتائج</div>'}
    </div>`;
}

function incomingCard(o) {
  const st = tripStatus(o);
  const line = {
    requested: `${icon('clock')}بانتظار مندوب يقبل الطلب · ${ago(o.requestedAt)}`,
    to_hotel: `${icon('truck')}${esc(o.agent)} قبل الطلب وفي الطريق للعميل`,
    to_laundry: `${icon('truck')}${esc(o.agent)} استلم الغسيل وجاي للمغسلة`,
  }[st];
  return `
    <article class="order-card${o.urgent ? ' is-urgent' : ''}" data-id="${o.id}">
      <div class="oc-top">
        <span class="oc-tags"><span class="oc-id">#${o.id}</span>${customerChip(o)}${urgentChip(o, false)}</span>
        <span>${fmtDateTime(o.requestedAt)}</span>
      </div>
      <div class="oc-name">${esc(o.customer)}${o.branchName ? ` <span class="muted">· ${esc(o.branchName)}</span>` : ''}</div>
      <div class="oc-meta">${itemsMeta(o)}${o.pickupWindow && o.pickupWindow !== 'any' ? `<span>${icon('clock')}الاستلام: ${esc(PICKUP_WINDOW[o.pickupWindow] || '')}</span>` : ''}</div>
      ${linesBlock(o)}
      ${o.notes ? `<div class="oc-notes">${esc(o.notes)}</div>` : ''}
      <div class="oc-trip">${line}</div>
      <div class="oc-actions">
        <button class="btn ${st === 'to_laundry' ? 'btn-primary' : 'btn-light'} btn-sm" data-inc="receive">${icon('check')}وصل المغسلة</button>
        ${st !== 'to_laundry' ? `<button class="btn btn-light btn-sm inc-reject" data-inc="cancel" title="رفض الطلب">${icon('x')}رفض</button>` : ''}
      </div>
    </article>`;
}

$('#incoming').addEventListener('click', async e => {
  const btn = e.target.closest('[data-inc]');
  if (!btn) return;
  const o = findOrder(Number(btn.closest('[data-id]').dataset.id));
  if (!o) return;
  if (btn.dataset.inc === 'receive') {
    run(btn, () => rpc(db, 'receive_at_laundry', { p_id: o.id }),
      x => `الطلب #${x.id} وصل المغسلة ← ${STAGES[0].name}`);
  } else {
    const ok = await confirmAsk('رفض الطلب', `ترفض الطلب #${o.id} من ${o.customer}؟ بيروح تلقائيًا لأقرب مغسلة ثانية، ويختفي من عندكم ومن عند مناديبكم.`, 'رفض الطلب');
    if (!ok) return;
    run(null, async () => {
      try { return await rpc(db, 'laundry_reject', { p_id: o.id }); } catch (ex) {
        // قاعدة البيانات ما تحدّثت بعد: نرجع للإلغاء القديم
        if (/laundry_reject|PGRST202/.test(`${ex.code} ${ex.message}`)) return rpc(db, 'admin_cancel', { p_id: o.id });
        throw ex;
      }
    }, x => (x.cancelledAt ? `تم إلغاء الطلب #${x.id} (ما فيه مغسلة ثانية قريبة)` : `رفضتوا الطلب #${x.id} وراح لمغسلة ثانية`));
  }
});

/* ============ تعديل القطع (لو العدد اختلف عن طلب العميل) ============ */

let linesOrderId = null;
let linesOriginal = 0;

function openLines(o) {
  linesOrderId = o.id;
  linesOriginal = o.items;
  const qty = new Map((o.lines || []).map(l => [Number(l.item_id), l.qty]));
  // لو فيه نوع انشال من القائمة بعد الطلب، نعرضه عشان ما يضيع
  const rows = [
    ...priceItems.map(p => ({ id: p.id, name: p.name })),
    ...(o.lines || []).filter(l => !priceItems.some(p => p.id === Number(l.item_id)))
      .map(l => ({ id: Number(l.item_id), name: l.name, gone: true })),
  ];
  $('#linesTitle').textContent = `تعديل القطع — الطلب #${o.id}`;
  $('#linesSub').textContent = `${o.customer} · العميل طلب ${piecesText(o.items)}. عدّلوا لو العدد الفعلي مختلف.`;
  $('#linesList').innerHTML = rows.map(r => `
    <div class="line-row" data-item="${r.id}">
      <span class="line-name">${esc(r.name)}${r.gone ? ' <span class="muted">(انشال من القائمة)</span>' : ''}</span>
      <div class="stepper sm">
        <button type="button" data-q="1" aria-label="زيادة">${icon('plus')}</button>
        <input class="input" type="text" inputmode="numeric" dir="ltr" maxlength="4" value="${qty.get(r.id) || 0}" aria-label="عدد ${esc(r.name)}">
        <button type="button" data-q="-1" aria-label="إنقاص">${icon('minus')}</button>
      </div>
    </div>`).join('');
  $('#linesError').hidden = true;
  updateLinesSum();
  $('#dlgLines').showModal();
  $('#linesList input')?.select();
}

function readLines() {
  return $$('#linesList .line-row').map(r => ({
    item_id: Number(r.dataset.item),
    qty: toInt($('input', r).value),
  }));
}

function updateLinesSum() {
  const lines = readLines();
  const bad = lines.some(l => Number.isNaN(l.qty));
  const pieces = lines.reduce((s, l) => s + (l.qty || 0), 0);
  $$('#linesList .line-row').forEach((r, i) => r.classList.toggle('on', lines[i].qty > 0));
  const diff = pieces && pieces !== linesOriginal ? `<small>العميل طلب ${linesOriginal}</small>` : '';
  $('#linesSum').innerHTML = bad
    ? '<span>اكتب أرقام صحيحة</span>'
    : `<span>المجموع${diff}</span><b>${pieces ? piecesText(pieces) : '0 قطعة'}</b>`;
}

$('#linesList').addEventListener('click', e => {
  const b = e.target.closest('[data-q]');
  if (!b) return;
  const input = $('input', b.closest('.line-row'));
  input.value = Math.min(9999, Math.max(0, (toInt(input.value) || 0) + Number(b.dataset.q)));
  updateLinesSum();
});
$('#linesList').addEventListener('input', updateLinesSum);

$('#formLines').addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('#linesError');
  const lines = readLines();
  if (lines.some(l => Number.isNaN(l.qty) || l.qty > 9999)) { err.textContent = 'اكتب أرقام صحيحة (من 0 إلى 9999).'; err.hidden = false; return; }
  const picked = lines.filter(l => l.qty > 0).map(l => ({ item_id: l.item_id, qty: l.qty }));
  if (!picked.length) { err.textContent = 'اكتب عدد القطع لنوع واحد على الأقل.'; err.hidden = false; return; }
  err.hidden = true;

  const o = findOrder(linesOrderId);
  if (!o) return;
  await busy(e.submitter, async () => {
    try {
      const row = await rpc(db, 'admin_set_lines', { p_id: o.id, p_lines: picked });
      upsertRows([row]);
      $('#dlgLines').close();
      renderAll();
      toast(`تم حفظ القطع: ${piecesText(row.items)} ✓`);
    } catch (ex) {
      err.textContent = errText(ex);
      err.hidden = false;
    }
  });
});

/* ============ الفاتورة (تنطبع لما الطلب يجهز) ============ */

// الرمز اللي يمسحه المندوب في التطبيق: laundria:order:<رقم الطلب>
function qrSvg(text) {
  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch {
    return '';
  }
}

function printInvoice(o) {
  if (!o) return;
  const code = qrSvg(`laundria:order:${o.id}`);
  const priced = o.amount != null && o.lines?.every(l => l.price != null);
  const lines = o.lines?.length ? `
    <table class="inv-lines">
      <thead><tr><th>النوع</th><th>العدد</th>${priced ? '<th>السعر</th><th>المجموع</th>' : ''}</tr></thead>
      <tbody>${o.lines.map(l => `
        <tr><td>${esc(l.name)}</td><td>${l.qty}</td>${priced ? `<td>${fmtNum(l.price)}</td><td>${fmtNum(l.price * l.qty)}</td>` : ''}</tr>`).join('')}
      </tbody>
    </table>` : '';
  $('#printArea').innerHTML = `
    <div class="inv">
      <div class="inv-brand"><img src="../shared/brand/wordmark-blue.png" alt="لاندريا LUNDRIA"></div>
      <div class="inv-title">بيان الطلب</div>
      ${code ? `<div class="inv-qr">${code}</div>` : ''}
      <div class="inv-no">#${o.id}</div>
      ${o.urgent ? '<div class="inv-urgent">مستعجل</div>' : ''}
      <div class="inv-row"><span>العميل</span><b>${esc(o.customer)}</b></div>
      ${o.branchName ? `<div class="inv-row"><span>الفرع</span><b>${esc(o.branchName)}</b></div>` : ''}
      <div class="inv-row"><span>عدد القطع</span><b>${o.items}</b></div>
      <div class="inv-row"><span>الاستلام</span><b>${fmtFull(o.times[0])}</b></div>
      ${o.times[3] ? `<div class="inv-row"><span>جاهز</span><b>${fmtFull(o.times[3])}</b></div>` : ''}
      ${lines}
      ${o.amount != null ? `<div class="inv-total"><span>الإجمالي</span><b>${fmtMoney(o.amount)}</b></div>` : ''}
      ${o.notes ? `<div class="inv-notes">ملاحظات: ${esc(o.notes)}</div>` : ''}
      <div class="inv-foot">المندوب يمسح الرمز وقت الاستلام</div>
    </div>`;
  window.print();
}

/* ============ التسليم للمندوب (يدوي، لين يشتغل المسح في تطبيق المناديب) ============ */

let handoverId = null;

function openHandover(o) {
  handoverId = o.id;
  const hotel = o.source === 'hotel';
  const f = $('#formHandover').elements;
  $('#handoverInfo').textContent = `الطلب #${o.id} — ${o.customer} · ${piecesText(o.items)}`;
  $('#handoverNameField').hidden = hotel;
  $('#handoverDriverField').hidden = !hotel;
  $('#handoverError').hidden = true;
  if (hotel) {
    const list = drivers().filter(d => d.active || d.id === o.returnDriverId);
    f.driver.innerHTML = '<option value="">— اختر المندوب —</option>'
      + list.map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join('');
    f.driver.value = o.returnDriverId || '';
  } else {
    f.pickup.value = o.agent;
  }
  $('#dlgHandover').showModal();
  if (hotel) f.driver.focus(); else f.pickup.select();
}

$('#formHandover').addEventListener('submit', async e => {
  e.preventDefault();
  const o = findOrder(handoverId);
  if (!o) return;
  const f = e.target.elements;
  const hotel = o.source === 'hotel';
  const args = hotel
    ? { p_id: o.id, p_driver: f.driver.value || null }
    : { p_id: o.id, p_name: f.pickup.value.trim() };
  if (hotel ? !args.p_driver : !args.p_name) {
    const err = $('#handoverError');
    err.textContent = hotel ? 'اختر المندوب اللي استلم الطلب.' : 'اكتب اسم المندوب المستلم.';
    err.hidden = false;
    return;
  }
  const row = await run(e.submitter, () => rpc(db, 'admin_handover', args),
    x => `تم تسليم الطلب #${x.id} للمندوب ${x.pickupAgent} ✓`);
  if (row) $('#dlgHandover').close();
});

/* ============ لوحة الإحصائيات ============ */

function renderDashboard() {
  hideTip();
  const root = $('#dashBody');
  const known = orders.filter(inLaundry);
  const allDone = known.filter(isDone);
  $('#dashFilters').hidden = !known.length;

  if (!known.length) {
    root.innerHTML = `
      <div class="card empty">
        <div class="empty-icon">${icon('chart')}</div>
        <h3>لا توجد بيانات بعد</h3>
        <p>تظهر الإحصائيات بعد أول طلب يجهز.</p>
      </div>`;
    return;
  }

  const N = state.range;
  const today = startOfDay(Date.now());
  const from = addDays(today, -(N - 1));
  const to = addDays(today, 1);
  const inRange = ts => ts >= from && ts < to;
  const readyAt = o => o.times[3];

  const done = allDone.filter(o => inRange(readyAt(o)));
  const active = known.filter(isActive);
  const prepAvg = avg(done.map(o => o.times[3] - o.times[0]));
  const pieces = done.reduce((s, o) => s + o.items, 0);

  // ---- الأرباح (تظهر بس بعد ما تتحدد الأسعار من لاندريا) ----
  const priced = hasPrices();
  const money = list => list.reduce((s, o) => s + (o.amount || 0), 0);
  const income = money(done);

  // ---- البطاقات ----
  const tile = (ic, label, value) => `
    <div class="stat">
      <div class="stat-icon">${icon(ic)}</div>
      <div class="stat-label">${label}</div>
      <div class="stat-value">${value}</div>
    </div>`;

  const stats = `
    <div class="stats">
      ${priced ? tile('tag', 'أرباح الطلبات', `${fmtNum(income)}<small>ر.س</small>`) : ''}
      ${tile('washer', 'مرات الغسيل (طلبات جاهزة)', done.length)}
      ${tile('timer', 'متوسط وقت التجهيز', fmtDurHTML(prepAvg))}
      ${tile('shirt', 'القطع المغسولة', pieces)}
      ${tile('layers', 'قيد التجهيز الآن', active.length)}
    </div>`;

  // ---- يوميًا: الطلبات والأرباح ----
  const labelEvery = N <= 7 ? 1 : N <= 30 ? 5 : 15;
  const days = [];
  for (let i = 0; i < N; i++) {
    const s = addDays(from, i), e = addDays(from, i + 1);
    const d = new Date(s);
    const isToday = s === today;
    const showLabel = (N - 1 - i) % labelEvery === 0;
    const list = done.filter(o => readyAt(o) >= s && readyAt(o) < e);
    days.push({
      count: list.length,
      income: money(list),
      label: showLabel ? (N <= 7 ? (isToday ? 'اليوم' : WEEKDAYS_SHORT[d.getDay()]) : fmtDate(s)) : '',
      tipLabel: isToday ? `اليوم ${fmtDate(s)}` : `${WEEKDAYS[d.getDay()]} ${fmtDate(s)}`,
    });
  }

  // ---- متوسط كل مرحلة ----
  const steps = STEP_NAMES.map((label, i) => ({
    label,
    value: avg(done.map(o => o.times[i + 1] - o.times[i]).filter(Number.isFinite)),
  }));

  // ---- حسب المندوب ----
  const counts = new Map();
  done.forEach(o => { const a = o.agent || '—'; counts.set(a, (counts.get(a) || 0) + 1); });
  const agents = topRows([...counts].map(([label, value]) => ({ label, value })));

  // ---- الأرباح حسب العميل ----
  const byCustomer = new Map();
  done.filter(o => o.amount != null).forEach(o => byCustomer.set(o.customer, (byCustomer.get(o.customer) || 0) + o.amount));
  const customers = topRows([...byCustomer].map(([label, value]) => ({ label, value })));

  const none = '<p class="muted-note">لا توجد طلبات جاهزة في هذه الفترة</p>';
  const noMoney = '<p class="muted-note">ما فيه طلبات انحسب سعرها في هذه الفترة.</p>';

  const incomeCard = chartCard('income', 'الأرباح يوميًا', `آخر ${N} يوم · بالريال`,
    income ? columnChart(days.map(d => ({ value: d.income, label: d.label, tipLabel: d.tipLabel })), fmtMoney) : noMoney,
    income ? dataTable(['اليوم', 'الأرباح'], days.map(d => [d.tipLabel, fmtMoney(d.income)])) : noMoney,
    'span-2');

  const customersCard = chartCard('customers', 'الأرباح حسب العميل', 'مين أكثر عميل يدخّل',
    customers.length ? hbarChart(customers, fmtMoney) : noMoney,
    customers.length ? dataTable(['العميل', 'الأرباح'], customers.map(c => [c.label, fmtMoney(c.value)])) : noMoney);

  const agentsCard = chartCard('agents', 'الطلبات حسب المندوب', 'عدد الطلبات التي أحضرها كل مندوب',
    done.length ? hbarChart(agents, v => String(v)) : none,
    done.length ? dataTable(['المندوب', 'عدد الطلبات'], agents.map(a => [a.label, a.value])) : none,
    priced ? '' : 'span-2');

  const dailyCard = chartCard('daily', 'الطلبات الجاهزة يوميًا', `آخر ${N} يوم`,
    columnChart(days.map(d => ({ value: d.count, label: d.label, tipLabel: d.tipLabel }))),
    dataTable(['اليوم', 'الطلبات الجاهزة'], days.map(d => [d.tipLabel, d.count])),
    'span-2');

  const stagesCard = chartCard('stages', 'متوسط الوقت في كل مرحلة', 'وين يروح الوقت عادةً',
    done.length ? hbarChart(steps, fmtDur) : none,
    done.length ? dataTable(['المرحلة', 'متوسط الوقت'], steps.map(s => [s.label, fmtDur(s.value)])) : none,
    'span-2');

  // ---- آخر الطلبات الجاهزة ----
  const recent = [...done].sort((a, b) => readyAt(b) - readyAt(a)).slice(0, 6);
  const recentCard = `
    <section class="card">
      <header class="card-head">
        <div><h3>آخر الطلبات الجاهزة</h3></div>
        <a class="link-btn" href="#history">عرض السجل كاملًا</a>
      </header>
      <div class="card-body flush">
        ${recent.length ? `
          <div class="table-wrap"><table class="table">
            <thead><tr><th>الطلب</th><th>العميل</th><th>القطع</th>${priced ? '<th>المبلغ</th>' : ''}<th>وقت التجهيز</th><th>جاهز</th></tr></thead>
            <tbody>${recent.map(o => `
              <tr>
                <td><span class="pill">#${o.id}</span></td>
                <td>${esc(o.customer)}</td>
                <td>${o.items}</td>
                ${priced ? `<td>${o.amount != null ? fmtMoney(o.amount) : '—'}</td>` : ''}
                <td>${fmtDur(o.times[3] - o.times[0])}</td>
                <td>${fmtDateTime(o.times[3])}</td>
              </tr>`).join('')}
            </tbody>
          </table></div>` : none}
      </div>
    </section>`;

  root.innerHTML = `${stats}<div class="dash-grid">${priced ? incomeCard + customersCard : ''}${agentsCard}${dailyCard}${stagesCard}</div>${recentCard}`;
}

// أعلى 5 + «آخرون»
function topRows(rows) {
  rows.sort((a, b) => b.value - a.value);
  if (rows.length <= 6) return rows;
  const rest = rows.slice(5).reduce((s, a) => s + a.value, 0);
  return [...rows.slice(0, 5), { label: 'آخرون', value: rest }];
}

function chartCard(key, title, sub, chartHTML, tableHTML, extraClass = '') {
  const asTable = state.views[key] === 'table';
  return `
    <section class="card ${extraClass}">
      <header class="card-head">
        <div><h3>${title}</h3><p>${sub}</p></div>
        <button class="link-btn" data-view-toggle="${key}">
          ${asTable ? `${icon('chart')}عرض كرسم` : `${icon('table')}عرض كجدول`}
        </button>
      </header>
      <div class="card-body">${asTable ? tableHTML : chartHTML}</div>
    </section>`;
}

// تقريب أعلى قيمة في المحور لرقم مرتب
function niceScale(max, ticks = 4) {
  if (max <= 0) return { top: 4, step: 1 };
  const raw = max / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  const step = Math.max(1, Math.ceil((n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag));
  return { top: Math.ceil(max / step) * step, step };
}

// رسم أعمدة (عمود لكل يوم). fmt: صيغة القيمة في التلميح
function columnChart(points, fmt = ordersText) {
  const max = Math.max(0, ...points.map(p => p.value));
  const { top, step } = niceScale(max);
  const ticks = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  let peak = -1;
  if (max > 0) points.forEach((p, i) => { if (p.value === max) peak = i; }); // آخر أعلى قيمة

  return `
    <div class="colchart">
      <div class="cc-y" aria-hidden="true">${ticks.map(v => `<span style="bottom:${(v / top) * 100}%">${fmtNum(v)}</span>`).join('')}</div>
      <div class="cc-plot">
        ${ticks.map(v => `<i class="cc-gl${v === 0 ? ' base' : ''}" style="bottom:${(v / top) * 100}%"></i>`).join('')}
        <div class="cc-bars">
          ${points.map((p, i) => `
            <div class="cc-slot" tabindex="0"
                 data-tip-value="${esc(fmt(p.value))}" data-tip-label="${esc(p.tipLabel)}"
                 aria-label="${esc(`${p.tipLabel}: ${fmt(p.value)}`)}">
              <div class="cc-bar" style="height:${(p.value / top) * 100}%">${i === peak ? `<span class="cc-cap">${fmtNum(Math.round(p.value))}</span>` : ''}</div>
            </div>`).join('')}
        </div>
      </div>
      <div class="cc-x" aria-hidden="true">${points.map(p => `<span><b>${esc(p.label)}</b></span>`).join('')}</div>
    </div>`;
}

// رسم أشرطة أفقية
function hbarChart(rows, fmt) {
  const max = Math.max(0, ...rows.filter(r => Number.isFinite(r.value)).map(r => r.value));
  return `<div class="hbars">${rows.map(r => {
    const ok = Number.isFinite(r.value);
    const p = ok && max > 0 ? r.value / max : 0;
    const val = ok ? fmt(r.value) : '—';
    return `
      <div class="hb-row" tabindex="0" data-tip-value="${esc(val)}" data-tip-label="${esc(r.label)}" aria-label="${esc(`${r.label}: ${val}`)}">
        <span class="hb-label" title="${esc(r.label)}">${esc(r.label)}</span>
        <span class="hb-track">
          <span class="hb-bar" style="width:calc((100% - 96px) * ${p.toFixed(4)})"></span>
          <span class="hb-val">${esc(val)}</span>
        </span>
      </div>`;
  }).join('')}</div>`;
}

function dataTable(headers, rows) {
  return `
    <div class="table-wrap"><table class="table">
      <thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
}

$('#rangeSeg').addEventListener('click', e => {
  const btn = e.target.closest('[data-range]');
  if (!btn) return;
  state.range = Number(btn.dataset.range);
  $$('#rangeSeg button').forEach(b => b.classList.toggle('active', b === btn));
  renderDashboard();
});

$('#dashBody').addEventListener('click', e => {
  const t = e.target.closest('[data-view-toggle]');
  if (t) {
    const key = t.dataset.viewToggle;
    state.views[key] = state.views[key] === 'table' ? 'chart' : 'table';
    renderDashboard();
  }
});

/* ============ التلميح (Tooltip) ============ */

const tip = $('#tooltip');

function showTip(el) {
  const strong = document.createElement('strong');
  strong.textContent = el.dataset.tipValue;
  const label = document.createElement('span');
  label.textContent = el.dataset.tipLabel;
  tip.replaceChildren(strong, label);
  tip.hidden = false;

  const anchor = el.querySelector('.cc-bar, .hb-bar') || el;
  const r = anchor.getBoundingClientRect();
  const isH = anchor.classList.contains('hb-bar');
  let x = isH ? r.left : r.left + r.width / 2; // في الأشرطة الأفقية: عند نهاية الشريط (يسار)
  const half = tip.offsetWidth / 2;
  x = Math.min(Math.max(x, half + 8), window.innerWidth - half - 8);
  tip.style.left = `${x}px`;
  tip.style.top = `${r.top}px`;
}
function hideTip() { tip.hidden = true; }

document.addEventListener('pointerover', e => {
  const el = e.target.closest('[data-tip-value]');
  if (el) showTip(el);
});
document.addEventListener('pointerout', e => {
  const el = e.target.closest('[data-tip-value]');
  if (el && !el.contains(e.relatedTarget)) hideTip();
});
document.addEventListener('focusin', e => {
  const el = e.target.closest('[data-tip-value]');
  if (el) showTip(el); else hideTip();
});
window.addEventListener('scroll', hideTip, { passive: true });

/* ============ السجل (الطلبات الجاهزة) ============ */

function statusCell(o) {
  if (o.stage === 3) {
    const sub = o.source === 'hotel' && o.returnDriverId
      ? `<div class="cell-sub">${icon('truck')} ${esc(o.returnDriverName)} قبل التوصيل</div>` : '';
    return `<span class="chip">بانتظار المندوب</span>${sub}`;
  }
  const hotelNote = o.source !== 'hotel' ? ''
    : o.deliveredAt
      ? `<div class="cell-sub">${icon('building')} سُلّم للعميل ${fmtDateTime(o.deliveredAt)}</div>`
      : `<div class="cell-sub">${icon('truck')} في الطريق للعميل</div>`;
  return `<div>استلمه ${esc(o.pickupAgent || '—')}</div><div class="cell-sub">${fmtDateTime(o.times[4])}</div>${hotelNote}`;
}

function renderHistory() {
  const all = orders.filter(isDone);
  const waiting = all.filter(isWaiting).length;
  $('#historySub').textContent = all.length
    ? `بانتظار المندوب: ${waiting} · استلمها المندوب: ${all.length - waiting}`
    : 'لا توجد طلبات جاهزة بعد';

  const q = norm(state.histSearch);
  // اللي بانتظار المندوب أول، وبعدها الأحدث
  const list = all.filter(o => matches(o, q))
    .sort((a, b) => (a.stage - b.stage) || (b.times[3] - a.times[3]));
  const LIMIT = 200;
  const body = $('#historyBody');

  if (!all.length) {
    body.innerHTML = `
      <div class="empty">
        <div class="empty-icon">${icon('clock')}</div>
        <h3>السجل فارغ</h3>
        <p>كل طلب يجهز وتنطبع فاتورته يظهر هنا، لين يستلمه المندوب.</p>
      </div>`;
    return;
  }
  if (!list.length) {
    body.innerHTML = '<p class="muted-note">لا توجد نتائج مطابقة للبحث</p>';
    return;
  }

  const priced = hasPrices();
  body.innerHTML = `
    <div class="table-wrap"><table class="table">
      <thead><tr>
        <th>الطلب</th><th>العميل</th><th>القطع</th>${priced ? '<th>المبلغ</th>' : ''}<th>أحضره</th>
        <th>جاهز</th><th>وقت التجهيز</th><th>الحالة</th><th></th>
      </tr></thead>
      <tbody>${list.slice(0, LIMIT).map(o => `
        <tr data-id="${o.id}">
          <td><span class="pill">#${o.id}</span>${o.urgent ? `<div class="cell-sub">${urgentChip(o, false)}</div>` : ''}</td>
          <td>${esc(o.customer)}${o.branchName ? `<div class="cell-sub">${esc(o.branchName)}</div>` : ''}</td>
          <td>${o.items}</td>
          ${priced ? `<td>${o.amount != null ? fmtMoney(o.amount) : '—'}</td>` : ''}
          <td>${esc(o.agent || '—')}</td>
          <td>${fmtDateTime(o.times[3])}</td>
          <td>${fmtDur(o.times[3] - o.times[0])}</td>
          <td>${statusCell(o)}</td>
          <td><div class="cell-actions">
            <button class="icon-btn" data-hist="print" title="طباعة الفاتورة مرة ثانية" aria-label="طباعة الفاتورة">${icon('printer')}</button>
            ${o.stage === 3 ? `
              <button class="icon-btn" data-hist="handover" title="سلّم للمندوب يدويًا" aria-label="سلّم للمندوب">${icon('truck')}</button>
              ${priceItems.length ? `<button class="icon-btn" data-hist="lines" title="تعديل القطع" aria-label="تعديل القطع">${icon('clipboard')}</button>` : ''}` : ''}
            <button class="icon-btn" data-hist="back" title="${o.stage === 3 ? 'إرجاع إلى «كوي وتغليف»' : 'إرجاع إلى «بانتظار المندوب»'}" aria-label="إرجاع مرحلة">${icon('undo')}</button>
          </div></td>
        </tr>`).join('')}
      </tbody>
    </table></div>
    ${list.length > LIMIT ? `<p class="table-note">يظهر أحدث ${LIMIT} طلب من ${list.length}. استخدم البحث أو التصدير لرؤية الباقي.</p>` : ''}`;
}

$('#historyBody').addEventListener('click', e => {
  const btn = e.target.closest('[data-hist]');
  if (!btn) return;
  const o = findOrder(Number(btn.closest('[data-id]').dataset.id));
  if (!o) return;
  const act = btn.dataset.hist;
  if (act === 'print') printInvoice(o);
  else if (act === 'handover') openHandover(o);
  else if (act === 'lines') openLines(o);
  else if (act === 'back') {
    run(btn, () => rpc(db, 'admin_back', { p_id: o.id, p_from: o.stage }),
      x => `الطلب #${x.id} رجع إلى «${STAGES[x.stage].name}»`);
  }
});

$('#historySearch').addEventListener('input', e => { state.histSearch = e.target.value; renderHistory(); });

// تصدير السجل كملف CSV يفتح في Excel
$('#btnExport').addEventListener('click', () => {
  const done = orders.filter(isDone).sort((a, b) => a.times[3] - b.times[3]);
  if (!done.length) { toast('لا توجد طلبات جاهزة للتصدير'); return; }

  const iso = ts => { if (!ts) return ''; const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const head = ['رقم الطلب', 'النوع', 'الخدمة', 'العميل', 'الفرع', 'عدد القطع', 'تفاصيل القطع', 'المبلغ (ر.س)', 'المندوب (أحضره)', 'المندوب (استلمه)',
    'وقت الاستلام', 'جاهز في', 'استلمه المندوب في', 'سُلّم للعميل في', 'وقت التجهيز (دقيقة)', 'ملاحظات'];
  const rows = done.map(o => [
    o.id, o.source === 'hotel' ? typeLabel(o.customerType) : 'حضوري', o.urgent ? 'مستعجل' : 'عادي', o.customer, o.branchName, o.items,
    linesDetail(o), o.amount ?? '',
    o.agent, o.pickupAgent,
    iso(o.times[0]), iso(o.times[3]), iso(o.times[4]), iso(o.deliveredAt),
    Math.round((o.times[3] - o.times[0]) / MIN), o.notes,
  ]);
  const cell = c => {
    let s = String(c ?? '');
    if (typeof c === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // حماية من تنفيذ المعادلات في Excel
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `سجل-المغسلة-${iso(Date.now()).slice(0, 10)}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

/* ============ المناديب ============ */

function renderAccounts() {
  const root = $('#accountsBody');
  const drv = drivers();
  const activeCount = id => orders.filter(o =>
    !o.cancelledAt && !o.deliveredAt && o.source === 'hotel'
    && ((o.stage == null && o.pickupDriverId === id) || (o.stage >= 3 && o.returnDriverId === id))).length;

  const actions = p => `
    <div class="cell-actions">
      <button class="icon-btn" data-acc="edit" title="تعديل البيانات" aria-label="تعديل البيانات">${icon('edit')}</button>
      <button class="icon-btn" data-acc="pass" title="كلمة مرور جديدة" aria-label="كلمة مرور جديدة">${icon('key')}</button>
      <button class="icon-btn" data-acc="toggle" title="${p.active ? 'إيقاف الحساب' : 'تفعيل الحساب'}" aria-label="${p.active ? 'إيقاف الحساب' : 'تفعيل الحساب'}">${icon('power')}</button>
    </div>`;
  const status = p => `<span class="status-dot ${p.active ? '' : 'off'}">${p.active ? 'نشط' : 'موقوف'}</span>`;

  const table = drv.length ? `
    <div class="table-wrap"><table class="table">
      <thead><tr><th>المندوب</th><th>اسم المستخدم</th><th>الجوال</th><th>مهام جارية</th><th>الحالة</th><th></th></tr></thead>
      <tbody>${drv.map(p => `
        <tr data-pid="${p.id}" class="${p.active ? '' : 'row-off'}">
          <td>${esc(p.name)}</td>
          <td><span dir="ltr">${esc(p.username)}</span></td>
          <td>${p.phone ? `<span dir="ltr">${esc(p.phone)}</span>` : '—'}</td>
          <td>${activeCount(p.id)}</td>
          <td>${status(p)}</td>
          <td>${actions(p)}</td>
        </tr>`).join('')}
      </tbody>
    </table></div>` : `
    <div class="empty">
      <div class="empty-icon">${icon('truck')}</div>
      <h3>لا يوجد مناديب بعد</h3>
      <p>أضف المندوب، وأرسل له بيانات الدخول لتطبيق المناديب. يشوف طلبات مغسلتكم بس.</p>
      <button class="btn btn-primary" data-new-account="driver">${icon('plus')}إضافة مندوب</button>
    </div>`;

  root.innerHTML = `
    <section class="card">
      <header class="card-head">
        <div><h3>حسابك</h3><p>حساب المغسلة اللي تدخل فيه هذي الصفحة.</p></div>
      </header>
      <div class="card-body links">
        <div class="copy-row">
          <span class="lbl">اسم المستخدم</span>
          <code>${esc(me?.username || '')}</code>
          <button class="btn btn-light btn-sm" id="btnMyPass">${icon('key')}تغيير كلمة مروري</button>
        </div>
      </div>
    </section>
    <section class="card">
      <header class="card-head">
        <div><h3>المناديب</h3><p>يدخلون بهذي الحسابات في تطبيق المناديب، ويشوفون طلبات مغسلتكم بس. أول واحد يقبل ياخذ الطلب.</p></div>
      </header>
      <div class="card-body flush">${table}</div>
    </section>`;
}

$('#page-accounts').addEventListener('click', async e => {
  const nb = e.target.closest('[data-new-account]');
  if (nb) { openAccount(nb.dataset.newAccount); return; }
  const cp = e.target.closest('[data-copy]');
  if (cp) { copyText(cp.dataset.copy); return; }
  if (e.target.closest('#btnMyPass')) { openPassword(null); return; }

  const btn = e.target.closest('[data-acc]');
  if (!btn) return;
  const p = profiles.find(x => x.id === btn.closest('[data-pid]').dataset.pid);
  if (!p) return;
  if (btn.dataset.acc === 'edit') openAccount(p.role, p);
  else if (btn.dataset.acc === 'pass') openPassword(p);
  else {
    if (p.active) {
      const ok = await confirmAsk('إيقاف الحساب',
        `إيقاف حساب «${p.name}»؟ ما يقدر يدخل ولا يشوف أي طلب لين تفعّله مرة ثانية.`, 'إيقاف');
      if (!ok) return;
    }
    await busy(btn, async () => {
      try {
        const res = await manageUsers({ action: 'update', id: p.id, active: !p.active });
        Object.assign(p, res.profile);
        renderAccounts();
        toast(p.active ? `تم تفعيل حساب ${p.name} ✓` : `تم إيقاف حساب ${p.name}`);
      } catch (ex) { toast(errText(ex)); }
    });
  }
});

async function manageUsers(body) {
  const { data, error } = await db.functions.invoke('manage-users', { body });
  if (error) {
    let code = '';
    try { code = (await error.context.json()).error; } catch { /* لا شيء */ }
    throw new Error(code || error.message);
  }
  return data;
}

document.addEventListener('click', e => {
  const g = e.target.closest('[data-gen-pass]');
  if (g) g.parentElement.querySelector('input').value = genPassword();
});

// ---- نافذة إضافة / تعديل حساب ----
let accEditing = null;   // الحساب اللي نعدله (null = جديد)
let accRole = 'hotel';

function openAccount(role, p = null) {
  accRole = role;
  accEditing = p;
  const form = $('#formAccount');
  const f = form.elements;
  form.reset();
  const isHotel = false;   // المغسلة تضيف مناديب بس
  $('#accTitle').textContent = p ? `تعديل ${p.name}` : 'إضافة مندوب';
  $('#accSub').textContent = p
    ? `اسم المستخدم: ${p.username}`
    : 'المندوب يدخل بهذي البيانات في تطبيق المناديب.';
  $('#accNameLabel').textContent = 'اسم المندوب *';
  $$('[data-create-only]', form).forEach(el => { el.hidden = Boolean(p); });
  $$('[data-hotel-only]', form).forEach(el => { el.hidden = !isHotel || Boolean(p); });
  $$('[data-driver-only]', form).forEach(el => { el.hidden = isHotel; });
  $('#accError').hidden = true;
  $('#accCreds').hidden = true;
  $('#accFoot').innerHTML = `
    <button type="button" class="btn btn-light" data-close>إلغاء</button>
    <button type="submit" class="btn btn-primary">${p ? 'حفظ' : 'إنشاء الحساب'}</button>`;
  $$('.form-grid', form).forEach(el => { el.hidden = false; });
  if (p) {
    f.name.value = p.name;
    f.phone.value = p.phone || '';
  } else {
    f.password.value = genPassword();
  }
  $('#dlgAccount').showModal();
  f.name.focus();
}

$('#formAccount').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target.elements;
  const err = $('#accError');
  const show = msg => { err.textContent = msg; err.hidden = false; };
  const body = { name: f.name.value.trim() };
  if (accRole === 'driver') body.phone = normDigits(f.phone.value).trim();
  const errors = [];
  if (!body.name) errors.push({ name: 'name', msg: 'اكتب اسم المندوب' });

  if (!accEditing) {
    body.action = 'create';
    body.role = accRole;
    body.username = f.username.value.trim().toLowerCase();
    body.password = f.password.value;
    if (!/^[a-z0-9._-]{3,32}$/.test(body.username)) errors.push({ name: 'username', msg: ERRORS.BAD_USERNAME });
    if (body.password.length < 8) errors.push({ name: 'password', msg: ERRORS.BAD_PASSWORD });
  } else {
    body.action = 'update';
    body.id = accEditing.id;
  }
  if (showFieldErrors(e.target, errors, err)) return;

  await busy(e.submitter, async () => {
    try {
      const res = await manageUsers(body);
      err.hidden = true;
      if (accEditing) {
        Object.assign(accEditing, res.profile);
        renderAccounts();
        $('#dlgAccount').close();
        toast('تم حفظ التعديلات ✓');
        return;
      }
      profiles.push(res.profile);
      renderAccounts();
      showCredentials(res.profile, body.password);
    } catch (ex) {
      show(errText(ex));
    }
  });
});

// بعد إنشاء الحساب: نعرض بيانات الدخول مع زر نسخ رسالة جاهزة
function showCredentials(p, password) {
  const msg = `السلام عليكم، هذي بيانات دخولك في تطبيق المناديب (لاندريا):\nاسم المستخدم: ${p.username}\nكلمة المرور: ${password}`;
  $$('#formAccount .form-grid').forEach(el => { el.hidden = true; });
  $('#accTitle').textContent = 'تم إنشاء الحساب ✓';
  $('#accSub').textContent = 'انسخ الرسالة وأرسلها له (واتساب مثلاً). كلمة المرور ما تظهر مرة ثانية.';
  const box = $('#accCreds');
  box.textContent = msg;
  box.hidden = false;
  $('#accFoot').innerHTML = `
    <button type="button" class="btn btn-light" data-close>تم</button>
    <button type="button" class="btn btn-primary" id="btnCopyCreds">${icon('copy')}نسخ الرسالة</button>`;
  $('#btnCopyCreds').addEventListener('click', () => copyText(msg));
}

// ---- كلمة مرور جديدة (لحساب، أو لحسابي إذا p = null) ----
let passFor = null;

function openPassword(p) {
  passFor = p;
  const form = $('#formPassword');
  form.reset();
  $('#passInfo').textContent = p ? `${p.name} (${p.username}) — بعد الحفظ أرسلها له.` : 'كلمة مرور حسابك أنت (المغسلة).';
  $('#passError').hidden = true;
  $('#dlgPassword').showModal();
  form.elements.password.focus();
}

$('#formPassword').addEventListener('submit', async e => {
  e.preventDefault();
  const password = e.target.elements.password.value;
  const err = $('#passError');
  if (showFieldErrors(e.target, password.length < 8 ? [{ name: 'password', msg: ERRORS.BAD_PASSWORD }] : [], err)) return;
  await busy(e.submitter, async () => {
    try {
      if (passFor) {
        await manageUsers({ action: 'update', id: passFor.id, password });
        copyText(`كلمة المرور الجديدة لحساب ${passFor.username}: ${password}`);
        toast('تم تغيير كلمة المرور ونسخها ✓');
      } else {
        const { error } = await db.auth.updateUser({ password });
        if (error) throw error;
        toast('تم تغيير كلمة مرورك ✓');
      }
      $('#dlgPassword').close();
    } catch (ex) {
      err.textContent = errText(ex);
      err.hidden = false;
    }
  });
});

/* ============ التشغيل ============ */

initIcons();
$('#btnLogout').addEventListener('click', () => signOut(db));

startApp({
  db,
  role: 'admin',
  subtitle: 'لوحة المغسلة',
  onSignup: () => openSignupPage({ db, kind: 'laundry' }),
  onReady: async profile => {
    me = profile;
    $('#meName').textContent = profile.name;
    try {
      const [f, br] = await Promise.all([loadFacility(db, me.id), loadBranches(db), loadAllOrders(), loadProfiles(), loadTypes()]);
      myFacility = f;
      myBranches = br;
      if (f?.brand_name) $('#meName').textContent = f.brand_name;
    } catch (e) {
      toast(errText(e));
    }
    window.addEventListener('hashchange', route);
    route();
    watchChanges(db, async () => { await syncOrders(); renderAll(); });

    // تحديث الأوقات ("منذ ...") كل 30 ثانية
    setInterval(() => {
      if (document.querySelector('dialog[open]')) return;
      if (currentPage() === 'orders') renderBoard();
    }, 30 * 1000);
  },
});
