import { useCallback, useState, type FormEvent } from 'react'

import { ApiError, api } from '../api/client'
import { useResource } from '../api/useResource'
import { useAuth } from '../auth'
import { ADMIN_AVAILABLE } from '../config'
import { Crown } from '../components/icons'
import { ErrorState, Loading } from '../components/States'
import type { AdminPanelProps, Notice } from './admin/shared'
import { BracketAdmin } from './admin/BracketAdmin'
import { RostersAdmin } from './admin/RostersAdmin'
import { TeamsAdmin } from './admin/TeamsAdmin'

export function AdminPage() {
  const { status } = useAuth()

  // The published site is static files with no server behind them, so there is
  // nothing here to log into. Say so plainly rather than showing a login form
  // that can only fail.
  if (!ADMIN_AVAILABLE) return <AdminUnavailable />

  if (status === 'checking') return <Loading what="your session" />
  return (
    <div className="shell">{status === 'signedIn' ? <AdminConsole /> : <LoginForm />}</div>
  )
}

function AdminUnavailable() {
  return (
    <div className="shell">
      <div className="card login">
        <header className="login__head">
          <Crown size={34} className="login__crown" />
          <h1 className="login__title">Admin runs locally</h1>
        </header>
        <p className="login__note">
          This site is published as static files, so there is no server here to sign in
          to. To change the tournament, run the project on your own machine, edit through
          the admin console there, then commit the updated files in{' '}
          <code>backend/data/</code> and push — the site redeploys from them.
        </p>
        <p className="login__note">
          The steps are in the project README under <strong>Editing the tournament</strong>.
        </p>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

function LoginForm() {
  const { signIn } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      await signIn(username, password)
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Could not sign in.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="card login" onSubmit={handleSubmit}>
      <header className="login__head">
        <Crown size={34} className="login__crown" />
        <h1 className="login__title">Admin</h1>
        <p className="login__note">
          Credentials live in the server's secrets file. There is no sign-up — ask whoever
          is running the tournament.
        </p>
      </header>

      {error && <p className="login__error">{error}</p>}

      <div className="field">
        <label htmlFor="admin-username">Username</label>
        <input
          id="admin-username"
          name="username"
          autoComplete="username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          required
        />
      </div>

      <div className="field">
        <label htmlFor="admin-password">Password</label>
        <input
          id="admin-password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
      </div>

      <button type="submit" className="btn btn--accent" disabled={submitting}>
        {submitting ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  )
}

// ---------------------------------------------------------------------------
// Console
// ---------------------------------------------------------------------------

const loadAdminData = (signal: AbortSignal) =>
  Promise.all([api.teams(signal), api.bracket(signal)])

const TABS = [
  { id: 'teams', label: 'Teams' },
  { id: 'rosters', label: 'Rosters' },
  { id: 'bracket', label: 'Bracket' },
] as const

type TabId = (typeof TABS)[number]['id']

function AdminConsole() {
  const { username, token, signOut } = useAuth()
  const { data, error, loading, reload } = useResource(loadAdminData)
  const [tab, setTab] = useState<TabId>('teams')
  const [notice, setNotice] = useState<Notice | null>(null)

  const notify = useCallback((message: string, kind: Notice['kind'] = 'ok') => {
    setNotice({ message, kind })
  }, [])

  return (
    <>
      <header className="page__head">
        <div>
          <p className="eyebrow">Admin</p>
          <h1 className="page__title">Tournament Control</h1>
          <p className="page__sub">
            Saving here writes to the server's data files, so the Tournament, Rosters, and
            Bracket pages all pick the change up on their next load.
          </p>
        </div>
      </header>

      <div className="admin-bar">
        <span className="admin-bar__who">
          Signed in as <strong>{username}</strong>
        </span>
        <button type="button" className="btn" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>

      <div className="tabs" role="tablist" aria-label="Admin sections">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`tab${tab === item.id ? ' is-active' : ''}`}
            onClick={() => {
              setTab(item.id)
              setNotice(null)
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      {notice && (
        <p className={notice.kind === 'ok' ? 'notice notice--ok' : 'notice notice--error'}>
          {notice.message}
          <button
            type="button"
            className="notice__close"
            onClick={() => setNotice(null)}
            aria-label="Dismiss"
          >
            ×
          </button>
        </p>
      )}

      {loading && <Loading what="the tournament" />}
      {error && <ErrorState message={error} onRetry={reload} />}

      {data && token && (
        <AdminPanels
          tab={tab}
          token={token}
          teams={data[0]}
          bracket={data[1]}
          reload={reload}
          notify={notify}
        />
      )}
    </>
  )
}

function AdminPanels({ tab, ...props }: AdminPanelProps & { tab: TabId }) {
  switch (tab) {
    case 'teams':
      return <TeamsAdmin {...props} />
    case 'rosters':
      return <RostersAdmin {...props} />
    case 'bracket':
      return <BracketAdmin {...props} />
  }
}
