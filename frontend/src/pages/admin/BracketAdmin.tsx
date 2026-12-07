import { useState } from 'react'

import { api } from '../../api/client'
import { swissStandings } from '../../swiss'
import {
  MATCH_STATES,
  MATCH_STATE_LABELS,
  type Match,
  type MatchState,
  type Team,
} from '../../types'
import { errorMessage, type AdminPanelProps } from './shared'

export function BracketAdmin({ token, teams, bracket, reload, notify }: AdminPanelProps) {
  const teamsById = new Map(teams.map((t) => [t.id, t]))

  return (
    <section className="panel-stack">
      <div className="panel-stack__head">
        <div>
          <h2 className="panel-stack__title">Bracket</h2>
          <p className="panel-stack__sub">
            Swiss records are worked out from the results you record here, so you never set
            standings by hand. You pair each Swiss round and fill the knockout slots yourself.
          </p>
        </div>
      </div>

      {bracket.swiss.map((round, index) => {
        // What to pair this round from: the records going into it.
        const standings = index > 0 ? swissStandings(bracket.swiss.slice(0, index)) : []
        return (
          <div className="edit-group" key={round.id}>
            <header className="edit-group__head">
              <h3 className="edit-group__name">Swiss {round.name}</h3>
              <span className="edit-group__standings">
                {standings
                  .map((row) => `${teamsById.get(row.teamId)?.tag ?? '??'} ${row.wins}-${row.losses}`)
                  .join('  ·  ')}
              </span>
            </header>

            {round.matches.map((match) => (
              <MatchEditor
                key={match.id}
                token={token}
                match={match}
                teams={teams}
                reload={reload}
                notify={notify}
              />
            ))}
          </div>
        )
      })}

      {bracket.rounds.map((round) => (
        <div className="edit-group" key={round.id}>
          <header className="edit-group__head">
            <h3 className="edit-group__name">{round.name}</h3>
          </header>
          {round.matches.map((match) => (
            <MatchEditor
              key={match.id}
              token={token}
              match={match}
              teams={teams}
              reload={reload}
              notify={notify}
            />
          ))}
        </div>
      ))}
    </section>
  )
}

/**
 * Edits one match. The whole match object is sent back on save, which avoids
 * any ambiguity between "field omitted" and "field set to null" — the backend
 * replaces it wherever it lives.
 */
function MatchEditor({
  token,
  match,
  teams,
  reload,
  notify,
}: {
  token: string
  match: Match
  teams: Team[]
  reload: () => void
  notify: AdminPanelProps['notify']
}) {
  const [draft, setDraft] = useState<Match>(match)
  const [busy, setBusy] = useState(false)

  const dirty = JSON.stringify(draft) !== JSON.stringify(match)
  const cap = Math.ceil(draft.bestOf / 2)

  function setSide(which: 'sideA' | 'sideB', teamId: string) {
    setDraft((current) => {
      const next = {
        ...current,
        [which]: {
          ...current[which],
          teamId: teamId === '' ? null : teamId,
          // Keep the original wording ("1st place") so clearing a slot
          // restores the label the public page showed before.
          placeholder: teamId === '' ? (match[which].placeholder ?? 'TBD') : null,
        },
      }
      // A winner who is no longer playing cannot stay the winner.
      const stillPlaying =
        next.winnerTeamId === next.sideA.teamId || next.winnerTeamId === next.sideB.teamId
      return stillPlaying ? next : { ...next, winnerTeamId: null }
    })
  }

  function setScore(which: 'sideA' | 'sideB', value: number) {
    const score = Math.max(0, Math.min(cap, Number.isNaN(value) ? 0 : value))
    setDraft((current) => ({ ...current, [which]: { ...current[which], score } }))
  }

  async function save() {
    setBusy(true)
    try {
      await api.updateMatch(token, draft)
      notify(`${match.id.toUpperCase()} saved.`)
      reload()
    } catch (cause) {
      notify(errorMessage(cause, 'Could not save that match.'), 'error')
    } finally {
      setBusy(false)
    }
  }

  // Only the two teams actually in the match can win it.
  const winnerOptions = [draft.sideA.teamId, draft.sideB.teamId].filter(
    (id): id is string => id !== null,
  )

  return (
    <div className="edit-match">
      <div className="edit-match__id">
        {match.id.toUpperCase()}
        <span>Bo{match.bestOf}</span>
      </div>

      <div className="edit-match__sides">
        {(['sideA', 'sideB'] as const).map((which) => (
          <div className="edit-match__side" key={which}>
            <select
              aria-label={`${match.id} ${which === 'sideA' ? 'first' : 'second'} team`}
              value={draft[which].teamId ?? ''}
              onChange={(e) => setSide(which, e.target.value)}
            >
              <option value="">— {match[which].placeholder ?? 'TBD'} —</option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              className="edit-match__score"
              aria-label={`${match.id} ${which === 'sideA' ? 'first' : 'second'} score`}
              min={0}
              max={cap}
              value={draft[which].score}
              onChange={(e) => setScore(which, Number(e.target.value))}
            />
          </div>
        ))}
      </div>

      <div className="edit-match__controls">
        <label className="inline-field">
          <span>Status</span>
          <select
            value={draft.state}
            onChange={(e) =>
              setDraft((c) => ({ ...c, state: e.target.value as MatchState }))
            }
          >
            {MATCH_STATES.map((state) => (
              <option key={state} value={state}>
                {MATCH_STATE_LABELS[state]}
              </option>
            ))}
          </select>
        </label>

        <label className="inline-field">
          <span>Winner</span>
          <select
            value={draft.winnerTeamId ?? ''}
            onChange={(e) =>
              setDraft((c) => ({ ...c, winnerTeamId: e.target.value || null }))
            }
            disabled={winnerOptions.length === 0}
          >
            <option value="">— none —</option>
            {winnerOptions.map((id) => (
              <option key={id} value={id}>
                {teams.find((t) => t.id === id)?.name ?? id}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          className="btn btn--sm btn--accent"
          disabled={!dirty || busy}
          onClick={() => void save()}
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        {dirty && !busy && (
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setDraft(match)}
          >
            Reset
          </button>
        )}
      </div>
    </div>
  )
}
