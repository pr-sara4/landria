'use strict';
/* ============ العمل بدون نت: صندوق صادر على الجهاز ============
   المنشأة اللي تنرسل والنت مقطوع (وصورها) تنحفظ في IndexedDB على جهاز الباحث،
   وتنرسل لحالها أول ما يرجع النت (أو كل دقيقة، أو من زر «أرسلوا الحين») */
const OBX = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('landria-outbox', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('leads', { keyPath: 'key', autoIncrement: true }); r.result.createObjectStore('photos'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => { dbp = null; rej(r.error); };
  }));
  const run = async (store, mode, fn) => {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req?.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  };
  return {
    putPhoto: (path, blob) => run('photos', 'readwrite', s => s.put(blob, path)),
    getPhoto: path => run('photos', 'readonly', s => s.get(path)),
    delPhoto: path => run('photos', 'readwrite', s => s.delete(path)),
    addLead: job => run('leads', 'readwrite', s => s.add(job)),
    putLead: job => run('leads', 'readwrite', s => s.put(job)),
    delLead: key => run('leads', 'readwrite', s => s.delete(key)),
    leads: async () => { try { return (await run('leads', 'readonly', s => s.getAll())).filter(x => x.user === me?.id); } catch { return []; } },
  };
})();

// خطأ بسبب النت (مو بسبب البيانات)
const isNetErr = e => !navigator.onLine || /failed to fetch|networkerror|load failed|network request failed|offline/i.test(String(e?.message || e || ''));

// يرفع الصور اللي انحفظت على الجهاز بدون نت
async function uploadPending(files) {
  for (const x of files || []) {
    if (!x.pending) continue;
    const blob = await OBX.getPhoto(x.path).catch(() => null);
    if (blob) {
      const { error } = await db.storage.from('lead-files').upload(x.path, blob, { contentType: 'image/jpeg' }).catch(e => ({ error: e }));
      if (error && !/already exists|duplicate/i.test(String(error.message))) throw error;
      await OBX.delPhoto(x.path).catch(() => {});
    }
    delete x.pending;
  }
}

// حفظ المنشأة في النظام (من الصفحة الحين، أو من صندوق الصادر بعدين)
async function saveLead(job) {
  const { row } = job;
  await uploadPending(row.details?.files);
  if (job.editId) {
    const { error } = await db.from('field_leads').update(row).eq('id', job.editId);
    if (error) throw error;
  } else {
    const { data, error } = await db.from('field_leads').insert({ ...row, created_by: me.id }).select('id').single();
    if (error) throw error;
    job.editId = data.id;   // لو انقطع النت بعدها: المرة الجاية تعديل، مو منشأة مكررة
  }
  const id = job.editId;
  if (job.event?.kind === 'visit') await db.from('lead_events').insert({ lead_id: id, by_user: me.id, kind: 'visit', note: job.event.note, status_after: row.status });
  else if (job.event?.kind === 'status') await rpc(db, 'lead_log', { p_lead: id, p_kind: 'status', p_note: null, p_status: row.status, p_followup: null });
  job.event = null;
  if (job.removed?.length) { db.storage.from('lead-files').remove(job.removed); job.removed = []; }
  return id;
}

// يرسل اللي في صندوق الصادر
let obxBusy = false;
async function flushOutbox() {
  if (obxBusy || !me || !navigator.onLine) return;
  obxBusy = true;
  let sent = 0;
  try {
    for (const job of (await OBX.leads()).filter(x => !x.error)) {
      try {
        await saveLead(job);
        await OBX.delLead(job.key);
        sent++;
      } catch (ex) {
        if (isNetErr(ex)) { await OBX.putLead(job).catch(() => {}); break; }
        // مشكلة في البيانات (مثلًا السجل مسجّل قبل): تبقى على الجهاز ويعدّلها الباحث
        job.error = /field_leads_cr_unique|duplicate key/i.test(String(ex?.message)) ? 'السجل التجاري هذا مسجّل قبل' : errText(ex);
        await OBX.putLead(job).catch(() => {});
      }
    }
  } finally { obxBusy = false; }
  if (sent) toast(`انرسلت ${fmtNum(sent)} ${sent === 1 ? 'منشأة كانت محفوظة' : 'منشآت كانت محفوظة'} على جهازكم ✓`);
  const pg = Pages.leads;
  if (pg?.el?.isConnected && location.hash.startsWith('#leads')) { if (sent) pg.refresh().catch(() => {}); else pg.drawOutbox(); }
}
window.addEventListener('online', () => flushOutbox());
setInterval(() => flushOutbox(), 60000);
