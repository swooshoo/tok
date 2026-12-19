import { useOutletContext } from 'react-router-dom'

export interface NavItem {
  to: string
  label: string
}

/** Left of the centre crown, read outward: Info sits furthest left. */
export const NAV_LEFT: NavItem[] = [
  { to: '/', label: 'Info' },
  { to: '/rosters', label: 'Rosters' },
]

/** Right of the centre crown. Admin is appended where the API runs. */
export const NAV_RIGHT: NavItem[] = [
  { to: '/bracket', label: 'Standings' },
  // Anyone can open it; only a captain's or the host's passcode gets in.
  { to: '/draft', label: 'Draft' },
]

/**
 * The landing page's crown unlocks the site navigation and the start time.
 * <Layout> owns that state and hands it to pages through the router outlet.
 * Once revealed it stays revealed until the page is reloaded.
 */
export interface CrownNav {
  revealed: boolean
  reveal: () => void
}

/** For pages rendered inside <Layout>. */
export function useCrownNav() {
  return useOutletContext<CrownNav>()
}
