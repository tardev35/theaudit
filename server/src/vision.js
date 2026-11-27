// Claude API vision: read a photo / screenshot of the daily roster (รายชื่อพนักงานเข้ากะ) into rows.
// The result is only a preview — a person checks and edits it before anything is saved.
import Anthropic from '@anthropic-ai/sdk';
import { config } from './config.js';
import { db } from './db.js';
import { HttpError } from './http.js';

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // Claude API per-image limit

export const visionEnabled = () => !!config.anthropicApiKey;

const ROW_FIELDS = ['brand', 'nickname', 'full_name', 'account_code', 'wallet', 'statement', 'check_status'];
const ROSTER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['date', 'shift', 'rows', 'notes'],
  properties: {
    date: { type: 'string', description: 'Roster date as YYYY-MM-DD in the Gregorian calendar, or "" if no date is visible' },
    shift: { type: 'string', description: 'Shift / time range as written, e.g. "07:00–19:00" or "กะเช้า", or ""' },
    notes: { type: 'string', description: 'Anything that could not be read reliably, in Thai, or ""' },
    rows: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ROW_FIELDS,
        properties: Object.fromEntries(ROW_FIELDS.map((f) => [f, { type: 'string' }])),
      },
    },
  },
};

const SYSTEM = `You transcribe images of a daily staff roster used by a Thai audit team: which staff member and which
TrueMoney (TrueWallet) account each brand used that day. The image may be a spreadsheet screenshot (columns such as
แบรนด์, ชื่อเล่น, ชื่อ-นามสกุล, รหัสบัญชี, Wallet (4 ตัวท้าย), Statement ที่ส่ง, สถานะตรวจ) or a summary card
(แบรนด์ / พนักงาน "ชื่อ-นามสกุล (ชื่อเล่น)" / จำนวน / ผลตรวจ).

Rules:
- One output row per staff member. When one cell lists several people ("A (x) / B (y)"), output one row each with the same brand.
- Copy text exactly as written (Thai spelling, account codes like "TW-ชื่อเล่น-ชื่อ-1234", wallets like "*1234").
  Use "" for anything not shown. Never invent values; never fill a cell from the known-accounts list unless the image shows it.
- brand: the brand code as written (e.g. SF, TDD, WE).
- statement = what statement was sent (e.g. "คลิป ส่ง 18:40"); check_status = the audit status text. A summary card's
  ผลตรวจ pill (ผ่าน / REVIEW / ไม่มีรายการ) is NOT check_status — leave check_status "" for summary cards.
- date: convert a Thai Buddhist year to Gregorian (2569 -> 2026). Output YYYY-MM-DD or "".
- Put any unreadable or doubtful parts in notes (Thai).`;

function hints() {
  const brands = db.prepare('SELECT code, aliases FROM brands WHERE active = 1 ORDER BY sort').all();
  const accounts = db.prepare('SELECT account_code, wallet FROM accounts ORDER BY brand LIMIT 120').all();
  return [
    `Brand codes in use (alias in brackets): ${brands.map((b) => (b.aliases ? `${b.code} [${b.aliases}]` : b.code)).join(', ')}`,
    accounts.length
      ? `Known account codes, to help read blurry text only: ${accounts.map((a) => a.account_code).join(', ')}`
      : '',
  ].filter(Boolean).join('\n');
}

const toCE = (date) => {
  const m = String(date || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]) > 2400 ? Number(m[1]) - 543 : Number(m[1]);
  return `${y}-${m[2]}-${m[3]}`;
};

/** Returns { date, shift, notes, rows: [{brand, nickname, ...}], model, usage }. */
export async function readRosterImage(buffer, mediaType) {
  if (!visionEnabled()) {
    throw new HttpError(503, 'ยังไม่ได้เปิดใช้การอ่านรูปภาพ — ผู้ดูแลระบบต้องใส่ ANTHROPIC_API_KEY ในไฟล์ .env ของเซิร์ฟเวอร์');
  }
  if (!IMAGE_TYPES.includes(mediaType)) throw new HttpError(400, 'รองรับเฉพาะรูป PNG, JPG, WEBP หรือ GIF');
  if (!buffer?.length) throw new HttpError(400, 'ไม่พบไฟล์รูป');
  if (buffer.length > MAX_IMAGE_BYTES) throw new HttpError(413, 'รูปใหญ่เกิน 5 MB — ย่อรูปหรือครอปเฉพาะตารางก่อน');

  const client = new Anthropic({ apiKey: config.anthropicApiKey, timeout: 120_000, maxRetries: 2 });
  let response;
  try {
    response = await client.beta.messages.create({
      model: config.anthropicModel,
      max_tokens: 16000,
      // Refusal fallback: if the model declines, the API re-runs the request on a fallback model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: ROSTER_SCHEMA } },
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: buffer.toString('base64') } },
            { type: 'text', text: `${hints()}\n\nTranscribe the roster in this image.` },
          ],
        },
      ],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      throw new HttpError(503, 'ANTHROPIC_API_KEY ไม่ถูกต้องหรือไม่มีสิทธิ์ — ตรวจสอบ key ในไฟล์ .env ของเซิร์ฟเวอร์');
    }
    if (e instanceof Anthropic.RateLimitError) throw new HttpError(429, 'Claude API ถูกใช้งานถี่เกินไป ลองใหม่อีกครั้งในอีกสักครู่');
    if (e instanceof Anthropic.BadRequestError) throw new HttpError(400, `Claude API ไม่รับคำขอ: ${e.message}`);
    if (e instanceof Anthropic.APIError) throw new HttpError(502, 'Claude API ไม่ตอบสนอง ลองใหม่อีกครั้ง');
    throw e;
  }

  if (response.stop_reason === 'refusal') throw new HttpError(422, 'Claude ไม่สามารถอ่านรูปนี้ได้ — ลองใช้รูปที่เห็นเฉพาะตารางรายชื่อ');
  if (response.stop_reason === 'max_tokens') throw new HttpError(422, 'รูปมีรายการมากเกินไป — แบ่งเป็นหลายรูปแล้วนำเข้าทีละรูป');
  const text = response.content.find((b) => b.type === 'text')?.text;
  let out;
  try {
    out = JSON.parse(text);
  } catch {
    throw new HttpError(502, 'อ่านผลจาก Claude API ไม่ได้ ลองใหม่อีกครั้ง');
  }
  const rows = (Array.isArray(out.rows) ? out.rows : []).map((r) =>
    Object.fromEntries(ROW_FIELDS.map((f) => [f, typeof r?.[f] === 'string' ? r[f] : ''])),
  );
  return {
    date: toCE(out.date),
    shift: out.shift?.trim() || null,
    notes: out.notes?.trim() || null,
    rows,
    model: response.model,
    usage: { input_tokens: response.usage?.input_tokens, output_tokens: response.usage?.output_tokens },
  };
}
