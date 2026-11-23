'use strict';
/* =====================================================
   لاندريا — بوابة الفنادق
   الفندق يطلب مندوب بعدد القطع الإجمالي، ويتابع الطلب لين يرجع له
   ===================================================== */

const db = makeClient('hotel');
let me = null;
let active = [];        // الطلبات الجارية
let past = [];          // آخر الطلبات المنتهية (مسلّمة أو ملغية)
let totals = { all: 0, done: 0 };
let lastStatus = null;  // آخر حالة لكل طلب (عشان ننبه لما تتغير)
const openIds = new Set(); // الطلبات المفتوح تفاصيلها
const view = { filter: 'all', sort: 'new' };

const TRACK = ['الطلب', 'الاستلام', 'الغسيل', 'التوصيل', 'تم'];
const TRACK_AT = { requested: 0, to_hotel: 1, to_laundry: 2, washing: 2, ready: 3, return_assigned: 3, out: 3, delivered: 5 };

// شارة الحالة
const BADGE = {
  requested: ['بانتظار المندوب', 'wait'],
  to_hotel: ['تم قبول الطلب', ''],
  to_laundry: ['في الطريق للمغسلة', ''],
  washing: ['في المغسلة', ''],
  ready: ['جاهز', 'strong'],
  return_assigned: ['جاهز', 'strong'],
  out: ['في الطريق إليكم', 'strong'],
  delivered: ['تم التسليم', 'done'],
  cancelled: ['ملغي', 'off'],
};

/* ============ البيانات ============ */

async function load() {
  const [a, b, t, d] = await Promise.all([
    db.from('orders').select('*').is('delivered_at', null).is('cancelled_at', null).order('id', { ascending: false }),
    db.from('orders').select('*').or('delivered_at.not.is.null,cancelled_at.not.is.null').order('id', { ascending: false }).limit(30),
    db.from('orders').select('id', { count: 'exact', head: true }).is('cancelled_at', null),
    db.from('orders').select('id', { count: 'exact', head: true }).not('delivered_at', 'is', null),
  ]);
  for (const r of [a, b, t, d]) if (r.error) throw r.error;
  active = a.data.map(rowToOrder);
  past = b.data.map(rowToOrder);
  totals = { all: t.count || 0, done: d.count || 0 };
  notifyChanges();
}

// تنبيه بسيط لما تتغير حالة طلب (مثلاً المندوب قبل، أو الغسيل في الطريق)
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

/* ============ العرض ============ */

function statusText(o) {
  switch (tripStatus(o)) {
    case 'requested':
      return ['بانتظار مندوب يقبل الطلب', `أُرسل لكل المناديب ${ago(o.requestedAt)}`];
    case 'to_hotel':
      return [`المندوب ${o.agent} في الطريق إليكم`, `قبل الطلب ${ago(o.pickupAcceptedAt)}`];
    case 'to_laundry':
      return ['المندوب استلم الغسيل وهو في الطريق للمغسلة', `عدد القطع المستلمة: ${o.items}`];
    case 'washing':
      return ['الغسيل في المغسلة', `المرحلة الحالية: ${STAGES[o.stage].name}`];
    case 'ready':
      return ['الغسيل جاهز', 'بانتظار مندوب يستلمه من المغسلة ويوصله لكم'];
    case 'return_assigned':
      return ['الغسيل جاهز', `المندوب ${o.returnDriverName} بيستلمه من المغسلة ويوصله لكم`];
    case 'out':
      return [`المندوب ${o.returnDriverName || o.pickupAgent} في الطريق إليكم بالغسيل`, `طلع من المغسلة ${ago(o.times[4])}`];
    case 'delivered':
      return ['تم التسليم', fmtDateTime(o.deliveredAt)];
    case 'cancelled':
      return ['الطلب ملغي', fmtDateTime(o.cancelledAt)];
    default:
      return ['', ''];
  }
}

// المندوب اللي يخص المرحلة الحالية (مندوب الاستلام أو التوصيل)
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

function orderCard(o) {
  const st = tripStatus(o);
  const [badge, tone] = BADGE[st] || ['', ''];
  const [title, sub] = statusText(o);
  const d = currentDriver(o);
  const canCancel = st === 'requested' || st === 'to_hotel';
  const open = openIds.has(o.id);
  return `
    <article class="h-order" data-id="${o.id}">
      <div class="h-order-top">
        <span class="h-order-id">#${o.id}</span>
        <span class="badge ${tone}">${badge}</span>
      </div>
      <dl class="h-order-rows">
        <div><dt>عدد القطع</dt><dd>${o.items}</dd></div>
        <div><dt>تاريخ الطلب</dt><dd>${fmtDateTime(o.requestedAt || o.createdAt)}</dd></div>
      </dl>
      <button type="button" class="h-details" data-act="toggle" aria-expanded="${open}">التفاصيل${icon('chevron')}</button>
      <div class="h-more" ${open ? '' : 'hidden'}>
        <div class="task-status">${esc(title)}<small>${esc(sub)}</small></div>
        ${d ? `<div class="task-line">${icon('truck')}<span>المندوب: ${esc(d.name)}${d.phone ? ` · <a href="${telHref(d.phone)}" dir="ltr">${esc(d.phone)}</a>` : ''}</span></div>` : ''}
        ${o.notes ? `<div class="task-line">${icon('clipboard')}<span>${esc(o.notes)}</span></div>` : ''}
        ${st === 'cancelled' ? '' : tracker(o)}
        ${canCancel || d?.phone ? `
          <div class="task-actions">
            ${d?.phone ? `<a class="btn btn-light" href="${telHref(d.phone)}">${icon('phone')}اتصل بالمندوب</a>` : ''}
            ${canCancel ? `<button class="btn btn-light" data-act="cancel">${icon('x')}إلغاء الطلب</button>` : ''}
          </div>` : ''}
      </div>
    </article>`;
}

const countText = n => (n === 0 ? 'لا طلبات' : plural(n, ['طلب واحد', 'طلبان', 'طلبات', 'طلبًا']));

function render() {
  $('#stTotal').textContent = totals.all;
  $('#stActive').textContent = active.length;
  $('#stDone').textContent = totals.done;

  const pick = {
    all: () => [...active, ...past.filter(o => !o.cancelledAt)],
    active: () => active,
    done: () => past.filter(o => o.deliveredAt),
    cancelled: () => past.filter(o => o.cancelledAt),
  }[view.filter];
  const list = pick().sort((a, b) => (view.sort === 'new' ? b.id - a.id : a.id - b.id));

  $('#listTitle').textContent = { all: 'الطلبات', active: 'الطلبات الحالية', done: 'الطلبات المكتملة', cancelled: 'الطلبات الملغية' }[view.filter];
  $('#listCount').textContent = countText(list.length);
  $('#orderList').innerHTML = list.length
    ? list.map(orderCard).join('')
    : `<div class="card empty">
        <div class="empty-icon">${icon('inbox')}</div>
        <h3>${view.filter === 'cancelled' ? 'ما فيه طلبات ملغية' : 'ما فيه طلبات هنا'}</h3>
        <p>لما يصير عندكم غسيل، افتحوا «إنشاء طلب استلام جديد» فوق واكتبوا العدد.</p>
      </div>`;
}

$('#filterView').addEventListener('change', e => { view.filter = e.target.value; render(); });
$('#sortOrder').addEventListener('change', e => { view.sort = e.target.value; render(); });

$('#orderList').addEventListener('click', async e => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const id = Number(btn.closest('[data-id]').dataset.id);

  if (btn.dataset.act === 'toggle') {
    if (openIds.has(id)) openIds.delete(id); else openIds.add(id);
    render();
    return;
  }
  const ok = await confirmAsk('إلغاء الطلب', `متأكدين تبون تلغون الطلب #${id}؟`, 'إلغاء الطلب');
  if (!ok) return;
  await busy(btn, async () => {
    try {
      await rpc(db, 'hotel_cancel', { p_id: id });
      lastStatus?.set(id, 'cancelled');
      toast(`تم إلغاء الطلب #${id}`);
    } catch (ex) {
      toast(errText(ex));
    }
    await load().catch(() => {});
    render();
  });
});

/* ============ طلب جديد ============ */

const form = $('#formRequest');

function setNewOpen(open) {
  $('#newToggle').setAttribute('aria-expanded', String(open));
  form.hidden = !open;
}
$('#newToggle').addEventListener('click', () => {
  const open = form.hidden;
  setNewOpen(open);
  if (open) form.elements.items.select();
});

form.addEventListener('click', e => {
  const b = e.target.closest('[data-step]');
  if (!b) return;
  const input = form.elements.items;
  const v = (toInt(input.value) || 0) + Number(b.dataset.step);
  input.value = Math.min(9999, Math.max(1, v));
});

form.addEventListener('submit', async e => {
  e.preventDefault();
  const items = toInt(form.elements.items.value);
  const notes = form.elements.notes.value.trim();
  const err = $('#reqError');
  if (!(items >= 1 && items <= 9999)) {
    err.textContent = 'اكتب عدد القطع (من 1 إلى 9999).';
    err.hidden = false;
    return;
  }
  err.hidden = true;

  const waiting = active.find(o => tripStatus(o) === 'requested');
  if (waiting) {
    const ok = await confirmAsk('عندكم طلب بانتظار مندوب',
      `الطلب #${waiting.id} (${piecesText(waiting.items)}) ما زال بانتظار مندوب. تبون ترسلون طلب ثاني منفصل؟`, 'أرسل طلب ثاني');
    if (!ok) return;
  }

  await busy(e.submitter, async () => {
    try {
      const row = await rpc(db, 'hotel_request_pickup', { p_items: items, p_notes: notes });
      form.elements.notes.value = '';
      lastStatus?.set(row.id, 'requested');
      setNewOpen(false);
      await load().catch(() => { active.unshift(rowToOrder(row)); });
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      toast(`تم إرسال الطلب #${row.id} للمندوبين ✓`);
    } catch (ex) {
      err.textContent = errText(ex);
      err.hidden = false;
    }
  });
});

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
  subtitle: 'بوابة الفنادق',
  onReady: async profile => {
    me = profile;
    $('#hotelName').textContent = profile.name;
    try { await load(); } catch (e) { toast(errText(e)); }
    render();
    // أول مرة (ما عندهم ولا طلب): نفتح نموذج الطلب على طول
    if (!active.length && !past.length) setNewOpen(true);
    watchChanges(db, async () => { await load(); render(); }, setConn);
    // تحديث الأوقات ("منذ ...") كل 30 ثانية
    setInterval(() => { if (!document.querySelector('dialog[open]')) render(); }, 30 * 1000);
  },
});
