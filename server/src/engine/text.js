// Small text/number helpers shared by the engine (times as minutes, phone masks, Thai name similarity, PII masking).

export const digits = (s) => String(s ?? '').replace(/[^0-9?]/g, '');
export const mins = (hhmm) => { const m = String(hhmm ?? '').match(/(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
export const minsSec = (s) => { const m = String(s ?? '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/); return m ? +m[1] * 60 + +m[2] + (+m[3] || 0) / 60 : null; };
export const hhmm = (s) => { const m = String(s ?? '').match(/(\d{1,2}):(\d{2})/); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null; };
export const fmtMins = (m) => (m == null ? null : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`);
export const amtEq = (a, b) => a != null && b != null && Math.abs(a - b) < 0.005;
export const round2 = (n) => Math.round(n * 100) / 100;
export const isPhone = (s) => /^0\d{9}$/.test(String(s ?? ''));
export const last4 = (s) => { const d = String(s ?? '').replace(/\D/g, ''); return d.length >= 4 ? d.slice(-4) : null; };
export const num = (x) => { const n = Number(String(x ?? '').replace(/[^0-9.-]/g, '')); return Number.isFinite(n) ? n : null; };

// phone patterns keep '?' (unreadable) and '*' (masked on e-slips, e.g. "09*-***-7263") as wildcards
const phonePat = (s) => String(s ?? '').replace(/[^0-9?*]/g, '');
export function phoneEq(a, b) {
  const x = phonePat(a), y = phonePat(b);
  if (x.length !== 10 || y.length !== 10) return false;
  let known = 0;
  for (let i = 0; i < 10; i++) {
    const wild = '?*'.includes(x[i]) || '?*'.includes(y[i]);
    if (!wild && x[i] !== y[i]) return false;
    if (!wild) known++;
  }
  return known >= 4;
}

const normName = (s) => String(s ?? '').replace(/\*+/g, '').replace(/\s+/g, ' ').trim();
function nameParts(s) { const [first = '', last = ''] = normName(s).split(' '); return { first, init: last[0] || '' }; }
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
/** 2 = same first name (±1 char) and same surname initial · 1 = first name close · 0 = unknown · -1 = different. */
export function nameSim(a, b) {
  if (!a || !b) return 0;
  const p = nameParts(a), q = nameParts(b);
  if (!p.first || !q.first) return 0;
  const d = lev(p.first, q.first);
  const tol = Math.max(1, Math.floor(Math.min(p.first.length, q.first.length) / 5));
  if (d <= tol) return p.init && q.init && p.init !== q.init ? 1 : 2;
  return -1;
}

/** "สมชาย ใจดี" → "สมชาย ใ***" (the way the TrueMoney app shows names). */
export function maskName(full) {
  const s = normName(full);
  if (!s || s === '-') return null;
  const [first, last = ''] = s.split(' ');
  return last ? `${first} ${last[0]}***` : first;
}

/** Free text that may quote a phone number: keep the last 4 digits only. */
export const safeText = (s) => String(s ?? '')
  .replace(/\([^()]*0\d[\d-]{8,}[^()]*\)/g, '')
  .replace(/0\d[\d-]{8,}/g, (m) => `*${m.replace(/\D/g, '').slice(-4)}`)
  .replace(/\s{2,}/g, ' ').trim().slice(0, 160) || null;

/** Run `fn` over items with at most `limit` in flight; results keep the input order. */
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}
