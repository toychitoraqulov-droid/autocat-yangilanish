'use strict';
// ffmpeg / ffprobe helpers
const { spawn } = require('child_process');

function unasar(p) {
  // electron-builder unpacks binaries next to app.asar
  return p.replace('app.asar' + require('path').sep, 'app.asar.unpacked' + require('path').sep)
          .replace('app.asar/', 'app.asar.unpacked/');
}

function bins() {
  let ff = process.env.FFMPEG_PATH, fp = process.env.FFPROBE_PATH;
  if (!ff) { try { ff = unasar(require('ffmpeg-static')); } catch (e) { ff = 'ffmpeg'; } }
  if (!fp) { try { fp = unasar(require('ffprobe-static').path); } catch (e) { fp = 'ffprobe'; } }
  return { ffmpeg: ff, ffprobe: fp };
}

function run(cmd, args, opts) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, Object.assign({ windowsHide: true }, opts || {}));
    const out = [], err = [];
    p.stdout.on('data', d => out.push(d));
    p.stderr.on('data', d => err.push(d));
    p.on('error', reject);
    p.on('close', code => {
      if (code === 0) resolve(Buffer.concat(out));
      else reject(new Error(cmd + ' xato (' + code + '): ' + Buffer.concat(err).toString().slice(-800)));
    });
  });
}

function parseRate(s) {
  if (!s) return 0;
  const [a, b] = String(s).split('/').map(Number);
  return b ? a / b : a;
}

async function probe(file) {
  const { ffprobe } = bins();
  const buf = await run(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file]);
  const j = JSON.parse(buf.toString());
  const v = (j.streams || []).find(s => s.codec_type === 'video');
  const a = (j.streams || []).find(s => s.codec_type === 'audio');
  if (!v) throw new Error('Video oqim topilmadi: ' + file);
  let w = v.width, h = v.height;
  const rot = ((v.side_data_list || []).find(x => x.rotation !== undefined) || {}).rotation;
  const tagRot = v.tags && v.tags.rotate ? Number(v.tags.rotate) : 0;
  const r = Math.abs(rot !== undefined ? rot : tagRot) % 180;
  if (r === 90) { const t = w; w = h; h = t; }
  const duration = Number(j.format.duration || v.duration || 0);
  return {
    file,
    name: require('path').basename(file),
    duration,
    width: w,
    height: h,
    fps: parseRate(v.avg_frame_rate) || parseRate(v.r_frame_rate) || 25,
    vcodec: v.codec_name,
    hasAudio: !!a
  };
}

async function probeAudio(file) {
  const { ffprobe } = bins();
  const buf = await run(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file]);
  const j = JSON.parse(buf.toString());
  if (!(j.streams || []).some(s => s.codec_type === 'audio')) throw new Error('Bu faylda ovoz topilmadi: ' + file);
  return { duration: Number(j.format.duration || 0) };
}

// mono float32 PCM of the first `seconds` seconds
async function extractAudio(file, seconds, rate, start) {
  const { ffmpeg } = bins();
  const buf = await run(ffmpeg, ['-v', 'error', ...(start > 0 ? ['-ss', String(start)] : []), '-i', file, '-t', String(seconds), '-vn', '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'],
    { maxBuffer: 1 << 30 });
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength - (buf.byteLength % 4));
  return new Float32Array(ab);
}

module.exports = { bins, run, probe, probeAudio, extractAudio, parseRate };
