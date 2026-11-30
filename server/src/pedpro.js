// PEDPRO (back office) — headless Playwright session that logs in with the service account from .env and reads the
// "จัดการธนาคาร" register of every brand through the page's own JSON API. Read-only: it never clicks anything but the
// login button. Credentials live only in the server's .env (PEDPRO_USER / PEDPRO_PASSWORD) and are never logged.
import { config } from './config.js';
import { HttpError } from './http.js';

export const pedproConfigured = () => !!(config.pedproUser && config.pedproPassword);

const SEARCH_PATH = '/v1/SpAgentBank/Search';

/**
 * Fetch the bank-account register for the given PEDPRO agent codes (lower-case, e.g. ['tg', 'tdd', 'sb']).
 * Returns { fetchedAt, brands: { [agentCode]: { total, rows: RawRow[] } }, visible: string[] } — codes with no rows are left out.
 * RawRow is PEDPRO's own shape (BankCode, BankAccNo, BankAccName, BankType W|D, AccType, IsActive, BankRemark, BankGroupName, SmsNumber, IsWebhook, Id).
 */
export async function fetchPedproAccounts(codes, { onStep = () => {} } = {}) {
  if (!pedproConfigured()) throw new HttpError(503, 'ยังไม่ได้ตั้งค่า PEDPRO_USER / PEDPRO_PASSWORD ในไฟล์ .env ของเซิร์ฟเวอร์');
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    throw new HttpError(503, 'ยังไม่ได้ติดตั้ง playwright บนเซิร์ฟเวอร์ (npm install แล้ว npx playwright install chromium — ดู docs/DEPLOY.md)');
  }
  const base = config.pedproUrl.replace(/\/+$/, '');
  onStep('เปิดเบราว์เซอร์');
  const browser = await chromium.launch({ headless: true, args: ['--disable-dev-shm-usage'] });
  try {
    const ctx = await browser.newContext({ locale: 'th-TH', viewport: { width: 1366, height: 800 } });
    const page = await ctx.newPage();
    // only PEDPRO and its API are allowed to load; everything else (fonts, trackers) is dropped to keep the run short
    const apiHost = new URL(base).hostname;
    await page.route('**/*', (route) => {
      const host = new URL(route.request().url()).hostname;
      return host === apiHost || host.endsWith('.run.app') || host.endsWith('.googleapis.com') ? route.continue() : route.abort();
    });
    let api = null;
    page.on('request', (req) => {
      if (!api && req.url().includes(SEARCH_PATH)) api = { url: req.url(), auth: req.headers()['authorization'] || null };
    });

    onStep('ล็อกอิน PEDPRO');
    await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.getByPlaceholder(/ชื่อผู้ใช้/).first().fill(config.pedproUser, { timeout: 15000 });
    await page.getByPlaceholder(/รหัสผ่าน/).first().fill(config.pedproPassword, { timeout: 15000 });
    await page.getByRole('button', { name: /เข้าสู่ระบบ/ }).click({ timeout: 15000 });
    // either we leave /login, or PEDPRO shows an error toast (wrong password etc.) — whichever comes first
    const errBox = page.locator('.ant-message-error, .ant-message-notice, .ant-form-item-explain-error, [role=alert]').first();
    const outcome = await Promise.race([
      page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 30000 }).then(() => 'ok'),
      errBox.waitFor({ state: 'visible', timeout: 30000 }).then(() => 'error'),
    ]).catch(() => 'timeout');
    if (outcome !== 'ok') {
      const msg = outcome === 'error' ? (await errBox.innerText().catch(() => '')).trim() : '';
      throw new HttpError(502, `ล็อกอิน PEDPRO ไม่สำเร็จ${msg ? `: ${msg.slice(0, 120)}` : ' (ไม่ได้รับการตอบกลับใน 30 วินาที — ตรวจสอบ PEDPRO_USER / PEDPRO_PASSWORD)'}`);
    }

    onStep('เปิดหน้าจัดการธนาคาร');
    await page.goto(`${base}/agentfinance/sp-agent-bank`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    if (!api) await page.waitForRequest((r) => r.url().includes(SEARCH_PATH), { timeout: 30000 }).catch(() => null);
    if (!api?.auth) throw new HttpError(502, 'ไม่พบ API ของหน้าจัดการธนาคาร (หน้า PEDPRO อาจเปลี่ยน)');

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
          const j = await res.json();
          if (!j.Result) return { error: j.Remark || j.ErrorCode || `HTTP ${res.status}` };
          rows.push(...(j.Data || []));
          last = j.LastPage || 1;
          total = j.Total || rows.length;
          pageNo++;
        } while (pageNo <= last && pageNo < 40);
        return { total, rows };
      }, { url: api.url, auth: api.auth, code });
      if (out.error) throw new HttpError(502, `PEDPRO ตอบผิดพลาดสำหรับ ${code}: ${out.error}`);
      if (out.rows.length) brands[code] = out;
    }
    return { fetchedAt: new Date().toISOString(), brands, visible: Object.keys(brands) };
  } finally {
    await browser.close().catch(() => {});
  }
}
