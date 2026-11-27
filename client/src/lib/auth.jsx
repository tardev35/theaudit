import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, onUnauthorized } from './api'

const AuthContext = createContext(null)

/**
 * Holds the session (`/meta`: user, active brands, latestDate, openCases).
 * status: 'loading' | 'authed' | 'anon' | 'error' (server unreachable on boot)
 */
export function AuthProvider({ children }) {
  const [status, setStatus] = useState('loading')
  const [meta, setMeta] = useState(null)
  const [bootError, setBootError] = useState(null)
  const statusRef = useRef(status)
  statusRef.current = status

  const refreshMeta = useCallback(async () => {
    try {
      const m = await api('/meta')
      setMeta(m)
      setBootError(null)
      setStatus('authed')
      return m
    } catch (e) {
      if (e.status === 401) {
        setMeta(null)
        setStatus('anon')
      } else if (statusRef.current === 'loading' || statusRef.current === 'error') {
        setBootError(e)
        setStatus('error')
      }
      return null
    }
  }, [])

  useEffect(() => {
    onUnauthorized(() => {
      setMeta(null)
      setStatus('anon')
    })
    refreshMeta()
  }, [refreshMeta])

  // Keep the open-case badge and latestDate fresh.
  useEffect(() => {
    if (status !== 'authed') return undefined
    const onFocus = () => refreshMeta()
    window.addEventListener('focus', onFocus)
    const t = setInterval(refreshMeta, 120000)
    return () => {
      window.removeEventListener('focus', onFocus)
      clearInterval(t)
    }
  }, [status, refreshMeta])

  const login = useCallback(
    async (username, password) => {
      await api('/auth/login', { method: 'POST', body: { username, password } })
      await refreshMeta()
    },
    [refreshMeta],
  )

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' })
    } catch {
      /* session is dropped client-side regardless */
    }
    setMeta(null)
    setStatus('anon')
  }, [])

  const value = useMemo(() => {
    const user = meta?.user || null
    const role = user?.role
    return {
      status,
      bootError,
      meta,
      user,
      brands: meta?.brands || [],
      latestDate: meta?.latestDate || null,
      openCases: meta?.openCases ?? 0,
      can: {
        write: role === 'admin' || role === 'auditor',
        admin: role === 'admin',
      },
      refreshMeta,
      login,
      logout,
    }
  }, [status, bootError, meta, refreshMeta, login, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
