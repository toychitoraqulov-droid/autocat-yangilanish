'use strict';
// Kamera klipining ishlatilgan oralig'ini tahlil qiladi (MultiKam core modullari asosida).
// Natija: { step, q, rank, bad } — manba vaqti: srcStart + k*step
const { spawn } = require('child_process');
const path = require('path');
const FPS = 2, FPSM = 6, SUB = FPSM / FPS, STEP = 1 / FPS, W = 96, H = 54, FS = W * H, FW = 288, FH = 162, FFS = FW * FH;
const FAST_AFTER = 5400;   // juda uzun (1.5 soat+) klipda faqat kalit kadrlar o'qiladi (silkinish o'lchanmaydi)
const SHAKE_T = { low: 2.4, normal: 1.6, high: 1.1 };   // qattiq: dirillagan / qaltiragan kadr umuman qo'yilmaydi
function frameFeatures(f, prev) {
  let sum = 0, sum2 = 0, g = 0, mo = 0;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const v = f[row + x];
      sum += v; sum2 += v * v;
      if (x + 1 < W) g += Math.abs(v - f[row + x + 1]);
      if (y + 1 < H) g += Math.abs(v - f[row + W + x]);
      if (prev) mo += Math.abs(v - prev[row + x]);
    }
  }
  const mean = sum / FS;
  // Qiyshayish: kuchli qirralarning yo'nalishi 0/90 gradusdan qancha chetga chiqqan (4*burchak usuli, 90 gradus davr)
  let C = 0, Sn = 0, Wt = 0;
  for (let y = 1; y < H - 1; y++) {
    const row = y * W;
    for (let x = 1; x < W - 1; x++) {
      const gx = f[row + x + 1] - f[row + x - 1], gy = f[row + W + x] - f[row - W + x];
      const m2 = gx * gx + gy * gy;
      if (m2 < 400) continue;                       // zaif qirralar hisobga olinmaydi
      const m = Math.sqrt(m2), a = Math.atan2(gy, gx) * 4;
      C += m * Math.cos(a); Sn += m * Math.sin(a); Wt += m;
    }
  }
  const tiltStr = Wt > 600 ? Math.sqrt(C * C + Sn * Sn) / Wt : 0;
  const tilt = Wt > 600 ? Math.atan2(Sn, C) / 4 * 180 / Math.PI : 0;     // -45..45 gradus
  // Osmonga qaragan kadr: yuqori yarmida yorqin va tekis qatorlar ko'p
  let skyRows = 0;
  for (let y = 0; y < H >> 1; y++) {
    const row = y * W; let rs = 0, rg = 0;
    for (let x = 0; x < W; x++) { rs += f[row + x]; if (x + 1 < W) rg += Math.abs(f[row + x] - f[row + x + 1]); }
    if (rs / W > 150 && rg / W < 3.5) skyRows++;
  }
  // Orqasi bilan turgan odam kameraga yaqin (kalla/yelka kadrni to'ldirgan): markaz-pastki qismda katta, qorong'i va silliq dog'
  let bk = 0, bn = 0;
  const bx0 = Math.floor(W * 0.2), bx1 = Math.floor(W * 0.8), by0 = Math.floor(H * 0.15), dk = Math.max(mean * 0.55, 18);
  for (let y = by0; y < H - 1; y++) { const row = y * W; for (let x = bx0; x < bx1; x++) { bn++; const v = f[row + x]; if (v < dk && Math.abs(v - f[row + x + 1]) + Math.abs(v - f[row + W + x]) < 7) bk++; } }
  return {
    back: bn ? bk / bn : 0,
    mean,
    std: Math.sqrt(Math.max(sum2 / FS - mean * mean, 0)),
    grad: g / (2 * FS),
    motion: prev ? mo / FS : 0,
    tilt: tiltStr > 0.2 ? tilt : 0,
    sky: skyRows / (H >> 1)
  };
}

function median(a) {
  if (!a.length) return 0;
  const s = Array.from(a).sort((x, y) => x - y);
  return s[s.length >> 1];
}
const clamp01 = x => Math.max(0, Math.min(1, x));

const SENS = { low: 0.2, normal: 0.35, high: 0.5 };

// features -> { step, q[], rank[], bad[] }
function quality(an, sensitivity) {
  const thr = SENS[sensitivity] != null ? SENS[sensitivity] : SENS.normal;
  const n = an.mean.length;
  // reference level = what this camera usually looks like (robust to a few bad shots)
  const medGrad = Math.max(median(an.grad.filter((v, i) => an.mean[i] > 35)), 1);
  const medMotion = Math.max(median(an.motion.filter((v, i) => i > 0 && an.mean[i] > 35)), 1.5);
  const q = new Float32Array(n), rank = new Float32Array(n), bad = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const m = an.mean[i], sd = an.std[i], gr = an.grad[i], mo = an.motion[i];
    const darkQ = clamp01((m - 20) / 35);
    const overQ = clamp01((245 - m) / 25);
    const flatQ = clamp01((gr / medGrad - 0.25) / 0.35);        // tafsilot kamera o'rtachasidan ancha past => tekis kadr (yer)
    const contrQ = clamp01((sd - 6) / 12);
    const rel = mo / medMotion;
    const motQ = mo > 28 ? 0 : 1 - clamp01((rel - 3) / 3);      // qattiq silkinish / tez burilish
    // qiyshaygan kadr: 5 ta qo'shni namuna medianasi; 14 gradusgacha me'yor (keng burchakli obyektiv ham og'ishlar beradi), ~22 dan yomon
    const tw = []; for (let d = -2; d <= 2; d++) tw.push(Math.abs(an.tilt ? an.tilt[Math.max(0, Math.min(n - 1, i + d))] : 0));
    const tl = tw.sort((a, b) => a - b)[2];
    const tiltQ = 1 - clamp01((tl - 14) / 8);
    const skyQ = 1 - clamp01(((an.sky ? an.sky[i] : 0) - 0.65) / 0.2);     // kadrning deyarli hammasi tekis osmon
    const shT = SHAKE_T[sensitivity] || SHAKE_T.normal, sh = an.shake ? an.shake[i] : 0;
    const shakeQ = 1 - clamp01((sh - shT * 0.6) / (shT * 0.8));
    const fc = an.face ? (an.face[i] || 0) : 0;
    const bkv = an.back ? an.back[i] : 0;
    const backQ = fc > 0.5 ? 1 : 1 - clamp01((bkv - 0.32) / 0.2);          // orqa tomondan, kameraga yaqin odam
    q[i] = Math.min(darkQ, overQ, flatQ, contrQ, motQ, tiltQ, skyQ, shakeQ, backQ);
    rank[i] = 0.5 * q[i] - 0.15 * clamp01((tl - 4) / 10) + 0.25 * clamp01(gr / (1.2 * medGrad)) + 0.1 * motQ + 0.3 * fc;   // yuz bor kadr afzal
    bad[i] = (q[i] < thr || sh > shT) ? 1 : 0;
    if (an.shake) rank[i] -= 0.4 * clamp01(sh / (shT * 1.5));
  }
  // bitta-yagona "yomon" kadr (0.5 s) e'tiborga olinmaydi, kamida 2 ketma-ket (1 s) bo'lsin
  const clean = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (bad[i] && ((i > 0 && bad[i - 1]) || (i + 1 < n && bad[i + 1]))) clean[i] = 1;
  return { step: an.step, q, rank, bad: clean, medGrad, medMotion };
}


// Ikki kadr orasidagi umumiy siljish (dx, dy) — blok moslashtirish, 96x54 kulrang kadr
function globalMotion(a, b) {
  const R = 6, x0 = R + 2, x1 = W - R - 2, y0 = R + 2, y1 = H - R - 2;
  let best = 1e18, bx = 0, by = 0, zero = 0;
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    let sad = 0;
    for (let y = y0; y < y1; y += 2) { const ro = y * W, rr = (y + dy) * W + dx; for (let x = x0; x < x1; x += 2) { const d = b[ro + x] - a[rr + x]; sad += d < 0 ? -d : d; } if (sad > best) break; }
    if (dx === 0 && dy === 0) zero = sad;
    if (sad < best) { best = sad; bx = dx; by = dy; }
  }
  if (zero <= best * 1.03) return [0, 0];     // aniq siljish topilmadi (tekis/shovqinli kadr) — siljish yo'q deb olinadi
  return [bx, by];
}
// har 0.5 s uchun silkinish bahosi: kadrdan kadrga o'zgaruvchan siljish (titrash) + tezlik
function shakeCurve(vx, vy, n) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const c = i * SUB, lo = Math.max(1, c - 3), hi = Math.min(vx.length - 1, c + 3);
    let jit = 0, spd = 0, k = 0;
    for (let j = lo; j <= hi; j++) { jit += Math.hypot(vx[j] - vx[j - 1], vy[j] - vy[j - 1]); spd += Math.hypot(vx[j], vy[j]); k++; }
    out[i] = k ? (jit / k) + 0.2 * (spd / k) : 0;
  }
  return out;
}

// Dekodlash usullari: avval NVIDIA (video karta), keyin Windows D3D11 (har qanday video karta), oxirida protsessor.
// Kichraytirish ham video kartada bajariladi — protsessorga faqat tayyor kichik kadr keladi.
function buildArgs(mode, srcStart, dur, file, rate, fast) {
  const pre = ['-v', 'error', '-nostdin'];
  const seek = ['-ss', String(Math.max(0, srcStart)), '-t', String(dur), '-i', file, '-an', '-sn'];
  const out = ['-f', 'rawvideo', '-'];
  const key = fast ? ['-skip_frame', 'nokey'] : [];
  if (mode === 'cuda') return [...pre, '-hwaccel', 'cuda', '-hwaccel_output_format', 'cuda', ...key, ...seek,
    '-vf', 'fps=' + rate + ',scale_cuda=' + FW + ':' + FH + ':format=nv12,hwdownload,format=nv12,format=gray', ...out];
  if (mode === 'd3d11') return [...pre, '-hwaccel', 'd3d11va', '-hwaccel_output_format', 'd3d11', ...key, ...seek,
    '-vf', 'fps=' + rate + ',hwdownload,format=nv12,scale=' + FW + ':' + FH + ':flags=area,format=gray', ...out];
  return [...pre, '-threads', '2', '-hwaccel', 'auto', ...key, '-skip_loop_filter', 'all', '-flags2', '+fast', ...seek,
    '-vf', 'fps=' + rate + ',scale=' + FW + ':' + FH + ':flags=area,format=gray', ...out];
}
const modeLog = {};
let preferredMode = null;     // bir marta ishlagan usul keyingi kliplar uchun eslab qolinadi
const MODES = ['cuda', 'd3d11', 'cpu'];

function analyzeRange(coreDir, file, srcStart, dur, sens, onProgress, opts) {
  opts = opts || {};
  try { const eng = path.join(coreDir, 'ffmpeg.exe'); if (require('fs').existsSync(eng)) process.env.FFMPEG_PATH = eng; } catch (e) {}
  const { bins } = require(path.join(coreDir, 'ffmpeg.js'));
  const fast = opts.fast != null ? !!opts.fast : dur > FAST_AFTER, rate = fast ? FPS : FPSM;
  let detect = null;
  try {
    const fsx = require('fs'), pico = require(path.join(coreDir, 'vendor', 'pico.js'));
    const classify = pico.unpack_cascade(new Int8Array(fsx.readFileSync(path.join(coreDir, 'vendor', 'facefinder'))));
    detect = (pixels, w, h) => {
      const dets = pico.run_cascade({ pixels, nrows: h, ncols: w, ldim: w }, classify, { shiftfactor: 0.12, minsize: 12, maxsize: Math.floor(h * 0.9), scalefactor: 1.15 });
      const cl = pico.cluster_detections(dets, 0.2).filter(d => d[3] >= 6);
      if (!cl.length) return 0;
      let big = 0; for (const d of cl) big = Math.max(big, d[2]);
      return Math.min(1, 0.5 + 0.5 * Math.min(1, big / (h * 0.3)));
    };
  } catch (e) { detect = null; }
  if (opts.noFace) detect = null;
  const down = f => {
    const o = new Uint8Array(FS);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const b = (y * 3) * FW + x * 3;
      o[y * W + x] = (f[b] + f[b + 1] + f[b + 2] + f[b + FW] + f[b + FW + 1] + f[b + FW + 2] + f[b + 2 * FW] + f[b + 2 * FW + 1] + f[b + 2 * FW + 2]) / 9;
    }
    return o;
  };
  const expect = Math.max(1, Math.round(dur * rate));
  const order = preferredMode ? [preferredMode, ...MODES.filter(m => m !== preferredMode)] : MODES;
  let cancelled = false, paused = false, p = null, modeUsed = null;

  function runMode(mi) {
    const mode = order[mi];
    const vx = [0], vy = [0], out = { step: STEP, mean: [], std: [], grad: [], motion: [], face: [], tilt: [], sky: [], back: [] };
    let pending = Buffer.alloc(0), prev = null, gprev = null, err = '', lastFace = 0, fi = 0;
    return new Promise((resolve, reject) => {
      p = spawn(bins().ffmpeg, buildArgs(mode, srcStart, dur, file, rate, fast), { windowsHide: true });
      // ffmpeg past ustuvorlikda ishlaydi — Premiere va kompyuter sekinlashmaydi
      try { require('os').setPriority(p.pid, require('os').constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) {}
      if (paused) p.stdout.pause();
      p.stderr.on('data', d => { err += d; if (err.length > 3000) err = err.slice(-3000); });
      p.stdout.on('data', d => {
        pending = pending.length ? Buffer.concat([pending, d]) : d;
        let o = 0;
        while (pending.length - o >= FFS) {
          const big = new Uint8Array(pending.buffer, pending.byteOffset + o, FFS);
          const small = down(big);
          if (!fast) { if (gprev) { const g = globalMotion(gprev, small); vx.push(g[0]); vy.push(g[1]); } gprev = small; }
          if (fast || (fi % SUB === 0)) {
            const ft = frameFeatures(small, prev);
            if (fast) ft.motion = 0;
            const i = out.mean.length;
            out.mean.push(ft.mean); out.std.push(ft.std); out.grad.push(ft.grad); out.motion.push(ft.motion); out.tilt.push(ft.tilt); out.sky.push(ft.sky); out.back.push(ft.back); out.face.push(lastFace);
            if (detect && i % 8 === 0) { try { lastFace = detect(big, FW, FH); } catch (e) { detect = null; } out.face[i] = lastFace; }
            prev = small;
          }
          fi++; o += FFS;
        }
        pending = pending.subarray(o);
        if (onProgress && fi % 6 === 0) onProgress(Math.min(1, fi / expect));
      });
      p.on('error', e => reject(e));
      p.on('close', code => {
        if (cancelled) return reject(new Error('Bekor qilindi'));
        if (code !== 0 && out.mean.length < 2) {
          modeLog[mode] = err.replace(/\s+/g, ' ').slice(-140);
          if (mi + 1 < order.length) return resolve(runMode(mi + 1));      // bu usul ishlamadi — keyingisini sinaymiz
          return reject(new Error('ffmpeg tahlil xatosi: ' + err.slice(-300)));
        }
        modeUsed = mode; preferredMode = mode;
        out.shake = fast ? null : shakeCurve(vx, vy, out.mean.length);
        const q = quality(out, sens || 'normal');
        const shT = SHAKE_T[sens] || SHAKE_T.normal, shk = new Uint8Array(out.mean.length);
        if (out.shake) for (let i = 0; i < shk.length; i++) shk[i] = out.shake[i] > shT ? 1 : 0;
        resolve({ step: STEP, q: q.q, rank: q.rank, bad: q.bad, shk, n: out.mean.length, mode });
      });
    });
  }
  const promise = runMode(0);
  return {
    promise,
    cancel() { cancelled = true; try { p.kill(); } catch (e) {} },
    // pauza: ffmpeg'ning chiqish quvuri to'xtatiladi — u kutib turadi, hech narsa yo'qolmaydi
    pause() { paused = true; try { p.stdout.pause(); } catch (e) {} },
    resume() { paused = false; try { p.stdout.resume(); } catch (e) {} }
  };
}
module.exports = { analyzeRange, STEP, getMode: () => preferredMode, getModeLog: () => modeLog };

// ======================================================================
// Siyrak (burst) tahlil: har 6 soniyadan faqat 2 soniyani o'qiydi (~1/3 hajm).
// Disk ham, dekoder ham 3 barobar kam ishlaydi; silkinish 6 kadr/s da shu 2 soniyada o'lchanadi.
// ======================================================================
const BP = 6, BL = 2, BN = BL * FPSM, KCH = 4, QCH = 3;
function burstArgs(mode, file, starts, rate) {
  const hw = mode === 'cuda' ? ['-hwaccel', 'cuda', '-hwaccel_output_format', 'cuda'] : mode === 'd3d11' ? ['-hwaccel', 'd3d11va', '-hwaccel_output_format', 'd3d11'] : ['-threads', '2', '-hwaccel', 'auto'];
  const inputs = []; starts.forEach(t => inputs.push(...hw, '-ss', String(Math.max(0, t)), '-t', String(BL), '-i', file));
  let chain = mode === 'cuda' ? 'fps=' + rate + ',scale_cuda=' + FW + ':' + FH + ':format=nv12,hwdownload,format=nv12,format=gray'
    : mode === 'd3d11' ? 'fps=' + rate + ',hwdownload,format=nv12,scale=' + FW + ':' + FH + ':flags=area,format=gray'
    : 'fps=' + rate + ',scale=' + FW + ':' + FH + ':flags=area,format=gray';
  chain += ',tpad=stop=' + BN + ':stop_mode=clone,trim=end_frame=' + BN + ',setpts=PTS-STARTPTS';
  const fc = starts.map((_, i) => '[' + i + ':v:0]' + chain + '[v' + i + ']').join(';') + ';' + starts.map((_, i) => '[v' + i + ']').join('') + 'concat=n=' + starts.length + ':v=1:a=0[out]';
  return ['-v', 'error', '-nostdin', ...inputs, '-filter_complex', fc, '-map', '[out]', '-an', '-sn', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'];
}

function analyzeBursts(coreDir, file, srcStart, dur, sens, onProgress, opts) {
  opts = opts || {};
  try { const eng = path.join(coreDir, 'ffmpeg.exe'); if (require('fs').existsSync(eng)) process.env.FFMPEG_PATH = eng; } catch (e) {}
  const { bins } = require(path.join(coreDir, 'ffmpeg.js'));
  let detect = null;
  try {
    const fsx = require('fs'), pico = require(path.join(coreDir, 'vendor', 'pico.js'));
    const classify = pico.unpack_cascade(new Int8Array(fsx.readFileSync(path.join(coreDir, 'vendor', 'facefinder'))));
    detect = (pixels, w, h) => {
      const dets = pico.run_cascade({ pixels, nrows: h, ncols: w, ldim: w }, classify, { shiftfactor: 0.12, minsize: 12, maxsize: Math.floor(h * 0.9), scalefactor: 1.15 });
      const cl = pico.cluster_detections(dets, 0.2).filter(d => d[3] >= 6);
      if (!cl.length) return 0;
      let big = 0; for (const d of cl) big = Math.max(big, d[2]);
      return Math.min(1, 0.5 + 0.5 * Math.min(1, big / (h * 0.3)));
    };
  } catch (e) { detect = null; }
  const down = f => {
    const o = new Uint8Array(FS);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const b = (y * 3) * FW + x * 3;
      o[y * W + x] = (f[b] + f[b + 1] + f[b + 2] + f[b + FW] + f[b + FW + 1] + f[b + FW + 2] + f[b + 2 * FW] + f[b + 2 * FW + 1] + f[b + 2 * FW + 2]) / 9;
    }
    return o;
  };
  const nb = dur >= BL ? Math.floor((dur - BL) / BP) + 1 : 0;
  let cancelled = false, paused = false, modeUsed = null; const procs = new Set();
  if (nb < 1) return { promise: Promise.resolve({ bursts: [], P: BP, mode: preferredMode || 'cpu' }), cancel() {}, pause() {}, resume() {} };
  const order = preferredMode ? [preferredMode, ...MODES.filter(m => m !== preferredMode)] : MODES;
  const rows = new Array(nb).fill(null), nChunks = Math.ceil(nb / KCH); let framesDone = 0;
  const totalFrames = nb * BN;

  function runChunk(ci, mi) {
    const mode = order[mi], b0 = ci * KCH, cnt = Math.min(KCH, nb - b0);
    const starts = []; for (let k = 0; k < cnt; k++) starts.push(srcStart + (b0 + k) * BP);
    return new Promise((resolve, reject) => {
      const p = spawn(bins().ffmpeg, burstArgs(mode, file, starts, FPSM), { windowsHide: true });
      procs.add(p);
      try { require('os').setPriority(p.pid, require('os').constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) {}
      if (paused) p.stdout.pause();
      let pending = Buffer.alloc(0), err = '', fidx = 0, prevS = null, gprev = null, vx = [], vy = [], cur = null, lastFace = 0, got = 0;
      const local = [];
      p.stderr.on('data', d => { err += d; if (err.length > 3000) err = err.slice(-3000); });
      p.stdout.on('data', d => {
        pending = pending.length ? Buffer.concat([pending, d]) : d;
        let o = 0;
        while (pending.length - o >= FFS) {
          const big = new Uint8Array(pending.buffer, pending.byteOffset + o, FFS);
          const f = fidx % BN;
          if (f === 0) { cur = { mean: [], std: [], grad: [], motion: [], tilt: [], sky: [], face: [], back: [] }; prevS = null; gprev = null; vx = [0]; vy = [0]; lastFace = 0; }
          const small = down(big);
          if (gprev) { const g = globalMotion(gprev, small); vx.push(g[0]); vy.push(g[1]); }
          gprev = small;
          if (f % 3 === 0) {
            const ft = frameFeatures(small, prevS); prevS = small;
            cur.mean.push(ft.mean); cur.std.push(ft.std); cur.grad.push(ft.grad); cur.motion.push(ft.motion); cur.tilt.push(ft.tilt); cur.sky.push(ft.sky); cur.back.push(ft.back); cur.face.push(0);
          }
          if (f === 6 && detect && !opts.noFace) { try { lastFace = detect(big, FW, FH); } catch (e) { detect = null; } }
          if (f === BN - 1) {
            let jit = 0, spd = 0, k = 0;
            for (let j = 1; j < vx.length; j++) { jit += Math.hypot(vx[j] - vx[j - 1], vy[j] - vy[j - 1]); spd += Math.hypot(vx[j], vy[j]); k++; }
            cur.sh = k ? (jit / k) + 0.2 * (spd / k) : 0;
            cur.face = cur.face.map(() => lastFace);
            local[Math.floor(fidx / BN)] = cur;
          }
          fidx++; o += FFS; framesDone++;
        }
        pending = pending.subarray(o);
        if (onProgress && framesDone % 12 === 0) onProgress(Math.min(1, framesDone / totalFrames), modeUsed || mode);
      });
      p.on('error', e => { procs.delete(p); reject(e); });
      p.on('close', code => {
        procs.delete(p);
        if (cancelled) return reject(new Error('Bekor qilindi'));
        const okCount = local.filter(Boolean).length;
        if (code !== 0 && okCount < cnt) {
          framesDone -= fidx;                                          // bu urinish hisobga olinmaydi
          modeLog[mode] = err.replace(/\s+/g, ' ').slice(-140);
          if (mi + 1 < order.length) return resolve(runChunk(ci, mi + 1));
          return reject(new Error('ffmpeg tahlil xatosi: ' + err.slice(-300)));
        }
        modeUsed = mode; preferredMode = mode;
        for (let k = 0; k < cnt; k++) rows[b0 + k] = local[k] || null;
        resolve();
      });
    });
  }

  const promise = (async () => {
    let next = 0, failure = null;
    const worker = async () => { while (!failure && !cancelled) { const ci = next++; if (ci >= nChunks) return; try { await runChunk(ci, 0); } catch (e) { failure = failure || e; procs.forEach(pp => { try { pp.kill(); } catch (x) {} }); } } };
    await Promise.all(Array.from({ length: Math.min(QCH, nChunks) }, worker));
    if (cancelled) throw new Error('Bekor qilindi');
    if (failure) throw failure;
    // butun klip bo'yicha sifat: har bir namunadan (burst boshiga 4 tadan) baholanadi
    const an = { step: 0.5, mean: [], std: [], grad: [], motion: [], tilt: [], sky: [], face: [], back: [], shake: [] }, idxB = [];
    rows.forEach((r, b) => { if (!r) return; for (let s = 0; s < r.mean.length; s++) { an.mean.push(r.mean[s]); an.std.push(r.std[s]); an.grad.push(r.grad[s]); an.motion.push(s === 0 ? 0 : r.motion[s]); an.tilt.push(r.tilt[s]); an.sky.push(r.sky[s]); an.back.push(r.back[s]); an.face.push(r.face[s]); an.shake.push(r.sh); idxB.push(b); } });
    const q = an.mean.length ? quality(an, sens || 'normal') : { q: [], rank: [], bad: [] };
    const shT = SHAKE_T[sens] || SHAKE_T.normal, agg = {};
    for (let i = 0; i < idxB.length; i++) { const b = idxB[i]; const a = agg[b] || (agg[b] = { rank: 0, n: 0, bad: 0, sh: an.shake[i] }); a.rank += q.rank[i]; a.n++; if (q.bad[i]) a.bad++; }
    const bursts = Object.keys(agg).map(k => { const a = agg[k]; return { t: k * BP, bad: (a.bad >= 1 || a.sh > shT) ? 1 : 0, rank: a.rank / a.n }; });
    return { bursts, P: BP, mode: modeUsed || preferredMode || 'cpu' };
  })();
  return {
    promise,
    cancel() { cancelled = true; procs.forEach(pp => { try { pp.kill(); } catch (e) {} }); },
    pause() { paused = true; procs.forEach(pp => { try { pp.stdout.pause(); } catch (e) {} }); },
    resume() { paused = false; procs.forEach(pp => { try { pp.stdout.resume(); } catch (e) {} }); }
  };
}
module.exports.analyzeBursts = analyzeBursts;

// ======================================================================
// v1.5 TO'LIQ TAHLIL
// Video boshidan oxirigacha har 1/6 soniyada o'qiladi, hech bir oraliq tashlab ketilmaydi.
// Kamera harakati ikkiga ajratiladi:
//   silliq harakat (kran, gimbal, slayder, sekin panorama) — YAXSHI kadr, ustunlik oladi;
//   qaltirash, keskin silkinish, birdan qimirlab ketish, juda tez burilish — YOMON kadr.
// Kadr oldidan birov o'tib ketsa yoki kadr birdan butunlay o'zgarsa ham yomon deb belgilanadi.
// ======================================================================
// Birliklar: 96 px kenglikdagi kadrda 1/6 soniyadagi siljish (piksel).
const MOVE_T = {
  low:    { jit: 1.6,  whip: 5.2, jerk: 3.2 },
  normal: { jit: 1.15, whip: 4.6, jerk: 2.6 },
  high:   { jit: 0.8,  whip: 4.0, jerk: 2.0 }
};
// Sabablar (bitlar): hisobotda ko'rinadi
const WHY = { light: 1, flat: 2, tilt: 4, sky: 8, shake: 16, whip: 32, jerk: 64, block: 128 };

function makeDetector(coreDir) {
  try {
    const fsx = require('fs'), pico = require(path.join(coreDir, 'vendor', 'pico.js'));
    const classify = pico.unpack_cascade(new Int8Array(fsx.readFileSync(path.join(coreDir, 'vendor', 'facefinder'))));
    return (pixels, w, h) => {
      const dets = pico.run_cascade({ pixels, nrows: h, ncols: w, ldim: w }, classify, { shiftfactor: 0.12, minsize: 12, maxsize: Math.floor(h * 0.9), scalefactor: 1.15 });
      const cl = pico.cluster_detections(dets, 0.2).filter(d => d[3] >= 6);
      if (!cl.length) return 0;
      let big = 0; for (const d of cl) big = Math.max(big, d[2]);
      return Math.min(1, 0.5 + 0.5 * Math.min(1, big / (h * 0.3)));
    };
  } catch (e) { return null; }
}

// Kadr "xaritasi": 4 qator x 6 ustun bloklarning o'rtacha yorug'ligi. Kamera shiftga, to'yxona tepasiga
// yoki yerga burilib ketsa, bu xarita kameraning odatiy kadridan keskin farq qiladi.
function profile(f) {
  const out = new Float32Array(24), bw = W / 6, bh = Math.floor(H / 4);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) {
    let s = 0, n = 0;
    for (let y = r * bh; y < (r + 1) * bh; y += 2) for (let x = c * bw; x < (c + 1) * bw; x += 2) { s += f[y * W + x]; n++; }
    out[r * 6 + c] = n ? s / n : 0;
  }
  return out;
}
// Kamera harakatini chiqarib tashlagandan keyingi farq: kadr ichida nima o'zgardi (odam yurishi — oddiy; butun kadr almashishi — to'siq/chaqnash)
function residual(a, b, dx, dy) {
  const R = 7; let s = 0, n = 0;
  for (let y = R; y < H - R; y += 2) {
    const ro = y * W, rr = (y + dy) * W + dx;
    for (let x = R; x < W - R; x += 2) { const d = b[ro + x] - a[rr + x]; s += d < 0 ? -d : d; n++; }
  }
  return n ? s / n : 0;
}

// vx, vy: har kadrdagi siljish (6 kadr/s). Natija har 0.5 s uchun:
//   jit  — qaltirash (silliq yo'ldan chetlanish), spd — silliq harakat tezligi, jerk — keskin tezlanish/to'xtash
function motionCurves(vx, vy, n) {
  const m = vx.length, sx = new Float32Array(m), sy = new Float32Array(m), K = 3;
  for (let j = 0; j < m; j++) {
    let a = 0, b = 0, k = 0;
    for (let d = -K; d <= K; d++) { const q = j + d; if (q < 1 || q >= m) continue; a += vx[q]; b += vy[q]; k++; }
    sx[j] = k ? a / k : 0; sy[j] = k ? b / k : 0;
  }
  const jit = new Float32Array(n), spd = new Float32Array(n), jerk = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const c = i * SUB, lo = Math.max(1, c - 2), hi = Math.min(m - 1, c + 3);
    let J = 0, S = 0, k = 0, mx = 0;
    for (let j = lo; j <= hi; j++) {
      J += Math.hypot(vx[j] - sx[j], vy[j] - sy[j]); S += Math.hypot(sx[j], sy[j]); k++;
      const p = Math.max(1, j - 3); mx = Math.max(mx, Math.hypot(sx[j] - sx[p], sy[j] - sy[p]));
    }
    jit[i] = k ? J / k : 0; spd[i] = k ? S / k : 0; jerk[i] = mx;
  }
  return { jit, spd, jerk };
}

function quality2(an, sens) {
  const T = MOVE_T[sens] || MOVE_T.normal, thr = SENS[sens] != null ? SENS[sens] : SENS.normal, n = an.mean.length;
  const lit = i => an.mean[i] > 35;
  const medGrad = Math.max(median(an.grad.filter((v, i) => lit(i))), 1);
  const medRes = Math.max(median(an.res.filter((v, i) => lit(i))), 2);
  const q = new Float32Array(n), rank = new Float32Array(n), raw = new Uint8Array(n), why = new Uint8Array(n), smooth = new Uint8Array(n);
  const tl = new Float32Array(n);
  for (let i = 0; i < n; i++) { const tw = []; for (let d = -2; d <= 2; d++) tw.push(Math.abs(an.tilt[Math.max(0, Math.min(n - 1, i + d))] || 0)); tl[i] = tw.sort((a, b) => a - b)[2]; }
  // Burilib ketish (shift/tepa/yer): 1) kadr xaritasi odatiy kadrdan uzoq; 2) kamera tepaga/pastga ko'p burilgan
  const offB = new Uint8Array(n);
  if (an.prof && an.prof.length === n && n > 4) {
    const med = new Float32Array(24);
    for (let k = 0; k < 24; k++) med[k] = median(an.prof.map(p => p[k]));
    const pd = an.prof.map(p => { let s = 0; for (let k = 0; k < 24; k++) s += Math.abs(p[k] - med[k]); return s / 24; });
    const mPd = Math.max(median(pd), 4);
    const dev = new Float32Array(n);
    if (an.ypos) {
      const Wn = 60;     // ±30 s ichidagi odatiy holatga nisbatan
      for (let i = 0; i < n; i++) { const w = []; for (let j = Math.max(0, i - Wn); j <= Math.min(n - 1, i + Wn); j += 2) w.push(an.ypos[j]); dev[i] = Math.abs(an.ypos[i] - median(w)); }
    }
    for (let i = 0; i < n; i++) if ((dev[i] > 20 && pd[i] > Math.max(18, 1.8 * mPd)) || dev[i] > 40 || pd[i] > Math.max(35, 4 * mPd)) offB[i] = 1;
  }
  for (let i = 0; i < n; i++) {
    const m = an.mean[i], sd = an.std[i], gr = an.grad[i], jt = an.jit[i], sp = an.spd[i], jk = an.jerk[i];
    const darkQ = clamp01((m - 20) / 35), overQ = clamp01((245 - m) / 25), contrQ = clamp01((sd - 6) / 12);
    // tez harakatda kadr biroz xira bo'ladi — bu "yer/tekis kadr" emas
    const flatQ = clamp01((gr / medGrad - (sp > 1.5 ? 0.15 : 0.25)) / 0.35);
    const tiltQ = 1 - clamp01((tl[i] - 14) / 8);
    const skyQ = 1 - clamp01(((an.sky[i] || 0) - 0.65) / 0.2);
    const fc = an.face[i] || 0, bkv = an.back[i] || 0;
    const backQ = fc > 0.5 ? 1 : 1 - clamp01((bkv - 0.32) / 0.2);
    const shakeQ = 1 - clamp01((jt - T.jit * 0.6) / (T.jit * 0.8));
    const whipQ = 1 - clamp01((sp - T.whip * 0.75) / (T.whip * 0.5));
    const jerkQ = 1 - clamp01((jk - T.jerk * 0.6) / (T.jerk * 0.8));
    const rr = an.res[i] / medRes;
    const blockQ = (an.res[i] > 22 && rr > 3.5) ? clamp01(1 - (rr - 3.5) / 2) : 1;
    q[i] = Math.min(darkQ, overQ, flatQ, contrQ, tiltQ, skyQ, backQ, shakeQ, whipQ, jerkQ, blockQ);
    let w = 0;
    if (Math.min(darkQ, overQ, contrQ) < thr) w |= WHY.light;
    if (flatQ < thr) w |= WHY.flat;
    if (tiltQ < thr) w |= WHY.tilt;
    if (skyQ < thr || offB[i]) { w |= WHY.sky; q[i] = Math.min(q[i], offB[i] ? 0 : 1); }
    if (backQ < thr || blockQ < thr) w |= WHY.block;
    if (jt > T.jit || shakeQ < thr) w |= WHY.shake;
    if (sp > T.whip || whipQ < thr) w |= WHY.whip;
    if (jk > T.jerk || jerkQ < thr) w |= WHY.jerk;
    why[i] = w; raw[i] = w ? 1 : 0;
    // silliq harakat (kran/gimbal) — yomon emas, lekin ustunlik ham berilmaydi; faqat hisobotda ko'rinadi
    smooth[i] = (sp >= 0.45 && sp < T.whip * 0.75 && jt < T.jit * 0.55 && jk < T.jerk * 0.6 && !w) ? 1 : 0;
    rank[i] = 0.5 * q[i] - 0.15 * clamp01((tl[i] - 4) / 10) + 0.25 * clamp01(gr / (1.2 * medGrad)) + 0.3 * fc - 0.3 * clamp01(jt / (T.jit * 1.5));
  }
  for (let i = 0; i < n;) {
    if (!smooth[i]) { i++; continue; }
    let j = i; while (j < n && smooth[j]) j++;
    if (j - i < 4) for (let k = i; k < j; k++) smooth[k] = 0;
    i = j;
  }
  // Harakat xatolari (qaltirash, keskin qimirlash, tez burilish, to'siq) darhol hisobga olinadi.
  // Yorug'lik/qiyshiq/yer kabi xatolar kamida 1 soniya (2 namuna) davom etsa hisobga olinadi.
  const MOVE = WHY.shake | WHY.whip | WHY.jerk | WHY.block, bad = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!raw[i]) continue;
    if (why[i] & MOVE) { bad[i] = 1; continue; }
    if ((i > 0 && raw[i - 1]) || (i + 1 < n && raw[i + 1])) bad[i] = 1;
  }
  // Yomon joyni 0.5 s ga kengaytiramiz: kesim muammo boshlanishidan OLDIN tushsin
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (bad[i] || (i > 0 && bad[i - 1]) || (i + 1 < n && bad[i + 1])) out[i] = 1;
  return { q, rank, bad: out, smooth, why };
}

function analyzeFull(coreDir, file, srcStart, dur, sens, onProgress, opts) {
  opts = opts || {};
  try { const eng = path.join(coreDir, 'ffmpeg.exe'); if (require('fs').existsSync(eng)) process.env.FFMPEG_PATH = eng; } catch (e) {}
  const { bins } = require(path.join(coreDir, 'ffmpeg.js'));
  let detect = opts.noFace ? null : makeDetector(coreDir);
  const down = f => {
    const o = new Uint8Array(FS);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const b = (y * 3) * FW + x * 3;
      o[y * W + x] = (f[b] + f[b + 1] + f[b + 2] + f[b + FW] + f[b + FW + 1] + f[b + FW + 2] + f[b + 2 * FW] + f[b + 2 * FW + 1] + f[b + 2 * FW + 2]) / 9;
    }
    return o;
  };
  const expect = Math.max(1, Math.round(dur * FPSM));
  const order = preferredMode ? [preferredMode, ...MODES.filter(m => m !== preferredMode)] : MODES;
  let cancelled = false, paused = false, p = null;

  function runMode(mi) {
    const mode = order[mi];
    const vx = [0], vy = [0], rf = [0], out = { mean: [], std: [], grad: [], face: [], tilt: [], sky: [], back: [], prof: [], ypos: [] };
    let ycum = 0;
    let pending = Buffer.alloc(0), gprev = null, err = '', lastFace = 0, fi = 0;
    return new Promise((resolve, reject) => {
      p = spawn(bins().ffmpeg, buildArgs(mode, srcStart, dur, file, FPSM, false), { windowsHide: true });
      try { require('os').setPriority(p.pid, require('os').constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) {}
      if (paused) p.stdout.pause();
      p.stderr.on('data', d => { err += d; if (err.length > 3000) err = err.slice(-3000); });
      p.stdout.on('data', d => {
        pending = pending.length ? Buffer.concat([pending, d]) : d;
        let o = 0;
        while (pending.length - o >= FFS) {
          const big = new Uint8Array(pending.buffer, pending.byteOffset + o, FFS);
          const small = down(big);
          if (gprev) { const g = globalMotion(gprev, small); vx.push(g[0]); vy.push(g[1]); ycum += g[1]; rf.push(residual(gprev, small, g[0], g[1])); }
          gprev = small;
          if (fi % SUB === 0) {
            const ft = frameFeatures(small, null), i = out.mean.length;
            out.prof.push(profile(small)); out.ypos.push(ycum);
            out.mean.push(ft.mean); out.std.push(ft.std); out.grad.push(ft.grad); out.tilt.push(ft.tilt); out.sky.push(ft.sky); out.back.push(ft.back); out.face.push(lastFace);
            if (detect && i % 8 === 0) { try { lastFace = detect(big, FW, FH); } catch (e) { detect = null; } out.face[i] = lastFace; }
          }
          fi++; o += FFS;
        }
        pending = pending.subarray(o);
        if (onProgress && fi % 12 === 0) onProgress(Math.min(1, fi / expect), mode);
      });
      p.on('error', e => reject(e));
      p.on('close', code => {
        if (cancelled) return reject(new Error('Bekor qilindi'));
        const n = out.mean.length;
        if (code !== 0 && n < 2) {
          modeLog[mode] = err.replace(/\s+/g, ' ').slice(-140);
          if (mi + 1 < order.length) return resolve(runMode(mi + 1));
          return reject(new Error('ffmpeg tahlil xatosi: ' + err.slice(-300)));
        }
        preferredMode = mode;
        const mc = motionCurves(vx, vy, n);
        const res = new Float32Array(n);
        for (let i = 0; i < n; i++) { let mx = 0; for (let j = i * SUB + 1; j <= i * SUB + SUB && j < rf.length; j++) mx = Math.max(mx, rf[j]); res[i] = mx; }
        const an = Object.assign(out, { jit: mc.jit, spd: mc.spd, jerk: mc.jerk, res });
        const q = quality2(an, sens || 'normal');
        resolve({ step: STEP, q: q.q, rank: q.rank, bad: q.bad, smooth: q.smooth, why: q.why, n, mode, full: true });
      });
    });
  }
  const promise = runMode(0);
  return {
    promise,
    cancel() { cancelled = true; try { p.kill(); } catch (e) {} },
    pause() { paused = true; try { p.stdout.pause(); } catch (e) {} },
    resume() { paused = false; try { p.stdout.resume(); } catch (e) {} }
  };
}
module.exports.analyzeFull = analyzeFull;
module.exports.WHY = WHY;
module.exports._test = { motionCurves, quality2, residual };
