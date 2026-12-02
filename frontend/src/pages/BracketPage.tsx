import type { CSSProperties } from 'react'

import { api } from '../api/client'
import { useResource } from '../api/useResource'
import { Crown, CrownMark } from '../components/icons'
import { TeamCard } from '../components/TeamCard'
import { Empty, ErrorState, Loading } from '../components/States'
import {
  MATCH_STATE_LABELS,
  cutIsTied,
  groupStandings,
  type Bracket,
  type Group,
  type Match,
  type MatchSide,
  type Team,
} from '../types'

// The bracket stores team ids, so it is only renderable alongside the roster
// list. One loader fetches both.
const loadBracketPage = (signal: AbortSignal) =>
  Promise.all([api.bracket(signal), api.teams(signal)])

type TeamLookup = Map<string, Team>

function formatKickoff(iso: string | null): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function BracketPage() {
  const { data, error, loading, reload } = useResource(loadBracketPage)

  if (loading) return <Loading what="the bracket" />
  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data) return null

  const [bracket, teams] = data
  const teamsById: TeamLookup = new Map(teams.map((team) => [team.id, team]))
  const champion = findChampion(bracket, teamsById)

  return (
    <div className="shell">
      <header className="page__head">
        <h1 className="page__title page__title--lg">The Road to the Crown</h1>
      </header>

      {bracket.groups.length === 0 && bracket.rounds.length === 0 ? (
        <Empty
          title="The bracket is not drawn yet"
          hint="Once groups are set up in the admin page they will show up here."
        />
      ) : (
        <>
          {bracket.groups.length > 0 && (
            <section className="section">
              <header className="section__head">
                <p className="eyebrow">Stage one</p>
                <h2 className="section__title">Group Stage</h2>
              </header>
              <div className="groups">
                {bracket.groups.map((group) => (
                  <GroupCard key={group.id} group={group} teamsById={teamsById} />
                ))}
              </div>
            </section>
          )}

          {bracket.rounds.length > 0 && (
            <section className="section">
              <header className="section__head">
                <p className="eyebrow">Stage two</p>
                <h2 className="section__title">Knockout</h2>
              </header>
              <div className="bracket-scroll">
                <div className="bracket">
                  {bracket.rounds.map((round) => (
                    <section className="round" key={round.id} aria-label={round.name}>
                      <header className="round__head">
                        <h3 className="round__name">{round.name}</h3>
                        <span className="round__count">
                          {round.matches.length}{' '}
                          {round.matches.length === 1 ? 'match' : 'matches'}
                        </span>
                      </header>
                      <div className="round__matches">
                        {round.matches.map((match) => (
                          <MatchCard key={match.id} match={match} teamsById={teamsById} />
                        ))}
                      </div>
                    </section>
                  ))}

                  {/* Built like a round column, with a blank header the same
                      height, so the slot centres on the same line as the
                      final beside it. */}
                  <div className="champion-col">
                    <div className="round__head round__head--blank" aria-hidden>
                      <h3 className="round__name">&nbsp;</h3>
                      <span className="round__count">&nbsp;</span>
                    </div>
                    <div className="round__matches">
                      {champion ? (
                        // Crowned: the slot fills with the winner's own card.
                        <div className="crown-slot is-crowned">
                          <div className="crown-slot__banner">
                            <CrownMark size={18} />
                            Champion
                          </div>
                          <TeamCard team={withBracketRecord(champion, bracket)} compact />
                        </div>
                      ) : (
                        <div className="crown-slot">
                          <Crown size={30} className="crown-slot__crown" />
                          <span className="crown-slot__label">Champion</span>
                          <span className="crown-slot__value">To be crowned</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {bracket.notes.length > 0 && (
            <section className="section">
              <header className="section__head">
                <p className="eyebrow">If it is close</p>
                <h2 className="section__title">Tie-breaks</h2>
              </header>
              <ul className="notes">
                {bracket.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Group stage
// ---------------------------------------------------------------------------

function GroupCard({ group, teamsById }: { group: Group; teamsById: TeamLookup }) {
  const standings = groupStandings(group)
  const allPlayed =
    group.matches.length > 0 && group.matches.every((m) => m.state === 'complete')
  // If the 2nd and 3rd placed teams are level on record, the table cannot say
  // who goes through - that is settled by Nexus time-to-kill off-site.
  const undecided = allPlayed && cutIsTied(standings)

  return (
    <article className="group" style={{ '--group-color': group.color } as CSSProperties}>
      <header className="group__head">
        <h3 className="group__name">{group.name}</h3>
        <span className="group__format">Round robin · Bo1</span>
      </header>

      {undecided && (
        <p className="group__tie">
          Teams are level on record — the qualifying places are decided by Nexus
          time-to-kill, not by this table.
        </p>
      )}

      <table className="table">
        <thead>
          <tr>
            <th scope="col">Team</th>
            <th scope="col" className="table__num">
              P
            </th>
            <th scope="col" className="table__num">
              W
            </th>
            <th scope="col" className="table__num">
              L
            </th>
          </tr>
        </thead>
        <tbody>
          {standings.map((row, index) => {
            const team = teamsById.get(row.teamId)
            // Top two advance to that group's semifinal. Only flag it once
            // every game is in AND the cut is not a tie, so the highlight can
            // never claim an order the results did not actually settle.
            const qualifying = allPlayed && !undecided && index < 2
            return (
              <tr
                key={row.teamId}
                className={qualifying ? 'is-qualified' : undefined}
                style={team ? ({ '--team-color': team.color } as CSSProperties) : undefined}
              >
                <td>
                  <span className="table__team">
                    <span className="table__tag" aria-hidden>
                      {team?.tag ?? '—'}
                    </span>
                    {team?.name ?? 'Unknown team'}
                  </span>
                </td>
                <td className="table__num">{row.played}</td>
                <td className="table__num">{row.wins}</td>
                <td className="table__num">{row.losses}</td>
              </tr>
            )
          })}
        </tbody>
      </table>

      <div className="group__matches">
        {group.matches.map((match) => (
          <MatchCard key={match.id} match={match} teamsById={teamsById} compact />
        ))}
      </div>
    </article>
  )
}

// ---------------------------------------------------------------------------
// Matches
// ---------------------------------------------------------------------------

function MatchCard({
  match,
  teamsById,
  compact = false,
}: {
  match: Match
  teamsById: TeamLookup
  compact?: boolean
}) {
  const kickoff = formatKickoff(match.scheduledFor)
  const statePill =
    match.state === 'live'
      ? 'pill pill--live'
      : match.state === 'complete'
        ? 'pill pill--done'
        : 'pill'

  return (
    <article className={`match match--${match.state}${compact ? ' match--compact' : ''}`}>
      <header className="match__head">
        <span>
          {match.id.toUpperCase()} · Bo{match.bestOf}
        </span>
        <span className={statePill}>
          {match.state === 'live' && <span className="pill__dot" />}
          {MATCH_STATE_LABELS[match.state]}
        </span>
      </header>

      <SideRow side={match.sideA} match={match} teamsById={teamsById} />
      <SideRow side={match.sideB} match={match} teamsById={teamsById} />

      {kickoff && <footer className="match__foot">{kickoff}</footer>}
    </article>
  )
}

function SideRow({
  side,
  match,
  teamsById,
}: {
  side: MatchSide
  match: Match
  teamsById: TeamLookup
}) {
  const team = side.teamId ? teamsById.get(side.teamId) : undefined
  const decided = match.state === 'complete' && match.winnerTeamId !== null
  const isWinner = decided && side.teamId === match.winnerTeamId
  const isLoser = decided && side.teamId !== match.winnerTeamId

  const classes = ['match__side']
  if (isWinner) classes.push('match__side--winner')
  if (isLoser) classes.push('match__side--loser')

  return (
    <div
      className={classes.join(' ')}
      style={team ? ({ '--team-color': team.color } as CSSProperties) : undefined}
    >
      <span className={`match__tag${team ? '' : ' match__tag--empty'}`} aria-hidden>
        {team?.tag ?? '—'}
      </span>
      <span className={`match__team${team ? '' : ' match__team--tbd'}`}>
        {team?.name ?? side.placeholder ?? 'TBD'}
      </span>
      <span className={`match__score${isWinner ? ' match__score--winner' : ''}`}>
        {match.state === 'pending' ? '–' : side.score}
      </span>
      {isWinner && <span className="sr-only">(winner)</span>}
    </div>
  )
}

/**
 * The team with its record counted from this bracket — every completed match
 * in the groups and the knockout — instead of the record stored on the team.
 */
function withBracketRecord(team: Team, bracket: Bracket): Team {
  let wins = 0
  let losses = 0
  const matches = [...bracket.groups, ...bracket.rounds].flatMap((stage) => stage.matches)
  for (const match of matches) {
    if (match.state !== 'complete' || !match.winnerTeamId) continue
    const played = match.sideA.teamId === team.id || match.sideB.teamId === team.id
    if (!played) continue
    if (match.winnerTeamId === team.id) wins += 1
    else losses += 1
  }
  return { ...team, wins, losses }
}

/** The champion is the winner of the last match in the last round. */
function findChampion(bracket: Bracket, teamsById: TeamLookup): Team | undefined {
  const finalMatch = bracket.rounds.at(-1)?.matches.at(-1)
  if (!finalMatch?.winnerTeamId) return undefined
  return teamsById.get(finalMatch.winnerTeamId)
}
