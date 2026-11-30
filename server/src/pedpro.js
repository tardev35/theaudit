// PEDPRO (back office) — one long-lived headless Chromium session (Playwright, persistent profile under data/pedpro) that
// logs in with the service account from .env, passes the Google Authenticator step (TOTP secret in .env, or a 6-digit code the
// admin types in the UI), stays on a PEDPRO page so the session keeps its activity, and reads "จัดการธนาคาร" through the page's
// own JSON API. Read-only: the only buttons it ever clicks are on the login form. Credentials never leave .env and are never logged.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config, ROOT_DIR } from './config.js';
import { HttpError } from './http.js';

export const pedproConfigured = () => !!(config.pedproUser && config.pedproPassword);
const SEARCH_PATH = '/v1/SpAgentBank/Search';
const PROFILE_DIR = path.resolve(ROOT_DIR, 'data', 'pedpro', 'profile');
const SHOT = path.resolve(ROOT_DIR, 'data', 'pedpro', 'last-error.png');
const OTP_WAIT_MS = 4 * 60 * 1000; // how long a login waits for the admin to type the 6-digit code
const KEEPALIVE_MS = 5 * 60 * 1000;

// ---------------------------------------------------------------- TOTP (RFC 6238, SHA-1, 30 s, 6 digits) — no dependency needed
function base32Decode(s) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '', out = [];
  for (const ch of String(s).toUpperCase().replace(/[^A-Z2-7]/g, '')) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
export function totp(secret, at = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const o = h[19] & 0xf;
  const code = ((h[o] & 0x7f) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 1_000_000;
  return String(code).padStart(6, '0');
}

// ---------------------------------------------------------------- session state
const S = {
  context: null, page: null, api: null,
  loggedIn: false, loggingIn: false, needsOtp: false, otpResolver: null,
  since: null, lastSeen: null, lastError: null, step: null, keepalive: null,
};

export function pedproSessionStatus() {
  return { configured: pedproConfigured(), totp: !!config.pedproTotpSecret, loggedIn: S.loggedIn, loggingIn: S.loggingIn, needsOtp: S.needsOtp, step: S.step, since: S.since, lastSeen: S.lastSeen, lastError: S.lastError };
}

/** The admin typed the 6-digit code in the UI. */
export function submitPedproOtp(code) {
  const c = String(code || '').replace(/\D/g, '');
  if (c.length !== 6) throw new HttpError(400, 'รหัสต้องเป็นตัวเลข 6 หลัก');
  if (!S.otpResolver) throw new HttpError(409, 'ตอนนี้ระบบไม่ได้รอรหัส OTP');
  S.otpResolver(c);
  S.otpResolver = null;
  S.needsOtp = false;
  return pedproSessionStatus();
}

async function snapshot(page) {
  try { fs.mkdirSync(path.dirname(SHOT), { recursive: true, mode: 0o700 }); await page.screenshot({ path: SHOT }); fs.chmodSync(SHOT, 0o600); } catch { /* best effort */ }
}

async function launch() {
  let chromium;
  try { ({ chromium } = await import('playwright')); } catch { throw new HttpError(503, 'ยังไม่ได้ติดตั้ง playwright บนเซิร์ฟเวอร์ (npm ci แล้ว npx playwright install chromium — ดู docs/DEPLOY.md)'); }
  fs.mkdirSync(PROFILE_DIR, { recursive: true, mode: 0o700 });
  const base = config.pedproUrl.replace(/\/+$/, '');
  const context = await chromium.launchPersistentContext(PROFILE_DIR, { headless: true, locale: 'th-TH', viewport: { width: 1366, height: 800 }, args: ['--disable-dev-shm-usage'] });
  const page = context.pages()[0] || (await context.newPage());
  const host = new URL(base).hostname;
  await page.route('**/*', (route) => {
    const h = new URL(route.request().url()).hostname;
    return h === host || h.endsWith('.run.app') || h.endsWith('.googleapis.com') || h.endsWith('.gstatic.com') ? route.continue() : route.abort();
  });
  page.on('request', (req) => { if (req.url().includes(SEARCH_PATH)) { const a = req.headers()['authorization']; if (a) S.api = { url: req.url(), auth: a }; } });
  context.on('close', () => { S.context = null; S.page = null; S.loggedIn = false; S.api = null; });
  S.context = context; S.page = page;
  return { page, base };
}

const onLogin = (page) => /\/login(\?|$)/.test(new URL(page.url()).pathname + new URL(page.url()).search);

/** Make sure a logged-in page exists; logs in (with OTP) when needed. `onStep` receives progress text. */
export async function ensurePedproSession({ onStep = () => {} } = {}) {
  if (!pedproConfigured()) throw new HttpError(503, 'ยังไม่ได้ตั้งค่า PEDPRO_USER / PEDPRO_PASSWORD ในไฟล์ .env ของเซิร์ฟเวอร์');
  if (S.loggingIn) throw new HttpError(409, 'กำลังล็อกอิน PEDPRO อยู่');
  const step = (t) => { S.step = t; onStep(t); };
  S.loggingIn = true; S.lastError = null;
  try {
    const { page, base } = S.page && !S.page.isClosed() ? { page: S.page, base: config.pedproUrl.replace(/\/+$/, '') } : await launch();
    step('เปิดหน้าจัดการธนาคาร');
    await page.goto(`${base}/agentfinance/sp-agent-bank`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(1500);
    if (onLogin(page)) {
      step('ล็อกอิน PEDPRO');
      await page.getByPlaceholder(/ชื่อผู้ใช้/).first().fill(config.pedproUser, { timeout: 15000 });
      await page.getByPlaceholder(/รหัสผ่าน/).first().fill(config.pedproPassword, { timeout: 15000 });
      await page.getByRole('button', { name: /เข้าสู่ระบบ/ }).click({ timeout: 15000 });
      const otpBox = page.locator('input[autocomplete="one-time-code"], input[maxlength="6"], input[placeholder*="OTP" i], input[placeholder*="6 หลัก"], input[placeholder*="รหัสยืนยัน"], input[placeholder*="Authenticator" i]').first();
      const errBox = page.locator('.ant-message-error, .ant-message-notice, .ant-form-item-explain-error, [role=alert]').first();
      let outcome = await Promise.race([
        page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 30000 }).then(() => 'ok'),
        otpBox.waitFor({ state: 'visible', timeout: 30000 }).then(() => 'otp'),
        errBox.waitFor({ state: 'visible', timeout: 30000 }).then(() => 'error'),
      ]).catch(() => 'timeout');
      if (outcome === 'otp') {
        let code;
        if (config.pedproTotpSecret) {
          step('ใส่รหัส Authenticator (อัตโนมัติ)');
          code = totp(config.pedproTotpSecret);
        } else {
          step('รอรหัส 6 หลักจาก Google Authenticator');
          S.needsOtp = true;
          code = await new Promise((resolve, reject) => {
            S.otpResolver = resolve;
            setTimeout(() => { if (S.otpResolver) { S.otpResolver = null; S.needsOtp = false; reject(new HttpError(504, 'ไม่ได้รับรหัส OTP ภายใน 4 นาที — กดล็อกอินใหม่แล้วใส่รหัสจากแอป Authenticator')); } }, OTP_WAIT_MS);
          });
        }
        await otpBox.fill(code, { timeout: 10000 });
        // some forms submit on the 6th digit, others need the button
        const btn = page.getByRole('button', { name: /ยืนยัน|เข้าสู่ระบบ|ตกลง|Verify|Submit/i }).first();
        if (await btn.isVisible().catch(() => false)) await btn.click({ timeout: 5000 }).catch(() => {});
        else await otpBox.press('Enter').catch(() => {});
        outcome = await Promise.race([
          page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 30000 }).then(() => 'ok'),
          errBox.waitFor({ state: 'visible', timeout: 30000 }).then(() => 'error'),
        ]).catch(() => 'timeout');
      }
      if (outcome !== 'ok') {
        const msg = outcome === 'error' ? (await errBox.innerText().catch(() => '')).trim() : '';
        await snapshot(page);
        throw new HttpError(502, `ล็อกอิน PEDPRO ไม่สำเร็จ${msg ? `: ${msg.slice(0, 120)}` : ' (ไม่ได้รับการตอบกลับใน 30 วินาที)'}`);
      }
      S.since = new Date().toISOString();
      await page.goto(`${base}/agentfinance/sp-agent-bank`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    } else if (!S.since) S.since = new Date().toISOString(); // the persistent profile was still logged in
    if (!S.api) await page.waitForRequest((r) => r.url().includes(SEARCH_PATH), { timeout: 30000 }).catch(() => null);
    S.loggedIn = true; S.lastSeen = new Date().toISOString(); S.step = null;
    startKeepalive();
    return { page, base };
  } catch (e) {
    S.loggedIn = false; S.step = null; S.lastError = e instanceof HttpError ? e.message : `PEDPRO: ${e.message}`;
    throw e;
  } finally {
    S.loggingIn = false; S.needsOtp = false; S.otpResolver = null;
  }
}

/** The PEDPRO page polls its own notifications while open; on top of that reload it every few minutes and notice a lost session. */
function startKeepalive() {
  if (S.keepalive) return;
  S.keepalive = setInterval(async () => {
    const page = S.page;
    if (!page || page.isClosed()) { S.loggedIn = false; clearInterval(S.keepalive); S.keepalive = null; return; }
    try {
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(1500);
      if (onLogin(page)) { S.loggedIn = false; S.lastError = 'เซสชัน PEDPRO หลุด — กดล็อกอินใหม่'; }
      else S.lastSeen = new Date().toISOString();
    } catch (e) {
      S.lastError = `keepalive: ${e.message}`;
    }
  }, KEEPALIVE_MS);
  S.keepalive.unref?.();
}

export async function closePedproSession() {
  if (S.keepalive) { clearInterval(S.keepalive); S.keepalive = null; }
  const ctx = S.context;
  S.context = null; S.page = null; S.loggedIn = false; S.api = null; S.since = null;
  if (ctx) await ctx.close().catch(() => {});
}

/**
 * Fetch the bank-account register for the given PEDPRO agent codes (lower-case, e.g. ['tg', 'tdd', 'sb']).
 * Returns { fetchedAt, brands: { [agentCode]: { total, rows: RawRow[] } }, visible: string[] } — codes with no rows are left out.
 */
export async function fetchPedproAccounts(codes, { onStep = () => {} } = {}) {
  const { page } = await ensurePedproSession({ onStep });
  if (!S.api?.auth) throw new HttpError(502, 'ไม่พบ API ของหน้าจัดการธนาคาร (หน้า PEDPRO อาจเปลี่ยน)');
  const brands = {};
  for (const code of codes) {
    onStep(`ดึงบัญชีของ ${code}`);
    const out = await page.evaluate(async ({ url, auth, code }) => {
      const rows = [];
      let pageNo = 1, last = 1, total = 0;
      do {
        const res = await fetch(url, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: auth },
          body: JSON.stringify({ AgentCode: code, BankCode: '', BankAccNo: '', BankAccName: '', PageSize: 50, Page: pageNo }),
        });
        if (res.status === 401) return { error: 'unauthorized' };
        const j = await res.json();
        if (!j.Result) return { error: j.Remark || j.ErrorCode || `HTTP ${res.status}` };
        rows.push(...(j.Data || []));
        last = j.LastPage || 1;
        total = j.Total || rows.length;
        pageNo++;
      } while (pageNo <= last && pageNo < 40);
      return { total, rows };
    }, { url: S.api.url, auth: S.api.auth, code });
    if (out.error === 'unauthorized') { S.loggedIn = false; S.api = null; throw new HttpError(502, 'เซสชัน PEDPRO หมดอายุ — กดซิงก์อีกครั้งเพื่อล็อกอินใหม่'); }
    if (out.error) throw new HttpError(502, `PEDPRO ตอบผิดพลาดสำหรับ ${code}: ${out.error}`);
    if (out.rows.length) brands[code] = out;
  }
  S.lastSeen = new Date().toISOString();
  return { fetchedAt: new Date().toISOString(), brands, visible: Object.keys(brands) };
}
