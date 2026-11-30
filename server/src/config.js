import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(here, '..', '..');

export const config = {
  port: Number(process.env.PORT || 4000),
  // On a VPS behind Caddy/nginx set HOST=127.0.0.1 so port 4000 is not reachable from the internet directly.
  host: process.env.HOST || undefined,
  production: process.env.NODE_ENV === 'production',
  dbPath: path.resolve(ROOT_DIR, process.env.DB_PATH || 'data/audit.db'),
  clientDist: path.resolve(ROOT_DIR, 'client', 'dist'),
  // Bearer token that scripts / Claude in Chrome can use to POST imports without a login session.
  importToken: process.env.IMPORT_TOKEN || '',
  adminUser: process.env.ADMIN_USER || 'admin',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  sessionDays: Number(process.env.SESSION_DAYS || 7),
  // Claude API — reads roster screenshots in ทะเบียนบัญชี (feature is off when the key is empty).
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
  anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-opus-5-5',
  // Audit Engine: ffmpeg/ffprobe binaries (PATH by default; on Windows dev set FFMPEG_PATH to the .exe) and job storage.
  ffmpegPath: process.env.FFMPEG_PATH || 'ffmpeg',
  ffprobePath: process.env.FFPROBE_PATH || (process.env.FFMPEG_PATH ? process.env.FFMPEG_PATH.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1') : 'ffprobe'),
  jobsDir: path.resolve(ROOT_DIR, process.env.JOBS_DIR || 'data/jobs'),
  // PEDPRO service account for "ซิงก์จาก PEDPRO" (headless Playwright reads จัดการธนาคาร). Empty = button disabled.
  pedproUrl: process.env.PEDPRO_URL || 'https://pedpro.io',
  pedproUser: process.env.PEDPRO_USER || '',
  pedproPassword: process.env.PEDPRO_PASSWORD || '',
  // Google Authenticator secret (base32 key shown at 2FA setup) → codes are generated server-side; empty = admin types the code in the UI
  pedproTotpSecret: (process.env.PEDPRO_TOTP_SECRET || '').replace(/\s+/g, ''),
};

// The 16 brands of the organisation. Aliases map codes used in sheet tabs / brand columns.
export const DEFAULT_BRANDS = [
  ['AM'], ['DB'], ['GG'], ['KB'], ['KK'], ['NM'], ['PG'], ['RC', 'RCA'],
  ['SF'], ['SK'], ['SP', 'SB'], ['TD', 'TDD'], ['TG'], ['VK'], ['WP', 'WE'], ['SM'],
];
