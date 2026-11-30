# Central Audit API

Base URL: `/api` (server on port 4000; Vite dev server proxies `/api` to it).
All responses are JSON. Errors return a non-2xx status with `{ "error": "ข้อความภาษาไทย" }`.
`401` means not logged in (client should show the login page). `403` means the role is not allowed.

Auth is a session cookie (`ac_session`, httpOnly) set by `POST /api/auth/login`.
Import endpoints also accept `Authorization: Bearer <IMPORT_TOKEN>` (for scripts / Claude in Chrome).

Roles: `viewer` = read only · `auditor` = viewer + imports + case updates · `admin` = everything (users, settings, brands, deleting import batches).

## Common query filters

| param | meaning |
|---|---|
| `brand` | brand code (`SF`, `TD`, …). Empty / missing = all brands |
| `from`, `to` | `YYYY-MM-DD`, inclusive. Dates are local (Asia/Bangkok) strings, never converted |

## Types

```ts
type Result = 'PENDING' | 'MATCH' | 'REVIEW' | 'VIOLATION'   // PENDING = รอตรวจคลิป (PEDPRO + slip checked, statement video not yet) — no case, not an exception
type CaseStatus = 'open' | 'checking' | 'resolved' | null   // null for MATCH rows
type Department = 'deposit' | 'withdraw' | 'marketing' | 'other'

type User = { id: number, username: string, display_name: string | null, role: 'admin' | 'auditor' | 'viewer' }
type Brand = { code: string, name: string | null, aliases: string, active: 0 | 1, sort: number }

type Txn = {
  id: number, brand: string, department: Department,
  txn_type: string,            // 'ฝาก' | 'ถอน' | 'โอนทุน' (other raw values possible)
  txn_at: string,              // 'YYYY-MM-DD HH:MM:SS'
  txn_date: string,            // 'YYYY-MM-DD'
  account_code: string | null, // รหัสบัญชี e.g. 'TW-เอ-สมหญิง-1234'
  wallet_account: string | null, // บัญชี TrueMoney e.g. '*1234 เอ (สมหญิง ตัวอย่าง)'
  system_amount: number | null,  // ยอดระบบ
  slip_amount: number | null,    // ยอดในสลิป Telegram
  slip_info: string | null,      // เวลาสลิป / บัญชีผู้โอน
  slip_ref: string | null,       // เลขอ้างอิงบนสลิป (หมายเลขอ้างอิงการทำรายการ)
  slip_ref_count: number,        // rows sharing this slip_ref (0 when none) — >1 means one slip used for several withdrawals
  clip_amount: number | null,    // ยอดในคลิป
  amount: number | null,         // system ?? slip ?? clip
  username: string | null, customer_name: string | null,
  channel: string | null,        // ช่องทาง / คิว e.g. 'TrueWallet', 'โอนมือ / SFWD02'
  result: Result,
  result_label: string,          // label as written in the sheet; may differ from result, e.g. 'ไม่ได้โอน' (result REVIEW)
  detail: string | null,         // รายละเอียด (auditor's explanation)
  extra: Record<string, string> | null,
  case_status: CaseStatus, case_note: string | null, case_by: string | null, case_at: string | null,
  batch_id: number | null, source_key: string | null,
  side: 'front' | 'back',        // TrueWallet หน้าบ้าน (ทีมการตลาด/หน้าบ้าน — ข้อมูลทั้งหมดตอนนี้) | หลังบ้าน (แอดมินตอบแชท — ยังไม่ตรวจ)
  account_status: string | null  // status of account_code in Master Mapping: 'หลัก' | 'สำรอง' | 'ห้ามใช้' | null (not in mapping)
}
```

## Auth & meta

| method | path | body | response |
|---|---|---|---|
| POST | `/auth/login` | `{ username, password }` | `{ user: User }` |
| POST | `/auth/logout` | – | `{ ok: true }` |
| GET | `/auth/me` | – | `{ user: User }` or 401 |
| POST | `/auth/password` | `{ currentPassword, newPassword }` | `{ ok: true }` |
| GET | `/meta` | – | `{ user: User, brands: Brand[] (active only, sorted), latestDate: 'YYYY-MM-DD' \| null, openCases: number }` |

`latestDate` = newest `txn_date` in the database; use it as the default date filter. `openCases` = count of `case_status IN ('open','checking')` across all dates/brands (sidebar badge).

## Dashboard

`GET /stats/overview?brand&from&to`

```ts
{
  range: { from, to, prevFrom, prevTo },          // prev = same-length period right before `from`
  totals: {
    total, match, review, violation, openCases,
    depositCount, withdrawCount, capitalCount,      // capital = 'โอนทุน'
    depositAmount, withdrawAmount, capitalAmount,   // sums of system_amount (capital: amount)
    exceptionAmount                                 // sum of amount where result IN ('REVIEW','VIOLATION') (PENDING excluded)
  },
  prev: { total, match, review, violation },
  departments: [{ key: Department, total, match, review, violation }],   // always all 4 keys
  trend: [{ date, total, match, review, violation }],  // 7 days ending at `to`, or the whole range if longer (max 62 days); zero-filled
  brands: [{ brand, total, match, review, violation, depositCount, withdrawCount,
             depositAmount, withdrawAmount, firstAt, lastAt, accounts }],   // brands with data in range, sorted by brand sort order
  latestExceptions: Txn[]                          // newest 8 rows with result IN ('REVIEW','VIOLATION')
}
```

## Transactions

`GET /transactions` — filters: common + 
`department`, `type` (txn_type), `result` (comma list, e.g. `REVIEW,VIOLATION`), `exceptions=1` (result IN REVIEW/VIOLATION — PENDING is not an exception), `slip_ref` (exact; all rows claiming one slip),
`case` (comma list of open/checking/resolved), `q` (search username / customer / account / wallet / detail / slip_info / slip_ref),
`account` (exact account_code; `__none__` = empty), `channel` (exact), `page` (1-based), `pageSize` (≤ 500, default 50),
`sort` (`txn_at` | `brand` | `amount` | `system_amount` | `clip_amount` | `result` | `case_status`), `dir` (`asc` | `desc`; default `txn_at asc`).
`from`/`to` are optional here (omit both = all dates).

```ts
{
  rows: Txn[], total, page, pageSize,
  summary: { total, match, review, violation, systemAmount, clipAmount },   // over all filtered rows, not just the page
  facets: { accounts: [{ value, count }], channels: [{ value, count }], types: [{ value, count }] }
          // computed with brand/date/department filters only, for filter dropdowns
}
```

| method | path | body | response |
|---|---|---|---|
| GET | `/transactions/export?<same filters>` | – | `text/csv` (UTF-8 BOM, opens in Excel) |
| GET | `/transactions/:id` | – | `Txn` |
| PATCH | `/transactions/:id` | `{ case_status?, case_note? }` | `Txn` (auditor+) |
| POST | `/transactions/bulk-case` | `{ ids: number[], case_status, case_note? }` | `{ updated: number }` (auditor+) |

Only REVIEW / VIOLATION rows have a case. Setting `case_status` on a MATCH or PENDING row returns 400.

## Audit API (auditor+ or Bearer IMPORT_TOKEN)

Direct writes from the audit team's Claude, replacing the Google Sheet. Full contract (Thai, for the team): `docs/AUDIT-API.md`.

| method | path | body / response |
|---|---|---|
| POST | `/audit/results` | `{ brand, date, shift?, mode?: 'upsert' \| 'replace', title?, dryRun?, rows: object[] }` → `ImportResult`. `replace` scope = `brand\|date[\|shift]` |
| GET | `/audit/results?brand&date&result?&limit?` | → `{ brand, date, total, rows: Txn[] }` |
| PUT | `/audit/accounts` | `{ mode?, accounts: [{ account_code, brand, wallet, owner, status, note }], dryRun? }` → `ImportResult` (kind accounts) |
| PUT | `/audit/rules` | `{ rules: [{ name, condition, result }], dryRun? }` → `ImportResult` (kind rules; replaces all) |
| GET | `/audit/reference` | → `{ brands, accounts, rules, results }` |

Row keys may be field names (`txn_at`, `system_amount`, …) or Thai sheet headers, mixed freely.
Compact form: `columns: string[]` + `rows: any[][]` (each row an array in column order) — what the team's Claude uses, sent in batches of ≤ 100 rows with `mode: 'upsert'`.
In a replace-scope import (sheet tab or `mode: 'replace'`), if any row fails to parse, nothing is removed (warning added).

## Imports (auditor+ or Bearer IMPORT_TOKEN)

| method | path | body | notes |
|---|---|---|---|
| POST | `/imports/gsheet` | `{ url?, dryRun? }` | Downloads the Google Sheet (must be shared "anyone with the link"). `url` defaults to the saved setting |
| POST | `/imports/workbook?filename=&dryRun=1` | raw file bytes, `Content-Type: application/octet-stream` | `.xlsx` / `.xls` / `.csv`; max 50 MB |
| POST | `/imports/table` | `{ table?: string[][], rows?: object[], source?: 'paste' \| 'csv' \| 'api', sourceName?, defaultBrand?, date?, dryRun? }` | `table` = cells incl. header row (title rows above it are fine). `rows` = objects keyed by header names (Thai or English field names) |

Workbook rules: a tab named `<BRAND> <DD-MM>` (e.g. `SF 21-11`, `TDD 21-11`) is one brand-day. Re-importing the same brand-day
**replaces** it: rows are upserted by a stable key, rows no longer in the tab are removed, case status/notes are kept.
Tab `Master Mapping` → accounts whitelist, tab `Rule Setting` → rules. Other tabs (e.g. `Dashboard`) are skipped.

```ts
type ImportResult = {
  dryRun: boolean,
  sheets: [{
    name: string,                                   // tab name or file name
    kind: 'transactions' | 'accounts' | 'rules' | 'skipped',
    brand: string | null, date: string | null, shift: string | null, title: string | null,
    rows: number,                                   // parsed rows (or accounts/rules count)
    counts: { pending, match, review, violation },
    inserted, updated, unchanged, removed,          // 0 when dryRun; updated = existing rows whose verdict/detail changed
    errors: string[], warnings: string[],
    sample: Txn-like[],                             // first 20 normalized rows (dryRun only)
    batchId: number | null
  }],
  totals: { rows, inserted, updated, unchanged, removed, errors }
}
```

| method | path | response |
|---|---|---|
| GET | `/imports?page&pageSize` | `{ rows: Batch[], total }` |
| DELETE | `/imports/:id` (admin) | `{ deleted: number }` — removes the batch and the rows currently attributed to it |

```ts
type Batch = { id, source, source_name, source_key, brand, audit_date, shift, title, row_count, inserted, updated, removed,
               errors: string[], created_by, created_at, current_rows, match, review, violation, pending }
```

## Reports (all support `&format=csv`)

| path | response rows |
|---|---|
| `/reports/brands?from&to&department` | `{ brand, total, match, review, violation, depositCount, depositAmount, withdrawCount, withdrawAmount, capitalAmount, exceptionAmount, openCases }` |
| `/reports/daily?brand&from&to&department` | `{ date, total, match, review, violation, depositAmount, withdrawAmount }` |
| `/reports/accounts?brand&from&to` | `{ account_code, wallet_account, brand, total, depositCount, depositAmount, withdrawCount, withdrawAmount, match, review, violation, mappingStatus, mappingBrand }` |

Response shape: `{ rows: [...] }`.

## Users (admin)

| method | path | body |
|---|---|---|
| GET | `/users` | → `{ rows: [{ id, username, display_name, role, active, created_at, last_login_at }] }` |
| POST | `/users` | `{ username, display_name?, role, password }` (password ≥ 8 chars) |
| PATCH | `/users/:id` | `{ display_name?, role?, active?, password? }` |
| DELETE | `/users/:id` | cannot delete yourself or the last admin |

## Settings & reference data

| method | path | body / response |
|---|---|---|
| GET | `/settings` | → `{ gsheetUrl, syncIntervalMin, lastSyncAt, lastSyncSummary, lastSyncError, importTokenConfigured }` |
| PUT | `/settings` (admin) | `{ gsheetUrl?, syncIntervalMin? }` (0 = auto-sync off) |
| GET | `/brands` | → `{ rows: Brand[] }` (all, incl. inactive) |
| PATCH | `/brands/:code` (admin) | `{ name?, aliases?, active? }` |
| GET | `/accounts` | → `{ rows: Account[] }` (see Master Mapping CRUD below; includes `nickname`, `side`) |
| GET | `/rules` | → `{ rows: [{ id, sort, name, condition, result }] }` |
| GET | `/activity?page&pageSize` | → `{ rows: [{ id, at, actor, action, detail }], total }` |

## TrueWallet หน้าบ้าน / หลังบ้าน (`side`)

Every transaction has `side: 'front' | 'back'` (default `front`; all data imported so far is `front`).
`GET /transactions`, `/transactions/export`, `/stats/overview` and `/reports/*` accept an optional `side` filter (omit = both).
`POST /audit/results` accepts an optional `side` (default `front`).

## ทะเบียนบัญชี — daily roster (staff + TrueWallet accounts used per day)

```ts
type RosterRow = {
  id: number, roster_date: string /* YYYY-MM-DD */, shift: string | null /* '07:00–19:00' | 'กะเช้า' */,
  side: 'front' | 'back', brand: string /* canonical code */,
  nickname: string | null, full_name: string | null, account_code: string | null, wallet: string | null /* '*1234' */,
  statement: string | null    /* what statement was sent, e.g. 'คลิป ส่ง 18:40', 'PDF มีรหัส ส่ง 18:56 (ไม่ได้เปิด)' */,
  check_status: string | null /* e.g. 'ตรวจแล้ว (PEDPRO+คลิป)', 'ตรวจได้เฉพาะฝั่งระบบ', 'รอหลังบ้าน' */,
  note: string | null, source: 'manual' | 'sheet' | 'api', updated_by: string | null, updated_at: string,
  mapping_status: string | null  // status of account_code in Master Mapping ('หลัก' | 'สำรอง' | 'ห้ามใช้'); null = not in Master Mapping
  mapping_brand: string | null   // brand text of that account in Master Mapping, e.g. 'SM / WP'
}
```

| method | path | body / response |
|---|---|---|
| GET | `/roster?date=YYYY-MM-DD&side=front` | → `{ date, rows: RosterRow[], recentDates: string[] }` (`recentDates` = up to 30 newest dates that have rows; `date` defaults to the newest) |
| POST | `/roster` (auditor+) | `{ roster_date, shift?, side?, brand, nickname?, full_name?, account_code?, wallet?, statement?, check_status?, note? }` → `RosterRow` |
| PATCH | `/roster/:id` (auditor+) | any of the fields above → `RosterRow` (row becomes `source: 'manual'` so imports never overwrite it) |
| DELETE | `/roster/:id` (auditor+) | → `{ ok: true }` |
| POST | `/roster/copy` (auditor+) | `{ from, to, side? }` → `{ copied }` — copies staff/accounts of `from` into `to` (statement and check_status cleared); 409 if `to` already has rows |
| GET | `/roster/summary?date&side=front` | → `RosterSummary` (below) |

```ts
type RosterSummary = {
  date: string, shift: string | null, side: 'front' | 'back',
  brands: [{
    brand: string,
    staff: [{ nickname, full_name, account_code, wallet }],
    staffCount: number,
    total: number, match: number, review: number, violation: number,   // transactions of that brand on that date/side
    openReview: number, openViolation: number,                          // REVIEW / VIOLATION whose case is not resolved yet
    result: 'pass' | 'review' | 'violation' | 'none'   // none = no transactions; else by UNRESOLVED cases: openViolation > openReview > pass
  }],                                    // union of roster brands and brands with transactions, in brand sort order
  groups: { pass: string[], review: string[], violation: string[], none: string[] }   // brand codes per result
}
```

Brands are validated with the brand list / aliases (`TDD` → `TD`, `WE` → `WP`); unknown brand → 400.
A sheet tab named `Roster DD-MM` is imported as roster for that date (ImportResult `kind: 'roster'`); it replaces earlier
sheet-sourced rows of that date and never touches manual rows (an incoming row whose brand + account already exists as a manual row is skipped).

## Master Mapping CRUD (บัญชีที่อนุญาต)

```ts
type Account = { id, account_code, brand /* may be 'SM / WP' */, wallet, nickname, owner /* full name */,
                 status /* 'หลัก' | 'สำรอง' | 'ห้ามใช้' */, txn_type /* 'ฝาก' | 'ถอน' | 'ฝาก+ถอน' | null — what PEDPRO uses the wallet for */,
                 side: 'front' | 'back', note, updated_at }
```

| method | path | body / response |
|---|---|---|
| GET | `/accounts?side=` | → `{ rows: Account[] }` |
| POST | `/accounts` (admin) | `{ account_code, brand, wallet?, nickname?, owner?, status?, txn_type?, side?, note? }` → `Account` (409 if account_code exists; `txn_type` accepts `ฝาก/ถอน`, `D+W` … and is normalised, 400 otherwise) |
| PATCH | `/accounts/:id` (admin) | partial → `Account` |
| DELETE | `/accounts/:id` (admin) | → `{ ok: true }` |
| GET | `/accounts/sync-pedpro` (admin) | → `{ running, step, startedAt, finishedAt, error, result, configured, last }` — state of "ซิงก์จาก PEDPRO" |
| GET | `/pedpro/session` (admin) | → `{ configured, totp, loggedIn, loggingIn, needsOtp, step, since, lastSeen, lastError }` — the long-lived headless PEDPRO session (also under `session` in the sync state) |
| POST | `/pedpro/login` (admin) · `/pedpro/otp { code }` · `/pedpro/logout` | start a login (202; when `needsOtp` the admin posts the 6-digit Authenticator code within 4 minutes unless `PEDPRO_TOTP_SECRET` is set) · drop the session |
| POST | `/accounts/sync-pedpro` (admin) | `{ dryRun? }` → 202 + state. Headless Playwright logs in with `PEDPRO_USER/PASSWORD`, reads จัดการธนาคาร of every brand code/alias, rebuilds `pedpro_accounts`, and applies the Master Mapping rules (`server/src/accounts-sync.js`). `result.changes[]` = `{ op: insert\|move\|update, code, brand, wallet, status, from, fromBrand, why }`. 409 while running, 503 when not configured |

## Audit API additions (token)

| method | path | body / response |
|---|---|---|
| PUT | `/audit/roster` | `{ date, shift?, side?, mode?: 'replace' \| 'upsert' (default replace), rows: object[] \| (columns + rows arrays), dryRun? }` → `{ dryRun, date, rows, inserted, updated, removed, keptManual, errors: string[] }`. Row fields: `brand, nickname, full_name, account_code, wallet, statement, check_status, note` (or the sheet's Thai headers) |
| GET | `/audit/roster?date&side` | → `{ date, rows: RosterRow[] }` |

## ทะเบียนบัญชี — import (file / paste / image)

Read first (preview, nothing saved), then save what the user confirmed. auditor+.

| method | path | body / response |
|---|---|---|
| POST | `/roster/parse/file?filename=` | raw `.xlsx` / `.csv` bytes → `RosterPreview` (+ `sheet`: the tab used — a tab named `Roster…` first, else the first tab with a roster header) |
| POST | `/roster/parse/table` | `{ table: string[][] }` (TSV pasted from Google Sheets, parsed in the browser) → `RosterPreview` |
| POST | `/roster/parse/image` | raw image bytes, `Content-Type: image/png \| image/jpeg \| image/webp \| image/gif`, ≤ 5 MB → `RosterPreview` (+ `notes`, `model`, `usage`). Read by Claude API; 503 when `ANTHROPIC_API_KEY` is not set |
| POST | `/roster/import` | `{ date, shift?, side?, source: 'sheet' \| 'image', mode?: 'replace' \| 'upsert', rows }` → `{ date, side, source, rows, inserted, updated, unchanged, removed, keptManual }`. 400 if any row's brand is unknown. `replace` only replaces rows of the same `source` for that day; manual rows are never touched |

```ts
type RosterPreview = {
  source: 'sheet' | 'image', date: string | null, shift: string | null, unknownBrands: number,
  rows: [{ brand: string | null /* null = unknown, see brand_raw */, brand_raw, nickname, full_name, account_code, wallet,
           statement, check_status, note, mapping_status, mapping_brand }]
}
```

`GET /meta` also returns `features: { rosterImage: boolean }` (image reading available).

## รอตรวจคลิป (`PENDING`) and slip references

Two-phase audit per shift: during the day Claude checks PEDPRO + Telegram slips and sends rows with result `PENDING`
(label `รอตรวจคลิป`); at shift end it reads the statement video and re-sends the same rows with the final verdict.

- `result` adds `'PENDING'`. Labels `รอตรวจคลิป`, `รอตรวจ`, `รอคลิป`, `PENDING` and an **empty** result map to it.
  PENDING rows have `case_status = null` and are **not** exceptions: `exceptions=1` now means `result IN ('REVIEW','VIOLATION')`;
  case PATCH / bulk-case refuse PENDING rows. A PENDING row that later becomes REVIEW/VIOLATION opens a case.
- Every count block gains `pending`: `/stats/overview` `totals.pending`, `prev.pending`, `departments[].pending`,
  `trend[].pending`, `brands[].pending`; `/reports/brands|daily|accounts` rows gain `pending`; `/transactions` `summary.pending`.
  `/transactions?result=PENDING` filters them.
- `/roster/summary` brand `result` adds `'pending'` (no open REVIEW/VIOLATION but some rows still PENDING) with count `pending`,
  and `groups.pending`. Order: violation > review > pending > pass.
- New transaction field `slip_ref` (เลขอ้างอิงสลิป; field aliases `slip_ref`, `เลขอ้างอิง`, `หมายเลขอ้างอิง`) + derived `slip_ref_count`.
  Not part of the row identity. The UI should flag `slip_ref_count > 1` as "สลิปซ้ำ" (one slip claimed for several withdrawals).

## Public reports (no login)

Read-only pages shared by link, e.g. the automated-audit pilot sent to the team. Client route: `/r/:slug`.

- `GET /api/public/reports/:slug` → the prepared JSON file `<data dir>/reports/<slug>.json` (404 `ไม่พบรายงาน` otherwise).
  Slug: `^[a-z0-9][a-z0-9-]{11,79}$` — use a long random one (e.g. `tw-pilot-<18 hex>`); there is no listing endpoint.
  Headers: `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store`; the SPA route `/r/*` is also served with `X-Robots-Tag`.
- The server never builds these from the DB. Files are written by scripts and copied to the server, and must already be
  privacy-safe: **no username**, customer names masked as TrueMoney shows them (`ชื่อ ส***`), phone/account numbers as last 4 digits.
- Shape (used by `client/src/pages/PublicReport.jsx`):
  ```
  { title, generatedAt, privacy, method: [{ step, detail }],
    days: [{ key, brand, date, wallet: { last4, nickname, shift }, pedproNote,
             sources: { pedpro: { in: { count, sum }, out: { count, sum } }, video: { in: { count }, out: { count }, seconds, frames },
                        slips: { read, unclear, photos }, requests },
             summary: { rows, match, review, violation, must, info, agree, human, disagree, foundInVideo, videoRows },
             findings: [string], extras: [{ kind, time, amount, acct4, note, check? }],
             rows: [{ kind: 'ฝาก'|'ถอน'|'โอนทุน', time, done?, amount, customer, acct4, pedpro,
                      slip: { time, from4, ref4 } | null, video: { time, sec } | null,
                      result, label, check: 'must'|'info'|null, note, team: { result, label }, agree: 'yes'|'human'|'no' }] }] }
  ```

## Audit Engine (`/api/engine`, viewer reads · auditor writes)

One job = brand · date · wallet (last 4). Files live in `data/jobs/<id>/`; results are reviewed, then written to `transactions` through the
normal Audit API import (`source = 'engine'`). Server modules: `server/src/engine/*` (video → reader → stitch → match → confirm).

- `GET /status` → `{ enabled, apiKey, ffmpeg, model }`
- `GET /jobs?brand&from&to&limit` → `{ rows: [job + pedpro + hasVideo + hasExport], engine }`
- `POST /jobs { brand, date, wallet, account_code?, shift?, side? }` → job (409 when an active job for the same brand-day-wallet exists)
- `GET /jobs/:id` → job `{ …, progress, usage, summary, files: { video, export }, pedpro: { in, out, receivedAt, byBrand: [{ brand, in, out }] }, costThb, engine }` —
  `pedpro` covers every brand that reported this wallet on that day (a wallet may take deposits under another brand); rows carry `brand`
  and `POST /jobs/:id/confirm` writes one import per brand (`byBrand` in its result)
- `PATCH /jobs/:id { shift?, account_code?, geometry? }` · `DELETE /jobs/:id` (confirmed jobs: admin only; transactions stay)
- `PUT /jobs/:id/video` / `PUT /jobs/:id/export?filename=` — raw body streamed to disk (1 GB / 1.5 GB cap). The export upload parses the zip at once and
  returns `topics: { format, candidates: [{ id, photos, messages, score, samples }], auto, lastMessage }`; `POST /jobs/:id/topic { topic }` picks one.
- `GET /exports?date=YYYY-MM-DD&except=<jobId>` → `{ rows: [{ jobId, brand, jobDate, wallet, name, lastMessage, size, uploadedAt }] }` — exports already
  uploaded to jobs of that day ±1; `POST /jobs/:id/export/reuse { fromJobId }` hard-links that zip into this job (same response as the upload).
  One export of the whole Telegram group serves every brand of the day.
- `POST /jobs/:id/run` (needs video + export + PEDPRO rows + topic) · `POST /jobs/:id/cancel` (kills ffmpeg at once)
- `POST /jobs/:id/rematch` — re-run only the matching step from the stored evidence (no ffmpeg / Claude): after a PEDPRO re-send or a
  rule change. Rebuilds `job_rows` (row decisions are reset) and the summary (`rematchedAt`); returns the job plus `rematch: { rows, match, must }`
  Status: `created → queued → processing → ready → confirmed` (`failed` / `cancelled`). `progress = { step, done, total, message }`,
  steps `frames, read_frames, seams, recover, slips, match`.
- `GET /jobs/:id/rows` → `{ rows: [{ id, seq, kind, time, done, amount, customer, acct4, slip, video, request, result, label, check, note, team, agree,
  decision, decision_note, decided_by }], summary, status }` (`?full=1` adds `priv` for auditors)
- `PATCH /jobs/:id/rows/:rowId { decision: 'match'|'review'|'violation'|null, note }`
- `GET /jobs/:id/evidence?kind=video|slip|request` · `GET /jobs/:id/frames?sec=&span=` · `GET /jobs/:id/files/:fileId` (image, logged in)
- `POST /jobs/:id/confirm { dryRun? }` → import result + `{ rows, reuse, newRows, pending, byResult }`. Rows that already exist for the brand-day
  (PROMPT 1 / sheet) are re-sent with their own `txn_at/type/amount/username/channel`, so the existing row is updated (row_key kept).
  Undecided `check = 'must'` rows become REVIEW with a case.
- `POST /jobs/:id/share` → `{ slug, url }` writes a public report file (see Public reports) · `DELETE /jobs/:id/share`
- Settings (`PUT /settings`, admin): `engineModel` (`claude-haiku-5-5` default | `claude-sonnet-5-5` | `claude-opus-5-5`), `engineConcurrency` 1–8,
  `engineKeepVideoDays` 0–30, `engineParallel` 1–3 (jobs processed at once; default 1 — ffmpeg is CPU-heavy on the shared VPS).
  `GET /settings` returns them under `engine` with `models`; `engine.running` / `engine.queued` report the queue.
- `/meta.features.engine` is true when the API key is set and ffmpeg runs.

PEDPRO input: `POST /api/audit/pedpro` and `GET /api/audit/pedpro?brand&date` — see docs/AUDIT-API.md §6.2.
