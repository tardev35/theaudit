import { useCallback, useEffect, useState } from 'react'
import { api } from './api'

/**
 * GET `path` and keep the previous data on screen while refetching
 * (callers dim it with <Stale>) — no skeleton flash, no layout jump.
 * Passing a falsy path (or enabled=false) skips the request.
 */
export function useApi(path, { enabled = true } = {}) {
  const active = Boolean(path) && enabled
  const [state, setState] = useState({ data: undefined, error: null, loading: active })
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    if (!active) {
      setState((s) => (s.loading ? { ...s, loading: false } : s))
      return undefined
    }
    const ctrl = new AbortController()
    setState((s) => ({ ...s, loading: true }))
    api(path, { signal: ctrl.signal })
      .then((data) => {
        if (!ctrl.signal.aborted) setState({ data, error: null, loading: false })
      })
      .catch((error) => {
        if (ctrl.signal.aborted || error?.name === 'AbortError') return
        setState((s) => ({ ...s, error, loading: false }))
      })
    return () => ctrl.abort()
  }, [path, active, nonce])

  const reload = useCallback(() => setNonce((n) => n + 1), [])
  const mutate = useCallback(
    (updater) => setState((s) => ({ ...s, data: typeof updater === 'function' ? updater(s.data) : updater })),
    [],
  )

  return {
    data: state.data,
    error: state.error,
    loading: state.loading,
    /** true while refetching with previous data still shown */
    refreshing: state.loading && state.data !== undefined,
    /** true only for the very first load */
    initial: active && state.data === undefined && !state.error,
    reload,
    mutate,
  }
}

/** Debounce a changing value (used for search boxes). */
export function useDebounced(value, delay = 350) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return v
}
