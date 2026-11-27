import { useState } from 'react'
import { Pencil, Plus, Trash2, UserCog, Users as UsersIcon } from 'lucide-react'
import { RoleBadge } from '../components/ui/badges'
import { ConfirmDialog, Modal } from '../components/ui/overlay'
import { Badge, Button, Card, CardHeader, EmptyState, ErrorBanner, Field, Input, LoadingBlock, Select, Stale, Switch, cx } from '../components/ui/ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { ROLE_META } from '../lib/constants'
import { fmtDateTime, fmtRelative, initials } from '../lib/format'
import { useToast } from '../lib/toast'
import { useApi } from '../lib/useApi'

const ROLE_HELP = {
  viewer: 'ดูข้อมูลและรายงานได้อย่างเดียว',
  auditor: 'นำเข้าข้อมูล และอัปเดตสถานะเคสได้',
  admin: 'จัดการทุกอย่าง รวมถึงผู้ใช้ การตั้งค่า แบรนด์ และลบรอบนำเข้า',
}

function UserModal({ open, user, onClose, onSaved }) {
  const toast = useToast()
  const isNew = !user
  const [form, setForm] = useState(() => ({
    username: user?.username || '',
    display_name: user?.display_name || '',
    role: user?.role || 'auditor',
    active: user ? !!user.active : true,
    password: '',
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  const pwBad = form.password && form.password.length < 8
  const valid = (isNew ? form.username.trim() && form.password.length >= 8 : !pwBad) && form.role

  const submit = async (e) => {
    e.preventDefault()
    if (!valid) return
    setBusy(true)
    setError('')
    try {
      if (isNew) {
        await api('/users', {
          method: 'POST',
          body: { username: form.username.trim(), display_name: form.display_name.trim() || undefined, role: form.role, password: form.password },
        })
        toast.success(`เพิ่มผู้ใช้ ${form.username.trim()} แล้ว`)
      } else {
        const body = { display_name: form.display_name.trim(), role: form.role, active: form.active ? 1 : 0 }
        if (form.password) body.password = form.password
        await api(`/users/${user.id}`, { method: 'PATCH', body })
        toast.success(`บันทึกข้อมูล ${user.username} แล้ว`)
      }
      onSaved()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isNew ? 'เพิ่มผู้ใช้งาน' : `แก้ไขผู้ใช้ · ${user.username}`}
      description={isNew ? 'กำหนดชื่อผู้ใช้ สิทธิ์ และรหัสผ่านเริ่มต้น' : 'ปรับสิทธิ์ สถานะ หรือรีเซ็ตรหัสผ่าน'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            ยกเลิก
          </Button>
          <Button variant="primary" type="submit" form="user-form" loading={busy} disabled={!valid}>
            {isNew ? 'เพิ่มผู้ใช้' : 'บันทึก'}
          </Button>
        </>
      }
    >
      <form id="user-form" onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="ชื่อผู้ใช้ (สำหรับเข้าสู่ระบบ)" htmlFor="u-name">
            <Input id="u-name" value={form.username} onChange={(e) => set('username', e.target.value)} disabled={!isNew} autoComplete="off" data-autofocus={isNew || undefined} />
          </Field>
          <Field label="ชื่อที่แสดง" htmlFor="u-display">
            <Input id="u-display" value={form.display_name} onChange={(e) => set('display_name', e.target.value)} placeholder="เช่น Audit WD" />
          </Field>
        </div>
        <Field label="สิทธิ์การใช้งาน" htmlFor="u-role" hint={ROLE_HELP[form.role]}>
          <Select id="u-role" value={form.role} onChange={(e) => set('role', e.target.value)}>
            {['viewer', 'auditor', 'admin'].map((r) => (
              <option key={r} value={r}>
                {ROLE_META[r].th} ({ROLE_META[r].en})
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={isNew ? 'รหัสผ่านเริ่มต้น' : 'รีเซ็ตรหัสผ่าน (เว้นว่างหากไม่เปลี่ยน)'}
          htmlFor="u-pass"
          hint="อย่างน้อย 8 ตัวอักษร"
          error={pwBad ? 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร' : ''}
        >
          <Input id="u-pass" type="password" autoComplete="new-password" value={form.password} onChange={(e) => set('password', e.target.value)} />
        </Field>
        {!isNew && <Switch checked={form.active} onChange={(v) => set('active', v)} label="เปิดใช้งานบัญชีนี้" />}
        {error && <p className="rounded-lg bg-crit-soft px-3 py-2 text-sm text-crit-ink">{error}</p>}
      </form>
    </Modal>
  )
}

export default function Users() {
  const { user: me } = useAuth()
  const toast = useToast()
  const { data, error, initial, refreshing, reload } = useApi('/users')
  const [editing, setEditing] = useState(null) // null | 'new' | user
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(false)
  const rows = data?.rows || []

  const doDelete = async () => {
    setBusy(true)
    try {
      await api(`/users/${deleting.id}`, { method: 'DELETE' })
      toast.success(`ลบผู้ใช้ ${deleting.username} แล้ว`)
      setDeleting(null)
      reload()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (initial) return <LoadingBlock />
  const TH = 'border-b border-line bg-surface-2 px-4 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-muted'
  const TD = 'border-b border-line px-4 py-3 align-middle'

  return (
    <div className="flex flex-col gap-4">
      <Card className="min-w-0">
        <CardHeader
          icon={UserCog}
          title="ผู้ใช้งานทั้งหมด"
          subtitle={`${rows.length} บัญชี · ผู้ชม = อ่านอย่างเดียว · ผู้ตรวจสอบ = นำเข้า + อัปเดตเคส · ผู้ดูแลระบบ = ทุกอย่าง`}
          actions={
            <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>
              เพิ่มผู้ใช้
            </Button>
          }
        />
        <ErrorBanner error={error} onRetry={reload} className="mx-5 mb-3" />
        <Stale active={refreshing}>
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full min-w-[820px] border-separate border-spacing-0 text-[13px]">
              <thead>
                <tr>
                  <th className={TH}>ผู้ใช้</th>
                  <th className={TH}>สิทธิ์</th>
                  <th className={TH}>สถานะ</th>
                  <th className={TH}>สร้างเมื่อ</th>
                  <th className={TH}>เข้าใช้ล่าสุด</th>
                  <th className={cx(TH, 'text-right')}>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => {
                  const self = u.id === me?.id
                  return (
                    <tr key={u.id} className={cx('hover:bg-surface-2', !u.active && 'opacity-60')}>
                      <td className={TD}>
                        <span className="flex items-center gap-3">
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-sm font-bold text-accent-ink">{initials(u.display_name || u.username)}</span>
                          <span className="min-w-0">
                            <span className="block truncate font-medium text-fg">
                              {u.display_name || u.username}
                              {self && <span className="ml-1.5 text-xs font-normal text-muted">(คุณ)</span>}
                            </span>
                            <span className="block truncate text-xs text-muted">@{u.username}</span>
                          </span>
                        </span>
                      </td>
                      <td className={TD}>
                        <RoleBadge role={u.role} />
                      </td>
                      <td className={TD}>
                        {u.active ? (
                          <Badge tone="good" size="xs">
                            ใช้งาน
                          </Badge>
                        ) : (
                          <Badge tone="neutral" size="xs">
                            ปิดใช้งาน
                          </Badge>
                        )}
                      </td>
                      <td className={cx(TD, 'whitespace-nowrap text-muted tabular-nums')}>{fmtDateTime(u.created_at)}</td>
                      <td className={cx(TD, 'whitespace-nowrap text-muted')} title={u.last_login_at ? fmtDateTime(u.last_login_at) : ''}>
                        {u.last_login_at ? fmtRelative(u.last_login_at) : 'ยังไม่เคยเข้าใช้'}
                      </td>
                      <td className={cx(TD, 'text-right whitespace-nowrap')}>
                        <button type="button" onClick={() => setEditing(u)} className="rounded-lg p-1.5 text-muted hover:bg-surface-3 hover:text-fg" aria-label={`แก้ไข ${u.username}`} title="แก้ไข">
                          <Pencil className="size-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleting(u)}
                          disabled={self}
                          className="rounded-lg p-1.5 text-muted hover:bg-crit-soft hover:text-crit-ink disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent"
                          aria-label={`ลบ ${u.username}`}
                          title={self ? 'ไม่สามารถลบบัญชีของตัวเองได้' : 'ลบผู้ใช้'}
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!rows.length && <EmptyState icon={UsersIcon} title="ยังไม่มีผู้ใช้" />}
          </div>
        </Stale>
      </Card>

      {editing && (
        <UserModal
          open
          key={editing === 'new' ? 'new' : editing.id}
          user={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            reload()
          }}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={doDelete}
        busy={busy}
        title={`ลบผู้ใช้ ${deleting?.username ?? ''}?`}
        confirmLabel="ลบผู้ใช้"
        message={<p>ผู้ใช้นี้จะไม่สามารถเข้าสู่ระบบได้อีก ประวัติกิจกรรมเดิมยังคงอยู่ · หากต้องการระงับชั่วคราว ให้ปิดใช้งานแทน</p>}
      />
    </div>
  )
}
