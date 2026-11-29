// Telegram Desktop chat export (zip of result.json or messages*.html + photos/) → the slip photos and withdrawal
// request texts of one forum topic. The zip is streamed twice (metadata first, then only the wanted photos), so a
// whole-group export of several hundred MB never sits in memory.
import fs from 'node:fs';
import path from 'node:path';
import { Unzip, UnzipInflate } from 'fflate';
import { HttpError } from '../http.js';
import { mins, num, safeText } from './text.js';

/** Stream the zip; `want(name)` decides which entries are collected (as Buffers) and `onEntry` sees every name. */
function scanZip(zipPath, want, onEntry) {
  return new Promise((resolve, reject) => {
    const files = new Map();
    const unz = new Unzip();
    unz.register(UnzipInflate);
    let failed = false;
    unz.onfile = (file) => {
      const name = file.name.replace(/\\/g, '/'); // zips made on Windows may use backslashes
      onEntry?.(name, file.size);
      if (!want(name)) return;
      const chunks = [];
      file.ondata = (err, chunk, final) => {
        if (err) { failed = true; reject(err); return; }
        chunks.push(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.length));
        if (final) files.set(name, Buffer.concat(chunks));
      };
      file.start();
    };
    const rs = fs.createReadStream(zipPath, { highWaterMark: 4 * 1024 * 1024 });
    rs.on('data', (c) => { if (!failed) try { unz.push(new Uint8Array(c.buffer, c.byteOffset, c.length), false); } catch (e) { failed = true; reject(e); rs.destroy(); } });
    rs.on('end', () => { if (!failed) { try { unz.push(new Uint8Array(0), true); } catch (e) { reject(e); return; } resolve(files); } });
    rs.on('error', reject);
  });
}

const decodeHtml = (s) => s.replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const textOf = (m) => (Array.isArray(m.text) ? m.text.map((t) => (typeof t === 'string' ? t : t.text || '')).join('') : m.text || '');

/** messages*.html → the same shape as result.json's messages. */
function parseHtml(htmls) {
  const messages = [];
  let lastFrom = null;
  for (const html of htmls) {
    for (const p of html.split(/<div class="message (?=[^"]*")/).slice(1)) {
      const cls = p.slice(0, p.indexOf('"'));
      if (!cls.includes('default')) continue;
      const id = +(p.match(/id="message(-?\d+)"/) || [])[1];
      const dt = p.match(/class="pull_right date details" title="(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2}:\d{2})/);
      const fromM = p.match(/<div class="from_name">\s*([\s\S]*?)\s*<\/div>/);
      if (fromM) lastFrom = decodeHtml(fromM[1]).trim();
      const reply = p.match(/class="reply_to details">[\s\S]*?go_to_message(\d+)/);
      const photo = p.match(/class="photo_wrap[^"]*" href="([^"]+)"/);
      const textM = p.match(/<div class="text">\s*([\s\S]*?)\s*<\/div>/);
      messages.push({
        id, date: dt ? `${dt[3]}-${dt[2]}-${dt[1]}T${dt[4]}` : null, from: lastFrom,
        reply_to_message_id: reply ? +reply[1] : null, photo: photo ? photo[1] : undefined, text: textM ? decodeHtml(textM[1]).trim() : '',
      });
    }
  }
  return messages;
}

/** Follow the reply chain to the topic root (a message id outside the export, or one that replies to nothing). */
function topicRoots(messages) {
  const byId = new Map(messages.map((m) => [m.id, m]));
  const cache = new Map();
  const rootOf = (m) => {
    if (cache.has(m.id)) return cache.get(m.id);
    let r = m.reply_to_message_id ?? null, k = 0;
    while (r != null && byId.has(r) && byId.get(r).reply_to_message_id != null && k++ < 60) r = byId.get(r).reply_to_message_id;
    cache.set(m.id, r);
    return r;
  };
  return rootOf;
}

/**
 * Pass 1: read the export's message list and group it by topic.
 * Returns { format, messages, topics: [{ id, messages, photos, first, last, samples }], photoEntries }.
 */
export async function inspectExport(zipPath) {
  const entries = [];
  const metaFiles = await scanZip(zipPath, (n) => /(^|\/)result\.json$/.test(n) || /(^|\/)messages\d*\.html$/.test(n), (name, size) => entries.push({ name, size }));
  const json = [...metaFiles.entries()].find(([n]) => n.endsWith('result.json'));
  let messages, format;
  if (json) {
    format = 'json';
    const d = JSON.parse(json[1].toString('utf8'));
    messages = (d.messages || []).map((m) => ({ id: m.id, date: m.date, from: m.from, reply_to_message_id: m.reply_to_message_id ?? null, photo: m.photo, text: textOf(m) }));
  } else {
    const htmls = [...metaFiles.entries()].filter(([n]) => /messages\d*\.html$/.test(n))
      .sort((a, b) => (+(a[0].match(/messages(\d*)\.html$/)[1] || 1)) - (+(b[0].match(/messages(\d*)\.html$/)[1] || 1)))
      .map(([, buf]) => buf.toString('utf8'));
    if (!htmls.length) throw new HttpError(400, 'ไม่พบ result.json หรือ messages.html ในไฟล์ zip — ต้องเป็น export จาก Telegram Desktop');
    format = 'html';
    messages = parseHtml(htmls);
  }
  const rootOf = topicRoots(messages);
  const groups = new Map();
  for (const m of messages) {
    const r = rootOf(m) ?? 0;
    const g = groups.get(r) || { id: r, messages: 0, photos: 0, first: null, last: null, texts: [] };
    g.messages++;
    if (m.photo) g.photos++;
    if (m.date) { g.first = g.first && g.first < m.date ? g.first : m.date; g.last = g.last && g.last > m.date ? g.last : m.date; }
    if (m.text && g.texts.length < 400) g.texts.push(m.text);
    groups.set(r, g);
  }
  const photoEntries = entries.filter((e) => /\.(jpe?g|png|webp)$/i.test(e.name) && !/_thumb\./.test(e.name)).map((e) => e.name);
  return { format, messages, topics: [...groups.values()].sort((a, b) => b.photos - a.photos), photoEntries };
}

/**
 * Pick the topic for a job from the hints (brand code + aliases, wallet last4, staff nicknames).
 * Returns { topicId, score, candidates } — topicId null when no topic stands out.
 */
/**
 * hints: { codes: brand code/name/aliases, wallets: wallet numbers or last4, names: staff nicknames/full names } (or a flat
 * array, treated as names). Brand codes are matched as whole Latin words ("เอกwe", "SB ถอน SB" count; "sb" inside "absb" does not).
 * Each candidate carries `hits` (texts per hint kind) and `samples` = texts that contain a hint, so the person can tell the rooms apart.
 */
export function pickTopic(topics, hints) {
  const h = Array.isArray(hints) ? { names: hints } : hints || {};
  const clean = (xs, min) => [...new Set((xs || []).map((x) => String(x || '').trim().toLowerCase()).filter((x) => x.length >= min))];
  const codes = clean(h.codes, 2).map((c) => new RegExp(`(^|[^a-z0-9])${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`, 'i'));
  const wallets = clean(h.wallets, 4).map((w) => w.replace(/\D/g, '').slice(-4)).filter(Boolean);
  const names = clean(h.names, 2);
  const scored = topics.map((t) => {
    const hits = { brand: 0, wallet: 0, name: 0 };
    const samples = [];
    for (const txt of t.texts) {
      const low = txt.toLowerCase();
      const b = codes.some((re) => re.test(low)), w = wallets.some((x) => low.includes(x)), n = names.some((x) => low.includes(x));
      if (b) hits.brand++;
      if (w) hits.wallet++;
      if (n) hits.name++;
      if ((b || w || n) && samples.length < 3) samples.push(safeText(txt)?.slice(0, 60));
    }
    const score = hits.brand * 3 + hits.wallet * 2 + hits.name;
    return {
      id: t.id, messages: t.messages, photos: t.photos, first: t.first, last: t.last, score, hits,
      samples: (samples.length ? samples : t.texts.slice(0, 3).map((s) => safeText(s)?.slice(0, 60))).filter(Boolean),
    };
  }).sort((a, b) => b.score - a.score || b.photos - a.photos);
  const [top, second] = scored;
  const topicId = top && top.score >= 3 && (!second || top.score >= second.score * 2) ? top.id : null;
  return { topicId, score: top?.score ?? 0, candidates: scored.slice(0, 20) };
}

// withdrawal request messages the staff post (two layouts seen so far)
const REQ_SF = /^(.+)\n\s*(0\d{9})\s*\n\s*([\d,]+(?:\.\d\d)?)\s*(\n|$)/;
const REQ_TD = /(\S[^\n]*?)\s+([\d,]+(?:\.\d\d)?)\s*\n\s*TRUEW\s*\n\s*(0\d{9})/g;
export function parseRequests(texts) {
  const out = [];
  for (const t of texts) {
    let m, n = 0;
    REQ_TD.lastIndex = 0;
    while ((m = REQ_TD.exec(t.text))) { out.push({ msgId: t.id, sent: t.date, name: m[1].trim(), phone: m[3], amount: num(m[2]) }); n++; }
    const s = !n && t.text.match(REQ_SF);
    if (s) out.push({ msgId: t.id, sent: t.date, name: s[1].trim(), phone: s[2], amount: num(s[3]) });
  }
  return out.filter((r) => r.amount != null);
}

/**
 * Pass 2: copy the photos of `topicId` posted within [fromMin, toMin] (minutes of the day) into outDir.
 * Returns { photos: [{ msgId, sent, caption, file, size }], texts: [{ id, date, text }], requests }.
 */
export async function extractTopic(zipPath, inspect, topicId, { fromMin = 0, toMin = 1439 } = {}, outDir) {
  const rootOf = topicRoots(inspect.messages);
  const inTopic = inspect.messages.filter((m) => (rootOf(m) ?? 0) === topicId);
  const inWindow = (m) => { const t = mins(String(m.date || '').slice(11, 16)); return t != null && t >= fromMin && t <= toMin; };
  const wanted = inTopic.filter((m) => m.photo && inWindow(m));
  const byRel = new Map(wanted.map((m) => [m.photo.replace(/^\.?\//, ''), m]));
  const entryOf = (name) => { for (const [rel] of byRel) if (name === rel || name.endsWith('/' + rel)) return rel; return null; };
  fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const files = await scanZip(zipPath, (n) => !!entryOf(n));
  const photos = [];
  for (const [name, buf] of files) {
    const rel = entryOf(name);
    const m = byRel.get(rel);
    const ext = (path.extname(name) || '.jpg').toLowerCase();
    const file = `${m.id}${ext}`;
    fs.writeFileSync(path.join(outDir, file), buf, { mode: 0o600 });
    photos.push({ msgId: m.id, sent: m.date, caption: m.text || null, file, size: buf.length });
  }
  photos.sort((a, b) => String(a.sent).localeCompare(String(b.sent)));
  const texts = inTopic.filter((m) => !m.photo && m.text && inWindow(m)).map((m) => ({ id: m.id, date: m.date, text: m.text }));
  return { photos, texts, requests: parseRequests(texts), topicMessages: inTopic.length, missingPhotos: wanted.length - photos.length };
}
