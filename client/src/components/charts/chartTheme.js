import { useTheme } from '../../lib/theme'
import { STATUS_HEX } from '../../lib/constants'

/**
 * Chart chrome per theme (dataviz: dark mode is *selected*, not flipped).
 * Status hues are fixed across themes and were validated with the dataviz
 * validator: CVD ΔE 8.9 / normal-vision ΔE 26.4 on both surfaces; dark surface
 * #121a2f all ≥3:1. Light surface #ffffff: warning is 1.82:1, so every status
 * chart ships a table view + labelled legend (relief rule). The light chart
 * surface must stay pure white (good drops below 3:1 on #f8fafc).
 *
 * PENDING (รอตรวจคลิป) is a themed slate-periwinkle, not a status hue. Validated
 * against each status color as a pair (parts at zero drop out, so PENDING can sit
 * next to any of them): light #6377b6 on #ffffff 4.33:1, worst CVD ΔE 18.3 (vs
 * VIOLATION, protan), normal ΔE 25.7; dark #7a8fd0 on #121a2f 5.49:1, worst CVD
 * ΔE 20.4, normal ΔE 26.4. Mirrors --pending in index.css.
 */
const CHROME = {
  dark: {
    surface: '#121a2f',
    grid: '#1f2a45',
    baseline: '#33426a',
    tick: '#8f99b5',
    cursor: 'rgba(255,255,255,0.05)',
    // single-series slot 1 (blue, dark step) — validated on #121a2f
    series1: '#338ced',
    pending: '#7a8fd0',
  },
  light: {
    surface: '#ffffff',
    grid: '#e9ebf1',
    baseline: '#c2c7d3',
    tick: '#576074',
    cursor: 'rgba(15,23,42,0.045)',
    series1: '#257de0',
    pending: '#6377b6',
  },
}

/**
 * Stack / segment order (bottom → top, left → right): the three verdicts, then the
 * part that is not decided yet. `color` works in HTML styles; SVG fills use
 * useStatusSeries() (resolved hex per theme).
 */
export const STATUS_SERIES = [
  { key: 'match', result: 'MATCH', label: 'ตรวจผ่าน', color: STATUS_HEX.MATCH },
  { key: 'review', result: 'REVIEW', label: 'ต้องตรวจเพิ่ม', color: STATUS_HEX.REVIEW },
  { key: 'violation', result: 'VIOLATION', label: 'ผิดกฎ', color: STATUS_HEX.VIOLATION },
  { key: 'pending', result: 'PENDING', label: 'รอตรวจคลิป', color: 'var(--pending)' },
]

export function useChartTheme() {
  const { theme } = useTheme()
  return CHROME[theme] || CHROME.dark
}

/** STATUS_SERIES with PENDING resolved to this theme's hex (for SVG fills). */
export function useStatusSeries() {
  const t = useChartTheme()
  return STATUS_SERIES.map((s) => (s.key === 'pending' ? { ...s, color: t.pending } : s))
}
