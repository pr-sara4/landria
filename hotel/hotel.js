'use strict';
/* =====================================================
   لاندريا — بوابة الفنادق (حساب أعمال)
   الرئيسية · طلبات الغسيل · طلب جديد · معلومات المنشأة · إدارة الفروع
   ===================================================== */

const db = makeClient('hotel');
const HOTEL_TYPES = ['hotel', 'furnished_apartments', 'restaurant'];
const PAGES = ['home', 'orders', 'new', 'facility', 'branches'];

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

  // تذكير بإكمال البيانات
  const needFacility = !facilityComplete(facility, true);
  const needBranch = !branches.length;
  const notice = $('#setupNotice');
  notice.hidden = !needFacility && !needBranch;
  if (!notice.hidden) {
    notice.innerHTML = `
      <p>${[needBranch ? '<b>أضيفوا فرع واحد على الأقل</b> عشان تقدرون تطلبون' : '', needFacility ? 'كمّلوا معلومات المنشأة' : '']
        .filter(Boolean).join('، و')}.</p>
      ${needFacility ? `<a class="btn btn-light btn-sm" href="#facility">${icon('building')}معلومات المنشأة</a>` : ''}
      ${needBranch ? `<a class="btn btn-primary btn-sm" href="#branches">${icon('plus')}إضافة فرع</a>` : ''}`;
  }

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
  if (currentPage() === 'orders') renderOrders();
  if ($('#dlgOrder').open && openOrderId) renderOrderDetails();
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

  const grid = $('#noItems');
  if (!grid.children.length || grid.dataset.count !== String(types.length)) {
    grid.dataset.count = String(types.length);
    grid.innerHTML = types.map(t => `
      <div class="item-cell" data-item="${t.id}">
        <span>${esc(t.name)}</span>
        <div class="stepper sm">
          <button type="button" data-q="1" aria-label="زيادة ${esc(t.name)}">${icon('plus')}</button>
          <input class="input" type="text" inputmode="numeric" dir="ltr" maxlength="4" value="0" aria-label="عدد ${esc(t.name)}">
          <button type="button" data-q="-1" aria-label="إنقاص ${esc(t.name)}">${icon('minus')}</button>
        </div>
      </div>`).join('');
  }
  updateTotal();
}

function readItems() {
  return $$('#noItems .item-cell').map(c => ({ item_id: Number(c.dataset.item), qty: toInt($('input', c).value) }));
}

function updateTotal() {
  const items = readItems();
  $$('#noItems .item-cell').forEach((c, i) => c.classList.toggle('on', items[i].qty > 0));
  const n = items.reduce((s, l) => s + (l.qty || 0), 0);
  $('#noTotal').textContent = n ? piecesText(n) : '0 قطعة';
}

$('#noItems').addEventListener('click', e => {
  const b = e.target.closest('[data-q]');
  if (!b) return;
  const input = $('input', b.closest('.item-cell'));
  input.value = Math.min(9999, Math.max(0, (toInt(input.value) || 0) + Number(b.dataset.q)));
  updateTotal();
});
$('#noItems').addEventListener('input', updateTotal);

formNew.addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('#noError');
  const show = m => { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  if (!branches.length) return show('أضيفوا فرع أول من «إدارة الفروع».');
  const items = readItems();
  if (items.some(l => Number.isNaN(l.qty) || l.qty > 9999)) return show('اكتبوا أرقام صحيحة للكميات (من 0 إلى 9999).');
  const lines = items.filter(l => l.qty > 0);
  if (!lines.length) return show('اكتبوا عدد القطع لصنف واحد على الأقل.');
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
      $$('#noItems input').forEach(i => { i.value = '0'; });
      updateTotal();
      await loadOrders().catch(() => {});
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
  const page = currentPage();
  PAGES.forEach(p => { $(`#page-${p}`).hidden = p !== page; });
  $$('.nav a').forEach(a => a.classList.toggle('active', a.dataset.page === page));
  if (page === 'orders') renderOrders();
  if (page === 'new') renderNewForm();
  if (page === 'facility' && !mounted.facility) {
    mounted.facility = true;
    renderFacilityForm($('#facilityForm'), {
      db, me, types: HOTEL_TYPES,
      onSaved: f => { facility = f; renderAll(); },
    });
  }
  if (page === 'branches' && !mounted.branches) {
    mounted.branches = true;
    renderBranches($('#branchesBox'), {
      db,
      onChange: list => { branches = list; renderAll(); },
    });
  }
  window.scrollTo(0, 0);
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
  onReady: async profile => {
    me = profile;
    try {
      await Promise.all([loadSetup(), loadOrders()]);
    } catch (e) {
      toast(errText(e));
    }
    renderAll();
    window.addEventListener('hashchange', route);
    // أول دخول بدون فروع: نوديهم يكمّلون البيانات
    if (!location.hash && !branches.length) location.hash = facilityComplete(facility, true) ? '#branches' : '#facility';
    route();
    watchChanges(db, async () => { await loadOrders(); renderAll(); }, setConn);
    setInterval(() => { if (!document.querySelector('dialog[open]')) renderAll(); }, 30 * 1000);
  },
});
