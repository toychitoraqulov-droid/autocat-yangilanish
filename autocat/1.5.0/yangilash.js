'use strict';
// Masofadan yangilash.
// Panel ochilganda yangilash.json dagi manzildan latest.json o'qiladi:
//   { "version": "1.5.1", "notes": "nima tuzatildi", "base": "https://.../1.5.1/",
//     "files": [ { "path": "plan.js", "sha256": "..." }, ... ] }
// Yangi versiya bo'lsa, "Yangilash" tugmasi chiqadi. Bosilganda fayllar yuklanadi, har birining
// sha256 nazorat summasi tekshiriladi, eskilari _zaxira/<versiya>/ ga olinadi, keyin almashtiriladi.
// Biror fayl yuklanmasa yoki summasi mos kelmasa — hech narsa o'zgarmaydi.
const https = require('https'), http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

function localVersion(extDir) {
  try { return fs.readFileSync(path.join(extDir, 'VERSION'), 'utf8').trim() || '0.0.0'; } catch (e) { return '0.0.0'; }
}
function config(extDir) {
  try { return JSON.parse(fs.readFileSync(path.join(extDir, 'yangilash.json'), 'utf8')); } catch (e) { return {}; }
}
function cmpVer(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}
function get(url, hops) {
  hops = hops || 0;
  return new Promise((resolve, reject) => {
    const lib = url.indexOf('https:') === 0 ? https : http;
    // Premiere 2020 (Node 8): get(url, options, cb) yo'q — manzil options ichiga yoziladi
    const opt = Object.assign(require('url').parse(url), { headers: { 'User-Agent': 'AutoCat-Updater', 'Cache-Control': 'no-cache' } });
    const req = lib.get(opt, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 5) {
        res.resume(); return resolve(get(require('url').resolve(url, res.headers.location), hops + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('Server javobi ' + res.statusCode)); }
      const parts = []; res.on('data', d => parts.push(d)); res.on('end', () => resolve(Buffer.concat(parts))); res.on('error', reject);
    });
    req.setTimeout(20000, () => req.destroy(new Error('Internet javob bermadi')));
    req.on('error', reject);
  });
}
function mkdirp(d) { if (fs.existsSync(d)) return; mkdirp(path.dirname(d)); fs.mkdirSync(d); }   // Premiere 2020 (Node 8) uchun
function safeRel(p) {
  const n = path.normalize(String(p)).replace(/^[\\/]+/, '');
  if (!n || n.indexOf('..') >= 0 || path.isAbsolute(n) || /[:*?"<>|]/.test(n)) throw new Error('Noto\'g\'ri fayl yo\'li: ' + p);
  if (/^(engine[\\/]ffmpeg\.exe|CSXS[\\/])/i.test(n)) throw new Error('Bu faylni yangilash mumkin emas: ' + p);
  return n;
}

async function check(extDir) {
  const cfg = config(extDir);
  if (!cfg.manifest || /OWNER|REPO/.test(cfg.manifest)) return null;      // manzil hali sozlanmagan
  const j = JSON.parse((await get(cfg.manifest + (cfg.manifest.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now())).toString('utf8'));
  if (!j || !j.version || !Array.isArray(j.files)) throw new Error('latest.json noto\'g\'ri');
  return cmpVer(j.version, localVersion(extDir)) > 0 ? j : null;
}

async function apply(extDir, j, onProgress) {
  const base = j.base || '';
  const got = [];
  for (let k = 0; k < j.files.length; k++) {
    const f = j.files[k], rel = safeRel(f.path);
    const buf = await get(f.url || (base + f.path.split(/[\\/]/).map(encodeURIComponent).join('/')));
    const h = crypto.createHash('sha256').update(buf).digest('hex');
    if (!f.sha256 || h.toLowerCase() !== String(f.sha256).toLowerCase()) throw new Error('Fayl buzilgan (' + f.path + ')');
    got.push({ rel, buf });
    if (onProgress) onProgress((k + 1) / (j.files.length + 1));
  }
  // eskilarini zaxiraga olamiz
  const bak = path.join(extDir, '_zaxira', localVersion(extDir));
  for (const g of got) {
    const dst = path.join(extDir, g.rel);
    if (fs.existsSync(dst)) { mkdirp(path.dirname(path.join(bak, g.rel))); fs.writeFileSync(path.join(bak, g.rel), fs.readFileSync(dst)); }
  }
  // avval .yangi nomida yozamiz, hammasi yozilgach almashtiramiz
  for (const g of got) { const dst = path.join(extDir, g.rel); mkdirp(path.dirname(dst)); fs.writeFileSync(dst + '.yangi', g.buf); }
  for (const g of got) { const dst = path.join(extDir, g.rel); try { fs.unlinkSync(dst); } catch (e) {} fs.renameSync(dst + '.yangi', dst); }
  fs.writeFileSync(path.join(extDir, 'VERSION'), String(j.version));
  if (onProgress) onProgress(1);
  return true;
}

module.exports = { check, apply, localVersion, cmpVer };
