import { useMemo, useState, type CSSProperties } from 'react'

import { isDecided, swissRecord, swissResult, type SwissRecord } from '../swiss'
import type { Bracket, Match, MatchSide, Round, Team } from '../types'
import { formatKickoff } from '../format'
import { FlowLines, type FlowLink } from './FlowLines'
import { InfoTip } from './InfoTip'

const show = ({ wins, losses }: SwissRecord) => `${wins}–${losses}`

/**
 * The Swiss stage as a flow chart: a column per round and one for the result,
 * with a line following each team from one to the next. Pointing at a team
 * picks out its route, and clicking keeps it picked out.
 */
export function SwissBoard({
  bracket,
  teamsById,
}: {
  bracket: Bracket
  teamsById: Map<string, Team>
}) {
  const [picked, setPicked] = useState<string | null>(null)
  const [pointed, setPointed] = useState<string | null>(null)
  const active = pointed ?? picked

  const links = useMemo(() => findLinks(bracket.swiss), [bracket])
  const result = swissResult(bracket)
  const cut = (bracket.rounds[0]?.matches.length ?? 0) * 2
  // Before any team is placed, the result still shows its slots: the top
  // `cut` through, the rest out.
  const slots = (bracket.swiss[0]?.matches.length ?? 0) * 2
  const blank = result.length === 0 && slots > 0

  const tieBreaks = bracket.notes.length > 0 && (
    <InfoTip label="Tie-break rules">
      <strong className="info__title">Swiss stage tie-breaks</strong>
      {bracket.notes.map((note) => (
        <span key={note}>{note}</span>
      ))}
    </InfoTip>
  )

  const team = (teamId: string) => ({
    team: teamsById.get(teamId),
    active: active === teamId,
    pressed: picked === teamId,
    onPick: () => setPicked(picked === teamId ? null : teamId),
    onPoint: (on: boolean) => setPointed(on ? teamId : null),
  })

  return (
    <div
      className="swiss"
      style={
        {
          '--columns': bracket.swiss.length + 1,
          '--team-color': active ? teamsById.get(active)?.color : undefined,
        } as CSSProperties
      }
    >
      <FlowLines links={links} activeTeam={active} />

      {bracket.swiss.map((round, index) => (
        <section className="swiss__col" key={round.id} aria-label={round.name}>
          <header className="round__head">
            <h3 className="round__name">{round.name}</h3>
            <span className="round__count">Bo{round.matches[0]?.bestOf ?? 1}</span>
          </header>
          {round.matches.map((match) => (
            <div className="swiss__match" key={match.id}>
              <MatchLabel match={match} />
              <div className={`swiss__card swiss__card--${match.state}`}>
                {[match.sideA, match.sideB].map((side, sideIndex) =>
                  side.teamId ? (
                    <TeamRow
                      key={side.teamId}
                      {...team(side.teamId)}
                      flow={`r${index}-${side.teamId}`}
                      outcome={outcome(match, side)}
                      record={
                        isDecided(match)
                          ? show(swissRecord(bracket.swiss.slice(0, index + 1), side.teamId))
                          : ''
                      }
                    />
                  ) : (
                    <TbdRow key={`tbd-${sideIndex}`} label={side.placeholder} />
                  ),
                )}
              </div>
            </div>
          ))}
        </section>
      ))}

      <section className="swiss__col" aria-label="Swiss stage result">
        <header className="round__head">
          <h3 className="round__name">Result</h3>
          <span className="round__count">Top {cut}</span>
        </header>
        {blank &&
          [cut, slots - cut].map((count, index) =>
            count > 0 ? (
              <div className="swiss__match" key={index}>
                {index > 0 && (
                  <div className="swiss__label">
                    Out
                    {tieBreaks}
                  </div>
                )}
                <div className="swiss__card swiss__card--pending">
                  {Array.from({ length: count }, (_, row) => (
                    <TbdRow key={row} />
                  ))}
                </div>
              </div>
            ) : null,
          )}
        {result.map((group, index) => (
          <div className="swiss__match" key={group.kind}>
            {/* The first group needs none, and without it lines up with the matches. */}
            {index > 0 && (
              <div className="swiss__label">
                {group.label}
                {index === result.length - 1 && tieBreaks}
              </div>
            )}
            <div className={`swiss__card swiss__card--${group.kind}`}>
              {group.rows.map((row) => (
                <TeamRow
                  key={row.teamId}
                  {...team(row.teamId)}
                  flow={`r${bracket.swiss.length}-${row.teamId}`}
                  outcome={group.kind === 'in' ? 'won' : group.kind === 'out' ? 'lost' : null}
                  record={show(row)}
                />
              ))}
            </div>
          </div>
        ))}
        {/* Until the stage is over there is only one group, with no label. */}
        {result.length === 1 && tieBreaks && (
          <div className="swiss__label swiss__label--foot">Tie-breaks{tieBreaks}</div>
        )}
      </section>
    </div>
  )
}

/** A slot no team is in yet. */
function TbdRow({ label }: { label?: string | null }) {
  return (
    <div className="swiss__row swiss__row--tbd">
      <span className="match__tag match__tag--empty" aria-hidden>
        —
      </span>
      <span className="swiss__name">{label ?? 'TBD'}</span>
    </div>
  )
}

/** Says when an unplayed match is live or scheduled. Otherwise there is none. */
function MatchLabel({ match }: { match: Match }) {
  if (match.state === 'live') {
    return <div className="swiss__label swiss__label--live">Live</div>
  }
  const kickoff = isDecided(match) ? null : formatKickoff(match.scheduledFor)
  return kickoff && <div className="swiss__label">{kickoff}</div>
}

function TeamRow({
  team,
  flow,
  record,
  outcome,
  active,
  pressed,
  onPick,
  onPoint,
}: {
  team: Team | undefined
  flow: string
  record: string
  outcome: 'won' | 'lost' | null
  active: boolean
  pressed: boolean
  onPick: () => void
  onPoint: (on: boolean) => void
}) {
  const classes = ['swiss__row']
  if (outcome) classes.push(`swiss__row--${outcome}`)
  if (active) classes.push('is-active')

  return (
    <button
      type="button"
      className={classes.join(' ')}
      style={{ '--team-color': team?.color } as CSSProperties}
      data-flow={flow}
      title={team?.name}
      aria-pressed={pressed}
      onClick={onPick}
      onPointerEnter={(event) => event.pointerType === 'mouse' && onPoint(true)}
      onPointerLeave={() => onPoint(false)}
    >
      <span className="match__tag" aria-hidden>
        {team?.tag ?? '—'}
      </span>
      <span className="swiss__name">{team?.name ?? 'Unknown team'}</span>
      <span className="swiss__record">{record}</span>
    </button>
  )
}

function outcome(match: Match, side: MatchSide) {
  if (!isDecided(match)) return null
  return side.teamId === match.winnerTeamId ? 'won' : 'lost'
}

/** A line from every team's finished match to its next one, or to the result. */
function findLinks(rounds: Round[]): FlowLink[] {
  return rounds.flatMap((round, index) =>
    round.matches.filter(isDecided).flatMap((match) =>
      [match.sideA, match.sideB].flatMap((side) =>
        side.teamId
          ? [
              {
                from: `r${index}-${side.teamId}`,
                to: `r${index + 1}-${side.teamId}`,
                tone: side.teamId === match.winnerTeamId ? ('won' as const) : ('lost' as const),
                teamId: side.teamId,
              },
            ]
          : [],
      ),
    ),
  )
}
