import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { config } from '../config.js';
import { HttpError } from '../http.js';

/**
 * Public (no login) read-only reports, e.g. the automated-audit trial shared with the team.
 * Each report is a prepared JSON file in `<data dir>/reports/<slug>.json` — written by hand/scripts,
 * never generated from the DB on request. The files must already be privacy-safe: no username,
 * customer names masked the way TrueMoney shows them, phone/account numbers as last 4 digits.
 * The slug is long and random, there is no listing endpoint, and responses are marked noindex.
 */
export const publicRouter = Router();

export const REPORTS_DIR = path.join(path.dirname(config.dbPath), 'reports');
const SLUG = /^[a-z0-9][a-z0-9-]{11,79}$/;

publicRouter.get('/reports/:slug', (req, res) => {
  const slug = String(req.params.slug || '');
  if (!SLUG.test(slug)) throw new HttpError(404, 'ไม่พบรายงาน');
  let text;
  try {
    text = fs.readFileSync(path.join(REPORTS_DIR, `${slug}.json`), 'utf8');
  } catch {
    throw new HttpError(404, 'ไม่พบรายงาน');
  }
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  res.type('application/json').send(text);
});
