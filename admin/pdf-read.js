'use strict';
/* =====================================================
   قراءة ملفات PDF (نصية أو مصوّرة) واستخراج بيانات المنشأة منها
   - pdfText: يطلع النص سطر سطر بالترتيب الصحيح للعربي
     (يصلّح أشكال الحروف الخاصة اللي تطلع من بعض الملفات، والكلام المقلوب)
   - الملف المصوّر (سكان): يتعرّف على النص بـ OCR
   - parseFacilitySheet: يطلع بيانات منشأة وحدة (السجل، الضريبي، المدير، العنوان…)
   ===================================================== */

const PDF_LIB = {
  src: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  sri: 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e',
  worker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
};
const OCR_LIB = {
  src: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
  sri: 'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F',
};
const PDF_MAX_MB = 15, PDF_MAX_PAGES = 30;

const pdfLibLoads = new Map();
function pdfLoadScript({ src, sri }, ready) {
  if (ready()) return Promise.resolve();
  if (!pdfLibLoads.has(src)) {
    pdfLibLoads.set(src, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.integrity = sri; s.crossOrigin = 'anonymous'; s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { pdfLibLoads.delete(src); reject(new Error('ما قدرنا نحمّل أداة قراءة الملف. تأكد من النت وحاول مرة ثانية.')); };
      document.head.append(s);
    }));
  }
  return pdfLibLoads.get(src);
}

// أشكال الحروف الخاصة (ﻓﻨﺪق) ← حروف عادية، ونشيل التطويل وعلامات الاتجاه، والأرقام العربية ← إنجليزية
const pdfNorm = s => String(s || '').normalize('NFKC')
  .replace(/[‎‏‪-‮⁦-⁩ـ]/g, '')
  .replace(/[یى](?=[ء-ي])/g, 'ي').replace(/ی/g, 'ي').replace(/ک/g, 'ك').replace(/[ھہ]/g, 'ه')   // ی ک ھ ← ي ك ه
  .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0));
const AR_LETTER = /[ء-ي]/;
// بعض الملفات تحفظ العربي مقلوب (قدنف بدل فندق): نقلب كل كلمة عربية
const flipArabic = s => s.replace(/[ء-ٰٟ]+/g, w => [...w].reverse().join(''));
const PDF_WORDS = ['السجل', 'التجاري', 'الرقم', 'الضريبي', 'اسم', 'المنشأة', 'فندق', 'شقق', 'الحي', 'الشارع', 'جوال', 'الجوال', 'المدير', 'رقم', 'العنوان', 'البريد', 'الرياض', 'المسؤول', 'مطعم', 'شركة', 'مؤسسة'];
const pdfScore = t => PDF_WORDS.reduce((n, w) => n + (t.split(w).length - 1), 0);

// يرجّع النص (سطور) من ملف PDF
async function pdfText(file, progress = () => {}) {
  if (file.size > PDF_MAX_MB * 1048576) throw new Error(`حجم الملف أكبر من ${PDF_MAX_MB} ميغا.`);
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) throw new Error('الملف لازم يكون PDF.');
  progress('جاري فتح الملف…');
  await pdfLoadScript(PDF_LIB, () => !!window.pdfjsLib);
  pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_LIB.worker;
  let pdf;
  try { pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise; } catch (e) {
    if (/password/i.test(String(e?.name || e?.message))) throw new Error('الملف محمي بكلمة مرور. افتحه واحفظه بدون حماية وارفعه مرة ثانية.');
    throw new Error('ما قدرنا نفتح الملف. تأكد إنه PDF سليم.');
  }
  if (pdf.numPages > PDF_MAX_PAGES) throw new Error(`الملف أكثر من ${PDF_MAX_PAGES} صفحة. قسّمه لملفات أصغر.`);
  const lines = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    progress(`قراءة الصفحة ${i} من ${pdf.numPages}…`);
    const page = await pdf.getPage(i);
    const { items } = await page.getTextContent();
    // نجمع الكلمات اللي على نفس الارتفاع في سطر، ونرتبها من اليمين لليسار لو السطر عربي
    const rows = [];
    for (const it of items) {
      const str = pdfNorm(it.str);
      if (!str.trim()) continue;
      const y = it.transform[5], x = it.transform[4];
      let row = rows.find(r => Math.abs(r.y - y) <= Math.max(2, (it.height || 10) * 0.4));
      if (!row) rows.push(row = { y, parts: [] });
      row.parts.push({ x, w: it.width || 0, h: Math.abs(it.transform[0]) || it.height || 10, str });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) {
      const ar = r.parts.filter(p => AR_LETTER.test(p.str)).length >= r.parts.length / 2;
      r.parts.sort((a, b) => (ar ? b.x - a.x : a.x - b.x));
      // بعض الملفات تحفظ كل حرف لحاله: نلصق الأجزاء المتلاصقة، ونحط مسافة بس لو فيه فراغ فعلي بينها
      let line = '', prev = null;
      for (const p of r.parts) {
        if (prev) {
          const gap = ar ? prev.x - (p.x + p.w) : p.x - (prev.x + prev.w);
          if (gap > p.h * 0.18 && !/\s$/.test(line) && !/^\s/.test(p.str)) line += ' ';
        }
        line += p.str;
        prev = p;
      }
      lines.push(line.replace(/\s+/g, ' ').trim());
    }
    lines.push('');
  }
  let text = lines.join('\n');
  // الملف مصوّر (ما فيه نص): نقرأه بـ OCR
  if (text.replace(/\s/g, '').length < 25) text = await pdfOcr(pdf, progress);
  if (text.replace(/\s/g, '').length < 5) throw new Error('ما قدرنا نقرأ نص من الملف. جرّب نسخة أوضح، أو الصق النص بنفسك.');
  // العربي مقلوب؟
  const flipped = flipArabic(text);
  if (pdfScore(flipped) > pdfScore(text)) text = flipped;
  return text;
}

async function pdfOcr(pdf, progress) {
  progress('الملف مصوّر، جاري التعرّف على النص… (أول مرة تاخذ شوي)');
  await pdfLoadScript(OCR_LIB, () => !!window.Tesseract);
  const worker = await Tesseract.createWorker('ara+eng');
  let text = '';
  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      progress(`التعرّف على الصفحة ${i} من ${pdf.numPages}…`);
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 2 });
      const c = document.createElement('canvas');
      c.width = Math.ceil(viewport.width); c.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: c.getContext('2d'), viewport }).promise;
      const { data } = await worker.recognize(c);
      text += '\n' + pdfNorm(data.text) + '\n';
      c.width = 0; c.height = 0;
    }
  } finally { await worker.terminate(); }
  return text;
}

/* ---------- بيانات منشأة وحدة من النص ---------- */
// العناوين اللي ممكن تجي قبل كل قيمة (الأطول أول)
const SHEET_LABELS = [
  ['vat_number', 'رقم التسجيل الضريبي|الرقم الضريبي الموحد|الرقم الضريبي|رقم ضريبة القيمة المضافة|الرقم الضريبى|vat (?:registration )?(?:no|number)\\.?|tax (?:no|number)\\.?'],
  ['cr_number', 'رقم السجل التجاري|رقم السجل|السجل التجاري رقم|الرقم الموحد للمنشأة|cr (?:no|number)\\.?|commercial registration(?: no| number)?'],
  ['cr_name', 'اسم السجل التجاري|الاسم في السجل التجاري|الاسم حسب السجل|اسم الشركة|اسم المؤسسة|company name|legal name'],
  ['brand_name', 'اسم العلامة التجارية|العلامة التجارية|الاسم التجاري|اسم المنشأة|اسم الفندق|اسم المطعم|المنشأة|الفندق|trade name|brand name|hotel name|facility name'],
  ['ftype', 'نوع المنشأة|النشاط|نوع النشاط|facility type|activity'],
  ['manager_phone', 'جوال المدير المفوض|جوال المدير|رقم المدير|هاتف المدير'],
  ['manager_email', 'إيميل المدير المفوض|إيميل المدير|بريد المدير|البريد الإلكتروني للمدير'],
  ['manager_name', 'المدير المفوض|اسم المدير|المدير العام|مدير المنشأة|المالك|اسم المالك|authorized manager|general manager|manager|owner'],
  ['contact_phone', 'جوال المسؤول|جوال الشخص المسؤول|رقم التواصل|رقم الجوال|الجوال|الهاتف|رقم الهاتف|جوال|هاتف|mobile|phone|tel'],
  ['contact_email', 'إيميل المسؤول|البريد الإلكتروني|البريد الالكتروني|الإيميل|الايميل|البريد|email|e-mail'],
  ['contact_title', 'المسمى الوظيفي|المنصب|الوظيفة|job title|position|title'],
  ['contact_name', 'الشخص المسؤول|اسم المسؤول|المسؤول|ضابط الاتصال|contact person|contact name'],
  ['short_address', 'العنوان المختصر|العنوان الوطني المختصر|short address'],
  ['additional_no', 'الرقم الإضافي|الرقم الاضافي|additional (?:no|number)'],
  ['building_no', 'رقم المبنى|building (?:no|number)'],
  ['postal_code', 'الرمز البريدي|postal code|zip'],
  ['district', 'الحي|اسم الحي|district|neighborhood'],
  ['street', 'اسم الشارع|الشارع|street'],
];
// العنوان لازم يكون كلمة كاملة (الحي ≠ الحياة)
const SHEET_RX = SHEET_LABELS.map(([k, l]) => [k, new RegExp(`(?:^|[\\s|،,])(?:${l})(?![\\w\\u0621-\\u064A])\\s*[:：\\-–]?\\s*`, 'i')]);
const allLabelsRx = new RegExp(`\\s(?:${SHEET_LABELS.map(x => x[1]).join('|')})\\s*[:：]`, 'i');

// nameFromFirstLine: النص الملصوق غالبًا أول سطر فيه اسم المنشأة بدون عنوان
function parseFacilitySheet(raw, { nameFromFirstLine = false } = {}) {
  const text = pdfNorm(raw);
  const out = {};
  const put = (k, v) => { v = String(v || '').replace(/^[\s:：\-–|]+|[\s|،,.]+$/g, '').trim(); if (v && !out[k]) out[k] = v; };
  for (const line0 of text.split('\n')) {
    const line = line0.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    // السطر ممكن فيه أكثر من عنوان («الحي: العليا الشارع: …»): ناخذها كلها بالترتيب
    let rest = line;
    for (let guard = 0; rest && guard < 8; guard++) {
      // العنوان اللي يجي أول (ولو تساووا: الأطول) — «نوع المنشأة» قبل «المنشأة»
      let best = null;
      for (const [k, rx] of SHEET_RX) {
        const m = rest.match(rx);
        if (m && (!best || m.index < best.m.index || (m.index === best.m.index && m[0].length > best.m[0].length))) best = { k, m };
      }
      if (!best) break;
      let v = rest.slice(best.m.index + best.m[0].length);
      // عنوان ثاني بعده في نفس السطر: القيمة توقف عنده، ونكمل منه
      const nx = v.match(allLabelsRx);
      rest = nx ? v.slice(nx.index) : '';
      if (nx) v = v.slice(0, nx.index);
      put(best.k, v);
    }
  }
  const digits = s => String(s || '').replace(/\D/g, '');
  // تنظيف القيم حسب نوعها
  const pick = (k, rx) => { const m = String(out[k] || '').replace(/[\s-]/g, '').match(rx); out[k] = m ? m[0] : undefined; };
  pick('vat_number', /3\d{13}3/);
  pick('cr_number', /\d{10}/);
  for (const k of ['manager_phone', 'contact_phone']) {
    let p = digits(out[k]);
    if (p.startsWith('966')) p = '0' + p.slice(3);
    if (p.startsWith('5') && p.length === 9) p = '0' + p;
    out[k] = /^05\d{8}$/.test(p) ? p : undefined;
  }
  for (const k of ['manager_email', 'contact_email']) { const m = String(out[k] || '').match(/[^\s@:]+@[^\s@]+\.[a-z]{2,}/i); out[k] = m ? m[0].toLowerCase() : undefined; }
  pick('building_no', /^\d{4}$|(?<!\d)\d{4}(?!\d)/);
  pick('postal_code', /(?<!\d)\d{5}(?!\d)/);
  pick('additional_no', /(?<!\d)\d{4}(?!\d)/);
  if (out.short_address) { const m = out.short_address.toUpperCase().replace(/\s+/g, '').match(/[A-Z]{4}\d{4}/); out.short_address = m ? m[0] : undefined; }
  if (out.district) out.district = out.district.replace(/^حي\s+/, '').slice(0, 80);
  // بدون عناوين: نبحث في النص كله
  const flat = text.replace(/\s+/g, ' ');
  const flatDigits = text.replace(/(?<=\d)[\s-](?=\d)/g, '');
  if (!out.vat_number) out.vat_number = (flatDigits.match(/(?<!\d)3\d{13}3(?!\d)/) || [])[0];
  if (!out.cr_number) out.cr_number = (flatDigits.match(/(?<!\d)[1-7]\d{9}(?!\d)/g) || []).find(n => !/^05/.test(n));
  if (!out.short_address) out.short_address = (flat.toUpperCase().match(/\b[A-Z]{4}\d{4}\b/) || [])[0];
  const emails = [...new Set(flat.match(/[^\s@:،,]+@[^\s@،,]+\.[a-z]{2,}/gi) || [])].map(x => x.toLowerCase());
  const phones = [...new Set((flatDigits.match(/(?:\+?966|0)?5\d{8}(?!\d)/g) || []).map(p => '0' + p.replace(/^\+?966|^0/, '')))];
  // جوال وإيميل بدون عنوان واضح: للمدير لو له اسم، وإلا للمسؤول
  const who = out.manager_name && !out.contact_name ? 'manager' : 'contact';
  if (!out[who + '_phone']) out[who + '_phone'] = phones.find(p => p !== out.manager_phone && p !== out.contact_phone);
  if (!out[who + '_email']) out[who + '_email'] = emails.find(e => e !== out.manager_email && e !== out.contact_email);
  // فيه مدير بس (بدون مسؤول): الجوال والإيميل له
  if (out.manager_name && !out.contact_name && !out.contact_title) {
    if (out.contact_phone && !out.manager_phone) { out.manager_phone = out.contact_phone; delete out.contact_phone; }
    if (out.contact_email && !out.manager_email) { out.manager_email = out.contact_email; delete out.contact_email; }
  }
  if (!out.brand_name && nameFromFirstLine) {
    const first = text.split('\n').map(l => l.trim()).find(Boolean) || '';
    // سطر كلام بس (بدون أرقام ولا إيميل ولا عنوان «:»)
    if (first.length >= 2 && first.length <= 100 && !/[\d@:：]/.test(first)) out.brand_name = first;
  }
  if (!out.ftype && out.brand_name && typeof importType === 'function' && importType(out.brand_name) !== 'other') out.ftype = out.brand_name;
  if (out.ftype) out.ftype = typeof importType === 'function' ? importType(out.ftype) : undefined;
  for (const k of Object.keys(out)) if (out[k] == null || out[k] === '') delete out[k];
  for (const k of ['brand_name', 'cr_name', 'manager_name', 'contact_name', 'contact_title', 'street']) if (out[k]) out[k] = out[k].slice(0, 100);
  return out;
}

const SHEET_FIELD_NAMES = {
  brand_name: 'اسم العلامة التجارية', cr_name: 'اسم السجل التجاري', cr_number: 'رقم السجل', vat_number: 'الرقم الضريبي', ftype: 'نوع المنشأة',
  manager_name: 'المدير المفوض', manager_phone: 'جوال المدير', manager_email: 'إيميل المدير',
  contact_name: 'الشخص المسؤول', contact_title: 'المسمى الوظيفي', contact_phone: 'جوال المسؤول', contact_email: 'إيميل المسؤول',
  district: 'الحي', street: 'الشارع', building_no: 'رقم المبنى', postal_code: 'الرمز البريدي', additional_no: 'الرقم الإضافي', short_address: 'العنوان المختصر',
};

// يعبّي نموذج تسجيل المنشأة من البيانات (الخانات الفاضية بس، واللي ما لقيناه يبقى فاضي)
function fillLeadFormFromData(form, data) {
  const f = form.elements, filled = [], kept = [];
  for (const [k, v] of Object.entries(data)) {
    if (k === 'ftype') {
      const r = form.querySelector(`input[name="ftype"][value="${v}"]`);
      if (r && !r.disabled && !form.dataset.id) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); filled.push(k); }
      continue;
    }
    const el = f[k];
    if (!el || el.disabled) continue;
    if (el.value.trim() && el.value.trim() !== v) { kept.push(k); continue; }
    if (el.value.trim() === v) continue;
    el.value = v;
    el.classList.add('from-pdf');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    filled.push(k);
  }
  // لو فيه بيانات للمدير أو المسؤول: نفتح قسمه
  if (['manager_name', 'manager_phone', 'manager_email'].some(k => data[k]) && f.who_mgr && !f.who_mgr.checked) { f.who_mgr.checked = true; f.who_mgr.dispatchEvent(new Event('change', { bubbles: true })); }
  if (['contact_name', 'contact_phone', 'contact_email', 'contact_title'].some(k => data[k]) && f.who_ct && !f.who_ct.checked) { f.who_ct.checked = true; f.who_ct.dispatchEvent(new Event('change', { bubbles: true })); }
  form._sync?.();
  form._steps?.();
  return { filled, kept, data };
}
