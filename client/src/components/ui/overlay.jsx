import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { TriangleAlert, X } from 'lucide-react'
import { Button, cx } from './ui'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// Stack of open dialogs: only the topmost one reacts to Esc / Tab.
const dialogStack = []

/** Esc to close, Tab trapped inside `ref`, focus restored on unmount. */
function useDialogBehavior(open, onClose, ref, initialFocusRef) {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    if (!open) return undefined
    const token = {}
    dialogStack.push(token)
    const previous = document.activeElement
    const node = ref.current
    const t = setTimeout(() => {
      const target = initialFocusRef?.current || node?.querySelector('[data-autofocus]') || node?.querySelector(FOCUSABLE) || node
      target?.focus?.()
    }, 10)
    const onKey = (e) => {
      if (dialogStack[dialogStack.length - 1] !== token) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCloseRef.current?.()
      } else if (e.key === 'Tab' && node) {
        const els = [...node.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null)
        if (!els.length) return
        const first = els[0]
        const last = els[els.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      clearTimeout(t)
      const i = dialogStack.indexOf(token)
      if (i >= 0) dialogStack.splice(i, 1)
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
      if (previous && typeof previous.focus === 'function') previous.focus()
    }
  }, [open, ref, initialFocusRef])
}

export function Modal({ open, onClose, title, description, children, footer, size = 'md', initialFocusRef }) {
  const ref = useRef(null)
  const titleId = useId()
  useDialogBehavior(open, onClose, ref, initialFocusRef)
  if (!open) return null
  const width = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl', '2xl': 'max-w-6xl' }[size]
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto p-4 sm:items-center">
      <div className="animate-fade-in fixed inset-0 bg-[var(--overlay)] backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx('animate-pop-in relative my-8 w-full rounded-2xl border border-line bg-surface shadow-pop outline-none', width)}
      >
        <div className="flex items-start gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-semibold text-fg">
              {title}
            </h2>
            {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
          </div>
          <button type="button" onClick={onClose} className="-m-1 rounded-lg p-1.5 text-muted hover:bg-surface-3 hover:text-fg" aria-label="ปิด">
            <X className="size-4" />
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

export function Drawer({ open, onClose, children, label, width = 'max-w-[560px]' }) {
  const ref = useRef(null)
  useDialogBehavior(open, onClose, ref)
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-[60] flex justify-end">
      <div className="animate-fade-in fixed inset-0 bg-[var(--overlay)]" onClick={onClose} aria-hidden />
      <aside
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={cx('animate-slide-in-right relative flex h-full w-full flex-col border-l border-line bg-surface shadow-pop outline-none', width)}
      >
        {children}
      </aside>
    </div>,
    document.body,
  )
}

export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel = 'ยืนยัน', tone = 'danger', busy, children }) {
  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            ยกเลิก
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} loading={busy} data-autofocus>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex gap-3">
        {tone === 'danger' && (
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-crit-soft text-crit-ink">
            <TriangleAlert className="size-5" aria-hidden />
          </span>
        )}
        <div className="min-w-0 text-sm text-muted">
          {message}
          {children}
        </div>
      </div>
    </Modal>
  )
}

/**
 * Anchored popover. `trigger` is a render function receiving
 * { open, toggle, ref, props } — spread props onto the trigger button.
 */
export function Popover({ trigger, children, align = 'start', className, panelClassName, label }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)
  const panelId = useId()
  const close = useCallback(() => setOpen(false), [])

  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        wrapRef.current?.querySelector('[aria-haspopup]')?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={wrapRef} className={cx('relative', className)}>
      {trigger({
        open,
        toggle: () => setOpen((o) => !o),
        props: { 'aria-haspopup': 'dialog', 'aria-expanded': open, 'aria-controls': open ? panelId : undefined, onClick: () => setOpen((o) => !o) },
      })}
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={label}
          className={cx(
            'animate-pop-in absolute top-full z-50 mt-2 rounded-2xl border border-line bg-surface shadow-pop',
            align === 'end' ? 'right-0' : 'left-0',
            panelClassName,
          )}
        >
          {typeof children === 'function' ? children({ close }) : children}
        </div>
      )}
    </div>
  )
}
