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
| `slip_ref` | เลขอ้างอิงสลิป | ข้อความ | หมายเลขอ้างอิงการทำรายการบนสลิป — ระบบเตือน "สลิปซ้ำ" เมื่อเลขเดียวกันถูกใช้กับหลายรายการ |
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
| `รอตรวจคลิป` (หรือค่าว่าง) | PENDING | ตรวจ PEDPRO + สลิปแล้ว รอวิดีโอ Statement — **ไม่นับเป็น REVIEW และไม่เปิดเคส** |
| `MATCH` | MATCH | ถูกต้อง |
| `REVIEW` | REVIEW | มีข้อสงสัย / ต้องตรวจเพิ่ม |
| `VIOLATION` | VIOLATION | ผิดกฎ เช่น โอนออกนอกระบบ / บัญชีผิดแบรนด์ / สลิปไม่มีในคลิป |
| `ไม่ได้โอน` | VIOLATION | ระบบหลังบ้านบันทึกถอนสำเร็จ แต่ไม่มีสลิปและไม่มีในคลิป |
| `บัญชีอื่น` | REVIEW | จ่ายจากบัญชีอื่นที่ไม่ใช่บัญชีของกะ จึงไม่อยู่ในคลิป |
| คำอื่น | REVIEW | ระบบเก็บคำที่ส่งมาไว้แสดงด้วย — ถ้าจะใช้คำใหม่ประจำ แจ้งผู้ดูแลระบบให้กำหนดกลุ่ม |

### 4.1 ตารางตัดสินรายการถอน (ยืนยันกับทีม 28 พ.ย. 2026)

หลักฐาน 3 ชั้น: PEDPRO (ระบบบอกว่าจ่ายแล้ว) → สลิปใน Telegram (**ปลอมได้**) → วิดีโอ Statement (เงินออกจากวอลเล็ทจริง — ใช้ตัดสินขั้นสุดท้าย)

| PEDPRO | สลิป | วิดีโอ Statement | result | detail ตัวอย่าง |
|---|---|---|---|---|
| มี | ตรง (ยอด + ผู้รับ + เวลา) | ยังไม่มีวิดีโอ | `รอตรวจคลิป` | สลิปตรง รอเทียบคลิป |
| มี | ตรง | ยอดออกตรง | `MATCH` | ตรงสลิป + คลิป *1234 เวลา 09:01 |
| มี | ตรง | **ไม่พบยอดออก** | `VIOLATION` | สลิปตรงแต่ไม่พบในคลิป — สลิปอาจปลอม |
| มี | ไม่มีสลิป | ยอดออกตรง | `REVIEW` | ไม่มีสลิปในกลุ่ม แต่พบในคลิป 09:20 |
| มี | ไม่มีสลิป | ไม่พบ | `ไม่ได้โอน` | ไม่มีสลิปและไม่พบในคลิป |
| มี | ยอด/ผู้รับไม่ตรง | – | `REVIEW` | ยอดสลิป 750 ไม่ตรงยอดระบบ 700 |
| มี | – | จ่ายจากบัญชีอื่นที่ไม่ได้อัดวิดีโอ | `บัญชีอื่น` | จ่ายจาก *6863 ไม่ใช่บัญชีของกะ |
| ไม่มี | – | มียอดออก | `VIOLATION` | เงินออกในคลิปแต่ไม่มีรายการถอนในระบบ (ยกเว้นโอนทุนเข้าบัญชีบริษัท → `REVIEW`) |

- ผลที่ตัดสินแล้วจะไม่ย้อนกลับเป็น `รอตรวจคลิป` — ถ้าเผลอส่งผลช่วงระหว่างวันซ้ำหลังปิดกะ ระบบคงผลเดิมไว้และแจ้งใน warnings (ข้อมูลสลิปยังอัปเดตได้)
- เลขอ้างอิงสลิป (`slip_ref`) ใบเดียวใช้กับรายการเดียว — ถ้าใบเดียวถูกใช้กับหลายรายการ ให้รายการนั้นเป็น `REVIEW` "สลิปซ้ำ"
- เทียบสลิปกับคลิป: ยอด + เวลา (ใกล้เคียงกัน) + ชื่อผู้รับ (ในคลิปมักเป็นชื่อย่อ เช่น "โอนเงินให้ ส*** -300")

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

## 8. ข้อความสั่งงาน Claude (Cowork) — 2 ช่วงต่อกะ

ขั้นตอนตรวจใน prompt เดิมใช้ต่อได้ ให้ลบส่วนที่สั่งเขียน/แก้ Google Sheet ออก แล้วใช้ข้อความ 2 ชุดนี้แทน:

- **8A ช่วงระหว่างวัน** — Claude คุมเบราว์เซอร์: PEDPRO → สลิปในกลุ่ม Telegram → ส่งผลเป็น "รอตรวจคลิป"
- **8B ช่วงปิดกะ** — ทีมอัปโหลดวิดีโอ Statement เข้า Cowork → Claude ดึงรายการที่รอตรวจคลิปจากระบบ เทียบวิดีโอ แล้วส่งผลสุดท้าย

แทนที่ `<IMPORT_TOKEN>` **ทุกจุด** ด้วยค่า `IMPORT_TOKEN` จาก `/opt/theaudit/.env` บนเซิร์ฟเวอร์ — ห้าม commit ค่าจริงลง repo นี้ (เป็น public)
token ใช้ได้เฉพาะ `/api/audit/*` และ `/api/imports/*` ถ้า prompt หลุดให้เปลี่ยน token ทันที (หัวข้อ 9)

### 8A ช่วงระหว่างวัน (PEDPRO + สลิป Telegram)

```text
## บันทึกผลตรวจ — ช่วงระหว่างวัน (PEDPRO + สลิป Telegram)

ไม่ต้องเขียน Google Sheet ให้บันทึกผลลงระบบ Central Audit ผ่าน API
ช่วงนี้ยังไม่มีวิดีโอ Statement จึงยังตัดสิน MATCH ไม่ได้ — ห้ามใส่ result "MATCH" ในช่วงนี้

การเชื่อมต่อ
- เปิดแท็บใหม่ไปที่ https://theaudit.center (หน้าเข้าสู่ระบบ ไม่ต้องล็อกอิน) แล้วรันโค้ดในแท็บนั้นเท่านั้น
  ห้ามรันในแท็บ PEDPRO, Telegram หรือเว็บอื่น (เบราว์เซอร์จะบล็อก และ token ไม่ควรไปอยู่ในหน้าเว็บอื่น)
- ถ้าได้ status 401 แปลว่า token ผิดหรือถูกเปลี่ยน ให้หยุดแล้วแจ้งผู้ใช้ ห้ามนำ token ไปใส่ในไฟล์หรือข้อความอื่น
- ก่อนเริ่ม โหลดบัญชีที่อนุญาตและกฎ:
(async () => JSON.stringify(await (await fetch('https://theaudit.center/api/audit/reference', { headers: { Authorization: 'Bearer <IMPORT_TOKEN>' } })).json()))()

ขั้นตอน (ทำทีละแบรนด์)
1. PEDPRO: เก็บรายการฝาก/ถอน TrueWallet ของกะ — วันเวลาระบบ, ประเภท, ยอดระบบ, Username, ชื่อลูกค้า, ช่องทาง/คิว, รหัสบัญชี
   คัดลอกค่าเหล่านี้ตามที่เห็นเป๊ะๆ (ระบบใช้ วันเวลา + ประเภท + ยอดระบบ + Username + ช่องทาง จำว่าเป็นรายการเดิม)
   ตารางแบ่งหน้า (เช่น "ทั้งหมด 112 รายการ" หน้าละ 50 = 3 หน้า): ตั้ง "ต่อหน้า" ให้มากที่สุดก่อน แล้วกดไปให้ครบทุกหน้า
   จำนวนแถวที่เก็บได้ต้องเท่ากับ "ทั้งหมด N รายการ" ก่อนส่ง — ไม่เท่าให้เก็บใหม่ ห้ามส่งข้อมูลไม่ครบ
   (ระวังแถวเวลาเดียวกันตรงรอยต่อหน้า ห้ามนับซ้ำหรือตกหล่น)
2. Telegram: เปิดกลุ่มสลิปของแบรนด์ อ่านสลิปทุกใบ — ยอด, วันเวลา, ผู้รับ (ชื่อ/เบอร์), บัญชีผู้โอน (4 ตัวท้าย), เลขอ้างอิง
3. จับคู่สลิปกับรายการถอน: ยอดตรง + ผู้รับตรง (ชื่อ หรือเบอร์ตรงกับ Username) + เวลาสลิปหลังเวลาคิวไม่เกิน 60 นาที
   สลิป 1 ใบ (เลขอ้างอิง 1 เลข) ใช้ได้กับรายการเดียวเท่านั้น
4. ผลของช่วงนี้:
   - ถอน สลิปตรง → result "รอตรวจคลิป" ใส่ slip_amount, slip_info ("เวลาสลิป *บัญชีผู้โอน → ผู้รับ"), slip_ref = เลขอ้างอิง
   - ถอน ไม่มีสลิปในกลุ่ม → result "รอตรวจคลิป" detail "ไม่มีสลิปในกลุ่ม"
   - ถอน สลิปยอดหรือผู้รับไม่ตรง → result "REVIEW" detail บอกว่าไม่ตรงอะไร
   - สลิปเลขอ้างอิงซ้ำกับรายการอื่น → result "REVIEW" detail "สลิปซ้ำกับรายการ <เวลา> <Username>"
   - ฝาก → result "รอตรวจคลิป" (ตัดสินตอนเทียบวิดีโอ)
5. ส่งผลเป็นชุด ชุดละไม่เกิน 100 แถว เรียงตามเวลา (แก้เฉพาะ brand, date, shift, dryRun, rows — columns ห้ามเปลี่ยนลำดับ)
   ชุดแรกของแต่ละแบรนด์ส่ง dryRun: true ก่อน ถ้า errors ว่างค่อยส่งจริงด้วย dryRun: false

(async () => {
  const res = await fetch('https://theaudit.center/api/audit/results', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer <IMPORT_TOKEN>' },
    body: JSON.stringify({
      brand: 'SF', date: '2026-12-03', shift: '07:00–19:00', dryRun: false,
      columns: ['txn_at','type','account_code','wallet_account','system_amount','slip_amount','slip_info','slip_ref','clip_amount','username','customer_name','channel','result','detail'],
      rows: [
        ['03/12 09:00:00','ถอน',null,null,300,300,'09:01 *1234 → สมชาย ใ.','50060000000001',null,'0812345678','สมชาย ใจดี','โอนมือ / SFWD02','รอตรวจคลิป','สลิปตรง รอเทียบคลิป'],
      ],
    }),
  });
  const out = await res.json();
  return JSON.stringify({ status: res.status, error: out.error, totals: out.totals, counts: out.sheets?.[0]?.counts, errors: out.sheets?.[0]?.errors, warnings: out.sheets?.[0]?.warnings });
})()

   ทุกครั้งต้องได้ status 200 และ errors ว่าง ("แถว N" = rows[N-2] ของชุดนั้น) — ส่งซ้ำได้เสมอ ระบบไม่สร้างข้อมูลซ้ำ
6. ทะเบียนบัญชีประจำวัน ส่งครั้งเดียวต่อวัน ทุกแบรนด์ในคำขอเดียว (แทนแท็บ "Roster <วัน-เดือน>"):
(async () => {
  const res = await fetch('https://theaudit.center/api/audit/roster', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer <IMPORT_TOKEN>' },
    body: JSON.stringify({
      date: '2026-12-03', shift: '07:00–19:00',
      columns: ['brand','nickname','full_name','account_code','wallet','statement','check_status'],
      rows: [
        ['SF','เอ','สมหญิง ตัวอย่าง','TW-เอ-สมหญิง-1234','*1234','ยังไม่ส่ง','รอ Statement'],
      ],
    }),
  });
  const out = await res.json();
  return JSON.stringify({ status: res.status, error: out.error, inserted: out.inserted, updated: out.updated, removed: out.removed, keptManual: out.keptManual, errors: out.errors });
})()
7. สรุปให้ผู้ใช้ต่อแบรนด์: จำนวนรายการ / รอตรวจคลิป / REVIEW และรายการที่สลิปไม่ตรงหรือสลิปซ้ำ
```

### 8B ช่วงปิดกะ (วิดีโอ Statement)

```text
## บันทึกผลตรวจ — ช่วงปิดกะ (วิดีโอ Statement)

วิดีโอ Statement คือหลักฐานว่าเงินออก/เข้าวอลเล็ทจริง — สลิปปลอมได้ ผลสุดท้ายตัดสินจากวิดีโอ

การเชื่อมต่อ
- เปิดแท็บใหม่ไปที่ https://theaudit.center (หน้าเข้าสู่ระบบ ไม่ต้องล็อกอิน) แล้วรันโค้ดในแท็บนั้นเท่านั้น
- ถ้าได้ status 401 ให้หยุดแล้วแจ้งผู้ใช้

ขั้นตอน (ทำทีละแบรนด์)
1. ดึงรายการที่รอตรวจคลิปของแบรนด์-วันนั้น (แก้ brand และ date):
(async () => JSON.stringify(await (await fetch('https://theaudit.center/api/audit/results?brand=SF&date=2026-12-03&result=PENDING', { headers: { Authorization: 'Bearer <IMPORT_TOKEN>' } })).json()))()
2. อ่านวิดีโอ Statement ที่ทีมอัปโหลด: ทุกรายการเงินเข้า-ออกของกะ — เวลา, ยอด (+/−), ชื่อปลายทาง/ต้นทาง (มักเป็นชื่อย่อ เช่น "ส***")
3. เทียบวิดีโอกับรายการ: ยอด + เวลาใกล้เคียง + ชื่อผู้รับ แล้วตัดสิน
   ถอน:
   - สลิปตรง + วิดีโอมียอดออกตรง → "MATCH"
   - สลิปตรง + วิดีโอไม่พบยอดออก → "VIOLATION" detail "สลิปตรงแต่ไม่พบในคลิป — สลิปอาจปลอม"
   - ไม่มีสลิป + วิดีโอมียอดออกตรง → "REVIEW" detail "ไม่มีสลิปในกลุ่ม แต่พบในคลิป <เวลา>"
   - ไม่มีสลิป + วิดีโอไม่พบ → "ไม่ได้โอน"
   - จ่ายจากบัญชีอื่นที่ไม่มีวิดีโอ → "บัญชีอื่น"
   ฝาก (Rule Setting):
   - เข้าบัญชีหลักของแบรนด์ ยอดเท่ากัน เวลาห่างไม่เกิน ±5 นาที → "MATCH"
   - เข้าบัญชีสถานะ "สำรอง" ที่ไม่มีวิดีโอ หรือยอดไม่ตรง / ไม่พบในวิดีโอ → "REVIEW"
   - เข้าบัญชีที่ไม่อยู่ใน Mapping ของแบรนด์ หรือสถานะ "ห้ามใช้" → "VIOLATION"
   เงินออกในวิดีโอที่ไม่มีรายการถอนในระบบ → เพิ่มแถวใหม่: type "ถอน", system_amount null, username null, channel "คลิป",
   clip_amount = ยอด, result "VIOLATION" detail "เงินออกในคลิปแต่ไม่มีรายการถอนในระบบ"
   (ถ้าเป็นโอนทุนปิดกะเข้าบัญชีบริษัท → type "โอนทุน", result "REVIEW" detail "โอนทุน — รอยืนยันบัญชีปลายทาง")
4. ส่งผลกลับด้วยโค้ดส่งผลตรวจเดิม (ชุดละไม่เกิน 100 แถว):
   - txn_at, type, system_amount, username, channel ต้องคัดลอกจากข้อ 1 เป๊ะๆ (ไม่งั้นระบบจะมองเป็นรายการใหม่)
   - เติม clip_amount และ detail (ใส่เวลาในวิดีโอ เช่น "ตรงคลิป *1234 เวลา 09:01"); slip_* ที่ได้จากช่วงระหว่างวันส่งกลับตามเดิม
(async () => {
  const res = await fetch('https://theaudit.center/api/audit/results', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer <IMPORT_TOKEN>' },
    body: JSON.stringify({
      brand: 'SF', date: '2026-12-03', dryRun: false,
      columns: ['txn_at','type','account_code','wallet_account','system_amount','slip_amount','slip_info','slip_ref','clip_amount','username','customer_name','channel','result','detail'],
      rows: [
        ['03/12 09:00:00','ถอน',null,null,300,300,'09:01 *1234 → สมชาย ใ.','50060000000001',300,'0812345678','สมชาย ใจดี','โอนมือ / SFWD02','MATCH','ตรงสลิป + คลิป *1234 เวลา 09:01'],
      ],
    }),
  });
  const out = await res.json();
  return JSON.stringify({ status: res.status, error: out.error, totals: out.totals, counts: out.sheets?.[0]?.counts, errors: out.sheets?.[0]?.errors });
})()
5. ตรวจว่าไม่เหลือรายการรอตรวจคลิป: เรียกข้อ 1 ซ้ำ ต้องได้ total 0
   (ถ้ายังเหลือ = บัญชีที่ไม่มีวิดีโอ ให้ส่งเป็น "บัญชีอื่น" หรือแจ้งผู้ใช้ว่ายังขาดวิดีโอของบัญชีไหน)
6. สรุปให้ผู้ใช้ต่อแบรนด์: MATCH / REVIEW / VIOLATION และรายการ VIOLATION ทั้งหมด (โดยเฉพาะสลิปที่ไม่พบในคลิป)

ไม่ต้องทำ: แท็บ Dashboard / การ์ดสรุป — ระบบสรุปให้เอง
```

## 9. เปลี่ยน token (เมื่อ prompt หลุด หรือคนที่เคยเห็นออกจากทีม)

บนเซิร์ฟเวอร์:

```bash
cd /opt/theaudit
NEW=$(openssl rand -hex 24)
sed -i "s/^IMPORT_TOKEN=.*/IMPORT_TOKEN=$NEW/" .env
systemctl restart theaudit
echo "$NEW"    # นำค่าใหม่ไปแทนใน prompt ของ Cowork ทุกจุด (ทั้ง 8A และ 8B)
```

token เก่าใช้ไม่ได้ทันทีหลัง restart (Claude ที่ยังใช้ค่าเก่าจะได้ 401 แล้วหยุดแจ้งผู้ใช้ตาม prompt)
