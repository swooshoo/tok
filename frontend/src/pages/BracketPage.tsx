import { useMemo, type CSSProperties } from 'react'

import { api } from '../api/client'
import { useResource } from '../api/useResource'
import { FlowLines, type FlowLink } from '../components/FlowLines'
import { Crown, CrownMark } from '../components/icons'
import { SwissBoard } from '../components/SwissBoard'
import { TeamCard } from '../components/TeamCard'
import { Empty, ErrorState, Loading } from '../components/States'
import { formatKickoff } from '../format'
import { isDecided } from '../swiss'
import {
  MATCH_STATE_LABELS,
  type Bracket,
  type Match,
  type MatchSide,
  type Team,
} from '../types'

// The bracket stores team ids, so it is only renderable alongside the roster
// list. One loader fetches both.
const loadBracketPage = (signal: AbortSignal) =>
  Promise.all([api.bracket(signal), api.teams(signal)])

type TeamLookup = Map<string, Team>

export function BracketPage() {
  const { data, error, loading, reload } = useResource(loadBracketPage)

  if (loading) return <Loading what="the bracket" />
  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data) return null

  const [bracket, teams] = data
  const teamsById: TeamLookup = new Map(teams.map((team) => [team.id, team]))

  return (
    <div className="shell">
      <header className="page__head">
        <h1 className="page__title page__title--lg">The Road to the Crown</h1>
      </header>

      {bracket.swiss.length === 0 && bracket.rounds.length === 0 ? (
        <Empty
          title="The bracket is not drawn yet"
          hint="Once the rounds are set up they will show up here."
        />
      ) : (
        <>
          {bracket.swiss.length > 0 && (
            <section className="section">
              <header className="section__head">
                <p className="eyebrow">Stage one</p>
                <h2 className="section__title">Swiss Stage</h2>
              </header>
              <SwissBoard bracket={bracket} teamsById={teamsById} />
            </section>
          )}

          {bracket.rounds.length > 0 && (
            <section className="section">
              <header className="section__head">
                <p className="eyebrow">Stage two</p>
                <h2 className="section__title">Knockout</h2>
              </header>
              <Knockout bracket={bracket} teamsById={teamsById} />
            </section>
          )}
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Knockout
// ---------------------------------------------------------------------------

function Knockout({ bracket, teamsById }: { bracket: Bracket; teamsById: TeamLookup }) {
  const champion = findChampion(bracket, teamsById)
  const links = useMemo(() => knockoutLinks(bracket), [bracket])

  return (
    <div className="bracket-scroll">
      <div className="bracket">
        <FlowLines links={links} />
        {bracket.rounds.map((round) => (
          <section className="round" key={round.id} aria-label={round.name}>
            <header className="round__head">
              <h3 className="round__name">{round.name}</h3>
              <span className="round__count">
                {round.matches.length} {round.matches.length === 1 ? 'match' : 'matches'}
              </span>
            </header>
            <div className="round__matches">
              {round.matches.map((match) => (
                <MatchCard key={match.id} match={match} teamsById={teamsById} />
              ))}
            </div>
          </section>
        ))}

        {/* Built like a round column, with a blank header the same height, so
            the slot centres on the same line as the final beside it. */}
        <div className="champion-col">
          <div className="round__head round__head--blank" aria-hidden>
            <h3 className="round__name">&nbsp;</h3>
            <span className="round__count">&nbsp;</span>
          </div>
          <div className="round__matches">
            {/* The line ends here, not on the slot, which animates in. */}
            <div data-flow="champion">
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
    </div>
  )
}

/** Each match leads to its side of the next round's, and the last to the crown. */
function knockoutLinks({ rounds }: Bracket): FlowLink[] {
  return rounds.flatMap((round, roundIndex) =>
    round.matches.map((match, index): FlowLink => {
      const next = rounds[roundIndex + 1]?.matches[Math.floor(index / 2)]
      return {
        from: match.id,
        to: next ? `${next.id}-${index % 2 === 0 ? 'a' : 'b'}` : 'champion',
        tone: isDecided(match) ? 'won' : 'open',
      }
    }),
  )
}

// ---------------------------------------------------------------------------
// Matches
// ---------------------------------------------------------------------------

function MatchCard({ match, teamsById }: { match: Match; teamsById: TeamLookup }) {
  const kickoff = formatKickoff(match.scheduledFor)
  const statePill =
    match.state === 'live'
      ? 'pill pill--live'
      : match.state === 'complete'
        ? 'pill pill--done'
        : 'pill'

  return (
    <article className={`match match--${match.state}`} data-flow={match.id}>
      <header className="match__head">
        <span>
          {match.id.toUpperCase()} · Bo{match.bestOf}
        </span>
        <span className={statePill}>
          {match.state === 'live' && <span className="pill__dot" />}
          {MATCH_STATE_LABELS[match.state]}
        </span>
      </header>

      <SideRow side={match.sideA} match={match} teamsById={teamsById} flow={`${match.id}-a`} />
      <SideRow side={match.sideB} match={match} teamsById={teamsById} flow={`${match.id}-b`} />

      {kickoff && <footer className="match__foot">{kickoff}</footer>}
    </article>
  )
}

function SideRow({
  side,
  match,
  teamsById,
  flow,
}: {
  side: MatchSide
  match: Match
  teamsById: TeamLookup
  flow: string
}) {
  const team = side.teamId ? teamsById.get(side.teamId) : undefined
  const decided = isDecided(match)
  const isWinner = decided && side.teamId === match.winnerTeamId
  const isLoser = decided && side.teamId !== match.winnerTeamId

  const classes = ['match__side']
  if (isWinner) classes.push('match__side--winner')
  if (isLoser) classes.push('match__side--loser')

  return (
    <div
      className={classes.join(' ')}
      data-flow={flow}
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
 * in the Swiss stage and the knockout — instead of the record stored on the team.
 */
function withBracketRecord(team: Team, bracket: Bracket): Team {
  let wins = 0
  let losses = 0
  const matches = [...bracket.swiss, ...bracket.rounds].flatMap((stage) => stage.matches)
  for (const match of matches) {
    if (!isDecided(match)) continue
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
