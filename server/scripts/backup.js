// Consistent online backup of the SQLite database (safe while the server is running).
// Usage: npm run backup -w server        (cron on the VPS: see docs/DEPLOY.md)
// Env: BACKUP_DIR (default data/backups), BACKUP_KEEP (default 14 files)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../src/config.js';
import { db } from '../src/db.js';

const dir = path.resolve(ROOT_DIR, process.env.BACKUP_DIR || 'data/backups');
const keep = Math.max(1, Number(process.env.BACKUP_KEEP || 14));
fs.mkdirSync(dir, { recursive: true });

const d = new Date();
const pad = (n) => String(n).padStart(2, '0');
const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const file = path.join(dir, `audit-${stamp}.db`);

await db.backup(file);
db.close();

const old = fs
  .readdirSync(dir)
  .filter((f) => /^audit-\d{8}-\d{6}\.db$/.test(f))
  .sort()
  .slice(0, -keep);
for (const f of old) fs.unlinkSync(path.join(dir, f));

console.log(`[backup] ${file} (${(fs.statSync(file).size / 1024 / 1024).toFixed(1)} MB), removed ${old.length} old file(s)`);
