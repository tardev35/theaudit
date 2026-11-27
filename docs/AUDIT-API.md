# Audit API — ให้ Claude บันทึกผลตรวจลงระบบโดยตรง (แทน Google Sheet)

คู่มือนี้สำหรับทีม audit และสำหรับ Claude (Claude in Chrome / Claude Code) ที่ทำงานตรวจรายการฝาก-ถอน
ผลตรวจที่ส่งผ่าน API จะเข้าไปอยู่ในระบบทันที เห็นใน Dashboard, ฝ่ายฝาก/ถอน และศูนย์รายการมีข้อสังเกตเหมือนข้อมูลจากชีททุกอย่าง

## 1. การเชื่อมต่อ

`BASE` = ที่อยู่ของระบบ — บน VPS คือโดเมน HTTPS เช่น `https://audit.example.com` (ทดสอบบนเครื่องตัวเองใช้ `http://localhost:4000`)

ยืนยันตัวตนได้ 2 แบบ:

| วิธี | ใช้เมื่อ | วิธีใช้ |
|---|---|---|
| **Session ของระบบ** | Claude in Chrome | เปิดแท็บ `BASE` แล้วล็อกอินด้วยบัญชีสิทธิ์ **auditor** แล้วให้ Claude รัน `fetch('https://theaudit.center/api/audit/...')` ในแท็บนั้น (ไม่ต้องใช้ token) |
| **Bearer token** | Claude Code, สคริปต์, curl | ใส่ header `Authorization: Bearer <IMPORT_TOKEN>` (ค่าอยู่ในไฟล์ `.env` ของเซิร์ฟเวอร์) |

- token = รหัสผ่าน ห้ามวางในชีท, Telegram หรือแชทกลุ่ม
- แนะนำให้สร้างผู้ใช้แยกสำหรับ Claude เช่น `claude-audit` สิทธิ์ auditor (เมนู บัญชีและสิทธิ์ผู้ใช้งาน) แทนการใช้บัญชี admin
  ในประวัติการตรวจสอบจะเห็นว่าใครเป็นคนส่งข้อมูล

## 2. ขั้นตอนทำงานต่อ 1 แบรนด์-วัน

1. `GET /api/audit/reference` — โหลดรหัสแบรนด์, บัญชีที่อนุญาต (Master Mapping) และกฎการตรวจ
2. ตรวจรายการตามกฎ
3. `POST /api/audit/results` พร้อม `"dryRun": true` — ระบบตรวจรูปแบบโดยยังไม่บันทึก ถ้ามี `errors` ให้แก้ก่อน
4. ส่งซ้ำโดยไม่มี `dryRun` (หรือ `"dryRun": false`) เพื่อบันทึกจริง
   **Claude ให้ส่งเป็นชุด ชุดละไม่เกิน ~100 แถว** ด้วย `mode: "upsert"` (ค่าเริ่มต้น) และรูปแบบย่อในหัวข้อ 3.1
   — 1 แบรนด์มีหลายร้อยแถว ยาวเกินกว่าจะเขียนในคำสั่งเดียว เรียงตามเวลา และแถวที่เวลาเดียวกันต้องอยู่ชุดเดียวกัน
   (`mode: "replace"` ใช้ได้เฉพาะเมื่อส่งรายการครบทั้งกะในครั้งเดียว เช่น จากสคริปต์)
5. ตรวจซ้ำภายหลัง: `GET /api/audit/results?brand=SF&date=2026-11-22&result=REVIEW,VIOLATION` → ตรวจเพิ่ม →
   ส่ง `POST /api/audit/results` อีกครั้งด้วยข้อมูลชุดใหม่ (แถวเดิมจะถูกอัปเดต ไม่ซ้ำ และสถานะเคสที่ทีมบันทึกไว้ไม่หาย)

## 3. `POST /api/audit/results`

```json
{
  "brand": "SF",
  "date": "2026-11-22",
  "shift": "กะเช้า",
  "mode": "replace",
  "title": "SF 22/11/2026 กะเช้า (คลิป *1234 07:00–18:31)",
  "dryRun": false,
  "rows": [
    {
      "txn_at": "22/11 07:00:46",
      "type": "ฝาก",
      "account_code": "TW-เอ-สมหญิง-1234",
      "wallet_account": "*1234 เอ (สมหญิง ตัวอย่าง)",
      "system_amount": 200,
      "slip_amount": null,
      "slip_info": null,
      "clip_amount": 200,
      "username": "0812345678",
      "customer_name": "สมชาย ใจดี",
      "channel": "TrueWallet",
      "result": "MATCH",
      "detail": "ตรงคลิป *1234 เวลา 07:00"
    }
  ]
}
```

| ฟิลด์ | จำเป็น | ความหมาย |
|---|---|---|
| `brand` | ✔ | รหัสแบรนด์ (`SF`, `TD`…) หรือ alias (`TDD`, `RCA`, `WE`) — **1 คำขอ = 1 แบรนด์** |
| `date` | ✔ | วันที่ของงานตรวจ `YYYY-MM-DD` ใช้เติมปีให้เวลาแบบ `22/11 07:00:46` |
| `shift` | | ชื่อกะ เช่น `กะเช้า`, `กะดึก` — ส่งแยกกะได้โดยไม่ทับกัน |
| `mode` | | `upsert` (ค่าเริ่มต้น) = เพิ่ม/อัปเดตเฉพาะแถวที่ส่งมา · `replace` = ชุดนี้คือ**รายการครบทั้งหมด**ของแบรนด์-วัน-กะนั้น แถวเดิมที่ไม่อยู่ในชุดจะถูกลบ |
| `title` | | คำอธิบายรอบตรวจ (แสดงในประวัติการตรวจสอบ) |
| `dryRun` | | `true` = ตรวจรูปแบบอย่างเดียว ไม่บันทึก |
| `rows` | ✔ | รายการ (สูงสุด 20,000 แถวต่อครั้ง) |

### ฟิลด์ในแต่ละแถว

ใช้ชื่อภาษาอังกฤษด้านล่าง **หรือ** ชื่อหัวคอลัมน์ภาษาไทยแบบในชีทก็ได้ (`วันเวลาระบบ`, `ยอดระบบ`, `ผลตรวจ` …)

| ฟิลด์ | หัวคอลัมน์ในชีท | ชนิด | หมายเหตุ |
|---|---|---|---|
| `txn_at` ✔ | วันเวลาระบบ | ข้อความ | `22/11 07:00:46`, `2026-11-22 07:00:46` หรือ `22/11/2026 07:00` (เวลาไทยตามระบบหลังบ้าน ไม่ต้องแปลง timezone) |
| `type` ✔ | ประเภท | ข้อความ | `ฝาก`, `ถอน`, `โอนทุน` |
| `system_amount` | ยอดระบบ | ตัวเลข | ยอดในระบบหลังบ้าน (PEDPRO) ส่งเป็นตัวเลขหรือข้อความ `"1,500"` ก็ได้ |
| `username` | Username | ข้อความ | |
| `channel` | ช่องทาง / คิว | ข้อความ | เช่น `TrueWallet`, `โอนมือ / SFWD02`, `คลิป` |
| `customer_name` | ชื่อลูกค้า / ผู้รับ | ข้อความ | |
| `account_code` | รหัสบัญชี | ข้อความ | เช่น `TW-เอ-สมหญิง-1234` (ใช้จับคู่กับ Master Mapping) |
| `wallet_account` | บัญชี TrueMoney | ข้อความ | |
| `clip_amount` | ยอดในคลิป | ตัวเลข | ยอดที่พบใน Statement |
| `slip_amount` | ยอดในสลิป Telegram | ตัวเลข | |
| `slip_info` | เวลาสลิป / บัญชีผู้โอน | ข้อความ | |
| `result` | ผลตรวจ | ข้อความ | ดูหัวข้อ 4 |
| `detail` | รายละเอียด | ข้อความ | เหตุผลของผลตรวจ — เขียนให้คนอ่านเข้าใจว่าต้องตรวจอะไรต่อ |

ฟิลด์อื่นที่ส่งมาจะถูกเก็บไว้เป็นข้อมูลเพิ่มเติม (แสดงในหน้ารายละเอียดรายการ)
ไม่ต้องส่ง `brand` ในแต่ละแถว ถ้าส่งต้องตรงกับ `brand` ของคำขอ
ช่องที่ไม่มีค่าใส่ `null`, `""` หรือ `"-"` ก็ได้ (ระบบถือว่าว่าง)

### 3.1 รูปแบบย่อ (แนะนำสำหรับ Claude)

ใส่ชื่อคอลัมน์ครั้งเดียวใน `columns` แล้วให้แต่ละแถวเป็น array เรียงตาม `columns` — ประหยัดตัวอักษรเกือบครึ่ง

```json
{
  "brand": "SF", "date": "2026-11-22", "shift": "กะเช้า",
  "columns": ["txn_at","type","account_code","wallet_account","system_amount","slip_amount","slip_info","clip_amount","username","customer_name","channel","result","detail"],
  "rows": [
    ["22/11 07:00:46","ฝาก","TW-เอ-สมหญิง-1234","*1234 เอ (สมหญิง ตัวอย่าง)",200,null,null,200,"0812345678","สมชาย ใจดี","TrueWallet","MATCH","ตรงคลิป *1234 เวลา 07:00"],
    ["22/11 09:28:54","ถอน",null,null,100,null,"ไม่พบสลิปในกลุ่ม Telegram SF",null,"0898765432","สมศักดิ์ มีสุข","โอนมือ / SFWD02","REVIEW","ถอนมือ ไม่พบในคลิป *1234 — ต้องตรวจสลิป/บัญชีที่จ่าย"]
  ]
}
```

### ระบบรู้ได้อย่างไรว่าเป็นแถวเดิม

ระบบจับคู่แถวจาก **ข้อมูลของระบบหลังบ้าน**: แบรนด์ + `txn_at` + `type` + `system_amount` + `username` + `channel`
(แถวที่มีแต่ในคลิป ไม่มียอดระบบและ username ใช้ `clip_amount` + `slip_amount` + `account_code` แทน)

- เติม/แก้ `account_code`, `clip_amount`, `slip_*`, `customer_name`, `result`, `detail` ตอนตรวจซ้ำได้เลย → อัปเดตแถวเดิม
- **อย่าแก้** เวลา, ประเภท, ยอดระบบ, username, ช่องทาง ของแถวที่ส่งไปแล้ว — ระบบจะมองเป็นแถวใหม่
  (ในโหมด `replace` แถวเก่าจะถูกลบ และสถานะเคสที่ทีมบันทึกไว้ในแถวนั้นจะหาย)

## 4. ค่าผลตรวจ (`result`)

| ค่าที่ส่ง | ระบบนับเป็น | ใช้เมื่อ |
|---|---|---|
| `MATCH` | MATCH | ถูกต้อง |
| `REVIEW` | REVIEW | มีข้อสงสัย / ต้องตรวจเพิ่ม |
| `VIOLATION` | VIOLATION | ผิดกฎ เช่น โอนออกนอกระบบ / บัญชีผิดแบรนด์ |
| `ไม่ได้โอน` | VIOLATION | ระบบหลังบ้านบันทึกถอนสำเร็จ แต่ไม่มีการโอนจริง |
| `บัญชีอื่น` | REVIEW | จ่ายจากบัญชีอื่นที่ไม่ใช่บัญชีของกะ จึงไม่อยู่ในคลิป |
| ค่าว่าง / คำอื่น | REVIEW | ระบบเก็บคำที่ส่งมาไว้แสดงด้วย — ถ้าจะใช้คำใหม่ประจำ แจ้งผู้ดูแลระบบให้กำหนดกลุ่ม |

## 5. ผลตอบกลับ

```json
{
  "dryRun": false,
  "sheets": [{
    "name": "API SF 2026-11-22 กะเช้า", "kind": "transactions",
    "brand": "SF", "date": "2026-11-22", "shift": "กะเช้า",
    "rows": 344, "counts": { "match": 335, "review": 6, "violation": 3 },
    "inserted": 2, "updated": 5, "unchanged": 337, "removed": 0,
    "errors": [], "warnings": [], "batchId": 31
  }],
  "totals": { "rows": 344, "inserted": 2, "updated": 5, "unchanged": 337, "removed": 0, "errors": 0 }
}
```

- `errors` = แถวที่บันทึกไม่ได้ (เช่น `แถว 12: อ่านวันเวลาไม่ได้ "..."`) — เลขแถวนับจาก 2 (แถว 1 คือหัวตาราง) คือ `rows[แถว-2]`
- ถ้ามี `errors` ในโหมด `replace` ระบบจะ**ยังไม่ลบ**แถวเดิมใดๆ (กันข้อมูลหายจากแถวที่อ่านไม่ได้) แก้แล้วส่งใหม่
- `warnings` = บันทึกได้แต่มีข้อสังเกต เช่น ยอดเงินไม่ใช่ตัวเลข
- HTTP 400 พร้อม `{ "error": "..." }` = คำขอผิดรูปแบบทั้งชุด (เช่น ไม่รู้จักแบรนด์, `date` ผิดรูปแบบ) ไม่มีอะไรถูกบันทึก
- HTTP 401 = ยังไม่ล็อกอิน / token ผิด · 403 = สิทธิ์ไม่พอ (ต้องเป็น auditor ขึ้นไป)

## 6. Endpoint อื่น

| Method | Path | ใช้ทำอะไร |
|---|---|---|
| GET | `/api/audit/reference` | `{ brands, accounts, rules, results }` — ข้อมูลอ้างอิงก่อนเริ่มตรวจ |
| GET | `/api/audit/results?brand=SF&date=2026-11-22&result=REVIEW,VIOLATION` | อ่านรายการที่บันทึกไว้ (มี `id`, `case_status`, `case_note` ที่ทีมบันทึก) |
| PUT | `/api/audit/accounts` | อัปเดต Master Mapping: `{ "mode": "upsert" \| "replace", "accounts": [{ "account_code", "brand", "wallet", "owner", "status", "note" }] }` — `status` = `หลัก` / `สำรอง` / `ห้ามใช้` |
| PUT | `/api/audit/rules` | แทนที่กฎการตรวจทั้งหมด: `{ "rules": [{ "name", "condition", "result" }] }` |
| PUT | `/api/audit/roster` | ทะเบียนบัญชีประจำวัน (แทนแท็บ `Roster DD-MM`) — ดูหัวข้อ 6.1 |
| GET | `/api/audit/roster?date=2026-11-26` | อ่านทะเบียนบัญชีของวันนั้น |

ทุก endpoint รับ `"dryRun": true` (ยกเว้น GET)
`POST /api/audit/results` รับ `"side"` เพิ่มได้: `"front"` = TrueWallet หน้าบ้าน (ค่าเริ่มต้น — งานตรวจทั้งหมดตอนนี้), `"back"` = หลังบ้าน (แอดมินตอบแชท ยังไม่ตรวจ)

### 6.1 `PUT /api/audit/roster` — ทะเบียนบัญชีประจำวัน

ส่งรายชื่อพนักงานเข้ากะและบัญชี TrueWallet ที่ใช้ของวันนั้น ครั้งเดียวต่อวัน (ทุกแบรนด์ในคำขอเดียว)
ระบบใช้ทำหน้า **ฝ่าย TrueWallet → หน้าบ้าน → ทะเบียนบัญชี** และการ์ด "สรุปทะเบียนบัญชี" ประจำวัน

```json
{
  "date": "2026-11-26", "shift": "07:00–19:00",
  "columns": ["brand","nickname","full_name","account_code","wallet","statement","check_status"],
  "rows": [
    ["SF","เอ","สมหญิง ตัวอย่าง","TW-เอ-สมหญิง-1234","*1234","คลิป ส่ง 18:40","ตรวจแล้ว (PEDPRO+คลิป)"],
    ["GG","บี","สมใจ ทดสอบ","TW-บี-สมใจ-2345","*2345","PDF มีรหัส ส่ง 18:56 (ไม่ได้เปิด)","ตรวจได้เฉพาะฝั่งระบบ"]
  ]
}
```

- `mode` ค่าเริ่มต้น `"replace"` = รายชื่อชุดนี้คือของทั้งวัน (ส่งซ้ำได้ แถวที่ไม่อยู่ในชุดจะถูกลบ) · `"upsert"` = เพิ่ม/แก้เฉพาะที่ส่ง
- แบรนด์ใช้ alias ได้ (`TDD`, `WE`) · `wallet` ใส่ `1234` หรือ `*1234` ก็ได้
- แถวที่ทีมแก้เองในระบบจะไม่ถูกเขียนทับ (ผลตอบกลับนับเป็น `keptManual`)
- ผลตรวจในการ์ดสรุป (ผ่าน / REVIEW / VIOLATION / ไม่มีรายการ) ระบบคำนวณจากผลตรวจที่ส่งผ่าน `/api/audit/results` เอง
  แบรนด์จะเป็น "ผ่าน" เมื่อเคส REVIEW / VIOLATION ของวันนั้นถูกปิดครบ — ไม่ต้องส่งผลสรุปมา

## 7. ตัวอย่างการเรียก

**Claude in Chrome / Cowork** — รัน JavaScript ในแท็บของระบบที่ล็อกอินแล้ว (ไม่ต้องใช้ token):

```js
(async () => {
  const res = await fetch('https://theaudit.center/api/audit/results', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ brand: 'SF', date: '2026-11-22', shift: 'กะเช้า', columns: [/* ... */], rows: [/* ≤ 100 แถว */] }),
  });
  const out = await res.json();
  return JSON.stringify({ status: res.status, error: out.error, totals: out.totals, errors: out.sheets?.[0]?.errors });
})()
```

อ่านข้อมูล: `(async () => JSON.stringify(await (await fetch('https://theaudit.center/api/audit/reference')).json()))()`

**curl / Claude Code / สคริปต์** (ใช้ token):

```bash
curl -X POST "$BASE/api/audit/results" \
  -H "Authorization: Bearer $IMPORT_TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary @sf-2026-11-22.json
```

(บน Windows ให้เขียน JSON ลงไฟล์ UTF-8 แล้วส่งด้วย `--data-binary @ไฟล์` — ใส่ภาษาไทยใน `-d '...'` ตรงๆ อาจได้ตัวอักษรเพี้ยน)

## 8. ข้อความสั่งงาน Claude (Cowork) — ใช้แทนส่วน "เขียนผลลง Google Sheet"

ขั้นตอนการตรวจใน prompt เดิมใช้ต่อได้ทั้งหมด ให้ลบส่วนที่สั่งให้เขียน/แก้ Google Sheet (แท็บแบรนด์, Dashboard,
Master Mapping, Rule Setting, ผลตรวจละเอียด) แล้ววางข้อความนี้แทน

ยืนยันตัวด้วย token — ไม่ต้องล็อกอินระบบใน Chrome
แทนที่ `<IMPORT_TOKEN>` **ทั้ง 5 จุด** ด้วยค่า `IMPORT_TOKEN` จาก `/opt/theaudit/.env` บนเซิร์ฟเวอร์
(`grep '^IMPORT_TOKEN=' /opt/theaudit/.env`) — ห้าม commit ค่าจริงลง repo นี้ (เป็น public)
token ใช้ได้เฉพาะ `/api/audit/*` และ `/api/imports/*` (เปิดหน้าอื่นของระบบไม่ได้) ถ้า prompt หลุดให้เปลี่ยน token ทันที (หัวข้อ 9)

```text
## บันทึกผลตรวจ (แทน Google Sheet)

ไม่ต้องเขียน Google Sheet แล้ว ให้บันทึกผลลงระบบ Central Audit ผ่าน API แทน
คอลัมน์และวิธีตรวจเหมือนเดิมทุกอย่าง เปลี่ยนแค่ที่เก็บผล

การเชื่อมต่อ
- เปิดแท็บใหม่ไปที่ https://theaudit.center (หน้าเข้าสู่ระบบ ไม่ต้องล็อกอิน) แล้วรันโค้ดด้านล่างในแท็บนั้นเท่านั้น
  ห้ามรันในแท็บ PEDPRO หรือเว็บอื่น — เบราว์เซอร์จะบล็อก (error "Failed to fetch") และ token ไม่ควรไปอยู่ในหน้าเว็บอื่น
- ทุกคำขอต้องแนบ header Authorization ตามโค้ดด้านล่าง ห้ามนำ token ไปใส่ในไฟล์ รายงาน หรือข้อความที่ส่งให้คนอื่น
- ถ้าได้ status 401 แปลว่า token ผิดหรือถูกเปลี่ยนแล้ว ให้หยุดแล้วแจ้งผู้ใช้

ก่อนเริ่มตรวจ (แทนการอ่านแท็บ Master Mapping / Rule Setting)
- รัน:
(async () => JSON.stringify(await (await fetch('https://theaudit.center/api/audit/reference', { headers: { Authorization: 'Bearer <IMPORT_TOKEN>' } })).json()))()
- ใช้ accounts (บัญชีที่อนุญาต + สถานะ หลัก/สำรอง/ห้ามใช้) และ rules ในการตรวจ

ส่งผลตรวจ (ทำทีละแบรนด์ ต่อกะ แทนการเขียนแท็บ "<แบรนด์> <วัน-เดือน>")
1. เรียงรายการตามเวลา แบ่งเป็นชุดละไม่เกิน 100 แถว แถวที่เวลาเดียวกันต้องอยู่ชุดเดียวกัน
2. ส่งแต่ละชุดด้วยโค้ดนี้ แก้เฉพาะ brand, date, shift, title, dryRun และ rows (columns ห้ามเปลี่ยนลำดับ):

(async () => {
  const res = await fetch('https://theaudit.center/api/audit/results', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer <IMPORT_TOKEN>' },
    body: JSON.stringify({
      brand: 'SF', date: '2026-11-22', shift: 'กะเช้า',
      title: 'SF 22/11/2026 กะเช้า (คลิป *1234 07:00–18:31)',
      dryRun: false,
      columns: ['txn_at','type','account_code','wallet_account','system_amount','slip_amount','slip_info','clip_amount','username','customer_name','channel','result','detail'],
      rows: [
        ['22/11 07:00:46','ฝาก','TW-เอ-สมหญิง-1234','*1234 เอ (สมหญิง ตัวอย่าง)',200,null,null,200,'0812345678','สมชาย ใจดี','TrueWallet','MATCH','ตรงคลิป *1234 เวลา 07:00'],
      ],
    }),
  });
  const out = await res.json();
  return JSON.stringify({ status: res.status, error: out.error, totals: out.totals, counts: out.sheets?.[0]?.counts, errors: out.sheets?.[0]?.errors, warnings: out.sheets?.[0]?.warnings });
})()

3. ชุดแรกของแต่ละแบรนด์ให้ส่ง dryRun: true ก่อน ถ้า errors ว่างค่อยส่งจริงด้วย dryRun: false
4. ทุกครั้งต้องได้ status 200 และ errors ว่าง ถ้ามี errors ("แถว N" = rows[N-2] ของชุดนั้น) ให้แก้แล้วส่งชุดนั้นใหม่
   ส่งซ้ำได้เสมอ ระบบไม่สร้างข้อมูลซ้ำ
5. ส่งครบแล้วให้ตรวจยอด (แก้ brand และ date):
(async () => JSON.stringify((await (await fetch('https://theaudit.center/api/audit/results?brand=SF&date=2026-11-22', { headers: { Authorization: 'Bearer <IMPORT_TOKEN>' } })).json()).total))()
   ต้องเท่ากับจำนวนรายการที่ตรวจ
6. สรุปให้ผู้ใช้ต่อแบรนด์: จำนวนรายการ / MATCH / REVIEW / VIOLATION และรายการ VIOLATION ทั้งหมด

ค่าในแต่ละคอลัมน์ (เหมือนคอลัมน์เดิมในชีท)
- txn_at = วันเวลาระบบ รูปแบบ "DD/MM HH:mm:ss" ตามระบบหลังบ้าน
- type = ประเภท: ฝาก / ถอน / โอนทุน
- system_amount = ยอดระบบ, slip_amount = ยอดในสลิป Telegram, clip_amount = ยอดในคลิป → ตัวเลข ไม่มีคอมมา
- slip_info = เวลาสลิป / บัญชีผู้โอน, channel = ช่องทาง / คิว, customer_name = ชื่อลูกค้า / ผู้รับ
- result = ผลตรวจ: MATCH / REVIEW / VIOLATION / ไม่ได้โอน / บัญชีอื่น
- detail = รายละเอียด: เหตุผล + สิ่งที่ต้องตรวจต่อ
- ช่องที่ไม่มีค่าใส่ null

ตรวจซ้ำ (แทนการแก้ในชีท)
- อ่านรายการที่ต้องตรวจซ้ำ (แก้ brand และ date):
(async () => JSON.stringify(await (await fetch('https://theaudit.center/api/audit/results?brand=SF&date=2026-11-22&result=REVIEW,VIOLATION', { headers: { Authorization: 'Bearer <IMPORT_TOKEN>' } })).json()))()
- ส่งแถวที่แก้แล้วกลับด้วยโค้ดส่งผลตรวจเดิม ห้ามเปลี่ยน txn_at, type, system_amount, username, channel ของแถวเดิม
  (ระบบใช้ 5 ช่องนี้จำว่าเป็นแถวเดิม) แก้ได้เฉพาะ account_code, wallet_account, clip_amount, slip_amount,
  slip_info, customer_name, result, detail

ทะเบียนบัญชีประจำวัน (แทนแท็บ "Roster <วัน-เดือน>") — ส่งครั้งเดียวต่อวัน ทุกแบรนด์ในคำขอเดียว (แก้ date, shift และ rows):
(async () => {
  const res = await fetch('https://theaudit.center/api/audit/roster', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer <IMPORT_TOKEN>' },
    body: JSON.stringify({
      date: '2026-11-26', shift: '07:00–19:00',
      columns: ['brand','nickname','full_name','account_code','wallet','statement','check_status'],
      rows: [
        ['SF','เอ','สมหญิง ตัวอย่าง','TW-เอ-สมหญิง-1234','*1234','คลิป ส่ง 18:40','ตรวจแล้ว (PEDPRO+คลิป)'],
      ],
    }),
  });
  const out = await res.json();
  return JSON.stringify({ status: res.status, error: out.error, inserted: out.inserted, updated: out.updated, removed: out.removed, keptManual: out.keptManual, errors: out.errors });
})()
- statement = Statement ที่ส่ง (เช่น "คลิป ส่ง 18:40", "PDF มีรหัส ส่ง 18:56 (ไม่ได้เปิด)"), check_status = สถานะตรวจ
  (เช่น "ตรวจแล้ว (PEDPRO+คลิป)", "ตรวจได้เฉพาะฝั่งระบบ", "รอหลังบ้าน")
- ส่งซ้ำได้ทั้งวัน (รายชื่อชุดล่าสุดแทนชุดเดิม) — แบรนด์ที่ไม่มีพนักงานเข้ากะไม่ต้องใส่

ไม่ต้องทำ
- แท็บ Dashboard และการ์ดสรุปทะเบียนบัญชี — ระบบสรุปให้เอง (ผ่าน / REVIEW / ไม่มีรายการ คำนวณจากผลตรวจที่ส่งมา)
- คัดลอกข้อมูลไปไว้ที่อื่นเพิ่ม — ข้อมูลที่ส่งผ่าน API คือข้อมูลหลัก
```

## 9. เปลี่ยน token (เมื่อ prompt หลุด หรือคนที่เคยเห็นออกจากทีม)

บนเซิร์ฟเวอร์:

```bash
cd /opt/theaudit
NEW=$(openssl rand -hex 24)
sed -i "s/^IMPORT_TOKEN=.*/IMPORT_TOKEN=$NEW/" .env
systemctl restart theaudit
echo "$NEW"    # นำค่าใหม่ไปแทนใน prompt ของ Cowork ทุกจุด
```

token เก่าใช้ไม่ได้ทันทีหลัง restart (Claude ที่ยังใช้ค่าเก่าจะได้ 401 แล้วหยุดแจ้งผู้ใช้ตาม prompt)
