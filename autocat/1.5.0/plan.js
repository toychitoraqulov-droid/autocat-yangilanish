'use strict';
// v1.5 kesish rejasi — oddiy va aniq:
//  - Kameralar navbat bilan kesiladi: V1 → V2 → V3 → V1 ... (kamera soni farq qilmaydi).
//  - Har bir kadr montajyor belgilagan oraliqda: "dan" (masalan 5 s) dan qisqa emas, "gacha" dan uzun emas.
//  - Navbatdagi kamerada yomon joy bo'lsa (yerga/shiftga qaragan, qaltiragan, qimirlagan, yurib ketayotgan,
//    oldiga odam kelgan) — u kamera o'tkazib yuboriladi, keyingisi olinadi.
//  - Kesim yomon joy boshlanishidan OLDIN tushadi (tahlil yomon joyni 0.5 s kengaytiradi).
//  - V1 timeline'da o'zgarmaydi: V1 navbati kelganda ustidagi kameralar bo'lagi olib tashlanadi, xolos.
function rng(seed) { let x = (seed * 9301 + 49297) % 233280; if (x <= 0) x = 12345; return () => { x = (x * 9301 + 49297) % 233280; return x / 233280; }; }
function coverEnd(cam, t) { for (const c of cam.clips) if (c.s <= t + 0.02 && c.e > t + 0.05) return c.e; return -1; }
function nextStart(cams, t) { let b = -1; for (const c of cams) for (const k of c.clips) if (k.s > t + 0.02 && (b < 0 || k.s < b)) b = k.s; return b; }
function ix(cam, x) { return Math.floor(x / cam.step + 1e-6); }
// t dan boshlab kamera qachongacha toza (yomon kadrsiz) turadi
function usableEnd(cam, t, e) {
  if (!cam.bad) return e;
  for (let x = t; x < e - 1e-6; x += cam.step) if (cam.bad[ix(cam, x)]) return Math.max(t, x);
  return e;
}
function badShare(cam, t, e) {
  if (!cam.bad || e <= t) return 0;
  let s = 0, n = 0; for (let x = t; x < e - 1e-6; x += cam.step) { n++; if (cam.bad[ix(cam, x)]) s++; }
  return n ? s / n : 0;
}

function plan(cams, rs, re, o) {
  const rnd = rng(o.seed || 1), segs = [], K = cams.length;
  const minL = Math.max(0.5, o.minL), maxL = Math.max(minL, o.maxL);
  // navbat asosiy kameradan boshlanadi (tanlanmagan bo'lsa — eng pastki trekdan)
  let next = Math.max(0, cams.findIndex(c => c.idx === o.mainIdx));
  let t = rs, guard = 0, badUsed = 0, shortUsed = 0;
  while (t < re - 0.05 && guard++ < 200000) {
    const len = Math.min(minL + rnd() * (maxL - minL), re - t);
    let pick = null;
    // 1) navbat bo'yicha birinchi mos kamera: kamida minL soniya toza
    for (let k = 0; k < K && !pick; k++) {
      const i = (next + k) % K, c = cams[i], ce = coverEnd(c, t);
      if (ce < 0) continue;
      const need = Math.min(minL, ce - t, re - t);            // klip/oraliq oxirida qisqaroq bo'lishi mumkin
      const ue = usableEnd(c, t, Math.min(ce, t + len, re));
      if (ue - t >= need - 1e-3) pick = { i, e: ue };
    }
    // 2) hech qaysi kamera minL toza bermasa — eng uzun toza bo'lagi bor kamera, lekin kamida minL ning yarmi
    //    (va 2 s dan kam emas): "lip-lip" etgan juda qisqa kadrlar bo'lmasin
    if (!pick) {
      const floor = Math.max(2, minL * 0.5);
      for (let k = 0; k < K && !pick; k++) {
        const i = (next + k) % K, c = cams[i], ce = coverEnd(c, t); if (ce < 0) continue;
        const ue = usableEnd(c, t, Math.min(ce, t + len, re));
        if (ue - t >= Math.min(floor, ce - t, re - t) - 1e-3) pick = { i, e: ue };
      }
      if (pick) shortUsed++;
    }
    // 3) hamma kamera yomon — navbat saqlanadi, kadr to'liq uzunlikda; yomon kadri ancha kam kamera afzal
    if (!pick) {
      let best = null;
      for (let k = 0; k < K; k++) {
        const i = (next + k) % K, c = cams[i], ce = coverEnd(c, t); if (ce < 0) continue;
        const e = Math.min(ce, t + Math.max(len, minL), re), b = badShare(c, t, e);
        if (!best || b < best.b - 0.15) best = { i, e, b };
      }
      if (best) { pick = best; pick.bad = 1; badUsed++; }
    }
    if (!pick) { const nx = nextStart(cams, t); if (nx < 0 || nx >= re) break; t = nx; continue; }
    let e = pick.e;
    // oraliq oxirida minL dan kam qolsa — shu kadr oxirigacha cho'ziladi (toza bo'lsa)
    if (re - e < minL * 0.5 && coverEnd(cams[pick.i], t) >= re - 0.05 && (pick.bad || usableEnd(cams[pick.i], e, re) >= re - 0.05)) e = re;
    if (e - t < 0.1) { t += 0.5; continue; }
    const last = segs[segs.length - 1];
    if (last && last.cam === pick.i && Math.abs(last.e - t) < 0.01) last.e = e;
    else segs.push({ s: t, e, cam: pick.i, bad: pick.bad ? 1 : 0 });
    next = (pick.i + 1) % K; t = e;
  }
  segs.badUsed = badUsed; segs.shortUsed = shortUsed;
  return segs;
}
module.exports = { plan, rng };
