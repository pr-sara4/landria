'use strict';
// يدمج هيدرات الحماية في .htaccess موجود على السيرفر بدون ما يضيّع باقي محتواه
// (تحويلات أو إعدادات حطّتها الاستضافة): يشيل بلوكنا من النشر اللي قبل وسطور Header القديمة
// (عشان ما يطلع الهيدر مرتين بقيم مختلفة)، ويحط بلوكنا الجديد في الآخر.
// الاستخدام: node deploy/merge-htaccess.js <الملف الحالي أو ""> <بلوكنا> <ملف الإخراج>
const fs = require('fs');

const [current, block, out] = process.argv.slice(2);
if (!block || !out) { console.error('usage: merge-htaccess.js <current|""> <block> <out>'); process.exit(1); }

const BEGIN = '# BEGIN Lundria security';
const END = '# END Lundria security';

let old = current && fs.existsSync(current) ? fs.readFileSync(current, 'utf8').replace(/\r\n/g, '\n') : '';
old = old.replace(new RegExp(`${BEGIN}[\\s\\S]*?${END}\\n?`, 'g'), '');
const removed = [];
const kept = old.split('\n').filter(line => {
  if (/^\s*Header\s/i.test(line)) { removed.push(line.trim()); return false; }
  return true;
}).join('\n').replace(/\n{3,}/g, '\n\n').trim();

const ours = `${BEGIN}\n${fs.readFileSync(block, 'utf8').trim()}\n${END}\n`;
fs.writeFileSync(out, (kept ? kept + '\n\n' : '') + ours);
console.log(`${out}: kept ${kept ? kept.split('\n').length : 0} line(s), removed ${removed.length} old Header line(s)`);
removed.forEach(l => console.log('  - ' + l.slice(0, 120)));
