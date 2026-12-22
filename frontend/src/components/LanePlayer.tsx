import { playsLane } from '../lanes'
import { opggUrl } from '../players'
import { DRAFT_ROLE_LABELS, rankTier, type DraftPlayer, type DraftRole, type Role } from '../types'
import { FillIcon } from './DraftPlayerCard'
import { CrownMark, Danger, User } from './icons'
import { RoleIcon } from './RoleIcon'

/**
 * The inside of a player's row on a team card, shared by the draft's team
 * boards and the Rosters page: Riot ID (no #tag; it is the tooltip), a crown
 * for the captain, a warning if the lane is not theirs, then on the right
 * their rank emblem, main and secondary roles in silver, and an OP.GG link.
 * The row around it carries the rank's glow (`laneGlow` in lanes.ts).
 *
 * On the Rosters page (`linked`) the whole row is the OP.GG link instead,
 * so there is no button, and the rank emblem sits on the far right.
 */
export function LanePlayerInfo({
  player,
  lane,
  captain,
  linked = false,
}: {
  player: DraftPlayer
  lane: Role
  captain: boolean
  linked?: boolean
}) {
  const tier = rankTier(player.peakRank)
  const [name, tag] = player.summonerName.split('#')
  const fits = playsLane(player, lane)

  const rank = tier ? (
    <img
      className="draft-team__rank"
      src={`/icons/ranks/${tier}.png`}
      alt={player.peakRank}
      title={player.peakRank}
      width={28}
      height={28}
      draggable={false}
    />
  ) : (
    <span className="draft-team__rank" />
  )

  return (
    <>
      <span className="roster__player">
        <span className="roster__name">
          <span className="draft-team__riot-id" title={player.summonerName}>
            {name}
          </span>
          {captain && (
            <>
              <CrownMark size={11} className="crown-tag" />
              <span className="sr-only">(captain)</span>
            </>
          )}
          {!fits && (
            <span
              className="draft-team__danger"
              title={`Out of position: ${name} does not play ${DRAFT_ROLE_LABELS[lane]}`}
            >
              <Danger size={15} />
              <span className="sr-only">(out of position)</span>
            </span>
          )}
        </span>
      </span>
      {!linked && rank}
      <PlayerRole role={player.mainRole} kind="main" />
      <PlayerRole role={player.secondaryRole} kind="secondary" />
      {linked ? (
        rank
      ) : (
        <a
          className="opgg-btn opgg-btn--sm"
          href={opggUrl(name, tag)}
          target="_blank"
          rel="noreferrer"
          title="OP.GG profile"
          draggable={false}
        >
          <User size={16} />
          <span className="sr-only">{name}'s OP.GG profile, opens in a new tab</span>
        </a>
      )}
    </>
  )
}

/**
 * A player's main or secondary role on their team row. It always takes its
 * space, so the columns line up down the team.
 */
function PlayerRole({ role, kind }: { role: DraftRole | null; kind: 'main' | 'secondary' }) {
  const word = kind === 'main' ? 'Main' : 'Secondary'
  const label = role ? `${word}: ${DRAFT_ROLE_LABELS[role]}` : `No ${word.toLowerCase()} role`
  return (
    <span className={`draft-team__role draft-team__role--${kind}`} title={label}>
      {role === 'fill' ? <FillIcon /> : role ? <RoleIcon role={role} size={18} /> : null}
      <span className="sr-only">{label}</span>
    </span>
  )
}
