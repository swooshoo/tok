import { useCallback, useState, type CSSProperties } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'

import { ADMIN_AVAILABLE } from '../config'
import { NAV_LEFT, NAV_RIGHT, type CrownNav, type NavItem } from '../nav'
import { CrownMark } from './icons'

const RIGHT_ITEMS: NavItem[] = ADMIN_AVAILABLE
  ? // Only useful where the API runs, i.e. locally.
    [...NAV_RIGHT, { to: '/admin', label: 'Admin' }]
  : NAV_RIGHT

export function Layout() {
  // Lives only in memory: moving between pages keeps it, but a refresh
  // resets the crown so it can be clicked again.
  const [revealed, setRevealed] = useState(false)
  const { pathname } = useLocation()

  const reveal = useCallback(() => setRevealed(true), [])

  // The crown gates navigation only on the landing page. Anyone arriving
  // straight at /bracket from a shared link still gets the full nav.
  const navHidden = pathname === '/' && !revealed

  return (
    <div className="app">
      <header className="nav">
        <nav className="shell nav__inner" aria-label="Main">
          {/* Both sides always render, so the crown stays on the centre line
              even while the links are hidden. */}
          <div className="nav__side nav__side--left">
            {!navHidden &&
              // Reversed for the stagger: links appear outward from the crown.
              NAV_LEFT.map((item, index) => (
                <NavItemLink key={item.to} item={item} order={NAV_LEFT.length - 1 - index} />
              ))}
          </div>

          <NavLink to="/" className="brand" aria-label="Tournament of Kings home">
            <CrownMark size={28} className="brand__crown" />
          </NavLink>

          <div className="nav__side nav__side--right">
            {!navHidden &&
              RIGHT_ITEMS.map((item, index) => (
                <NavItemLink key={item.to} item={item} order={index} />
              ))}
          </div>
        </nav>
      </header>

      <main className="page">
        <Outlet context={{ revealed, reveal } satisfies CrownNav} />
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

function NavItemLink({ item, order }: { item: NavItem; order: number }) {
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      style={{ '--i': order } as CSSProperties}
      className={({ isActive }) =>
        `nav__link${item.to === '/admin' ? ' nav__link--admin' : ''}${isActive ? ' is-active' : ''}`
      }
    >
      {item.label}
    </NavLink>
  )
}
