'use strict';
/* =====================================================
   لاندريا — صفحة المغسلة
   البيانات في Supabase وتتحدث لحظيًا بين كل الأجهزة
   (الأدوات المشتركة في shared/common.js)
   ===================================================== */

const OLD_STORE_KEY = 'laundry-orders-v1';            // النسخة القديمة كانت تحفظ في المتصفح
const IMPORTED_FLAG = 'laundry-orders-v1-imported';

// الفترات بين المراحل (للإحصائيات)
const STEP_NAMES = ['انتظار قبل الغسيل', 'الغسيل', 'الكوي والتغليف', 'انتظار المندوب'];

const PAGES = ['orders', 'dashboard', 'history', 'accounts'];

// حالة الواجهة
const state = {
  range: 7,
  search: '',
  histSearch: '',
  views: { daily: 'chart', stages: 'chart', agents: 'chart' },
};

const db = makeClient('admin');
let me = null;          // حساب المغسلة الحالي
let orders = [];        // كل الطلبات
let profiles = [];      // حسابات الفنادق والمناديب
let lastSync = 0;       // آخر updated_at وصلنا
let lastFull = 0;       // آخر تحميل كامل

/* ============ البيانات ============ */

const findOrder = id => orders.find(o => o.id === id);
const inLaundry = o => o.stage != null;                     // وصل المغسلة
const isActive = o => o.stage != null && o.stage < 4;       // قيد التجهيز
const isDone = o => o.stage === 4;                          // سُلّم للمندوب
const isIncoming = o => o.source === 'hotel' && o.stage == null && !o.cancelledAt;
const drivers = () => profiles.filter(p => p.role === 'driver');

function upsertRows(rows) {
  for (const r of rows) {
    const o = rowToOrder(r);
    const i = orders.findIndex(x => x.id === o.id);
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
  return norm(`${o.id} #${o.id} ${o.customer} ${o.phone} ${o.agent} ${o.pickupAgent} ${o.returnDriverName}`).includes(q);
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
  if (page === 'accounts') loadProfiles().then(renderAccounts).catch(e => toast(errText(e)));
}

function renderAll() {
  updateChrome();
  const page = currentPage();
  if (page === 'orders') renderBoard();
  else if (page === 'dashboard') renderDashboard();
  else if (page === 'history') renderHistory();
  else renderAccounts();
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

/* ============ صفحة الطلبات (المراحل) ============ */

function renderBoard() {
  const all = orders.filter(isActive);
  const incoming = orders.filter(isIncoming);
  const ready = all.filter(o => o.stage === 3).length;
  $('#ordersSub').textContent = all.length || incoming.length
    ? `قيد التجهيز الآن: ${all.length} · جاهز بانتظار المندوب: ${ready}${incoming.length ? ` · في الطريق من الفنادق: ${incoming.length}` : ''}`
    : 'لا توجد طلبات حالية. اضغط «طلب جديد» عند وصول المندوب.';

  const q = norm(state.search);
  const now = Date.now();
  renderIncoming(incoming.filter(o => matches(o, q)), incoming.length);

  const active = all.filter(o => matches(o, q));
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

const hotelChip = () => `<span class="chip">${icon('building')}فندق</span>`;

function orderCard(o, now) {
  const s = o.stage;
  const hotel = o.source === 'hotel';
  let trip = '';
  if (hotel && s === 3) {
    trip = o.returnDriverId
      ? `<div class="oc-trip">${icon('truck')}المندوب ${esc(o.returnDriverName)} قبل التوصيل وجاي يستلمه</div>`
      : `<div class="oc-trip">${icon('clock')}ظاهر للمناديب، بانتظار مندوب يوصله للفندق</div>`;
  }
  return `
    <article class="order-card" data-id="${o.id}">
      <div class="oc-top">
        <span class="oc-tags"><span class="oc-id">#${o.id}</span>${hotel ? hotelChip() : ''}</span>
        <span title="وقت الاستلام: ${esc(fmtDateTime(o.times[0]))}">منذ ${fmtDur(now - o.times[0])}</span>
      </div>
      <div class="oc-name">${esc(o.customer)}</div>
      ${o.phone ? `<div class="oc-phone"><span dir="ltr">${esc(o.phone)}</span></div>` : ''}
      <div class="oc-meta">
        <span>${icon('shirt')}${piecesText(o.items)}</span>
        ${o.agent ? `<span>${icon('truck')}${esc(o.agent)}</span>` : ''}
      </div>
      ${o.notes ? `<div class="oc-notes">${esc(o.notes)}</div>` : ''}
      ${trip}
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

$('#board').addEventListener('click', e => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const o = findOrder(Number(btn.closest('[data-id]').dataset.id));
  if (!o) return;

  if (btn.dataset.act === 'next') {
    if (o.stage === 3) { openHandover(o); return; }
    run(btn, () => rpc(db, 'admin_advance', { p_id: o.id, p_from: o.stage }),
      x => `الطلب #${x.id} ← ${STAGES[x.stage].name}`);
  } else if (btn.dataset.act === 'back') {
    run(btn, () => rpc(db, 'admin_back', { p_id: o.id, p_from: o.stage }),
      x => `تم إرجاع الطلب #${x.id} إلى «${STAGES[x.stage].name}»`);
  } else if (btn.dataset.act === 'delete') {
    deleteOrder(o);
  }
});

async function deleteOrder(o) {
  const ok = await confirmAsk('حذف الطلب', `هل تريد حذف الطلب #${o.id} (${o.customer})؟ لا يمكن التراجع عن هذا.`, 'حذف');
  if (!ok) return;
  const { error } = await db.from('orders').delete().eq('id', o.id);
  if (error) { toast(errText(error)); return; }
  orders = orders.filter(x => x.id !== o.id);
  renderAll();
  toast(`تم حذف الطلب #${o.id}`);
}

$('#orderSearch').addEventListener('input', e => { state.search = e.target.value; renderBoard(); });

/* ============ طلبات الفنادق قبل وصولها للمغسلة ============ */

function renderIncoming(list, total) {
  const box = $('#incoming');
  box.hidden = !total;
  if (!total) { box.innerHTML = ''; return; }
  list.sort((a, b) => a.requestedAt - b.requestedAt);
  box.innerHTML = `
    <header class="incoming-head">
      ${icon('building')}
      <h2>طلبات الفنادق قبل وصولها للمغسلة</h2>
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
    to_hotel: `${icon('truck')}${esc(o.agent)} قبل الطلب وفي الطريق للفندق`,
    to_laundry: `${icon('truck')}${esc(o.agent)} استلم الغسيل وجاي للمغسلة`,
  }[st];
  return `
    <article class="order-card" data-id="${o.id}">
      <div class="oc-top">
        <span class="oc-tags"><span class="oc-id">#${o.id}</span>${hotelChip()}</span>
        <span>${fmtDateTime(o.requestedAt)}</span>
      </div>
      <div class="oc-name">${esc(o.customer)}</div>
      <div class="oc-meta">
        <span>${icon('shirt')}${piecesText(o.items)}</span>
        ${o.phone ? `<span>${icon('phone')}<span dir="ltr">${esc(o.phone)}</span></span>` : ''}
      </div>
      ${o.notes ? `<div class="oc-notes">${esc(o.notes)}</div>` : ''}
      <div class="oc-trip">${line}</div>
      <div class="oc-actions">
        <button class="btn ${st === 'to_laundry' ? 'btn-primary' : 'btn-light'} btn-sm" data-inc="receive">${icon('check')}وصل المغسلة</button>
        ${st !== 'to_laundry' ? `<button class="icon-btn" data-inc="cancel" title="إلغاء الطلب" aria-label="إلغاء الطلب">${icon('x')}</button>` : ''}
      </div>
    </article>`;
}

$('#incoming').addEventListener('click', async e => {
  const btn = e.target.closest('[data-inc]');
  if (!btn) return;
  const o = findOrder(Number(btn.closest('[data-id]').dataset.id));
  if (!o) return;
  if (btn.dataset.inc === 'receive') {
    run(btn, () => rpc(db, 'receive_at_laundry', { p_id: o.id }), x => `الطلب #${x.id} وصل المغسلة ← ${STAGES[0].name}`);
  } else {
    const ok = await confirmAsk('إلغاء طلب الفندق', `إلغاء الطلب #${o.id} من ${o.customer}؟ بيختفي من عند المناديب، والفندق بيشوفه ملغي.`, 'إلغاء الطلب');
    if (ok) run(null, () => rpc(db, 'admin_cancel', { p_id: o.id }), `تم إلغاء الطلب #${o.id}`);
  }
});

/* ============ طلب جديد (حضوري) ============ */

function openNew() {
  const form = $('#formNew');
  form.reset();
  $('#newError').hidden = true;
  $('#dlgNew').showModal();
  form.elements.customer.focus();
}
$('#btnNewOrder').addEventListener('click', openNew);

$('#formNew').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target.elements;
  const data = {
    p_customer: f.customer.value.trim(),
    p_phone: normDigits(f.phone.value).trim(),
    p_agent: f.agent.value.trim(),
    p_items: toInt(f.items.value),
    p_notes: f.notes.value.trim(),
  };
  const err = $('#newError');
  if (!data.p_customer || !data.p_agent || !(data.p_items >= 1 && data.p_items <= 9999)) {
    err.textContent = 'فضلاً عبّئ اسم العميل واسم المندوب وعدد القطع.';
    err.hidden = false;
    return;
  }
  const row = await run(e.submitter, () => rpc(db, 'admin_create_order', data), x => `تم تسجيل الطلب #${x.id} ✓`);
  if (!row) return;
  $('#dlgNew').close();
  if (currentPage() !== 'orders') location.hash = '#orders';
});

/* ============ التسليم للمندوب ============ */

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
        <p>تظهر الإحصائيات بعد تسليم أول طلب للمندوب.</p>
      </div>`;
    return;
  }

  const N = state.range;
  const today = startOfDay(Date.now());
  const from = addDays(today, -(N - 1));
  const to = addDays(today, 1);
  const inRange = ts => ts >= from && ts < to;

  const done = allDone.filter(o => inRange(o.times[4]));
  const active = known.filter(isActive);
  const doneToday = allDone.filter(o => o.times[4] >= today && o.times[4] < to).length;
  const prepAvg = avg(done.map(o => o.times[3] - o.times[0]));
  const totalAvg = avg(done.map(o => o.times[4] - o.times[0]));
  const pieces = done.reduce((s, o) => s + o.items, 0);
  const readyNow = active.filter(o => o.stage === 3).length;
  const hotelDone = done.filter(o => o.source === 'hotel').length;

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
      ${tile('washer', 'مرات الغسيل (طلبات مكتملة)', done.length, `اليوم: ${doneToday} · منها للفنادق: ${hotelDone}`)}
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
  done.forEach(o => { const a = o.agent || '—'; counts.set(a, (counts.get(a) || 0) + 1); });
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

// سطر إضافي لطلبات الفنادق: هل وصل للفندق؟
function hotelDeliveryNote(o) {
  if (o.source !== 'hotel') return '';
  return o.deliveredAt
    ? `<div class="cell-sub">${icon('building')} سُلّم للفندق ${fmtDateTime(o.deliveredAt)}</div>`
    : `<div class="cell-sub">${icon('truck')} مع المندوب، في الطريق للفندق</div>`;
}

function renderHistory() {
  const all = orders.filter(isDone);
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
            ${hotelDeliveryNote(o)}
          </td>
          <td>${o.items}</td>
          <td>${esc(o.agent || '—')}</td>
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

$('#historyBody').addEventListener('click', e => {
  const btn = e.target.closest('[data-hist]');
  if (!btn) return;
  const o = findOrder(Number(btn.closest('[data-id]').dataset.id));
  if (!o) return;
  if (btn.dataset.hist === 'back') {
    run(btn, () => rpc(db, 'admin_back', { p_id: o.id, p_from: 4 }), x => `الطلب #${x.id} رجع إلى «جاهز للمندوب»`);
  } else {
    deleteOrder(o);
  }
});

$('#historySearch').addEventListener('input', e => { state.histSearch = e.target.value; renderHistory(); });

// تصدير السجل كملف CSV يفتح في Excel
$('#btnExport').addEventListener('click', () => {
  const done = orders.filter(isDone).sort((a, b) => a.times[4] - b.times[4]);
  if (!done.length) { toast('لا توجد طلبات مكتملة للتصدير'); return; }

  const iso = ts => { if (!ts) return ''; const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const head = ['رقم الطلب', 'النوع', 'العميل', 'الجوال', 'عدد القطع', 'المندوب (أحضره)', 'المندوب (استلمه)',
    'وقت الاستلام', 'جاهز في', 'وقت التسليم', 'سُلّم للفندق في', 'وقت التجهيز (دقيقة)', 'المدة الكاملة (دقيقة)', 'ملاحظات'];
  const rows = done.map(o => [
    o.id, o.source === 'hotel' ? 'فندق' : 'حضوري', o.customer, o.phone, o.items, o.agent, o.pickupAgent,
    iso(o.times[0]), iso(o.times[3]), iso(o.times[4]), iso(o.deliveredAt),
    Math.round((o.times[3] - o.times[0]) / MIN), Math.round((o.times[4] - o.times[0]) / MIN), o.notes,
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

/* ============ الفنادق والمناديب ============ */

// رابط صفحة الفنادق/المناديب (على الجهاز نفتح الملف مباشرة، وعلى الاستضافة المجلد)
function portalUrl(folder) {
  const path = location.protocol === 'file:' ? `${folder}/index.html` : `${folder}/`;
  return new URL(path, location.href).href;
}

function renderAccounts() {
  const root = $('#accountsBody');
  const hotels = profiles.filter(p => p.role === 'hotel');
  const drv = drivers();
  const activeCount = id => orders.filter(o =>
    !o.cancelledAt && !o.deliveredAt && o.source === 'hotel'
    && (o.hotelId === id || (o.stage == null && o.pickupDriverId === id) || (o.stage >= 3 && o.returnDriverId === id))).length;

  const actions = p => `
    <div class="cell-actions">
      <button class="icon-btn" data-acc="edit" title="تعديل البيانات" aria-label="تعديل البيانات">${icon('edit')}</button>
      <button class="icon-btn" data-acc="pass" title="كلمة مرور جديدة" aria-label="كلمة مرور جديدة">${icon('key')}</button>
      <button class="icon-btn" data-acc="toggle" title="${p.active ? 'إيقاف الحساب' : 'تفعيل الحساب'}" aria-label="${p.active ? 'إيقاف الحساب' : 'تفعيل الحساب'}">${icon('power')}</button>
    </div>`;
  const status = p => `<span class="status-dot ${p.active ? '' : 'off'}">${p.active ? 'نشط' : 'موقوف'}</span>`;

  const table = (rows, kind) => {
    if (!rows.length) {
      return `<div class="empty">
        <div class="empty-icon">${icon(kind === 'hotel' ? 'building' : 'truck')}</div>
        <h3>${kind === 'hotel' ? 'لا توجد فنادق بعد' : 'لا يوجد مناديب بعد'}</h3>
        <p>${kind === 'hotel' ? 'أضف الفندق، وأرسل له الرابط وبيانات الدخول، ويقدر يطلب مندوب من جواله.' : 'أضف المندوب، وأرسل له رابط صفحة المناديب وبيانات الدخول.'}</p>
        <button class="btn btn-primary" data-new-account="${kind}">${icon('plus')}${kind === 'hotel' ? 'إضافة فندق' : 'إضافة مندوب'}</button>
      </div>`;
    }
    return `
      <div class="table-wrap"><table class="table">
        <thead><tr>
          <th>${kind === 'hotel' ? 'الفندق' : 'المندوب'}</th><th>اسم المستخدم</th><th>الجوال</th>
          <th>${kind === 'hotel' ? 'طلبات جارية' : 'مهام جارية'}</th><th>الحالة</th><th></th>
        </tr></thead>
        <tbody>${rows.map(p => `
          <tr data-pid="${p.id}" class="${p.active ? '' : 'row-off'}">
            <td>
              <div>${esc(p.name)}</div>
              ${p.address ? `<div class="cell-sub">${esc(p.address)}</div>` : ''}
            </td>
            <td><span dir="ltr">${esc(p.username)}</span></td>
            <td>${p.phone ? `<span dir="ltr">${esc(p.phone)}</span>` : '—'}</td>
            <td>${activeCount(p.id)}</td>
            <td>${status(p)}</td>
            <td>${actions(p)}</td>
          </tr>`).join('')}
        </tbody>
      </table></div>`;
  };

  root.innerHTML = `
    <section class="card">
      <header class="card-head">
        <div><h3>الروابط</h3><p>أرسل الرابط مع بيانات الدخول لكل فندق أو مندوب.</p></div>
      </header>
      <div class="card-body links">
        <div class="copy-row">
          <span class="lbl">بوابة الفنادق</span>
          <code>${esc(portalUrl('hotel'))}</code>
          <button class="btn btn-light btn-sm" data-copy="${esc(portalUrl('hotel'))}">${icon('copy')}نسخ</button>
        </div>
        <div class="copy-row">
          <span class="lbl">صفحة المناديب</span>
          <code>${esc(portalUrl('driver'))}</code>
          <button class="btn btn-light btn-sm" data-copy="${esc(portalUrl('driver'))}">${icon('copy')}نسخ</button>
        </div>
        <div class="copy-row">
          <span class="lbl">حسابك</span>
          <code>${esc(me?.username || '')}</code>
          <button class="btn btn-light btn-sm" id="btnMyPass">${icon('key')}تغيير كلمة مروري</button>
        </div>
      </div>
    </section>
    <section class="card">
      <header class="card-head">
        <div><h3>الفنادق</h3><p>${hotelsText(hotels.length)}</p></div>
      </header>
      <div class="card-body flush">${table(hotels, 'hotel')}</div>
    </section>
    <section class="card">
      <header class="card-head">
        <div><h3>المناديب</h3><p>كل مندوب نشط يشوف طلبات الفنادق، وأول واحد يقبل ياخذ الطلب.</p></div>
      </header>
      <div class="card-body flush">${table(drv, 'driver')}</div>
    </section>`;
}

// عدد الفنادق بصيغة صحيحة
function hotelsText(n) { return n === 0 ? 'لا توجد فنادق' : plural(n, ['فندق واحد', 'فندقان', 'فنادق', 'فندقًا']); }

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

function genPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, b => chars[b % chars.length]).join('');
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
  const isHotel = role === 'hotel';
  $('#accTitle').textContent = p ? `تعديل ${p.name}` : (isHotel ? 'إضافة فندق' : 'إضافة مندوب');
  $('#accSub').textContent = p
    ? `اسم المستخدم: ${p.username}`
    : (isHotel ? 'الفندق يدخل بهذي البيانات ويطلب مندوب.' : 'المندوب يدخل بهذي البيانات ويشوف طلبات الفنادق.');
  $('#accNameLabel').textContent = isHotel ? 'اسم الفندق *' : 'اسم المندوب *';
  $$('[data-create-only]', form).forEach(el => { el.hidden = Boolean(p); });
  $$('[data-hotel-only]', form).forEach(el => { el.hidden = !isHotel; });
  $('#accError').hidden = true;
  $('#accCreds').hidden = true;
  $('#accFoot').innerHTML = `
    <button type="button" class="btn btn-light" data-close>إلغاء</button>
    <button type="submit" class="btn btn-primary">${p ? 'حفظ' : 'إنشاء الحساب'}</button>`;
  $$('.form-grid', form).forEach(el => { el.hidden = false; });
  if (p) {
    f.name.value = p.name;
    f.phone.value = p.phone || '';
    f.address.value = p.address || '';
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
  const body = {
    name: f.name.value.trim(),
    phone: normDigits(f.phone.value).trim(),
  };
  if (accRole === 'hotel') body.address = f.address.value.trim();
  if (!body.name) { show(accRole === 'hotel' ? 'اكتب اسم الفندق.' : 'اكتب اسم المندوب.'); return; }

  if (!accEditing) {
    body.action = 'create';
    body.role = accRole;
    body.username = f.username.value.trim().toLowerCase();
    body.password = f.password.value;
    if (!/^[a-z0-9._-]{3,32}$/.test(body.username)) { show(ERRORS.BAD_USERNAME); return; }
    if (body.password.length < 8) { show(ERRORS.BAD_PASSWORD); return; }
  } else {
    body.action = 'update';
    body.id = accEditing.id;
  }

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
  const url = portalUrl(p.role === 'hotel' ? 'hotel' : 'driver');
  const msg = `السلام عليكم، هذي بيانات دخول ${p.name} في لاندريا:\nالرابط: ${url}\nاسم المستخدم: ${p.username}\nكلمة المرور: ${password}`;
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
  if (password.length < 8) { err.textContent = ERRORS.BAD_PASSWORD; err.hidden = false; return; }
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

/* ============ استيراد بيانات النسخة القديمة ============ */

function oldOrders() {
  try {
    const d = JSON.parse(localStorage.getItem(OLD_STORE_KEY) || '[]');
    return Array.isArray(d) ? d : [];
  } catch { return []; }
}
function updateImportBtn() {
  let done = false;
  try { done = localStorage.getItem(IMPORTED_FLAG) === '1'; } catch { /* لا شيء */ }
  $('#btnImport').hidden = done || !oldOrders().length;
}

$('#btnImport').addEventListener('click', async e => {
  const btn = e.currentTarget;
  const list = oldOrders();
  if (!list.length) return;
  const ok = await confirmAsk('استيراد الطلبات القديمة',
    `فيه ${ordersText(list.length)} محفوظة في هذا المتصفح من النسخة السابقة. نرفعها لقاعدة البيانات عشان تظهر في السجل والإحصائيات؟`, 'استيراد');
  if (!ok) return;
  await busy(btn, async () => {
    try {
      let n = 0;
      for (let i = 0; i < list.length; i += 500) {
        n += await rpc(db, 'admin_import_orders', { p_rows: list.slice(i, i + 500) });
      }
      try { localStorage.setItem(IMPORTED_FLAG, '1'); } catch { /* لا شيء */ }
      await loadAllOrders();
      renderAll();
      updateImportBtn();
      toast(n === list.length ? `تم استيراد ${ordersText(n)} ✓` : `تم استيراد ${n} من ${list.length} (الباقي مستورد من قبل أو بياناته ناقصة)`);
    } catch (ex) { toast(errText(ex)); }
  });
});

/* ============ التشغيل ============ */

initIcons();
$('#btnLogout').addEventListener('click', () => signOut(db));

startApp({
  db,
  role: 'admin',
  subtitle: 'لوحة المغسلة',
  onReady: async profile => {
    me = profile;
    $('#meName').textContent = profile.name;
    try {
      await Promise.all([loadAllOrders(), loadProfiles()]);
    } catch (e) {
      toast(errText(e));
    }
    window.addEventListener('hashchange', route);
    route();
    updateImportBtn();
    watchChanges(db, async () => { await syncOrders(); renderAll(); });

    // تحديث الأوقات ("منذ ...") كل 30 ثانية
    setInterval(() => {
      if (document.querySelector('dialog[open]')) return;
      if (currentPage() === 'orders') renderBoard();
    }, 30 * 1000);
  },
});
