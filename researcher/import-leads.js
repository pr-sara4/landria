'use strict';
/* استيراد قائمة منشآت من نص ملصوق — كل منشأة تنحفظ كمسودة تكمّلها بعدين */

const importClean = s => normText(s).trim();
const importPhone = s => {
  const m = normDigits(s).match(/(?:\+?966\s?5|00966\s?5|05|5)\s?[0-9\s-]{8,13}/);
  if (!m) return '';
  let p = m[0].replace(/[\s-]/g, '');
  if (p.startsWith('+966')) p = '0' + p.slice(4);
  else if (p.startsWith('966')) p = '0' + p.slice(3);
  else if (p.startsWith('5') && p.length === 9) p = '0' + p;
  return /^05\d{8}$/.test(p) ? p : '';
};
const importType = name => {
  const s = String(name || '').toLowerCase();
  if (/فندق|hotel|inn|resort/.test(s)) return 'hotel';
  if (/شقق|شقه|شقة|وحدات سكنية|سكنية|مخدوم|apartments|apartment/.test(s)) return 'furnished_apartments';
  if (/مطعم|restaurant|كافيه|مقهى/.test(s)) return 'restaurant';
  if (/مستشفى|عيادة|hospital|clinic/.test(s)) return 'hospital';
  if (/صالون|سبا|تجميل|salon|spa/.test(s)) return 'salon';
  if (/نادي رياضي|جيم|gym|fitness/.test(s)) return 'gym';
  if (/مغسلة|laundry/.test(s)) return 'laundry';
  return 'other';
};
const importIsMeta = line => /^(?:رقم|رقم التواصل|رقم المسؤول|المسؤول|الجوال|الهاتف|التواصل|الموقع|رابط الموقع|العنوان|نوع المنشأة|اسم المنشأة|هاتف|جوال|phone|mobile|tel|website|location|address|name)\s*[:：-]?/i.test(line)
  || /^(?:https?:\/\/|www\.)/i.test(line)
  || /(?:\+?966|05)[\d\s-]{7,}/.test(normDigits(line))
  || /^[/\\_.\-\s]{3,}$/.test(line);

function importParseText(raw, sourceName = 'نص') {
  const text = importClean(raw).replace(/\r/g, '\n').replace(/[\u00a0\t]+/g, ' ');
  const blocks = text.split(/\n\s*(?:[\/\\_\-]{4,}|[═─━]{4,})\s*\n/).map(x => x.trim()).filter(Boolean);
  const records = [];
  const pushBlock = block => {
    const lines = block.split('\n').map(importClean).filter(Boolean);
    if (!lines.length) return;
    // نفصل السجلات المتتابعة حتى لو ما بينها أسطر فاضية
    const chunks = []; let current = [];
    for (const line of lines) {
      const hasMeta = current.some(x => importPhone(x) || /https?:\/\//i.test(x));
      const isName = !importIsMeta(line) && !/^\d+$/.test(normDigits(line));
      if (isName && hasMeta) { chunks.push(current); current = [line]; }
      else current.push(line);
    }
    if (current.length) chunks.push(current);
    for (const chunk of chunks) {
      const joined = chunk.join('\n');
      const phones = [...joined.matchAll(/(?:\+?966\s?5|00966\s?5|05|5)\s?[0-9\s-]{8,13}/g)].map(m => importPhone(m[0])).filter(Boolean);
      const urls = [...joined.matchAll(/https?:\/\/[^\s<>"']+/gi)].map(m => m[0].replace(/[),،؛.]+$/, ''));
      const url = urls.find(u => /maps\.app\.goo\.gl|google\.[^/]+\/maps|maps\.google/i.test(u)) || urls[0] || '';
      const nameLines = chunk.filter(line => !importIsMeta(line) && !/^\d+$/.test(normDigits(line)));
      if (nameLines.length > 1 && !phones.length && !urls.length) {
        nameLines.forEach(name => records.push({ name: name.replace(/^[-•*\d.)]+\s*/, '').trim(), phone: '', map_url: '', facility_type: importType(name), source: sourceName }));
        continue;
      }
      let name = nameLines[0] || '';
      name = name.replace(/^(?:اسم المنشأة|اسم الفندق|المنشأة|الفندق|name)\s*[:：-]\s*/i, '').replace(/^[-•*\d.)]+\s*/, '').trim();
      if (!name && (phones.length || urls.length)) name = 'منشأة بدون اسم';
      if (!name) continue;
      records.push({ name: name.slice(0, 180), phone: phones[0] || '', map_url: url, facility_type: importType(name), source: sourceName });
    }
  };
  blocks.forEach(pushBlock);
  return records.filter(r => r.name);
}

function openLeadImportDialog() {
  document.getElementById('dlgLeadImport')?.remove();
  const dlg = document.createElement('dialog');
  dlg.id = 'dlgLeadImport'; dlg.className = 'dialog dialog-lg';
  dlg.innerHTML = `
    <form method="dialog" id="leadImportForm">
      <header class="dlg-head"><h2>استيراد قائمة منشآت</h2><p>الصقوا قائمة المنشآت (الاسم والجوال ورابط الموقع)، وراجعوا البيانات قبل إضافتها. تنحفظ كمسودات تكمّلونها بعدين.</p></header>
      <div class="dialog-body">
        <section data-import-panel="text">
          <label class="field"><span>نص الكشف</span><textarea class="input" id="leadImportText" rows="8" style="min-height:180px;resize:vertical" placeholder="الصقوا أسماء المنشآت وأرقام التواصل وروابط المواقع…"></textarea></label>
        </section>
        <div id="leadImportStatus" class="field-hint" style="margin:12px 0" aria-live="polite"></div>
        <div id="leadImportResults" hidden></div>
        <p id="leadImportError" class="form-error" hidden></p>
      </div>
      <footer class="dlg-foot">
        <button type="button" class="btn btn-light" id="leadImportClose">إغلاق</button>
        <button type="button" class="btn btn-primary" id="leadImportAnalyze">تحليل البيانات</button>
        <button type="button" class="btn btn-primary" id="leadImportSave" hidden>استيراد المحدد</button>
      </footer>
    </form>`;
  document.body.append(dlg);
  const $i = s => dlg.querySelector(s);
  const status = $i('#leadImportStatus'), results = $i('#leadImportResults'), error = $i('#leadImportError');
  let rows = [];
  $i('#leadImportClose').onclick = () => dlg.close();
  const markDuplicates = async list => {
    const { data, error: qErr } = await db.from('field_leads').select('name,phone,manager_phone,contact_phone').limit(3000);
    if (qErr) throw qErr;
    const normName = s => String(s || '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
    const normPhone = s => { let p = normDigits(s).replace(/\D/g, ''); if (p.startsWith('9665')) p = '05' + p.slice(4); else if (p.startsWith('5') && p.length === 9) p = '0' + p; return p; };
    const existingNames = new Set((data || []).map(x => normName(x.name)));
    const existingPhones = new Set((data || []).flatMap(x => [x.phone, x.manager_phone, x.contact_phone]).filter(Boolean).map(normPhone));
    return list.map(r => ({ ...r, duplicate: existingNames.has(normName(r.name)) || (r.phone && existingPhones.has(normPhone(r.phone))), selected: !(existingNames.has(normName(r.name)) || (r.phone && existingPhones.has(normPhone(r.phone)))) }));
  };
  const renderRows = () => {
    const selected = rows.filter(x => x.selected).length;
    results.hidden = false;
    results.innerHTML = `<div class="obx-bar" style="margin:10px 0"><span>تم استخراج <b>${rows.length}</b> منشأة · المحدد للاستيراد <b id="leadImportSelectedCount">${selected}</b>. راجعوا الأسماء والأرقام والأنواع قبل الحفظ.</span></div>
      <div style="overflow:auto;max-height:48vh;border:1px solid var(--line,#ddd);border-radius:12px">
      <table class="a-table" style="min-width:760px;width:100%"><thead><tr><th>اختيار</th><th>اسم المنشأة</th><th>النوع</th><th>رقم التواصل</th><th>رابط الموقع</th><th>الحالة</th></tr></thead><tbody>
      ${rows.map((r,i) => `<tr data-import-row="${i}"><td><input type="checkbox" data-import-check="${i}" ${r.selected ? 'checked' : ''}></td>
        <td><input class="input" data-import-name="${i}" value="${esc(r.name)}" maxlength="180" style="min-width:170px"></td>
        <td><select class="input" data-import-type="${i}" style="min-width:145px">${Object.entries(FACILITY_TYPES).map(([v,t]) => `<option value="${v}"${r.facility_type===v?' selected':''}>${t}</option>`).join('')}</select></td>
        <td><input class="input" data-import-phone="${i}" value="${esc(r.phone)}" dir="ltr" placeholder="غير متوفر" style="min-width:125px"></td>
        <td><input class="input" data-import-url="${i}" value="${esc(r.map_url)}" dir="ltr" placeholder="غير متوفر" style="min-width:190px"></td>
        <td>${r.duplicate ? '<span class="tag amber">احتمال تكرار</span>' : '<span class="tag green">جديد</span>'}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="field-hint" style="margin-top:8px">السجلات المعلّمة «احتمال تكرار» غير محددة تلقائيًا، وتقدرون تحددونها بأنفسكم إذا تأكدتوا أنها منشآت مختلفة.</p>`;
    results.querySelectorAll('[data-import-check]').forEach(el => el.onchange = () => { rows[Number(el.dataset.importCheck)].selected = el.checked; $i('#leadImportSelectedCount').textContent = rows.filter(x => x.selected).length; $i('#leadImportSave').textContent = `استيراد المحدد (${rows.filter(x => x.selected).length})`; });
    for (const [attr,key] of [['name','name'],['type','facility_type'],['phone','phone'],['url','map_url']]) results.querySelectorAll(`[data-import-${attr}]`).forEach(el => el.onchange = () => { rows[Number(el.dataset[`import${attr[0].toUpperCase()}${attr.slice(1)}`])][key] = el.value.trim(); });
    $i('#leadImportSave').hidden = false;
    $i('#leadImportSave').textContent = `استيراد المحدد (${selected})`;
    $i('#leadImportAnalyze').hidden = true;
  };
  $i('#leadImportAnalyze').onclick = async () => {
    error.hidden = true; rows = []; results.hidden = true; $i('#leadImportSave').hidden = true;
    $i('#leadImportAnalyze').disabled = true;
    try {
      let raw = '', source = 'نص';
      raw = $i('#leadImportText').value.trim();
      if (!raw) throw new Error('الصقوا النص أولًا.');
      status.textContent = 'جاري تحليل النص واستخراج المنشآت…';
      const parsed = importParseText(raw, source);
      if (!parsed.length) throw new Error('ما قدرنا نتعرف على منشآت. تأكدوا إن النص فيه أسماء واضحة.');
      rows = await markDuplicates(parsed);
      renderRows();
      status.textContent = 'راجعوا النتائج وعدّلوا أي معلومة غلط.';
    } catch (ex) { error.textContent = ex.message || errText(ex); error.hidden = false; }
    finally { $i('#leadImportAnalyze').disabled = false; }
  };
  $i('#leadImportSave').onclick = async () => {
    error.hidden = true;
    const selected = rows.filter(x => x.selected && x.name.trim());
    if (!selected.length) { error.textContent = 'حددوا منشأة وحدة على الأقل واكتبوا اسمها.'; error.hidden = false; return; }
    if (selected.some(x => x.phone && !/^05\d{8}$/.test(normDigits(x.phone).replace(/\s/g,'')))) { error.textContent = 'تأكدوا من أرقام الجوال، لازم تكون مثل 05xxxxxxxx.'; error.hidden = false; return; }
    if (selected.some(x => x.map_url && !/^https?:\/\//i.test(x.map_url))) { error.textContent = 'تأكدوا إن روابط المواقع تبدأ بـ https:// أو http://.'; error.hidden = false; return; }
    if (!await confirmAsk(`استيراد ${selected.length} منشأة؟`, 'بتنحفظ كمسودات ناقصة باسم الباحث الحالي، وتقدرون تفتحون كل وحدة وتكملون نموذج الرصد بعدين.', 'استيراد')) return;
    const btn = $i('#leadImportSave'); btn.disabled = true;
    try {
      const payload = selected.map(r => {
        const phone = normDigits(r.phone).replace(/\s/g, '') || null;
        const details = { import_source: r.source, imported_at: new Date().toISOString(), imported_map_url: r.map_url || null };
        return {
          created_by: me.id, name: r.name.trim(), facility_type: r.facility_type || 'other',
          facility_type_other: null,
          owner_name: null, phone, contact_phone: phone, kind: 'other', services: [],
          serves_hotels: false, has_delivery: false, has_license: false,
          status: 'follow_up', is_draft: true, filled_by_facility: false, details,
          notes: [r.map_url ? `رابط الموقع: ${r.map_url}` : '', `تم الاستيراد من ${r.source}.`].filter(Boolean).join('\n'),
        };
      });
      const { data, error: insertError } = await db.from('field_leads').insert(payload).select('id');
      if (insertError) throw insertError;
      toast(`تم استيراد ${data?.length || payload.length} منشأة كمسودات ✓`);
      dlg.close();
      await Pages.leads.refresh();
    } catch (ex) { error.textContent = errText(ex); error.hidden = false; }
    finally { btn.disabled = false; }
  };
  dlg.showModal();
}
