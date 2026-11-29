// Date presets for the global range picker. "Today" is computed in Asia/Bangkok.

export function todayISO() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date())
}

/** The shift being audited: today in Asia/Bangkok, but before 06:00 it is still yesterday's shift (the team closes a day after midnight). */
export function shiftDateISO() {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', hour12: false }).format(new Date()))
  const today = todayISO()
  return hour < 6 ? addDays(today, -1) : today
}

export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

export const isIsoDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)

export function datePresets(latestDate) {
  const today = todayISO()
  const list = []
  if (latestDate) list.push({ key: 'latest', label: 'วันล่าสุดที่มีข้อมูล', from: latestDate, to: latestDate })
  list.push(
    { key: 'today', label: 'วันนี้', from: today, to: today },
    { key: 'yesterday', label: 'เมื่อวาน', from: addDays(today, -1), to: addDays(today, -1) },
    { key: '7d', label: '7 วันล่าสุด', from: addDays(today, -6), to: today },
    { key: '30d', label: '30 วันล่าสุด', from: addDays(today, -29), to: today },
    { key: 'month', label: 'เดือนนี้', from: today.slice(0, 8) + '01', to: today },
  )
  return list
}
