import { useState } from 'react'
import { ChevronDown, KeyRound, LogOut } from 'lucide-react'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { ROLE_META } from '../../lib/constants'
import { initials } from '../../lib/format'
import { useToast } from '../../lib/toast'
import { Modal, Popover } from '../ui/overlay'
import { Button, Field, Input, cx } from '../ui/ui'

function ChangePasswordModal({ open, onClose }) {
  const toast = useToast()
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const tooShort = form.newPassword && form.newPassword.length < 8
  const mismatch = form.confirm && form.confirm !== form.newPassword
  const valid = form.currentPassword && form.newPassword.length >= 8 && form.confirm === form.newPassword

  const close = () => {
    setForm({ currentPassword: '', newPassword: '', confirm: '' })
    setError('')
    onClose()
  }

  const submit = async (e) => {
    e.preventDefault()
    if (!valid) return
    setBusy(true)
    setError('')
    try {
      await api('/auth/password', { method: 'POST', body: { currentPassword: form.currentPassword, newPassword: form.newPassword } })
      toast.success('เปลี่ยนรหัสผ่านเรียบร้อยแล้ว')
      close()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="เปลี่ยนรหัสผ่าน"
      description="รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร"
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            ยกเลิก
          </Button>
          <Button variant="primary" type="submit" form="change-password" loading={busy} disabled={!valid}>
            บันทึกรหัสผ่าน
          </Button>
        </>
      }
    >
      <form id="change-password" onSubmit={submit} className="flex flex-col gap-3">
        <Field label="รหัสผ่านปัจจุบัน" htmlFor="cp-current">
          <Input id="cp-current" type="password" autoComplete="current-password" value={form.currentPassword} onChange={set('currentPassword')} data-autofocus />
        </Field>
        <Field label="รหัสผ่านใหม่" htmlFor="cp-new" error={tooShort ? 'ต้องมีอย่างน้อย 8 ตัวอักษร' : ''}>
          <Input id="cp-new" type="password" autoComplete="new-password" value={form.newPassword} onChange={set('newPassword')} />
        </Field>
        <Field label="ยืนยันรหัสผ่านใหม่" htmlFor="cp-confirm" error={mismatch ? 'รหัสผ่านไม่ตรงกัน' : ''}>
          <Input id="cp-confirm" type="password" autoComplete="new-password" value={form.confirm} onChange={set('confirm')} />
        </Field>
        {error && <p className="rounded-lg bg-crit-soft px-3 py-2 text-sm text-crit-ink">{error}</p>}
      </form>
    </Modal>
  )
}

export default function UserMenu() {
  const { user, logout } = useAuth()
  const [pwOpen, setPwOpen] = useState(false)
  const name = user?.display_name || user?.username || ''
  const role = ROLE_META[user?.role]

  return (
    <>
      <Popover
        align="end"
        label="เมนูผู้ใช้"
        panelClassName="w-64 p-1.5"
        trigger={({ props, open }) => (
          <button
            type="button"
            {...props}
            className={cx('flex h-10 items-center gap-2.5 rounded-xl border bg-surface-2 pr-2 pl-1 transition hover:border-line-strong', open ? 'border-accent' : 'border-line')}
          >
            <span className="brand-mark flex size-8 items-center justify-center rounded-lg text-sm font-bold text-white">{initials(name)}</span>
            <span className="hidden min-w-0 text-left leading-tight 2xl:block">
              <span className="block max-w-[8rem] truncate text-[13px] font-semibold text-fg">{name}</span>
              <span className="block text-[11px] text-muted">{role?.en || user?.role}</span>
            </span>
            <ChevronDown className="size-4 text-muted" aria-hidden />
          </button>
        )}
      >
        {({ close }) => (
          <div>
            <div className="px-3 py-2.5">
              <p className="truncate text-sm font-semibold text-fg">{name}</p>
              <p className="truncate text-xs text-muted">
                @{user?.username} · {role?.th || user?.role}
              </p>
            </div>
            <div className="my-1 border-t border-line" />
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-fg hover:bg-surface-3"
              onClick={() => {
                close()
                setPwOpen(true)
              }}
            >
              <KeyRound className="size-4 text-muted" aria-hidden /> เปลี่ยนรหัสผ่าน
            </button>
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-crit-ink hover:bg-crit-soft"
              onClick={() => {
                close()
                logout()
              }}
            >
              <LogOut className="size-4" aria-hidden /> ออกจากระบบ
            </button>
          </div>
        )}
      </Popover>
      <ChangePasswordModal open={pwOpen} onClose={() => setPwOpen(false)} />
    </>
  )
}
