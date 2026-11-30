// Audit Engine matching: PEDPRO money-report rows ↔ Telegram requests ↔ slips ↔ statement video rows.
// Pure code, deterministic. Claude only transcribed the images; every verdict here can be traced to a rule.
// Decision table: docs/AUDIT-API.md §4.1. Output rows are already masked for display (no username, names as the
// app shows them, numbers as last 4); the fields needed to write transactions travel separately in `priv`.
import { amtEq, fmtMins, hhmm, isPhone, last4, maskName, mins, minsSec, nameSim, phoneEq, round2, safeText } from './text.js';

const BANKISH = /ธนาคาร|บจก|บริษัท|หจก|KBANK|SCB|KTB|BBL|กสิกร|ไทยพาณิชย์|กรุงไทย|กรุงเทพ|กรุงศรี|ออมสิน|ทหารไทย|TTB/i;
const clipSec = (v) => (v?.sec != null ? Math.floor(v.sec) : null);

/**
 * @param {object} input
 *  wallet: last 4 digits of the wallet in the recording
 *  pedproIn / pedproOut: [{ t: 'HH:MM', username, amount, acct }] from รายงานการเงิน (out: เวลาถอนสำเร็จ)
 *  video: stitched rows [{ vi, dir, name, time, amount, t, sec, frames, recovered? }]
 *  slips: [{ idx, msgId, sent, file, amount, slip_datetime, sender_phone, recipient_name, recipient_id, recipient_type, ref, fee }]
 *  requests: [{ idx, msgId, sent, name, phone, amount }]
 *  existing: transactions of the brand-day already in theaudit [{ id, txn_at, txn_type, system_amount, username, channel, customer_name, result, result_label, detail, extra }]
 */
export function matchJob({ wallet, pedproIn = [], pedproOut = [], video = [], slips = [], requests = [], existing = [], exportCut = null }) {
  const W4 = String(wallet);
  const vIn = video.filter((r) => r.dir === 'in'), vOut = video.filter((r) => r.dir === 'out');
  const lastVideo = Math.max(-1, ...video.map((v) => v.t ?? -1));
  const lastVideoTxt = lastVideo >= 0 ? fmtMins(lastVideo) : null;
  const afterClip = (t) => lastVideo >= 0 && t != null && t > lastVideo;
  // exportCut = 'HH:MM' of the last message in the Telegram export when it was made on the job day (null = covers the whole day)
  const exportMin = exportCut ? mins(exportCut) : null;
  const afterExport = (t) => exportMin != null && t != null && t > exportMin;
  let missingByExport = 0;

  // the same slip posted twice (a chat screenshot of it, a re-post) carries the same reference: keep the first copy only
  const seenRef = new Set();
  const S = [];
  for (const s of slips) {
    const ref = s.ref ? String(s.ref).replace(/\D/g, '') : null;
    if (ref && ref.length >= 8 && seenRef.has(ref)) continue;
    if (ref && ref.length >= 8) seenRef.add(ref);
    S.push({ ...s, t: minsSec(s.slip_datetime) ?? mins(String(s.sent || '').slice(11, 16)), sender4: last4(s.sender_phone), used: false });
  }
  const R = requests.map((q) => ({ ...q, t: mins(String(q.sent || '').slice(11, 16)), used: false }));
  const usedVideo = new Set();

  // existing rows (from PROMPT 1 / sheet): names, queue time and the team's verdict, if any
  const ex = existing.map((r) => ({ ...r, t: minsSec(String(r.txn_at).slice(11)), name: r.customer_name || r.extra?.['ชื่อ'] || null, used: false }));
  const takeExisting = (type, username, amount, t, lo, hi, brand = null) => {
    const c = ex.filter((r) => !r.used && r.txn_type === type && r.username === username && amtEq(r.system_amount, amount) && (!brand || !r.brand || r.brand === brand))
      .map((r) => ({ r, dt: t - r.t })).filter((x) => x.dt >= lo && x.dt <= hi).sort((a, b) => Math.abs(a.dt) - Math.abs(b.dt))[0];
    if (!c) return null;
    c.r.used = true;
    return c.r;
  };
  const teamOf = (r) => (r && r.result && r.result !== 'PENDING' ? { result: r.result, label: r.result_label, detail: r.result === 'MATCH' ? null : safeText(r.detail) } : null);

  // ---------------------------------------------------------------- withdrawals (this wallet's outflows)
  const wd = pedproOut.map((p, i) => {
    const t = mins(p.t);
    const txn = takeExisting('ถอน', p.username, p.amount, t, -2, 90, p.brand); // success time is after the queue time
    return { i, t, amount: p.amount, username: p.username, acct: p.acct || (isPhone(p.username) ? p.username : null), name: txn?.name || null, txn, brand: p.brand || null };
  });
  for (const w of wd) {
    const req = R.filter((q) => !q.used && amtEq(q.amount, w.amount) && (q.phone === w.acct || q.phone === w.username || nameSim(q.name, w.name) === 2))
      .map((q) => ({ q, dt: q.t - w.t })).filter((x) => x.dt > -240 && x.dt < 30).sort((a, b) => Math.abs(a.dt) - Math.abs(b.dt))[0];
    if (req) { req.q.used = true; w.request = req.q; w.name ||= req.q.name; }
    const cands = S.filter((s) => !s.used && amtEq(s.amount, w.amount)).map((s) => {
      const phone = phoneEq(s.recipient_id, w.acct) || phoneEq(s.recipient_id, w.username) || (w.request && phoneEq(s.recipient_id, w.request.phone));
      return { s, phone, nm: nameSim(s.recipient_name, w.name), dt: s.t - w.t };
      // staff may transfer first and press "ถอนสำเร็จ" in PEDPRO much later (seen: slip 12:15, PEDPRO 13:01): with the recipient's
      // number matching, accept a slip up to 3 h before the success time; a name-only match keeps the tight window
    }).filter((c) => c.dt < 10 && ((c.phone && c.dt > -180) || (c.nm === 2 && c.dt > -30))).sort((a, b) => (b.phone - a.phone) || Math.abs(a.dt) - Math.abs(b.dt));
    if (cands[0]) { cands[0].s.used = true; w.slip = cands[0].s; w.slipBy = cands[0].phone ? 'phone' : 'name'; w.name ||= cands[0].s.recipient_name || null; }
  }
  // video lines: rows with a slip first (anchor = slip time), then the rest (anchor = success time); hidden amounts last
  const videoCands = (w) => {
    const anchor = w.slip?.t ?? w.t;
    return vOut.filter((v) => !usedVideo.has(v.vi) && v.t != null && (amtEq(v.amount, w.amount) || v.amount == null)).map((v) => {
      const dt = v.t - Math.floor(anchor);
      return { w, v, dt, nm: nameSim(v.name, w.name), hidden: v.amount == null };
    }).filter((c) => c.nm >= 0 && (c.hidden ? Math.abs(c.dt) <= 1 && (c.nm >= 1 || w.slip) : w.slip ? Math.abs(c.dt) <= 3 : Math.abs(c.dt) <= 12));
  };
  const assignVideo = (group) => {
    const pairs = group.flatMap(videoCands).sort((a, b) => (a.hidden - b.hidden) || (b.nm - a.nm) || Math.abs(a.dt) - Math.abs(b.dt));
    for (const c of pairs) {
      if (c.w.video || usedVideo.has(c.v.vi)) continue;
      usedVideo.add(c.v.vi);
      c.w.video = c.v;
      c.w.videoHidden = c.hidden;
    }
  };
  assignVideo(wd.filter((w) => w.slip && w.slip.sender4 === W4));
  assignVideo(wd.filter((w) => !w.slip || w.slip.sender4 !== W4));
  // second chance: PEDPRO gave no usable customer number (non-phone username, account column missing) but the video line
  // names the recipient — accept an unused slip of this wallet whose recipient name and amount match that video line
  for (const w of wd) {
    if (w.slip || !w.video || w.videoHidden || !w.video.name) continue;
    const c = S.filter((s) => !s.used && s.sender4 === W4 && amtEq(s.amount, w.amount) && nameSim(s.recipient_name, w.video.name) === 2)
      .map((s) => ({ s, dt: s.t - w.video.t })).filter((x) => Math.abs(x.dt) <= 3).sort((a, b) => Math.abs(a.dt) - Math.abs(b.dt))[0];
    if (c) { c.s.used = true; w.slip = c.s; w.slipBy = 'video-name'; w.name ||= c.s.recipient_name || null; }
  }

  const rows = [];
  for (const w of wd) {
    let result = 'REVIEW', label, check = 'must', note = null;
    const otherWallet = w.slip && w.slip.sender4 && w.slip.sender4 !== W4;
    if (w.slip && !otherWallet && w.video && !w.videoHidden) { result = 'MATCH'; label = 'MATCH'; check = null; }
    else if (w.slip && !otherWallet && w.video && w.videoHidden) { label = 'ยอดถูกบัง'; note = 'สลิปตรง และพบในคลิป แต่ปุ่มลอยบังยอดเงินทุกเฟรม ให้คนดูยอดในคลิป'; }
    else if (w.slip && !otherWallet && !w.video) { label = 'ไม่พบในคลิป'; note = afterClip(w.t) ? `มีสลิปตรง แต่คลิปหยุดอัดที่ ${lastVideoTxt} ก่อนรายการนี้ ให้คนดูใน statement` : 'มีสลิปตรง แต่หาในวิดีโอไม่เจอ ให้คนดูคลิป'; }
    else if (otherWallet && w.video) { label = 'สลิปวอลเล็ทอื่น'; note = `สลิปโอนจากวอลเล็ท *${w.slip.sender4} แต่พบเงินออกจากวอลเล็ทนี้ในคลิป`; }
    else if (otherWallet && !w.video) { label = 'สลิปวอลเล็ทอื่น'; note = `PEDPRO ว่าจ่ายจากวอลเล็ทนี้ แต่สลิปโอนจากวอลเล็ท *${w.slip.sender4} และไม่พบในคลิป`; }
    else if (!w.slip && w.video) {
      label = 'ไม่มีสลิป';
      note = afterExport(w.t) ? `พบเงินออกในวิดีโอ แต่ไฟล์ Telegram export จบที่ ${exportCut} ก่อนรายการนี้ — export ใหม่แล้วอัปโหลดซ้ำ` : 'พบเงินออกในวิดีโอ แต่ไม่มีสลิปในกลุ่ม';
    } else {
      label = 'ไม่พบหลักฐาน';
      note = afterExport(w.t)
        ? `ไฟล์ Telegram export จบที่ ${exportCut} ก่อนรายการนี้ (export ใหม่แล้วอัปโหลดซ้ำ)${afterClip(w.t) ? ` และคลิปหยุดอัดที่ ${lastVideoTxt}` : ' และไม่พบเงินออกในวิดีโอ'}`
        : afterClip(w.t) ? `ไม่มีสลิป และคลิปหยุดอัดที่ ${lastVideoTxt} ก่อนรายการนี้` : 'ไม่มีสลิปในกลุ่ม และไม่พบเงินออกในวิดีโอ';
    }
    if (!w.slip && afterExport(w.t)) missingByExport++;
    const team = teamOf(w.txn);
    rows.push({
      kind: 'ถอน',
      data: {
        kind: 'ถอน', brand: w.brand, time: w.txn ? hhmm(String(w.txn.txn_at).slice(11)) : fmtMins(w.t), done: fmtMins(w.t), amount: w.amount,
        customer: maskName(w.name), acct4: last4(w.acct), pedpro: true,
        slip: w.slip ? { time: (String(w.slip.slip_datetime || '').match(/\d{1,2}:\d{2}(:\d{2})?/) || [null])[0], from4: w.slip.sender4, ref4: last4(w.slip.ref), idx: w.slip.idx } : null,
        video: w.video ? { time: w.video.time, sec: clipSec(w.video), vi: w.video.vi, recovered: !!w.video.recovered } : null,
        request: w.request ? { time: hhmm(String(w.request.sent || '').slice(11)), idx: w.request.idx } : null,
        result, label, check, note, team,
      },
      priv: {
        username: w.username, acct: w.acct, name: w.name, brand: w.brand,
        txn: w.txn ? { txn_at: w.txn.txn_at, txn_type: w.txn.txn_type, system_amount: w.txn.system_amount, username: w.txn.username, channel: w.txn.channel, account_code: w.txn.account_code } : null,
        slip_amount: w.slip?.amount ?? null, slip_ref: w.slip?.ref ?? null,
        slip_info: w.slip ? `${(String(w.slip.slip_datetime || '').match(/\d{1,2}:\d{2}(:\d{2})?/) || [''])[0]} *${w.slip.sender4 || '????'} → ${w.slip.recipient_name || ''}`.trim() : null,
        clip_amount: w.video?.amount ?? null,
      },
    });
  }

  // ---------------------------------------------------------------- deposits
  const dep = pedproIn.map((p, i) => {
    const t = mins(p.t);
    const txn = takeExisting('ฝาก', p.username, p.amount, t, -1, 1, p.brand);
    return { i, t, amount: p.amount, username: p.username, acct: p.acct || (isPhone(p.username) ? p.username : null), name: txn?.name || null, txn, brand: p.brand || null };
  });
  const pairs = [];
  for (const d of dep) for (const v of vIn) {
    if (v.t == null || d.t == null) continue;
    const dt = v.t - d.t;
    if (Math.abs(dt) > 5) continue;
    const nm = nameSim(v.name, d.name);
    const amountOk = amtEq(v.amount, d.amount);
    const hidden = v.amount == null;
    if (!amountOk && !(hidden && nm === 2 && Math.abs(dt) <= 1)) continue;
    if (nm < 0 && Math.abs(dt) > 1) continue;
    pairs.push({ d, v, dt, nm, how: amountOk ? (v.recovered ? 'recovered' : nm < 0 ? 'name-differs' : 'ok') : 'hidden', score: (amountOk ? 100 : 0) + nm * 10 - Math.abs(dt) });
  }
  pairs.sort((a, b) => b.score - a.score);
  const usedD = new Set(), usedV = new Set();
  for (const p of pairs) {
    if (usedD.has(p.d.i) || usedV.has(p.v.vi)) continue;
    usedD.add(p.d.i); usedV.add(p.v.vi);
    p.d.video = p.v; p.d.how = p.how;
  }
  // hidden amount, no name to confirm: pair on the minute only when it is the single possibility on both sides
  for (const v of vIn.filter((x) => x.amount == null && x.t != null && !usedV.has(x.vi))) {
    const ds = dep.filter((d) => !d.video && d.t != null && Math.abs(v.t - d.t) <= 1);
    const vs = vIn.filter((x) => !usedV.has(x.vi) && x.t != null && Math.abs(x.t - v.t) <= 1 && x.amount == null);
    if (ds.length === 1 && vs.length === 1) { usedV.add(v.vi); usedD.add(ds[0].i); ds[0].video = v; ds[0].how = 'hidden'; }
  }
  for (const d of dep) {
    let result = 'REVIEW', label = 'ไม่พบในคลิป', check = 'must', note = 'ไม่พบรายการนี้ในวิดีโอ Statement';
    if (d.how === 'ok') { result = 'MATCH'; label = 'MATCH'; check = null; note = null; }
    else if (d.how === 'name-differs') { result = 'MATCH'; label = 'MATCH'; check = 'info'; note = 'ชื่อในแอปสะกดต่างจากที่ระบบบันทึก แต่เวลาและยอดตรงกัน'; }
    else if (d.how === 'recovered') { result = 'MATCH'; label = 'MATCH'; check = 'info'; note = 'ปุ่มลอยบังยอดในเฟรมแรก ระบบอ่านยอดจากเฟรมข้างเคียงแล้วตรงกับ PEDPRO'; }
    else if (d.how === 'hidden') { label = 'ยอดถูกบัง'; note = 'ปุ่มลอยในวิดีโอบังยอดเงินทุกเฟรม เวลาตรงกัน ให้คนดูยอดในคลิป'; }
    else if (afterClip(d.t)) note = `คลิปหยุดอัดที่รายการ ${lastVideoTxt} ก่อนถึงรายการนี้ ให้คนดูใน statement`;
    rows.push({
      kind: 'ฝาก',
      data: {
        kind: 'ฝาก', brand: d.brand, time: fmtMins(d.t), amount: d.amount, customer: maskName(d.name) ?? d.video?.name ?? null, acct4: last4(d.acct), pedpro: true, slip: null,
        video: d.video ? { time: d.video.time, sec: clipSec(d.video), vi: d.video.vi, recovered: !!d.video.recovered } : null,
        result, label, check, note, team: teamOf(d.txn),
      },
      priv: {
        username: d.username, acct: d.acct, name: d.name, brand: d.brand,
        txn: d.txn ? { txn_at: d.txn.txn_at, txn_type: d.txn.txn_type, system_amount: d.txn.system_amount, username: d.txn.username, channel: d.txn.channel, account_code: d.txn.account_code } : null,
        clip_amount: d.video?.amount ?? null,
      },
    });
  }

  // ---------------------------------------------------------------- capital transfers (โอนทุน): bank slip + matching outflow
  for (const s of S.filter((x) => !x.used && x.amount != null && x.sender4 === W4 && BANKISH.test(`${x.recipient_type || ''} ${x.recipient_name || ''}`))) {
    const total = round2(s.amount + (s.fee || 0));
    const v = vOut.find((x) => !usedVideo.has(x.vi) && x.t != null && (amtEq(x.amount, total) || (amtEq(x.amount, s.amount))) && Math.abs(x.t - Math.floor(s.t)) <= 5)
      || vOut.find((x) => !usedVideo.has(x.vi) && x.amount != null && x.amount >= s.amount && x.amount - s.amount <= 30 && x.t != null && Math.abs(x.t - Math.floor(s.t)) <= 5);
    if (v) usedVideo.add(v.vi);
    s.used = true;
    const ok = !!v;
    // the team may already have a clip-only โอนทุน row for this transfer: reuse it (same time ±15 min)
    const txn = ex.filter((r) => !r.used && r.txn_type === 'โอนทุน' && r.t != null && Math.abs(r.t - s.t) <= 15).sort((a, b) => Math.abs(a.t - s.t) - Math.abs(b.t - s.t))[0];
    if (txn) txn.used = true;
    rows.push({
      kind: 'โอนทุน',
      data: {
        kind: 'โอนทุน', time: fmtMins(Math.floor(s.t)), amount: v?.amount ?? total, customer: 'บัญชีบริษัท', acct4: last4(s.recipient_id), pedpro: false,
        slip: { time: (String(s.slip_datetime || '').match(/\d{1,2}:\d{2}(:\d{2})?/) || [null])[0], from4: s.sender4, ref4: last4(s.ref), idx: s.idx, amount: s.amount },
        video: v ? { time: v.time, sec: clipSec(v), vi: v.vi } : null,
        result: ok ? 'MATCH' : 'REVIEW', label: ok ? 'MATCH' : 'ตรวจโอนทุน', check: ok ? null : 'must',
        note: [
          `สลิปโอนเข้าบัญชีธนาคาร ฿${s.amount.toLocaleString('en-US')}${s.fee ? ` + ค่าธรรมเนียม ฿${s.fee}` : ''}${v ? ' = ยอดออกในวิดีโอ' : ''}`,
          !v && afterClip(Math.floor(s.t)) ? `คลิปหยุดอัดที่ ${lastVideoTxt} ก่อนโอนทุน ให้คนดูใน statement` : !v ? 'ไม่พบเงินออกยอดนี้ในคลิป' : null,
        ].filter(Boolean).join(' · '),
        team: teamOf(txn),
      },
      priv: {
        slip_amount: s.amount, slip_ref: s.ref, clip_amount: v?.amount ?? null, fee: s.fee || 0,
        slip_info: `${(String(s.slip_datetime || '').match(/\d{1,2}:\d{2}(:\d{2})?/) || [''])[0]} *${s.sender4 || '????'} → ${s.recipient_type || 'บัญชีธนาคาร'}`.trim(),
        // clip-only rows are keyed by (txn_at, type, clip_amount, slip_amount, account_code): resend the existing row's values exactly
        txn: txn ? { txn_at: txn.txn_at, txn_type: txn.txn_type, system_amount: txn.system_amount, username: txn.username, channel: txn.channel, account_code: txn.account_code, clip_amount: txn.clip_amount ?? null, slip_amount: txn.slip_amount ?? null, clipOnly: true } : null,
      },
    });
  }

  // ---------------------------------------------------------------- agreement with the team (when the brand-day was audited before)
  for (const x of rows) {
    const t = x.data.team;
    if (!t) x.data.agree = null;
    else if (x.data.check === 'must') x.data.agree = 'human';
    else if (x.data.result === t.result && (x.data.result === 'MATCH' || x.data.label === t.label)) x.data.agree = 'yes';
    else if (x.data.result === 'MATCH' && ['REVIEW', 'VIOLATION'].includes(t.result)) {
      x.data.agree = 'found';
      x.data.note = `ทีมให้ ${t.label}${t.detail ? ` (${t.detail})` : ''} · ระบบพบในคลิป${x.data.video?.sec != null ? ` วินาทีที่ ${x.data.video.sec}` : ''}`;
    } else x.data.agree = 'no';
  }
  rows.sort((a, b) => (a.data.time || '').localeCompare(b.data.time || '') || (a.data.done || '').localeCompare(b.data.done || ''));
  rows.forEach((r, i) => { r.seq = i + 1; });

  // ---------------------------------------------------------------- leftovers → extras
  const extras = [];
  // requests still open: paid from another wallet (slip from *other) or really unpaid
  for (const q of R.filter((x) => !x.used)) {
    const s = S.find((x) => !x.used && amtEq(x.amount, q.amount) && phoneEq(x.recipient_id, q.phone));
    if (s) { s.used = true; extras.push({ kind: s.sender4 === W4 ? 'สลิปโดยไม่มีรายการใน PEDPRO' : 'จ่ายจากวอลเล็ทอื่น', time: hhmm(String(q.sent).slice(11)), amount: q.amount, acct4: last4(q.phone), note: s.sender4 === W4 ? `สลิปจากวอลเล็ทนี้ *${s.sender4} แต่ไม่มีรายการถอนยอดนี้ในรายงานการเงิน` : `สลิปโอนจากวอลเล็ท *${s.sender4} (ตรวจกับคลิปของวอลเล็ทนั้น)`, check: s.sender4 === W4 ? 'must' : null, slipIdx: s.idx, requestIdx: q.idx }); }
    else extras.push({ kind: 'คำขอถอนที่ไม่ได้จ่าย', time: hhmm(String(q.sent).slice(11)), amount: q.amount, acct4: last4(q.phone), note: 'มีข้อความขอถอนในกลุ่ม แต่ไม่มีรายการใน PEDPRO สลิป หรือวิดีโอ', check: null, requestIdx: q.idx });
  }
  for (const v of vOut.filter((x) => !usedVideo.has(x.vi))) extras.push({ kind: 'เงินออกในวิดีโอที่ไม่มีใน PEDPRO', time: v.time, amount: v.amount, acct4: null, note: `${v.name || ''} · วินาทีที่ ${clipSec(v)} ของคลิป · ไม่มีรายการถอนยอดนี้ในรายงานการเงิน`.trim(), check: 'must', vi: v.vi });
  for (const v of vIn.filter((x) => !usedV.has(x.vi))) extras.push({ kind: 'เงินเข้าในวิดีโอที่ไม่มีใน PEDPRO', time: v.time, amount: v.amount, acct4: null, note: `${v.name || ''} · วินาทีที่ ${clipSec(v)} ของคลิป${v.recovered ? ' (ยืนยันยอดจากเฟรมข้างเคียงแล้ว)' : ''} · ไม่มีรายการฝากยอดนี้ใน PEDPRO`.trim(), check: 'must', vi: v.vi });
  const otherWalletSlips = S.filter((x) => !x.used && x.sender4 && x.sender4 !== W4).length;
  const thisWalletSlips = S.filter((x) => !x.used && x.sender4 === W4);
  for (const s of thisWalletSlips) extras.push({ kind: 'สลิปโดยไม่มีรายการใน PEDPRO', time: hhmm(String(s.slip_datetime || s.sent || '').match(/\d{1,2}:\d{2}/)?.[0]), amount: s.amount, acct4: last4(s.recipient_id), note: `สลิปจากวอลเล็ทนี้ *${s.sender4} ไม่ตรงกับรายการถอนใดในรายงานการเงิน`, check: 'must', slipIdx: s.idx });
  if (otherWalletSlips) extras.push({ kind: 'สลิปวอลเล็ทอื่น', time: null, amount: null, acct4: null, note: `${otherWalletSlips} ใบ โอนจากวอลเล็ทอื่น ไม่เกี่ยวกับวอลเล็ทนี้`, check: null });

  const count = (f) => rows.filter((r) => f(r.data)).length;
  const sum = (arr, k = 'amount') => round2(arr.reduce((s, r) => s + (r[k] || 0), 0));
  const summary = {
    rows: rows.length, match: count((r) => r.result === 'MATCH'), review: count((r) => r.result === 'REVIEW'), violation: 0,
    must: count((r) => r.check === 'must') + extras.filter((e) => e.check === 'must').length, info: count((r) => r.check === 'info'),
    agree: count((r) => r.agree === 'yes'), human: count((r) => r.agree === 'human'), disagree: count((r) => r.agree === 'no'), found: count((r) => r.agree === 'found'),
    scope: 0, compared: count((r) => !!r.team), lastVideo: lastVideoTxt, foundInVideo: count((r) => r.video), videoRows: video.length,
    exportCut, missingByExport,
    pedproInMissing: pedproIn.length === 0 && vIn.length > 0, // the เงินเข้า tab of รายงานการเงิน was never sent
  };
  const sources = {
    pedpro: { in: { count: pedproIn.length, sum: sum(pedproIn) }, out: { count: pedproOut.length, sum: sum(pedproOut) } },
    video: { in: { count: vIn.length, sum: sum(vIn) }, out: { count: vOut.length, sum: sum(vOut) } },
    slips: { read: slips.length, thisWallet: slips.filter((s) => last4(s.sender_phone) === W4).length, exportCut, missingByExport },
    requests: requests.length,
  };
  return { rows, extras, summary, sources };
}
