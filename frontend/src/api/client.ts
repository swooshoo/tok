// Thin fetch wrapper around the Rust API.
//
// All requests are origin-relative: Vite proxies /api in dev, and in
// production the Rust server serves this bundle, so there is no base URL to
// configure.

import { STATIC_BUILD } from '../config'
import type { Bracket, Match, Player, Role, Team, Tournament } from '../types'

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

interface RequestOptions {
  method?: string
  body?: unknown
  /** Admin bearer token, for routes behind the login. */
  token?: string | null
  signal?: AbortSignal
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, token, signal } = options

  const headers: Record<string, string> = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`

  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  } catch (cause) {
    if (signal?.aborted) throw cause
    // Almost always the Rust server not running in dev. Say so, rather than
    // surfacing a bare "Failed to fetch".
    throw new ApiError(0, 'Could not reach the tournament server. Is the API running?')
  }

  if (response.status === 204) return undefined as T

  const raw = await response.text()
  let payload: unknown = null
  if (raw) {
    try {
      payload = JSON.parse(raw)
    } catch {
      payload = null
    }
  }

  if (!response.ok) {
    const message =
      payload && typeof payload === 'object' && 'message' in payload
        ? String((payload as { message: unknown }).message)
        : `Request failed (${response.status})`
    throw new ApiError(response.status, message)
  }

  return payload as T
}

// --- admin request bodies --------------------------------------------------

export interface TeamInput {
  name: string
  tag: string
  color: string
  motto: string
  wins: number
  losses: number
}

export interface PlayerInput {
  displayName: string
  summonerName: string
  role: Role
  rank: string
  isCaptain: boolean
}

/**
 * Reads one of the three data files.
 *
 * In a static build these are published as `/data/<name>.json` (copied out of
 * `backend/data` at build time by scripts/sync-data.mjs). In development the
 * Rust API serves the same content at `/api/<name>`, so the admin console can
 * write to it.
 */
async function readData<T>(name: string, signal?: AbortSignal): Promise<T> {
  if (!STATIC_BUILD) return request<T>(`/${name}`, { signal })

  let response: Response
  try {
    response = await fetch(`/data/${name}.json`, { signal })
  } catch (cause) {
    if (signal?.aborted) throw cause
    throw new ApiError(0, 'Could not load the tournament data.')
  }
  if (!response.ok) {
    throw new ApiError(response.status, 'Could not load the tournament data.')
  }
  try {
    return (await response.json()) as T
  } catch {
    throw new ApiError(0, 'The tournament data could not be read.')
  }
}

export const api = {
  // --- public reads ---
  tournament: (signal?: AbortSignal) => readData<Tournament>('tournament', signal),
  teams: (signal?: AbortSignal) => readData<Team[]>('teams', signal),
  bracket: (signal?: AbortSignal) => readData<Bracket>('bracket', signal),

  // --- auth ---
  login: (username: string, password: string) =>
    request<{ token: string; username: string }>('/admin/login', {
      method: 'POST',
      body: { username, password },
    }),
  logout: (token: string) => request<void>('/admin/logout', { method: 'POST', token }),
  session: (token: string, signal?: AbortSignal) =>
    request<{ username: string }>('/admin/session', { token, signal }),

  // --- admin writes ---
  createTeam: (token: string, body: TeamInput) =>
    request<Team>('/admin/teams', { method: 'POST', token, body }),
  updateTeam: (token: string, teamId: string, body: TeamInput) =>
    request<Team>(`/admin/teams/${encodeURIComponent(teamId)}`, {
      method: 'PUT',
      token,
      body,
    }),
  deleteTeam: (token: string, teamId: string) =>
    request<void>(`/admin/teams/${encodeURIComponent(teamId)}`, { method: 'DELETE', token }),

  createPlayer: (token: string, teamId: string, body: PlayerInput) =>
    request<Player>(`/admin/teams/${encodeURIComponent(teamId)}/players`, {
      method: 'POST',
      token,
      body,
    }),
  updatePlayer: (token: string, teamId: string, playerId: string, body: PlayerInput) =>
    request<Player>(
      `/admin/teams/${encodeURIComponent(teamId)}/players/${encodeURIComponent(playerId)}`,
      { method: 'PUT', token, body },
    ),
  deletePlayer: (token: string, teamId: string, playerId: string) =>
    request<void>(
      `/admin/teams/${encodeURIComponent(teamId)}/players/${encodeURIComponent(playerId)}`,
      { method: 'DELETE', token },
    ),

  /** Replaces a single match wherever it lives — a Swiss or a knockout round. */
  updateMatch: (token: string, match: Match) =>
    request<Match>(`/admin/bracket/matches/${encodeURIComponent(match.id)}`, {
      method: 'PUT',
      token,
      body: match,
    }),
  replaceBracket: (token: string, bracket: Bracket) =>
    request<Bracket>('/admin/bracket', { method: 'PUT', token, body: bracket }),
}
