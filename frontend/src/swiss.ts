// Works out the Swiss stage from its results. Everyone plays every round,
// paired with a team on the same record, and the top teams after the last
// round go through to the knockout.

import type { Bracket, Match, Round } from './types'

export interface SwissRecord {
  wins: number
  losses: number
}

export interface SwissRow extends SwissRecord {
  teamId: string
}

export interface SwissGroup {
  /** in: through to the knockout. open: still being played. */
  kind: 'in' | 'tied' | 'out' | 'open'
  label: string
  rows: SwissRow[]
}

const teamIds = (match: Match) =>
  [match.sideA.teamId, match.sideB.teamId].filter((id): id is string => id !== null)

export const isDecided = (match: Match) =>
  match.state === 'complete' && match.winnerTeamId !== null

const sameRecord = (a: SwissRecord, b: SwissRecord) =>
  a.wins === b.wins && a.losses === b.losses

/** A team's record over the given rounds. */
export function swissRecord(rounds: Round[], teamId: string): SwissRecord {
  let wins = 0
  let losses = 0
  for (const match of rounds.flatMap((round) => round.matches)) {
    if (!isDecided(match) || !teamIds(match).includes(teamId)) continue
    if (match.winnerTeamId === teamId) wins += 1
    else losses += 1
  }
  return { wins, losses }
}

/**
 * Everyone in the Swiss stage, best record first. Two teams level on record are
 * split by the match between them, if they have played. Any other tie keeps the
 * order of the opening round: it is settled off the site.
 */
export function swissStandings(rounds: Round[]): SwissRow[] {
  const matches = rounds.flatMap((round) => round.matches)
  const rows = [...new Set(matches.flatMap(teamIds))].map((teamId) => ({
    teamId,
    ...swissRecord(rounds, teamId),
  }))
  rows.sort((a, b) => b.wins - a.wins || a.losses - b.losses)

  for (let i = 0; i + 1 < rows.length; i += 1) {
    const level = rows.filter((row) => sameRecord(row, rows[i]))
    if (level.length !== 2 || level[0] !== rows[i]) continue
    if (headToHead(matches, rows[i].teamId, rows[i + 1].teamId) === rows[i + 1].teamId) {
      ;[rows[i], rows[i + 1]] = [rows[i + 1], rows[i]]
      i += 1
    }
  }
  return rows
}

function headToHead(matches: Match[], a: string, b: string): string | null {
  const played = matches.find(
    (match) => isDecided(match) && teamIds(match).includes(a) && teamIds(match).includes(b),
  )
  return played?.winnerTeamId ?? null
}

/**
 * The standings split into who is through, who is out, and who is tied for the
 * last places. A tie at the cut stays a tie until the first knockout round is
 * filled in, so the page never claims an order that has not been decided.
 */
export function swissResult({ swiss, rounds }: Bracket): SwissGroup[] {
  const rows = swissStandings(swiss)
  if (rows.length === 0) return []

  const matches = swiss.flatMap((round) => round.matches)
  if (!matches.every(isDecided)) return [{ kind: 'open', label: 'So far', rows }]

  const knockout = rounds[0]?.matches ?? []
  const cut = knockout.length * 2
  const through = new Set(knockout.flatMap(teamIds))

  let start = cut
  let end = cut
  let inRows = rows.slice(0, cut)
  let outRows = rows.slice(cut)

  if (cut > 0 && through.size === cut) {
    inRows = rows.filter((row) => through.has(row.teamId))
    outRows = rows.filter((row) => !through.has(row.teamId))
  } else if (rows[cut - 1] && rows[cut] && sameRecord(rows[cut - 1], rows[cut])) {
    start = rows.findIndex((row) => sameRecord(row, rows[cut]))
    end = rows.findLastIndex((row) => sameRecord(row, rows[cut])) + 1
    const pairIsSettled =
      end - start === 2 && headToHead(matches, rows[start].teamId, rows[start + 1].teamId)
    if (pairIsSettled) start = end = cut
    inRows = rows.slice(0, start)
    outRows = rows.slice(end)
  }

  const places = cut - start
  const groups: SwissGroup[] = [
    { kind: 'in', label: 'Into the knockout', rows: inRows },
    {
      kind: 'tied',
      label: places === 1 ? 'Tied for the last place' : `Tied for the last ${places} places`,
      rows: rows.slice(start, end),
    },
    { kind: 'out', label: 'Out', rows: outRows },
  ]
  return groups.filter((group) => group.rows.length > 0)
}
