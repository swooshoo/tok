import { api } from '../api/client'
import { useResource } from '../api/useResource'
import { Empty, ErrorState, Loading } from '../components/States'
import { TeamCard } from '../components/TeamCard'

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
