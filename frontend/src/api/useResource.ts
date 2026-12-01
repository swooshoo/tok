import { useCallback, useEffect, useState } from 'react'

import { ApiError } from './client'

type Loader<T> = (signal: AbortSignal) => Promise<T>

export interface Resource<T> {
  data: T | null
  error: string | null
  loading: boolean
  /** Refetch from the server — use this after an admin save. */
  reload: () => void
}

/**
 * Loads data from the API on mount.
 *
 * `load` must be a stable reference (a module-level function or one wrapped in
 * `useCallback`), otherwise this refetches on every render.
 */
export function useResource<T>(load: Loader<T>): Resource<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    setLoading(true)
    load(controller.signal)
      .then((result) => {
        if (!active) return
        setData(result)
        setError(null)
      })
      .catch((cause: unknown) => {
        if (!active || controller.signal.aborted) return
        setError(cause instanceof ApiError ? cause.message : 'Something went wrong.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [load, nonce])

  const reload = useCallback(() => setNonce((n) => n + 1), [])

  return { data, error, loading, reload }
}
