import { useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, LogIn, Moon, Sun } from 'lucide-react'
import { Button, Field, IconButton, Input, LoadingBlock } from '../components/ui/ui'
import { useAuth } from '../lib/auth'
import { useTheme } from '../lib/theme'

export default function LoginPage() {
  const { status, login } = useAuth()
  const { theme, toggle } = useTheme()
  const [sp] = useSearchParams()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const next = sp.get('next')
  const target = next && next.startsWith('/') && !next.startsWith('//') ? next : '/'

  if (status === 'authed') return <Navigate to={target} replace />
  if (status === 'loading') return <LoadingBlock className="min-h-dvh" label="กำลังตรวจสอบการเข้าสู่ระบบ…" />

  const submit = async (e) => {
    e.preventDefault()
    if (!username || !password) return
    setBusy(true)
    setError('')
    try {
      await login(username.trim(), password)
    } catch (err) {
      setError(err.message || 'เข้าสู่ระบบไม่สำเร็จ')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-page p-4">
      {/* soft violet glow, echoing the dashboard accent */}
      <div className="pointer-events-none absolute -top-40 left-1/2 size-[640px] -translate-x-1/2 rounded-full bg-accent/15 blur-3xl" aria-hidden />
      <div className="absolute top-4 right-4">
        <IconButton icon={theme === 'dark' ? Sun : Moon} label={theme === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'} onClick={toggle} />
      </div>
      <div className="relative w-full max-w-[400px]">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="brand-mark mb-4 flex size-14 items-center justify-center rounded-2xl shadow-[0_14px_30px_-14px_#6d4aff]">
            <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
              <path d="M16 3.5 26.5 9.5v13L16 28.5 5.5 22.5v-13z" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="1.6" />
              <path d="M11 21v-5M16 21v-9M21 21v-6" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
            </svg>
          </span>
          <h1 className="text-2xl font-bold tracking-tight text-fg">Central Audit Platform</h1>
          <p className="text-sm text-muted">ระบบตรวจสอบกลางองค์กร</p>
        </div>
        <form onSubmit={submit} className="rounded-2xl border border-line bg-surface p-6 shadow-card" noValidate>
          <h2 className="text-lg font-semibold text-fg">เข้าสู่ระบบ</h2>
          <p className="mb-5 text-sm text-muted">ใช้บัญชีที่ได้รับจากผู้ดูแลระบบ</p>
          <div className="flex flex-col gap-4">
            <Field label="ชื่อผู้ใช้" htmlFor="login-user">
              <Input id="login-user" autoComplete="username" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} className="h-10" />
            </Field>
            <Field label="รหัสผ่าน" htmlFor="login-pass">
              <div className="relative">
                <Input
                  id="login-pass"
                  type={show ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-10 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-xl text-muted hover:text-fg"
                  aria-label={show ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                >
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </Field>
            {error && (
              <p role="alert" className="rounded-xl border border-crit/30 bg-crit-soft px-3 py-2 text-sm text-crit-ink">
                {error}
              </p>
            )}
            <Button type="submit" variant="primary" size="lg" icon={LogIn} loading={busy} disabled={!username || !password} className="w-full">
              เข้าสู่ระบบ
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
