// Mirrors the serde models in backend/src/models.rs. The backend serialises
// with `rename_all = "camelCase"`, so these names match the wire format
// exactly. If you change a struct there, change it here too.

export type TournamentStatus = 'upcoming' | 'live' | 'complete'

export interface ExternalLink {
  label: string
  url: string
  description: string
}

export interface Tournament {
  name: string
  tagline: string
  season: string
  status: TournamentStatus
  startDate: string
  location: string
  format: string
  prize: string
  about: string[]
  rules: string[]
  links: ExternalLink[]
}

/** The five lanes. Every team fills exactly these, one player each. */
export type Role = 'top' | 'jungle' | 'mid' | 'bot' | 'support'

export interface Player {
  id: string
  displayName: string
  summonerName: string
  role: Role
  rank: string
  isCaptain: boolean
}

export interface Team {
  id: string
  name: string
  tag: string
  color: string
  motto: string
  wins: number
  losses: number
  players: Player[]
}

/** A preferred lane in the draft pool, where a player may take any of them. */
export type DraftRole = Role | 'fill'

/** Someone in the draft pool, not on a team yet. Read from players.csv. */
export interface DraftPlayer {
  id: string
  /** Their own name, however much of it they gave. */
  name: string
  summonerName: string
  /** As written on the sign-up, e.g. "Diamond II" or "Master". */
  peakRank: string
  mainRole: DraftRole | null
  secondaryRole: DraftRole | null
  /** Only plays if someone drops out. */
  isReserve: boolean
}

export type MatchState = 'pending' | 'scheduled' | 'live' | 'complete'

export interface MatchSide {
  teamId: string | null
  placeholder: string | null
  score: number
}

export interface Match {
  id: string
  bestOf: number
  scheduledFor: string | null
  state: MatchState
  sideA: MatchSide
  sideB: MatchSide
  winnerTeamId: string | null
}

export interface Round {
  id: string
  name: string
  matches: Match[]
}

/** A pool of teams that all play each other once. */
export interface Group {
  id: string
  name: string
  color: string
  matches: Match[]
}

export interface Bracket {
  format: string
  groups: Group[]
  rounds: Round[]
  notes: string[]
}

// --- display helpers -------------------------------------------------------

/** Lane order used everywhere a roster is listed. */
export const ROLE_ORDER: Role[] = ['top', 'jungle', 'mid', 'bot', 'support']

export const ROLE_LABELS: Record<Role, string> = {
  top: 'Top',
  jungle: 'Jungle',
  mid: 'Mid',
  bot: 'Bot',
  support: 'Support',
}

export const DRAFT_ROLE_LABELS: Record<DraftRole, string> = { ...ROLE_LABELS, fill: 'Fill' }

/** Lanes in order, then anyone happy with any of them. */
export const DRAFT_ROLE_ORDER: DraftRole[] = [...ROLE_ORDER, 'fill']

/** Each rank's colour, matched to its emblem in public/icons/ranks. Lowest first. */
export const RANK_COLORS: Record<string, string> = {
  iron: '#7d655f',
  bronze: '#b5694f',
  silver: '#8fa3c4',
  gold: '#d0a055',
  platinum: '#2a9bb8',
  emerald: '#2fbf71',
  diamond: '#5a7dea',
  master: '#b14fe0',
  grandmaster: '#e0492f',
  challenger: '#49b6f2',
}

/** The tier in a rank as written: "Diamond II" is "diamond". */
export function rankTier(rank: string): string | null {
  const tier = rank.trim().toLowerCase().split(/\s+/)[0]
  return tier in RANK_COLORS ? tier : null
}

export function sortByRole(players: Player[]): Player[] {
  return [...players].sort(
    (a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role),
  )
}

export const MATCH_STATES: MatchState[] = ['pending', 'scheduled', 'live', 'complete']

export const MATCH_STATE_LABELS: Record<MatchState, string> = {
  pending: 'TBD',
  scheduled: 'Scheduled',
  live: 'Live',
  // Not 'Final', which reads as the bracket's final match.
  complete: 'Complete',
}

// --- group standings -------------------------------------------------------

export interface Standing {
  teamId: string
  played: number
  wins: number
  losses: number
}

/**
 * Derives a group table from its completed matches, so standings can never
 * drift from the results the admin actually recorded.
 *
 * Sorted by wins, then fewest losses. A three-way tie stays in the group's
 * listed team order — the tie-break is decided off the table (see the bracket
 * notes) rather than guessed at here.
 */
export function groupStandings(group: Group): Standing[] {
  // Membership comes from the fixtures: anyone assigned to a match in this
  // group is in this group. One source of truth, so the table cannot drift.
  const table = new Map<string, Standing>()
  const order = new Map<string, number>()

  for (const match of group.matches) {
    for (const side of [match.sideA, match.sideB]) {
      if (!side.teamId) continue
      if (!table.has(side.teamId)) {
        table.set(side.teamId, { teamId: side.teamId, played: 0, wins: 0, losses: 0 })
        order.set(side.teamId, order.size)
      }
    }
  }

  for (const match of group.matches) {
    if (match.state !== 'complete' || !match.winnerTeamId) continue
    for (const side of [match.sideA, match.sideB]) {
      if (!side.teamId) continue
      const row = table.get(side.teamId)
      if (!row) continue
      row.played += 1
      if (side.teamId === match.winnerTeamId) row.wins += 1
      else row.losses += 1
    }
  }

  return [...table.values()].sort(
    (a, b) =>
      b.wins - a.wins ||
      a.losses - b.losses ||
      (order.get(a.teamId) ?? 0) - (order.get(b.teamId) ?? 0),
  )
}

/**
 * True when the teams either side of the qualifying cut have identical
 * records, so the table alone cannot say who goes through.
 *
 * With three teams playing each other once, everyone finishing 1-1 is a real
 * possibility — the tournament rules break that with Nexus time-to-kill, which
 * is not something this site tracks. In that case we must not imply an order
 * we have not actually earned.
 */
export function cutIsTied(standings: Standing[], cut = 2): boolean {
  const last = standings[cut - 1]
  const next = standings[cut]
  if (!last || !next) return false
  return last.wins === next.wins && last.losses === next.losses
}
