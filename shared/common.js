'use strict';
/* =====================================================
   لندريا — أدوات مشتركة بين كل الصفحات (لوحة لندريا، المغسلة، بوابة المنشآت)
   ===================================================== */

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// مراحل الطلب داخل المغسلة — كل طلب يمر عليها بالترتيب
// أول 3 مراحل تظهر في لوحة الطلبات. لما نضغط «جاهز» تنطبع الفاتورة ويطلع الطلب من اللوحة
// ويستناه المندوب (المرحلة 3)، ولما يسوي سكان للفاتورة يصير «استلمه المندوب» (المرحلة 4)
const STAGES = [
  { name: 'تم الاستلام',          action: 'ابدأوا الغسيل',      empty: 'ما فيه طلبات جديدة' },
  { name: 'الغسيل',           action: 'للكوي والتغليف',   empty: 'ما فيه شي في الغسيل' },
  { name: 'كوي وتغليف',           action: 'جاهز، اطبعوا الفاتورة', empty: 'ما فيه شي في الكوي' },
  { name: 'جاهز، بانتظار المندوب', action: 'سلّموا للمندوب' },
  { name: 'استلمه المندوب' },
];
const BOARD_STAGES = 3;

const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const WEEKDAYS_SHORT = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];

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
const ordersText = n => (n === 0 ? 'ما فيه طلبات' : plural(n, ['طلب واحد', 'طلبين', 'طلبات', 'طلب']));
const piecesText = n => plural(n, ['قطعة واحدة', 'قطعتين', 'قطع', 'قطعة']);

const pad = n => String(n).padStart(2, '0');

// تحويل الأرقام العربية (٠-٩) والفارسية (۰-۹) إلى إنجليزية — كيبورد الجوال العربي يكتبها كذا
const normDigits = s => String(s ?? '')
  .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
  .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0));
// قراءة عدد صحيح من حقل نصي (NaN لو فاضي أو غلط)
const toInt = s => { const t = normDigits(s).trim(); return /^\d+$/.test(t) ? Number(t) : NaN; };
// قراءة سعر (يقبل كسور لخانتين، والفاصلة العربية ٫)
const toPrice = s => { const t = normDigits(s).replace(/[٫,]/g, '.').trim(); return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN; };

// المبالغ بالريال: 1,250 ر.س أو 12.50 ر.س
const fmtNum = n => Number(n).toLocaleString('en-US', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 });
// الواجهة الإنجليزية (shared/i18n.js) لو موجودة ومفعّلة
const isEN = () => typeof UI_EN !== 'undefined' && UI_EN;
const fmtMoney = n => (isEN() ? `SAR ${fmtNum(n)}` : `${fmtNum(n)} ر.س`);

const avg = arr => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : NaN);

function startOfDay(ts) { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); }
function addDays(ts, n) { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); }

function fmtTime(ts) {
  const d = new Date(ts);
  const h = d.getHours();
  return `${h % 12 || 12}:${pad(d.getMinutes())} ${isEN() ? (h < 12 ? 'AM' : 'PM') : (h < 12 ? 'ص' : 'م')}`;
}
function fmtDate(ts) { const d = new Date(ts); return `${d.getDate()}/${d.getMonth() + 1}`; }
function fmtDateTime(ts) {
  const isToday = startOfDay(ts) === startOfDay(Date.now());
  return `${isToday ? (isEN() ? 'Today' : 'اليوم') : fmtDate(ts)} · ${fmtTime(ts)}`;
}
// تاريخ كامل للمطبوعات: 23/11/2026 · 3:20 م
function fmtFull(ts) {
  const d = new Date(ts);
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()} · ${fmtTime(ts)}`;
}

// تحويل المدة إلى أجزاء: [[2,'س'],[15,'د']]
function durParts(ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  const m = Math.round(ms / MIN);
  const [uM, uH, uD] = isEN() ? ['min', 'h', 'd'] : ['د', 'س', 'ي'];
  if (m < 1) return [];
  if (m < 60) return [[m, uM]];
  const h = Math.floor(m / 60), mm = m % 60;
  if (h < 24) return mm ? [[h, uH], [mm, uM]] : [[h, uH]];
  const d = Math.floor(h / 24), hh = h % 24;
  return hh ? [[d, uD], [hh, uH]] : [[d, uD]];
}
function fmtDur(ms) {
  const p = durParts(ms);
  if (p === null) return '—';
  if (!p.length) return isEN() ? 'under a minute' : 'أقل من دقيقة';
  return p.map(([n, u]) => `${n} ${u}`).join(' ');
}
function fmtDurHTML(ms) {
  const p = durParts(ms);
  if (p === null) return '—';
  if (!p.length) return '0<small>د</small>';
  return p.map(([n, u]) => `${n}<small>${u}</small>`).join(' ');
}
// "قبل 5 د" — والوقت اللي أقل من دقيقة يصير "الحين"
function ago(ts) {
  const p = durParts(Date.now() - ts);
  if (isEN()) return p && p.length ? `${fmtDur(Date.now() - ts)} ago` : 'just now';
  return p && p.length ? `قبل ${fmtDur(Date.now() - ts)}` : 'الحين';
}

// رابط اتصال
const telHref = phone => `tel:${normDigits(phone).replace(/[^\d+]/g, '')}`;

/* ============ الأيقونات ============ */

const ICONS = {
  washer: '<rect x="4" y="2.5" width="16" height="19" rx="2.5"/><circle cx="12" cy="13.5" r="4.8"/><path d="M8 6.5h.01M11 6.5h.01M10 14.5c1.2-.9 2.8.9 4 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  alert: '<path d="M12 3.5 2.8 19.5h18.4L12 3.5z"/><path d="M12 10v4.5M12 17.2h.01"/>',
  map: '<path d="M9 4 3 6.5v13L9 17l6 3 6-2.5v-13L15 7 9 4z"/><path d="M9 4v13M15 7v13"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.1 8 7.5 9.5 4.4-1.5 7.5-4.9 7.5-9.5V6L12 3z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
  coins: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/>',
  trendUp: '<path d="m3 17 6-6 4 4 8-8M15 7h6v6"/>',
  trendDown: '<path d="m3 7 6 6 4-4 8 8M15 17h6v-6"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8 6.8 19.6l1-5.8L3.5 9.7l5.9-.9L12 3.5z"/>',
  filter: '<path d="M4 5h16l-6 7.5V19l-4 1.5v-8L4 5z"/>',
  gauge: '<path d="M4.5 17a8.5 8.5 0 1 1 15 0"/><path d="m12 13 4-4"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.1V16h5v-.1c0-.8.4-1.5 1.1-2.1A6 6 0 0 0 12 3z"/>',
  clipboardCheck: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 13l2 2 4-4"/>',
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
  building: '<path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h3a1 1 0 0 1 1 1v11M3 21h18M8 7h4M8 11h4M8 15h4"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  pin: '<path d="M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M14 9l2 2"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  power: '<path d="M12 3v9"/><path d="M6.3 7a8 8 0 1 0 11.4 0"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  bag: '<path d="M5 8h14l-1 13H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  inbox: '<path d="M3 13l3-8h12l3 8v6H3z"/><path d="M3 13h5l1 2h6l1-2h5"/>',
  printer: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
  tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="8" cy="8" r="1.5"/>',
  chevron: '<path d="m15 6-6 6 6 6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  cart: '<path d="M3 4h2l2.5 11h11L21 7H6.5"/><circle cx="9" cy="19.5" r="1.5"/><circle cx="17" cy="19.5" r="1.5"/>',
  plusCircle: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16 10"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20v-4h-4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  branches: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="18" r="2.5"/><circle cx="12" cy="5" r="2.5"/><path d="M12 7.5v4M12 11.5l-6 4M12 11.5l6 4"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A10.5 10.5 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.8 9.8 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  wallet: '<path d="M4 7h15a1 1 0 0 1 1 1v11H5a1 1 0 0 1-1-1z"/><path d="M4 7V6a2 2 0 0 1 2-2h11v3"/><circle cx="16" cy="13.5" r="1.2"/>',
};
function icon(name) {
  return `<svg class="i i-${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}
// إضافة الأيقونات للعناصر الثابتة في الصفحة
function initIcons(root = document) {
  $$('[data-icon]', root).forEach(el => {
    if (!el.firstElementChild?.classList.contains('i')) el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
  });
}

/* ============ الإشعار السفلي ============ */

let toastTimer;
function toast(msg) {
  let el = $('#toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.append(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

/* ============ نافذة التأكيد ============ */

function confirmAsk(title, text, okLabel = 'تأكيد') {
  let dlg = $('#dlgConfirm');
  if (!dlg) {
    document.body.insertAdjacentHTML('beforeend', `
      <dialog id="dlgConfirm" class="dialog dialog-sm">
        <form method="dialog">
          <header class="dlg-head"><h2 id="confirmTitle"></h2><p id="confirmText"></p></header>
          <footer class="dlg-foot">
            <button value="cancel" class="btn btn-light">رجوع</button>
            <button value="ok" class="btn btn-primary" id="confirmOk">تأكيد</button>
          </footer>
        </form>
      </dialog>`);
    dlg = $('#dlgConfirm');
  }
  $('#confirmTitle').textContent = title;
  $('#confirmText').textContent = text;
  $('#confirmOk').textContent = okLabel;
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise(resolve => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
  });
}

// نافذة فيها خانة نص: ترجع النص (ممكن يكون فاضي)، أو null لو رجع
function promptAsk(title, text, { okLabel = 'حفظ', placeholder = '', max = 500 } = {}) {
  let dlg = $('#dlgPrompt');
  if (!dlg) {
    document.body.insertAdjacentHTML('beforeend', `
      <dialog id="dlgPrompt" class="dialog dialog-sm">
        <form method="dialog">
          <header class="dlg-head"><h2 id="promptTitle"></h2><p id="promptText"></p></header>
          <label class="field"><textarea id="promptInput" class="input" rows="3"></textarea></label>
          <footer class="dlg-foot">
            <button value="cancel" class="btn btn-light" formnovalidate>رجوع</button>
            <button value="ok" class="btn btn-primary" id="promptOk">حفظ</button>
          </footer>
        </form>
      </dialog>`);
    dlg = $('#dlgPrompt');
  }
  const input = $('#promptInput');
  $('#promptTitle').textContent = title;
  $('#promptText').textContent = text;
  $('#promptOk').textContent = okLabel;
  input.value = '';
  input.placeholder = placeholder;
  input.maxLength = max;
  dlg.returnValue = '';
  dlg.showModal();
  setTimeout(() => input.focus(), 50);
  return new Promise(resolve => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok' ? input.value : null), { once: true });
  });
}

// أزرار الإغلاق داخل النوافذ
document.addEventListener('click', e => {
  const b = e.target.closest('[data-close]');
  if (b) b.closest('dialog')?.close();
});

// تعطيل الزر أثناء الطلب عشان ما ينضغط مرتين
async function busy(btn, fn) {
  if (btn?.disabled) return undefined;
  if (btn) btn.disabled = true;
  try { return await fn(); } finally { if (btn) btn.disabled = false; }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    t.style.position = 'fixed';
    t.style.opacity = '0';
    document.body.append(t);
    t.select();
    document.execCommand('copy');
    t.remove();
  }
  toast('تم النسخ ✓');
}

// تصدير CSV (يفتح بالإكسل بالعربي)
function downloadCSV(name, header, rows) {
  const q = v => {
    let s = String(v ?? '');
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;   // حماية من تنفيذ المعادلات في Excel
    return `"${s.replace(/"/g, '""')}"`;
  };
  const text = '\uFEFF' + [header, ...rows].map(r => r.map(q).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ============ التنقل وإكمال البيانات (بوابة المنشآت وصفحة المغسلة) ============
   الحساب ما يقدر يستخدم الصفحة لين يكمّل بياناته ويضيف فرع نشط، فنوديه لصفحات الإكمال.
   cfg: {
     pages, home              الصفحات (#اسم) والصفحة الافتراضية
     setupPages, setupPage()  صفحات الإكمال، وأي وحدة منها نفتح لما البيانات ناقصة
     setupDone()              هل اكتملت البيانات
     allowed?(page)           هل يقدر يفتح الصفحة (الصلاحيات)، وإلا يرجع للافتراضية
     bars()                   أماكن شريط «كمّلوا بياناتكم»، intro نصه، steps() خطواته [{ ok, href, icon, label, scroll? }]
     onSetupChange()          يعيد الرسم بعد ما تتغير البيانات، doneToast رسالة الاكتمال
     setupNext?()             صفحة الإكمال الجاية (لو خلّص خطوة)، أو null
     show(page)               يرسم الصفحة المفتوحة
   } */
function portalNav(cfg) {
  const currentPage = () => {
    const p = location.hash.slice(1);
    return cfg.pages.includes(p) ? p : cfg.home;
  };

  function renderSetup() {
    const done = cfg.setupDone();
    document.body.classList.toggle('setup-mode', !done);
    const html = done ? '' : `
      <div>
        <b>أهلًا فيكم في لندريا</b>
        <p>${cfg.intro}</p>
      </div>
      <ol class="setup-steps">${cfg.steps().map(s => `
        <li class="${s.ok ? 'ok' : ''}"><a href="${s.href}"${s.scroll ? ` data-scroll="${s.scroll}"` : ''}>${icon(s.ok ? 'checkCircle' : s.icon)}${s.label}</a></li>`).join('')}
      </ol>`;
    cfg.bars().forEach(el => {
      el.hidden = done;
      if (!done) el.innerHTML = html;
    });
  }

  // لما تكتمل البيانات أول مرة: نفتح الصفحة
  function afterSetupChange(wasDone) {
    cfg.onSetupChange();
    if (!wasDone && cfg.setupDone()) {
      toast(cfg.doneToast);
      location.hash = `#${cfg.home}`;
    } else {
      const next = cfg.setupNext?.();
      if (next) location.hash = `#${next}`;
    }
  }

  function route() {
    let page = currentPage();
    if (cfg.allowed && !cfg.allowed(page)) {
      if (location.hash !== `#${cfg.home}`) { location.hash = `#${cfg.home}`; return; }
      page = cfg.home;
    }
    if (!cfg.setupDone() && !cfg.setupPages.includes(page)) {
      page = cfg.setupPage();
      if (location.hash !== `#${page}`) { location.hash = `#${page}`; return; }
    }
    cfg.pages.forEach(p => { $(`#page-${p}`).hidden = p !== page; });
    $$('.nav a').forEach(a => a.classList.toggle('active', a.dataset.page === page));
    cfg.show(page);
  }

  return { currentPage, renderSetup, afterSetupChange, route };
}

/* =====================================================
   الاتصال بقاعدة البيانات
   ===================================================== */

const EMAIL_DOMAIN = 'laundria.local';
// كل صفحة لها جلسة دخول مستقلة، عشان تقدر تفتح صفحة المغسلة والمندوب على نفس الجهاز
function makeClient(app) {
  const cfg = window.LAUNDRIA_CONFIG;
  return window.supabase.createClient(cfg.url, cfg.key, {
    auth: { storageKey: `laundria-${app}`, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
}

const ERRORS = {
  NOT_ALLOWED: 'ما عندكم صلاحية لهذا الإجراء',
  ORDERS_CLOSED: 'استقبال الطلبات مقفل حاليًا، وبنبلغكم أول ما يفتح',
  ORDER_TAKEN: 'سبقك مندوب ثاني وقبل هذا الطلب',
  CANNOT_CANCEL: 'ما يمكن إلغاء الطلب بعد ما استلمه المندوب',
  CANNOT_RELEASE: 'ما يمكن التراجع عن هذا الطلب الحين',
  BAD_STATE: 'حالة الطلب تغيّرت. تم تحديث البيانات',
  STALE: 'الطلب تغيّر من جهاز ثاني. تم تحديث البيانات',
  BAD_ITEMS: 'عدد القطع لازم يكون من 1 إلى 9999',
  MISSING_FIELDS: 'عبّوا الخانات المطلوبة',
  BAD_DRIVER: 'اختاروا مندوب من المناديب المسجلين',
  BAD_USERNAME: 'اسم المستخدم: حروف إنجليزية صغيرة وأرقام فقط، من 3 إلى 32',
  BAD_PASSWORD: 'كلمة المرور لازم تكون 8 أحرف على الأقل',
  SAME_PASSWORD: 'اختاروا كلمة مرور جديدة غير المؤقتة',
  HAS_RECORDS: 'هالموظف له بيانات مسجلة (منشآت أو زيارات أو مصروفات أو حضور)',
  BAD_TARGET: 'اختاروا موظف نشط تنتقل له البيانات',
  SETUP_NEEDED: 'حذف الموظف مع بياناته مو متاح الحين. تواصلوا مع المسؤول التقني',   // السيرفر ناقصه تحديث staff_remove
  CANNOT_DELETE_SELF: 'ما تقدرون تحذفون حسابكم',
  USERNAME_TAKEN: 'اسم المستخدم مأخوذ، اختاروا اسم ثاني',
  CANNOT_DISABLE_SELF: 'ما تقدرون توقفون حسابكم',
  NOT_FOUND: 'الحساب غير موجود',
  BAD_ROLE: 'نوع الحساب غير صحيح',
  BAD_LINES: 'اكتبوا عدد القطع لنوع واحد على الأقل',
  BAD_FACILITY: 'بيانات المنشأة ناقصة أو غير صحيحة. راجعوها وحاولوا مرة ثانية',
  ALREADY_CONVERTED: 'هالمنشأة صارت عميل من قبل',
  BAD_BRANCH: 'اختاروا الفرع اللي بيستلم منه المندوب',
  OUTDATED: 'الصفحة قديمة. حدّثوا الصفحة وحاولوا مرة ثانية',
  PROFILE_INCOMPLETE: 'كمّلوا بيانات المنشأة أول من «معلومات المنشأة»',
  NO_LAUNDRY: 'ما فيه مغسلة متاحة الحين. حاولوا بعد شوي أو تواصلوا مع لندريا',
  NO_EMAIL: 'ما فيه إيميل مسجّل لهذا الحساب. اطلبوا من مسؤول الحساب يغيّر كلمة المرور',
  EMAIL_NOT_CONFIGURED: 'إرسال الإيميلات ما تفعّل بعد. تواصلوا مع لندريا لتغيير كلمة المرور',
  EMAIL_FAILED: 'ما قدرنا نرسل الإيميل. حاولوا بعد شوي',
  TOO_SOON: 'أرسلنا رمز قبل شوي. انتظروا دقيقة وحاولوا مرة ثانية',
  BAD_CODE: 'الرمز غير صحيح',
  CODE_EXPIRED: 'الرمز انتهت صلاحيته. اطلبوا رمز جديد',
  BAD_EMAIL: 'الإيميل غير صحيح',
  BAD_PERMS: 'اختاروا صلاحية وحدة على الأقل',
  BAD_STEPS: 'فعّلوا الكوي أو فحص الجودة أو التغليف',
  BAD_LAUNDRY: 'اختاروا مغسلة من المغاسل المسجلة',
  DRIVER_BUSY: 'المندوب عنده مشوار مفتوح. انقلوه بعد ما يخلّصه',
  ALREADY_CHECKED_IN: 'سجّلتوا حضوركم اليوم من قبل',
  ON_LEAVE: 'عندكم إجازة معتمدة اليوم',
  NOT_CHECKED_IN: 'ما سجّلتوا حضوركم اليوم عشان تسجّلون الانصراف',
  LEAVE_BALANCE: 'رصيدكم من الإجازات السنوية ما يكفي',
  LEAVE_OVERLAP: 'عندكم إجازة ثانية في نفس الفترة',
  BAD_DATE: 'التاريخ غير صحيح',
  BAD_TYPE: 'نوع غير صحيح',
  BAD_STATUS: 'حالة غير صحيحة',
  OUT_OF_COVERAGE: 'عنوان الفرع خارج مناطق التغطية حاليًا. تواصلوا مع لندريا',
};
function errCode(e) {
  const m = String(e?.message || e || '');
  return Object.keys(ERRORS).find(k => m.includes(k)) || '';
}
function errText(e) {
  const code = errCode(e);
  if (code) return ERRORS[code];
  const m = String(e?.message || e || '');
  if (/invalid login credentials/i.test(m)) return 'اسم المستخدم أو كلمة المرور غير صحيحة';
  if (/banned/i.test(m)) return 'هذا الحساب موقوف. تواصلوا مع المغسلة';
  if (/failed to fetch|networkerror|network request|load failed/i.test(m)) return 'تعذّر الاتصال بالإنترنت. حاولوا مرة ثانية';
  console.error(e);
  return 'صار خطأ غير متوقع. حاولوا مرة ثانية';
}

// استدعاء دالة في قاعدة البيانات — يرمي خطأ لو فشلت
async function rpc(db, name, args) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw error;
  return data;
}

const tsOf = v => (v ? Date.parse(v) : null);

// تحويل صف قاعدة البيانات لشكل الطلب المستخدم في الصفحات
function rowToOrder(r) {
  return {
    id: r.id,
    source: r.source,
    customer: r.customer,
    phone: r.phone || '',
    address: r.address || '',
    agent: r.agent || '',
    pickupAgent: r.pickup_agent || '',
    items: r.items,
    notes: r.notes || '',
    stage: r.stage,
    step: r.step || null,                          // القسم في التشغيل متعدد الأقسام
    stepTimes: r.step_times && typeof r.step_times === 'object' ? r.step_times : {},
    times: (r.times || []).map(t => Date.parse(t)),
    hotelId: r.hotel_id,
    requestedAt: tsOf(r.requested_at),
    pickupDriverId: r.pickup_driver_id,
    pickupDriverPhone: r.pickup_driver_phone || '',
    pickupAcceptedAt: tsOf(r.pickup_accepted_at),
    collectedAt: tsOf(r.collected_at),
    returnDriverId: r.return_driver_id,
    returnDriverName: r.return_driver_name || '',
    returnDriverPhone: r.return_driver_phone || '',
    returnAcceptedAt: tsOf(r.return_accepted_at),
    deliveredAt: tsOf(r.delivered_at),
    cancelledAt: tsOf(r.cancelled_at),
    cancelReason: r.cancel_reason || null,          // hotel | laundry | no_laundry
    rejectedCount: Array.isArray(r.rejected_by) ? r.rejected_by.length : 0,   // كم مغسلة رفضته
    lines: Array.isArray(r.lines) ? r.lines.map(l => ({ ...l, price: l.price == null ? null : Number(l.price), qty: Number(l.qty) })) : null,
    amount: r.amount == null ? null : Number(r.amount),
    urgent: Boolean(r.urgent),
    customerType: r.customer_type || '',
    laundryId: r.laundry_id,
    branchId: r.branch_id,
    branchName: r.branch_name || '',
    orderedBy: r.ordered_by || null,
    pickupWindow: r.pickup_window || null,
    lat: r.lat,
    lng: r.lng,
    createdAt: tsOf(r.created_at),
    updatedAt: tsOf(r.updated_at),
  };
}

// وقت الاستلام المفضل اللي تختاره المنشأة
const PICKUP_WINDOW = { any: 'أي وقت', morning: 'الصباح (8–12)', noon: 'الظهر (12–4)', evening: 'المساء (4–10)', after_close: 'بعد الإغلاق' };
// بلاغات النقص والتلف
const ISSUE_KIND = { missing: 'نقص قطع', damaged: 'تلف قطعة', stain: 'بقع ما راحت', other: 'مشكلة ثانية' };

// ملخص الأصناف: «مفارش أسرّة، مناشف» أو مع العدد «مفارش أسرّة × 10، مناشف × 15»
const linesNames = o => (o.lines || []).map(l => l.name).join('، ');
const linesDetail = o => (o.lines || []).map(l => `${l.name} × ${l.qty}`).join('، ');

// موعد رجوع الطلب المستعجل: من وقت استلامه من الفندق + عدد الساعات (مبدئيًا 6)
function urgentDue(o, hours = 6) {
  if (!o.urgent) return null;
  const base = o.collectedAt || o.times?.[0] || o.requestedAt;
  return base ? base + hours * HOUR : null;
}

// حالة رحلة طلب الفندق
function tripStatus(o) {
  if (o.cancelledAt) return 'cancelled';
  if (o.stage == null) return !o.pickupDriverId ? 'requested' : !o.collectedAt ? 'to_hotel' : 'to_laundry';
  if (o.stage < 3) return 'washing';
  if (o.stage === 3) return o.returnDriverId ? 'return_assigned' : 'ready';
  return o.deliveredAt ? 'delivered' : 'out';
}

// الاستماع للتغييرات: إشارة لحظية + تحديث احتياطي كل 45 ثانية + عند الرجوع للصفحة
// onStatus(true/false): هل الاتصال اللحظي شغال (لمؤشر «متصل»)
function watchChanges(db, onChange, onStatus) {
  let running = false, again = false, timer = null;
  const run = async () => {
    if (running) { again = true; return; }
    running = true;
    try { await onChange(); } catch (e) { console.warn('sync', e); } finally {
      running = false;
      if (again) { again = false; run(); }
    }
  };
  const fire = () => { clearTimeout(timer); timer = setTimeout(run, 250); };

  db.channel('live-ping')
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'live_ping' }, fire)
    .subscribe(status => {
      onStatus?.(status === 'SUBSCRIBED');
      if (status === 'SUBSCRIBED') fire();
    });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) fire(); });
  window.addEventListener('online', fire);
  window.addEventListener('offline', () => onStatus?.(false));
  setInterval(() => { if (!document.hidden) fire(); }, 45 * 1000);
  return fire;
}

/* ============ تسجيل الدخول ============ */

async function loadProfile(db, uid) {
  const { data, error } = await db.from('profiles').select('*').eq('id', uid).maybeSingle();
  if (error) throw error;
  return data;
}

// أول دخول بكلمة مرور مؤقتة (من الإدارة أو حساب جديد للمنشأة): لازم يغيّرها قبل ما يكمل
function askNewPassword(db, me) {
  if ($('#dlgNewPass')) return;
  document.body.insertAdjacentHTML('beforeend', `
    <dialog id="dlgNewPass" class="dialog dialog-sm">
      <form id="formNewPass" novalidate>
        <header class="dlg-head"><h2>غيّر كلمة المرور</h2>
          <p>أهلاً ${esc(me.name)}، دخلتوا بكلمة مرور مؤقتة. اختاروا كلمة مرور جديدة خاصة فيكم قبل ما تكملون.</p></header>
        <label class="field"><span>كلمة المرور الجديدة <span class="field-hint">8 أحرف على الأقل</span></span>
          <input name="pass" type="password" class="input" dir="ltr" maxlength="72" autocomplete="new-password"></label>
        <input type="text" name="uname" autocomplete="username" value="${esc(me.username)}" readonly hidden>
        <label class="field" style="margin-top:12px"><span>أعيدوا كتابتها</span>
          <input name="pass2" type="password" class="input" dir="ltr" maxlength="72" autocomplete="new-password"></label>
        <p class="form-error" hidden></p>
        <footer class="dlg-foot">
          <button type="button" class="btn btn-light" id="npLogout">خروج</button>
          <button type="submit" class="btn btn-primary">${icon('check')}حفظ كلمة المرور</button>
        </footer>
      </form>
    </dialog>`);
  const dlg = $('#dlgNewPass'), form = $('#formNewPass'), f = form.elements;
  dlg.addEventListener('cancel', e => e.preventDefault());   // ما تنقفل بزر Esc
  $('#npLogout').onclick = () => signOut(db);
  form.onsubmit = async e => {
    e.preventDefault();
    const err = $('.form-error', form);
    const errors = [];
    if (f.pass.value.length < 8) errors.push({ name: 'pass', msg: ERRORS.BAD_PASSWORD });
    else if (f.pass2.value !== f.pass.value) errors.push({ name: 'pass2', msg: 'كلمتين المرور مو متطابقات' });
    if (showFieldErrors(form, errors, err)) return;
    await busy(e.submitter, async () => {
      try {
        await callFunction(db, { action: 'change_own_password', password: f.pass.value });
        rememberLogin(me.username, f.pass.value, me.name);   // يحدّث كلمة المرور المحفوظة في المتصفح (بالخلفية)
        me.must_change_password = false;
        dlg.close();
        dlg.remove();
        toast('تم تغيير كلمة المرور ✓');
      } catch (ex) {
        if (errCode(ex) === 'SAME_PASSWORD') showFieldErrors(form, [{ name: 'pass', msg: ERRORS.SAME_PASSWORD }], err);
        else { err.textContent = errText(ex); err.hidden = false; }
      }
    });
  };
  dlg.showModal();
  setTimeout(() => f.pass.focus(), 50);
}

// يعرض شاشة الدخول لين يدخل حساب بالدور المطلوب، ثم ينادي onReady(profile)
// role: دور وحد أو قائمة أدوار (صفحة المغسلة: المغسلة وموظفينها)
async function startApp({ db, role, subtitle, onReady, onSignup, help }) {
  const roles = [].concat(role);
  document.body.classList.add('booting');
  // لو انتهت الجلسة أو انسحبت (مثلاً الحساب انوقف) نرجع لشاشة الدخول
  let ready = false;
  db.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT' && ready) location.reload(); });
  const done = onReady;
  onReady = p => { ready = true; done(p); if (p.must_change_password) askNewPassword(db, p); };
  let note = '';
  try {
    const { data: { session } } = await db.auth.getSession();
    if (session) {
      const p = await loadProfile(db, session.user.id);
      if (p && roles.includes(p.role) && p.active) {
        document.body.classList.remove('booting');
        onReady(p);
        return;
      }
      // حساب من صفحة ثانية: نطلّعه بهدوء ونعرض شاشة الدخول بدون أي رسالة
      if (p && roles.includes(p.role)) note = 'انتهت الجلسة. سجّلوا دخولكم مرة ثانية.';
      await db.auth.signOut({ scope: 'local' });
    }
  } catch (e) {
    note = errText(e);
  }
  showLogin({ db, roles, subtitle, note, onReady, onSignup, help });
}

// كلمة مرور عشوائية (10 حروف وأرقام، بدون الحروف اللي تتلخبط مثل l و1 و0 وO)
function genPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), b => chars[b % chars.length]).join('');
}
// بصمة sha256 (نص hex) — رابط التعبئة يحفظ بصمة الرمز بس
async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
}

// نطلب من المتصفح (قوقل كروم وغيره) يحفظ اسم المستخدم وكلمة المرور، ويعبّيها تلقائيًا المرة الجاية
async function rememberLogin(user, pass, name) {
  try {
    if (window.PasswordCredential && navigator.credentials?.store) {
      await navigator.credentials.store(new PasswordCredential({ id: user, password: pass, name: name || user }));
    }
  } catch { /* المتصفح ما يدعمها أو المستخدم رفض: عادي */ }
}

function showLogin({ db, roles, subtitle, note, onReady, onSignup, help }) {
  const wrap = document.createElement('div');
  wrap.className = 'auth';
  wrap.innerHTML = `
    <form class="auth-card" novalidate>
      <img class="auth-brand" src="../shared/brand/logo-blue.png" alt="لندريا LUNDRIA — Laundry in one click" width="720" height="190">
      <h1 class="sr-only">لندريا</h1>
      <p class="auth-sub">${esc(subtitle)}</p>
      <label class="field">
        <span>اسم المستخدم</span>
        <input name="username" class="input" dir="ltr" autocomplete="username" autocapitalize="none" spellcheck="false" required>
      </label>
      <label class="field">
        <span>كلمة المرور</span>
        <input name="password" type="password" class="input" dir="ltr" autocomplete="current-password" required>
      </label>
      <button type="button" class="link-btn auth-forgot" data-forgot>نسيت كلمة المرور؟</button>
      <p class="form-error" ${note ? '' : 'hidden'}>${esc(note)}</p>
      <button class="btn btn-primary btn-lg btn-block" type="submit">دخول</button>
      ${onSignup
        ? '<p class="auth-help">ما عندكم حساب؟ <button type="button" class="link-btn" data-signup>إنشاء حساب جديد</button></p>'
        : `<p class="auth-help">${esc(help || 'الحساب تنشئه لكم المغسلة.')}</p>`}
    </form>`;
  document.body.append(wrap);
  document.body.classList.remove('booting');
  document.body.classList.add('locked');
  const form = $('form', wrap);
  const err = $('.form-error', wrap);
  $('[data-signup]', wrap)?.addEventListener('click', () => { wrap.remove(); onSignup(); });
  // رابط التسجيل (?signup) يفتح صفحة إنشاء الحساب على طول
  if (onSignup && new URLSearchParams(location.search).has('signup')) setTimeout(() => { wrap.remove(); onSignup(); });
  $('[data-forgot]', wrap).addEventListener('click', () => showForgot(db, wrap, form.elements.username.value.trim().toLowerCase()));
  form.elements.username.focus();

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    const user = form.elements.username.value.trim().toLowerCase();
    const pass = form.elements.password.value;
    const missing = [];
    if (!user) missing.push({ name: 'username', msg: 'اكتبوا اسم المستخدم' });
    if (!pass) missing.push({ name: 'password', msg: 'اكتبوا كلمة المرور' });
    if (showFieldErrors(form, missing, err)) return;
    await busy(btn, async () => {
      btn.textContent = 'جاري الدخول…';
      try {
        const email = user.includes('@') ? user : `${user}@${EMAIL_DOMAIN}`;
        const { data, error } = await db.auth.signInWithPassword({ email, password: pass });
        if (error) throw error;
        const p = await loadProfile(db, data.user.id);
        // حساب من نوع ثاني: نطلّعه ونعرض نفس رسالة البيانات الغلط، عشان ما نكشف إن الحساب موجود
        if (!p || !roles.includes(p.role)) {
          await db.auth.signOut({ scope: 'local' });
          throw new Error('Invalid login credentials');
        }
        if (!p.active) {
          await db.auth.signOut({ scope: 'local' });
          throw new Error('banned');
        }
        rememberLogin(user, pass, p.name);   // بالخلفية: ما ننتظر نافذة «حفظ كلمة المرور»
        wrap.remove();
        document.body.classList.remove('locked');
        onReady(p);
      } catch (ex) {
        err.textContent = errText(ex);
        err.hidden = false;
      } finally {
        btn.textContent = 'دخول';
      }
    });
  });
}

/* ============ نسيت كلمة المرور: رمز يوصل للإيميل المسجّل ============ */

async function callFunction(db, body) {
  const { data, error } = await db.functions.invoke('manage-users', { body });
  if (error) {
    let info = null;
    try { info = await error.context.json(); } catch { /* لا شيء */ }
    const err = new Error(info?.error || error.message);
    err.data = info;   // تفاصيل إضافية من السيرفر (مثل عدد البيانات المسجلة)
    throw err;
  }
  return data;
}

function showForgot(db, wrap, username = '') {
  const card = $('.auth-card', wrap);
  card.hidden = true;
  const box = document.createElement('form');
  box.className = 'auth-card';
  box.noValidate = true;
  wrap.append(box);
  const back = () => { box.parentNode.removeChild(box); card.hidden = false; };

  // الخطوة 1: اسم المستخدم → نرسل رمز
  const step1 = () => {
    box.innerHTML = `
      <div class="auth-logo">${icon('key')}</div>
      <h1>نسيت كلمة المرور</h1>
      <p class="auth-sub">اكتبوا اسم المستخدم، ونرسل رمز لإيميلكم المسجّل في الحساب.</p>
      <label class="field">
        <span>اسم المستخدم</span>
        <input name="username" class="input" dir="ltr" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(username)}">
      </label>
      <p class="form-error" hidden></p>
      <button class="btn btn-primary btn-lg btn-block" type="submit">أرسلوا الرمز</button>
      <button type="button" class="link-btn auth-forgot" data-back>رجوع لتسجيل الدخول</button>`;
    $('[data-back]', box).onclick = back;
    box.elements.username.focus();
    box.onsubmit = async e => {
      e.preventDefault();
      const err = $('.form-error', box);
      const user = box.elements.username.value.trim().toLowerCase();
      if (showFieldErrors(box, user ? [] : [{ name: 'username', msg: 'اكتبوا اسم المستخدم' }], err)) return;
      await busy(e.submitter, async () => {
        try {
          const res = await callFunction(db, { action: 'forgot', username: user });
          step2(user, res.email);
        } catch (ex) {
          const code = errCode(ex);
          if (code === 'NOT_FOUND' || code === 'BAD_USERNAME') showFieldErrors(box, [{ name: 'username', msg: 'ما لقينا حساب بهذا الاسم' }], err);
          else { err.textContent = errText(ex); err.hidden = false; }
        }
      });
    };
  };

  // الخطوة 2: الرمز + كلمة المرور الجديدة
  const step2 = (user, email) => {
    box.innerHTML = `
      <div class="auth-logo">${icon('key')}</div>
      <h1>اكتبوا الرمز</h1>
      <p class="auth-sub">أرسلنا رمز من 6 أرقام إلى <span dir="ltr">${esc(email)}</span>. صالح 15 دقيقة.</p>
      <label class="field">
        <span>الرمز</span>
        <input name="code" class="input" dir="ltr" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="000000">
      </label>
      <label class="field">
        <span>كلمة المرور الجديدة <span class="field-hint">8 أحرف على الأقل</span></span>
        <input name="password" type="password" class="input" dir="ltr" maxlength="72" autocomplete="new-password">
      </label>
      <label class="field">
        <span>تأكيد كلمة المرور</span>
        <input name="password2" type="password" class="input" dir="ltr" maxlength="72" autocomplete="new-password">
      </label>
      <p class="form-error" hidden></p>
      <button class="btn btn-primary btn-lg btn-block" type="submit">حفظ كلمة المرور</button>
      <button type="button" class="link-btn auth-forgot" data-resend>ما وصلني الرمز؟ أرسله مرة ثانية</button>`;
    $('[data-resend]', box).onclick = () => step1();
    box.elements.code.focus();
    box.onsubmit = async e => {
      e.preventDefault();
      const err = $('.form-error', box);
      const code = normDigits(box.elements.code.value).trim();
      const pass = box.elements.password.value;
      const errors = [];
      if (!/^\d{6}$/.test(code)) errors.push({ name: 'code', msg: 'الرمز 6 أرقام' });
      if (pass.length < 8) errors.push({ name: 'password', msg: ERRORS.BAD_PASSWORD });
      else if (pass !== box.elements.password2.value) errors.push({ name: 'password2', msg: 'كلمتين المرور مو متطابقة' });
      if (showFieldErrors(box, errors, err)) return;
      await busy(e.submitter, async () => {
        try {
          await callFunction(db, { action: 'reset', username: user, code, password: pass });
          back();
          const f = $('.auth-card', wrap);
          f.elements.username.value = user;
          f.elements.password.value = '';
          f.elements.password.focus();
          toast('تم تغيير كلمة المرور، سجّلوا دخولكم ✓');
        } catch (ex) {
          const c = errCode(ex);
          if (c === 'BAD_CODE') showFieldErrors(box, [{ name: 'code', msg: ERRORS.BAD_CODE }], err);
          else { err.textContent = errText(ex); err.hidden = false; }
        }
      });
    };
  };

  step1();
}

async function signOut(db) {
  await db.auth.signOut({ scope: 'local' });
  location.reload();
}

/* ============ تنبيه صوتي (لما تتغير حالة طلب الفندق) ============ */

let audioCtx = null;
document.addEventListener('pointerdown', () => {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { /* المتصفح ما يدعم الصوت */ }
}, { passive: true });

function beep() {
  try {
    if (!audioCtx || audioCtx.state !== 'running') return;
    const t = audioCtx.currentTime;
    [0, 0.22].forEach((delay, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'sine';
      o.frequency.value = i ? 1046 : 784;
      g.gain.setValueAtTime(0.0001, t + delay);
      g.gain.exponentialRampToValueAtTime(0.25, t + delay + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.18);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + delay);
      o.stop(t + delay + 0.2);
    });
  } catch { /* تجاهل */ }
  if (navigator.vibrate) navigator.vibrate([180, 80, 180]);
}

/* ============ أخطاء الخانات: الخانة الناقصة أو الغلط يصير حولها أحمر ============ */

// errors: [{ name: 'اسم الخانة' أو el: عنصر, msg: 'السبب' }]
function showFieldErrors(form, errors, summaryEl) {
  clearFieldErrors(form);
  for (const { name, el, msg } of errors) {
    const target = el || form.querySelector(`[name="${name}"]`);
    if (!target) continue;
    const ring = target.type === 'radio' ? target.closest('.seg') || target : target;
    ring.classList.add('invalid');
    const box = target.closest('.field') || ring.parentElement;
    box.classList.add('has-err');
    if (!$('.field-err', box)) box.insertAdjacentHTML('beforeend', `<small class="field-err">${esc(msg)}</small>`);
  }
  if (summaryEl) {
    summaryEl.textContent = errors.length === 1 ? errors[0].msg
      : `فيه ${plural(errors.length, ['خانة وحدة', 'خانتين', 'خانات', 'خانة'])} تحتاج تعديل، موضحة باللون الأحمر.`;
    summaryEl.hidden = !errors.length;
  }
  const first = form.querySelector('.invalid');
  if (first) {
    first.scrollIntoView({ block: 'center', behavior: 'smooth' });
    if (first.matches('input:not([type=radio]), textarea, select')) first.focus({ preventScroll: true });
  }
  return errors.length > 0;
}

function clearFieldErrors(form) {
  $$('.invalid', form).forEach(el => el.classList.remove('invalid'));
  $$('.has-err', form).forEach(el => el.classList.remove('has-err'));
  $$('.field-err', form).forEach(el => el.parentNode.removeChild(el));
}

// أول ما يعدّل الخانة يروح الأحمر عنها
function clearOneField(e) {
  const box = e.target.closest?.('.has-err');
  if (!box) return;
  box.classList.remove('has-err');
  $$('.invalid', box).forEach(el => el.classList.remove('invalid'));
  box.classList.remove('invalid');
  const msg = $('.field-err', box);
  if (msg) msg.parentNode.removeChild(msg);
}
document.addEventListener('input', clearOneField);
document.addEventListener('change', clearOneField);

/* ============ عين كلمة المرور: تظهرها وتخفيها ============ */

function addPasswordEye(input) {
  if (input.dataset.eye) return;
  input.dataset.eye = '1';
  const wrap = document.createElement('span');
  wrap.className = 'pw-wrap';
  input.parentNode.insertBefore(wrap, input);
  wrap.appendChild(input);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'pw-eye';
  btn.setAttribute('aria-label', 'إظهار كلمة المرور');
  btn.innerHTML = icon('eye');
  btn.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.innerHTML = icon(show ? 'eyeOff' : 'eye');
    btn.setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
    input.focus();
  });
  wrap.appendChild(btn);
}
// أي خانة كلمة مرور تنضاف للصفحة تجيها العين تلقائيًا
new MutationObserver(() => $$('input[type="password"]:not([data-eye])').forEach(addPasswordEye))
  .observe(document.documentElement, { childList: true, subtree: true });

/* ============ بلاغات النقص والتلف (المنشأة والمغسلة ولوحة الإدارة) ============ */
async function issuePhotoUrls(db, list) {
  const paths = list.flatMap(i => i.photos || []);
  const urls = new Map();
  if (!paths.length) return urls;
  const { data } = await db.storage.from('issue-files').createSignedUrls(paths, 3600);
  (data || []).forEach(x => { if (x.signedUrl) urls.set(x.path, x.signedUrl); });
  return urls;
}
function issuesHTML(list, urls, canResolve = false, title = 'البلاغات') {
  return `<div class="iss-list"><h4>${icon('alert')}${esc(title)} (${list.length})</h4>${list.map(i => `
    <div class="iss ${i.status === 'resolved' ? 'resolved' : 'open'}" data-iss="${i.id}">
      <div class="iss-top"><b>${esc(ISSUE_KIND[i.kind] || i.kind)}${i.item ? ` · ${esc(i.item)}` : ''}${i.qty ? ` × ${i.qty}` : ''}</b>
        <span class="badge ${i.status === 'resolved' ? 'done' : 'wait'}">${i.status === 'resolved' ? 'انحلّت' : 'قيد المراجعة'}</span></div>
      ${i._order ? `<small class="iss-ord">الطلب #${i._order}</small>` : ''}
      ${i.note ? `<p>${esc(i.note)}</p>` : ''}
      ${(i.photos || []).some(p => urls.get(p)) ? `<div class="iss-ph">${i.photos.map(p => (urls.get(p) ? `<a href="${esc(urls.get(p))}" target="_blank" rel="noopener"><img src="${esc(urls.get(p))}" alt="صورة البلاغ" loading="lazy"></a>` : '')).join('')}</div>` : ''}
      ${i.status === 'resolved' && i.resolution ? `<p class="iss-res">${icon('check')}${esc(i.resolution)}</p>` : ''}
      <div class="iss-foot"><small>${fmtDateTime(Date.parse(i.created_at))}</small>
        ${canResolve && i.status !== 'resolved' ? `<button type="button" class="btn btn-light btn-sm" data-resolve="${i.id}">${icon('check')}تم الحل</button>` : ''}</div>
    </div>`).join('')}</div>`;
}
// زر «تم الحل»: يسأل وش الحل ويسجّله
async function resolveIssue(db, id) {
  const note = await promptAsk('تم حل البلاغ', 'وش الحل؟ يوصل للمنشأة مع البلاغ.', {
    okLabel: 'تسجيل الحل', placeholder: 'مثال: رجّعنا الشرشفين، أو خصم على الفاتورة',
  });
  if (note === null) return false;
  await rpc(db, 'issue_resolve', { p_id: Number(id), p_resolution: note.trim() || null });
  toast('تم تسجيل الحل ✓');
  return true;
}
