'use strict';
/* =====================================================
   لندريا — صفحة المغسلة
   البيانات في Supabase وتتحدث لحظيًا بين كل الأجهزة
   (الأدوات المشتركة في shared/common.js)
   كل مغسلة تشوف طلباتها بس (الطلب يروح لأقرب مغسلة لفرع المنشأة): تستلم وتجهّز
   وتطبع الفاتورة اللي يمسحها المندوب، أو ترفض الطلب فيروح لمغسلة ثانية.
   ===================================================== */

// الفترات بين المراحل (للإحصائيات)
const STEP_NAMES = ['انتظار قبل الغسيل', 'الغسيل', 'الكوي والتغليف', 'انتظار المندوب'];

const PAGES = ['orders', 'dashboard', 'history', 'branches', 'facility'];

// أقسام المغسلة في التشغيل متعدد الأقسام (stage = المرحلة اللي يتبعها القسم في قاعدة البيانات)
const STEPS = [
  { key: 'receive', name: 'الاستلام', to: 'للاستلام', stage: 0 },
  { key: 'sort', name: 'الفرز', to: 'للفرز', stage: 0 },
  { key: 'wash', name: 'الغسيل والتجفيف', to: 'للغسيل', stage: 1 },
  { key: 'iron', name: 'الكوي', to: 'للكوي', stage: 2 },
  { key: 'quality', name: 'فحص الجودة', to: 'لفحص الجودة', stage: 2 },
  { key: 'pack', name: 'التغليف', to: 'للتغليف', stage: 2 },
  { key: 'deliver', name: 'التسليم', stage: 3 },
];
const STEP = Object.fromEntries(STEPS.map(s => [s.key, s]));
const STEP_KEYS = STEPS.map(s => s.key);
// التشغيل المبسط: أقسام كل مرحلة في الشاشة الموحدة
const SIMPLE_GROUPS = [['receive', 'sort'], ['wash'], ['iron', 'quality', 'pack']];

// حالة الواجهة
const state = {
  range: 7,
  search: '',
  histSearch: '',
  views: { income: 'chart', customers: 'chart', daily: 'chart', stages: 'chart', agents: 'chart' },
};

const db = makeClient('admin');
let me = null;          // الحساب الحالي: المغسلة نفسها أو موظف فيها (laundry_staff)
let orders = [];        // كل الطلبات
let profiles = [];      // مناديب المغسلة (للتسليم)
let priceItems = [];    // أنواع القطع (الأسعار تتحدد من داشبورد لندريا)
let settings = { urgent_hours: 6, urgent_multiplier: 1.5 };
let lastSync = 0;       // آخر updated_at وصلنا
let lastFull = 0;       // آخر تحميل كامل
let facilityReady = false;

/* ============ الحساب والصلاحيات ============ */

// صاحب المغسلة عنده كل شي، والموظف حسب أقسامه (laundry_perms) وعلى فرعه بس
const isOwner = () => Boolean(me) && me.role === 'admin' && !me.org_id;
const orgId = () => (me ? me.org_id || me.id : null);
const lcan = p => isOwner() || (me?.laundry_perms || []).includes(p);
const lcanAny = ps => ps.some(lcan);
const isMulti = () => myFacility?.ops_mode === 'multi';
const enabledSteps = () => STEP_KEYS.filter(k => (myFacility?.ops_steps || STEP_KEYS).includes(k));
// القسم الفعلي للطلب (نفس private.cur_step في قاعدة البيانات)
function curStep(o) {
  const en = enabledSteps();
  if (o.step && en.includes(o.step) && STEP[o.step].stage === o.stage) return o.step;
  return en.find(k => STEP[k].stage === o.stage) || null;
}
const nextStep = k => { const en = enabledSteps().filter(x => x !== 'deliver'); return en[en.indexOf(k) + 1] || null; };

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
    if (me && r.laundry_id && r.laundry_id !== orgId()) { if (i !== -1) orders.splice(i, 1); continue; }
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
  const { data, error } = await db.from('profiles').select('*').eq('role', 'driver').order('created_at');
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

// فيه طلبات انحسب لها مبلغ؟ (الأسعار تتحدد من لندريا، وقبلها نخفي الأرباح)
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

// المغسلة ما تقدر تستخدم الصفحة لين تكمّل بياناتها وتضيف فرع (الطلبات تتوزع حسب موقع الفروع).
// الموظف ما يكمّل شي: بيانات المغسلة وفروعها لصاحب الحساب بس
let myFacility = null;
let myBranches = [];
const setupDone = () => !isOwner() || (facilityComplete(myFacility, true) && myBranches.some(b => b.active));

// الموظف: الطلبات بس، والإحصائيات والسجل لو عنده «الإدارة»
const pageAllowed = page => (['facility', 'branches'].includes(page) ? isOwner()
  : ['dashboard', 'history'].includes(page) ? lcan('manage') : true);

const { currentPage, renderSetup, afterSetupChange, route } = portalNav({
  pages: PAGES,
  home: 'orders',
  setupPages: ['facility', 'branches'],
  setupDone,
  setupPage: () => (facilityComplete(myFacility, true) ? 'branches' : 'facility'),
  allowed: pageAllowed,
  bars: () => $$('[data-setup]'),
  intro: 'قبل ما توصلكم الطلبات، كمّلوا بيانات المغسلة كاملة وأضيفوا فرع واحد على الأقل. الطلبات تروح لأقرب فرع مغسلة لموقع العميل.',
  steps: () => [
    { ok: facilityComplete(myFacility, true), href: '#facility', icon: 'building', label: 'بيانات المغسلة' },
    { ok: myBranches.some(b => b.active), href: '#branches', icon: 'pin', label: 'الفروع' },
  ],
  onSetupChange: () => renderSetup(),
  doneToast: 'اكتملت بيانات المغسلة، والطلبات بتوصلكم الحين ✓',
  setupNext: () => (!setupDone() && currentPage() === 'facility' && facilityComplete(myFacility, true) ? 'branches' : null),
  show: page => {
    hideTip();
    renderAll();
    window.scrollTo(0, 0);
    if (page === 'facility' && !facilityReady) {
      facilityReady = true;
      renderFacilityForm($('#facilityForm'), {
        db, me, types: null,
        onSaved: f => { const was = setupDone(); myFacility = f; afterSetupChange(was); },
      });
    }
    if (page === 'branches') showBranchesPage();
  },
});

document.addEventListener('click', e => {
  const l = e.target.closest('[data-scroll]');
  if (!l) return;
  e.preventDefault();
  document.getElementById(l.dataset.scroll)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

function renderAll() {
  updateChrome();
  renderSetup();
  const page = currentPage();
  if (page === 'orders') { renderBoard(); loadIssuesBox(); }
  else if (page === 'dashboard') renderDashboard();
  else if (page === 'history') renderHistory();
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
  if (!box || issuesBusy || !lcan('manage')) return;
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
    ? '<p class="muted-note">ما فيه طلبات</p>'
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

// أعمدة اللوحة: المبسط = المراحل الحالية، ومتعدد الأقسام = الأقسام المفعلة.
// الموظف يشوف بس أعمدة الأقسام اللي عنده صلاحيتها
function boardColumns() {
  if (isMulti()) {
    return enabledSteps().filter(k => k !== 'deliver' && lcan(k)).map(k => ({
      key: k, stage: STEP[k].stage, name: STEP[k].name, empty: 'ما فيه طلبات في هذا القسم',
      test: o => o.stage === STEP[k].stage && curStep(o) === k,
    }));
  }
  return STAGES.slice(0, BOARD_STAGES).map((st, i) => ({ key: i, stage: i, name: st.name, empty: st.empty, test: o => o.stage === i }))
    .filter(c => lcanAny(SIMPLE_GROUPS[c.stage]));
}

// متى دخل الطلب القسم الحالي (أو المرحلة)
function stepSince(o) {
  const base = o.times[o.stage];
  const k = isMulti() ? curStep(o) : null;
  const t = k && o.stepTimes[k] ? Date.parse(o.stepTimes[k]) : NaN;
  return Number.isFinite(t) && t >= base ? t : base;
}

function renderBoard() {
  renderCounts();
  const all = orders.filter(isActive);
  const incoming = lcanAny(['receive', 'manage']) ? orders.filter(isIncoming) : [];
  const waiting = orders.filter(isWaiting).length;
  $('#ordersSub').innerHTML = all.length || incoming.length || waiting
    ? `قيد التجهيز الحين: ${all.length}`
      + (waiting ? ` · ${lcan('manage') ? `<a href="#history">جاهز بانتظار المندوب: ${waiting}</a>` : `جاهز بانتظار المندوب: ${waiting}`}` : '')
      + (incoming.length ? ` · في الطريق من المنشآت: ${incoming.length}` : '')
    : 'ما فيه طلبات حالية. طلبات المنشآت تظهر هنا أول ما تنطلب.';

  const q = norm(state.search);
  const now = Date.now();
  renderIncoming(incoming.filter(o => matches(o, q)), incoming.length);

  const active = all.filter(o => matches(o, q));
  const cols = boardColumns();
  const withDeliver = lcan('deliver');
  const board = $('#board');
  board.style.setProperty('--cols', Math.max(1, cols.length + (withDeliver ? 1 : 0)));
  if (!cols.length && !withDeliver) {
    board.innerHTML = `<div class="col-empty">ما عندكم صلاحية على أي قسم. تواصلوا مع مسؤول المغسلة.</div>`;
    return;
  }
  board.innerHTML = cols.map(col => {
    // المستعجل أول، وبعدها الأقدم
    const list = active.filter(col.test).sort((a, b) => (b.urgent - a.urgent) || (stepSince(a) - stepSince(b)));
    const body = list.length
      ? list.map(o => orderCard(o, now)).join('')
      : `<div class="col-empty">${q ? 'ما فيه نتائج' : col.empty}</div>`;
    return `
      <section class="col" aria-label="${col.name}">
        <header class="col-head">
          <span class="col-dot s${col.stage}"></span>
          <h2>${col.name}</h2>
          <span class="col-count">${list.length}</span>
        </header>
        <div class="col-body">${body}</div>
      </section>`;
  }).join('') + (withDeliver ? deliveredColumn(q) : '');
}

// آخر عمود: الطلبات الجاهزة اللي بتنسلّم للمندوب بس (المسلّمة تنشاف في السجل)
function deliveredColumn(q) {
  const waiting = orders.filter(o => !o.cancelledAt && isWaiting(o) && matches(o, q)).sort((a, b) => a.id - b.id);
  const body = waiting.map(o => `
      <article class="order-card${o.urgent ? ' is-urgent' : ''}" data-id="${o.id}">
        <div class="oc-top"><span class="oc-tags"><span class="oc-id">#${o.id}</span>${urgentChip(o)}</span></div>
        <div class="oc-name">${esc(o.customer)}${o.branchName ? ` <span class="muted">· ${esc(o.branchName)}</span>` : ''}</div>
        <div class="oc-meta">${itemsMeta(o)}${o.returnDriverName ? `<span>${icon('truck')}${esc(o.returnDriverName)}</span>` : ''}</div>
        <div class="oc-actions"><button class="btn btn-primary btn-sm" data-act="handover">${icon('truck')}استلمه المندوب</button></div>
      </article>`).join('') || `<div class="col-empty">${q ? 'ما فيه نتائج' : 'ما فيه طلبات جاهزة للتسليم'}</div>`;
  return `
    <section class="col" aria-label="التسليم للمندوب">
      <header class="col-head">
        <span class="col-dot" style="background: var(--blue-600)"></span>
        <h2>التسليم للمندوب</h2>
        <span class="col-count">${waiting.length}</span>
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
  const multi = isMulti();
  const k = multi ? curStep(o) : null;
  const flow = multi ? enabledSteps().filter(x => x !== 'deliver') : STAGES.slice(0, BOARD_STAGES);
  const pos = multi ? flow.indexOf(k) : s;
  const nxt = multi ? nextStep(k) : null;
  const last = multi ? !nxt : s === BOARD_STAGES - 1;   // آخر مرحلة: الزر يجهّز الطلب ويطبع الفاتورة
  const label = last ? STAGES[BOARD_STAGES - 1].action : multi ? `حوّلوه ${STEP[nxt].to}` : STAGES[s].action;
  const canMove = multi ? lcan(k) : lcanAny(SIMPLE_GROUPS[s]);
  return `
    <article class="order-card${o.urgent ? ' is-urgent' : ''}" data-id="${o.id}">
      <div class="oc-top">
        <span class="oc-tags"><span class="oc-id">#${o.id}</span>${hotel ? customerChip(o) : ''}${urgentChip(o)}</span>
        <span title="وقت الاستلام: ${esc(fmtDateTime(o.times[0]))}">قبل ${fmtDur(now - o.times[0])}</span>
      </div>
      <div class="oc-name">${esc(o.customer)}${o.branchName ? ` <span class="muted">· ${esc(o.branchName)}</span>` : ''}</div>
      <div class="oc-meta">
        ${itemsMeta(o)}
        ${o.agent ? `<span>${icon('truck')}${esc(o.agent)}</span>` : ''}
      </div>
      ${linesBlock(o)}
      ${o.notes ? `<div class="oc-notes">${esc(o.notes)}</div>` : ''}
      <div class="oc-progress" role="img" aria-label="المرحلة ${pos + 1} من ${flow.length}">
        ${flow.map((_, i) => `<span class="${i <= pos ? 'on' : ''}"></span>`).join('')}
      </div>
      <div class="oc-stage-time">صار له في هذي المرحلة ${fmtDur(now - stepSince(o))}</div>
      <div class="oc-actions">
        ${canMove ? `<button class="btn btn-primary btn-sm" data-act="next">${last ? icon('printer') : ''}${label}</button>` : ''}
        ${priceItems.length && lcanAny(['receive', 'manage']) ? `<button class="icon-btn" data-act="lines" title="تعديل القطع" aria-label="تعديل القطع">${icon('clipboard')}</button>` : ''}
        ${canMove && pos > 0 ? `<button class="icon-btn" data-act="back" title="إرجاع للمرحلة السابقة" aria-label="إرجاع للمرحلة السابقة">${icon('undo')}</button>` : ''}
      </div>
    </article>`;
}

const readyMsg = x => `الطلب #${x.id} جاهز، حطوا الفاتورة على الغسيل ✓`;
const stepName = x => (isMulti() && x.stage < BOARD_STAGES && STEP[curStep(x)] ? STEP[curStep(x)].name : STAGES[x.stage].name);

$('#board').addEventListener('click', async e => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const o = findOrder(Number(btn.closest('[data-id]').dataset.id));
  if (!o) return;

  const act = btn.dataset.act;
  if (act === 'handover') { openHandover(o); return; }
  if (act === 'next') {
    if (isMulti()) {
      const row = await run(btn, () => rpc(db, 'laundry_step', { p_id: o.id, p_from: curStep(o) }),
        x => (x.stage >= BOARD_STAGES ? readyMsg(x) : `الطلب #${x.id} ← ${stepName(x)}`));
      if (row && row.id && row.stage >= BOARD_STAGES) printInvoice(findOrder(row.id));
      return;
    }
    if (o.stage === BOARD_STAGES - 1) { markReady(btn, o); return; }
    run(btn, () => rpc(db, 'admin_advance', { p_id: o.id, p_from: o.stage }),
      x => `الطلب #${x.id} ← ${STAGES[x.stage].name}`);
  } else if (act === 'lines') {
    openLines(o);
  } else if (act === 'back') {
    run(btn, () => (isMulti()
      ? rpc(db, 'laundry_step_back', { p_id: o.id, p_from: curStep(o) })
      : rpc(db, 'admin_back', { p_id: o.id, p_from: o.stage })),
    x => `تم إرجاع الطلب #${x.id} إلى «${stepName(x)}»`);
  }
});

// «جاهز»: الطلب يطلع من اللوحة وتنطبع فاتورته
async function markReady(btn, o) {
  const row = await run(btn, () => rpc(db, 'admin_advance', { p_id: o.id, p_from: BOARD_STAGES - 1 }), readyMsg);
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
      ${list.length ? list.map(incomingCard).join('') : '<div class="col-empty">ما فيه نتائج</div>'}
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
        ${lcan('receive') ? `<button class="btn ${st === 'to_laundry' ? 'btn-primary' : 'btn-light'} btn-sm" data-inc="receive">${icon('check')}وصل المغسلة</button>` : ''}
        ${st !== 'to_laundry' && lcan('manage') ? `<button class="btn btn-light btn-sm inc-reject" data-inc="cancel" title="رفض الطلب">${icon('x')}رفض</button>` : ''}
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
        // لو دالة laundry_reject مو موجودة في قاعدة البيانات: نلغي الطلب بدالها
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
    ? '<span>اكتبوا أرقام صحيحة</span>'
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
  if (lines.some(l => Number.isNaN(l.qty) || l.qty > 9999)) { err.textContent = 'اكتبوا أرقام صحيحة (من 0 إلى 9999).'; err.hidden = false; return; }
  const picked = lines.filter(l => l.qty > 0).map(l => ({ item_id: l.item_id, qty: l.qty }));
  if (!picked.length) { err.textContent = 'اكتبوا عدد القطع لنوع واحد على الأقل.'; err.hidden = false; return; }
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
      <div class="inv-brand"><img src="../shared/brand/wordmark-blue.png" alt="لندريا LUNDRIA"></div>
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
    f.driver.innerHTML = '<option value="">— اختاروا المندوب —</option>'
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
    err.textContent = hotel ? 'اختاروا المندوب اللي استلم الطلب.' : 'اكتبوا اسم المندوب المستلم.';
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
        <h3>ما فيه بيانات بعد</h3>
        <p>الإحصائيات تطلع بعد أول طلب يجهز.</p>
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

  // ---- الأرباح (تظهر بس بعد ما تتحدد الأسعار من لندريا) ----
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
      ${tile('layers', 'قيد التجهيز الحين', active.length)}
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

  const none = '<p class="muted-note">ما فيه طلبات جاهزة في هذي الفترة</p>';
  const noMoney = '<p class="muted-note">ما فيه طلبات انحسب سعرها في هذي الفترة.</p>';

  const incomeCard = chartCard('income', 'الأرباح يوميًا', `آخر ${N} يوم · بالريال`,
    income ? columnChart(days.map(d => ({ value: d.income, label: d.label, tipLabel: d.tipLabel })), fmtMoney) : noMoney,
    income ? dataTable(['اليوم', 'الأرباح'], days.map(d => [d.tipLabel, fmtMoney(d.income)])) : noMoney,
    'span-2');

  const customersCard = chartCard('customers', 'الأرباح حسب العميل', 'مين أكثر عميل يدخّل',
    customers.length ? hbarChart(customers, fmtMoney) : noMoney,
    customers.length ? dataTable(['العميل', 'الأرباح'], customers.map(c => [c.label, fmtMoney(c.value)])) : noMoney);

  const agentsCard = chartCard('agents', 'الطلبات حسب المندوب', 'عدد الطلبات اللي جابها كل مندوب',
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
    : 'ما فيه طلبات جاهزة بعد';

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
        <h3>السجل فاضي</h3>
        <p>كل طلب يجهز وتنطبع فاتورته يظهر هنا، لين يستلمه المندوب.</p>
      </div>`;
    return;
  }
  if (!list.length) {
    body.innerHTML = '<p class="muted-note">ما فيه نتائج تطابق البحث</p>';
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
              <button class="icon-btn" data-hist="handover" title="سلّموا للمندوب يدويًا" aria-label="سلّموا للمندوب">${icon('truck')}</button>
              ${priceItems.length ? `<button class="icon-btn" data-hist="lines" title="تعديل القطع" aria-label="تعديل القطع">${icon('clipboard')}</button>` : ''}` : ''}
            <button class="icon-btn" data-hist="back" title="${o.stage === 3 ? 'إرجاع إلى «كوي وتغليف»' : 'إرجاع إلى «بانتظار المندوب»'}" aria-label="إرجاع مرحلة">${icon('undo')}</button>
          </div></td>
        </tr>`).join('')}
      </tbody>
    </table></div>
    ${list.length > LIMIT ? `<p class="table-note">يظهر أحدث ${LIMIT} طلب من ${list.length}. استخدموا البحث أو التصدير عشان تشوفون الباقي.</p>` : ''}`;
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
    // متعدد الأقسام: الجاهز يرجع لآخر قسم
    run(btn, () => (isMulti() && o.stage === 3
      ? rpc(db, 'laundry_step_back', { p_id: o.id, p_from: 'ready' })
      : rpc(db, 'admin_back', { p_id: o.id, p_from: o.stage })),
    x => `الطلب #${x.id} رجع إلى «${stepName(x)}»`);
  }
});

$('#historySearch').addEventListener('input', e => { state.histSearch = e.target.value; renderHistory(); });

// تصدير السجل كملف CSV يفتح في Excel
$('#btnExport').addEventListener('click', () => {
  const done = orders.filter(isDone).sort((a, b) => a.times[3] - b.times[3]);
  if (!done.length) { toast('ما فيه طلبات جاهزة للتصدير'); return; }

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
  downloadCSV(`سجل-المغسلة-${iso(Date.now()).slice(0, 10)}.csv`, head, rows);
});

/* ============ كلمة مروري ============ */

document.addEventListener('click', e => {
  const g = e.target.closest('[data-gen-pass]');
  if (g) g.parentElement.querySelector('input').value = genPassword();
});

function openPassword() {
  const form = $('#formPassword');
  form.reset();
  $('#passInfo').textContent = 'كلمة مرور حسابكم اللي تدخلون فيه هذي الصفحة.';
  $('#passError').hidden = true;
  $('#dlgPassword').showModal();
  form.elements.password.focus();
}
$('#btnMyPass').addEventListener('click', openPassword);

$('#formPassword').addEventListener('submit', async e => {
  e.preventDefault();
  const password = e.target.elements.password.value;
  const err = $('#passError');
  if (showFieldErrors(e.target, password.length < 8 ? [{ name: 'password', msg: ERRORS.BAD_PASSWORD }] : [], err)) return;
  await busy(e.submitter, async () => {
    try {
      const { error } = await db.auth.updateUser({ password });
      if (error) throw error;
      toast('تم تغيير كلمة مروركم ✓');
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

// نبدأ بعد ما تنحمّل كل الملفات (branches.js بعد هذا الملف)
const boot = () => startApp({
  db,
  role: ['admin', 'laundry_staff'],
  subtitle: 'لوحة المغسلة',
  onSignup: () => openSignupPage({ db, kind: 'laundry' }),
  onReady: async profile => {
    me = profile;
    $('#meName').textContent = profile.name;
    $$('.nav a').forEach(a => { a.hidden = !pageAllowed(a.dataset.page); });
    try {
      const [f, br] = await Promise.all([loadFacility(db, orgId()), loadBranches(db), loadAllOrders(), loadProfiles(), loadTypes()]);
      myFacility = f;
      myBranches = br;
      if (f?.brand_name) $('#meName').textContent = isOwner() ? f.brand_name : `${profile.name} · ${f.brand_name}`;
    } catch (e) {
      toast(errText(e));
    }
    window.addEventListener('hashchange', route);
    route();
    watchChanges(db, async () => { await syncOrders(); renderAll(); });

    // تحديث الأوقات ("قبل ...") كل 30 ثانية
    setInterval(() => {
      if (document.querySelector('dialog[open]')) return;
      if (currentPage() === 'orders') renderBoard();
      // الموظف: لو المغسلة غيّرت نموذج التشغيل أو الأقسام، تتحدث اللوحة عنده
      if (!isOwner()) {
        loadFacility(db, orgId()).then(f => {
          if (!f || (f.ops_mode === myFacility?.ops_mode && String(f.ops_steps) === String(myFacility?.ops_steps))) return;
          myFacility = f;
          renderAll();
        }).catch(() => {});
      }
    }, 30 * 1000);
  },
});
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
