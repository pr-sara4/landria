'use strict';
/* =====================================================
   لاندريا — بوابة الفنادق
   الفندق يطلب مندوب بعدد القطع الإجمالي، ويتابع الطلب لين يرجع له
   ===================================================== */

const db = makeClient('hotel');
let me = null;
let active = [];     // الطلبات الجارية
let past = [];       // آخر الطلبات المنتهية (مسلّمة أو ملغية)
let lastStatus = null; // آخر حالة لكل طلب (عشان ننبه لما تتغير)

const TRACK = ['الطلب', 'الاستلام', 'الغسيل', 'التوصيل', 'تم'];
const TRACK_AT = { requested: 0, to_hotel: 1, to_laundry: 2, washing: 2, ready: 3, return_assigned: 3, out: 3, delivered: 5 };

/* ============ البيانات ============ */

async function load() {
  const [a, b] = await Promise.all([
    db.from('orders').select('*').is('delivered_at', null).is('cancelled_at', null).order('id', { ascending: false }),
    db.from('orders').select('*').or('delivered_at.not.is.null,cancelled_at.not.is.null').order('id', { ascending: false }).limit(20),
  ]);
  if (a.error) throw a.error;
  if (b.error) throw b.error;
  active = a.data.map(rowToOrder);
  past = b.data.map(rowToOrder);
  notifyChanges();
}

// تنبيه بسيط لما تتغير حالة طلب (مثلاً المندوب قبل، أو الغسيل في الطريق)
function notifyChanges() {
  const now = new Map([...active, ...past].map(o => [o.id, tripStatus(o)]));
  if (lastStatus) {
    const msgs = [];
    for (const [id, st] of now) {
      const before = lastStatus.get(id);
      if (!before || before === st) continue;
      const o = [...active, ...past].find(x => x.id === id);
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
  const st = tripStatus(o);
  switch (st) {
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

function activeCard(o) {
  const st = tripStatus(o);
  const [title, sub] = statusText(o);
  const d = currentDriver(o);
  const canCancel = st === 'requested' || st === 'to_hotel';
  return `
    <article class="task" data-id="${o.id}">
      <div class="task-top">
        <span class="oc-id">#${o.id}</span>
        <span class="when">طلبتوه ${fmtDateTime(o.requestedAt || o.createdAt)}</span>
      </div>
      <div class="task-name">${piecesText(o.items)}</div>
      ${o.notes ? `<div class="task-line">${icon('clipboard')}<span>${esc(o.notes)}</span></div>` : ''}
      <div class="task-status">${esc(title)}<small>${esc(sub)}</small></div>
      ${d ? `<div class="task-line">${icon('truck')}<span>المندوب: ${esc(d.name)}${d.phone ? ` · <a href="${telHref(d.phone)}" dir="ltr">${esc(d.phone)}</a>` : ''}</span></div>` : ''}
      ${tracker(o)}
      ${canCancel || d?.phone ? `
        <div class="task-actions">
          ${d?.phone ? `<a class="btn btn-light" href="${telHref(d.phone)}">${icon('phone')}اتصل بالمندوب</a>` : ''}
          ${canCancel ? `<button class="btn btn-light" data-act="cancel">${icon('x')}إلغاء الطلب</button>` : ''}
        </div>` : ''}
    </article>`;
}

function render() {
  $('#activeCount').textContent = active.length;
  $('#activeList').innerHTML = active.length
    ? active.map(activeCard).join('')
    : `<div class="card empty">
        <div class="empty-icon">${icon('inbox')}</div>
        <h3>ما عندكم طلبات جارية</h3>
        <p>لما يصير عندكم غسيل، اكتبوا العدد فوق واضغطوا «اطلب مندوب».</p>
      </div>`;

  $('#pastList').innerHTML = past.length
    ? `<div class="mini-list">${past.map(o => `
        <div class="mini-row">
          <span class="oc-id">#${o.id}</span>
          <span class="grow">
            <b>${piecesText(o.items)}</b>
            <small>طُلب ${fmtDateTime(o.requestedAt || o.createdAt)}${o.deliveredAt ? ` · سُلّم ${fmtDateTime(o.deliveredAt)}` : ''}</small>
          </span>
          ${o.cancelledAt
            ? '<span class="chip muted">ملغي</span>'
            : `<span class="chip">${icon('check')}تم التسليم</span>`}
        </div>`).join('')}</div>`
    : '<p class="muted-note">لا توجد طلبات سابقة بعد</p>';
}

/* ============ طلب مندوب ============ */

const form = $('#formRequest');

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
      active.unshift(rowToOrder(row));
      lastStatus?.set(row.id, 'requested');
      render();
      toast(`تم إرسال الطلب #${row.id} للمناديب ✓`);
    } catch (ex) {
      err.textContent = errText(ex);
      err.hidden = false;
    }
  });
});

$('#activeList').addEventListener('click', async e => {
  const btn = e.target.closest('[data-act="cancel"]');
  if (!btn) return;
  const id = Number(btn.closest('[data-id]').dataset.id);
  const ok = await confirmAsk('إلغاء الطلب', `متأكدين تبون تلغون الطلب #${id}؟`, 'إلغاء الطلب');
  if (!ok) return;
  await busy(btn, async () => {
    try {
      await rpc(db, 'hotel_cancel', { p_id: id });
      lastStatus?.set(id, 'cancelled');
      await load();
      render();
      toast(`تم إلغاء الطلب #${id}`);
    } catch (ex) {
      toast(errText(ex));
      await load().then(render).catch(() => {});
    }
  });
});

/* ============ التشغيل ============ */

initIcons();
$('#btnLogout').addEventListener('click', () => signOut(db));

startApp({
  db,
  role: 'hotel',
  subtitle: 'بوابة الفنادق',
  onReady: async profile => {
    me = profile;
    $('#hotelName').textContent = profile.name;
    try { await load(); } catch (e) { toast(errText(e)); }
    render();
    watchChanges(db, async () => { await load(); render(); });
    // تحديث الأوقات ("منذ ...") كل 30 ثانية
    setInterval(() => { if (!document.querySelector('dialog[open]')) render(); }, 30 * 1000);
  },
});
