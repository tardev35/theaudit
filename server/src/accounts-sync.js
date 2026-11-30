// Sync Master Mapping (accounts) with the TrueWallet accounts PEDPRO has per brand ("จัดการธนาคาร").
// Rules (agreed with the user 29–30 Nov 2026):
//   ถอน+ฝาก เปิด = หลัก · เปิดด้านเดียว = สำรอง · ปิดทั้งคู่ = ห้ามใช้ · ไม่พบใน PEDPRO = ห้ามใช้
//   a wallet that moved to another brand overnight keeps its row (brand changes, nickname/notes stay); a wallet active in two
//   brands gets one row with brand "A / B"; brands this PEDPRO login cannot see are never touched. Only TrueWallet rows map.
import { db, brandResolver, logActivity, setSetting, getSetting } from './db.js';
import { HttpError } from './http.js';
import { fetchPedproAccounts, pedproConfigured, pedproSessionStatus } from './pedpro.js';

const STATUS_RANK = ['ห้ามใช้', 'สำรอง', 'หลัก'];
const STAMP_SEG = /^PEDPRO \d{2}\/\d{2}\/\d{4}:/;
const last4 = (w) => String(w || '').replace(/\D/g, '').slice(-4);
const brandsOf = (text) => String(text || '').split('/').map((s) => s.trim()).filter(Boolean);
const todayStamp = () => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date());
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g('day')}/${g('month')}/${g('year')}`;
};

/** PEDPRO raw rows (all brands) → normalised rows with canonical theaudit brand codes. Unknown agent codes are kept upper-cased. */
export function normalizePedpro(raw, resolve = brandResolver()) {
  const rows = [];
  for (const [agent, { rows: list }] of Object.entries(raw.brands || {})) {
    const brand = resolve(agent) || agent.toUpperCase();
    for (const r of list) {
      rows.push({
        brand, agent_code: agent, kind: r.BankCode === 'TRUEW' ? 'wallet' : 'bank', bank_code: r.BankCode,
        account_no: String(r.BankAccNo || ''), account_name: String(r.BankAccName || '').trim(),
        dir: r.BankType === 'W' ? 'ถอน' : r.BankType === 'D' ? 'ฝาก' : String(r.BankType || ''),
        owner_type: r.AccType || '', active: r.IsActive === 'Y', grp: r.BankGroupName || '', sms_number: r.SmsNumber || '',
        remark: r.BankRemark || '', webhook: r.IsWebhook === 'Y', pedpro_id: r.Id ?? null,
      });
    }
  }
  return rows;
}

/**
 * Build the change plan for Master Mapping from normalised PEDPRO rows.
 * Returns { plan: [{ op: insert|move|update|note, ... }], brands: visible canonical brands }.
 */
export function planAccountSync(rows, existing, { stamp = todayStamp() } = {}) {
  const brands = [...new Set(rows.map((r) => r.brand))];
  const wallets = rows.filter((r) => r.kind === 'wallet');
  const byNo = new Map();
  for (const r of wallets) {
    const w = byNo.get(r.account_no) ?? { no: r.account_no, name: r.account_name, brands: new Map() };
    const b = w.brands.get(r.brand) ?? { out: null, in: null };
    if (r.dir === 'ถอน') b.out = r.active; else if (r.dir === 'ฝาก') b.in = r.active;
    w.brands.set(r.brand, b);
    byNo.set(r.account_no, w);
  }
  const statusOf = (b) => (b.out && b.in ? 'หลัก' : b.out || b.in ? 'สำรอง' : 'ห้ามใช้');
  const descOf = (b) => `ถอน ${b.out == null ? '-' : b.out ? 'เปิด' : 'ปิด'} / ฝาก ${b.in == null ? '-' : b.in ? 'เปิด' : 'ปิด'}`;
  const typeOf = (b) => { const on = [b.in && 'ฝาก', b.out && 'ถอน'].filter(Boolean); const cfg = [b.in != null && 'ฝาก', b.out != null && 'ถอน'].filter(Boolean); return (on.length ? on : cfg).join('+') || null; };
  const appendNote = (old, add) => [...String(old || '').split(' · ').filter((seg) => seg && !STAMP_SEG.test(seg)), add].join(' · ');
  const findRow = (brand, no) => existing.find((a) => last4(a.wallet) === no.slice(-4) && brandsOf(a.brand).includes(brand));

  const plan = [];
  const touched = new Set();
  for (const w of byNo.values()) {
    const activeBrands = [...w.brands].filter(([, b]) => b.out || b.in).map(([k]) => k);
    const handled = new Set();
    const planned = [];
    for (const [brand] of w.brands) {
      const row = findRow(brand, w.no);
      if (!row || touched.has(row.id)) continue;
      touched.add(row.id);
      for (const x of brandsOf(row.brand)) handled.add(x);
      const seen = brandsOf(row.brand).filter((x) => w.brands.has(x));
      const best = seen.map((x) => w.brands.get(x)).sort((p, q) => STATUS_RANK.indexOf(statusOf(q)) - STATUS_RANK.indexOf(statusOf(p)))[0];
      const status = statusOf(best);
      const desc = seen.map((x) => `${x}: ${descOf(w.brands.get(x))}`).join(', ');
      const entry = {
        op: row.status !== status || !row.owner ? 'update' : 'note', id: row.id, code: row.account_code, brand: row.brand, wallet: row.wallet,
        owner: row.owner || w.name, status, txn_type: typeOf(best), note: appendNote(row.note, `PEDPRO ${stamp}: ${desc}`), before: { status: row.status, brand: row.brand }, why: desc,
      };
      plan.push(entry);
      planned.push({ row, entry, activeHere: seen.some((x) => activeBrands.includes(x)) });
    }
    const missing = activeBrands.filter((x) => !handled.has(x));
    if (!missing.length) continue;
    const best = missing.map((x) => w.brands.get(x)).sort((p, q) => (q.out && q.in) - (p.out && p.in))[0];
    const desc = missing.map((x) => `${x}: ${descOf(w.brands.get(x))}`).join(', ');
    const idle = planned.find((p) => !p.activeHere);
    if (idle) {
      const from = idle.row.brand;
      Object.assign(idle.entry, {
        op: 'move', brand: missing.join(' / '), owner: idle.row.owner || w.name, status: statusOf(best), txn_type: typeOf(best),
        note: appendNote(idle.row.note, `PEDPRO ${stamp}: ย้ายจาก ${from} → ${missing.join(' / ')} (${desc})`), before: { status: idle.row.status, brand: from }, why: `ย้ายจาก ${from} · ${desc}`,
      });
    } else {
      const first = w.name.split(/\s+/)[0] || 'รอระบุ';
      plan.push({ op: 'insert', code: `TW-รอระบุ-${first}-${w.no.slice(-4)}`, brand: missing.join(' / '), wallet: `*${w.no.slice(-4)}`, owner: w.name, status: statusOf(best), txn_type: typeOf(best), note: `เพิ่มจาก PEDPRO ${stamp} (${desc})`, why: desc });
    }
  }
  // rows of visible brands that PEDPRO does not list at all
  for (const a of existing) {
    if (touched.has(a.id)) continue;
    const vis = brandsOf(a.brand).filter((x) => brands.includes(x));
    if (!vis.length) continue;
    touched.add(a.id);
    const elsewhere = [...byNo.values()].find((w) => w.no.slice(-4) === last4(a.wallet));
    const extra = elsewhere ? ` — มีใน ${[...elsewhere.brands.keys()].join('/')} แต่ปิดใช้งาน` : '';
    plan.push({ op: a.status === 'ห้ามใช้' ? 'note' : 'update', id: a.id, code: a.account_code, brand: a.brand, wallet: a.wallet, owner: a.owner, status: 'ห้ามใช้', txn_type: a.txn_type ?? null, note: appendNote(a.note, `PEDPRO ${stamp}: ไม่พบวอลเล็ทนี้ใน ${vis.join('/')}${extra}`), before: { status: a.status, brand: a.brand }, why: 'ไม่พบใน PEDPRO' });
  }
  const codes = new Set(existing.map((a) => a.account_code));
  for (const p of plan.filter((x) => x.op === 'insert')) {
    let c = p.code, i = 2;
    while (codes.has(c)) c = `${p.code}-${i++}`;
    p.code = c; codes.add(c);
  }
  const order = { insert: 0, move: 1, update: 2, note: 3 };
  plan.sort((a, b) => order[a.op] - order[b.op] || String(a.brand).localeCompare(String(b.brand)));
  return { plan, brands, stamp };
}

/** Apply a plan inside one transaction; also replaces the pedpro_accounts snapshot. */
export function applyAccountSync({ plan, brands, stamp }, rows, { actor, fetchedAt }) {
  const ins = db.prepare(`INSERT INTO accounts (account_code, brand, wallet, nickname, owner, status, txn_type, side, note, updated_at)
    VALUES (@code, @brand, @wallet, NULL, @owner, @status, @txn_type, 'front', @note, datetime('now','localtime'))`);
  const upd = db.prepare(`UPDATE accounts SET brand = @brand, owner = @owner, status = @status, txn_type = @txn_type, note = @note, updated_at = datetime('now','localtime') WHERE id = @id`);
  const snapIns = db.prepare(`INSERT INTO pedpro_accounts (brand, agent_code, kind, bank_code, account_no, account_name, dir, owner_type, active, grp, sms_number, remark, webhook, pedpro_id, synced_at)
    VALUES (@brand, @agent_code, @kind, @bank_code, @account_no, @account_name, @dir, @owner_type, @active, @grp, @sms_number, @remark, @webhook, @pedpro_id, @synced_at)`);
  db.transaction(() => {
    for (const p of plan) (p.op === 'insert' ? ins : upd).run(p);
    db.prepare('DELETE FROM pedpro_accounts').run();
    for (const r of rows) snapIns.run({ ...r, active: r.active ? 1 : 0, webhook: r.webhook ? 1 : 0, synced_at: fetchedAt });
    logActivity(actor, 'accounts.sync', {
      source: 'PEDPRO จัดการธนาคาร', stamp, brands,
      inserted: plan.filter((p) => p.op === 'insert').length, moved: plan.filter((p) => p.op === 'move').length,
      updated: plan.filter((p) => p.op === 'update').length, changes: plan.filter((p) => p.op !== 'note').map((p) => [p.code, p.before?.status ?? null, p.status, p.brand]),
    });
  })();
}

// ---------------------------------------------------------------- run state (one sync at a time)
const state = { running: false, step: null, startedAt: null, finishedAt: null, error: null, result: null };

export function pedproSyncStatus() {
  const last = getSetting('pedpro.sync.last');
  return { ...state, configured: pedproConfigured(), session: pedproSessionStatus(), last: last ? JSON.parse(last) : null };
}

/** Kick off a sync in the background; the caller polls pedproSyncStatus(). */
export function startPedproSync({ actor, dryRun = false }) {
  if (state.running) throw new HttpError(409, 'กำลังซิงก์อยู่แล้ว');
  if (!pedproConfigured()) throw new HttpError(503, 'ยังไม่ได้ตั้งค่า PEDPRO_USER / PEDPRO_PASSWORD ในไฟล์ .env ของเซิร์ฟเวอร์');
  Object.assign(state, { running: true, step: 'เริ่ม', startedAt: new Date().toISOString(), finishedAt: null, error: null, result: null });
  (async () => {
    try {
      const resolve = brandResolver();
      const brandRows = db.prepare('SELECT code, aliases FROM brands WHERE active = 1 ORDER BY sort, code').all();
      const codes = [...new Set(brandRows.flatMap((b) => [b.code, ...String(b.aliases || '').split(',')]).map((s) => s.trim().toLowerCase()).filter(Boolean))];
      const raw = await fetchPedproAccounts(codes, { onStep: (s) => { state.step = s; } });
      state.step = 'เทียบกับ Master Mapping';
      const rows = normalizePedpro(raw, resolve);
      const existing = db.prepare('SELECT * FROM accounts').all();
      const planned = planAccountSync(rows, existing);
      if (!dryRun) applyAccountSync(planned, rows, { actor, fetchedAt: raw.fetchedAt });
      const result = {
        at: raw.fetchedAt, actor, dryRun, brands: planned.brands, rows: rows.length, wallets: rows.filter((r) => r.kind === 'wallet').length,
        inserted: planned.plan.filter((p) => p.op === 'insert').length, moved: planned.plan.filter((p) => p.op === 'move').length,
        updated: planned.plan.filter((p) => p.op === 'update').length, unchanged: planned.plan.filter((p) => p.op === 'note').length,
        changes: planned.plan.filter((p) => p.op !== 'note').map((p) => ({ op: p.op, code: p.code, brand: p.brand, wallet: p.wallet, status: p.status, from: p.before?.status ?? null, fromBrand: p.before?.brand ?? null, why: p.why })),
      };
      Object.assign(state, { running: false, step: null, finishedAt: new Date().toISOString(), result });
      if (!dryRun) setSetting('pedpro.sync.last', JSON.stringify(result));
    } catch (e) {
      const msg = e instanceof HttpError ? e.message : `ซิงก์ไม่สำเร็จ: ${e.message}`;
      console.error('[pedpro-sync]', e instanceof HttpError ? msg : e);
      Object.assign(state, { running: false, step: null, finishedAt: new Date().toISOString(), error: msg });
    }
  })();
  return pedproSyncStatus();
}
