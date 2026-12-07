import type { CSSProperties } from 'react'

import { sortByRole, type Team } from '../types'
import { CrownMark } from './icons'
import { RoleIcon } from './RoleIcon'

/**
 * A team's card: crest, name, motto, record and roster. The Rosters page shows
 * it full size; the bracket's champion slot uses the compact version.
 */
export function TeamCard({ team, compact = false }: { team: Team; compact?: boolean }) {
  const Heading = compact ? 'h3' : 'h2'

  return (
    <article
      className={`team${compact ? ' team--compact' : ''}`}
      style={{ '--team-color': team.color } as CSSProperties}
    >
      <header className="team__head">
        <div className="team__crest" aria-hidden>
          {team.tag}
        </div>
        <div className="team__id">
          <Heading className="team__name">{team.name}</Heading>
          {team.motto && <p className="team__motto">{team.motto}</p>}
        </div>
        <div className="team__record">
          <div className="team__record-value">
            <span className="sr-only">Wins and losses: </span>
            {team.wins}
            <span className="team__record-dash">–</span>
            {team.losses}
          </div>
        </div>
      </header>

      <ul className="roster">
        {sortByRole(team.players).map((player) => (
          <li key={player.id}>
            <RoleIcon role={player.role} size={compact ? 18 : 24} />
            <span className="roster__player">
              <span className="roster__name">
                {player.displayName}
                {player.isCaptain && (
                  <>
                    <CrownMark size={compact ? 10 : 12} className="crown-tag" />
                    <span className="sr-only">(captain)</span>
                  </>
                )}
              </span>
              <span className="roster__summoner">{player.summonerName}</span>
            </span>
            <span className="roster__rank">{player.rank}</span>
          </li>
        ))}
      </ul>
    </article>
  )
}
