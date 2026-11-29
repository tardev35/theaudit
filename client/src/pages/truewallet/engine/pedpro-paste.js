// Parse rows copied from PEDPRO's รายงานการเงิน → "รายการธุรกรรม" table (วันที่ | Username | ยอด | ช่องทาง | บัญชีลูกค้า)
// into the [time, username, amount, acct] tuples that POST /api/audit/pedpro accepts.
// A copied row: "28/11/2026 17:29<TAB>0962174826<TAB>−750.00<TAB>MANUAL<TAB>TRUEW 0962174826" (tabs or spaces).
export const PEDPRO_LINE = /(\d{1,2}\/\d{1,2}\/\d{4})\s+(\d{1,2}:\d{2})\s+(\S+)\s+([−\-+]?\s?[\d,]+(?:\.\d{1,2})?)\s+(\S+)\s*(?:TRUEW\s*)?([0-9A-Za-z\- ]{4,})?/

export function parsePedproPaste(text) {
  // Copying the table often breaks the "บัญชีลูกค้า" cell onto its own line ("TRUEW" badge + number): glue every line that
  // does not start with a date onto the record before it, so the account number is not lost (it was falling back to the username).
  const records = []
  for (const line of String(text || '').split(/\r?\n/)) {
    const s = line.trim()
    if (!s) continue
    if (/^\d{1,2}\/\d{1,2}\/\d{4}/.test(s) || !records.length) records.push(s)
    else records[records.length - 1] += ` ${s}`
  }
  const rows = []
  for (const rec of records) {
    const m = rec.match(PEDPRO_LINE)
    if (!m) continue
    const amount = Number(m[4].replace(/[^0-9.]/g, ''))
    if (!Number.isFinite(amount) || !amount) continue
    const acct = (m[6] || '').trim().split(/\s{2,}/)[0].trim()
    rows.push([m[2].padStart(5, '0'), m[3], amount, acct || m[3]])
  }
  return rows
}

/** Rows whose account fell back to a non-phone username — the table was copied without the "บัญชีลูกค้า" column. */
export const rowsWithoutAcct = (rows) => rows.filter((r) => r[3] === r[1] && !/^\d{9,12}$/.test(r[1])).length
