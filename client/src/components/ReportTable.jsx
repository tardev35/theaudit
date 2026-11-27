import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { cx } from './ui/ui'

/**
 * Client-sorted report table with a sticky header and a sticky totals row.
 * column: { key, header, align?, render(row), value?(row) (for sorting), total?(rows) → node, width? }
 */
export default function ReportTable({ columns, rows, rowKey, rowClass, empty, maxHeight = 'calc(100dvh - 300px)', minWidth = 900, showTotals = true }) {
  const [sort, setSort] = useState(null)
  const sorted = useMemo(() => {
    if (!sort) return rows
    const col = columns.find((c) => c.key === sort.key)
    if (!col) return rows
    const get = col.value || ((r) => r[col.key])
    const dir = sort.dir === 'asc' ? 1 : -1
    return [...rows].sort((a, b) => {
      const x = get(a)
      const y = get(b)
      if (x === y) return 0
      if (x === null || x === undefined) return 1
      if (y === null || y === undefined) return -1
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'th')) * dir
    })
  }, [rows, sort, columns])

  const onSort = (key) =>
    setSort((s) => (s?.key === key ? (s.dir === 'desc' ? { key, dir: 'asc' } : null) : { key, dir: 'desc' }))

  const th = 'sticky top-0 z-10 border-b border-line bg-surface-2 text-xs font-semibold whitespace-nowrap text-muted'
  return (
    <div className="overflow-auto" style={{ maxHeight }}>
      <table className="w-full border-separate border-spacing-0 text-[13px]" style={{ minWidth }}>
        <thead>
          <tr>
            {columns.map((c) => {
              const active = sort?.key === c.key
              return (
                <th
                  key={c.key}
                  scope="col"
                  className={cx(th, 'p-0')}
                  style={c.width ? { width: c.width } : undefined}
                  aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                >
                  <button
                    type="button"
                    onClick={() => onSort(c.key)}
                    className={cx('flex w-full items-center gap-1 px-3 py-2.5 outline-offset-[-2px] hover:text-fg', c.align === 'right' ? 'justify-end text-right' : 'text-left', active && 'text-fg')}
                  >
                    {c.header}
                    {active ? (
                      sort.dir === 'asc' ? <ArrowUp className="size-3.5 text-accent-ink" aria-hidden /> : <ArrowDown className="size-3.5 text-accent-ink" aria-hidden />
                    ) : (
                      <ArrowUpDown className="size-3 opacity-40" aria-hidden />
                    )}
                  </button>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr key={rowKey ? rowKey(r, i) : i} className={cx('hover:bg-surface-2', rowClass?.(r))}>
              {columns.map((c) => (
                <td key={c.key} className={cx('border-b border-line px-3 py-2 align-middle text-fg', c.align === 'right' && 'text-right whitespace-nowrap tabular-nums')}>
                  {c.render ? c.render(r) : r[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {showTotals && rows.length > 0 && (
          <tfoot>
            <tr>
              {columns.map((c, i) => (
                <td
                  key={c.key}
                  className={cx(
                    'sticky bottom-0 z-10 border-t-2 border-line-strong bg-surface-2 px-3 py-2.5 font-semibold whitespace-nowrap text-fg',
                    c.align === 'right' && 'text-right whitespace-nowrap tabular-nums',
                  )}
                >
                  {c.total ? c.total(rows) : i === 0 ? 'รวม' : ''}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
      {!rows.length && empty}
    </div>
  )
}

export const sumOf = (rows, key) => rows.reduce((a, r) => a + (Number(r[key]) || 0), 0)
