# Deploy — theaudit.center

ระบบรันบน VPS Ubuntu 22.04 ที่ใช้ร่วมกับบริการอื่น (nginx ให้บริการหลายร้อยเว็บผ่าน :80 อยู่แล้ว) โดเมนอยู่หลัง Cloudflare proxy

```
Chrome / Cowork ──HTTPS──▶ Cloudflare ──HTTPS (Full)──▶ nginx :443 ──▶ Node 127.0.0.1:4410 ──▶ /opt/theaudit/data/audit.db
```

| รายการ | ค่า |
|---|---|
| โค้ด | `/opt/theaudit` (clone จาก GitHub) |
| ผู้ใช้ระบบ | `theaudit` (ไม่ใช่ `audit` — ชื่อนั้นเป็นของบริการอื่นบนเครื่อง) |
| service | `theaudit.service` (systemd, `UMask=0077`, `TZ=Asia/Bangkok`) |
| พอร์ต | `127.0.0.1:4410` (4000/4100 มีบริการอื่นใช้อยู่) |
| ตั้งค่า | `/opt/theaudit/.env` (600 — รหัสผ่านบัญชีแรก, `IMPORT_TOKEN`) |
| ฐานข้อมูล | `/opt/theaudit/data/audit.db` (โฟลเดอร์ 700) + สำรองทุกวัน 03:30 ที่ `data/backups` |
| nginx | `sites-available/theaudit.center` (:80 + :443) และ `sites-available/000-default-ssl` (catch-all :443) |
| ใบรับรอง | Let's Encrypt `/etc/letsencrypt/live/theaudit.center` (webroot `/var/www/theaudit-acme`, ต่ออายุด้วย `certbot.timer`) |
| log | `journalctl -u theaudit`, `/var/log/nginx/theaudit.*.log` |

กติกาบนเครื่องที่ใช้ร่วมกัน: ห้ามเปลี่ยน timezone ของทั้งเครื่อง, ห้ามแก้ ufw, reload nginx หลัง `nginx -t` ผ่านเท่านั้น,
อย่าใส่ `www.` ใน server_name บน :80 (`conf.d/000-www-redirect.conf` จัดการให้ทุกโดเมน) และอย่าลบ `000-default-ssl`
— theaudit เป็น vhost เดียวที่ฟัง :443 ถ้าไม่มี catch-all การเชื่อมต่อ :443 ของโดเมนอื่นจะตกมาที่แอปนี้

## ติดตั้งครั้งแรก (ทำแล้ว — เก็บไว้เป็นบันทึก/ใช้กับเครื่องใหม่)

```bash
# ผู้ใช้และโค้ด
useradd --system --home /opt/theaudit --shell /usr/sbin/nologin theaudit
mkdir -p /opt/theaudit && chown theaudit:theaudit /opt/theaudit
sudo -u theaudit -H git clone https://github.com/tardev35/theaudit.git /opt/theaudit
cd /opt/theaudit
sudo -u theaudit -H npm ci
sudo -u theaudit -H npm run build
sudo -u theaudit -H mkdir -p data && chmod 700 data

# ตั้งค่า — สร้างรหัสผ่าน/token ใหม่เสมอ
sudo -u theaudit cp .env.example .env && chmod 600 .env
openssl rand -base64 18   # รหัสผ่านบัญชีแรก
openssl rand -hex 24      # IMPORT_TOKEN
sudo -u theaudit nano .env
```

```ini
PORT=4410
HOST=127.0.0.1
DB_PATH=data/audit.db
ADMIN_USER=audit
ADMIN_PASSWORD=<รหัสผ่านที่สร้าง>
IMPORT_TOKEN=<token ที่สร้าง>
COOKIE_SECURE=true
SESSION_DAYS=14
BACKUP_DIR=data/backups
BACKUP_KEEP=14
```

```bash
# service
cp deploy/theaudit.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now theaudit
curl -s http://127.0.0.1:4410/api/health                     # {"ok":true}

# nginx — ครั้งแรกยังไม่มีใบรับรอง: ใช้ snakeoil ชั่วคราว
mkdir -p /var/www/theaudit-acme
cp deploy/nginx-default-ssl.conf /etc/nginx/sites-available/000-default-ssl
ln -s /etc/nginx/sites-available/000-default-ssl /etc/nginx/sites-enabled/000-default-ssl
sed -e 's#/etc/letsencrypt/live/theaudit.center/fullchain.pem#/etc/ssl/certs/ssl-cert-snakeoil.pem#' \
    -e 's#/etc/letsencrypt/live/theaudit.center/privkey.pem#/etc/ssl/private/ssl-cert-snakeoil.key#' \
    deploy/nginx-theaudit.center.conf > /etc/nginx/sites-available/theaudit.center
ln -s /etc/nginx/sites-available/theaudit.center /etc/nginx/sites-enabled/theaudit.center
nginx -t && systemctl reload nginx

# ใบรับรองจริง (challenge วิ่งผ่าน Cloudflare โหมด Full มาที่ :443 ซึ่งยอมรับ snakeoil)
certbot certonly --webroot -w /var/www/theaudit-acme -d theaudit.center -d www.theaudit.center \
  --non-interactive --agree-tos --deploy-hook "systemctl reload nginx"
cp deploy/nginx-theaudit.center.conf /etc/nginx/sites-available/theaudit.center
nginx -t && systemctl reload nginx
curl -s https://theaudit.center/api/health                   # {"ok":true}

# สำรองข้อมูลทุกวัน (ชื่อไฟล์ใน cron.d ห้ามมีจุด)
cp deploy/theaudit-backup.cron /etc/cron.d/theaudit-backup
```

หลังเปิดระบบ: ล็อกอิน `audit` → ตั้งค่าระบบ ใส่ลิงก์ Google Sheet → ซิงก์ตอนนี้ (ถ้ายังใช้ชีทอยู่)

## อัปเดตเวอร์ชัน

```bash
cd /opt/theaudit
sudo -u theaudit -H git pull
sudo -u theaudit -H npm ci
sudo -u theaudit -H npm run build
systemctl restart theaudit
curl -s https://theaudit.center/api/health
```

ถ้าแก้ไฟล์ใน `deploy/` ต้องคัดลอกไปที่ปลายทางเองด้วย (service → `systemctl daemon-reload`, nginx → `nginx -t` แล้ว reload)

## สำรอง / กู้คืน

- สำรองเอง: `cd /opt/theaudit && sudo -u theaudit -H npm run backup -w server`
- กู้คืน: `systemctl stop theaudit` → คัดลอกไฟล์สำรองทับ `data/audit.db` แล้วลบ `data/audit.db-wal`, `data/audit.db-shm` →
  `chown theaudit:theaudit data/audit.db && chmod 600 data/audit.db` → `systemctl start theaudit`
- ควรคัดลอกไฟล์ใน `data/backups` ออกไปเก็บนอกเครื่องด้วย (เช่น rclone → Google Drive / S3)

## รายงานสาธารณะ (/r/&lt;slug&gt;)

หน้า `https://theaudit.center/r/<slug>` เปิดได้โดยไม่ต้องล็อกอิน อ่านไฟล์ `data/reports/<slug>.json` เท่านั้น
(ไม่ได้ดึงจากฐานข้อมูล — รูปแบบไฟล์ดู docs/API.md หัวข้อ Public reports) ไฟล์ต้องไม่มี username / ชื่อเต็ม / เบอร์เต็ม

```bash
# คัดลอกไฟล์ขึ้นเครื่อง แล้ววางในโฟลเดอร์ data/reports ด้วยสิทธิ์ของ theaudit
scp report.json root@<server>:/tmp/report.json
mkdir -p /opt/theaudit/data/reports && chown theaudit:theaudit /opt/theaudit/data/reports && chmod 700 /opt/theaudit/data/reports
install -o theaudit -g theaudit -m 600 /tmp/report.json /opt/theaudit/data/reports/<slug>.json && rm /tmp/report.json
```

ปิดลิงก์ = ลบไฟล์นั้นทิ้ง (ไม่ต้อง restart)

## ตรวจอัตโนมัติ (Audit Engine)

ต้องมี 3 อย่างบนเซิร์ฟเวอร์ — `GET /api/meta` → `features.engine` เป็น true เมื่อพร้อม

```bash
apt install -y ffmpeg                                   # ตัดเฟรมวิดีโอ (ffmpeg + ffprobe บน PATH ของ service)
grep ANTHROPIC_API_KEY /opt/theaudit/.env               # ต้องมี key (ใช้ร่วมกับการอ่านรูปทะเบียนบัญชี)
sudo -u theaudit -H mkdir -p /opt/theaudit/data/jobs && chmod 700 /opt/theaudit/data/jobs
# nginx: deploy/nginx-theaudit.center.conf มี location /api/engine/ (body 2g, proxy_request_buffering off) → nginx -t && systemctl reload nginx
```

- พื้นที่ดิสก์: วิดีโอ 100–150 MB + export หลายร้อย MB ต่องาน; ระบบลบวิดีโอตาม "เก็บไฟล์วิดีโอไว้กี่วัน" ในตั้งค่าระบบ (ค่าเริ่มต้น 3 วัน)
  ไฟล์ export.zip ไม่ถูกลบอัตโนมัติ — ลบงานเก่าจากหน้างานเมื่อไม่ใช้แล้ว (`du -sh /opt/theaudit/data/jobs`)
- **Cloudflare จำกัดขนาด body ต่อคำขอ** (ฟรี 100 MB, Pro 100 MB, Business 200 MB): วิดีโอส่วนใหญ่ผ่าน แต่ zip ทั้งกลุ่มมักเกิน
  ทางแก้: export เฉพาะช่วงเวลาที่ต้องใช้ (วันเดียว) หรือตั้ง DNS record แยก (เช่น `up.theaudit.center` แบบ DNS only / ไม่ proxy) ชี้ตรงมา origin สำหรับหน้าอัปโหลด
- โมเดล/จำนวนคำขอพร้อมกัน/วันเก็บวิดีโอ ตั้งที่ ตั้งค่าระบบ → ตรวจอัตโนมัติ (เก็บใน `settings`: `engine.model`, `engine.concurrency`, `engine.keepVideoDays`)
- ค่าใช้จ่าย Claude API ต่อวอลเล็ท-วัน (≈300 ภาพ, ราคา พ.ย. 2026): Haiku 5.5 ≈ ฿7 (ค่าเริ่มต้น ผลเท่า Sonnet ในการทดสอบ) · Sonnet ≈ ฿90 · Opus ≈ ฿180 — ตั้ง spend limit ที่ Anthropic Console

## Cloudflare

- โซน theaudit.center ตั้ง SSL/TLS แบบ **Full** → Cloudflare ต่อมาที่ :443 (ต่างจากเว็บอื่นบนเครื่องที่เป็น Flexible ผ่าน :80)
- origin มีใบรับรอง Let's Encrypt ที่ถูกต้องแล้ว → เปลี่ยนเป็น **Full (strict)** ได้ (แนะนำ — Cloudflare จะตรวจใบรับรองของ origin ด้วย)
- อย่าเผยแพร่ IP ของ VPS (repo นี้เป็น public) — Cloudflare ซ่อน IP ไว้ให้

## Flow ของ Cowork

โค้ดใน prompt (docs/AUDIT-API.md หัวข้อ 8) เรียก `https://theaudit.center/api/audit/...` แบบระบุโดเมนเต็ม (รันผิดแท็บแล้วเบราว์เซอร์บล็อก ข้อมูลไม่หลุด)
ตั้ง `<BASE>` = `https://theaudit.center` และล็อกอินบัญชี `claude-audit` (สิทธิ์ auditor) ค้างไว้ใน Chrome ที่ Cowork ใช้
(การล็อกอินหมดอายุตาม `SESSION_DAYS` → Claude จะได้ 401 แล้วหยุดแจ้งผู้ใช้ ให้คนล็อกอินใหม่)

## เปิดใช้การอ่านรูปทะเบียนบัญชี (Claude API)

ทะเบียนบัญชี → นำเข้า → รูปภาพ ใช้ Claude API (คิดค่าใช้จ่ายต่อรูปจากบัญชี Claude Console ของบริษัท แยกจาก Cowork)

```bash
sudo -u theaudit nano /opt/theaudit/.env      # เพิ่มบรรทัด ANTHROPIC_API_KEY=sk-ant-...
systemctl restart theaudit
```

ไม่มี key = ปุ่มรูปภาพแจ้งว่ายังไม่เปิดใช้ ส่วนนำเข้าไฟล์ชีท/วางจากชีทใช้ได้ตามปกติ

## ซิงก์ทะเบียนบัญชีจาก PEDPRO (ปุ่ม "ซิงก์จาก PEDPRO" — headless Playwright)

ปุ่มอยู่ที่ ทะเบียนบัญชี → บัญชีทั้งหมด (Master Mapping) (admin) เซิร์ฟเวอร์เปิด Chromium แบบไม่มีหน้าจอ ล็อกอิน PEDPRO ด้วยบัญชีบริการ
อ่านหน้า "จัดการธนาคาร" ของทุกแบรนด์ที่บัญชีนั้นเห็น แล้วปรับ Master Mapping ตามกติกาใน CLAUDE.md (อ่านอย่างเดียว กดแค่ปุ่มล็อกอิน)

```bash
# ครั้งแรกบน VPS (Ubuntu 22.04): แพ็กเกจระบบที่ Chromium ต้องใช้ (root) แล้วดาวน์โหลด Chromium ในนาม theaudit (~170 MB ใน ~/.cache/ms-playwright)
cd /opt/theaudit && sudo -u theaudit -H npm ci
npx --prefix /opt/theaudit playwright install-deps chromium      # root: apt install ไลบรารีที่ขาด
sudo -u theaudit -H npx playwright install chromium               # ดาวน์โหลด Chromium ให้ผู้ใช้ที่รัน service

# บัญชีบริการ PEDPRO (อ่านอย่างเดียว) — ใส่เองใน .env ห้ามส่งผ่านแชท/commit
sudo -u theaudit nano /opt/theaudit/.env     # PEDPRO_USER=…  PEDPRO_PASSWORD=…  (PEDPRO_URL ถ้าไม่ใช่ https://pedpro.io)
systemctl restart theaudit
```

- ถ้าปุ่มขึ้นว่า "ยังไม่ได้ตั้งค่า" = .env ยังไม่มีค่า; ถ้า error "ยังไม่ได้ติดตั้ง playwright" = ยังไม่ได้ `npm ci` / `playwright install chromium` ในนาม theaudit
- **Google Authenticator**: PEDPRO ถามรหัส 6 หลักตอนล็อกอิน ทำได้ 2 แบบ
  - `PEDPRO_TOTP_SECRET=` คีย์ base32 ของบัญชีนั้น (ตอนตั้ง 2FA เลือก "ป้อนคีย์เอง/Can't scan" จะเห็นคีย์; หรือตั้ง 2FA ใหม่แล้วจดคีย์ไว้ก่อนสแกน)
    → เซิร์ฟเวอร์สร้างรหัสเอง ล็อกอินใหม่ได้ทุกเมื่อโดยไม่ต้องมีคน (แนะนำ)
  - เว้นว่าง → ตอนล็อกอินครั้งแรก ปุ่มในหน้าเว็บจะขึ้นช่อง "รหัส Google Authenticator" ให้ผู้ดูแลพิมพ์ภายใน 4 นาที
    หลังจากนั้นเซิร์ฟเวอร์เปิดเบราว์เซอร์ค้างไว้บนหน้า PEDPRO (โปรไฟล์ใน `data/pedpro/profile`, reload ทุก 5 นาที) เพื่อเลี้ยงเซสชัน
    รีสตาร์ท service แล้วเซสชันมักยังอยู่ (คุกกี้ในโปรไฟล์) ถ้าหลุดจะต้องใส่รหัสใหม่
- ภาพหน้าจอตอนล็อกอินล้มเหลวอยู่ที่ `data/pedpro/last-error.png` (600) ใช้ดูว่าหน้า PEDPRO เปลี่ยนไปไหม
- Chromium ใช้ RAM ~200–300 MB ตอนรัน (ประมาณ 1 นาทีต่อครั้ง) รันได้ทีละงาน; ผลครั้งล่าสุดดูได้ที่ปุ่ม และ activity log (`accounts.sync`)
- เพิ่มแบรนด์ใหม่ใน ตั้งค่าระบบ → แบรนด์ (รหัส/alias ต้องตรงกับรหัสใน PEDPRO เช่น `tdd`, `sb`) แล้วซิงก์ จะเห็นแบรนด์นั้นเองถ้าบัญชีบริการมีสิทธิ์
