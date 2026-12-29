'use strict';
/* =====================================================
   لوحة إدارة لاندريا — النواة: التنقل حسب الصلاحيات، وأدوات الرسوم المشتركة
   كل صفحة تسجّل نفسها في Pages (في ملفاتها) وتظهر بس لمن عنده صلاحيتها.
   ===================================================== */

const db = makeClient('staff');
let me = null;

const has = p => (me?.staff_perms || []).includes(p);
const hasAny = (...ps) => ps.some(has);

/* ============ الصلاحيات ============ */
// صف لكل قسم، وعمود لكل إجراء. الخلية = نص الصلاحية (أو ما تنطبق). السيرفر هو اللي يتحقق منها.
const PERM_COLS = { v: 'عرض', c: 'إنشاء', e: 'تعديل', d: 'حذف', a: 'اعتماد' };
const PERM_SECTIONS = [
  ['overview', 'نظرة عامة', 'التشغيل', { v: 'overview' }],
  ['zones', 'مناطق التغطية', 'التشغيل', { v: 'zones', c: 'zones.create', e: 'zones.edit' }],
  ['laundries', 'المغاسل', 'التشغيل', { v: 'laundries', e: 'laundries.edit' }],
  ['facilities', 'المنشآت', 'التشغيل', { v: 'facilities', e: 'facilities.edit' }],
  ['orders', 'الطلبات', 'التشغيل', { v: 'orders' }],
  ['finance', 'التقارير المالية والفواتير', 'المالية', { v: 'finance', a: 'finance.approve' }],
  ['expenses', 'المصروفات', 'المالية', { v: 'expenses', c: 'expenses.create', d: 'expenses.delete' }],
  ['prices', 'الأسعار', 'المالية', { v: 'prices', e: 'prices.edit' }],
  ['research', 'الزيارات الميدانية (كل الباحثين)', 'النمو', { v: 'research' }],
  ['field', 'الزيارات الميدانية (زياراتي)', 'النمو', { c: 'field' }],
  ['team', 'الفريق', 'الإدارة', { v: 'team', c: 'team.create', e: 'team.edit' }],
  ['departments', 'الأقسام', 'الإدارة', { v: 'departments', c: 'departments.create', e: 'departments.edit' }],
  ['roles', 'الأدوار والصلاحيات', 'الإدارة', { v: 'roles', e: 'roles.edit' }],
  ['reports', 'تقارير الأداء', 'الإدارة', { v: 'reports' }],
];

/* ============ الصفحات ============ */
const Pages = {};                 // name → { icon, group, title(), sub(), allowed(), tools?(), show(el), refresh?() }
const NAV_ORDER = ['overview', 'zones', 'laundries', 'facilities', 'orders', 'finance', 'expenses', 'prices', 'newlead', 'leads', 'team', 'roles', 'departments', 'reports'];
let current = null;

function buildNav() {
  // الباحث الميداني: قائمة بسيطة (بدون عناوين مجموعات) بالترتيب: تسجيل منشأة، جميع المنشآت، مناطق التغطية
  if (document.body.classList.contains('rs')) {
    $('#nav').innerHTML = ['newlead', 'leads', 'zones'].filter(n => Pages[n]?.allowed())
      .map(n => `<a href="#${n}" data-page="${n}">${icon(Pages[n].icon)}${esc((Pages[n].navTitle || Pages[n].title)())}</a>`).join('');
    return;
  }
  const groups = new Map();
  for (const n of NAV_ORDER) {
    const p = Pages[n];
    if (!p || !p.allowed()) continue;
    if (!groups.has(p.group)) groups.set(p.group, []);
    groups.get(p.group).push(n);
  }
  $('#nav').innerHTML = [...groups].map(([g, names]) => `
    <div class="nav-group">${esc(g)}</div>
    ${names.map(n => `<a href="#${n}" data-page="${n}">${icon(Pages[n].icon)}${esc((Pages[n].navTitle || Pages[n].title)())}</a>`).join('')}`).join('');
}

// أول صفحة تفتح: النظرة العامة، وللباحث الميداني صفحة رصداته
const firstPage = () => (has('overview') ? 'overview' : hasAny('field', 'research') ? 'newlead' : NAV_ORDER.find(n => Pages[n]?.allowed()));

async function route() {
  let name = location.hash.slice(1).split('/')[0];
  if (!Pages[name]?.allowed()) {
    name = firstPage();
    if (!name) { $('#pageTitle').textContent = 'ما فيه صلاحيات'; $('#pageSub').textContent = 'حسابك ما عنده أي صلاحية بعد. تواصل مع مدير النظام.'; return; }
    if (location.hash !== `#${name}`) { location.hash = `#${name}`; return; }
  }
  const p = Pages[name];
  current = name;
  $$('.page').forEach(s => { s.hidden = s.id !== `page-${name}`; });
  $$('#nav a').forEach(a => a.classList.toggle('active', a.dataset.page === name));
  $('#nav a.active')?.scrollIntoView({ block: 'nearest' });
  $('#pageTitle').textContent = p.title();
  $('#pageSub').textContent = p.sub ? p.sub() : '';
  $('#pageTools').innerHTML = '';
  window.scrollTo({ top: 0, behavior: 'instant' });
  revealArmed = true;   // البطاقات اللي تنرسم لهذي الصفحة تطلع بحركة
  try { await p.show($(`#page-${name}`)); } catch (e) {
    console.error(e);
    $(`#page-${name}`).innerHTML = `<div class="card"><div class="a-empty">${icon('x')}<b>تعذّر تحميل الصفحة</b>${esc(errText(e))}</div></div>`;
  }
  setTimeout(() => { revealArmed = false; }, 150);   // التحديث اللحظي بعدها ما يعيد الحركة
}

/* ============ الحركة ============ */
// البطاقات تطلع بهدوء وهي داخلة الشاشة (وتنزل وتطلع)، والشريط العلوي يثبت فوق مع ظل خفيف
let revealArmed = false;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const revealIO = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    e.target.classList.add('in');
    revealIO.unobserve(e.target);
  }
}, { rootMargin: '0px 0px -5% 0px', threshold: 0.05 }) : null;

function armReveal(root) {
  if (!revealIO || reduceMotion.matches) return;
  let i = 0;
  for (const el of root.querySelectorAll('.kpi, .kt, .card')) {
    if (el.classList.contains('rv') || el.classList.contains('in') || el.parentElement.closest('.card, dialog')) continue;
    el.classList.add('rv');
    if (el.getBoundingClientRect().top < innerHeight) el.style.setProperty('--rv-d', `${Math.min(i++, 10) * 40}ms`);
    // بعد ما تخلص الحركة نشيل الكلاسات (عشان حركة المرور بالماوس تشتغل عادي)
    el.addEventListener('transitionend', function done(ev) {
      if (ev.target !== el || ev.propertyName !== 'opacity' || !el.classList.contains('in')) return;
      el.classList.remove('rv', 'in'); el.style.removeProperty('--rv-d');
      el.removeEventListener('transitionend', done);
    });
    revealIO.observe(el);
  }
}
let revealQueued = false;
new MutationObserver(() => {
  if (!revealArmed || revealQueued) return;
  revealQueued = true;
  requestAnimationFrame(() => { revealQueued = false; const pg = $(`#page-${current}`); if (pg) armReveal(pg); });
}).observe($('.main'), { childList: true, subtree: true });

// الشريط العلوي: ظل خفيف أول ما تنزل
const topBar = $('.a-top');
addEventListener('scroll', () => topBar?.classList.toggle('scrolled', scrollY > 6), { passive: true });

/* ============ أدوات عامة ============ */
const MONTH_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const dayDate = s => new Date(`${String(s).slice(0, 10)}T00:00:00`);
const fmtDay = s => { const d = dayDate(s); return `${d.getDate()}/${d.getMonth() + 1}`; };
const fmtMonthKey = s => { const d = dayDate(s); return `${MONTH_AR[d.getMonth()]} ${d.getFullYear()}`; };
const fmtHours = h => (h == null ? '—' : Number(h) < 1 ? `${Math.round(Number(h) * 60)} د` : `${Number(h)} س`);
const fmtMin = m => (m == null ? '—' : fmtDur(Number(m) * 60000));   // دقايق ← «1 س 20 د»
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const nz = v => Number(v || 0);

const ORDER_STATUS = {
  requested: ['بانتظار مندوب', 'wait'], to_hotel: ['المندوب في الطريق للمنشأة', 'proc'], to_laundry: ['في الطريق للمغسلة', 'proc'],
  washing: ['قيد الغسيل', 'proc'], ready: ['جاهز للتوصيل', 'deliv'], return_assigned: ['مندوب التوصيل معيّن', 'deliv'],
  out: ['في الطريق للمنشأة', 'deliv'], delivered: ['مكتمل', 'done'], cancelled: ['ملغي', 'off'],
};
const STATUS_ORDER = ['requested', 'to_hotel', 'to_laundry', 'washing', 'ready', 'return_assigned', 'out', 'delivered', 'cancelled'];
const statusBadge = s => { const [t, tone] = ORDER_STATUS[s] || [s, 'off']; return `<span class="badge ${tone}">${esc(t)}</span>`; };

// حالات الزيارة الميدانية: ثلاث بس
const LEAD_STATUS = { interested: ['مهتم', 'done'], follow_up: ['متابعة', 'wait'], rejected: ['غير مهتم', 'off'] };
const LEAD_FLOW = ['interested', 'follow_up', 'rejected'];
// الحالات القديمة (قبل التبسيط) تنقرا بالجديدة
const leadSt = s => (s in LEAD_STATUS ? s : ['negotiating', 'signed'].includes(s) ? 'interested' : 'follow_up');
const leadLabel = s => LEAD_STATUS[leadSt(s)][0];
const leadBadge = s => { const [t, tone] = LEAD_STATUS[leadSt(s)]; return `<span class="badge ${tone}">${esc(t)}</span>`; };
const leadClient = l => !!l?.details?.account_id;   // صارت عميل في لاندريا
const LEAD_KIND = { traditional: 'مغسلة تقليدية', industrial: 'مغسلة صناعية', dry_clean: 'تنظيف جاف', self_service: 'ذاتية الخدمة', other: 'أخرى' };
const LEAD_SERVICES = { wash: 'غسيل', iron: 'كوي', dry_clean: 'تنظيف جاف', carpets: 'سجاد', curtains: 'ستائر', uniforms: 'ملابس موظفين', bedding: 'مفارش' };
const PRICE_LEVEL = { low: 'منخفضة', mid: 'متوسطة', high: 'مرتفعة' };

/* ============ مكونات الرسوم ============ */

// خط صغير يوضح الاتجاه (من غير محاور)
function spark(values) {
  const v = values.map(Number);
  if (v.length < 2 || Math.max(...v) === 0) return '';
  const W = 88, H = 32, max = Math.max(...v), step = W / (v.length - 1);
  const pts = v.map((y, i) => [i * step, H - 3 - (y / max) * (H - 8)]);
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const [lx, ly] = pts[pts.length - 1];
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <polygon points="0,${H} ${line} ${W},${H}" fill="var(--viz-1)" opacity=".12"/>
    <polyline points="${line}" fill="none" stroke="var(--viz-1)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="3" fill="var(--viz-1)" stroke="#fff" stroke-width="1.5"/></svg>`;
}

// مؤشر: أيقونة + عنوان، رقم كبير، وسطر تحته (foot) ممكن يتلوّن: up أخضر، down أحمر
const canGo = go => !!(go && Pages[go.page] && Pages[go.page].allowed());
const goAttr = go => (canGo(go) ? ` data-kgo="${esc(JSON.stringify({ page: go.page, f: go.f || null, p: go.p || null }))}"` : '');
// نروح لصفحة مع فلترها (للرسوم البيانية وغيرها)
function goTo(go) {
  if (!canGo(go)) return;
  const P = Pages[go.page];
  if (go.f && P.f) Object.assign(P.f, go.f);
  if (go.p) Object.assign(P, go.p);
  if (location.hash === '#' + go.page) P.show?.($('#page-' + go.page)); else location.hash = '#' + go.page;
}
function kpi({ ic, label, value, unit, delta, foot, footTone, go, trend }) {
  const ok = canGo(go);
  const tag = ok ? 'a' : 'div';
  const attrs = ok ? ` href="#${go.page}" data-kgo="${esc(JSON.stringify({ page: go.page, f: go.f || null, p: go.p || null }))}" title="اضغط للتفاصيل"` : '';
  return `<${tag} class="kpi${ok ? ' kpi-go' : ''}"${attrs}>
    <div class="kpi-top">${icon(ic)}<span>${esc(label)}</span>${ok ? `<span class="kpi-arrow">${icon('chevron')}</span>` : ''}</div>
    <b class="kpi-val">${value}${unit ? `<small>${esc(unit)}</small>` : ''}</b>
    <div class="kpi-foot">${delta || ''}${foot ? `<span class="${footTone ? 'f-' + footTone : ''}">${foot}</span>` : ''}</div>${trend ? `<div class="kpi-trend">${spark(trend)}</div>` : ''}</${tag}>`;
}
// الضغط على بطاقة: نجهّز فلتر الصفحة قبل ما نروح لها
document.addEventListener('click', e => {
  const a = e.target.closest('[data-kgo]');
  if (!a) return;
  e.preventDefault();
  try { goTo(JSON.parse(a.dataset.kgo)); } catch { /* */ }
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const a = e.target.closest?.('[data-kgo]:not(a)');
  if (!a) return;
  e.preventDefault();
  try { goTo(JSON.parse(a.dataset.kgo)); } catch { /* */ }
});

// مقارنة بالشهر اللي قبله: «+5.1% عن أكتوبر». inverse = الزيادة سيئة (مثل المصروفات)
function monthDelta(cur, prev, prevName, inverse = false) {
  cur = nz(cur); prev = nz(prev);
  if (!prev) return cur ? `<span class="f-up">جديد هذا الشهر</span>` : `<span>ما فيه بيانات ${esc(prevName)}</span>`;
  const d = Math.round(((cur - prev) / prev) * 1000) / 10;
  if (d === 0) return `<span>مثل ${esc(prevName)}</span>`;
  const good = inverse ? d < 0 : d > 0;
  return `<span class="${good ? 'f-up' : 'f-down'}"><bdi dir="ltr">${d > 0 ? '+' : ''}${d}%</bdi> عن ${esc(prevName)}</span>`;
}

// أعمدة مرتبة أفقية (للمقارنة بين أسماء)
function rank(items, { cls = '', unit = '', emptyText = 'ما فيه بيانات بعد' } = {}) {
  if (!items.length) return `<p class="rank-empty">${esc(emptyText)}</p>`;
  const max = Math.max(...items.map(i => nz(i.n)), 1);
  const total = items.reduce((s, i) => s + nz(i.n), 0);
  return `<ul class="rank">${items.map(i => `
    <li title="${esc(i.name)}: ${nz(i.n)}${unit ? ' ' + unit : ''}"${canGo(i.go) ? ` class="r-go" tabindex="0" role="link"${goAttr(i.go)}` : ''}>
      <span class="r-name">${esc(i.name)}</span>
      <span class="r-bar"><i class="${i.cls || cls}" style="width:${(nz(i.n) / max) * 100}%"></i></span>
      <span class="r-val">${nz(i.n)}${total ? `<small>${pct(nz(i.n), total)}</small>` : ''}</span>
    </li>`).join('')}</ul>`;
}

function cardHTML({ title, ic, sub, tools = '', body, cls = '', id = '', go }) {
  const more = canGo(go) ? `<a class="card-go" href="#${go.page}"${goAttr(go)}>التفاصيل${icon('chevron')}</a>` : '';
  return `<section class="card a-card ${cls}"${id ? ` id="${id}"` : ''}>
    <header class="card-head"><div><h3>${ic ? icon(ic) : ''}${esc(title)}</h3>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${tools || more ? `<div class="card-tools">${tools}${more}</div>` : ''}</header>
    <div class="card-body">${body}</div></section>`;
}

const emptyHTML = (ic, title, text = '') => `<div class="a-empty">${icon(ic)}<b>${esc(title)}</b>${esc(text)}</div>`;

// جدول بديل للرسم (للقراءة بدون لون)
function dataTable(headers, rows) {
  return `<table class="table"><thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr>${r.map(c => `<td class="num">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

/* ============ الوضع الداكن ============ */
// الاختيار ينحفظ في المتصفح، وأول مرة يتبع إعداد الجهاز (الـ <head> يطبّقه قبل ما تنرسم الصفحة)
const themeVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const isDark = () => document.documentElement.dataset.theme === 'dark';
function paintThemeBtn() {
  const b = $('#btnTheme');
  if (!b) return;
  const label = isDark() ? 'الوضع الفاتح' : 'الوضع الداكن';
  b.innerHTML = icon(isDark() ? 'sun' : 'moon');
  b.title = label; b.setAttribute('aria-label', label);
}
$('#btnTheme')?.addEventListener('click', () => {
  const t = isDark() ? 'light' : 'dark';
  // انتقال ناعم للألوان وقت التبديل
  document.documentElement.classList.add('theme-fade');
  setTimeout(() => document.documentElement.classList.remove('theme-fade'), 450);
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('landria-theme', t); } catch { /* تصفح خاص */ }
  paintThemeBtn();
  if (current && !document.querySelector('dialog[open]')) route();   // نعيد رسم الصفحة عشان ألوان الرسوم
});
paintThemeBtn();

/* ============ Chart.js ============ */
const charts = {};
function drawChart(key, canvas, cfg) {
  charts[key]?.destroy();
  if (!canvas || !window.Chart) return null;
  const C = window.Chart;
  C.defaults.font.family = getComputedStyle(document.body).fontFamily;
  C.defaults.font.size = 12;
  C.defaults.color = themeVar('--ink-3');
  C.defaults.borderColor = themeVar('--grid');
    if (cfg.data.labels) cfg.data.labels = cfg.data.labels.map(l => tr(l));
  cfg.data.datasets.forEach(d => { d.label = tr(d.label); });
  charts[key] = new C(canvas, cfg);
  return charts[key];
}
// خيارات مشتركة: محاور من اليمين لليسار (يتماشى مع الصفحة)، وخطوط شبكة خفيفة
function baseChartOptions({ legend = true, titles = [], suffix = '' } = {}) {
  return {
    responsive: true, maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: legend, position: 'top', align: 'start', rtl: true, textDirection: 'rtl', labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8, boxHeight: 8, padding: 14, color: themeVar('--ink-2') } },
      tooltip: {
        rtl: true, textDirection: 'rtl', backgroundColor: '#0f1f3d', padding: 10, cornerRadius: 10, titleFont: { weight: '600' }, boxPadding: 4,
        callbacks: { title: items => titles[items[0].dataIndex] || items[0].label, label: c => ` ${c.dataset.label}: ${c.formattedValue}${suffix}` },
      },
    },
    scales: {
      x: { reverse: true, grid: { display: false }, border: { color: themeVar('--axis') }, ticks: { maxTicksLimit: 8, maxRotation: 0 } },
      y: { position: 'right', beginAtZero: true, grid: { color: themeVar('--grid') }, border: { display: false }, ticks: { precision: 0, maxTicksLimit: 6 } },
    },
  };
}

/* ============ نافذة التفاصيل ============ */
function openView(html) {
  $('#viewBody').innerHTML = html;
  const d = $('#dlgView');
  if (!d.open) d.showModal();
}
document.addEventListener('click', e => {
  if (e.target.closest('[data-close]')) $('#dlgView')?.close();
});
$('#dlgView')?.addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });

const dvRow = (label, value) => `<div><dt>${esc(label)}</dt><dd>${value == null || value === '' ? '—' : value}</dd></div>`;
const mapLink = (lat, lng, label = 'فتح في الخريطة') =>
  lat != null && lng != null ? `<a class="link-btn" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${lat},${lng}">${icon('pin')}${esc(label)}</a>` : '';
const telLink = p => (p ? `<a dir="ltr" href="${telHref(p)}">${esc(p)}</a>` : '—');

// تصدير CSV (يفتح بالإكسل بالعربي)
function downloadCSV(name, header, rows) {
  const q = v => {
    let s = String(v ?? '');
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const text = '﻿' + [header, ...rows].map(r => r.map(q).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = name;
  document.body.append(a); a.click(); a.remove();
}

const skeleton = (n = 3) => `<div class="a-row" style="margin-top:0">${Array.from({ length: n }, () => '<div class="skeleton"></div>').join('')}</div>`;

// تحديث لحظي: لو تغير شي في الطلبات تتحدث الصفحة الحالية (بدون ما يضيع مكان المستخدم)
let refreshTimer = null;
function liveRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => { if (!document.querySelector('dialog[open]')) Pages[current]?.refresh?.(); }, 400);
}
