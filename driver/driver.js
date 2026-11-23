'use strict';
/* =====================================================
   لاندريا — صفحة المندوب
   يشوف طلبات الفنادق المتاحة (استلام أو توصيل)، أول واحد يقبل ياخذها
   ===================================================== */

const db = makeClient('driver');
let me = null;
let orders = [];
let tab = 'open';
let seenOpen = null;     // الطلبات المتاحة اللي شفناها (عشان ننبه على الجديد)
let freshIds = new Set();
let prevMine = new Set();
let today = { pickups: 0, deliveries: 0 };

const isOpenPickup = o => o.stage == null && !o.pickupDriverId && !o.cancelledAt;
const isOpenReturn = o => o.stage === 3 && !o.returnDriverId && !o.cancelledAt;
const isMine = o => !o.cancelledAt && (
  (o.pickupDriverId === me.id && o.stage == null)
  || (o.returnDriverId === me.id && (o.stage === 3 || (o.stage === 4 && !o.deliveredAt))));

/* ============ البيانات ============ */

async function load() {
  const dayAgo = new Date(Date.now() - DAY).toISOString();
  const t0 = new Date(startOfDay(Date.now())).toISOString();
  const [a, b] = await Promise.all([
    db.from('orders').select('*').is('delivered_at', null)
      .or(`cancelled_at.is.null,cancelled_at.gte."${dayAgo}"`).order('id'),
    db.from('orders').select('id,pickup_driver_id,return_driver_id,collected_at,delivered_at')
      .or(`and(pickup_driver_id.eq.${me.id},collected_at.gte."${t0}"),and(return_driver_id.eq.${me.id},delivered_at.gte."${t0}")`),
  ]);
  if (a.error) throw a.error;
  orders = a.data.map(rowToOrder);
  if (!b.error) {
    const since = Date.parse(t0);
    const after = v => Boolean(v) && Date.parse(v) >= since;
    today = {
      pickups: b.data.filter(r => r.pickup_driver_id === me.id && after(r.collected_at)).length,
      deliveries: b.data.filter(r => r.return_driver_id === me.id && after(r.delivered_at)).length,
    };
  }
  detectChanges();
}

// طلب جديد → صوت واهتزاز. طلب كان عندي وانلغى → تنبيه
function detectChanges() {
  const open = orders.filter(o => isOpenPickup(o) || isOpenReturn(o));
  const openIds = new Set(open.map(o => `${o.id}:${o.stage ?? 'p'}`));
  if (seenOpen) {
    const fresh = open.filter(o => !seenOpen.has(`${o.id}:${o.stage ?? 'p'}`));
    if (fresh.length) {
      freshIds = new Set(fresh.map(o => o.id));
      const o = fresh[0];
      toast(fresh.length > 1
        ? `${fresh.length} طلبات جديدة`
        : `${o.stage == null ? 'طلب استلام جديد' : 'توصيل جديد'} — ${o.customer}`);
      beep();
    }
  }
  seenOpen = openIds;

  for (const id of prevMine) {
    const o = orders.find(x => x.id === id);
    if (o?.cancelledAt) toast(`الفندق ألغى الطلب #${id}`);
  }
  prevMine = new Set(orders.filter(isMine).map(o => o.id));
}

/* ============ العرض ============ */

const jobChip = o => (o.stage == null
  ? `<span class="chip solid">${icon('bag')}استلام من فندق</span>`
  : `<span class="chip dark">${icon('truck')}توصيل لفندق</span>`);

function infoLines(o, withPhone) {
  return [
    `<div class="task-line">${icon('shirt')}<span>${piecesText(o.items)}</span></div>`,
    o.address ? `<div class="task-line">${icon('pin')}<a href="${mapHref(o.address)}" target="_blank" rel="noopener">${esc(o.address)}</a></div>` : '',
    withPhone && o.phone ? `<div class="task-line">${icon('phone')}<a href="${telHref(o.phone)}" dir="ltr">${esc(o.phone)}</a></div>` : '',
    o.notes ? `<div class="task-line">${icon('clipboard')}<span>${esc(o.notes)}</span></div>` : '',
  ].join('');
}

function openCard(o) {
  const pickup = o.stage == null;
  return `
    <article class="task${freshIds.has(o.id) ? ' fresh' : ''}" data-id="${o.id}">
      <div class="task-top">
        ${jobChip(o)}
        <span class="oc-id">#${o.id}</span>
        <span class="when">${pickup ? `طُلب ${ago(o.requestedAt)}` : `جاهز ${ago(o.times[3])}`}</span>
      </div>
      <div class="task-name">${esc(o.customer)}</div>
      ${infoLines(o, false)}
      ${pickup ? '' : `<div class="task-status">الغسيل جاهز في المغسلة<small>تستلمه من المغسلة وتوصله للفندق</small></div>`}
      <div class="task-actions">
        <button class="btn btn-primary btn-lg" data-act="accept">${icon('check')}${pickup ? 'قبول الطلب' : 'قبول التوصيل'}</button>
      </div>
    </article>`;
}

function mineCard(o) {
  const st = tripStatus(o);
  const steps = {
    to_hotel: {
      title: 'اذهب للفندق واستلم الغسيل',
      sub: `قبلته ${ago(o.pickupAcceptedAt)}`,
      main: ['collect', 'استلمت الغسيل'],
      release: true,
    },
    to_laundry: {
      title: 'وصّل الغسيل للمغسلة',
      sub: `استلمته ${ago(o.collectedAt)}`,
      main: ['drop', 'سلّمته للمغسلة'],
    },
    return_assigned: {
      title: 'استلم الغسيل الجاهز من المغسلة',
      sub: `قبلت التوصيل ${ago(o.returnAcceptedAt)}`,
      main: ['take', 'استلمته من المغسلة'],
      release: true,
    },
    out: {
      title: 'وصّل الغسيل للفندق',
      sub: `طلعت من المغسلة ${ago(o.times[4])}`,
      main: ['deliver', 'سلّمته للفندق'],
    },
  }[st];
  if (!steps) return '';
  return `
    <article class="task" data-id="${o.id}">
      <div class="task-top">
        ${jobChip(o)}
        <span class="oc-id">#${o.id}</span>
      </div>
      <div class="task-name">${esc(o.customer)}</div>
      ${infoLines(o, true)}
      <div class="task-status">${steps.title}<small>${steps.sub}</small></div>
      <div class="task-actions">
        <button class="btn btn-primary btn-lg" data-act="${steps.main[0]}">${icon('check')}${steps.main[1]}</button>
        ${o.phone ? `<a class="btn btn-light" href="${telHref(o.phone)}">${icon('phone')}اتصال</a>` : ''}
        ${o.address ? `<a class="btn btn-light" href="${mapHref(o.address)}" target="_blank" rel="noopener">${icon('pin')}الخريطة</a>` : ''}
        ${steps.release ? `<button class="btn btn-light" data-act="release">${icon('undo')}تراجع</button>` : ''}
      </div>
    </article>`;
}

function render() {
  const open = orders.filter(o => isOpenPickup(o) || isOpenReturn(o))
    .sort((a, b) => (a.requestedAt || a.times[3] || 0) - (b.requestedAt || b.times[3] || 0));
  const mine = orders.filter(isMine);

  $('#openCount').textContent = open.length;
  $('#mineCount').textContent = mine.length;
  document.title = open.length ? `(${open.length}) لاندريا · المناديب` : 'لاندريا · المناديب';
  $$('.tabs button').forEach(b => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
  $('#soundTip').hidden = Boolean(audioCtx && audioCtx.state === 'running');
  $('#todayNote').textContent = today.pickups || today.deliveries
    ? `أنجزت اليوم: ${today.pickups} استلام · ${today.deliveries} توصيل`
    : '';

  const list = tab === 'open' ? open : mine;
  $('#list').innerHTML = list.length
    ? list.map(tab === 'open' ? openCard : mineCard).join('')
    : `<div class="card empty">
        <div class="empty-icon">${icon(tab === 'open' ? 'inbox' : 'truck')}</div>
        <h3>${tab === 'open' ? 'ما فيه طلبات متاحة الحين' : 'ما عندك مهام الحين'}</h3>
        <p>${tab === 'open' ? 'أول ما يطلب فندق مندوب بيطلع هنا ويجيك تنبيه.' : 'اقبل طلب من «طلبات متاحة» ويظهر هنا.'}</p>
      </div>`;
  freshIds = new Set();
}

/* ============ الإجراءات ============ */

$('.tabs').addEventListener('click', e => {
  const b = e.target.closest('[data-tab]');
  if (!b) return;
  tab = b.dataset.tab;
  render();
  window.scrollTo(0, 0);
});

async function act(btn, name, args, okMsg, after) {
  return busy(btn, async () => {
    try {
      await rpc(db, name, args);
      if (after) after();
      toast(okMsg);
    } catch (ex) {
      toast(errText(ex));
    }
    await load().catch(() => {});
    render();
  });
}

$('#list').addEventListener('click', async e => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const o = orders.find(x => x.id === Number(btn.closest('[data-id]').dataset.id));
  if (!o) return;

  switch (btn.dataset.act) {
    case 'accept':
      act(btn, 'driver_accept', { p_id: o.id },
        o.stage == null ? `قبلت الطلب #${o.id} ✓ — اذهب للفندق` : `قبلت توصيل الطلب #${o.id} ✓ — استلمه من المغسلة`,
        () => { tab = 'mine'; });
      break;
    case 'collect':
      openCollect(o);
      break;
    case 'drop':
      act(btn, 'receive_at_laundry', { p_id: o.id }, `تم ✓ الطلب #${o.id} صار عند المغسلة`);
      break;
    case 'take':
      act(btn, 'driver_take_from_laundry', { p_id: o.id }, `تم ✓ وصّل الطلب #${o.id} للفندق`);
      break;
    case 'deliver': {
      const ok = await confirmAsk('تسليم للفندق', `تأكد إنك سلّمت ${piecesText(o.items)} للفندق ${o.customer}.`, 'تم التسليم');
      if (ok) act(btn, 'driver_deliver', { p_id: o.id }, `تم تسليم الطلب #${o.id} ✓ يعطيك العافية`);
      break;
    }
    case 'release': {
      const ok = await confirmAsk('التراجع عن الطلب', `الطلب #${o.id} بيرجع متاح لباقي المناديب. متأكد؟`, 'تراجع');
      if (ok) act(btn, 'driver_release', { p_id: o.id }, `رجع الطلب #${o.id} لباقي المناديب`);
      break;
    }
    default:
  }
});

// ---- استلام من الفندق (مع تأكيد العدد) ----
let collectId = null;

function openCollect(o) {
  collectId = o.id;
  const f = $('#formCollect').elements;
  $('#collectInfo').textContent = `${o.customer} · الطلب #${o.id} · الفندق كتب ${piecesText(o.items)}`;
  f.items.value = o.items;
  $('#collectError').hidden = true;
  $('#dlgCollect').showModal();
  f.items.select();
}

$('#formCollect').addEventListener('submit', async e => {
  e.preventDefault();
  const items = toInt(e.target.elements.items.value);
  if (!(items >= 1 && items <= 9999)) {
    const err = $('#collectError');
    err.textContent = 'اكتب عدد القطع (من 1 إلى 9999).';
    err.hidden = false;
    return;
  }
  $('#dlgCollect').close();
  await act(null, 'driver_collect', { p_id: collectId, p_items: items }, `استلمت ${piecesText(items)} ✓ — وصّلها للمغسلة`);
});

/* ============ التشغيل ============ */

initIcons();
$('#btnLogout').addEventListener('click', () => signOut(db));
// إخفاء تنبيه الصوت بعد أول لمسة
document.addEventListener('pointerdown', () => setTimeout(() => {
  if (audioCtx && audioCtx.state === 'running') $('#soundTip').hidden = true;
}, 300), { passive: true });

startApp({
  db,
  role: 'driver',
  subtitle: 'صفحة المناديب',
  onReady: async profile => {
    me = profile;
    $('#driverName').textContent = profile.name;
    try { await load(); } catch (e) { toast(errText(e)); }
    render();
    watchChanges(db, async () => { await load(); render(); });
    setInterval(() => { if (!document.querySelector('dialog[open]')) render(); }, 30 * 1000);
  },
});
