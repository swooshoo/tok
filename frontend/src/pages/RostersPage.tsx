import { useState, type ReactNode } from 'react'

import { api } from '../api/client'
import { useResource } from '../api/useResource'
import { DraftPlayerCard } from '../components/DraftPlayerCard'
import { Empty, ErrorState, Loading } from '../components/States'
import { TeamCard } from '../components/TeamCard'
import { PLAYER_SORTS, PLAYERS } from '../players'
import type { DraftPlayer } from '../types'

const MAIN_PLAYERS = PLAYERS.filter((player) => !player.isReserve)
const RESERVES = PLAYERS.filter((player) => player.isReserve)

const loadTeams = (signal: AbortSignal) => api.teams(signal)

export function RostersPage() {
  const { data, error, loading, reload } = useResource(loadTeams)
  const [sortIndex, setSortIndex] = useState(0)
  const sort = PLAYER_SORTS[sortIndex]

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
      <PlayerGrid title="Players" players={MAIN_PLAYERS.toSorted(sort.compare)}>
        <button
          type="button"
          className="btn sort-btn"
          onClick={() => setSortIndex((sortIndex + 1) % PLAYER_SORTS.length)}
        >
          <SortIcon />
          <span className="sr-only">Sort by: </span>
          {sort.label}
        </button>
      </PlayerGrid>
      <PlayerGrid title="Reserves" players={RESERVES.toSorted(sort.compare)} />
    </div>
  )
}

/** `children` sits at the right of the header. */
function PlayerGrid({
  title,
  players,
  children,
}: {
  title: string
  players: DraftPlayer[]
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
        {players.map((player) => (
          <DraftPlayerCard key={player.id} player={player} />
        ))}
      </div>
    </section>
  )
}

function SortIcon() {
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
      <path d="M4 12V2M1.5 4.5 4 2l2.5 2.5M10 2v10M7.5 9.5 10 12l2.5-2.5" />
    </svg>
  )
}
