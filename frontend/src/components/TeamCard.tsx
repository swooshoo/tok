import type { CSSProperties } from 'react'

import { laneGlow } from '../lanes'
import { PLAYERS, opggUrl } from '../players'
import { ROLE_ORDER, type DraftPlayer, type Player, type Team } from '../types'
import { LanePlayerInfo } from './LanePlayer'
import { RoleIcon } from './RoleIcon'

/** Sign-ups by Riot ID, for each rostered player's roles. */
const SIGN_UPS = new Map(PLAYERS.map((player) => [player.summonerName.toLowerCase(), player]))

/** A rostered player as the draft's team rows show them: their sign-up, or
 *  what the team file has if they are not in players.csv. */
function signUp(player: Player): DraftPlayer {
  return (
    SIGN_UPS.get(player.summonerName.toLowerCase()) ?? {
      id: player.id,
      name: player.displayName,
      summonerName: player.summonerName,
      peakRank: player.rank,
      mainRole: null,
      secondaryRole: null,
      isReserve: false,
    }
  )
}

function profile(player: DraftPlayer) {
  const [name, tag] = player.summonerName.split('#')
  return opggUrl(name, tag)
}

/**
 * A team's card, laid out like the draft page's team boards: the tag, name
 * and record in the banner, then a row per lane with the player's Riot ID, main
 * and secondary roles and rank emblem. The whole row links to their OP.GG. The Rosters page shows it
 * full size; the bracket's champion slot uses the compact version.
 */
export function TeamCard({ team, compact = false }: { team: Team; compact?: boolean }) {
  const Heading = compact ? 'h3' : 'h2'

  return (
    <article
      className={`team draft-team${compact ? ' team--compact' : ''}`}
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

      <ul className="roster draft-team__lanes">
        {ROLE_ORDER.map((lane) => {
          const member = team.players.find((player) => player.role === lane)
          const player = member && signUp(member)
          return (
            <li key={lane} className={player ? 'draft-team__filled' : 'is-open'} style={player && laneGlow(player)}>
              {member && player ? (
                <a className="team-row__link" href={profile(player)} target="_blank" rel="noreferrer">
                  <RoleIcon role={lane} size={20} />
                  <span className="draft-team__who">
                    <LanePlayerInfo player={player} lane={lane} captain={member.isCaptain} linked />
                  </span>
                  <span className="sr-only">(OP.GG profile, opens in a new tab)</span>
                </a>
              ) : (
                <>
                  <RoleIcon role={lane} size={20} />
                  <span className="draft-team__who">
                    <span className="roster__player">
                      <span className="roster__name">Open</span>
                    </span>
                  </span>
                </>
              )}
            </li>
          )
        })}
      </ul>
    </article>
  )
}
