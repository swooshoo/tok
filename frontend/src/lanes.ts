// The lane filter shared by the draft pool and the Rosters page.

import { useState, type CSSProperties } from 'react'

import { RANK_COLORS, ROLE_ORDER, rankTier, type DraftPlayer, type DraftRole, type Role } from './types'

/**
 * How well a player fits the lanes switched on in the lane filter: their main
 * role, only their secondary, or neither. Fill counts as every lane.
 */
export type LaneMatch = 'main' | 'secondary' | 'none'

const MATCH_ORDER: Record<LaneMatch, number> = { main: 0, secondary: 1, none: 2 }

export function laneMatch(player: DraftPlayer, lanes: ReadonlySet<Role>): LaneMatch {
  const on = (role: DraftRole | null) => role !== null && (role === 'fill' ? lanes.size > 0 : lanes.has(role))
  if (on(player.mainRole)) return 'main'
  if (on(player.secondaryRole)) return 'secondary'
  return 'none'
}

/**
 * Pairs each player with how they fit the lanes, mains first, then
 * secondaries, then the rest. The sort is stable, so each group keeps the
 * order the players came in.
 */
export function byLaneMatch(players: DraftPlayer[], lanes: ReadonlySet<Role>) {
  return players
    .map((player) => ({ player, match: laneMatch(player, lanes) }))
    .toSorted((a, b) => MATCH_ORDER[a.match] - MATCH_ORDER[b.match])
}

/**
 * Whether a player plays a lane: it is their main or secondary role, or
 * either role is Fill (or they gave none), which fits every lane. The same
 * rule as the server's `Player::lanes`.
 */
export function playsLane(player: DraftPlayer, lane: Role) {
  const { mainRole, secondaryRole } = player
  if (mainRole === null && secondaryRole === null) return true
  if (mainRole === 'fill' || secondaryRole === 'fill') return true
  return mainRole === lane || secondaryRole === lane
}

/** The class that dims a card for its lane match; none for a main. */
export const laneMatchClass = (match: LaneMatch | undefined) =>
  match === 'secondary' ? 'is-secondary-match' : match === 'none' ? 'is-filtered-out' : undefined

/** The lanes switched on, all of them to start with, and a way to flip one. */
export function useLanes() {
  const [lanes, setLanes] = useState<ReadonlySet<Role>>(() => new Set(ROLE_ORDER))
  const toggle = (lane: Role) =>
    setLanes((current) => {
      const next = new Set(current)
      if (next.has(lane)) next.delete(lane)
      else next.add(lane)
      return next
    })
  return [lanes, toggle] as const
}

/** A team row's faint glow in the colour of the player's rank. */
export function laneGlow(player: DraftPlayer) {
  const tier = rankTier(player.peakRank)
  return { '--rank-color': tier ? RANK_COLORS[tier] : 'transparent' } as CSSProperties
}
