// Merge the rows read from overlapping frames into one statement (oldest → newest).
// A frame lists rows newest-first; consecutive frames overlap, so each new frame is aligned on the tail of the
// running list. Rows cut at a frame edge may lack a time or an amount; later frames fill those in.
import { amtEq, nameSim, mins } from './text.js';

const empty = (r) => !r.dir && !r.time && r.amount == null && !r.name;
const compatible = (m, r) => {
  if (m.dir && r.dir && m.dir !== r.dir) return false;
  if (m.time && r.time && m.time !== r.time) return false;
  if (m.amount != null && r.amount != null && !amtEq(m.amount, r.amount)) return false;
  if (!m.partial && !r.partial && m.name && r.name && nameSim(m.name, r.name) < 0) return false;
  return true;
};
const strong = (m, r) => m.time && r.time && m.amount != null && r.amount != null && m.time === r.time && amtEq(m.amount, r.amount);
const weak = (m, r) => !strong(m, r) && ((m.amount != null && r.amount != null && amtEq(m.amount, r.amount)) || (m.time && r.time && m.time === r.time));

/**
 * frames: [{ name, t, rows: [{dir,label,name,time,amount,partial,unclear}] }] in any order (sorted by t here).
 * Returns { rows, gaps, thin, incomplete, timeOrderBreaks }.
 */
export function stitch(frames) {
  const sorted = [...frames].sort((a, b) => a.t - b.t);
  const master = [];
  const gaps = [], thin = [];
  for (const f of sorted) {
    const seq = [...(f.rows || [])].reverse().filter((r) => !empty(r)).map((r) => ({ ...r, frames: [f.name], secs: [f.t] }));
    if (!seq.length) continue; // not the list (control centre, another app)
    if (!master.length) { master.push(...seq.map((r) => ({ ...r, obs: 1 }))); continue; }
    let L = 0;
    for (let len = Math.min(master.length, seq.length); len >= 1; len--) {
      const tail = master.slice(master.length - len);
      let ok = true, s = 0, w = 0;
      for (let i = 0; i < len; i++) {
        if (!compatible(tail[i], seq[i])) { ok = false; break; }
        if (strong(tail[i], seq[i])) s++; else if (weak(tail[i], seq[i])) w++;
      }
      if (ok && (s >= 1 || len === 1 || w >= 2) && s + w >= Math.min(2, len)) {
        L = len;
        if (s < 2) thin.push({ frame: f.name, t: f.t, overlap: len, strong: s });
        break;
      }
    }
    if (!L) gaps.push({ frame: f.name, t: f.t, after: master.length, prevT: master.at(-1)?.secs?.at(-1) ?? null });
    for (let i = 0; i < seq.length; i++) {
      if (i < L) {
        const m = master[master.length - L + i], r = seq[i];
        for (const k of ['dir', 'label', 'name', 'time', 'amount']) if (m[k] == null && r[k] != null) m[k] = r[k];
        m.obs++; m.frames.push(f.name); m.secs.push(f.t);
        if (!r.partial && !(r.unclear || []).length) m.partial = false;
      } else master.push({ ...seq[i], obs: 1 });
    }
  }
  // A missed seam (the reader transcribed the same rows differently in two frames) appends a second copy of a
  // run of rows. Collapse any later run of ≥3 rows that repeats an earlier run (same time + amount + direction).
  const repeats = dedupeRepeats(master);
  const rows = master.map((r, i) => ({ vi: i, ...r, t: mins(r.time), sec: Math.min(...r.secs) }));
  let timeOrderBreaks = 0;
  for (let i = 1; i < rows.length; i++) if (rows[i].t != null && rows[i - 1].t != null && rows[i].t < rows[i - 1].t) timeOrderBreaks++;
  return { rows, gaps, thin, repeats, incomplete: rows.filter((r) => r.t == null || r.amount == null || !r.dir), timeOrderBreaks };
}

const sig = (r) => (r.time && r.amount != null ? `${r.dir || '?'}|${r.time}|${r.amount}` : null);
function dedupeRepeats(master, { minRun = 3, window = 60 } = {}) {
  let removed = 0;
  for (let j = 1; j < master.length; j++) {
    const s0 = sig(master[j]);
    if (!s0) continue;
    for (let i = Math.max(0, j - window); i < j; i++) {
      if (sig(master[i]) !== s0) continue;
      let k = 0;
      while (j + k < master.length && i + k < j && sig(master[i + k]) && sig(master[i + k]) === sig(master[j + k])) k++;
      if (k >= minRun) {
        for (let m = 0; m < k; m++) { // keep the earlier copy; merge what the later one saw
          const a = master[i + m], b = master[j + m];
          a.obs += b.obs; a.frames.push(...b.frames); a.secs.push(...b.secs);
          for (const key of ['name', 'label']) if (a[key] == null && b[key] != null) a[key] = b[key];
        }
        master.splice(j, k);
        removed += k;
        j--;
        break;
      }
    }
  }
  return removed;
}

/**
 * Apply amounts re-read from neighbouring frames to rows whose amount was hidden.
 * reads: [{ t, rows }] (extra frames). A hidden row takes an amount only when two reads agree (or one read
 * when only one extra frame showed the row at all). Returns the number of rows repaired.
 */
export function applyRecovered(rows, reads) {
  let fixed = 0;
  for (const m of rows.filter((r) => r.amount == null && r.time && r.dir)) {
    const seen = [];
    for (const f of reads) {
      for (const r of f.rows || []) {
        if (r.amount == null || r.time !== m.time || (r.dir && m.dir && r.dir !== m.dir)) continue;
        if (m.name && r.name && nameSim(m.name, r.name) < 0) continue;
        if (!m.name && !r.name) continue;
        seen.push({ amount: r.amount, t: f.t });
      }
    }
    if (!seen.length) continue;
    const counts = new Map();
    for (const s of seen) counts.set(s.amount, (counts.get(s.amount) || 0) + 1);
    const [best, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (n >= 2 || seen.length === 1) {
      m.amount = best;
      m.recovered = { sec: seen.find((s) => s.amount === best).t, reads: n };
      fixed++;
    }
  }
  return fixed;
}
