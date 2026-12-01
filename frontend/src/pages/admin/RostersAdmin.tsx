import { useState, type CSSProperties, type FormEvent } from 'react'

import { api, type PlayerInput } from '../../api/client'
import { RoleIcon } from '../../components/RoleIcon'
import { CrownMark } from '../../components/icons'
import { ROLE_LABELS, ROLE_ORDER, type Player, type Role, type Team } from '../../types'
import { errorMessage, type AdminPanelProps } from './shared'

export function RostersAdmin({ token, teams, reload, notify }: AdminPanelProps) {
  const [selectedId, setSelectedId] = useState<string | null>(teams[0]?.id ?? null)
  // Which lane's form is open on the selected team.
  const [editingRole, setEditingRole] = useState<Role | null>(null)

  const team = teams.find((t) => t.id === selectedId) ?? teams[0]

  if (!team) {
    return (
      <section className="panel-stack">
        <p className="muted">Add a team first — rosters hang off teams.</p>
      </section>
    )
  }

  return (
    <section className="panel-stack">
      <div className="panel-stack__head">
        <div>
          <h2 className="panel-stack__title">Rosters</h2>
          <p className="panel-stack__sub">
            Five lanes per team, one player each, exactly one captain.
          </p>
        </div>
      </div>

      <div className="team-picker" role="tablist" aria-label="Pick a team">
        {teams.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={t.id === team.id}
            className={`team-chip${t.id === team.id ? ' is-active' : ''}`}
            style={{ '--team-color': t.color } as CSSProperties}
            onClick={() => {
              setSelectedId(t.id)
              setEditingRole(null)
            }}
          >
            <span className="team-chip__tag">{t.tag}</span>
            {t.name}
            <span className="team-chip__count">{t.players.length}/5</span>
          </button>
        ))}
      </div>

      <RosterSlots
        key={team.id}
        token={token}
        team={team}
        editingRole={editingRole}
        setEditingRole={setEditingRole}
        reload={reload}
        notify={notify}
      />
    </section>
  )
}

function RosterSlots({
  token,
  team,
  editingRole,
  setEditingRole,
  reload,
  notify,
}: {
  token: string
  team: Team
  editingRole: Role | null
  setEditingRole: (role: Role | null) => void
  reload: () => void
  notify: AdminPanelProps['notify']
}) {
  const [busy, setBusy] = useState(false)
  const byRole = new Map(team.players.map((p) => [p.role, p]))
  const captain = team.players.find((p) => p.isCaptain)

  async function remove(player: Player) {
    if (!window.confirm(`Remove ${player.displayName} from ${team.name}?`)) return
    setBusy(true)
    try {
      await api.deletePlayer(token, team.id, player.id)
      notify(`${player.displayName} removed.`)
      reload()
    } catch (cause) {
      notify(errorMessage(cause, 'Could not remove that player.'), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="roster-edit" style={{ '--team-color': team.color } as CSSProperties}>
      <header className="roster-edit__head">
        <span className="admin-row__crest" aria-hidden>
          {team.tag}
        </span>
        <div>
          <h3 className="roster-edit__name">{team.name}</h3>
          <p className="roster-edit__meta">
            {team.players.length}/5 lanes filled ·{' '}
            {captain ? `captain: ${captain.displayName}` : 'no captain set'}
          </p>
        </div>
      </header>

      <ul className="slot-list">
        {ROLE_ORDER.map((role) => {
          const player = byRole.get(role)
          const open = editingRole === role
          return (
            <li key={role} className={player ? undefined : 'is-empty'}>
              <div className="slot">
                <RoleIcon role={role} size={24} />
                <div className="slot__body">
                  {player ? (
                    <>
                      <span className="slot__name">
                        {player.displayName}
                        {player.isCaptain && (
                          <>
                            <CrownMark size={12} className="crown-tag" />
                            <span className="sr-only">(captain)</span>
                          </>
                        )}
                      </span>
                      <span className="slot__meta">
                        {player.summonerName}
                        {player.rank && ` · ${player.rank}`}
                      </span>
                    </>
                  ) : (
                    <span className="slot__empty">{ROLE_LABELS[role]} — empty</span>
                  )}
                </div>
                <div className="admin-row__actions">
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => setEditingRole(open ? null : role)}
                  >
                    {open ? 'Close' : player ? 'Edit' : 'Add'}
                  </button>
                  {player && (
                    <button
                      type="button"
                      className="btn btn--sm btn--danger"
                      disabled={busy}
                      onClick={() => void remove(player)}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>

              {open && (
                <PlayerForm
                  token={token}
                  teamId={team.id}
                  role={role}
                  player={player}
                  onDone={() => {
                    setEditingRole(null)
                    reload()
                  }}
                  notify={notify}
                />
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function PlayerForm({
  token,
  teamId,
  role,
  player,
  onDone,
  notify,
}: {
  token: string
  teamId: string
  role: Role
  player?: Player
  onDone: () => void
  notify: AdminPanelProps['notify']
}) {
  const [form, setForm] = useState<PlayerInput>({
    displayName: player?.displayName ?? '',
    summonerName: player?.summonerName ?? '',
    role,
    rank: player?.rank ?? '',
    isCaptain: player?.isCaptain ?? false,
  })
  const [busy, setBusy] = useState(false)

  function set<K extends keyof PlayerInput>(key: K, value: PlayerInput[K]) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      if (player) {
        await api.updatePlayer(token, teamId, player.id, form)
        notify(`${form.displayName} updated.`)
      } else {
        await api.createPlayer(token, teamId, form)
        notify(`${form.displayName} added at ${ROLE_LABELS[role]}.`)
      }
      onDone()
    } catch (cause) {
      notify(errorMessage(cause, 'Could not save that player.'), 'error')
    } finally {
      setBusy(false)
    }
  }

  const id = `${teamId}-${role}`

  return (
    <form className="admin-form" onSubmit={submit}>
      <div className="admin-form__grid">
        <div className="field">
          <label htmlFor={`pname-${id}`}>Name</label>
          <input
            id={`pname-${id}`}
            value={form.displayName}
            onChange={(e) => set('displayName', e.target.value)}
            maxLength={32}
            required
          />
        </div>

        <div className="field">
          <label htmlFor={`psummoner-${id}`}>Summoner name</label>
          <input
            id={`psummoner-${id}`}
            value={form.summonerName}
            onChange={(e) => set('summonerName', e.target.value)}
            maxLength={32}
            required
          />
        </div>

        <div className="field field--narrow">
          <label htmlFor={`prank-${id}`}>Rank</label>
          <input
            id={`prank-${id}`}
            value={form.rank}
            onChange={(e) => set('rank', e.target.value)}
            placeholder="Platinum II"
          />
        </div>

        <div className="field field--narrow">
          {/* The lane comes from the slot this form opened under, so it is
              shown for confirmation rather than offered as a choice. */}
          <label>Lane</label>
          <div className="lane-readout">
            <RoleIcon role={role} size={20} />
            {ROLE_LABELS[role]}
          </div>
        </div>

        <label className="checkbox field--wide">
          <input
            type="checkbox"
            checked={form.isCaptain}
            onChange={(e) => set('isCaptain', e.target.checked)}
          />
          Team captain
          <span className="checkbox__hint">Ticking this clears the current captain.</span>
        </label>
      </div>

      <div className="admin-form__foot">
        <button type="submit" className="btn btn--accent" disabled={busy}>
          {busy ? 'Saving…' : player ? 'Save changes' : 'Add player'}
        </button>
      </div>
    </form>
  )
}
