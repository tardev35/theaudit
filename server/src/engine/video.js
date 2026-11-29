// Statement screen-recording → the frames worth reading.
// The list scrolls under a sticky header and a fixed floating button, so instead of sampling every N seconds we
// track the scroll (track-worker.js) and pick frames so every row is seen at least twice; seams and hidden
// amounts are repaired later by extracting more frames around a time (extractFrames).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { config } from '../config.js';
import { HttpError } from '../http.js';

const TRACK_FPS = 10;
const TRACK_SCALE = 6; // downscale factor for tracking
const OUT_WIDTH = 640; // JPEG width handed to Claude (≈ 1.2k tokens per frame)

const CANCELLED = () => new HttpError(499, 'ยกเลิกแล้ว');

/** Run ffmpeg/ffprobe; `signal` (AbortSignal) kills the child at once so a cancelled job does not wait for the step to end. */
function run(bin, args, { collect = true, maxBuffer = 512 * 1024 * 1024, signal = null } = {}) {
  if (signal?.aborted) return Promise.reject(CANCELLED());
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { windowsHide: true, signal: signal || undefined });
    const out = [], err = [];
    let size = 0;
    p.stdout.on('data', (c) => {
      if (!collect) return;
      size += c.length;
      if (size > maxBuffer) { p.kill(); reject(new Error('ffmpeg output too large')); return; }
      out.push(c);
    });
    p.stderr.on('data', (c) => err.length < 50 && err.push(c));
    p.on('error', (e) => reject(e.name === 'AbortError' ? CANCELLED() : e.code === 'ENOENT' ? new HttpError(503, `ไม่พบโปรแกรม ${path.basename(bin)} บนเซิร์ฟเวอร์ (ตั้งค่า FFMPEG_PATH)`) : e));
    p.on('close', (code) => (signal?.aborted ? reject(CANCELLED()) : code ? reject(new Error(`${path.basename(bin)} exited ${code}: ${Buffer.concat(err).toString().slice(-400)}`)) : resolve(Buffer.concat(out))));
  });
}

let ffmpegMajor = 0;
export async function ffmpegAvailable() {
  try {
    const out = (await run(config.ffmpegPath, ['-version'])).toString();
    ffmpegMajor = Number((out.match(/ffmpeg version (?:n)?(\d+)/) || [])[1]) || 0;
    return true;
  } catch {
    return false;
  }
}
// ffmpeg ≥ 5.1 renamed -vsync to -fps_mode (and 7+ dropped -vsync); Ubuntu 22.04 ships 4.4
const vfrArgs = () => (ffmpegMajor && ffmpegMajor < 5 ? ['-vsync', 'vfr'] : ['-fps_mode', 'vfr']);

export async function probe(video) {
  const out = await run(config.ffprobePath, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate:format=duration', '-of', 'json', video]);
  const j = JSON.parse(out.toString());
  const s = j.streams?.[0];
  if (!s) throw new HttpError(400, 'อ่านไฟล์วิดีโอไม่ได้ — ต้องเป็นไฟล์วิดีโอ (mp4/mov)');
  const [a, b] = String(s.avg_frame_rate || '30/1').split('/').map(Number);
  return { width: s.width, height: s.height, fps: b ? a / b : a, duration: Number(j.format?.duration || 0) };
}

/** Crop geometry of the transaction list for a phone recording; overridable per job. */
export function defaultGeometry(width, height) {
  return {
    listY: Math.round(height * 0.227), // below the sticky date header
    listH: Math.round(height * 0.74),
    trackW: Math.round(width * 0.68), // left part: avoids the floating button and the amount column
    headerMargin: Math.round(height * 0.02),
  };
}

function decodeTrack(video, g, signal) {
  const W = Math.round(g.trackW / TRACK_SCALE), H = Math.round(g.listH / TRACK_SCALE);
  return run(config.ffmpegPath, ['-v', 'error', '-i', video, '-vf', `fps=${TRACK_FPS},crop=${g.trackW}:${g.listH}:0:${g.listY},scale=${W}:${H},format=gray`, '-f', 'rawvideo', '-'], { signal })
    .then((buf) => ({ buf, W, H }));
}

function track(buf, W, H, signal) {
  if (signal?.aborted) return Promise.reject(CANCELLED());
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./track-worker.js', import.meta.url), { workerData: { buf, W, H, fps: TRACK_FPS } });
    const onAbort = () => { w.terminate(); reject(CANCELLED()); };
    signal?.addEventListener('abort', onAbort, { once: true });
    const done = () => signal?.removeEventListener('abort', onAbort);
    w.once('message', (m) => { done(); resolve(m); w.terminate(); });
    w.once('error', (e) => { done(); reject(e); });
    w.once('exit', (code) => { done(); if (code && !signal?.aborted) reject(new Error(`track worker exited ${code}`)); });
  });
}

/**
 * Extract the list area of the video at the given times (quantised to 0.1 s) as JPEGs in one ffmpeg pass.
 * Returns [{ t, file }] in time order. `prefix` separates the first pass ('f') from repairs ('x').
 */
export async function extractFrames(video, outDir, times, g, { prefix = 'f', width = OUT_WIDTH, signal = null } = {}) {
  const idx = [...new Set(times.map((t) => Math.max(0, Math.round(t * TRACK_FPS))))].sort((a, b) => a - b);
  if (!idx.length) return [];
  fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const y0 = Math.max(0, g.listY - g.headerMargin);
  const out = [];
  // the select expression has a length limit, so extract in batches of frames
  const BATCH = 20;
  for (let b = 0; b < idx.length; b += BATCH) {
    const part = idx.slice(b, b + BATCH);
    const pattern = path.join(outDir, `${prefix}_b${b}_%04d.jpg`);
    const select = part.map((i) => `eq(n\\,${i})`).join('+');
    await run(config.ffmpegPath, ['-v', 'error', '-y', '-i', video, '-vf', `fps=${TRACK_FPS},select='${select}',crop=iw:${g.listH + g.headerMargin}:0:${y0},scale=${width}:-1`, ...vfrArgs(), '-q:v', '3', pattern], { collect: false, signal });
    for (const [k, i] of part.entries()) {
      const tmp = path.join(outDir, `${prefix}_b${b}_${String(k + 1).padStart(4, '0')}.jpg`);
      if (!fs.existsSync(tmp)) continue; // past the end of the video
      const t = i / TRACK_FPS;
      const file = path.join(outDir, `${prefix}${String(b + k).padStart(3, '0')}_t${t.toFixed(1)}.jpg`);
      fs.renameSync(tmp, file);
      out.push({ t, file, name: path.basename(file) });
    }
  }
  return out;
}

/**
 * First pass: track the scroll and export the picked frames.
 * Returns { info, geometry, picks: [{t, file, name}], tracking: {frames, totalScroll, backwards} }.
 */
export async function pickFrames(video, outDir, geometryOverride, { signal = null } = {}) {
  const info = await probe(video);
  if (!info.width || info.duration <= 0) throw new HttpError(400, 'วิดีโอไม่มีภาพหรือความยาวเป็น 0');
  if (info.duration > 1800) throw new HttpError(400, 'วิดีโอยาวเกิน 30 นาที — ตัดเป็นช่วงสั้นลง');
  const g = { ...defaultGeometry(info.width, info.height), ...(geometryOverride || {}) };
  const { buf, W, H } = await decodeTrack(video, g, signal);
  const tracking = await track(buf, W, H, signal);
  const picks = await extractFrames(video, outDir, tracking.picks.map((p) => p.t), g, { prefix: 'f', signal });
  return { info, geometry: g, picks, tracking: { frames: tracking.frames, totalScroll: tracking.totalScroll * TRACK_SCALE, backwards: tracking.backwards } };
}

/** Downscale a photo with ffmpeg (no image library on the server); returns the output path. */
export async function shrinkImage(src, dest, maxWidth = 1400) {
  await run(config.ffmpegPath, ['-v', 'error', '-y', '-i', src, '-vf', `scale='min(${maxWidth},iw)':-2`, '-q:v', '4', dest], { collect: false });
  return dest;
}
