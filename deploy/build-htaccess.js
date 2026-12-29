'use strict';
// يبني .htaccess لموقع من القالب deploy/security.htaccess:
// يدوّر على السكربتات المكتوبة داخل صفحات HTML في المجلد (بدون src) ويحط بصمتها (sha256) في CSP،
// عشان تشتغل حتى لما تتفعّل الحماية، وأي تعديل عليها تتحدث بصمته لحاله وقت النشر.
// الاستخدام: node deploy/build-htaccess.js <ملف الإخراج> <مجلد> [مجلدات ثانية تنرفع تحته]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const [out, ...dirs] = process.argv.slice(2);
if (!out || !dirs.length) { console.error('usage: build-htaccess.js <out file> <site dir>...'); process.exit(1); }

function htmlFiles(d) {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) return htmlFiles(p);
    return /\.html?$/i.test(e.name) ? [p] : [];
  });
}

const hashes = new Set();
for (const f of dirs.flatMap(htmlFiles)) {
  const html = fs.readFileSync(f, 'utf8');
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (!m[1].trim()) continue;
    hashes.add(`'sha256-${crypto.createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
  }
}

const tpl = fs.readFileSync(path.join(__dirname, 'security.htaccess'), 'utf8');
fs.writeFileSync(out, tpl.replaceAll('__INLINE_SCRIPTS__', [...hashes].sort().join(' ')).replace(/ +;/g, ';'));
console.log(`${out}: ${hashes.size} inline script hash(es)`);
