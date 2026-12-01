import { ROLE_LABELS, type Role } from '../types'

// Served from frontend/public/roles/. Vite copies public/ verbatim into the
// build, so these resolve the same in dev and production.
const ROLE_ICONS: Record<Role, string> = {
  top: '/roles/top.webp',
  jungle: '/roles/jungle.webp',
  mid: '/roles/mid.webp',
  bot: '/roles/bot.webp',
  support: '/roles/support.webp',
}

/**
 * The lane marker. The icon carries the meaning on screen, so the lane name is
 * not printed — but it stays available to screen readers and as a tooltip,
 * since a bare glyph is not self-explanatory to everyone.
 */
export function RoleIcon({ role, size = 24 }: { role: Role; size?: number }) {
  const label = ROLE_LABELS[role]
  return (
    <span className="role-icon" title={label} style={{ width: size, height: size }}>
      <img src={ROLE_ICONS[role]} alt="" width={size} height={size} loading="lazy" />
      <span className="sr-only">{label}</span>
    </span>
  )
}
