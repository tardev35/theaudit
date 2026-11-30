# CLAUDE.md — Central Audit Platform (ระบบตรวจสอบกลางองค์กร)

ระบบ admin dashboard สำหรับตรวจสอบรายการ **ฝาก / ถอน / โอนทุน** ของ 16 แบรนด์
ผลตรวจมาจากทีม audit ที่ใช้ Claude in Chrome เทียบข้อมูลหลังบ้าน (PEDPRO) กับคลิป Statement TrueMoney และสลิป Telegram
แล้วสรุปลง Google Sheet → ระบบนี้ดึงชีทเข้ามาเก็บใน SQLite (กำลังย้ายไปให้ Claude ใน Cowork เขียนตรงผ่าน Audit API แทน) เพื่อดูย้อนหลัง กรองตามแบรนด์/วันที่ และติดตามเคส

**แผนพัฒนาและเฟสปัจจุบันอยู่ใน `docs/ROADMAP.md`** — อ่านก่อนเริ่มงานใหม่ (เฟส 1: Cowork ตรวจเหมือนเดิม ส่งผลผ่าน Audit API;
เฟสถัดไป: หลักฐานในระบบ → อ่านสลิป → อ่านวิดีโอ + Audit Engine แทน Cowork) อัปเดตตารางสถานะในไฟล์นั้นเมื่อจบแต่ละเฟส

ผู้ใช้สื่อสารภาษาไทย — UI, ข้อความ error จาก API และ commit message อธิบายเป็นภาษาไทยได้ ส่วนชื่อตัวแปร/โค้ดเป็นภาษาอังกฤษ

## Stack & commands

- npm workspaces: `server/` (Node 22, Express 5, better-sqlite3, SheetJS) และ `client/` (Vite, React 19, Tailwind v4, react-router 7, recharts)
- JavaScript ล้วน (ESM) ไม่มี TypeScript ไม่มี test framework — ทดสอบ API ด้วย script ที่ยิง `fetch` จริง
- `npm install` — ติดตั้งทั้งสอง workspace (deps hoist ไปที่ root `node_modules`)
- `npm run dev` — API :4000 (node --watch) + Vite :5173 (proxy `/api` → :4000)
- `npm run build` แล้ว `npm start` — production: Express เสิร์ฟ `client/dist` ด้วย (SPA fallback)
- `npm run reset-password -w server -- <user> <newpass>` — รีเซ็ต/สร้าง admin
- `npm run backup -w server` — สำรอง DB แบบ online (`db.backup`) ไป `data/backups` เก็บ `BACKUP_KEEP` ไฟล์ (รันจาก root ของ repo)
- ตั้งค่าใน `.env` ที่ root (ดู `.env.example`) — โหลดด้วย `node --env-file-if-exists`, ไม่ใช้ dotenv
- ฐานข้อมูล: `data/audit.db` (WAL) — บน production มีข้อมูลจริงและงานเคสของทีม **ห้ามลบ/รีเซ็ต** ให้สำรองก่อนแก้ทุกครั้ง
- Production: **https://theaudit.center** — Cloudflare (SSL Full) → nginx :443 (Let's Encrypt) → `theaudit.service` (Node `127.0.0.1:4410`)
  ใน `/opt/theaudit` บน VPS ที่ใช้ร่วมกับบริการอื่น (theaudit เป็น vhost เดียวบน :443 — `000-default-ssl` เป็น catch-all ห้ามลบ)
  ขั้นตอน/กติกาใน `docs/DEPLOY.md`, ไฟล์ตั้งค่าใน `deploy/`
  (`HOST=127.0.0.1`, `COOKIE_SECURE=true`, `NODE_ENV=production`, `TZ=Asia/Bangkok` เฉพาะใน service) health check: `GET /api/health`
- repo (`github.com/tardev35/theaudit`) เป็น **public**: ห้าม commit ข้อมูลจริง (ชื่อลูกค้า เบอร์ ชื่อพนักงาน/บัญชี) ใช้ข้อมูลสมมติในตัวอย่าง
  ห้ามใส่ IP ของ VPS (Cloudflare ซ่อนไว้) รหัสผ่าน หรือ token

## Architecture

```
server/src/
  index.js        Express app, mount routers, static client, auto-sync timer (เช็คทุก 60 วิ)
  config.js       env + รายชื่อ 16 แบรนด์เริ่มต้น (+ alias TDD→TD, RCA→RC)
  db.js           schema (CREATE IF NOT EXISTS), settings/activity helpers, brandResolver()
  normalize.js    แปลงตารางดิบ (string[][]) → record: หา header row, map หัวคอลัมน์ไทย/อังกฤษ, parse วันที่/ยอดเงิน/ผลตรวจ
  importer.js     workbook/table → normalize → upsert; Google Sheet export; Master Mapping; Rule Setting
  auth.js         scrypt password, session cookie `ac_session`, requireRole(), IMPORT_TOKEN bearer
  http.js         HttpError, query helpers (txnWhere/addIn), CSV — HttpError message ถูกส่งถึงผู้ใช้แม้เป็น 5xx (error อื่นถูกซ่อน)
  vision.js       Claude API (@anthropic-ai/sdk) อ่านรูปทะเบียนบัญชี → แถวตัวอย่าง (structured output, refusal fallback) — ต้องมี ANTHROPIC_API_KEY
  pedpro.js       เซสชัน PEDPRO แบบ headless Playwright ตัวเดียวเปิดค้าง (โปรไฟล์ data/pedpro/profile, reload ทุก 5 นาทีเลี้ยงเซสชัน): ล็อกอินด้วยบัญชีบริการ
                  (PEDPRO_USER/PASSWORD ใน .env) ผ่าน Google Authenticator ด้วย PEDPRO_TOTP_SECRET (สร้างรหัสเอง) หรือรหัส 6 หลักที่ admin พิมพ์ใน UI
                  แล้วอ่าน "จัดการธนาคาร" ผ่าน API ของหน้า (อ่านอย่างเดียว กดได้แค่ฟอร์มล็อกอิน)
  accounts-sync.js  ปุ่ม "ซิงก์จาก PEDPRO": normalize → plan (หลัก/สำรอง/ห้ามใช้, ย้ายแบรนด์, เพิ่ม TW-รอระบุ-…) → apply + snapshot `pedpro_accounts`; รันทีละครั้ง, poll สถานะ
  routes/         transactions, stats (dashboard + reports), imports, users (+auth), meta (meta/settings/brands/accounts/rules/activity),
                  audit (Audit API ให้ Claude ของทีมเขียนผลตรวจลง DB โดยตรง — สัญญาอยู่ที่ docs/AUDIT-API.md),
                  roster (ทะเบียนบัญชีประจำวัน CRUD + copy + สรุป + นำเข้า: parse/file|table|image → preview → /import); Master Mapping CRUD อยู่ใน meta (admin)
                  public (ไม่ต้องล็อกอิน: GET /api/public/reports/:slug อ่านไฟล์ data/reports/<slug>.json ที่เตรียมไว้ — ไม่ query DB)
client/src/
  lib/            api.js (fetch wrapper, error ภาษาไทย, 401 → login), useApi.js (refetch โดยคงข้อมูลเดิมแบบจางลง),
                  auth.jsx (session + /api/meta), theme.jsx, filters.js (brand/from/to ใน URL), dates.js/format.js (วันที่ไทย, ตัวเลข)
  components/     ui/ (ปุ่ม การ์ด badge modal drawer…), layout/ (Sidebar, TopBar, BrandSelector, DateRangePicker, UserMenu),
                  txn/ (DataTable, columns, TxnDrawer + workflow เคส), charts/ (TrendChart, SegmentBar, StatusLegend)
  pages/          Dashboard, TrueWallet (หน้าบ้าน/หลังบ้าน + tabs), AuditPage (ฝาก/ถอน), Register (ทะเบียนบัญชี), Exceptions, Import, History, Reports,
                  Users, Settings, Login, ComingSoon (การตลาด / ฝ่ายอื่น / ศูนย์หลักฐาน),
                  PublicReport (/r/:slug — รายงานสำหรับแชร์ ไม่มี AppShell ไม่ต้องล็อกอิน)
docs/API.md       สัญญา API ระหว่าง client กับ server — แก้ endpoint เมื่อไหร่ต้องอัปเดตไฟล์นี้ด้วย
docs/AUDIT-API.md คู่มือ Audit API สำหรับทีม audit/Claude (มีข้อความสั่งงานให้ copy) — ทีมใช้จริง เปลี่ยนสัญญาต้องเข้ากันได้ย้อนหลัง
```

## Client conventions

- ตัวกรองหลัก (`brand`, `from`, `to`) อยู่ใน URL search params และติดไปทุกเมนู ค่าเริ่มต้น = `latestDate` จาก `/api/meta`
- เมนู: **ฝ่าย TrueWallet** (`/truewallet`) แยก **หน้าบ้าน** (`/truewallet/front/*`: ฝาก, ถอน, ทะเบียนบัญชี, นำเข้าข้อมูล)
  กับ **หลังบ้าน** (`/truewallet/back` — แอดมินตอบแชท ยังไม่ตรวจ) — `/deposit`, `/withdraw`, `/import` เดิม redirect มาที่นี่
- Theme: dark (ค่าเริ่มต้น ตาม ref) / light เก็บใน `localStorage.theme` ใส่ class `dark` ที่ `<html>` (script inline ใน `index.html` กันจอกระพริบ)
  สีทั้งหมดเป็น semantic token ใน `src/index.css` (`bg-surface`, `text-fg`, `text-muted`, `border-line`, `bg-accent-soft`,
  `text-good-ink`/`warn`/`crit` …) — **ใช้ token ห้ามใส่ `dark:` หรือ hex ตรงๆ ใน component**
- สีสถานะคงที่ทุก theme: MATCH `#0aac23`, REVIEW `#fbb315`, VIOLATION `#dc3c3d` — ต้องมีข้อความ/ไอคอนกำกับเสมอ (ห้ามสื่อด้วยสีอย่างเดียว)
- กราฟ: เส้น/แท่งบาง มี legend + tooltip + มุมมองตาราง ห้ามใช้กราฟสองแกน y
- ข้อความ UI ภาษาไทย + คำบรรยายภาษาอังกฤษตัวเล็ก (ตาม ref) วันที่แสดงแบบ `21 พ.ย. 2026` (ปี ค.ศ.)
- ฟอนต์: **Noto Sans Thai** จาก Google Fonts (`<link>` ใน `client/index.html`, ผู้ใช้กำหนด) ตั้งเป็น `--font-sans` ใน `src/index.css`
- หน้าแบบ lazy-load; Vite dev proxy `/api` → :4000; production เสิร์ฟจาก Express (มี SPA fallback แล้ว)

## Data model & invariants (สำคัญ)

- **โครงชีทต้นทาง**: แท็บละแบรนด์ต่อวัน ชื่อ `<BRAND> <DD-MM>` เช่น `SF 21-11`, `TDD 21-11` มีแถว title (`… SF 21/11/2026 กะเช้า`) + legend ด้านบน
  แล้วหัวตาราง 14 คอลัมน์: วันเวลาระบบ, แบรนด์, รหัสบัญชี, บัญชี TrueMoney, ประเภท, ยอดระบบ, ยอดในสลิป Telegram,
  เวลาสลิป / บัญชีผู้โอน, ยอดในคลิป, Username, ชื่อลูกค้า / ผู้รับ, ช่องทาง / คิว, ผลตรวจ, รายละเอียด
  แท็บ `Master Mapping` → ตาราง `accounts` (whitelist บัญชี ↔ แบรนด์, สถานะ หลัก/สำรอง/ห้ามใช้, `txn_type` ฝาก/ถอน/ฝาก+ถอน ตามที่ PEDPRO เปิดใช้ — ซิงก์จาก PEDPRO จัดการธนาคาร 29 พ.ย. 2026: ถอน+ฝาก เปิด = หลัก, ด้านเดียว = สำรอง, ปิดหมด = ห้ามใช้), `Rule Setting` → ตาราง `rules`, แท็บ `Roster DD-MM` → ตาราง `roster` (ทะเบียนบัญชีประจำวัน — ตรวจก่อน pattern แท็บแบรนด์ เพราะชื่อหน้าตาเหมือนกัน), แท็บอื่น (`Dashboard`) ข้าม
- วันที่ในแถวเป็น `DD/MM HH:mm:ss` ไม่มีปี → ใช้ปีจาก title ของแท็บ (รองรับปี พ.ศ. และกะข้ามปีใหม่)
- เวลาเก็บเป็น string local (`YYYY-MM-DD HH:MM:SS`, Asia/Bangkok) ตามที่อยู่ในชีท **ห้ามแปลง timezone**; กรองด้วย `txn_date`
- `department`: ฝาก → `deposit`; ถอน และ โอนทุน → `withdraw`; `marketing`/`other` เผื่ออนาคต
- `result` = `PENDING | MATCH | REVIEW | VIOLATION`, `result_label` เก็บคำในชีทตามจริง; **ค่าว่าง/`รอตรวจคลิป` = PENDING**, คำที่ไม่รู้จักนับเป็น REVIEW
  PENDING = ตรวจ PEDPRO + สลิปแล้ว รอวิดีโอ Statement: **ไม่มีเคส ไม่ใช่ exception** (exception = `result IN (REVIEW, VIOLATION)` — ห้ามใช้ `<> MATCH`)
  ผลที่ตัดสินแล้ว (MATCH/REVIEW/VIOLATION) **ไม่ย้อนกลับเป็น PENDING** เมื่อมีการส่ง PENDING ซ้ำ (upsert คงผล/label/detail/เคสเดิม + เตือนใน warnings)
  ตารางตัดสินรายการถอน (PEDPRO → สลิป → วิดีโอ) อยู่ใน docs/AUDIT-API.md หัวข้อ 4.1 — ยืนยันกับผู้ใช้แล้ว 28 พ.ย. 2026
  `slip_ref` = เลขอ้างอิงสลิป (ไม่อยู่ใน row_key) — ซ้ำหลายแถว = สลิปใบเดียวถูกอ้างหลายรายการ (`slip_ref_count`)
  คำภาษาไทยที่ผู้ใช้กำหนดแล้ว (`normalize.js` → `VIOLATION_LABELS`): `ไม่ได้โอน` → VIOLATION, `บัญชีอื่น` → REVIEW
  เจอคำใหม่ในชีทให้ถามผู้ใช้ก่อนจัดกลุ่ม อย่าเดาเอง
- alias แบรนด์ที่ยืนยันแล้ว: `TDD`→TD, `RCA`→RC, `WE`→WP, `SB`→SP (PEDPRO และห้อง Telegram เรียก SB — ยืนยัน 30 พ.ย. 2026; ใช้กับแท็บ คอลัมน์แบรนด์ และ Master Mapping เช่น `SM / WE` → `SM / WP`)
  ชื่อที่สองของแบรนด์เก็บใน `brands.name` (TD·TDD, RC·RCA, WP·WE, SP·SB) และแสดงคู่กับรหัสใน UI
- แท็บ `ผลตรวจละเอียด DD-MM` (สรุปผลตรวจซ้ำเป็นข้อความ) ตอนนี้ยังข้ามไป — ชื่อไทยไม่ตรง pattern `<BRAND> <DD-MM>`
- `row_key` (ดู `normalize.rowKeyBase`) = sha1 ของข้อเท็จจริงจากระบบหลังบ้านเท่านั้น: แบรนด์, เวลา, ประเภท, ยอดระบบ, username, ช่องทาง + ลำดับซ้ำ
  (แถวที่มีแต่ในคลิป ไม่มียอดระบบ/username ใช้ ยอดคลิป/ยอดสลิป/รหัสบัญชี แทน)
  **ห้ามใส่ช่องที่ทีม audit เติม/แก้ตอนตรวจซ้ำ** — ผลตรวจ, รายละเอียด, รหัสบัญชี, ยอดในคลิป, ยอดสลิป, ชื่อลูกค้า
  (ในชีทจริงทีมกลับไปเติมรหัสบัญชี 130 แถวและยอดคลิป 59 แถว) ไม่งั้นแถวเดิมจะถูกลบแล้วสร้างใหม่และเคสหาย
  เปลี่ยนนิยาม key เมื่อไหร่ต้องเพิ่ม `ROW_KEY_VERSION` — ตอนเริ่ม server `migrateRowKeys()` จะคำนวณ key ของแถวเดิมใหม่ให้
- แท็บแบรนด์-วัน = replace scope (`source_key = 'BRAND|YYYY-MM-DD'`): ซิงก์ซ้ำจะ upsert และลบแถวที่หายไปจากแท็บ
  การนำเข้าแบบวาง/CSV เดี่ยว/API ไม่มี replace scope (upsert อย่างเดียว)
- ซิงก์ที่ไม่มีอะไรเปลี่ยน → ไม่เขียน DB และไม่สร้าง `import_batches` (สำคัญสำหรับ auto-sync)
- งานเคส (`case_status` open/checking/resolved, `case_note`, `case_by`) **ต้องไม่หาย** ตอนซิงก์ซ้ำ; แถว non-MATCH ใหม่ได้ `open`,
  แถวที่กลายเป็น MATCH → `case_status = NULL`; MATCH ไม่มีเคส
- แบรนด์ที่ไม่รู้จัก (เช่น `WE`) → แถวถูกข้ามพร้อม error ให้ไปเพิ่ม alias ที่ ตั้งค่าระบบ > แบรนด์ (ไม่เดาเอง)
- `transactions.side` / `accounts.side` / `roster.side`: `front` = TrueWallet หน้าบ้าน (ข้อมูลทั้งหมดตอนนี้), `back` = หลังบ้าน
- `roster` (ทะเบียนบัญชีประจำวัน): import แทนที่เฉพาะแถวของ source ตัวเอง (`sheet` / `api`) และ**ไม่แตะแถว `manual`** —
  แถวที่ถูกแก้ในระบบกลายเป็น manual; source ที่มี: manual / sheet / api / image (นำเข้าจากรูปต้องผ่านหน้าตรวจก่อนบันทึกเสมอ); สรุปรายแบรนด์ = ผ่านเมื่อเคส REVIEW/VIOLATION ของวันนั้น resolved ครบ (`openReview`/`openViolation`)
- ยอดรวม: ยอดฝาก/ถอนใช้ `system_amount`; `amount = system ?? slip ?? clip` ใช้กับโอนทุนและยอดที่ต้องตรวจ

## Security

- สิทธิ์: `viewer` อ่านอย่างเดียว · `auditor` + นำเข้า + อัปเดตเคส · `admin` + ผู้ใช้ ตั้งค่า แบรนด์ ลบรอบนำเข้า — เช็คที่ server เสมอ (UI ซ่อนปุ่มเฉยๆ)
- ทุก query ใช้ prepared statement + whitelist ของ sort/filter — ห้ามต่อ string จาก query param เข้า SQL
- Google Sheet: server สร้าง export URL เองจาก spreadsheet id (fetch ได้เฉพาะ docs.google.com) ชีทต้องแชร์ "ทุกคนที่มีลิงก์ดูได้"
- `IMPORT_TOKEN` ใช้ได้เฉพาะ `/api/audit/*` และ `/api/imports/*` ในนาม user `api` (สิทธิ์ auditor)
- ข้อมูลมีชื่อลูกค้า/เบอร์โทร — อย่า log แถวข้อมูล, อย่า commit `data/`, `.env` หรือ `docs/prompt.md` (prompt จริงของ Cowork มี token — อยู่ใน .gitignore)
- Master Mapping (whitelist) แก้ได้เฉพาะ admin ผ่าน UI; ทะเบียนบัญชีประจำวันแก้ได้ตั้งแต่ auditor
- บัญชีบริการ PEDPRO (`PEDPRO_USER/PEDPRO_PASSWORD`) อยู่ใน `.env` ของเซิร์ฟเวอร์เท่านั้น ไม่เก็บใน DB ไม่ส่งออกทาง API (UI เห็นแค่ "ตั้งค่าแล้ว/ยังไม่ตั้ง")
  Playwright เปิดเฉพาะโดเมน PEDPRO + API ของมัน และกดได้แค่ปุ่มล็อกอิน — ห้ามให้โค้ดฝั่งเซิร์ฟเวอร์กดปุ่มเพิ่ม/แก้/ลบใน PEDPRO
- รายงานสาธารณะ (`data/reports/*.json`, หน้า `/r/:slug`) ใครมีลิงก์ก็เปิดได้: ไฟล์ต้อง**ไม่มี username** ชื่อลูกค้าแบบย่อ (`ชื่อ ส***`)
  เบอร์/บัญชี 4 ตัวท้าย, slug ยาวสุ่ม, ไม่มี endpoint list — ห้ามทำ endpoint สาธารณะที่ดึงจาก DB

## Gotchas

- Express 5: wildcard ต้องเขียน `/{*splat}`; async handler throw ได้เลย (ไม่ต้อง try/catch) → error handler แปลงเป็น `{ error }`
- SheetJS ติดตั้งจาก CDN tarball ของ SheetJS (`https://cdn.sheetjs.com/xlsx-0.20.3/...`) ไม่ใช่ npm `xlsx@0.18` ที่มีช่องโหว่
- อ่านชีทด้วย `sheet_to_json(ws, { header: 1, raw: false })` เพื่อได้ข้อความตามที่แสดงในชีท (วันที่ไม่ถูกแปลง)
- CSV อ่านเป็น string UTF-8 (ตัด BOM) และ `raw: true` เพื่อไม่ให้ SheetJS เดารูปแบบวันที่
- ทดสอบ API ที่มีภาษาไทยด้วย Node `fetch` — `curl -d '...ไทย...'` ใน Git Bash บน Windows ส่งผิด encoding
- Git Bash แปลง argument ที่ขึ้นต้นด้วย `/` (เช่น `/deposit`) เป็น path Windows — ใช้ `MSYS_NO_PATHCONV=1` และส่ง path ไฟล์แบบ `C:/...` ไม่ใช่ `/c/...`
  (ไม่งั้นได้โฟลเดอร์ขยะ `C:\c\...`)
- `npm install -w client <pkg>` เคย crash ด้วยบั๊ก npm workspace — ใส่ dep ใน package.json แล้วรัน `npm install` ที่ root แทน
- Windows: หยุด `npm start`/`npm run dev` แล้ว process `node src/index.js` อาจค้างที่พอร์ต 4000 ให้ปิด process นั้นด้วย
- CSV export ใส่ BOM เพื่อให้ Excel อ่านภาษาไทยถูก

## Audit Engine (ตรวจอัตโนมัติ) — `server/src/engine/`

- 1 งาน (`audit_jobs`) = แบรนด์-วัน-วอลเล็ท (4 ตัวท้าย) — แบรนด์ของงาน = แบรนด์ที่จ่ายถอน/ห้อง Telegram แต่ **PEDPRO รวมทุกแบรนด์ของวอลเล็ท-วันนั้น**
  (วอลเล็ทรับฝากที่แบรนด์หนึ่ง จ่ายถอนที่อีกแบรนด์ได้ — ยืนยันกับผู้ใช้ 29 พ.ย. 2026) แต่ละแถวจำแบรนด์ของตัวเอง (`priv.brand`) และ confirm เขียน 1 import ต่อแบรนด์
  · ข้อมูลเข้า 3 อย่าง: `pedpro_rows` (Claude in Chrome ส่ง `POST /api/audit/pedpro` จากหน้ารายงานการเงิน
  แยกตามบัญชี — เวลาถอน = **เวลาถอนสำเร็จ** ต่างจากหน้ารายการถอนเงินที่เป็นเวลาคิว), วิดีโอ Statement, zip ของ Telegram export
- pipeline (`runner.js`, ทีละงาน): `video.js` วัดการเลื่อนด้วย worker แล้วเลือกเฟรมให้ทุกแถวถูกเห็น ≥2 ครั้ง → `reader.js` (Claude API อ่านเฟรม/สลิป,
  โมเดลจาก setting `engine.model`) → `stitch.js` เย็บ + หา gap → ดึงเฟรมเพิ่มที่รอยต่อ + กู้ยอดที่ปุ่มลอยบัง (`extractFrames` รอบ ±0.3–0.6 วิ)
  → `telegram.js` (zip สตรีม 2 รอบ, เลือก topic จากรหัสแบรนด์/ชื่อเล่น/เลขวอลเล็ท) → `match.js` **จับคู่ด้วยโค้ดเท่านั้น** (เวลา+ยอด+เบอร์ ชื่อเป็นตัวยืนยัน)
- ผลไม่เข้า `transactions` จนกว่าคนจะกด "บันทึกผลเข้าระบบ" (`confirm.js` → `importAuditResults` source `engine`); แถว `check = must` ที่ไม่ตัดสิน = REVIEW + เคส;
  แถวที่แบรนด์-วันนั้นมีอยู่แล้ว (PENDING จาก PROMPT 1 / ชีท) ถูกส่งกลับด้วย key เดิมเป๊ะเพื่อไม่สร้างซ้ำ
- หน้างาน/รายงานแสดงข้อมูล mask แล้ว (ไม่มี username, ชื่อย่อ, เบอร์ 4 ตัวท้าย) — ส่วนที่ต้องใช้เขียน DB อยู่ใน `job_rows.priv`
- ไฟล์อยู่ `data/jobs/<id>/` (700) วิดีโอถูกลบตาม `engine.keepVideoDays`; ต้องมี ffmpeg (`FFMPEG_PATH`) และ `ANTHROPIC_API_KEY`
- ต้นทุนจริง (29 พ.ย. 2026, ≈300 ภาพ/วอลเล็ท-วัน): Haiku 5.5 ≈ ฿7 (ค่าเริ่มต้น; ผลเท่า Sonnet หลังเพิ่ม dedupeRepeats ใน stitch) · Sonnet ≈ ฿90; อัปโหลดใหญ่ → แบ่งชิ้น 48 MB (Cloudflare 100 MB) + nginx `location /api/engine/` ปิด buffering
