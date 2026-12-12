'use strict';
// "Muammo bor" hisoboti: oxirgi ishga tushirishning to'liq ma'lumoti matn faylga yoziladi (Ish stolida).
// Foydalanuvchi shu faylni Telegram orqali yuboradi. Videolar yuborilmaydi — faqat fayl nomlari va tahlil natijasi.
const fs = require('fs'), path = require('path'), os = require('os');

const WHY = [[1, 'yorug\'lik'], [2, 'yer/tekis'], [4, 'qiyshiq'], [8, 'shift/yer/burilib ketgan'], [16, 'qaltirash'], [32, 'tez burilish'], [64, 'keskin qimirlash'], [128, 'to\'siq/orqa']];
function tc(s) { s = Math.max(0, s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = (s % 60).toFixed(1); return (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + x.padStart(4, '0'); }

// Har kamera uchun vaqt chizig'i: 1 belgi = 1 soniya.  . toza   ~ silliq harakat (kran)   x harakat xatosi   o boshqa xato   (bo'sh) klip yo'q
function strip(cam, rs, re) {
  let s = '';
  for (let t = rs; t < re; t += 1) {
    const i0 = Math.floor(t / cam.step), i1 = Math.floor((t + 1) / cam.step);
    let cov = false; for (const c of cam.clips) if (c.s <= t + 0.5 && c.e > t + 0.5) cov = true;
    if (!cov) { s += ' '; continue; }
    let ch = '.';
    for (let i = i0; i < i1; i++) {
      const w = cam.why ? cam.why[i] : 0;
      if (cam.bad && cam.bad[i]) { ch = (w & (16 | 32 | 64 | 128)) ? 'x' : 'o'; break; }
      if (cam.smooth && cam.smooth[i]) ch = '~';
    }
    s += ch;
  }
  return s;
}

function write(extDir, ver, run, modeLog, status) {
  const L = [];
  L.push('DUSALOV PRO AUTO CAT — muammo hisoboti');
  L.push('Versiya: ' + ver + '   Sana: ' + new Date().toLocaleString());
  L.push('Kompyuter: ' + os.type() + ' ' + os.release() + ', ' + os.cpus().length + ' yadro, ' + Math.round(os.totalmem() / 1073741824) + ' GB RAM');
  L.push('Panel papkasi: ' + extDir);
  L.push('Oxirgi holat: ' + String(status || '').replace(/\n/g, ' | '));
  if (modeLog && Object.keys(modeLog).length) L.push('Video karta xabarlari: ' + JSON.stringify(modeLog));
  if (!run) { L.push('', 'Hali birorta ham ishga tushirilmagan.'); }
  else {
    L.push('', '== Sozlamalar ==');
    L.push('Sequence: ' + run.seq + '   Treklar: ' + run.idx.map(i => 'V' + (+i + 1)).join(', ') + '   Oraliq: ' + tc(run.rs) + ' – ' + tc(run.re));
    L.push('Kesish: ' + run.popts.minL + '–' + run.popts.maxL + ' s   Asosiy: V' + (run.popts.mainIdx + 1) + '   Variant: ' + run.popts.seed + '   Sezgirlik: ' + run.sens + '   Tahlil: ' + (run.useAn ? (run.full ? 'to\'liq' : 'tezkor') : 'o\'chiq') + '   Usul: ' + (run.mode || '-'));
    L.push('', '== Kliplar ==');
    (run.clips || []).forEach(c => L.push('V' + (c.ti + 1) + '  ' + tc(c.s) + ' – ' + tc(c.e) + '  in=' + c.inP.toFixed(2) + '  ' + path.basename(c.file || '?')));
    if (run.cams && run.cams[0] && run.cams[0].step) {
      L.push('', '== Kamera holati (1 belgi = 1 s;  . toza  ~ silliq harakat  x qaltirash/qimirlash/to\'siq  o boshqa xato) ==');
      run.cams.forEach(cm => {
        const st = strip(cm, run.rs, run.re);
        for (let k = 0; k < st.length; k += 120) L.push('V' + (cm.idx + 1) + ' ' + tc(run.rs + k).padStart(9) + ' |' + st.slice(k, k + 120));
        const cnt = {}; let nb = 0, ns = 0, n = 0;
        if (cm.why) for (let i = Math.floor(run.rs / cm.step); i < Math.floor(run.re / cm.step); i++) { n++; if (cm.bad[i]) nb++; if (cm.smooth[i]) ns++; WHY.forEach(w => { if (cm.why[i] & w[0]) cnt[w[1]] = (cnt[w[1]] || 0) + 1; }); }
        if (n) L.push('V' + (cm.idx + 1) + ' jami: yomon ' + Math.round(nb / n * 100) + '%, silliq harakat ' + Math.round(ns / n * 100) + '%;  sabablar: ' + (Object.keys(cnt).map(k => k + ' ' + Math.round(cnt[k] * cm.step) + 's').join(', ') || 'yo\'q'));
      });
    }
    if (run.segs) {
      L.push('', '== Kesish rejasi (' + run.segs.length + ' bo\'lak, hamma yomon: ' + (run.segs.badUsed || 0) + ', qisqa kadr: ' + (run.segs.shortUsed || 0) + ') ==');
      run.segs.forEach(g => L.push(tc(g.s) + ' – ' + tc(g.e) + '  V' + (run.cams[g.cam].idx + 1) + (g.bad ? '  (hamma kamera yomon edi)' : '')));
    }
    L.push('', '== Natija ==', String(run.result || ''));
  }
  const d = new Date(), stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '_' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0');
  let dir = path.join(os.homedir(), 'Desktop'); if (!fs.existsSync(dir)) dir = os.homedir();
  const file = path.join(dir, 'AUTO_CAT_hisobot_' + stamp + '.txt');
  fs.writeFileSync(file, '﻿' + L.join('\r\n'), 'utf8');
  return file;
}
function reveal(file) {
  try { require('child_process').spawn('explorer.exe', ['/select,', file], { detached: true, windowsHide: false }); } catch (e) {}
}
module.exports = { write, reveal, strip };
