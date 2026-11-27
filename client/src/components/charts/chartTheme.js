import { useTheme } from '../../lib/theme'
import { STATUS_HEX } from '../../lib/constants'

/**
 * Chart chrome per theme (dataviz: dark mode is *selected*, not flipped).
 * Status hues are fixed across themes and were validated with the dataviz
 * validator: CVD ΔE 8.9 / normal-vision ΔE 26.4 on both surfaces; dark surface
 * #121a2f all ≥3:1. Light surface #ffffff: warning is 1.82:1, so every status
 * chart ships a table view + labelled legend (relief rule). The light chart
 * surface must stay pure white (good drops below 3:1 on #f8fafc).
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
  },
  light: {
    surface: '#ffffff',
    grid: '#e9ebf1',
    baseline: '#c2c7d3',
    tick: '#576074',
    cursor: 'rgba(15,23,42,0.045)',
    series1: '#257de0',
  },
}

export const STATUS_SERIES = [
  { key: 'match', result: 'MATCH', label: 'ตรวจผ่าน', color: STATUS_HEX.MATCH },
  { key: 'review', result: 'REVIEW', label: 'ต้องตรวจเพิ่ม', color: STATUS_HEX.REVIEW },
  { key: 'violation', result: 'VIOLATION', label: 'ผิดกฎ', color: STATUS_HEX.VIOLATION },
]

export function useChartTheme() {
  const { theme } = useTheme()
  return CHROME[theme] || CHROME.dark
}
