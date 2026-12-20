import { ROLE_ORDER, type Role } from '../types'
import { RoleIcon } from './RoleIcon'

/** Five lane toggles. Players who fit the lanes that are on stay lit. */
export function LaneFilter({ lanes, onToggle }: { lanes: ReadonlySet<Role>; onToggle: (lane: Role) => void }) {
  return (
    <div className="lane-filter" role="group" aria-label="Show players for these lanes">
      {ROLE_ORDER.map((lane) => (
        <button
          key={lane}
          type="button"
          className="lane-filter__btn"
          aria-pressed={lanes.has(lane)}
          onClick={() => onToggle(lane)}
        >
          <RoleIcon role={lane} size={22} />
        </button>
      ))}
    </div>
  )
}
