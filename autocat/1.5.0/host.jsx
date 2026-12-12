// AUTO CAT - Premiere Pro ExtendScript (ES3). Hammasi Premiere ichida: eksport yo'q.
var AC_TICKS = 254016000000;

function ac_pad(n) { return (n < 10 ? "0" : "") + n; }
function ac_tc(sec, fps, df) {
    var nom = Math.round(fps), fn = Math.round(sec * fps);
    if (df && (nom === 30 || nom === 60)) {
        var drop = nom === 30 ? 2 : 4, per10 = nom * 600 - drop * 9, perMin = nom * 60 - drop;
        var d = Math.floor(fn / per10), m = fn % per10;
        fn += drop * 9 * d + (m > drop ? drop * Math.floor((m - drop) / perMin) : 0);
    }
    var ff = fn % nom, ss = Math.floor(fn / nom) % 60, mm = Math.floor(fn / (nom * 60)) % 60, hh = Math.floor(fn / (nom * 3600));
    var sep = df ? ";" : ":";
    return ac_pad(hh) + sep + ac_pad(mm) + sep + ac_pad(ss) + sep + ac_pad(ff);
}

function ac_tracks() {
    try {
        var s = app.project.activeSequence;
        if (!s) return "ERR:Sequence ochilmagan. Timeline'ni oching.";
        var out = "OK|" + s.name;
        for (var t = 0; t < s.videoTracks.numTracks; t++) {
            var tr = s.videoTracks[t], n = tr.clips.numItems, sel = 0, nm = "";
            for (var k = 0; k < n; k++) { var c = tr.clips[k]; if (c.isSelected()) { sel++; if (!nm) nm = c.name; } }
            if (!nm && n) nm = tr.clips[0].name;
            out += "\n" + t + "|" + n + "|" + nm + "|" + sel;
        }
        return out;
    } catch (e) { return "ERR:" + e; }
}
function ac_selRange(s) {
    var mn = 1e12, mx = -1, n = 0, t, i, c;
    for (t = 0; t < s.videoTracks.numTracks; t++) {
        var tr = s.videoTracks[t];
        for (i = 0; i < tr.clips.numItems; i++) { c = tr.clips[i]; if (c.isSelected()) { n++; if (c.start.seconds < mn) mn = c.start.seconds; if (c.end.seconds > mx) mx = c.end.seconds; } }
    }
    return n ? { s: mn, e: mx } : null;
}

function ac_info(idxCsv, useSel) {
    try {
        var s = app.project.activeSequence;
        if (!s) return "ERR:Sequence ochilmagan";
        var idxs = idxCsv.split(","), lo = 1e12, hi = 0, lines = "", i, j;
        for (i = 0; i < idxs.length; i++) {
            var ti = parseInt(idxs[i], 10), tr = s.videoTracks[ti];
            for (j = 0; j < tr.clips.numItems; j++) {
                var c = tr.clips[j], mp = "";
                if (useSel === "1" && !c.isSelected()) continue;
                try { mp = c.projectItem.getMediaPath(); } catch (e0) {}
                lines += "\n" + ti + "\t" + c.start.seconds + "\t" + c.end.seconds + "\t" + c.inPoint.seconds + "\t" + mp;
                if (c.start.seconds < lo) lo = c.start.seconds; if (c.end.seconds > hi) hi = c.end.seconds;
            }
        }
        if (hi <= lo) return "ERR:Timeline'da hech qanday klip belgilanmagan. V1, V2, V3… kliplarini belgilang (yoki 'Faqat belgilangan kliplar' belgisini o'chiring).";
        return "OK|" + lo + "|" + hi + lines;
    } catch (e) { return "ERR:" + e; }
}

// p = "idx1,idx2|s,e,ti;s,e,ti;..."  — shu sequence ichida kesadi, ovozga tegmaydi
function ac_apply(p) {
    try {
        var parts = p.split("|"), idxs = parts[0].split(","), sp = parts[1].split(";"), onlySel = parts[2] === "1", i, j, k, segs = [];
        for (i = 0; i < sp.length; i++) { var q3 = sp[i].split(","); if (q3.length === 3) segs.push({ s: parseFloat(q3[0]), e: parseFloat(q3[1]), ti: parseInt(q3[2], 10) }); }
        if (!segs.length) return "ERR:Reja bo'sh";
        var s = app.project.activeSequence;
        if (!s) return "ERR:Sequence ochilmagan";
        var rs = segs[0].s, re = segs[segs.length - 1].e;
        var cams = [];
        for (i = 0; i < idxs.length; i++) {
            var ti = parseInt(idxs[i], 10), tr = s.videoTracks[ti], cl = [];
            for (j = 0; j < tr.clips.numItems; j++) { if (onlySel && !tr.clips[j].isSelected()) continue; cl.push({ s: tr.clips[j].start.seconds, e: tr.clips[j].end.seconds }); }
            if (cl.length) cams.push({ idx: ti, clips: cl });
        }
        var up = [];
        for (i = 0; i < cams.length; i++) if (cams[i].idx !== 0) up.push(cams[i]);
        if (!up.length) return "ERR:V1 dan boshqa kamera treki (V2, V3...) yo'q.";
        app.enableQE();
        var q = qe.project.getActiveSequence();
        if (!q) return "ERR:QE sequence topilmadi.";
        function audioSig() {
            var g = "";
            for (var at = 0; at < s.audioTracks.numTracks; at++) { var ta = s.audioTracks[at]; g += at + ":" + ta.clips.numItems + ":"; for (var ak = 0; ak < ta.clips.numItems; ak++) g += Math.round(ta.clips[ak].start.seconds * 100) + "-" + Math.round(ta.clips[ak].end.seconds * 100) + ","; g += ";"; }
            return g;
        }
        var sigBefore = audioSig();
        function inSpan(cam, mid) { for (var sj = 0; sj < cam.clips.length; sj++) if (mid >= cam.clips[sj].s - 0.001 && mid <= cam.clips[sj].e + 0.001) return true; return false; }
        var unl = "yo'q";
        try {
            var vt, vc, at2, ac2;
            if (onlySel) {   // avval hamma belgilashni olib tashlaymiz, keyin faqat yuqori treklardagi belgilangan kliplarni tanlaymiz (V1 va ovoz bog'lanishi tegilmaydi)
                for (vt = 0; vt < s.videoTracks.numTracks; vt++) for (vc = 0; vc < s.videoTracks[vt].clips.numItems; vc++) s.videoTracks[vt].clips[vc].setSelected(false, true);
                for (at2 = 0; at2 < s.audioTracks.numTracks; at2++) for (ac2 = 0; ac2 < s.audioTracks[at2].clips.numItems; ac2++) s.audioTracks[at2].clips[ac2].setSelected(false, true);
            }
            for (i = 0; i < up.length; i++) { var utr = s.videoTracks[up[i].idx]; for (j = 0; j < utr.clips.numItems; j++) { var uc0 = utr.clips[j], um = (uc0.start.seconds + uc0.end.seconds) / 2; if (!onlySel || inSpan(up[i], um)) uc0.setSelected(true, true); } }
            s.unlinkSelection(); unl = "ha";
            for (i = 0; i < up.length; i++) { var utr2 = s.videoTracks[up[i].idx]; for (j = 0; j < utr2.clips.numItems; j++) utr2.clips[j].setSelected(false, true); }
        } catch (eu) {}

        var fps = AC_TICKS / parseFloat(s.timebase), zp = parseFloat(s.zeroPoint) / AC_TICKS;
        function countClips(ti) { return s.videoTracks[ti].clips.numItems; }
        function tcFor(sec, v) { return ac_tc(sec + (v < 2 ? zp : 0), fps, v % 2 === 1); }
        var cuts = [], last = -1;
        for (i = 0; i < segs.length; i++) { if (Math.abs(segs[i].s - last) > 0.01) cuts.push(segs[i].s); cuts.push(segs[i].e); last = segs[i].e; }
        var uc = [];
        for (i = 0; i < cuts.length; i++) if (!uc.length || Math.abs(cuts[i] - uc[uc.length - 1]) > 0.01) uc.push(cuts[i]);
        cuts = uc;

        var variant = -1, ci, tIdx = up[0].idx;
        for (ci = 0; ci < cuts.length && variant < 0; ci++) {
            var tt = cuts[ci], inside = false;
            for (j = 0; j < up[0].clips.length; j++) if (up[0].clips[j].s + 0.5 < tt && up[0].clips[j].e - 0.5 > tt) inside = true;
            if (!inside) continue;
            for (var v = 0; v < 4 && variant < 0; v++) {
                var n0 = countClips(tIdx);
                try { q.getVideoTrackAt(tIdx).razor(tcFor(tt, v)); } catch (er) {}
                if (countClips(tIdx) > n0) variant = v;
            }
        }
        if (variant < 0) return "ERR:Razor ishlamadi (timecode formati mos kelmadi). Hech narsa o'zgarmadi.";
        for (ci = 0; ci < cuts.length; ci++) {
            for (i = 0; i < up.length; i++) {
                var onClip = false;
                for (j = 0; j < up[i].clips.length; j++) if (up[i].clips[j].s + 0.04 < cuts[ci] && up[i].clips[j].e - 0.04 > cuts[ci]) onClip = true;
                if (!onClip) continue;
                try { q.getVideoTrackAt(up[i].idx).razor(tcFor(cuts[ci], variant)); } catch (er2) {}
            }
        }
        var removed = 0;
        for (i = 0; i < up.length; i++) {
            var trk = s.videoTracks[up[i].idx];
            for (k = trk.clips.numItems - 1; k >= 0; k--) {
                var cc = trk.clips[k], mid = (cc.start.seconds + cc.end.seconds) / 2;
                if (!inSpan(up[i], mid)) continue;
                var want = -2;
                for (j = 0; j < segs.length; j++) if (mid >= segs[j].s - 0.001 && mid < segs[j].e + 0.001) { want = segs[j].ti; break; }
                if (want !== -2 && want !== up[i].idx) { try { cc.remove(false, false); removed++; } catch (er3) {} }
            }
        }
        var audioOk = (audioSig() === sigBefore) ? "ha" : "yo'q";
        return "OK|" + segs.length + "|" + variant + "|" + removed + "|" + audioOk + "|" + unl;
    } catch (e) { return "ERR:" + e + (e.line ? " (satr " + e.line + ")" : ""); }
}

// ================= OVOZLI SINXRON =================
