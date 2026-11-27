import { RESULT_META } from '../../lib/constants'
import { fmtInt, fmtShare } from '../../lib/format'
import { cx } from '../ui/ui'
import { STATUS_SERIES } from './chartTheme'

/**
 * Thin segmented bar (dataviz "Figures"): one whole (all rows) split into MATCH /
 * REVIEW / VIOLATION / PENDING (รอตรวจคลิป). 8px, fully rounded ends, 2px surface
 * gap between parts, no text on the bar — the row beside it carries the figures.
 * Parts at zero draw nothing. Each part has a hover tooltip (value leads, label
 * follows; share is of all rows).
 */
export default function SegmentBar({ data, height = 8, className }) {
  const total = STATUS_SERIES.reduce((a, s) => a + (data?.[s.key] || 0), 0)
  if (!total) return <div className={cx('w-full rounded-full bg-surface-3', className)} style={{ height }} aria-hidden />
  const parts = STATUS_SERIES.filter((s) => (data?.[s.key] || 0) > 0)
  return (
    <div className={cx('flex w-full gap-[2px]', className)} style={{ height }} aria-hidden>
      {parts.map((s, i) => {
        const v = data[s.key]
        return (
          <span
            key={s.key}
            className={cx(
              'group/seg relative h-full min-w-[3px] transition-[filter] hover:z-10 hover:brightness-110',
              i === 0 && 'rounded-l-full',
              i === parts.length - 1 && 'rounded-r-full',
            )}
            style={{ flexGrow: v, flexBasis: 0, background: s.color }}
          >
            <span className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 hidden -translate-x-1/2 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs whitespace-nowrap shadow-pop group-hover/seg:block">
              <span className="flex items-center gap-2">
                <span className="inline-block h-0.5 w-3 rounded" style={{ background: s.color }} />
                <span className="font-semibold text-fg tabular-nums">{fmtInt(v)}</span>
                <span className="text-muted">
                  {RESULT_META[s.result].label} · {fmtShare(v, total)}
                </span>
              </span>
            </span>
          </span>
        )
      })}
    </div>
  )
}
