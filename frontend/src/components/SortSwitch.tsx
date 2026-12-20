import { useState } from 'react'

import { PLAYER_SORTS, type PlayerSort } from '../players'

const SORTS = Object.keys(PLAYER_SORTS) as PlayerSort[]

/**
 * Rank or name: a two-way switch whose gold pill flows across to the chosen
 * side, stretching as it goes. Clicking anywhere on it flips it.
 */
export function SortSwitch({ value, onChange }: { value: PlayerSort; onChange: (sort: PlayerSort) => void }) {
  // The squash only plays once it has been flipped, not as the page loads.
  const [flipped, setFlipped] = useState(false)
  return (
    <div
      className={flipped ? 'sort-switch is-flipped' : 'sort-switch'}
      data-value={value}
      role="radiogroup"
      aria-label="Sort players by"
    >
      <span className="sort-switch__pill" aria-hidden="true" />
      {SORTS.map((sort) => (
        <button
          key={sort}
          type="button"
          role="radio"
          aria-checked={sort === value}
          className="sort-switch__option"
          onClick={() => {
            setFlipped(true)
            onChange(sort === value ? SORTS.find((other) => other !== sort)! : sort)
          }}
        >
          {PLAYER_SORTS[sort].label}
        </button>
      ))}
    </div>
  )
}
