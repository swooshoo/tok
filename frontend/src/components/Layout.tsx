import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'

import { ADMIN_AVAILABLE } from '../config'
import { CrownMark, Menu } from './icons'

const NAV_ITEMS = [
  { to: '/', label: 'Tournament' },
  { to: '/rosters', label: 'Rosters' },
  { to: '/bracket', label: 'Bracket' },
]

export function Layout() {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <div className="app">
      <header className="nav">
        <div className="shell nav__inner">
          <NavLink to="/" className="brand">
            <CrownMark size={25} className="brand__crown" />
            <span>
              <span className="brand__name">Tournament of Kings</span>
              <br />
              <span className="brand__season">Season I</span>
            </span>
          </NavLink>

          <button
            type="button"
            className="nav__toggle"
            aria-expanded={menuOpen}
            aria-controls="primary-nav"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <Menu />
            <span className="sr-only">Menu</span>
          </button>

          <nav
            id="primary-nav"
            className={`nav__links${menuOpen ? ' is-open' : ''}`}
            onClick={() => setMenuOpen(false)}
          >
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) => `nav__link${isActive ? ' is-active' : ''}`}
              >
                {item.label}
              </NavLink>
            ))}
            {/* Only useful where the API runs, i.e. locally. */}
            {ADMIN_AVAILABLE && (
              <NavLink
                to="/admin"
                className={({ isActive }) =>
                  `nav__link nav__link--admin${isActive ? ' is-active' : ''}`
                }
              >
                Admin
              </NavLink>
            )}
          </nav>
        </div>
      </header>

      <main className="page">
        <Outlet />
      </main>

      <footer className="footer">
        <div className="shell footer__inner">
          <span>Tournament of Kings · a friendly local League of Legends tournament</span>
          <span>Not affiliated with Riot Games.</span>
        </div>
      </footer>
    </div>
  )
}
