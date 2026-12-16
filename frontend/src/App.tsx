import { useEffect } from 'react'
import { Link, Route, Routes, useLocation } from 'react-router-dom'

import { Layout } from './components/Layout'
import { AdminPage } from './pages/AdminPage'
import { BracketPage } from './pages/BracketPage'
import { DraftPage } from './pages/DraftPage'
import { RostersPage } from './pages/RostersPage'
import { TournamentPage } from './pages/TournamentPage'

export function App() {
  return (
    <>
      <ScrollManager />
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<TournamentPage />} />
          <Route path="rosters" element={<RostersPage />} />
          <Route path="bracket" element={<BracketPage />} />
          <Route path="draft" element={<DraftPage />} />
          <Route path="admin" element={<AdminPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </>
  )
}

/**
 * React Router does not scroll for you: it leaves the window where it was on
 * navigation and ignores `#hash` targets entirely. This restores both.
 */
function ScrollManager() {
  const { pathname, hash } = useLocation()

  useEffect(() => {
    if (hash) {
      const target = document.querySelector(hash)
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' })
        return
      }
    }
    window.scrollTo({ top: 0 })
  }, [pathname, hash])

  return null
}

function NotFound() {
  return (
    <div className="shell state">
      <p className="eyebrow">404</p>
      <p className="state__title">No such page</p>
      <p className="muted">That route is not part of the tournament.</p>
      <Link to="/" className="btn">
        Back to the tournament
      </Link>
    </div>
  )
}
