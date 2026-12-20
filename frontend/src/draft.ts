// The live draft's connection to its server (backend/src/routes/draft.rs).
//
// The server holds the draft and runs every rule and clock; this page only
// shows what it sends and passes on what the captain or host clicks. Nothing
// about the draft is sent until a passcode gets in.

import { useCallback, useEffect, useRef, useState } from 'react'

import type { DraftPlayer } from './types'

export interface DraftTeam {
  /** The captain's summoner name. */
  id: string
  name: string
  color: string
  budget: number
  money: number
  /** Spots still to fill. */
  needed: number
  /** Money left minus $1 for each other open spot. */
  maxBid: number
  captain: string
  /** Player ids, captain first. */
  roster: string[]
  /** One per lane, top to support: who plays it, or null while it is open. */
  /** Who sits in each lane, top to support, as the captain arranged them. */
  lineup: (string | null)[]
  /** Pool players this team may take without breaking the lane lock. */
  eligible: string[]
}

export interface Auction {
  player: string
  nominator: number
  leader: number
  amount: number
  /** Server time when bids open again: 3 s after the last raise or the nomination. */
  opensAt: number
}

export interface Sale {
  player: string
  team: number
  amount: number
}

/** Opaque to the page: kept by the host as a backup and sent back to restore. */
export type Snapshot = { started: boolean; sales: unknown[] } & Record<string, unknown>

export type DraftStatus = 'waiting' | 'nominating' | 'bidding' | 'paused' | 'done'

export interface DraftState {
  status: DraftStatus
  /** Server time (ms) the current clock runs out. */
  deadline: number | null
  /** While paused mid-auction: the time it had left. */
  remaining: number | null
  /** Why it is paused. */
  reason: string | null
  /** The team whose turn it is to put a player up. */
  nominator: number | null
  auction: Auction | null
  /** The teams after the current one, as things stand. */
  upcoming: number[]
  nominateSeconds: number
  bidSeconds: number
  /** No bids for this long after each raise; the bid clock runs after it. */
  lockSeconds: number
  teams: DraftTeam[]
  players: DraftPlayer[]
  sales: Sale[]
  snapshot: Snapshot
}

/** One line of the host's draft log. */
export interface LogLine {
  /** Server time, in ms. */
  at: number
  /** The team that moved, if a team did. */
  team: number | null
  kind: 'nominate' | 'bid' | 'sold' | 'pause' | 'host' | 'bots' | 'done'
  /** The price, for a nomination, a raise or a sale. Shown first. */
  amount: number | null
  text: string
}

/** The test bots, which play for captains who are not here (test servers only). */
export interface Bots {
  available: boolean
  on: boolean
  /** They play the host's own team too. */
  mine: boolean
  /** The teams they play right now. */
  teams: number[]
}

/** The host's log, sent to the host only. */
export interface DraftLog {
  lines: LogLine[]
  bots: Bots
}

export interface Seat {
  /** The team this page bids for, if a captain's code was entered. */
  team: number | null
  host: boolean
  /** Joined with the spectator code: sees the draft, does nothing. */
  spectator: boolean
}

type ServerMessage =
  | { type: 'state'; serverNow: number; state: DraftState }
  | { type: 'joined'; team: number | null; host: boolean; spectator?: boolean }
  | { type: 'refused'; message: string }
  | { type: 'error'; message: string }
  | ({ type: 'log' } & DraftLog)

export type ClientMessage =
  | { type: 'nominate'; player: string; amount: number }
  | { type: 'bid'; amount: number }
  /** Swap the players in two of your lanes (0 top … 4 support). */
  | { type: 'move'; from: number; to: number }
  | { type: 'host'; action: 'start' | 'pause' | 'resume' | 'cancel' | 'undo' | 'reset' }
  | { type: 'restore'; snapshot: Snapshot }
  | { type: 'leave' }
  | { type: 'bots'; on: boolean; mine: boolean }

export type Connection = 'connecting' | 'open' | 'lost'

/** Codes that got in, so a refresh or a dropped connection rejoins by itself. */
const CODES_KEY = 'tok-draft-codes'
/** The host's copy of the draft, in case the server loses it. */
export const BACKUP_KEY = 'tok-draft-backup'

/**
 * The static site and the draft server live at different addresses on
 * Render, so the build is told where the draft is (VITE_DRAFT_URL). Locally
 * Vite passes /api through to the Rust server.
 */
function socketUrl() {
  const server: string | undefined = import.meta.env.VITE_DRAFT_URL
  const url = new URL('/api/draft/ws', server || window.location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.href
}

function savedCodes(): string[] {
  try {
    const codes: unknown = JSON.parse(localStorage.getItem(CODES_KEY) ?? '[]')
    return Array.isArray(codes) ? codes.filter((code) => typeof code === 'string') : []
  } catch {
    return []
  }
}

function saveCodes(codes: string[]) {
  localStorage.setItem(CODES_KEY, JSON.stringify([...new Set(codes)]))
}

export interface Notice {
  id: number
  message: string
}

export function useDraft() {
  const [connection, setConnection] = useState<Connection>('connecting')
  const [seat, setSeat] = useState<Seat>({ team: null, host: false, spectator: false })
  const [state, setState] = useState<DraftState | null>(null)
  const [log, setLog] = useState<DraftLog | null>(null)
  /** Add to Date.now() to get the server's time. */
  const [offset, setOffset] = useState(0)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  /** Joining with saved codes after a (re)connect: hide the passcode form. */
  const [rejoining, setRejoining] = useState(savedCodes().length > 0)

  const socket = useRef<WebSocket | null>(null)
  /** Codes sent and not yet answered, oldest first. Answers come in order. */
  const pending = useRef<string[]>([])

  useEffect(() => {
    let closed = false
    let retry: number | undefined
    let attempts = 0

    const connect = () => {
      setConnection('connecting')
      const ws = new WebSocket(socketUrl())
      socket.current = ws

      ws.onopen = () => {
        attempts = 0
        setConnection('open')
        setSeat({ team: null, host: false, spectator: false })
        setLog(null)
        const codes = savedCodes()
        setRejoining(codes.length > 0)
        pending.current = [...codes]
        for (const code of codes) ws.send(JSON.stringify({ type: 'join', code }))
      }

      ws.onmessage = (event) => {
        const message = JSON.parse(String(event.data)) as ServerMessage
        switch (message.type) {
          case 'state':
            setOffset(message.serverNow - Date.now())
            setState(message.state)
            break
          case 'joined': {
            const code = pending.current.shift()
            if (code) saveCodes([...savedCodes(), code])
            setSeat({ team: message.team, host: message.host, spectator: message.spectator ?? false })
            setRefusal(null)
            setRejoining(pending.current.length > 0)
            break
          }
          case 'refused': {
            const code = pending.current.shift()
            saveCodes(savedCodes().filter((saved) => saved !== code))
            setRefusal(message.message)
            setRejoining(pending.current.length > 0)
            break
          }
          case 'error':
            setNotice({ id: Date.now(), message: message.message })
            break
          case 'log':
            setLog({ lines: message.lines, bots: message.bots })
            break
        }
      }

      ws.onclose = () => {
        if (closed) return
        setConnection('lost')
        // 1 s, 2 s, 4 s, then every 5 s: the free Render plan can take a
        // minute to wake the server.
        retry = window.setTimeout(connect, Math.min(1000 * 2 ** attempts, 5000))
        attempts += 1
      }
    }

    connect()
    return () => {
      closed = true
      window.clearTimeout(retry)
      socket.current?.close()
    }
  }, [])

  const send = useCallback((message: ClientMessage) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(message))
    else setNotice({ id: Date.now(), message: 'Not connected to the draft. Trying again…' })
  }, [])

  const join = useCallback((code: string) => {
    const ws = socket.current
    if (ws?.readyState !== WebSocket.OPEN) {
      setRefusal('Not connected to the draft yet. Try again in a moment.')
      return
    }
    setRefusal(null)
    pending.current.push(code)
    ws.send(JSON.stringify({ type: 'join', code }))
  }, [])

  /** Pauses the draft if it is running, forgets this device's codes and starts over. */
  const leave = useCallback(() => {
    // Tells the server first, which pauses a running draft for everyone.
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify({ type: 'leave' }))
    saveCodes([])
    setState(null)
    setLog(null)
    setSeat({ team: null, host: false, spectator: false })
    socket.current?.close()
  }, [])

  const joined = seat.host || seat.team !== null || seat.spectator
  return { connection, seat, joined, rejoining, state, log, offset, refusal, notice, send, join, leave }
}

/** Milliseconds left on a server deadline, updated several times a second. */
export function useCountdown(deadline: number | null, offset: number) {
  const [now, setNow] = useState(() => Date.now())

  // Ticks all the time, not only while there is a deadline: a clock that
  // stopped would measure the next deadline from a stale time for a frame,
  // and the clock blipped past its total.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 100)
    return () => window.clearInterval(timer)
  }, [])

  return deadline === null ? 0 : Math.max(0, deadline - (now + offset))
}
