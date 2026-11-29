import { lazy, Suspense } from 'react'
import { RouteErrorBoundary } from './components/ui/ErrorBoundary'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { FolderArchive, Headset, Layers, Megaphone, RefreshCw, ServerCrash } from 'lucide-react'
import AppShell from './components/layout/AppShell'
import { Button, LoadingBlock } from './components/ui/ui'
import { AuthProvider, useAuth } from './lib/auth'
import { ThemeProvider } from './lib/theme'
import { ToastProvider } from './lib/toast'
import LoginPage from './pages/Login'
import ComingSoon from './pages/ComingSoon'
import NotFound from './pages/NotFound'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const AuditPage = lazy(() => import('./pages/AuditPage'))
const Exceptions = lazy(() => import('./pages/Exceptions'))
const ImportPage = lazy(() => import('./pages/Import'))
const HistoryPage = lazy(() => import('./pages/History'))
const Reports = lazy(() => import('./pages/Reports'))
const Users = lazy(() => import('./pages/Users'))
const SettingsPage = lazy(() => import('./pages/Settings'))
const TrueWalletHome = lazy(() => import('./pages/truewallet/TrueWalletHome'))
const FrontLayout = lazy(() => import('./pages/truewallet/FrontLayout'))
const RegisterPage = lazy(() => import('./pages/truewallet/Register'))
const PublicReport = lazy(() => import('./pages/PublicReport'))
const EngineJobs = lazy(() => import('./pages/truewallet/engine/EngineJobs'))
const EngineJob = lazy(() => import('./pages/truewallet/engine/EngineJob'))
const Manual = lazy(() => import('./pages/Manual'))

function FullScreen({ children }) {
  return <div className="flex min-h-dvh items-center justify-center bg-page p-6">{children}</div>
}

function RequireAuth({ children }) {
  const { status, bootError, refreshMeta } = useAuth()
  const location = useLocation()
  if (status === 'loading') {
    return (
      <FullScreen>
        <LoadingBlock label="กำลังเตรียมระบบ…" />
      </FullScreen>
    )
  }
  if (status === 'error') {
    return (
      <FullScreen>
        <div className="max-w-sm text-center">
          <span className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-crit-soft text-crit-ink">
            <ServerCrash className="size-7" aria-hidden />
          </span>
          <p className="text-lg font-semibold text-fg">ไม่สามารถเชื่อมต่อระบบได้</p>
          <p className="mt-1 text-sm text-muted">{bootError?.message || 'เซิร์ฟเวอร์ไม่ตอบสนอง'}</p>
          <Button className="mt-5" variant="primary" icon={RefreshCw} onClick={refreshMeta}>
            ลองใหม่
          </Button>
        </div>
      </FullScreen>
    )
  }
  if (status === 'anon') {
    const next = location.pathname + location.search
    return <Navigate to={`/login${next && next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`} replace />
  }
  return children
}

/** Redirect that keeps the query string (brand / from / to) of old bookmarks. */
function RedirectKeep({ to }) {
  const { search, hash } = useLocation()
  return <Navigate to={{ pathname: to, search, hash }} replace />
}

function RequireRole({ role, children }) {
  const { can } = useAuth()
  const ok = role === 'admin' ? can.admin : can.write
  if (!ok) return <NotFound forbidden />
  return children
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <RouteErrorBoundary>
            <Suspense fallback={<FullScreen><LoadingBlock /></FullScreen>}>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                {/* Shared read-only report: no login, no AppShell */}
                <Route path="/r/:slug" element={<PublicReport />} />
                <Route
                  element={
                    <RequireAuth>
                      <AppShell />
                    </RequireAuth>
                  }
                >
                  <Route index element={<Dashboard />} />
                  <Route path="truewallet">
                    <Route index element={<TrueWalletHome />} />
                    <Route path="front" element={<FrontLayout />}>
                      <Route index element={<RedirectKeep to="/truewallet/front/deposit" />} />
                      <Route path="deposit" element={<AuditPage key="deposit" department="deposit" side="front" />} />
                      <Route path="withdraw" element={<AuditPage key="withdraw" department="withdraw" side="front" />} />
                      <Route path="register/:view?" element={<RegisterPage />} />
                      <Route
                        path="import"
                        element={
                          <RequireRole role="write">
                            <ImportPage />
                          </RequireRole>
                        }
                      />
                      <Route path="engine" element={<EngineJobs />} />
                      <Route path="engine/:id" element={<EngineJob />} />
                    </Route>
                    <Route
                      path="back"
                      element={
                        <ComingSoon
                          icon={Headset}
                          badge="ยังไม่เริ่มตรวจ"
                          title="บัญชี TrueWallet หลังบ้าน (Back office)"
                          plan="บัญชี TrueWallet ของแอดมินที่ตอบแชทลูกค้า — ยังไม่ได้นำเข้าระบบตรวจสอบ เมื่อเริ่มตรวจ ผลตรวจจะแยกจากฝั่งหน้าบ้าน และใช้ทะเบียนบัญชี / Master Mapping ชุดเดียวกัน"
                          backTo="/truewallet"
                          backLabel="กลับไปฝ่าย TrueWallet"
                        />
                      }
                    />
                  </Route>
                  {/* Old bookmarks (before ฝ่ายฝาก / ฝ่ายถอน were merged into ฝ่าย TrueWallet) */}
                  <Route path="deposit" element={<RedirectKeep to="/truewallet/front/deposit" />} />
                  <Route path="withdraw" element={<RedirectKeep to="/truewallet/front/withdraw" />} />
                  <Route path="import" element={<RedirectKeep to="/truewallet/front/import" />} />
                  <Route
                    path="marketing"
                    element={
                      <ComingSoon
                        icon={Megaphone}
                        badge="โมดูลใหม่"
                        title="ฝ่ายการตลาด (Marketing Audit)"
                        plan="ตรวจสอบค่าใช้จ่ายโฆษณา โบนัส และโปรโมชัน เทียบกับหลักฐานการจ่ายจริง — อยู่ระหว่างพัฒนา"
                      />
                    }
                  />
                  <Route
                    path="other"
                    element={
                      <ComingSoon
                        icon={Layers}
                        badge="แผนระยะถัดไป"
                        title="ฝ่ายอื่นๆ (Other Departments)"
                        plan="รองรับการเพิ่มฝ่าย เช่น ค่าดำเนินงาน จัดซื้อ และ IT โดยใช้โครงสร้างการตรวจสอบเดียวกัน"
                      />
                    }
                  />
                  <Route
                    path="evidence"
                    element={
                      <ComingSoon
                        icon={FolderArchive}
                        badge="แผนระยะถัดไป"
                        title="ศูนย์หลักฐาน (Evidence Center)"
                        plan="รวมสลิป คลิป และไฟล์แนบของแต่ละเคสไว้ที่เดียว ผูกกับรายการที่ตรวจสอบเพื่อค้นหาย้อนหลังได้"
                      />
                    }
                  />
                  <Route path="exceptions" element={<Exceptions />} />
                  <Route path="history" element={<HistoryPage />} />
                  <Route path="reports" element={<Reports />} />
                  <Route
                    path="users"
                    element={
                      <RequireRole role="admin">
                        <Users />
                      </RequireRole>
                    }
                  />
                  <Route path="settings" element={<SettingsPage />} />
                  <Route path="manual" element={<Manual />} />
                  <Route path="*" element={<NotFound />} />
                </Route>
              </Routes>
            </Suspense>
            </RouteErrorBoundary>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  )
}
