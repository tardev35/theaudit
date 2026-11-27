import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { Checkbox, cx } from '../ui/ui'

/**
 * Sheet-like table: sticky header (headers wrap to two lines like the sheet),
 * fixed column widths, horizontal scroll inside its own container (never the
 * page), row click / Enter opens details.
 *
 * column: { key, header, width?, minWidth?, align?, sortKey?, render(row),
 *           cellClass?(row), cellTitle?(row), title?, stickyLeft?, stickyRight? }
 * stickyLeft pins a column to the left edge; stickyRight keeps a column (e.g.
 * the verdict) visible at the right edge while the wide sheet scrolls.
 */
export default function DataTable({
  columns,
  rows,
  rowKey = (r) => r.id,
  onRowClick,
  activeKey,
  sort,
  onSort,
  selectable,
  selected,
  onToggle,
  onToggleAll,
  maxHeight = 'calc(100dvh - 330px)',
  minHeight,
  rowClass,
  empty,
  dense,
  footer,
}) {
  const minWidth = columns.reduce((a, c) => a + (c.width || c.minWidth || 160), selectable ? 44 : 0)
  const allSelected = selectable && rows.length > 0 && rows.every((r) => selected?.has(rowKey(r)))
  const someSelected = selectable && !allSelected && rows.some((r) => selected?.has(rowKey(r)))
  const pad = dense ? 'px-3 py-1.5' : 'px-3 py-2'

  const stickyCls = (c, head) =>
    c.stickyLeft
      ? cx('sticky left-0 shadow-[inset_-1px_0_0_var(--line)]', head ? 'z-20' : 'z-[1] bg-inherit')
      : c.stickyRight
        ? cx('sticky right-0 shadow-[inset_1px_0_0_var(--line),-8px_0_12px_-10px_rgb(0_0_0/0.35)]', head ? 'z-20' : 'z-[1] bg-inherit')
        : head
          ? 'z-10'
          : ''

  return (
    <div className="relative overflow-auto" style={{ maxHeight, minHeight }}>
      <table className="w-full table-fixed border-separate border-spacing-0 text-[13px]" style={{ minWidth }}>
        <colgroup>
          {selectable && <col style={{ width: 44 }} />}
          {columns.map((c) => (
            <col key={c.key} style={c.width ? { width: c.width } : undefined} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {selectable && (
              <th className="sticky top-0 z-20 border-b border-line bg-surface-2 px-3 py-2.5 text-left">
                <Checkbox checked={allSelected} indeterminate={someSelected} onChange={(v) => onToggleAll?.(v)} label="เลือกทั้งหมดในหน้านี้" />
              </th>
            )}
            {columns.map((c) => {
              const active = sort && c.sortKey && sort.key === c.sortKey
              const align = c.align === 'right' ? 'text-right justify-end' : c.align === 'center' ? 'text-center justify-center' : 'text-left'
              return (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  className={cx(
                    'sticky top-0 border-b border-line bg-surface-2 align-middle text-xs leading-tight font-semibold text-muted',
                    stickyCls(c, true),
                    align,
                    c.sortKey && onSort ? 'p-0' : 'px-3 py-2',
                  )}
                  title={c.title}
                >
                  {c.sortKey && onSort ? (
                    <button
                      type="button"
                      onClick={() => onSort(c.sortKey)}
                      className={cx('flex w-full items-center gap-1 px-3 py-2 outline-offset-[-2px] hover:text-fg', align, active && 'text-fg')}
                    >
                      <span className="line-clamp-2">{c.header}</span>
                      {active ? (
                        sort.dir === 'asc' ? <ArrowUp className="size-3.5 shrink-0 text-accent-ink" aria-hidden /> : <ArrowDown className="size-3.5 shrink-0 text-accent-ink" aria-hidden />
                      ) : (
                        <ArrowUpDown className="size-3 shrink-0 opacity-50" aria-hidden />
                      )}
                    </button>
                  ) : (
                    <span className="line-clamp-2">{c.header}</span>
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const k = rowKey(r)
            const isActive = activeKey !== undefined && activeKey === k
            const isSel = selectable && selected?.has(k)
            return (
              <tr
                key={k}
                tabIndex={onRowClick ? 0 : undefined}
                aria-selected={isActive || undefined}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                onKeyDown={
                  onRowClick
                    ? (e) => {
                        if (e.target !== e.currentTarget) return
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onRowClick(r)
                        }
                      }
                    : undefined
                }
                className={cx(
                  'group outline-offset-[-2px]',
                  onRowClick && 'cursor-pointer',
                  isActive ? 'row-active' : isSel ? 'row-selected' : 'bg-surface hover:bg-surface-2',
                  rowClass?.(r),
                )}
              >
                {selectable && (
                  <td className={cx('border-b border-line', pad)} onClick={(e) => e.stopPropagation()}>
                    <Checkbox checked={isSel} onChange={(v) => onToggle?.(k, v)} label="เลือกรายการ" />
                  </td>
                )}
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cx(
                      'border-b border-line align-middle text-fg',
                      pad,
                      stickyCls(c, false),
                      c.align === 'right' && 'text-right tabular-nums',
                      c.align === 'center' && 'text-center',
                      c.cellClass?.(r),
                    )}
                    title={c.cellTitle?.(r)}
                  >
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
        {footer}
      </table>
      {!rows.length && empty}
    </div>
  )
}
