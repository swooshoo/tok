import { ApiError } from '../../api/client'
import type { Bracket, Team } from '../../types'

export interface Notice {
  message: string
  kind: 'ok' | 'error'
}

/** What every admin panel receives from the console shell. */
export interface AdminPanelProps {
  token: string
  teams: Team[]
  bracket: Bracket
  /** Refetch teams and bracket after a successful save. */
  reload: () => void
  notify: (message: string, kind?: Notice['kind']) => void
}

/** Pulls the server's message out of a failure, with a sane fallback. */
export function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof ApiError ? cause.message : fallback
}

/** A readable colour for team crests when the admin is picking one. */
export const DEFAULT_TEAM_COLOR = '#d9b45a'
