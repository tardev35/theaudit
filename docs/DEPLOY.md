# Deploy — theaudit.center

ระบบรันบน VPS Ubuntu 22.04 ที่ใช้ร่วมกับบริการอื่น (nginx ให้บริการหลายเว็บอยู่แล้ว) โดเมนอยู่หลัง Cloudflare proxy

```
Chrome / Cowork ──HTTPS──▶ Cloudflare ──HTTP──▶ nginx :80 ──▶ Node 127.0.0.1:4410 ──▶ /opt/theaudit/data/audit.db
```

| รายการ | ค่า |
|---|---|
| โค้ด | `/opt/theaudit` (clone จาก GitHub) |
| ผู้ใช้ระบบ | `theaudit` (ไม่ใช่ `audit` — ชื่อนั้นเป็นของบริการอื่นบนเครื่อง) |
| service | `theaudit.service` (systemd) |
| พอร์ต | `127.0.0.1:4410` (4000/4100 มีบริการอื่นใช้อยู่) |
| ตั้งค่า | `/opt/theaudit/.env` (chmod 600 — รหัสผ่านแรก, `IMPORT_TOKEN`) |
| ฐานข้อมูล | `/opt/theaudit/data/audit.db` + สำรองทุกวันที่ `/opt/theaudit/data/backups` |
| nginx | `/etc/nginx/sites-available/theaudit.center` |
| log | `journalctl -u theaudit`, `/var/log/nginx/theaudit.*.log` |

กติกาบนเครื่องที่ใช้ร่วมกัน: ห้ามเปลี่ยน timezone ของทั้งเครื่อง (ตั้ง `TZ=Asia/Bangkok` เฉพาะใน service), ห้ามแก้ ufw,
reload nginx หลัง `nginx -t` ผ่านเท่านั้น และอย่าใส่ `www.` ใน server_name (`conf.d/000-www-redirect.conf` จัดการให้ทุกโดเมน)

## ติดตั้งครั้งแรก

```bash
# ผู้ใช้และโค้ด
useradd --system --home /opt/theaudit --shell /usr/sbin/nologin theaudit
mkdir -p /opt/theaudit && chown theaudit:theaudit /opt/theaudit
sudo -u theaudit git clone https://github.com/tardev35/theaudit.git /opt/theaudit
cd /opt/theaudit
sudo -u theaudit npm ci
sudo -u theaudit npm run build
sudo -u theaudit mkdir -p data

# ตั้งค่า (สร้างรหัสผ่าน/token ใหม่เสมอ)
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

# nginx
cp deploy/nginx-theaudit.center.conf /etc/nginx/sites-available/theaudit.center
ln -s /etc/nginx/sites-available/theaudit.center /etc/nginx/sites-enabled/theaudit.center
nginx -t && systemctl reload nginx
curl -s https://theaudit.center/api/health                   # {"ok":true}

# สำรองข้อมูลทุกวัน (ชื่อไฟล์ใน cron.d ห้ามมีจุด)
cp deploy/theaudit-backup.cron /etc/cron.d/theaudit-backup
```

หลังเปิดระบบ: ล็อกอิน `audit` → ตั้งค่าระบบ ใส่ลิงก์ Google Sheet → ซิงก์ตอนนี้ (ถ้ายังใช้ชีทอยู่)

## อัปเดตเวอร์ชัน

```bash
cd /opt/theaudit
sudo -u theaudit git pull
sudo -u theaudit npm ci
sudo -u theaudit npm run build
systemctl restart theaudit
curl -s https://theaudit.center/api/health
```

## สำรอง / กู้คืน

- สำรองเอง: `cd /opt/theaudit && sudo -u theaudit npm run backup -w server`
- กู้คืน: `systemctl stop theaudit` → คัดลอกไฟล์สำรองทับ `data/audit.db` แล้วลบ `data/audit.db-wal`, `data/audit.db-shm` →
  `chown theaudit:theaudit data/audit.db` → `systemctl start theaudit`
- ควรคัดลอกไฟล์ใน `data/backups` ออกไปเก็บนอกเครื่องด้วย (เช่น rclone → Google Drive / S3)

## Cloudflare

- SSL/TLS ของโซน theaudit.center: ตอนนี้ origin รับเฉพาะ HTTP :80 (เหมือนเว็บอื่นบนเครื่อง) → ใช้โหมด **Flexible** ได้
  ช่วง Cloudflare → VPS จึงไม่เข้ารหัส ถ้าต้องการเข้ารหัสตลอดทาง ให้ติดตั้งใบรับรองบน origin แล้วเปลี่ยนเป็น **Full (strict)**
- ไม่ต้องเปิด "Always Use HTTPS" ก็ได้ — nginx ส่งผู้ที่เข้า http:// ไป https:// ให้แล้ว (ดู `X-Forwarded-Proto`)
- อย่าเผยแพร่ IP ของ VPS (repo นี้เป็น public) — Cloudflare ซ่อน IP ไว้ให้

## Flow ของ Cowork

โค้ดใน prompt (docs/AUDIT-API.md หัวข้อ 8) เรียก `/api/audit/...` แบบไม่ระบุโดเมน จึงใช้ได้เลย
ตั้ง `<BASE>` = `https://theaudit.center` และล็อกอินบัญชี `claude-audit` (สิทธิ์ auditor) ค้างไว้ใน Chrome ที่ Cowork ใช้
(การล็อกอินหมดอายุตาม `SESSION_DAYS` → Claude จะได้ 401 แล้วหยุดแจ้งผู้ใช้ ให้คนล็อกอินใหม่)
