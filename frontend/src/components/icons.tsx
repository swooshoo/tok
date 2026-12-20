// Inline SVG icons. Everything inherits `currentColor` so the theme controls
// colour, and all of them are decorative (aria-hidden) — the surrounding
// markup always carries the real label.

interface IconProps {
  size?: number
  className?: string
}

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none' as const,
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false as const,
})

export function Crown({ size = 28, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M3 17.5 4.6 7l4.7 3.6L12 4l2.7 6.6L19.4 7 21 17.5z" />
      <path d="M3.4 20h17.2" />
    </svg>
  )
}

/** Solid variant for the nav mark, where a 22px outline reads too thin. */
export function CrownMark({ size = 24, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden
      focusable={false}
      className={className}
    >
      <path d="M2.8 17.6 4.5 6.4l5 3.8L12 3.4l2.5 6.8 5-3.8 1.7 11.2z" />
      <rect x="3.1" y="19" width="17.8" height="2.4" rx="1" />
    </svg>
  )
}

export function ArrowRight({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  )
}

export function Shield({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M12 3l7.5 2.6v6.1c0 4.3-3 7.6-7.5 9.3-4.5-1.7-7.5-5-7.5-9.3V5.6z" />
    </svg>
  )
}

export function UserPlus({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M14.5 20v-1.6a3.4 3.4 0 0 0-3.4-3.4H6.4A3.4 3.4 0 0 0 3 18.4V20" />
      <circle cx="8.75" cy="7.6" r="3.6" />
      <path d="M18.5 7.5v5M21 10h-5" />
    </svg>
  )
}

/** A filled warning triangle with a cut-out "!": a player out of position. */
export function Danger({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden focusable={false} className={className}>
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M10.3 3.4a2 2 0 0 1 3.4 0l8.4 14.5a2 2 0 0 1-1.7 3H3.6a2 2 0 0 1-1.7-3zM12 8.2a1.3 1.3 0 0 0-1.3 1.4l.4 4.7a.9.9 0 0 0 1.8 0l.4-4.7A1.3 1.3 0 0 0 12 8.2zm0 8.1a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z"
      />
    </svg>
  )
}

/** A filled-in person: links to a player's profile. */
export function User({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} fill="currentColor" stroke="none" className={className}>
      <circle cx="12" cy="7.5" r="4.5" />
      <path d="M3.5 20.2c0-3.6 2.9-6.2 6.4-6.2h4.2c3.5 0 6.4 2.6 6.4 6.2 0 .7-.5 1.3-1.2 1.3H4.7c-.7 0-1.2-.6-1.2-1.3z" />
    </svg>
  )
}

export function Sitemap({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <rect x="3" y="4" width="6" height="4.2" rx="1" />
      <rect x="3" y="15.8" width="6" height="4.2" rx="1" />
      <rect x="15" y="9.9" width="6" height="4.2" rx="1" />
      <path d="M9 6.1h3v11.8H9M12 12h3" />
    </svg>
  )
}

export function Menu({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M3.5 6.5h17M3.5 12h17M3.5 17.5h17" />
    </svg>
  )
}

/** Lane markers for roster rows — simple geometry, legible at 13px. */
export function RoleGlyph({ role, size = 13 }: { role: string; size?: number }) {
  const props = {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none' as const,
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: false as const,
  }

  switch (role) {
    case 'top':
      // Top-left corner of the map.
      return (
        <svg {...props}>
          <path d="M2.5 13.5V2.5h11" />
          <path d="M5.5 5.5h5v5" />
        </svg>
      )
    case 'jungle':
      return (
        <svg {...props}>
          <path d="M8 14V7" />
          <path d="M8 7C8 4 5.5 2 3 2c0 3 2.2 5 5 5zM8 7c0-3 2.5-5 5-5 0 3-2.2 5-5 5z" />
        </svg>
      )
    case 'mid':
      // Diagonal, the way mid runs.
      return (
        <svg {...props}>
          <path d="M3 13 13 3" />
          <path d="M8.5 3H13v4.5" />
        </svg>
      )
    case 'bot':
      // Bottom-right corner.
      return (
        <svg {...props}>
          <path d="M13.5 2.5v11h-11" />
          <path d="M10.5 10.5h-5v-5" />
        </svg>
      )
    case 'support':
      return (
        <svg {...props}>
          <path d="M8 3.5v9M3.5 8h9" />
          <circle cx="8" cy="8" r="6" />
        </svg>
      )
    default:
      return (
        <svg {...props}>
          <circle cx="8" cy="8" r="5.5" strokeDasharray="2.5 2.5" />
        </svg>
      )
  }
}
