import { useState, type CSSProperties, type FormEvent } from 'react'

import { api, type TeamInput } from '../../api/client'
import type { Team } from '../../types'
import { DEFAULT_TEAM_COLOR, errorMessage, type AdminPanelProps } from './shared'

const BLANK: TeamInput = {
  name: '',
  tag: '',
  color: DEFAULT_TEAM_COLOR,
  motto: '',
  wins: 0,
  losses: 0,
}

export function TeamsAdmin({ token, teams, reload, notify }: AdminPanelProps) {
  // `null` = closed, 'new' = the create form, otherwise the team being edited.
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [busy, setBusy] = useState(false)

  async function remove(team: Team) {
    const ok = window.confirm(
      `Delete ${team.name}? Its players go too, and it is removed from the bracket.`,
    )
    if (!ok) return

    setBusy(true)
    try {
      await api.deleteTeam(token, team.id)
      notify(`${team.name} deleted.`)
      reload()
    } catch (cause) {
      notify(errorMessage(cause, 'Could not delete that team.'), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel-stack">
      <div className="panel-stack__head">
        <div>
          <h2 className="panel-stack__title">Teams</h2>
          <p className="panel-stack__sub">
            {teams.length} {teams.length === 1 ? 'team' : 'teams'}. The tag shows in the
            bracket; the colour tints the crest and the group table.
          </p>
        </div>
        <button
          type="button"
          className="btn btn--accent"
          onClick={() => setEditing(editing === 'new' ? null : 'new')}
        >
          {editing === 'new' ? 'Cancel' : 'Add team'}
        </button>
      </div>

      {editing === 'new' && (
        <TeamForm
          token={token}
          initial={BLANK}
          submitLabel="Create team"
          onDone={() => {
            setEditing(null)
            reload()
          }}
          notify={notify}
        />
      )}

      <ul className="admin-list">
        {teams.map((team) => (
          <li key={team.id} style={{ '--team-color': team.color } as CSSProperties}>
            <div className="admin-row">
              <span className="admin-row__crest" aria-hidden>
                {team.tag}
              </span>
              <div className="admin-row__body">
                <span className="admin-row__title">{team.name}</span>
                <span className="admin-row__meta">
                  {team.players.length}/5 players · {team.wins}–{team.losses}
                  {team.motto && ` · ${team.motto}`}
                </span>
              </div>
              <div className="admin-row__actions">
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => setEditing(editing === team.id ? null : team.id)}
                >
                  {editing === team.id ? 'Close' : 'Edit'}
                </button>
                <button
                  type="button"
                  className="btn btn--sm btn--danger"
                  disabled={busy}
                  onClick={() => void remove(team)}
                >
                  Delete
                </button>
              </div>
            </div>

            {editing === team.id && (
              <TeamForm
                token={token}
                teamId={team.id}
                initial={{
                  name: team.name,
                  tag: team.tag,
                  color: team.color,
                  motto: team.motto,
                  wins: team.wins,
                  losses: team.losses,
                }}
                submitLabel="Save changes"
                onDone={() => {
                  setEditing(null)
                  reload()
                }}
                notify={notify}
              />
            )}
          </li>
        ))}
      </ul>

      {teams.length === 0 && (
        <p className="muted">No teams yet. Add the first one to get started.</p>
      )}
    </section>
  )
}

function TeamForm({
  token,
  teamId,
  initial,
  submitLabel,
  onDone,
  notify,
}: {
  token: string
  teamId?: string
  initial: TeamInput
  submitLabel: string
  onDone: () => void
  notify: AdminPanelProps['notify']
}) {
  const [form, setForm] = useState<TeamInput>(initial)
  const [busy, setBusy] = useState(false)

  function set<K extends keyof TeamInput>(key: K, value: TeamInput[K]) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      if (teamId) {
        await api.updateTeam(token, teamId, form)
        notify(`${form.name} updated.`)
      } else {
        await api.createTeam(token, form)
        notify(`${form.name} created.`)
      }
      onDone()
    } catch (cause) {
      notify(errorMessage(cause, 'Could not save that team.'), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="admin-form" onSubmit={submit}>
      <div className="admin-form__grid">
        <div className="field">
          <label htmlFor={`name-${teamId ?? 'new'}`}>Team name</label>
          <input
            id={`name-${teamId ?? 'new'}`}
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            maxLength={48}
            required
          />
        </div>

        <div className="field field--narrow">
          <label htmlFor={`tag-${teamId ?? 'new'}`}>Tag</label>
          <input
            id={`tag-${teamId ?? 'new'}`}
            value={form.tag}
            onChange={(e) => set('tag', e.target.value.toUpperCase())}
            minLength={2}
            maxLength={4}
            placeholder="CRN"
            required
          />
        </div>

        <div className="field field--narrow">
          <label htmlFor={`color-${teamId ?? 'new'}`}>Colour</label>
          <div className="color-field">
            <input
              id={`color-${teamId ?? 'new'}`}
              type="color"
              value={form.color}
              onChange={(e) => set('color', e.target.value)}
            />
            <span className="color-field__value">{form.color}</span>
          </div>
        </div>

        <div className="field field--wide">
          <label htmlFor={`motto-${teamId ?? 'new'}`}>Motto</label>
          <input
            id={`motto-${teamId ?? 'new'}`}
            value={form.motto}
            onChange={(e) => set('motto', e.target.value)}
            placeholder="Optional"
          />
        </div>

        <div className="field field--narrow">
          <label htmlFor={`wins-${teamId ?? 'new'}`}>Wins</label>
          <input
            id={`wins-${teamId ?? 'new'}`}
            type="number"
            min={0}
            value={form.wins}
            onChange={(e) => set('wins', Number(e.target.value))}
          />
        </div>

        <div className="field field--narrow">
          <label htmlFor={`losses-${teamId ?? 'new'}`}>Losses</label>
          <input
            id={`losses-${teamId ?? 'new'}`}
            type="number"
            min={0}
            value={form.losses}
            onChange={(e) => set('losses', Number(e.target.value))}
          />
        </div>
      </div>

      <div className="admin-form__foot">
        <button type="submit" className="btn btn--accent" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  )
}
