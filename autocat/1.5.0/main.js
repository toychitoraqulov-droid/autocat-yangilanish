(function () {
  var fs = require('fs'), path = require('path');
  var $ = function (id) { return document.getElementById(id); };
  var extDir = path.dirname(decodeURI(location.pathname).replace(/^\/([A-Za-z]:)/, '$1'));
  var busy = false, paused = false, stopped = false, analysisCache = Object.create(null), active = [], phase = '', T = { acc: 0, t0: 0, frac: 0, mode: '' };
  function evalJs(script) { return new Promise(function (res) { window.__adobe_cep__.evalScript(script, function (r) { res(String(r)); }); }); }
  function setStatus(t, err) { var s = $('status'); s.textContent = t; s.className = err ? 'err' : ''; }
  function setBar(f) { $('pfill').style.width = Math.round(Math.max(0, Math.min(1, f)) * 100) + '%'; }
  function coreDir() {
    try { var t = fs.readFileSync(path.join(extDir, 'core_dir.txt'), 'utf8').trim(); if (t && fs.existsSync(path.join(t, 'ffmpeg.js'))) return t; } catch (e) {}
    try { var d = path.join(extDir, 'engine'); if (fs.existsSync(path.join(d, 'ffmpeg.js'))) return d; } catch (e) {}
    return null;
  }
  $('coreShow').textContent = coreDir() || 'topilmadi — kadr tahlili ishlamaydi';

  var lastSig = '';
  var forceChk = false;
  function refresh(force) {
    if (busy) return;
    evalJs('ac_tracks()').then(function (r) {
      var lines = r.split('\n'), head = lines[0].split('|');
      if (head[0] !== 'OK') { $('seq').textContent = r.replace(/^ERR:/, '') || 'Sequence yo\'q'; return; }
      $('seq').textContent = head[1];
      var sig = lines.join('~');
      if (!force && sig === lastSig) return;
      lastSig = sig;
      var prevChecked = {}, boxes = $('tracks').querySelectorAll('input');
      for (var b = 0; b < boxes.length; b++) prevChecked[boxes[b].value] = boxes[b].checked;
      var firstBuild = !$('tracks').querySelector('input'), prevMain = $('main').value, html = '', opts = '<option value="-1">— yo\'q —</option>';
      var onlySel = $('sel').checked;
      for (var i = 1; i < lines.length; i++) {
        var p = lines[i].split('|'); if (p.length < 2) continue;
        var tot = parseInt(p[1], 10) || 0, sc = parseInt(p[3], 10) || 0, n = onlySel ? sc : tot;
        if (!tot) continue;
        var chk = onlySel ? n > 0 : ((p[0] in prevChecked && !forceChk) ? prevChecked[p[0]] : true);
        html += '<label' + (n ? '' : ' style="opacity:.45"') + '><input type="checkbox" value="' + p[0] + '"' + (chk ? ' checked' : '') + '> V' + (parseInt(p[0], 10) + 1) + ' — ' + n + ' ta ' + (onlySel ? 'belgilangan kadr' : 'kadr') + (p[0] === '0' ? ' (asosiy, tegilmaydi)' : '') + ' <span class="fn">' + (p[2] || '').replace(/</g, '&lt;') + '</span></label>';
        if (n) opts += '<option value="' + p[0] + '">V' + (parseInt(p[0], 10) + 1) + '</option>';
      }
      var nC = 0, nK = 0; for (var q2 = 1; q2 < lines.length; q2++) { var pp = lines[q2].split('|'); if (pp.length < 2) continue; var tt2 = parseInt(pp[1], 10) || 0, ss2 = parseInt(pp[3], 10) || 0, nn2 = onlySel ? ss2 : tt2; if (nn2) { nC++; nK += nn2; } }
      $('nCam').textContent = nC; $('nClip').textContent = nK; $('nClipL').textContent = onlySel ? 'klip belgilangan' : 'klip';
      $('tracks').innerHTML = html || '<span class="fn">Klipli video trek yo\'q</span>';
      $('main').innerHTML = opts; $('main').value = (firstBuild || !$('main').querySelector('option[value="' + prevMain + '"]')) ? '0' : prevMain;
    });
  }
  refresh(true); setInterval(refresh, 4000); setTimeout(function () { ui(); }, 0);
  $('reload').onclick = function () { forceChk = true; refresh(true); forceChk = false; };
  $('sel').onchange = function () { forceChk = true; refresh(true); setTimeout(function () { forceChk = false; }, 600); };

  function fmt(sec) { sec = Math.max(0, Math.round(sec)); var m = Math.floor(sec / 60), h = Math.floor(m / 60); m %= 60; sec %= 60; return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (sec < 10 ? '0' : '') + sec; }
  var AR_LOG = function () { try { return require(path.join(extDir, 'analyze-range.js')).getModeLog(); } catch (e) { return null; } };
  var MODE_NAME = { cuda: 'Video karta (NVIDIA NVDEC)', d3d11: 'Video karta (D3D11)', cpu: 'Protsessor (video karta ishlamadi)' };
  function activeSec() { return T.acc + (T.t0 && !paused ? (Date.now() - T.t0) / 1000 : 0); }
  function fmtLeft(sec) { sec = Math.round(sec); if (sec < 60) return sec + ' s'; var m = Math.round(sec / 60); return m < 60 ? m + ' daq' : Math.floor(m / 60) + ' soat ' + (m % 60) + ' daq'; }
  function tick() {
    if (!busy || phase !== 'an') return;
    var el = activeSec(), f, pct, eta = null;
    f = T.fA || 0; pct = f;
    var spd = el > 2 ? (T.doneA || 0) / el : 0; T.speed = spd;
    if (f > 0.01 && el > 1) eta = el * (1 - f) / f;
    setBar(pct);
    $('sPct').textContent = Math.round(pct * 100) + '%'; $('sEl').textContent = fmt(el);
    $('sLeft').textContent = eta == null ? '…' : fmtLeft(eta); $('sTot').textContent = eta == null ? '…' : fmtLeft(el + eta); $('sSp').textContent = T.speed ? T.speed.toFixed(1) + '×' : '…';
    var why = '';
    if (T.mode === 'cpu' && AR_LOG) { var lg = AR_LOG(); why = ' — ' + (lg.cuda ? 'NVIDIA: ' + lg.cuda.slice(-70) : (lg.d3d11 ? 'D3D11: ' + lg.d3d11.slice(-70) : '')); }
    $('gpu').textContent = (paused ? '⏸ Pauza — davom etish uchun ▶ ni bosing' : 'Tahlil · ' + (MODE_NAME[T.mode] || 'aniqlanmoqda…') + why);
  }
  setInterval(tick, 500);
  function ui() {
    $('go').disabled = busy && !paused; $('pause').disabled = !(busy && !paused && phase === 'an'); $('stop').disabled = !(busy && phase === 'an');
    $('go').querySelector('span').textContent = (busy && paused) ? 'Davom' : 'Boshlash';
  }
  function finish(msg, err) {
    busy = false; paused = false; active = []; phase = ''; $('gpu').textContent = 'Tayyor';
    ui(); setStatus(msg, err); refresh(true);
  }
  $('pause').onclick = function () { if (!busy || paused) return; paused = true; T.acc = activeSec(); T.t0 = 0; active.forEach(function (a) { a.pause(); }); ui(); tick(); };
  function resume() { paused = false; T.t0 = Date.now(); active.forEach(function (a) { a.resume(); }); ui(); }
  $('stop').onclick = function () {
    if (!busy) return;
    stopped = true; setStatus('To\'xtatilmoqda… Timeline o\'zgarmaydi.');
    active.forEach(function (a) { a.cancel(); });
  };

  $('go').onclick = async function () {
    if (busy && paused) { resume(); return; }
    if (busy) return;
    var idx = [], boxes = $('tracks').querySelectorAll('input');
    for (var i = 0; i < boxes.length; i++) if (boxes[i].checked) idx.push(boxes[i].value);
    if (idx.length < 2) { setStatus('Kamida 2 ta kamera trekini belgilang.', true); return; }
    busy = true; paused = false; stopped = false; phase = 'init'; T = { acc: 0, t0: 0, frac: 0, mode: '', speed: 0 }; ui(); setBar(0.02);
    try {
      var minL = parseFloat($('min').value) || 5, maxL = parseFloat($('max').value) || 8; if (maxL < minL) maxL = minL;
      var info = await evalJs('ac_info(' + JSON.stringify(idx.join(',')) + ',' + JSON.stringify($('sel').checked ? '1' : '0') + ')');
      if (info.indexOf('OK') !== 0) return finish(info.replace(/^ERR:/, ''), true);
      var L = info.split('\n'), h = L[0].split('|'), rs = parseFloat(h[1]), re = parseFloat(h[2]);
      // v1.5: har 0.5 soniya baholanadi — kesim yomon joydan oldin aniq tushadi.
      var STEP = 0.5, nT = Math.ceil(re / STEP) + 2, camMap = {}, clips = [];
      for (i = 1; i < L.length; i++) {
        var f = L[i].split('\t'); if (f.length < 5) continue;
        var c = { ti: parseInt(f[0], 10), s: parseFloat(f[1]), e: parseFloat(f[2]), inP: parseFloat(f[3]), file: f[4] };
        if (c.e <= rs || c.s >= re) continue;
        clips.push(c);
        if (!camMap[c.ti]) camMap[c.ti] = { idx: c.ti, clips: [], step: STEP };
        camMap[c.ti].clips.push({ s: Math.max(c.s, rs), e: Math.min(c.e, re) });
      }
      var cams = []; for (var k in camMap) cams.push(camMap[k]);
      if (cams.length < 2) return finish('Tanlangan oraliqda kamida 2 ta kamera klipi bo\'lishi kerak.', true);

      var useAn = $('an').checked, core = coreDir();
      if (useAn && !core) { useAn = false; setStatus('Kadr tahlili moduli topilmadi — tahlilsiz davom etiladi.'); }
      var planner = require(path.join(extDir, 'plan.js')).plan, popts = { minL: minL, maxL: maxL, mainIdx: parseInt($('main').value, 10), mainPct: 40, seed: parseInt($('seed').value, 10) || 1 };
      var sens = $('sens') ? $('sens').value : 'normal', fullAn = !$('amode') || $('amode').value !== 'tez';
      var AR = null, segs = [];
      lastRun = { t: new Date().toISOString(), seq: $('seq').textContent, idx: idx.slice(), rs: rs, re: re, popts: popts, sens: sens, full: fullAn, useAn: useAn, clips: clips, cams: cams, segs: null, result: '' };
      if (useAn) {
        AR = require(path.join(extDir, 'analyze-range.js'));
        cams.forEach(function (cm) { cm.bad = new Uint8Array(nT); cm.rank = new Float32Array(nT); cm.smooth = new Uint8Array(nT); cm.why = new Uint8Array(nT); cm.src = []; });
        clips.forEach(function (c) { camMap[c.ti].src.push(c); });
        var driveOf = function (f) { var mm = /^([A-Za-z]:|\\\\[^\\]+\\[^\\]+)/.exec(f); return mm ? mm[1].toUpperCase() : 'X'; };
        // Bir xil diskdan bir vaqtda kam oqim o'qiladi — disk "uzilib-uzilib" ishlamasin, ketma-ket o'qilsin.
        var runPool = function (jobs, perDrive, run) {
          return new Promise(function (resolve) {
            var running = 0, perD = {}, err = null, fin = false;
            function pump() {
              if (fin) return;
              if (!err && !stopped) {
                while (running < 3) {
                  var jb = null; for (var q = 0; q < jobs.length; q++) if (!jobs[q].taken && (perD[jobs[q].drive] || 0) < perDrive) { jb = jobs[q]; break; }
                  if (!jb) break;
                  jb.taken = true; running++; perD[jb.drive] = (perD[jb.drive] || 0) + 1;
                  (function (jb) { run(jb).then(null, function (e) { if (!err) { err = e; active.forEach(function (x) { x.cancel(); }); } }).then(function () { running--; perD[jb.drive]--; pump(); }); })(jb);
                }
              }
              if (running === 0 && (err || stopped || jobs.every(function (j) { return j.taken; }))) { fin = true; resolve(err); }
            }
            pump();
          });
        };
        var track = function (a) { if (paused) a.pause(); active.push(a); return a; };
        var untrack = function (a) { active = active.filter(function (x) { return x !== a; }); };
        T.span = Math.max(1, re - rs);

        // ===== 1-bosqich: tezkor tahlil (faqat kalit kadrlar — yorug'lik, qiyshiq, yer, yuz) =====
        var jobsA = [], totA = 0, doneA = 0, progA = {};
        var mergeA = function (cm, cs, r) {
          if (r.bursts) {      // siyrak tahlil: har burst o'z 6 soniyalik oynasini ifodalaydi
            r.bursts.forEach(function (b) {
              for (var tt = Math.floor((cs + b.t) / STEP); tt < Math.floor((cs + b.t + r.P) / STEP); tt++) { if (tt < 0 || tt >= nT) continue; cm.bad[tt] = b.bad ? 1 : cm.bad[tt]; cm.rank[tt] = b.rank; }
            });
            return;
          }
          for (var j = 0; j < r.q.length; j++) {
            var ti = Math.floor((cs + j * r.step) / STEP + 1e-6); if (ti < 0 || ti >= nT) continue;
            cm.bad[ti] = r.bad[j] ? 1 : cm.bad[ti]; cm.rank[ti] = r.rank[j];
            if (r.smooth) cm.smooth[ti] = r.smooth[j];
            if (r.why) cm.why[ti] |= r.why[j];
          }
        };
        clips.forEach(function (cl, ci) {
          var cs = Math.max(cl.s, rs), ce = Math.min(cl.e, re), dur = ce - cs; if (dur <= 0.5 || !cl.file) return;
          totA += dur;
          var key = [fullAn ? 'F' : 'S', sens, cl.file, cl.inP + (cs - cl.s), dur].join('|'), cached = analysisCache[key];
          if (cached) { mergeA(camMap[cl.ti], cs, cached); doneA += dur; return; }
          jobsA.push({ cl: cl, cs: cs, dur: dur, key: key, id: ci, drive: driveOf(cl.file) });
        });
        phase = 'an'; T.sub = 'A'; T.t0 = Date.now(); T.doneA = doneA; T.fA = totA ? doneA / totA : 1; ui();
        setStatus('Tahlil: ' + jobsA.length + ' ta klip' + (doneA ? ' (' + (clips.length - jobsA.length) + ' tasi tayyor)' : '') + '. Pauza/Stop istalgan payt ishlaydi; timeline o\'zgarmaydi.');
        var updA = function () { var s2 = doneA; for (var k2 in progA) s2 += progA[k2]; T.doneA = s2; T.fA = totA ? Math.min(1, s2 / totA) : 1; };
        var errA = await runPool(jobsA, 1, async function (jb) {
          var src = jb.cl.inP + (jb.cs - jb.cl.s), onP = function (fr, md) { progA[jb.id] = fr * jb.dur; if (md) T.mode = md; updA(); };
          // v1.5: odatiy holatda video TO'LIQ o'qiladi (harakat hech qayerda o'tib ketmaydi). "Tezkor" tanlansa — eski siyrak usul.
          var a = track(fullAn ? AR.analyzeFull(core, jb.cl.file, src, jb.dur, sens, onP) : AR.analyzeBursts(core, jb.cl.file, src, jb.dur, sens, onP));
          try { var r = await a.promise; T.mode = r.mode; analysisCache[jb.key] = r; mergeA(camMap[jb.cl.ti], jb.cs, r); delete progA[jb.id]; doneA += jb.dur; updA(); }
          catch (e) {
            if (/Bekor qilindi/.test(e && e.message || e) || stopped) throw e;
            // tanlangan usul ishlamasa — eski ketma-ket usulga o'tamiz
            untrack(a); setStatus('Tahlil usuli ishlamadi (' + String(e && e.message || e).slice(0, 80) + ') — oddiy usulga o\'tildi.');
            a = track(AR.analyzeRange(core, jb.cl.file, src, jb.dur, sens, function (fr) { progA[jb.id] = fr * jb.dur; updA(); }, { fast: true }));
            var r2 = await a.promise; T.mode = r2.mode; analysisCache[jb.key] = r2; mergeA(camMap[jb.cl.ti], jb.cs, r2); delete progA[jb.id]; doneA += jb.dur; updA();
          }
          finally { untrack(a); }
        });
        if (errA) throw errA;
        if (stopped) throw new Error('Bekor qilindi');
        T.fA = 1;

        phase = 'plan'; ui();
      }
      setBar(0.95); setStatus('Kesish rejasi tuzilmoqda…');
      segs = planner(cams, rs, re, popts);
      lastRun.segs = segs; lastRun.modeLog = AR_LOG(); lastRun.mode = T.mode;
      if (!segs.length) return finish('Kesish rejasi bo\'sh chiqdi (kameralar vaqt bo\'yicha kesishmayapti).', true);
      var enc = segs.map(function (g) { return g.s.toFixed(3) + ',' + g.e.toFixed(3) + ',' + cams[g.cam].idx; }).join(';');
      phase = 'apply'; ui(); $('gpu').textContent = 'Premiere\'da kesilmoqda…'; setStatus('Premiere\'da kesilmoqda… ' + segs.length + ' ta kesim. Premiere biroz qotib turishi mumkin, kuting.');
      await new Promise(function (r) { setTimeout(r, 150); });
      var res = await evalJs('ac_apply(' + JSON.stringify(idx.join(',') + '|' + enc + '|' + ($('sel').checked ? '1' : '0')) + ')');
      var a2 = res.split('|');
      if (a2[0] !== 'OK') return finish(res.replace(/^ERR:/, '') || 'Javob yo\'q (EvalScript xatosi).', true);
      setBar(1);
      $('seed').value = (parseInt($('seed').value, 10) || 1) + 1;
      lastRun.result = res;
      finish('TAYYOR ✓ ' + a2[1] + ' ta kesim, ' + a2[3] + ' ta ortiqcha video bo\'lak olib tashlandi.' + (segs.shortUsed ? '\n⚠ ' + segs.shortUsed + ' joyda hamma kamera yomon kadrga yaqin edi, qisqaroq kadr qo\'yildi.' : '') + (segs.badUsed ? '\n⚠ ' + segs.badUsed + ' joyda hamma kamera yomon edi, eng yaxshisi qo\'yildi.' : '') + '\nOvoz treklari o\'zgarmagan: ' + a2[4] + (a2[4] === 'ha' ? '' : '  ⚠ Ctrl+Z bilan qaytaring.') + '\nQayta urinish: Ctrl+Z (bir necha marta), Variant o\'zgartirib yana bosing.');
    } catch (e) {
      if (lastRun) lastRun.result = 'XATO: ' + (e && (e.stack || e.message) || e);
      if (/Bekor qilindi/.test(e && e.message || e)) finish('Jarayon to\'xtatildi. Timeline o\'zgarmadi.', false);
      else finish('Xato: ' + (e && e.message || e), true);
    }
  };

  // ===== v1.5: versiya, masofadan yangilash, muammo hisoboti =====
  var lastRun = null, UPD = null;
  try { UPD = require(path.join(extDir, 'yangilash.js')); } catch (e) { UPD = null; }
  var myVer = UPD ? UPD.localVersion(extDir) : '1.5.0';
  try { document.querySelector('.ver').textContent = 'versiya ' + myVer; } catch (e) {}
  var updInfo = null;
  function checkUpdate(manual) {
    if (!UPD) return;
    if (manual) { $('updTxt').textContent = 'Tekshirilmoqda…'; $('upd').style.display = ''; $('updBtn').style.display = 'none'; }
    UPD.check(extDir).then(function (j) {
      updInfo = j;
      if (j) {
        $('upd').style.display = ''; $('updBtn').style.display = ''; $('updBtn').disabled = false;
        $('updTxt').innerHTML = '<b>Yangi versiya ' + j.version + '</b>' + (j.notes ? '<br>' + String(j.notes).replace(/</g, '&lt;') : '');
      } else if (manual) { $('updTxt').textContent = 'Sizda eng oxirgi versiya (' + myVer + ').'; setTimeout(function () { $('upd').style.display = 'none'; }, 3500); }
    }, function (e) {
      if (manual) { $('updTxt').textContent = 'Tekshirib bo\'lmadi: ' + String(e && e.message || e).slice(0, 120); }
    });
  }
  if ($('updBtn')) $('updBtn').onclick = function () {
    if (!updInfo || busy) return;
    $('updBtn').disabled = true; $('updTxt').textContent = 'Yuklanmoqda…';
    UPD.apply(extDir, updInfo, function (f) { $('updTxt').textContent = 'Yuklanmoqda… ' + Math.round(f * 100) + '%'; }).then(function () {
      $('updTxt').textContent = 'Yangilandi ✓ Panel qayta ochilmoqda…';
      setTimeout(function () { location.reload(); }, 1200);
    }, function (e) {
      $('updBtn').disabled = false; $('updTxt').textContent = 'Yangilab bo\'lmadi: ' + String(e && e.message || e).slice(0, 160) + '. Eski versiya o\'z joyida qoldi.';
    });
  };
  if ($('verChk')) $('verChk').onclick = function () { checkUpdate(true); };
  setTimeout(function () { checkUpdate(false); }, 2500);
  setInterval(function () { if (!busy) checkUpdate(false); }, 6 * 3600 * 1000);

  if ($('report')) $('report').onclick = function () {
    try {
      var HS = require(path.join(extDir, 'hisobot.js'));
      var file = HS.write(extDir, myVer, lastRun, AR_LOG(), $('status').textContent);
      setStatus('Hisobot tayyor: ' + file + '\nShu faylni Telegram orqali @tproduction ga yuboring.');
      HS.reveal(file);
      try { window.cep.util.openURLInDefaultBrowser('https://t.me/tproduction'); } catch (e) {}
    } catch (e) { setStatus('Hisobot yozilmadi: ' + (e && e.message || e), true); }
  };
})();
