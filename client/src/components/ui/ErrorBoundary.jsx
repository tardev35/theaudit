import { Component } from 'react'
import { useLocation } from 'react-router-dom'
import { RefreshCw, TriangleAlert } from 'lucide-react'
import { Button } from './ui'

/** Boundary that clears itself when the route changes (so one broken page does not stick to the next one). */
export function RouteErrorBoundary({ children }) {
  const location = useLocation()
  return <ErrorBoundary resetKey={location.pathname}>{children}</ErrorBoundary>
}

/** A crash in a page no longer leaves a blank screen: say what happened and offer a reload (stale chunks after a deploy are the usual cause). */
export default class ErrorBoundary extends Component {
  state = { error: null }
  static getDerivedStateFromError(error) {
    return { error }
  }
  componentDidCatch(error) {
    console.error('[ui] page crashed:', error)
  }
  componentDidUpdate(prev) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null })
  }
  render() {
    if (!this.state.error) return this.props.children
    const msg = String(this.state.error?.message || this.state.error)
    const stale = /Failed to fetch dynamically imported module|Importing a module script failed|MIME type|Loading chunk|preload/i.test(msg)
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center gap-3 px-6 py-16 text-center">
        <TriangleAlert className="size-8 text-warn-ink" aria-hidden />
        <p className="text-base font-semibold text-fg">{stale ? 'ระบบเพิ่งอัปเดตเวอร์ชันใหม่' : 'หน้านี้แสดงผลไม่ได้'}</p>
        <p className="text-sm text-muted">{stale ? 'หน้าที่เปิดอยู่ยังเป็นไฟล์เวอร์ชันเก่า กดโหลดใหม่หนึ่งครั้งก็ใช้งานต่อได้' : 'เกิดข้อผิดพลาดในหน้านี้ ลองโหลดใหม่ ถ้ายังเป็นอยู่ส่งภาพหน้าจอพร้อมข้อความด้านล่างให้ผู้ดูแลระบบ'}</p>
        {!stale && <pre className="max-w-full overflow-auto rounded-lg border border-line bg-surface-2 px-3 py-2 text-left text-xs text-muted">{msg.slice(0, 400)}</pre>}
        <Button variant="primary" icon={RefreshCw} onClick={() => window.location.reload()}>โหลดหน้าใหม่</Button>
      </div>
    )
  }
}
