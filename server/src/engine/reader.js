// Claude API readers for the engine: statement frames, slip photos. Same call pattern as vision.js
// (structured output, refusal fallback, errors mapped to HttpError). Claude only transcribes; matching is code.
import fs from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { config } from '../config.js';
import { getSetting } from '../db.js';
import { HttpError } from '../http.js';

export const ENGINE_MODELS = {
  'claude-haiku-5-5': 'Haiku 5.5 — ถูกที่สุด (≈ ฿5 ต่อวอลเล็ท-วัน)',
  'claude-sonnet-5-5': 'Sonnet 5.5 — สมดุล (≈ ฿90 ต่อวอลเล็ท-วัน)',
  'claude-opus-5-5': 'Opus 5.5 — แม่นที่สุด (≈ ฿180 ต่อวอลเล็ท-วัน)',
};
export const engineModel = () => (ENGINE_MODELS[getSetting('engine.model')] ? getSetting('engine.model') : 'claude-haiku-5-5');
export const engineConcurrency = () => Math.min(8, Math.max(1, Number(getSetting('engine.concurrency', 4)) || 4));
export const engineEnabled = () => !!config.anthropicApiKey;

const FRAME_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['not_list', 'date_header', 'rows'],
  properties: {
    not_list: { type: 'boolean', description: 'true when the image does not show the TrueMoney transaction list at all' },
    date_header: { type: 'string', description: 'The date header text if fully readable, else ""' },
    rows: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['dir', 'label', 'name', 'time', 'amount', 'partial', 'unclear'],
        properties: {
          dir: { type: 'string', enum: ['in', 'out', 'other', ''] },
          label: { type: 'string' },
          name: { type: 'string' },
          time: { type: 'string', description: 'HH:MM or ""' },
          amount: { type: ['number', 'null'] },
          partial: { type: 'boolean' },
          unclear: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
};

const FRAME_SYSTEM = `You transcribe one screenshot of the TrueMoney Wallet app's transaction list (Thai UI) for a financial audit.
Accuracy matters more than completeness: never guess, never infer from context.

List every transaction row visible, top to bottom. A row has an avatar, "รับเงินจาก <name>" or "โอนเงินให้ <name>", a clock icon
with a time HH:MM, and an amount on the right ("+ ฿ 150.00" green, or "- ฿ 400.00").
- dir: "in" for รับเงินจาก, "out" for โอนเงินให้, "other" for any other wording, "" when the wording is not visible.
- label: the Thai verb phrase exactly as shown ("" if not visible).
- name: the text after the verb exactly as shown, including the masked part, e.g. "กลวัฒน์ ป***" ("" if not visible).
- time: "HH:MM" or "" when not visible.
- amount: the number without sign or currency (150, 93.3) or null when any digit is hidden or cut.
- partial: true if the row is cut by the top or bottom edge of the image.
- unclear: names of the fields you could not read with certainty; set those fields to ""/null.
A grey circular floating button and a notification banner can cover parts of a row: a covered amount is null, never
reconstructed. Rows under the sticky date header show only a time: give dir "", name "", amount null.
Thin slivers at the edge with nothing readable are left out. Write amounts with thousands separators as plain numbers.
If the image is not the transaction list (control centre, another app, blank), set not_list true and rows [].`;

const SLIP_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['kind', 'quality', 'slips', 'other_text', 'note'],
  properties: {
    kind: { type: 'string', enum: ['slip', 'confirm', 'balance', 'other'] },
    quality: { type: 'string', enum: ['clear', 'partly', 'unreadable'] },
    slips: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['amount', 'slip_datetime', 'sender_name', 'sender_phone', 'recipient_name', 'recipient_id', 'recipient_type', 'ref', 'fee', 'unclear'],
        properties: {
          amount: { type: ['number', 'null'] },
          slip_datetime: { type: 'string' },
          sender_name: { type: 'string' },
          sender_phone: { type: 'string' },
          recipient_name: { type: 'string' },
          recipient_id: { type: 'string' },
          recipient_type: { type: 'string' },
          ref: { type: 'string' },
          fee: { type: ['number', 'null'] },
          unclear: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    other_text: { type: 'string' },
    note: { type: 'string' },
  },
};

const SLIP_SYSTEM = `You transcribe a photo posted in a Thai payment team's Telegram group for a financial audit. Never guess.
Most photos are TrueMoney Wallet "โอนเงินสำเร็จ" (transfer successful) slips — saved e-slip images or a phone screen
photographed with another camera (angled, glare). Others are: a "confirm transfer" screen before the button is pressed
(kind "confirm" — not proof of a transfer), a wallet balance / home screen (kind "balance"), or anything else such as a
back-office table crop or a chat screenshot (kind "other").
For kind "slip" fill one entry per slip shown:
- amount (number), slip_datetime exactly as printed (e.g. "28 พ.ย. 2569 09:13:28"),
- sender_name, sender_phone as printed (usually masked like "06*-***-6863"),
- recipient_name, recipient_id as printed (a phone like "065-492-7340" or masked "09*-***-7263", or a bank account number),
- recipient_type as printed ("บัญชีทรูมันนี่", a bank name, or "บัญชีธนาคาร"),
- ref: the transaction reference number (หมายเลขอ้างอิงการทำรายการ / เลขที่รายการ) digits as printed,
- fee: the fee if printed (bank transfers), else null,
- unclear: field names you are not certain of. In numbers write "?" for an unreadable digit; never fill from another photo.
other_text: for non-slips, a short description plus any amount/time visible (no names). note: anything odd (duplicate-looking,
edited-looking, cut off, failed transfer). Use "" when there is nothing to say.`;

function client() {
  if (!engineEnabled()) throw new HttpError(503, 'ยังไม่ได้ตั้งค่า ANTHROPIC_API_KEY บนเซิร์ฟเวอร์ — เปิดใช้การตรวจอัตโนมัติไม่ได้');
  return new Anthropic({ apiKey: config.anthropicApiKey, timeout: 180_000, maxRetries: 3 });
}

const mediaTypeOf = (file) => (/\.png$/i.test(file) ? 'image/png' : /\.webp$/i.test(file) ? 'image/webp' : 'image/jpeg');

async function ask(system, schema, files, text, usage, model) {
  const content = files.map((f) => ({ type: 'image', source: { type: 'base64', media_type: mediaTypeOf(f), data: fs.readFileSync(f).toString('base64') } }));
  content.push({ type: 'text', text });
  let response;
  try {
    response = await client().beta.messages.create({
      model,
      max_tokens: 8000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
      system,
      messages: [{ role: 'user', content }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new HttpError(503, 'ANTHROPIC_API_KEY ไม่ถูกต้องหรือไม่มีสิทธิ์');
    if (e instanceof Anthropic.RateLimitError) throw new HttpError(429, 'Claude API ถูกใช้งานถี่เกินไป — ลดจำนวนงานพร้อมกันในตั้งค่าระบบแล้วลองใหม่');
    if (e instanceof Anthropic.BadRequestError) throw new HttpError(400, `Claude API ไม่รับคำขอ: ${e.message}`);
    if (e instanceof Anthropic.APIError) throw new HttpError(502, `Claude API ไม่ตอบสนอง (${e.status || 'error'})`);
    throw e;
  }
  if (usage) {
    usage.calls = (usage.calls || 0) + 1;
    usage.input_tokens = (usage.input_tokens || 0) + (response.usage?.input_tokens || 0);
    usage.output_tokens = (usage.output_tokens || 0) + (response.usage?.output_tokens || 0);
  }
  if (response.stop_reason === 'refusal') return null;
  const txt = response.content.find((b) => b.type === 'text')?.text;
  try {
    return JSON.parse(txt);
  } catch {
    return null;
  }
}

const blank = (s) => (typeof s === 'string' && s.trim() ? s.trim() : null);

/** One statement frame → rows (top to bottom as shown). Returns { rows, notList, dateHeader } or null on failure. */
export async function readFrame(file, { usage, model = engineModel() } = {}) {
  const out = await ask(FRAME_SYSTEM, FRAME_SCHEMA, [file], 'Transcribe every transaction row in this frame.', usage, model);
  if (!out) return null;
  const rows = (out.rows || []).map((r) => ({
    dir: ['in', 'out', 'other'].includes(r.dir) ? r.dir : null,
    label: blank(r.label),
    name: blank(r.name),
    time: /^\d{1,2}:\d{2}$/.test(r.time || '') ? r.time.padStart(5, '0') : null,
    amount: typeof r.amount === 'number' && Number.isFinite(r.amount) ? r.amount : null,
    partial: !!r.partial,
    unclear: Array.isArray(r.unclear) ? r.unclear : [],
  }));
  return { rows: out.not_list ? [] : rows, notList: !!out.not_list, dateHeader: blank(out.date_header) };
}

/** One Telegram photo → { kind, quality, slips: [...], other_text, note } or null on failure. */
export async function readSlip(file, { usage, model = engineModel() } = {}) {
  const out = await ask(SLIP_SYSTEM, SLIP_SCHEMA, [file], 'Transcribe this photo.', usage, model);
  if (!out) return null;
  return {
    kind: ['slip', 'confirm', 'balance', 'other'].includes(out.kind) ? out.kind : 'other',
    quality: out.quality || 'clear',
    slips: (out.slips || []).map((s) => ({
      amount: typeof s.amount === 'number' ? s.amount : null,
      slip_datetime: blank(s.slip_datetime),
      sender_name: blank(s.sender_name),
      sender_phone: blank(s.sender_phone),
      recipient_name: blank(s.recipient_name),
      recipient_id: blank(s.recipient_id),
      recipient_type: blank(s.recipient_type),
      ref: blank(s.ref),
      fee: typeof s.fee === 'number' ? s.fee : null,
      unclear: Array.isArray(s.unclear) ? s.unclear : [],
    })),
    other_text: blank(out.other_text),
    note: blank(out.note),
  };
}

/** Rough cost in THB for the usage block (Anthropic list prices per 1M tokens, Nov 2026: Opus 5.5 $4/$20, Sonnet 5.5 $2/$10, Haiku 5.5 $0.10/$0.50). */
export function estimateCostThb(usage, model) {
  if (!usage) return null;
  const perM = { 'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5] }[model] || [2, 10];
  const usd = ((usage.input_tokens || 0) * perM[0] + (usage.output_tokens || 0) * perM[1]) / 1e6;
  return Math.round(usd * 36 * 100) / 100;
}
