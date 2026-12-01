import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

import { api } from './api/client'

const TOKEN_KEY = 'tok.admin.token'

/**
 * `checking` covers the moment after a reload where we have a stored token but
 * have not yet confirmed the server still accepts it (the backend keeps
 * sessions in memory, so a server restart invalidates them).
 */
type AuthStatus = 'checking' | 'signedOut' | 'signedIn'

interface AuthValue {
  status: AuthStatus
  username: string | null
  token: string | null
  signIn: (username: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

function readStoredToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY)
  } catch {
    // Private-mode browsers can throw on access.
    return null
  }
}

function writeStoredToken(token: string | null) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token)
    else sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    // Non-fatal: the session just will not survive a refresh.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(readStoredToken)
  const [username, setUsername] = useState<string | null>(null)
  const [status, setStatus] = useState<AuthStatus>(() =>
    readStoredToken() ? 'checking' : 'signedOut',
  )

  // Validate a token recovered from sessionStorage exactly once on mount.
  useEffect(() => {
    const stored = readStoredToken()
    if (!stored) return

    const controller = new AbortController()
    api
      .session(stored, controller.signal)
      .then(({ username: name }) => {
        setUsername(name)
        setStatus('signedIn')
      })
      .catch(() => {
        if (controller.signal.aborted) return
        writeStoredToken(null)
        setToken(null)
        setUsername(null)
        setStatus('signedOut')
      })

    return () => controller.abort()
  }, [])

  const signIn = useCallback(async (user: string, password: string) => {
    const result = await api.login(user, password)
    writeStoredToken(result.token)
    setToken(result.token)
    setUsername(result.username)
    setStatus('signedIn')
  }, [])

  const signOut = useCallback(async () => {
    const current = readStoredToken()
    // Clear locally first so the UI never looks signed in after a click, even
    // if the revoke call fails.
    writeStoredToken(null)
    setToken(null)
    setUsername(null)
    setStatus('signedOut')
    if (current) {
      try {
        await api.logout(current)
      } catch {
        // The token is gone from this browser either way.
      }
    }
  }, [])

  const value = useMemo<AuthValue>(
    () => ({ status, username, token, signIn, signOut }),
    [status, username, token, signIn, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>')
  return value
}
