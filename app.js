'use strict';

/* =====================================================
   مغسلة النقاء — منطق الموقع
   البيانات تُحفظ في المتصفح (localStorage)
   ===================================================== */

const STORE_KEY = 'laundry-orders-v1';
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// مراحل التجهيز (مختصرة) — كل طلب يمر عليها بالترتيب
const STAGES = [
  { name: 'تم الاستلام',  action: 'ابدأ الغسيل',      empty: 'لا توجد طلبات جديدة' },
  { name: 'قيد الغسيل',   action: 'للكوي والتغليف',   empty: 'لا يوجد شيء في الغسيل' },
  { name: 'كوي وتغليف',   action: 'جاهز للمندوب',     empty: 'لا يوجد شيء في الكوي' },
  { name: 'جاهز للمندوب', action: 'سلّم للمندوب',     empty: 'لا توجد طلبات جاهزة' },
  { name: 'تم التسليم' },
];

// الفترات بين المراحل (للإحصائيات)
const STEP_NAMES = ['انتظار قبل الغسيل', 'الغسيل', 'الكوي والتغليف', 'انتظار المندوب'];

const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const WEEKDAYS_SHORT = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];

const PAGES = ['orders', 'dashboard', 'history'];

// حالة الواجهة
const state = {
  range: 7,
  search: '',
  histSearch: '',
  views: { daily: 'chart', stages: 'chart', agents: 'chart' },
};

/* ============ أدوات مساعدة ============ */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// توحيد الحروف العربية للبحث (أ إ آ ← ا، ة ← ه، ى ← ي)
function norm(s) {
  return String(s ?? '').toLowerCase()
    .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').trim();
}

// الجمع في العربي: [مفرد، مثنى، جمع 3-10، 11 فأكثر]
function plural(n, forms) {
  if (n === 1) return forms[0];
  if (n === 2) return forms[1];
  if (n >= 3 && n <= 10) return `${n} ${forms[2]}`;
  return `${n} ${forms[3]}`;
}
const ordersText = n => (n === 0 ? 'لا طلبات' : plural(n, ['طلب واحد', 'طلبان', 'طلبات', 'طلبًا']));
const piecesText = n => plural(n, ['قطعة واحدة', 'قطعتان', 'قطع', 'قطعة']);

const pad = n => String(n).padStart(2, '0');
const avg = arr => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : NaN);

function startOfDay(ts) { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); }
function addDays(ts, n) { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); }

function fmtTime(ts) {
  const d = new Date(ts);
  const h = d.getHours();
  return `${h % 12 || 12}:${pad(d.getMinutes())} ${h < 12 ? 'ص' : 'م'}`;
}
function fmtDate(ts) { const d = new Date(ts); return `${d.getDate()}/${d.getMonth() + 1}`; }
function fmtDateTime(ts) {
  const isToday = startOfDay(ts) === startOfDay(Date.now());
  return `${isToday ? 'اليوم' : fmtDate(ts)} · ${fmtTime(ts)}`;
}

// تحويل المدة إلى أجزاء: [[2,'س'],[15,'د']]
function durParts(ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  const m = Math.round(ms / MIN);
  if (m < 1) return [];
  if (m < 60) return [[m, 'د']];
  const h = Math.floor(m / 60), mm = m % 60;
  if (h < 24) return mm ? [[h, 'س'], [mm, 'د']] : [[h, 'س']];
  const d = Math.floor(h / 24), hh = h % 24;
  return hh ? [[d, 'ي'], [hh, 'س']] : [[d, 'ي']];
}
function fmtDur(ms) {
  const p = durParts(ms);
  if (p === null) return '—';
  if (!p.length) return 'أقل من دقيقة';
  return p.map(([n, u]) => `${n} ${u}`).join(' ');
}
function fmtDurHTML(ms) {
  const p = durParts(ms);
  if (p === null) return '—';
  if (!p.length) return '0<small>د</small>';
  return p.map(([n, u]) => `${n}<small>${u}</small>`).join(' ');
}

/* ============ الأيقونات ============ */

const ICONS = {
  washer: '<rect x="4" y="2.5" width="16" height="19" rx="2.5"/><circle cx="12" cy="13.5" r="4.8"/><path d="M8 6.5h.01M11 6.5h.01M10 14.5c1.2-.9 2.8.9 4 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/>',
  chart: '<path d="M3 20h18M6 16v-5M11 16V6M16 16v-8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  shirt: '<path d="M8.5 3 4 5.5 2.5 10l3 1.2V21h13v-9.8l3-1.2L20 5.5 15.5 3a3.5 3.5 0 0 1-7 0z"/>',
  truck: '<path d="M2.5 6.5h11v10h-11zM13.5 9.5h4l3 3v4h-7"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="16.5" cy="17.5" r="1.8"/>',
  undo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M10 2h4"/>',
  hourglass: '<path d="M6 3h12M6 21h12M7 3c0 5 10 6 10 9s-10 4-10 9M17 3c0 5-10 6-10 9s10 4 10 9"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/>',
  spinner: '<path d="M21 12a9 9 0 1 1-6.2-8.6"/><path d="M21 4v5h-5"/>',
};
function icon(name) {
  return `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

/* ============ البيانات ============ */

let orders = loadOrders();

function loadOrders() {
  try {
    const data = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}
function saveOrders() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(orders));
  } catch {
    toast('تعذّر حفظ البيانات في المتصفح');
  }
}

const nextId = () => orders.reduce((m, o) => Math.max(m, o.id), 1000) + 1;
const findOrder = id => orders.find(o => o.id === id);

function matches(o, q) {
  if (!q) return true;
  return norm(`${o.id} #${o.id} ${o.customer} ${o.phone} ${o.agent} ${o.pickupAgent || ''}`).includes(q);
}

function addOrder(data) {
  const o = { id: nextId(), ...data, stage: 0, times: [Date.now()] };
  orders.push(o);
  saveOrders();
  return o;
}
function advance(o) {
  o.stage += 1;
  o.times[o.stage] = Date.now();
}
function goBack(o) {
  o.stage -= 1;
  o.times = o.times.slice(0, o.stage + 1);
  delete o.pickupAgent;
}

/* ============ التنقل بين الصفحات ============ */

function currentPage() {
  const p = location.hash.slice(1);
  return PAGES.includes(p) ? p : 'orders';
}

function route() {
  const page = currentPage();
  PAGES.forEach(p => { $(`#page-${p}`).hidden = p !== page; });
  $$('.nav a').forEach(a => a.classList.toggle('active', a.dataset.page === page));
  hideTip();
  renderAll();
  window.scrollTo(0, 0);
}

function renderAll() {
  updateChrome();
  const page = currentPage();
  if (page === 'orders') renderBoard();
  else if (page === 'dashboard') renderDashboard();
  else renderHistory();
}

// الأشياء المشتركة: عدد الطلبات في القائمة + أسماء المناديب للاقتراح
function updateChrome() {
  const active = orders.filter(o => o.stage < 4);
  $('#navActiveCount').textContent = active.length;

  const agents = [...new Set(orders.flatMap(o => [o.agent, o.pickupAgent]).filter(Boolean))];
  const list = $('#agentList');
  list.replaceChildren(...agents.map(a => { const op = document.createElement('option'); op.value = a; return op; }));
}

/* ============ صفحة الطلبات (المراحل) ============ */

function renderBoard() {
  const all = orders.filter(o => o.stage < 4);
  const ready = all.filter(o => o.stage === 3).length;
  $('#ordersSub').textContent = all.length
    ? `قيد التجهيز الآن: ${all.length} · جاهز بانتظار المندوب: ${ready}`
    : 'لا توجد طلبات حالية. اضغط «طلب جديد» عند وصول المندوب.';

  const q = norm(state.search);
  const active = all.filter(o => matches(o, q));
  const now = Date.now();

  $('#board').innerHTML = STAGES.slice(0, 4).map((stage, i) => {
    const list = active.filter(o => o.stage === i).sort((a, b) => a.times[i] - b.times[i]);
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
  }).join('');
}

function orderCard(o, now) {
  const s = o.stage;
  return `
    <article class="order-card" data-id="${o.id}">
      <div class="oc-top">
        <span class="oc-id">#${o.id}</span>
        <span title="وقت الاستلام: ${esc(fmtDateTime(o.times[0]))}">منذ ${fmtDur(now - o.times[0])}</span>
      </div>
      <div class="oc-name">${esc(o.customer)}</div>
      ${o.phone ? `<div class="oc-phone"><span dir="ltr">${esc(o.phone)}</span></div>` : ''}
      <div class="oc-meta">
        <span>${icon('shirt')}${piecesText(o.items)}</span>
        <span>${icon('truck')}${esc(o.agent)}</span>
      </div>
      ${o.notes ? `<div class="oc-notes">${esc(o.notes)}</div>` : ''}
      <div class="oc-progress" role="img" aria-label="المرحلة ${s + 1} من 4">
        ${[0, 1, 2, 3].map(i => `<span class="${i <= s ? 'on' : ''}"></span>`).join('')}
      </div>
      <div class="oc-stage-time">في هذه المرحلة منذ ${fmtDur(now - o.times[s])}</div>
      <div class="oc-actions">
        <button class="btn btn-primary btn-sm" data-act="next">${s === 3 ? icon('check') : ''}${STAGES[s].action}</button>
        ${s > 0 ? `<button class="icon-btn" data-act="back" title="إرجاع للمرحلة السابقة" aria-label="إرجاع للمرحلة السابقة">${icon('undo')}</button>` : ''}
        <button class="icon-btn" data-act="delete" title="حذف الطلب" aria-label="حذف الطلب">${icon('trash')}</button>
      </div>
    </article>`;
}

$('#board').addEventListener('click', async e => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const o = findOrder(Number(btn.closest('[data-id]').dataset.id));
  if (!o) return;

  if (btn.dataset.act === 'next') {
    if (o.stage === 3) { openHandover(o); return; }
    advance(o);
    saveOrders();
    renderAll();
    toast(`الطلب #${o.id} ← ${STAGES[o.stage].name}`);
  } else if (btn.dataset.act === 'back') {
    goBack(o);
    saveOrders();
    renderAll();
    toast(`تم إرجاع الطلب #${o.id} إلى «${STAGES[o.stage].name}»`);
  } else if (btn.dataset.act === 'delete') {
    await deleteOrder(o);
  }
});

async function deleteOrder(o) {
  const ok = await confirmAsk('حذف الطلب', `هل تريد حذف الطلب #${o.id} (${o.customer})؟ لا يمكن التراجع عن هذا.`, 'حذف');
  if (!ok) return;
  orders = orders.filter(x => x !== o);
  saveOrders();
  renderAll();
  toast(`تم حذف الطلب #${o.id}`);
}

$('#orderSearch').addEventListener('input', e => { state.search = e.target.value; renderBoard(); });

/* ============ طلب جديد ============ */

function openNew() {
  const form = $('#formNew');
  form.reset();
  $('#newError').hidden = true;
  $('#dlgNew').showModal();
  form.elements.customer.focus();
}
$('#btnNewOrder').addEventListener('click', openNew);

$('#formNew').addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target.elements;
  const data = {
    customer: f.customer.value.trim(),
    phone: f.phone.value.trim(),
    agent: f.agent.value.trim(),
    items: parseInt(f.items.value, 10),
    notes: f.notes.value.trim(),
  };
  if (!data.customer || !data.agent || !(data.items >= 1)) {
    const err = $('#newError');
    err.textContent = 'فضلاً عبّئ اسم العميل واسم المندوب وعدد القطع.';
    err.hidden = false;
    return;
  }
  const o = addOrder(data);
  $('#dlgNew').close();
  if (currentPage() !== 'orders') location.hash = '#orders';
  else renderAll();
  toast(`تم تسجيل الطلب #${o.id} ✓`);
});

/* ============ التسليم للمندوب ============ */

let handoverOrder = null;

function openHandover(o) {
  handoverOrder = o;
  $('#handoverInfo').textContent = `الطلب #${o.id} — ${o.customer} · ${piecesText(o.items)}`;
  const input = $('#formHandover').elements.pickup;
  input.value = o.agent;
  $('#dlgHandover').showModal();
  input.select();
}

$('#formHandover').addEventListener('submit', e => {
  e.preventDefault();
  const name = e.target.elements.pickup.value.trim();
  const o = handoverOrder;
  if (!name || !o) return;
  o.pickupAgent = name;
  advance(o);
  saveOrders();
  $('#dlgHandover').close();
  handoverOrder = null;
  renderAll();
  toast(`تم تسليم الطلب #${o.id} للمندوب ${name} ✓`);
});

/* ============ نافذة التأكيد ============ */

function confirmAsk(title, text, okLabel = 'تأكيد') {
  const dlg = $('#dlgConfirm');
  $('#confirmTitle').textContent = title;
  $('#confirmText').textContent = text;
  $('#confirmOk').textContent = okLabel;
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise(resolve => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
  });
}

$$('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

/* ============ لوحة الإحصائيات ============ */

function renderDashboard() {
  hideTip();
  const root = $('#dashBody');
  const allDone = orders.filter(o => o.stage === 4);
  $('#dashFilters').hidden = !orders.length;

  if (!orders.length) {
    root.innerHTML = `
      <div class="card empty">
        <div class="empty-icon">${icon('chart')}</div>
        <h3>لا توجد بيانات بعد</h3>
        <p>تظهر الإحصائيات بعد تسليم أول طلب للمندوب. يمكنك تجربة الموقع الآن ببيانات تجريبية.</p>
        <button class="btn btn-primary" data-demo>تحميل بيانات تجريبية</button>
      </div>`;
    return;
  }

  const N = state.range;
  const today = startOfDay(Date.now());
  const from = addDays(today, -(N - 1));
  const to = addDays(today, 1);
  const inRange = ts => ts >= from && ts < to;

  const done = allDone.filter(o => inRange(o.times[4]));
  const active = orders.filter(o => o.stage < 4);
  const doneToday = allDone.filter(o => o.times[4] >= today && o.times[4] < to).length;
  const prepAvg = avg(done.map(o => o.times[3] - o.times[0]));
  const totalAvg = avg(done.map(o => o.times[4] - o.times[0]));
  const pieces = done.reduce((s, o) => s + o.items, 0);
  const readyNow = active.filter(o => o.stage === 3).length;

  // ---- البطاقات ----
  const tile = (ic, label, value, sub) => `
    <div class="stat">
      <div class="stat-icon">${icon(ic)}</div>
      <div class="stat-label">${label}</div>
      <div class="stat-value">${value}</div>
      <div class="stat-sub">${sub}</div>
    </div>`;

  const stats = `
    <div class="stats">
      ${tile('washer', 'مرات الغسيل (طلبات مكتملة)', done.length, `اليوم: ${doneToday}`)}
      ${tile('timer', 'متوسط وقت التجهيز', fmtDurHTML(prepAvg), 'من الاستلام حتى يصير جاهزًا')}
      ${tile('hourglass', 'متوسط المدة الكاملة', fmtDurHTML(totalAvg), 'حتى يستلمه المندوب')}
      ${tile('shirt', 'القطع المغسولة', pieces, done.length ? `بمعدل ${Math.round(pieces / done.length)} للطلب` : '—')}
      ${tile('layers', 'قيد التجهيز الآن', active.length, `جاهز للمندوب: ${readyNow}`)}
    </div>`;

  // ---- الطلبات يوميًا ----
  const labelEvery = N <= 7 ? 1 : N <= 30 ? 5 : 15;
  const daily = [];
  for (let i = 0; i < N; i++) {
    const s = addDays(from, i), e = addDays(from, i + 1);
    const d = new Date(s);
    const isToday = s === today;
    const showLabel = (N - 1 - i) % labelEvery === 0;
    daily.push({
      value: done.filter(o => o.times[4] >= s && o.times[4] < e).length,
      label: showLabel ? (N <= 7 ? (isToday ? 'اليوم' : WEEKDAYS_SHORT[d.getDay()]) : fmtDate(s)) : '',
      tipLabel: isToday ? `اليوم ${fmtDate(s)}` : `${WEEKDAYS[d.getDay()]} ${fmtDate(s)}`,
    });
  }

  // ---- متوسط كل مرحلة ----
  const steps = STEP_NAMES.map((label, i) => ({
    label,
    value: avg(done.map(o => o.times[i + 1] - o.times[i])),
  }));

  // ---- حسب المندوب ----
  const counts = new Map();
  done.forEach(o => counts.set(o.agent, (counts.get(o.agent) || 0) + 1));
  let agents = [...counts].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  if (agents.length > 6) {
    const rest = agents.slice(5).reduce((s, a) => s + a.value, 0);
    agents = [...agents.slice(0, 5), { label: 'آخرون', value: rest }];
  }

  const none = '<p class="muted-note">لا توجد طلبات مكتملة في هذه الفترة</p>';

  const dailyCard = chartCard('daily', 'الطلبات المكتملة يوميًا', `آخر ${N} يوم`,
    columnChart(daily),
    dataTable(['اليوم', 'الطلبات المكتملة'], daily.map(d => [d.tipLabel, d.value])),
    'span-2');

  const stagesCard = chartCard('stages', 'متوسط الوقت في كل مرحلة', 'وين يروح الوقت عادةً',
    done.length ? hbarChart(steps, fmtDur) : none,
    done.length ? dataTable(['المرحلة', 'متوسط الوقت'], steps.map(s => [s.label, fmtDur(s.value)])) : none);

  const agentsCard = chartCard('agents', 'الطلبات حسب المندوب', 'عدد الطلبات التي أحضرها كل مندوب',
    done.length ? hbarChart(agents, v => String(v)) : none,
    done.length ? dataTable(['المندوب', 'عدد الطلبات'], agents.map(a => [a.label, a.value])) : none);

  // ---- آخر الطلبات المكتملة ----
  const recent = [...done].sort((a, b) => b.times[4] - a.times[4]).slice(0, 6);
  const recentCard = `
    <section class="card">
      <header class="card-head">
        <div><h3>آخر الطلبات المكتملة</h3></div>
        <a class="link-btn" href="#history">عرض السجل كاملًا</a>
      </header>
      <div class="card-body flush">
        ${recent.length ? `
          <div class="table-wrap"><table class="table">
            <thead><tr><th>الطلب</th><th>العميل</th><th>القطع</th><th>وقت التجهيز</th><th>المدة الكاملة</th><th>سُلّم</th></tr></thead>
            <tbody>${recent.map(o => `
              <tr>
                <td><span class="pill">#${o.id}</span></td>
                <td>${esc(o.customer)}</td>
                <td>${o.items}</td>
                <td>${fmtDur(o.times[3] - o.times[0])}</td>
                <td>${fmtDur(o.times[4] - o.times[0])}</td>
                <td>${fmtDateTime(o.times[4])}</td>
              </tr>`).join('')}
            </tbody>
          </table></div>` : none}
      </div>
    </section>`;

  root.innerHTML = `${stats}<div class="dash-grid">${dailyCard}${stagesCard}${agentsCard}</div>${recentCard}`;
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

// رسم أعمدة (عمود لكل يوم)
function columnChart(points) {
  const max = Math.max(0, ...points.map(p => p.value));
  const { top, step } = niceScale(max);
  const ticks = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  let peak = -1;
  if (max > 0) points.forEach((p, i) => { if (p.value === max) peak = i; }); // آخر أعلى قيمة

  return `
    <div class="colchart">
      <div class="cc-y" aria-hidden="true">${ticks.map(v => `<span style="bottom:${(v / top) * 100}%">${v}</span>`).join('')}</div>
      <div class="cc-plot">
        ${ticks.map(v => `<i class="cc-gl${v === 0 ? ' base' : ''}" style="bottom:${(v / top) * 100}%"></i>`).join('')}
        <div class="cc-bars">
          ${points.map((p, i) => `
            <div class="cc-slot" tabindex="0"
                 data-tip-value="${esc(ordersText(p.value))}" data-tip-label="${esc(p.tipLabel)}"
                 aria-label="${esc(`${p.tipLabel}: ${ordersText(p.value)}`)}">
              <div class="cc-bar" style="height:${(p.value / top) * 100}%">${i === peak ? `<span class="cc-cap">${p.value}</span>` : ''}</div>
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
          <span class="hb-bar" style="width:calc((100% - 84px) * ${p.toFixed(4)})"></span>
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

/* ============ السجل ============ */

function renderHistory() {
  const all = orders.filter(o => o.stage === 4);
  $('#historySub').textContent = all.length
    ? `عدد الطلبات المكتملة: ${all.length}`
    : 'لا توجد طلبات مكتملة بعد';

  const q = norm(state.histSearch);
  const list = all.filter(o => matches(o, q)).sort((a, b) => b.times[4] - a.times[4]);
  const LIMIT = 200;
  const body = $('#historyBody');

  if (!all.length) {
    body.innerHTML = `
      <div class="empty">
        <div class="empty-icon">${icon('clock')}</div>
        <h3>السجل فارغ</h3>
        <p>كل طلب يُسلَّم للمندوب يظهر هنا مع أوقاته.</p>
      </div>`;
    return;
  }
  if (!list.length) {
    body.innerHTML = '<p class="muted-note">لا توجد نتائج مطابقة للبحث</p>';
    return;
  }

  body.innerHTML = `
    <div class="table-wrap"><table class="table">
      <thead><tr>
        <th>الطلب</th><th>العميل</th><th>القطع</th><th>أحضره</th><th>استلمه</th>
        <th>الاستلام</th><th>التسليم</th><th>وقت التجهيز</th><th>المدة الكاملة</th><th></th>
      </tr></thead>
      <tbody>${list.slice(0, LIMIT).map(o => `
        <tr data-id="${o.id}">
          <td><span class="pill">#${o.id}</span></td>
          <td>
            <div>${esc(o.customer)}</div>
            ${o.phone ? `<div class="cell-sub"><span dir="ltr">${esc(o.phone)}</span></div>` : ''}
          </td>
          <td>${o.items}</td>
          <td>${esc(o.agent)}</td>
          <td>${esc(o.pickupAgent || '—')}</td>
          <td>${fmtDateTime(o.times[0])}</td>
          <td>${fmtDateTime(o.times[4])}</td>
          <td>${fmtDur(o.times[3] - o.times[0])}</td>
          <td>${fmtDur(o.times[4] - o.times[0])}</td>
          <td><div class="cell-actions">
            <button class="icon-btn" data-hist="back" title="إرجاع إلى «جاهز للمندوب»" aria-label="إرجاع إلى جاهز للمندوب">${icon('undo')}</button>
            <button class="icon-btn" data-hist="delete" title="حذف" aria-label="حذف الطلب">${icon('trash')}</button>
          </div></td>
        </tr>`).join('')}
      </tbody>
    </table></div>
    ${list.length > LIMIT ? `<p class="table-note">يظهر أحدث ${LIMIT} طلب من ${list.length}. استخدم البحث أو التصدير لرؤية الباقي.</p>` : ''}`;
}

$('#historyBody').addEventListener('click', async e => {
  const btn = e.target.closest('[data-hist]');
  if (!btn) return;
  const o = findOrder(Number(btn.closest('[data-id]').dataset.id));
  if (!o) return;
  if (btn.dataset.hist === 'back') {
    goBack(o);
    saveOrders();
    renderAll();
    toast(`الطلب #${o.id} رجع إلى «جاهز للمندوب»`);
  } else {
    await deleteOrder(o);
  }
});

$('#historySearch').addEventListener('input', e => { state.histSearch = e.target.value; renderHistory(); });

// تصدير السجل كملف CSV يفتح في Excel
$('#btnExport').addEventListener('click', () => {
  const done = orders.filter(o => o.stage === 4).sort((a, b) => a.times[4] - b.times[4]);
  if (!done.length) { toast('لا توجد طلبات مكتملة للتصدير'); return; }

  const iso = ts => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const head = ['رقم الطلب', 'العميل', 'الجوال', 'عدد القطع', 'المندوب (أحضره)', 'المندوب (استلمه)',
    'وقت الاستلام', 'جاهز في', 'وقت التسليم', 'وقت التجهيز (دقيقة)', 'المدة الكاملة (دقيقة)', 'ملاحظات'];
  const rows = done.map(o => [
    o.id, o.customer, o.phone, o.items, o.agent, o.pickupAgent || '',
    iso(o.times[0]), iso(o.times[3]), iso(o.times[4]),
    Math.round((o.times[3] - o.times[0]) / MIN), Math.round((o.times[4] - o.times[0]) / MIN), o.notes || '',
  ]);
  const cell = c => {
    let s = String(c ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // حماية من تنفيذ المعادلات في Excel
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

/* ============ بيانات تجريبية + مسح ============ */

function buildDemoOrders() {
  const customers = ['فندق الريم', 'مطعم السنبلة', 'عبدالله الحربي', 'نورة القحطاني', 'مستوصف الشفاء',
    'سارة العتيبي', 'صالون لمسة', 'محمد الدوسري', 'ريم الشمري', 'فيصل المطيري', 'مقهى ركن', 'هند الزهراني'];
  const agents = ['أحمد', 'خالد', 'يوسف', 'ماجد'];
  const notes = ['', '', '', '', 'غسيل بارد للقطع الملونة', 'بدون نشا', 'كوي فقط للثياب', 'قطع حساسة'];
  const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const pick = arr => arr[rnd(0, arr.length - 1)];
  const now = Date.now();
  const list = [];

  const make = (times, stage) => {
    const agent = pick(agents);
    const o = {
      customer: pick(customers),
      phone: `05${String(rnd(0, 99999999)).padStart(8, '0')}`,
      agent,
      items: rnd(3, 28),
      notes: pick(notes),
      stage,
      times,
    };
    if (stage === 4) o.pickupAgent = Math.random() < 0.7 ? agent : pick(agents);
    list.push(o);
  };

  // طلبات مكتملة لآخر 95 يوم
  for (let d = 95; d >= 0; d--) {
    const day = addDays(startOfDay(now), -d);
    const isFriday = new Date(day).getDay() === 5;
    const n = isFriday ? rnd(0, 2) : rnd(2, 6);
    for (let k = 0; k < n; k++) {
      const t0 = day + rnd(8 * 60, 17 * 60) * MIN;
      const t1 = t0 + rnd(5, 45) * MIN;
      const t2 = t1 + rnd(40, 95) * MIN;
      const t3 = t2 + rnd(25, 70) * MIN;
      const t4 = t3 + rnd(15, 160) * MIN;
      if (t4 < now - 30 * MIN) make([t0, t1, t2, t3, t4], 4);
    }
  }

  // طلبات حالية في مراحل مختلفة: [المرحلة، كم دقيقة لها فيها]
  [[0, 8], [0, 22], [1, 15], [1, 50], [2, 30], [3, 12], [3, 65]].forEach(([stage, mins]) => {
    const back = [rnd(10, 30), rnd(45, 80), rnd(25, 50)];
    const times = [];
    let t = now - mins * MIN;
    times[stage] = t;
    for (let s = stage - 1; s >= 0; s--) { t -= back[s] * MIN; times[s] = t; }
    make(times, stage);
  });

  list.sort((a, b) => a.times[0] - b.times[0]);
  return list.map((o, i) => ({ id: 1001 + i, ...o }));
}

async function loadDemo() {
  if (orders.length) {
    const ok = await confirmAsk('تحميل بيانات تجريبية', 'سيتم استبدال كل البيانات الحالية ببيانات تجريبية. متأكد؟', 'استبدال');
    if (!ok) return;
  }
  orders = buildDemoOrders();
  saveOrders();
  renderAll();
  toast('تم تحميل بيانات تجريبية');
}

$('#btnDemo').addEventListener('click', loadDemo);
document.addEventListener('click', e => { if (e.target.closest('[data-demo]')) loadDemo(); });

$('#btnReset').addEventListener('click', async () => {
  if (!orders.length) { toast('لا توجد بيانات لمسحها'); return; }
  const ok = await confirmAsk('مسح كل البيانات', 'سيتم حذف كل الطلبات الحالية والسجل نهائيًا. لا يمكن التراجع.', 'مسح الكل');
  if (!ok) return;
  orders = [];
  saveOrders();
  renderAll();
  toast('تم مسح كل البيانات');
});

/* ============ الإشعار السفلي ============ */

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ============ التشغيل ============ */

// إضافة الأيقونات للعناصر الثابتة في الصفحة
$$('[data-icon]').forEach(el => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)));

window.addEventListener('hashchange', route);

// لو انفتح الموقع في أكثر من تبويب: نحدّث البيانات
window.addEventListener('storage', e => {
  if (e.key === STORE_KEY) { orders = loadOrders(); renderAll(); }
});

// تحديث الأوقات ("منذ ...") كل 30 ثانية
setInterval(() => {
  if (document.querySelector('dialog[open]')) return;
  if (currentPage() === 'orders') renderBoard();
}, 30 * 1000);

route();
