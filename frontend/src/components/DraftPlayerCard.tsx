import type { CSSProperties } from 'react'

import { DRAFT_ROLE_LABELS, RANK_COLORS, rankTier, type DraftPlayer, type DraftRole } from '../types'
import { RoleIcon } from './RoleIcon'

/**
 * One player who signed up. Uses the team card's frame: the banner glows in the
 * colour of their peak rank, from the rank's emblem in the top right corner,
 * and their two preferred lanes share the row below. The whole card links to
 * their OP.GG profile.
 */
export function DraftPlayerCard({ player }: { player: DraftPlayer }) {
  const tier = rankTier(player.peakRank)
  // "Name#TAG": the tag is set apart, and drops to a second line if it must.
  const [riotName, tag] = player.summonerName.split('#')
  const color = tier ? RANK_COLORS[tier] : 'var(--text-dim)'

  return (
    <a
      className="team draft-player"
      style={{ '--team-color': color } as CSSProperties}
      href={opggUrl(riotName, tag)}
      target="_blank"
      rel="noreferrer"
    >
      <header className="team__head draft-player__head">
        <div className="team__id">
          <h3 className="draft-player__name">
            <span>{riotName}</span>
            {tag && <span className="draft-player__tag">#{tag}</span>}
          </h3>
          {player.name && <p className="draft-player__real-name">{player.name}</p>}
        </div>
        {tier ? (
          <img
            className="draft-player__rank"
            src={`/icons/ranks/${tier}.png`}
            alt={`Peak rank: ${player.peakRank}`}
            title={player.peakRank}
            width={88}
            height={88}
          />
        ) : (
          <span className="draft-player__unranked">{player.peakRank}</span>
        )}
      </header>

      <ul className="roster draft-player__roles">
        <RoleCell role={player.mainRole} label="Main" />
        <RoleCell role={player.secondaryRole} label="Secondary" />
      </ul>
      <span className="sr-only">OP.GG profile, opens in a new tab</span>
    </a>
  )
}

/** Everyone plays on the North American server, where NA1 is the default tag. */
function opggUrl(riotName: string, tag = 'NA1') {
  const path = `${encodeURIComponent(riotName)}-${encodeURIComponent(tag)}`
  return `https://op.gg/lol/summoners/na/${path}`
}

/** Keeps its place when there is no role, so every card is the same shape. */
function RoleCell({ role, label }: { role: DraftRole | null; label: string }) {
  return (
    <li>
      {/* The lane is spelled out beside it, so the icon is only decoration. */}
      {role && <span aria-hidden>{role === 'fill' ? <FillIcon /> : <RoleIcon role={role} />}</span>}
      <span className="roster__player">
        <span className="roster__name">{role ? DRAFT_ROLE_LABELS[role] : '–'}</span>
        <span className="roster__summoner">{label}</span>
      </span>
    </li>
  )
}

/** There is no lane art for "any lane", so this draws a star in its place. */
export function FillIcon() {
  return (
    <svg className="draft-player__fill" width={24} height={24} viewBox="0 0 24 24">
      <path d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6z" fill="currentColor" />
    </svg>
  )
}
