import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from './auth'
import { isIsoDate, todayISO } from './dates'

export const GLOBAL_KEYS = ['brand', 'from', 'to']

/**
 * Global filters live in the URL (?brand=&from=&to=) and are carried along
 * by the sidebar. Missing dates default to latestDate (fallback: today).
 */
export function useFilters() {
  const [sp, setSp] = useSearchParams()
  const { latestDate } = useAuth()
  const fallback = latestDate || todayISO()

  const rawBrand = sp.get('brand') || ''
  const rawFrom = sp.get('from')
  const rawTo = sp.get('to')

  let from = isIsoDate(rawFrom) ? rawFrom : null
  let to = isIsoDate(rawTo) ? rawTo : null
  if (!from && !to) from = to = fallback
  else if (!from) from = to
  else if (!to) to = from
  if (from > to) [from, to] = [to, from]

  const setFilters = useCallback(
    (patch) => {
      setSp((prev) => {
        const next = new URLSearchParams(prev)
        for (const [k, v] of Object.entries(patch)) {
          if (v === null || v === undefined || v === '') next.delete(k)
          else next.set(k, v)
        }
        return next
      })
    },
    [setSp],
  )

  /** search string carrying only the global keys, for links */
  const globalSearch = useMemo(() => {
    const n = new URLSearchParams()
    for (const k of GLOBAL_KEYS) {
      const v = sp.get(k)
      if (v) n.set(k, v)
    }
    const s = n.toString()
    return s ? '?' + s : ''
  }, [sp])

  return { brand: rawBrand, from, to, isDefaultRange: !rawFrom && !rawTo, setFilters, globalSearch, searchParams: sp }
}
