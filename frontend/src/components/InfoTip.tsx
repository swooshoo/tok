import { useId, useState, type ReactNode } from 'react'

/**
 * A round "i" button that shows a note while it is hovered or focused. Clicking
 * or tapping keeps the note open, which is the only way to see it by touch.
 */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()

  return (
    <span className={`info${open ? ' is-open' : ''}`}>
      <button
        type="button"
        className="info__button"
        aria-label={label}
        aria-describedby={id}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => event.key === 'Escape' && setOpen(false)}
      >
        <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden>
          <circle cx={8} cy={8} r={7} fill="none" stroke="currentColor" strokeWidth={1.4} />
          <circle cx={8} cy={4.9} r={1} fill="currentColor" />
          <path d="M8 7.4v4" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" />
        </svg>
      </button>
      <span className="info__note" role="tooltip" id={id}>
        {children}
      </span>
    </span>
  )
}
