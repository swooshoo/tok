import { useState, type ReactNode } from 'react'

import { api } from '../api/client'
import { useResource } from '../api/useResource'
import { DraftPlayerCard } from '../components/DraftPlayerCard'
import { LaneFilter } from '../components/LaneFilter'
import { Empty, ErrorState, Loading } from '../components/States'
import { SortSwitch } from '../components/SortSwitch'
import { TeamCard } from '../components/TeamCard'
import { byLaneMatch, useLanes } from '../lanes'
import { PLAYER_SORTS, PLAYERS, type PlayerSort } from '../players'
import type { DraftPlayer, Role } from '../types'

const MAIN_PLAYERS = PLAYERS.filter((player) => !player.isReserve)
const RESERVES = PLAYERS.filter((player) => player.isReserve)

const loadTeams = (signal: AbortSignal) => api.teams(signal)

export function RostersPage() {
  const { data, error, loading, reload } = useResource(loadTeams)
  const [sortBy, setSortBy] = useState<PlayerSort>('name')
  const sort = PLAYER_SORTS[sortBy]
  // One lane filter for both lists, as in the draft pool: players who fit the
  // lanes that are on come first, the rest are dimmed.
  const [lanes, toggleLane] = useLanes()

  if (loading) return <Loading what="the rosters" />
  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data) return null

  return (
    <div className="shell">
      <header className="page__head">
        <h1 className="page__title">Teams</h1>
      </header>

      {data.length === 0 ? (
        <Empty
          title="No teams yet"
          hint="Teams will appear here as soon as they are added in the admin page."
        />
      ) : (
        <div className="rosters rosters--teams">
          {data.map((team) => (
            <TeamCard key={team.id} team={team} />
          ))}
        </div>
      )}

      {/* Everyone who signed up. Until the draft is held, nobody is on a team. */}
      <PlayerGrid title="Players" players={MAIN_PLAYERS.toSorted(sort.compare)} lanes={lanes}>
        <div className="pool__tools">
          <LaneFilter lanes={lanes} onToggle={toggleLane} />
          <SortSwitch value={sortBy} onChange={setSortBy} />
        </div>
      </PlayerGrid>
      <PlayerGrid title="Reserves" players={RESERVES.toSorted(sort.compare)} lanes={lanes} />
    </div>
  )
}

/** `children` sits at the right of the header. */
function PlayerGrid({
  title,
  players,
  lanes,
  children,
}: {
  title: string
  players: DraftPlayer[]
  lanes: ReadonlySet<Role>
  children?: ReactNode
}) {
  if (players.length === 0) return null

  return (
    <section className="signups">
      <header className="page__head">
        <h2 className="page__title">{title}</h2>
        {children}
      </header>
      <div className="rosters">
        {byLaneMatch(players, lanes).map(({ player, match }) => (
          <DraftPlayerCard key={player.id} player={player} match={match} />
        ))}
      </div>
    </section>
  )
}
