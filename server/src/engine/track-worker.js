// Worker thread: estimate the vertical scroll between consecutive grayscale frames and pick the frames to read.
// Kept off the main thread because it is a few seconds of pure arithmetic per video.
import { parentPort, workerData } from 'node:worker_threads';

const { buf, W, H, fps } = workerData;
const n = Math.floor(buf.length / (W * H));
const frame = (i) => buf.subarray(i * W * H, (i + 1) * W * H);
const MAXD = Math.round(H * 0.3);

function shift(a, b) {
  let best = 0, bestCost = Infinity;
  for (let d = -MAXD; d <= MAXD; d++) {
    const y0 = Math.max(0, d), y1 = Math.min(H, H + d);
    if (y1 - y0 < H * 0.4) continue;
    let cost = 0, cnt = 0;
    for (let y = y0; y < y1; y++) {
      const ra = (y - d) * W, rb = y * W;
      for (let x = 0; x < W; x += 2) { cost += Math.abs(a[ra + x] - b[rb + x]); cnt++; }
    }
    cost /= cnt;
    if (cost < bestCost) { bestCost = cost; best = d; }
  }
  return { d: best, cost: bestCost };
}
function sharp(a) {
  let s = 0;
  for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) s += Math.abs(a[y * W + x] - a[(y - 1) * W + x]);
  return s / (W * (H - 1));
}

const off = [0], sh = [sharp(frame(0))];
let backwards = 0;
for (let i = 1; i < n; i++) {
  const r = shift(frame(i - 1), frame(i));
  off.push(off[i - 1] + r.d);
  sh.push(sharp(frame(i)));
}
const total = off[n - 1] || 0;
const dir = Math.sign(total) || 1;
const pos = off.map((o) => o * dir);
for (let i = 1; i < n; i++) if ((off[i] - off[i - 1]) * dir < -3) backwards++;

// every time the list has moved ~45% of the visible area, keep the sharpest nearby frame → each row seen ≥2 times
const STEP = Math.round(H * 0.45);
const picks = [0];
let target = STEP;
for (;;) {
  const firstPast = pos.findIndex((p, i) => i > picks.at(-1) && p >= target);
  if (firstPast < 0) break;
  let best = firstPast, bestScore = -Infinity;
  for (let i = Math.max(picks.at(-1) + 1, firstPast - 4); i <= Math.min(n - 1, firstPast + 1); i++) {
    if (pos[i] < pos[picks.at(-1)] + STEP * 0.6) continue;
    const speed = Math.abs(off[i] - (off[i - 1] ?? off[i]));
    const score = sh[i] - speed * 0.15;
    if (score > bestScore) { bestScore = score; best = i; }
  }
  picks.push(best);
  target = pos[best] + STEP;
}
if (n > 0 && picks.at(-1) !== n - 1) picks.push(n - 1);

parentPort.postMessage({
  frames: n,
  totalScroll: Math.abs(total),
  backwards,
  picks: picks.map((i) => ({ index: i, t: +(i / fps).toFixed(1), progress: pos[i], sharp: +sh[i].toFixed(2) })),
});
