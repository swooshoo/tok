import { useId, useState, type ReactNode } from 'react'

/**
 * A round "i" (or "?") button that shows a note while it is hovered or
 * focused. Clicking or tapping keeps the note open, which is the only way to
 * see it by touch. The note opens above the button, or below it with
 * `placement="down"`.
 */
export function InfoTip({
  label,
  children,
  icon = 'info',
  placement = 'up',
}: {
  label: string
  children: ReactNode
  icon?: 'info' | 'question'
  placement?: 'up' | 'down'
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const classes = ['info', placement === 'down' && 'info--down', open && 'is-open']

  return (
    <span className={classes.filter(Boolean).join(' ')}>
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
        {icon === 'question' ? (
          <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden>
            <circle cx={8} cy={8} r={7} fill="none" stroke="currentColor" strokeWidth={1.4} />
            <path
              d="M6.1 6.2a1.95 1.95 0 0 1 3.8.5c0 1.3-1.9 1.6-1.9 2.9"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
              strokeLinecap="round"
            />
            <circle cx={8} cy={11.7} r={0.95} fill="currentColor" />
          </svg>
        ) : (
          <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden>
            <circle cx={8} cy={8} r={7} fill="none" stroke="currentColor" strokeWidth={1.4} />
            <circle cx={8} cy={4.9} r={1} fill="currentColor" />
            <path d="M8 7.4v4" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" />
          </svg>
        )}
      </button>
      <span className="info__note" role="tooltip" id={id}>
        {children}
      </span>
    </span>
  )
}
