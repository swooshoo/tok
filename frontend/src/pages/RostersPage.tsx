import type { CSSProperties } from 'react'

import { api } from '../api/client'
import { useResource } from '../api/useResource'
import { CrownMark } from '../components/icons'
import { RoleIcon } from '../components/RoleIcon'
import { Empty, ErrorState, Loading } from '../components/States'
import { sortByRole, type Team } from '../types'

const loadTeams = (signal: AbortSignal) => api.teams(signal)

export function RostersPage() {
  const { data, error, loading, reload } = useResource(loadTeams)

  if (loading) return <Loading what="the rosters" />
  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data) return null

  const playerCount = data.reduce((total, team) => total + team.players.length, 0)

  return (
    <div className="shell">
      <header className="page__head">
        <div>
          <p className="eyebrow">Rosters</p>
          <h1 className="page__title">The Houses</h1>
          <p className="page__sub">
            Every team, every lane, and who is holding the captain's armband. Rosters lock
            48 hours before each team's first match.
          </p>
        </div>
        <div className="hero__meta">
          <span className="pill pill--accent">{data.length} teams</span>
          <span className="pill">{playerCount} players</span>
        </div>
      </header>

      {data.length === 0 ? (
        <Empty
          title="No teams yet"
          hint="Teams will appear here as soon as they are added in the admin page."
        />
      ) : (
        <div className="rosters">
          {data.map((team) => (
            <TeamCard key={team.id} team={team} />
          ))}
        </div>
      )}
    </div>
  )
}

function TeamCard({ team }: { team: Team }) {
  return (
    <article className="team" style={{ '--team-color': team.color } as CSSProperties}>
      <header className="team__head">
        <div className="team__crest" aria-hidden>
          {team.tag}
        </div>
        <div className="team__id">
          <h2 className="team__name">{team.name}</h2>
          {team.motto && <p className="team__motto">{team.motto}</p>}
        </div>
        <div className="team__record">
          <div className="team__record-value">
            {team.wins}–{team.losses}
          </div>
          <div className="team__record-label">W–L</div>
        </div>
      </header>

      <ul className="roster">
        {sortByRole(team.players).map((player) => (
          <li key={player.id}>
            <RoleIcon role={player.role} />
            <span className="roster__player">
              <span className="roster__name">
                {player.displayName}
                {player.isCaptain && (
                  <>
                    <CrownMark size={12} className="crown-tag" />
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
