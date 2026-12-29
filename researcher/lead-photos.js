'use strict';
/* صور ومرفقات المنشأة وكاميرا الجوال */

// نفس بيانات تسجيل المنشأة (أقسام التسجيل نفسها)، وكلها إجبارية
let ldPicker = null;
let ldFiles = [], ldRemoved = [];
// صور المنشأة: تصوير مباشر من الكاميرا بس (بدون رفع من المعرض أو الملفات)
const MAX_PHOTOS = 12;
// مستندات قديمة (قبل ما تصير صور بس) تنعرض باسمها
const LEAD_DOCS = [['cr', 'السجل التجاري'], ['address', 'شهادة العنوان الوطني'], ['vat', 'شهادة الضريبة'], ['photo', 'صورة المنشأة']];
const docLabel = k => (LEAD_DOCS.find(d => d[0] === k) || [0, 'مرفق'])[1];
const ldThumbs = new Map();   // path → رابط العرض (ما ينحفظ مع البيانات)
async function loadThumbs() {
  // صور محفوظة على الجهاز (انصوّرت بدون نت): نعرضها من الجهاز
  for (const x of ldFiles.filter(x => x.pending && !ldThumbs.has(x.path))) {
    ldThumbs.set(x.path, '');
    OBX.getPhoto(x.path).then(b => { if (b) { ldThumbs.set(x.path, URL.createObjectURL(b)); renderFiles(); } }).catch(() => {});
  }
  const need = ldFiles.filter(x => !x.pending && (x.type || '').startsWith('image/') && !ldThumbs.has(x.path)).map(x => x.path);
  if (!need.length || !navigator.onLine) return;
  need.forEach(p => ldThumbs.set(p, ''));
  const { data } = await db.storage.from('lead-files').createSignedUrls(need, 3600);
  (data || []).forEach(d => d.signedUrl && ldThumbs.set(d.path, d.signedUrl));
  renderFiles();
}
function renderFiles() {
  const box = $('#ldDocs');
  if (!box) return;
  const full = ldFiles.length >= MAX_PHOTOS;
  box.innerHTML = `<div class="photo-grid">${ldFiles.map((x, i) => {
    const u = ldThumbs.get(x.path);
    const isImg = (x.type || '').startsWith('image/');
    return `<figure class="photo-tile${isImg ? '' : ' doc'}">
      ${isImg ? (u ? `<img src="${esc(u)}" alt="صورة ${i + 1}">` : `<span class="photo-ph">${icon('camera')}</span>`)
        : `<span class="photo-ph">${icon('clipboard')}<small>${esc(x.doc && x.doc !== 'photo' ? docLabel(x.doc) : x.name)}</small></span>`}
      <button type="button" class="photo-rm" data-rmf="${i}" aria-label="حذف الصورة ${i + 1}" title="حذف">${icon('x')}</button>
    </figure>`;
  }).join('')}
    ${full ? '' : `<button type="button" class="photo-add" id="ldShoot">${icon('camera')}<b>تصوير</b><small>${ldFiles.length ? `${ldFiles.length} من ${MAX_PHOTOS}` : 'من الكاميرا'}</small></button>`}
  </div>`;
  $$('[data-rmf]', box).forEach(b => {
    b.onclick = () => {
      const x = ldFiles.splice(Number(b.dataset.rmf), 1)[0];
      if (x.pending) OBX.delPhoto(x.path).catch(() => {});
      else if (x.fresh) db.storage.from('lead-files').remove([x.path]); else ldRemoved.push(x.path);
      renderFiles();
    };
  });
  $('#ldShoot', box)?.addEventListener('click', openLeadCamera);
  loadThumbs();
  const f = $('#formLead');
  if (f && f._steps) f._steps();
}

// رفع صورة من الكاميرا
async function uploadLeadPhoto(blob) {
  const msg = $('#ldFileMsg');
  if (ldFiles.length >= MAX_PHOTOS) { msg.textContent = `الحد ${MAX_PHOTOS} صورة`; return false; }
  const path = `${me.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const n = ldFiles.length + 1;
  msg.textContent = `جاري رفع الصورة ${n}…`;
  const { error } = navigator.onLine
    ? await db.storage.from('lead-files').upload(path, blob, { contentType: 'image/jpeg' }).catch(e => ({ error: e }))
    : { error: new Error('offline') };
  // النت مقطوع: الصورة تنحفظ على الجهاز وتنرفع لما يرجع
  let pending = false;
  if (error) {
    if (!isNetErr(error)) { msg.textContent = `ما انرفعت الصورة: ${errText(error)}`; return false; }
    try { await OBX.putPhoto(path, blob); pending = true; } catch { msg.textContent = 'ما فيه نت، وما قدرنا نحفظ الصورة على الجهاز'; return false; }
  }
  ldThumbs.set(path, URL.createObjectURL(blob));
  ldFiles.push({ path, name: `صورة ${n}.jpg`, size: blob.size, type: 'image/jpeg', doc: 'photo', fresh: true, ...(pending ? { pending: true } : {}) });
  msg.textContent = pending ? 'ما فيه نت: الصورة محفوظة على جهازكم وبتنرفع لحالها لما يرجع النت' : '';
  renderFiles();
  return true;
}

// الكاميرا داخل الصفحة (getUserMedia). لو المتصفح ما يدعمها: كاميرا الجوال مباشرة (capture)
let camStream = null;
function stopLeadCamera() {
  camStream?.getTracks().forEach(t => t.stop());
  camStream = null;
}
async function openLeadCamera() {
  const msg = $('#ldFileMsg');
  msg.textContent = '';
  if (!navigator.mediaDevices?.getUserMedia) { $('#ldCapture').click(); return; }
  let dlg = $('#dlgCam');
  if (!dlg) {
    document.body.insertAdjacentHTML('beforeend', `
      <dialog id="dlgCam" class="dialog cam-dlg" aria-label="تصوير المنشأة">
        <div class="cam-view"><video id="camVideo" playsinline muted></video><div class="cam-flash"></div>
          <span class="cam-count" id="camCount"></span></div>
        <div class="cam-bar">
          <button type="button" class="btn btn-light" id="camDone">تم</button>
          <button type="button" class="cam-shutter" id="camShot" aria-label="التقاط صورة"></button>
          <button type="button" class="icon-btn cam-flip" id="camFlip" aria-label="تبديل الكاميرا" title="تبديل الكاميرا">${icon('refresh')}</button>
        </div>
      </dialog>`);
    dlg = $('#dlgCam');
    dlg.addEventListener('close', stopLeadCamera);
    $('#camDone').onclick = () => dlg.close();
    $('#camShot').onclick = async () => {
      const v = $('#camVideo');
      if (!v.videoWidth) return;
      const k = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      dlg.classList.remove('shot'); void dlg.offsetWidth; dlg.classList.add('shot');
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
      const b = $('#camShot');
      b.disabled = true;
      const ok = blob && await uploadLeadPhoto(blob);
      b.disabled = false;
      camCountText();
      if (ok && ldFiles.length >= MAX_PHOTOS) dlg.close();
    };
    $('#camFlip').onclick = () => startLeadCamera(dlg.dataset.face === 'user' ? 'environment' : 'user');
  }
  const camCountText = () => { $('#camCount').textContent = ldFiles.length ? `${ldFiles.length} صورة` : ''; };
  camCountText();
  if (await startLeadCamera('environment')) dlg.showModal();
}
async function startLeadCamera(face) {
  const dlg = $('#dlgCam'), msg = $('#ldFileMsg');
  stopLeadCamera();
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: face }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  } catch (e) {
    msg.textContent = e?.name === 'NotAllowedError' ? 'المتصفح ما سمح بالكاميرا: اسمح للموقع يستخدم الكاميرا من إعدادات المتصفح وجرّب مرة ثانية'
      : e?.name === 'NotFoundError' ? 'ما فيه كاميرا في هالجهاز' : 'ما قدرنا نفتح الكاميرا';
    if (dlg.open) dlg.close();
    return false;
  }
  dlg.dataset.face = face;
  const v = $('#camVideo');
  v.srcObject = camStream;
  await v.play().catch(() => {});
  return true;
}
