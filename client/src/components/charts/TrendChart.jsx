import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { RESULT_META } from '../../lib/constants'
import { fmtCompact, fmtDate, fmtDateShort, fmtInt, fmtShare } from '../../lib/format'
import { STATUS_SERIES, useChartTheme, useStatusSeries } from './chartTheme'

const ORDER = STATUS_SERIES.map((s) => s.key) // bottom → top

/**
 * Stacked-column segment: 2px surface gap above any segment that has another
 * segment stacked on it; 4px rounded data-end on the topmost visible segment,
 * square at the baseline.
 */
function makeSegment(key) {
  const idx = ORDER.indexOf(key)
  return function Segment(props) {
    const { x, y, width, height, fill, payload } = props
    if (!(height > 0) || !(width > 0)) return null
    const hasAbove = ORDER.slice(idx + 1).some((k) => (payload?.[k] || 0) > 0)
    if (hasAbove) {
      const h = Math.max(height - 2, 1)
      return <rect x={x} y={y + (height - h)} width={width} height={h} fill={fill} />
    }
    const r = Math.min(4, width / 2, height)
    const d = `M${x},${y + height} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + width - r},${y} Q${x + width},${y} ${x + width},${y + r} L${x + width},${y + height} Z`
    return <path d={d} fill={fill} />
  }
}
const SHAPES = Object.fromEntries(ORDER.map((k) => [k, makeSegment(k)]))

/** Clean round y-ticks (0 / 1,000 / 2,000 …) instead of 650 / 1,300. */
function niceTicks(max, count = 4) {
  if (!(max > 0)) return [0, 1, 2, 3, 4]
  const raw = max / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw))
  const ticks = []
  for (let v = 0; v < max + step; v += step) ticks.push(v)
  return ticks
}

function TrendTooltip({ active, payload, label, series }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  const total = d.total ?? ORDER.reduce((a, k) => a + (d[k] || 0), 0)
  return (
    <div className="min-w-[190px] rounded-xl border border-line bg-surface px-3 py-2.5 text-xs shadow-pop">
      <p className="mb-1.5 font-semibold text-fg">{fmtDate(label)}</p>
      <ul className="flex flex-col gap-1">
        {[...series].reverse().map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span className="inline-block h-0.5 w-3 shrink-0 rounded" style={{ background: s.color }} aria-hidden />
            <span className="min-w-[3.5rem] font-semibold text-fg tabular-nums">{fmtInt(d[s.key] || 0)}</span>
            <span className="flex-1 text-muted">{RESULT_META[s.result].label}</span>
            <span className="text-muted tabular-nums">{fmtShare(d[s.key] || 0, total)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-1.5 flex items-center justify-between border-t border-line pt-1.5">
        <span className="text-muted">รวมทั้งวัน (% คิดจากยอดนี้)</span>
        <span className="font-semibold text-fg tabular-nums">{fmtInt(total)} รายการ</span>
      </div>
    </div>
  )
}

/** Daily stacked MATCH / REVIEW / VIOLATION columns, with PENDING (รอตรวจคลิป) on top. */
export default function TrendChart({ data, height = 260 }) {
  const t = useChartTheme()
  const series = useStatusSeries()
  const rows = data || []
  const ticks = niceTicks(Math.max(0, ...rows.map((r) => r.total ?? ORDER.reduce((a, k) => a + (r[k] || 0), 0))))
  const summary = rows.map((r) => `${fmtDateShort(r.date)} ${fmtInt(r.total)} รายการ${r.pending ? ` (รอตรวจคลิป ${fmtInt(r.pending)})` : ''}`).join(', ')
  return (
    <div role="img" aria-label={`แนวโน้มผลตรวจรายวัน: ${summary}`} style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke={t.grid} strokeWidth={1} />
          <XAxis
            dataKey="date"
            tickFormatter={fmtDateShort}
            tick={{ fill: t.tick, fontSize: 11 }}
            tickLine={false}
            axisLine={{ stroke: t.baseline }}
            interval="preserveStartEnd"
            minTickGap={12}
            height={28}
          />
          <YAxis
            domain={[0, ticks[ticks.length - 1]]}
            ticks={ticks}
            tickFormatter={fmtCompact}
            tick={{ fill: t.tick, fontSize: 11, fontVariantNumeric: 'tabular-nums' }}
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
            width={48}
          />
          <Tooltip content={<TrendTooltip series={series} />} cursor={{ fill: t.cursor }} isAnimationActive={false} />
          {series.map((s) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.result}
              stackId="status"
              fill={s.color}
              maxBarSize={24}
              shape={SHAPES[s.key]}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Table-view twin of the trend chart (relief channel; WCAG-clean). */
export function TrendTable({ data }) {
  const rows = data || []
  return (
    <div className="max-h-[260px] overflow-auto rounded-xl border border-line">
      <table className="w-full border-separate border-spacing-0 text-[13px]">
        <thead>
          <tr className="text-xs text-muted">
            {['วันที่', 'MATCH', 'REVIEW', 'VIOLATION', 'รอตรวจคลิป', 'รวม', '% ข้อสังเกต'].map((h, i) => (
              <th key={h} className={`sticky top-0 border-b border-line bg-surface-2 px-3 py-2 font-semibold ${i ? 'text-right' : 'text-left'}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((r) => (
            <tr key={r.date} className="hover:bg-surface-2">
              <td className="border-b border-line px-3 py-1.5 text-fg">{fmtDate(r.date)}</td>
              <td className="border-b border-line px-3 py-1.5 text-right">{fmtInt(r.match)}</td>
              <td className="border-b border-line px-3 py-1.5 text-right">{fmtInt(r.review)}</td>
              <td className="border-b border-line px-3 py-1.5 text-right">{fmtInt(r.violation)}</td>
              <td className="border-b border-line px-3 py-1.5 text-right">{fmtInt(r.pending || 0)}</td>
              <td className="border-b border-line px-3 py-1.5 text-right font-semibold">{fmtInt(r.total)}</td>
              <td className="border-b border-line px-3 py-1.5 text-right text-muted">{fmtShare((r.review || 0) + (r.violation || 0), r.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
