import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type RefObject } from 'react'

import { DraftPlayerCard, FillIcon } from '../components/DraftPlayerCard'
import { CrownMark, User } from '../components/icons'
import { RoleIcon } from '../components/RoleIcon'
import {
  BACKUP_KEY,
  useCountdown,
  useDraft,
  type ClientMessage,
  type DraftLog,
  type DraftState,
  type DraftTeam,
  type LogLine,
  type Notice,
  type Seat,
  type Snapshot,
} from '../draft'
import { PLAYER_SORTS, opggUrl } from '../players'
import { DRAFT_ROLE_LABELS, RANK_COLORS, ROLE_ORDER, rankTier, type DraftPlayer, type DraftRole, type Role } from '../types'

type Send = (message: ClientMessage) => void
type Players = Map<string, DraftPlayer>

/**
 * The live auction draft. Captains and the host only: the page shows nothing
 * of the draft until a passcode gets in.
 */
export function DraftPage() {
  const draft = useDraft()

  if (!draft.joined || !draft.state) {
    return (
      <div className="shell">
        <DraftGate
          connection={draft.connection}
          waiting={draft.rejoining || (draft.joined && !draft.state)}
          refusal={draft.refusal}
          onJoin={draft.join}
        />
      </div>
    )
  }

  return (
    <DraftRoom
      state={draft.state}
      log={draft.log}
      seat={draft.seat}
      offset={draft.offset}
      connected={draft.connection === 'open'}
      notice={draft.notice}
      send={draft.send}
      leave={draft.leave}
    />
  )
}

// --- getting in ---------------------------------------------------------------

function DraftGate({
  connection,
  waiting,
  refusal,
  onJoin,
}: {
  connection: string
  waiting: boolean
  refusal: string | null
  onJoin: (code: string) => void
}) {
  const [code, setCode] = useState('')

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (code.trim()) onJoin(code.trim())
  }

  if (waiting && connection === 'open') {
    return <p className="state muted">Joining the draft…</p>
  }

  return (
    <form className="card login" onSubmit={submit}>
      <header className="login__head">
        <CrownMark size={34} className="login__crown" />
        <h1 className="login__title">The Draft</h1>
        <p className="login__note">Captains and the host only. Enter the passcode you were given.</p>
      </header>
      {refusal && <p className="login__error">{refusal}</p>}
      {connection !== 'open' && (
        <p className="login__note draft-gate__wait">
          {connection === 'lost'
            ? 'Cannot reach the draft server. Still trying…'
            : 'Connecting to the draft server…'}
        </p>
      )}
      <div className="field">
        <label htmlFor="draft-code">Passcode</label>
        <input
          id="draft-code"
          type="password"
          autoComplete="off"
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
      </div>
      <button className="btn btn--accent" type="submit" disabled={connection !== 'open' || !code.trim()}>
        Join the draft
      </button>
    </form>
  )
}

// --- the room -----------------------------------------------------------------

function DraftRoom({
  state,
  log,
  seat,
  offset,
  connected,
  notice,
  send,
  leave,
}: {
  state: DraftState
  log: DraftLog | null
  seat: Seat
  offset: number
  connected: boolean
  notice: Notice | null
  send: Send
  leave: () => void
}) {
  const players: Players = useMemo(
    () => new Map(state.players.map((player) => [player.id, player])),
    [state.players],
  )
  const [opening, setOpening] = useState(1)
  const myTeam = seat.team === null ? null : state.teams[seat.team]

  // The host's browser keeps the latest draft, in case the server loses it.
  useEffect(() => {
    if (seat.host && state.snapshot.started) {
      localStorage.setItem(BACKUP_KEY, JSON.stringify(state.snapshot))
    }
  }, [seat.host, state.snapshot])

  const myTurn = state.status === 'nominating' && seat.team !== null && state.nominator === seat.team
  const sideBody = useRef<HTMLDivElement>(null)
  useFitToScreen(sideBody, seat.host)

  return (
    <div className="shell draft">
      {/* On a wide screen the auction block (and the host's controls) stay in a
          sidebar while the teams and pool scroll past, so a captain can bid
          without scrolling back up. "The Draft" heads the main column; who
          you are and Leave head the sidebar, over the same divider line. On a
          narrow screen the auction sits between the two. */}
      <div className="draft__layout">
        <header className="page__head draft__head">
          <h1 className="page__title">The Draft</h1>
        </header>

        <DraftStatus state={state} seat={seat} players={players} />

        <aside className="draft__side" aria-label="The auction">
          <header className="page__head draft__side-head">
            <div className="draft__who">
              {!connected && (
                <span className="pill pill--live">
                  <span className="pill__dot" />
                  Reconnecting
                </span>
              )}
              {myTeam && (
                <span className="pill draft__team-pill" style={teamColor(myTeam)}>
                  Captain · {myTeam.name}
                </span>
              )}
              {seat.host && <span className="pill pill--accent">Host</span>}
              <LeaveButton host={seat.host} onLeave={leave} />
            </div>
          </header>
          {/* Pinned under the nav as the page scrolls; the heading is not. The
              host also gets the draft log under the auction, and the host
              controls folded into a block at the bottom. */}
          <div ref={sideBody} className={`draft__side-body${seat.host ? ' draft__side-body--host' : ''}`}>
            <Stage
              state={state}
              seat={seat}
              offset={offset}
              players={players}
              send={send}
              opening={opening}
              setOpening={setOpening}
            />
            {seat.host && (
              <>
                <DraftLogPanel log={log} state={state} seat={seat} offset={offset} send={send} />
                <HostDock state={state} players={players} send={send} />
              </>
            )}
          </div>
        </aside>

        <div className="draft__main">
          <section className="draft__section">
            <header className="page__head">
              <h2 className="page__title">Teams</h2>
            </header>
            <div className="draft-teams">
              {state.teams.map((team, index) => (
                <TeamBoard key={team.id} team={team} index={index} state={state} players={players} mine={seat.team === index} />
              ))}
            </div>
          </section>

          <Pool
            state={state}
            players={players}
            myTeam={myTeam}
            canNominate={myTurn && connected}
            onNominate={(player) => send({ type: 'nominate', player, amount: opening })}
            opening={opening}
          />

          <SoldList state={state} players={players} />
        </div>
      </div>

      {notice && <Toast key={notice.id} message={notice.message} />}
    </div>
  )
}

/**
 * Keeps the host's sidebar exactly as tall as the screen below its top, as
 * that top moves up under the nav while the page scrolls, so the host
 * controls at its bottom are always on screen. Sets `--side-fit`.
 */
function useFitToScreen(ref: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    const element = ref.current
    if (!on || !element) return
    let frame = 0
    const fit = () => {
      frame = 0
      const top = Math.max(element.getBoundingClientRect().top, 0)
      element.style.setProperty('--side-fit', `${Math.max(320, window.innerHeight - top - 20)}px`)
    }
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(fit)
    }
    fit()
    window.addEventListener('scroll', queue, { passive: true })
    window.addEventListener('resize', queue)
    return () => {
      window.removeEventListener('scroll', queue)
      window.removeEventListener('resize', queue)
      cancelAnimationFrame(frame)
    }
  }, [ref, on])
}

// --- the draft's status (main column) -------------------------------------------

/** Whose turn it is, why the draft is paused, and the last sale. */
function DraftStatus({ state, seat, players }: { state: DraftState; seat: Seat; players: Players }) {
  const { status, auction, nominator, teams } = state
  const nominatingTeam = nominator === null ? null : teams[nominator]
  const lot = auction ? players.get(auction.player) : undefined

  let title: string
  let detail: string | null = null
  if (status === 'waiting') {
    title = 'Waiting for the host to start'
    detail = `${teams[0].name} puts the first player up. Each captain has ${state.nominateSeconds} seconds to put a player up and each bid restarts a ${state.bidSeconds}-second clock.`
  } else if (status === 'done') {
    title = 'The draft is done'
    detail = 'Every team has all five lanes filled.'
  } else if (status === 'paused') {
    title = 'Paused'
    detail = state.reason
  } else if (status === 'nominating' && nominatingTeam) {
    title = seat.team === nominator ? 'Your turn: put a player up' : `${nominatingTeam.name} is putting a player up`
    detail =
      seat.team === nominator
        ? 'Hold Bet on a player in the pool. You open the bidding.'
        : `They have ${state.nominateSeconds} seconds to choose.`
  } else {
    title = lot ? `Bidding on ${riotName(lot)}` : 'Bidding'
    detail = `Each bid restarts the ${state.bidSeconds}-second clock.`
  }

  return (
    <section className="draft-status card" aria-live="polite">
      <div className="draft-status__text">
        <h2 className="draft-status__title">{title}</h2>
        {detail && <p className="draft-status__detail">{detail}</p>}
      </div>
      {status !== 'waiting' && <LastSale state={state} players={players} />}
    </section>
  )
}

function LastSale({ state, players }: { state: DraftState; players: Players }) {
  const sale = state.sales.at(-1)
  const player = sale && players.get(sale.player)
  if (!sale || !player) return null
  const team = state.teams[sale.team]
  return (
    <div className="draft-status__sold">
      <p className="eyebrow">Last sold</p>
      <p className="draft-status__sold-name">{riotName(player)}</p>
      <p className="draft-status__sold-to" style={teamColor(team)}>
        to {team.name} for <strong>${sale.amount}</strong>
      </p>
    </div>
  )
}

/**
 * Leave, in red, behind a confirmation: leaving pauses the draft for
 * everyone, and getting back in takes the passcode again.
 */
function LeaveButton({ host, onLeave }: { host: boolean; onLeave: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  return (
    <>
      <button type="button" className="btn btn--sm draft__leave" onClick={() => dialog.current?.showModal()}>
        Leave
      </button>
      <dialog ref={dialog} className="confirm" aria-labelledby="leave-title" aria-describedby="leave-detail">
        <h2 className="confirm__title" id="leave-title">
          Leave the draft?
        </h2>
        <p className="confirm__detail" id="leave-detail">
          {host
            ? 'The draft pauses until you come back, since only the host can resume it. You will need your passcode to get back in.'
            : 'The draft pauses for everyone until the host resumes it. You will need your passcode to get back in.'}
        </p>
        <form method="dialog" className="confirm__actions">
          <button type="submit" className="btn" autoFocus>
            Stay
          </button>
          <button type="button" className="btn draft__leave" onClick={onLeave}>
            Leave the draft
          </button>
        </form>
      </dialog>
    </>
  )
}

// --- the auction block (sidebar) ------------------------------------------------

/**
 * The same parts in the same places all the way through, so nothing jumps:
 * the player on the block (or a blank card the same size), the price, the
 * clock, then the opening bid and bid buttons, which are greyed out when they
 * do not apply.
 */
function Stage({
  state,
  seat,
  offset,
  players,
  send,
  opening,
  setOpening,
}: {
  state: DraftState
  seat: Seat
  offset: number
  players: Players
  send: Send
  opening: number
  setOpening: (amount: number) => void
}) {
  const { status, auction, nominator, teams } = state
  const lot = auction ? players.get(auction.player) : undefined
  const myTeam = seat.team === null ? null : teams[seat.team]
  const myTurn = status === 'nominating' && seat.team !== null && seat.team === nominator
  const running = status === 'nominating' || status === 'bidding'
  const clockTotal = auction ? state.bidSeconds : state.nominateSeconds

  return (
    <section className="stage card">
      <div className="stage__lot">{lot ? <DraftPlayerCard player={lot} /> : <EmptyLot />}</div>

      <div className="stage__panel">
        <div className="stage__bid">
          {auction ? (
            <>
              <span key={auction.amount} className="stage__amount">
                ${auction.amount}
              </span>
              <span className="stage__leader" style={teamColor(teams[auction.leader])}>
                {teams[auction.leader].name}
                {seat.team === auction.leader && ' (you)'}
              </span>
            </>
          ) : (
            <>
              <span className="stage__amount is-empty">$–</span>
              <span className="stage__leader stage__leader--none">No bids yet</span>
            </>
          )}
        </div>

        <Clock
          deadline={running ? state.deadline : null}
          frozen={status === 'paused' ? state.remaining : null}
          total={clockTotal}
          offset={offset}
        />

        {myTeam && seat.team !== null && (
          <>
            <div className={`stage__opening${myTurn ? '' : ' is-off'}`}>
              <label htmlFor="opening-bid">Opening bid</label>
              <Stepper
                id="opening-bid"
                value={opening}
                min={1}
                max={Math.max(1, myTeam.maxBid)}
                onChange={setOpening}
                disabled={!myTurn}
              />
              <span className="muted">{myTurn ? `max $${myTeam.maxBid}` : 'on your turn'}</span>
            </div>
            <BidControls team={myTeam} index={seat.team} state={state} send={send} />
          </>
        )}

        <p className="stage__next">
          <span className="stage__next-label">Up next</span>
          {state.upcoming.length === 0 ? (
            <span>–</span>
          ) : (
            state.upcoming.map((team, index) => (
              <span key={index} className="stage__next-team" style={teamColor(teams[team])}>
                {teams[team].name}
              </span>
            ))
          )}
        </p>
      </div>
    </section>
  )
}

/** Holds the place of the player card while nobody is on the block. */
function EmptyLot() {
  return (
    <div className="team draft-player draft-player--empty" style={{ '--team-color': 'transparent' } as CSSProperties}>
      <header className="team__head draft-player__head">
        <div className="team__id">
          <h3 className="draft-player__name">No one on the block</h3>
          <p className="draft-player__real-name">The next player put up shows here</p>
        </div>
        <CrownMark size={40} className="draft-player__empty-mark" />
      </header>
      <ul className="roster draft-player__roles" aria-hidden>
        {['Main', 'Secondary'].map((label) => (
          <li key={label}>
            <span className="roster__player">
              <span className="roster__name">–</span>
              <span className="roster__summoner">{label}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Seconds left, with a bar that drains and turns red near the end. Frozen
 * while paused, and a dash when no clock is running.
 */
function Clock({
  deadline,
  frozen,
  total,
  offset,
}: {
  deadline: number | null
  frozen: number | null
  total: number
  offset: number
}) {
  const left = useCountdown(deadline, offset)
  const idle = deadline === null && frozen === null
  const ms = deadline !== null ? left : (frozen ?? 0)
  const fraction = idle ? 0 : Math.min(1, ms / (total * 1000))
  const classes = ['clock', idle && 'clock--idle', deadline !== null && ms <= 3000 && 'clock--late']
  return (
    <div className={classes.filter(Boolean).join(' ')}>
      <span className="clock__seconds">{idle ? '–' : Math.ceil(ms / 1000)}</span>
      <span className="clock__bar">
        <span className="clock__fill" style={{ transform: `scaleX(${fraction})` }} />
      </span>
    </div>
  )
}

function BidControls({ team, index, state, send }: { team: DraftTeam; index: number; state: DraftState; send: Send }) {
  const auction = state.status === 'bidding' ? state.auction : null
  const lowest = auction ? auction.amount + 1 : 1
  const [typed, setCustom] = useState(lowest)
  // Stays above the current bid as others raise it.
  const custom = Math.max(typed, lowest)

  let blocked: string | null = null
  if (!auction) blocked = state.status === 'paused' && state.auction ? 'Paused until the host resumes.' : 'Bidding opens when a player is put up.'
  else if (auction.leader === index) blocked = 'You have the top bid.'
  else if (team.needed === 0) blocked = 'Your team is full.'
  else if (!team.eligible.includes(auction.player)) blocked = 'None of your open lanes fit this player.'
  else if (team.maxBid < lowest) blocked = `Your max bid is $${team.maxBid}.`

  const bid = (amount: number) => send({ type: 'bid', amount })

  return (
    <div className="bid">
      <div className="bid__quick">
        {[1, 5, 10].map((step) => {
          const amount = auction ? auction.amount + step : null
          return (
            <button
              key={step}
              type="button"
              className="btn btn--accent bid__btn"
              disabled={blocked !== null || amount === null || amount > team.maxBid}
              onClick={() => amount !== null && bid(amount)}
            >
              {amount === null ? `+$${step}` : `$${amount}`}
            </button>
          )
        })}
      </div>
      <form
        className="bid__custom"
        onSubmit={(event) => {
          event.preventDefault()
          if (blocked === null) bid(custom)
        }}
      >
        <Stepper
          id="custom-bid"
          value={custom}
          min={lowest}
          max={Math.max(lowest, team.maxBid)}
          onChange={setCustom}
          disabled={blocked !== null}
        />
        <button type="submit" className="btn" disabled={blocked !== null}>
          Bid ${custom}
        </button>
      </form>
      <p className={`bid__note${blocked ? '' : ' is-ready'}`}>{blocked ?? 'Pick a price to raise the bid.'}</p>
      <p className="bid__max">
        ${team.money} left · max bid ${team.maxBid}
      </p>
    </div>
  )
}

function Stepper({
  id,
  value,
  min,
  max,
  onChange,
  disabled = false,
}: {
  id: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
  disabled?: boolean
}) {
  const clamp = (amount: number) => Math.max(min, Math.min(max, Math.round(amount) || min))
  return (
    <span className={`stepper${disabled ? ' is-off' : ''}`}>
      <button
        type="button"
        aria-label="Less"
        onClick={() => onChange(clamp(value - 1))}
        disabled={disabled || value <= min}
      >
        −
      </button>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(clamp(Number(event.target.value)))}
      />
      <button
        type="button"
        aria-label="More"
        onClick={() => onChange(clamp(value + 1))}
        disabled={disabled || value >= max}
      >
        +
      </button>
    </span>
  )
}

// --- host -----------------------------------------------------------------------

/** Remembers whether the host left the controls folded or open. */
const DOCK_KEY = 'tok-draft-host-dock'

const STATUS_LABELS: Record<DraftState['status'], string> = {
  waiting: 'Not started',
  nominating: 'Running',
  bidding: 'Running',
  paused: 'Paused',
  done: 'Done',
}

/**
 * The host controls, folded into a block at the bottom of the sidebar (at the
 * bottom right of the screen on a narrow one). The header opens and folds the
 * 3 x 2 grid of controls.
 */
function HostDock({ state, players, send }: { state: DraftState; players: Players; send: Send }) {
  const [open, setOpen] = useState(() => localStorage.getItem(DOCK_KEY) !== 'folded')
  const toggle = () => {
    localStorage.setItem(DOCK_KEY, open ? 'folded' : 'open')
    setOpen(!open)
  }
  return (
    <section className={`host-dock${open ? ' is-open' : ''}`} aria-label="Host controls">
      <button
        type="button"
        className="host-dock__toggle"
        aria-expanded={open}
        aria-controls="host-dock-panel"
        onClick={toggle}
      >
        <span className="host-dock__label">Host controls</span>
        <span className={`host-dock__status is-${state.status}`}>{STATUS_LABELS[state.status]}</span>
        <svg className="host-dock__chevron" width="16" height="16" viewBox="0 0 16 16" aria-hidden>
          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div className="host-dock__panel" id="host-dock-panel" inert={!open}>
        <div className="host-dock__inner">
          <HostBar state={state} players={players} send={send} />
        </div>
      </div>
    </section>
  )
}

/**
 * Every move as it happens, for the host only: who put whom up, each raise,
 * each sale, and the pauses. On a test server it also has the switch for the
 * bots, which play for every captain who is not here.
 */
function DraftLogPanel({
  log,
  state,
  seat,
  offset,
  send,
}: {
  log: DraftLog | null
  state: DraftState
  seat: Seat
  offset: number
  send: Send
}) {
  const list = useRef<HTMLOListElement>(null)
  // Follows new lines unless the host has scrolled up to read older ones.
  const following = useRef(true)
  const lines = log?.lines ?? []
  const bots = log?.bots
  const myTeam = seat.team === null ? null : state.teams[seat.team]

  useLayoutEffect(() => {
    const element = list.current
    if (element && following.current) element.scrollTop = element.scrollHeight
  }, [log])

  const setBots = (on: boolean, mine: boolean) => send({ type: 'bots', on, mine })
  const botTeams = bots?.teams.map((team) => state.teams[team]) ?? []

  return (
    <section className="draft-log card" aria-label="Draft log">
      <header className="draft-log__head">
        <h2 className="draft-log__title">Draft log</h2>
        {bots?.available && (
          <div className="draft-log__bots">
            {myTeam && (
              <label className="draft-log__mine" title={`Let the bots draft for ${myTeam.name} too`}>
                <input type="checkbox" checked={bots.mine} onChange={(event) => setBots(bots.on, event.target.checked)} />
                Bot my team
              </label>
            )}
            <button
              type="button"
              className={`btn btn--sm${bots.on ? '' : ' btn--accent'}`}
              aria-pressed={bots.on}
              onClick={() => setBots(!bots.on, bots.mine)}
            >
              {bots.on ? 'Stop bots' : 'Run bots'}
            </button>
          </div>
        )}
      </header>
      {bots?.available && (
        <p className="draft-log__playing" title={botTeams.map((team) => team.name).join(', ')}>
          {botTeams.length === 0 ? (
            'Every captain is here, so the bots have no team to play.'
          ) : (
            <>
              {bots.on ? 'Bots playing ' : 'Bots would play '}
              {botTeams.map((team, index) => (
                <span key={team.id} style={teamColor(team)}>
                  {index > 0 && ', '}
                  <strong>{team.name}</strong>
                </span>
              ))}
            </>
          )}
        </p>
      )}
      <ol
        ref={list}
        className="draft-log__lines"
        onScroll={(event) => {
          const element = event.currentTarget
          following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 24
        }}
      >
        {lines.length === 0 ? (
          <li className="draft-log__empty">Moves show up here as they happen.</li>
        ) : (
          lines.map((line, index) => <LogEntry key={`${line.at}-${index}`} line={line} state={state} offset={offset} />)
        )}
      </ol>
    </section>
  )
}

function LogEntry({ line, state, offset }: { line: LogLine; state: DraftState; offset: number }) {
  const team = line.team === null ? null : state.teams[line.team]
  const time = new Date(line.at - offset).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })
  // The team's name, in its colour, where the line starts with it.
  const named = team !== null && line.text.startsWith(team.name)
  return (
    <li className={`draft-log__line is-${line.kind}`} style={team ? teamColor(team) : undefined}>
      <time className="draft-log__time">{time}</time>
      <span className="draft-log__text">
        {named ? (
          <>
            <strong>{team.name}</strong>
            {line.text.slice(team.name.length)}
          </>
        ) : (
          line.text
        )}
      </span>
    </li>
  )
}

function HostBar({ state, players, send }: { state: DraftState; players: Players; send: Send }) {
  const host = (action: Extract<ClientMessage, { type: 'host' }>['action']) => send({ type: 'host', action })
  const { status } = state
  const backup = readBackup()
  const canRestore = backup !== null && backup.sales.length > state.snapshot.sales.length
  const running = status === 'nominating' || status === 'bidding'

  // One button that starts, pauses or resumes, so the grid never changes.
  const flow =
    status === 'waiting'
      ? { label: 'Start', title: 'Start the draft', action: () => host('start'), accent: true }
      : running
        ? { label: 'Pause', title: 'Pause the clock', action: () => host('pause'), accent: false }
        : { label: 'Resume', title: 'Resume the draft', action: () => host('resume'), accent: true }

  // Every control is always here, greyed out when it does not apply, so the
  // block keeps the same shape.
  return (
    <div className="draft-host__grid">
      <button
        type="button"
        className={`btn btn--sm${flow.accent && status !== 'done' ? ' btn--accent' : ''}`}
        title={flow.title}
        disabled={status === 'done'}
        onClick={flow.action}
      >
        {flow.label}
      </button>
      <button
        type="button"
        className="btn btn--sm"
        title="Call off this auction: the same captain puts a player up again"
        disabled={!state.auction}
        onClick={() => confirm('Call off this auction? The same captain puts a player up again.') && host('cancel')}
      >
        Call off
      </button>
      <button
        type="button"
        className="btn btn--sm"
        title="Undo the last sale: the player goes back in the pool"
        disabled={state.sales.length === 0}
        onClick={() => confirm('Undo the last sale? The player goes back in the pool.') && host('undo')}
      >
        Undo sale
      </button>
      <button
        type="button"
        className="btn btn--sm"
        title={canRestore ? `Restore this browser's backup (${backup.sales.length} sold)` : 'Nothing newer to restore'}
        disabled={!canRestore}
        onClick={() =>
          canRestore &&
          confirm(`Restore this browser's backup (${backup.sales.length} sold)? It replaces the draft on the server.`) &&
          send({ type: 'restore', snapshot: backup })
        }
      >
        Restore
      </button>
      <button
        type="button"
        className="btn btn--sm"
        title="Download the results as JSON"
        disabled={state.sales.length === 0}
        onClick={() => downloadResults(state, players)}
      >
        Export
      </button>
      <button
        type="button"
        className="btn btn--sm btn--danger"
        title="Reset the whole draft"
        disabled={status === 'waiting'}
        onClick={() => {
          if (!confirm('Reset the whole draft? Every sale is wiped.')) return
          localStorage.removeItem(BACKUP_KEY)
          host('reset')
        }}
      >
        Reset
      </button>
    </div>
  )
}

function readBackup(): Snapshot | null {
  try {
    const raw = localStorage.getItem(BACKUP_KEY)
    const backup = raw ? (JSON.parse(raw) as Snapshot) : null
    return backup && Array.isArray(backup.sales) ? backup : null
  } catch {
    return null
  }
}

/** Every team, who they bought and for how much, as a file to keep. */
function downloadResults(state: DraftState, players: Players) {
  const price = new Map(state.sales.map((sale) => [sale.player, sale.amount]))
  const results = state.teams.map((team) => ({
    team: team.name,
    captain: team.captain,
    spent: team.budget - team.money,
    left: team.money,
    players: team.roster.map((id) => ({
      summonerName: id,
      name: players.get(id)?.name ?? '',
      price: price.get(id) ?? null,
      lane: ROLE_ORDER[team.lineup.indexOf(id)] ?? null,
    })),
  }))
  const blob = new Blob([JSON.stringify(results, null, 2)], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = 'draft-results.json'
  link.click()
  URL.revokeObjectURL(link.href)
}

// --- teams ----------------------------------------------------------------------

function TeamBoard({
  team,
  index,
  state,
  players,
  mine,
}: {
  team: DraftTeam
  index: number
  state: DraftState
  players: Players
  mine: boolean
}) {
  const price = new Map(state.sales.map((sale) => [sale.player, sale.amount]))
  const up = state.status === 'nominating' && state.nominator === index
  const leading = state.auction?.leader === index
  const classes = ['team', 'draft-team', up && 'is-up', leading && 'is-leading', mine && 'is-mine']

  return (
    <article className={classes.filter(Boolean).join(' ')} style={teamColor(team)}>
      <header className="team__head">
        <div className="team__id">
          <h3 className="team__name">
            {team.name}
            {mine && <span className="draft-team__you">You</span>}
          </h3>
          <p className="draft-team__status">
            {up ? 'Putting a player up' : leading ? 'Top bid' : team.needed === 0 ? 'Full' : `${team.needed} to buy`}
          </p>
        </div>
        <div className="draft-team__money">
          <span className="draft-team__cash">${team.money}</span>
          <span className="draft-team__max">{team.needed > 0 ? `max bid $${team.maxBid}` : 'done'}</span>
        </div>
      </header>
      <ul className="roster draft-team__lanes">
        {ROLE_ORDER.map((lane, slot) => {
          const id = team.lineup[slot]
          const player = id ? players.get(id) : undefined
          if (!player) {
            return (
              <li key={lane} className="is-open">
                <RoleIcon role={lane} size={20} />
                <span className="roster__player">
                  <span className="roster__name">Open</span>
                </span>
              </li>
            )
          }
          // Lane, rank emblem, Riot ID, then the price and an OP.GG link. The
          // rank's colour glows faintly from its emblem across the row.
          const tier = rankTier(player.peakRank)
          const [name, tag] = player.summonerName.split('#')
          const glow = { '--rank-color': tier ? RANK_COLORS[tier] : 'transparent' } as CSSProperties
          return (
            <li key={lane} className="draft-team__filled" style={glow}>
              <RoleIcon role={lane} size={20} />
              {tier ? (
                <img
                  className="draft-team__rank"
                  src={`/icons/ranks/${tier}.png`}
                  alt={player.peakRank}
                  title={player.peakRank}
                  width={28}
                  height={28}
                />
              ) : (
                <span className="draft-team__rank" />
              )}
              <span className="roster__player">
                <span className="roster__name">
                  <span className="draft-team__riot-id">
                    {name}
                    {tag && <span className="draft-team__tag">#{tag}</span>}
                  </span>
                  {id === team.captain && (
                    <>
                      <CrownMark size={11} className="crown-tag" />
                      <span className="sr-only">(captain)</span>
                    </>
                  )}
                </span>
              </span>
              {price.has(player.id) && <span className="draft-team__price">${price.get(player.id)}</span>}
              <a
                className="opgg-btn opgg-btn--sm"
                href={opggUrl(name, tag)}
                target="_blank"
                rel="noreferrer"
                title="OP.GG profile"
              >
                <User size={16} />
                <span className="sr-only">{name}'s OP.GG profile, opens in a new tab</span>
              </a>
            </li>
          )
        })}
      </ul>
    </article>
  )
}

// --- pool -----------------------------------------------------------------------

function Pool({
  state,
  players,
  myTeam,
  canNominate,
  onNominate,
  opening,
}: {
  state: DraftState
  players: Players
  myTeam: DraftTeam | null
  canNominate: boolean
  onNominate: (player: string) => void
  opening: number
}) {
  const [sortIndex, setSortIndex] = useState(2)
  const sort = PLAYER_SORTS[sortIndex]
  const taken = new Set(state.teams.flatMap((team) => team.roster))
  // Lanes switched on in the filter. Players who fit them are lit and move to
  // the top (mains, then secondaries, then the rest, each group in the chosen
  // sort); the others are dimmed rather than hidden.
  const [lanes, setLanes] = useState<ReadonlySet<Role>>(() => new Set(ROLE_ORDER))
  const toggleLane = (lane: Role) =>
    setLanes((current) => {
      const next = new Set(current)
      if (next.has(lane)) next.delete(lane)
      else next.add(lane)
      return next
    })
  const pool = [...players.values()]
    .filter((player) => !taken.has(player.id))
    .toSorted(sort.compare)
    .map((player) => ({ player, match: laneMatch(player, lanes) }))
    .toSorted((a, b) => MATCH_ORDER[a.match] - MATCH_ORDER[b.match])

  return (
    <section className="draft__section">
      <header className="page__head">
        <h2 className="page__title">
          Pool <span className="draft__count">{pool.length} left</span>
        </h2>
        <div className="pool__tools">
          <div className="lane-filter" role="group" aria-label="Show players for these lanes">
            {ROLE_ORDER.map((lane) => (
              <button
                key={lane}
                type="button"
                className="lane-filter__btn"
                aria-pressed={lanes.has(lane)}
                onClick={() => toggleLane(lane)}
              >
                <RoleIcon role={lane} size={22} />
              </button>
            ))}
          </div>
          <button type="button" className="btn sort-btn" onClick={() => setSortIndex((sortIndex + 1) % PLAYER_SORTS.length)}>
            <span className="sr-only">Sort by: </span>
            {sort.label}
          </button>
        </div>
      </header>
      {pool.length === 0 ? (
        <p className="muted">Everyone has been drafted.</p>
      ) : (
        <div className="pool">
          {pool.map(({ player, match }) => {
            const fits = myTeam ? myTeam.eligible.includes(player.id) : true
            const onBlock = state.auction?.player === player.id
            return (
              <PoolCard
                key={player.id}
                player={player}
                blocked={!fits}
                match={match}
                onBlock={onBlock}
                canBet={myTeam !== null}
                onNominate={canNominate && fits ? () => onNominate(player.id) : undefined}
                opening={opening}
              />
            )
          })}
        </div>
      )}
    </section>
  )
}

/** How well a player fits the lanes switched on; Fill counts as every lane. */
type LaneMatch = 'main' | 'secondary' | 'none'

const MATCH_ORDER: Record<LaneMatch, number> = { main: 0, secondary: 1, none: 2 }

function laneMatch(player: DraftPlayer, lanes: ReadonlySet<Role>): LaneMatch {
  const on = (role: DraftRole | null) => role !== null && (role === 'fill' ? lanes.size > 0 : lanes.has(role))
  if (on(player.mainRole)) return 'main'
  if (on(player.secondaryRole)) return 'secondary'
  return 'none'
}

function PoolCard({
  player,
  blocked,
  match,
  onBlock,
  canBet,
  onNominate,
  opening,
}: {
  player: DraftPlayer
  blocked: boolean
  match: LaneMatch
  onBlock: boolean
  /** Whether this page drafts for a team; the host alone has no bet button. */
  canBet: boolean
  onNominate?: () => void
  opening: number
}) {
  const tier = rankTier(player.peakRank)
  const [name, tag] = player.summonerName.split('#')
  // The rank's colour glows out from its emblem, as on the Rosters cards.
  const glow = { '--rank-color': tier ? RANK_COLORS[tier] : 'var(--text-dim)' } as CSSProperties
  const classes = [
    'pool-card',
    blocked && 'is-blocked',
    match === 'secondary' && 'is-secondary-match',
    match === 'none' && 'is-filtered-out',
    onBlock && 'is-on-block',
    onNominate && 'is-pickable',
  ]
  // Why the bet button is off, when it is.
  const betHint = onBlock
    ? 'On the block'
    : blocked
      ? 'No open lane for you'
      : 'You can bet when it is your turn to nominate'

  return (
    <div className={classes.filter(Boolean).join(' ')} style={glow}>
      {/* Rank emblem, main role, secondary role, left to right. */}
      <span className="pool-card__badges">
        {tier ? (
          <img className="pool-card__rank" src={`/icons/ranks/${tier}.png`} alt={player.peakRank} width={72} height={72} />
        ) : (
          <span className="pool-card__rank" />
        )}
        <RoleChip role={player.mainRole} />
        <RoleChip role={player.secondaryRole} />
      </span>
      <span className="pool-card__who">
        <span className="pool-card__name">
          {name}
          {tag && <span className="pool-card__tag">#{tag}</span>}
        </span>
        {player.name && <span className="pool-card__real">{player.name}</span>}
        {blocked && <span className="pool-card__note">No open lane for you</span>}
        {onBlock && <span className="pool-card__note pool-card__note--live">On the block</span>}
      </span>
      <span className="pool-card__actions">
        <a className="opgg-btn" href={opggUrl(name, tag)} target="_blank" rel="noreferrer" title="OP.GG profile">
          <User size={22} />
          <span className="sr-only">{name}'s OP.GG profile, opens in a new tab</span>
        </a>
        {canBet && (
          <HoldToBet onConfirm={onNominate} hint={betHint} label={`Bet $${opening} on ${name}: hold for 1 second`} />
        )}
      </span>
    </div>
  )
}

const HOLD_MS = 1000

/**
 * A bet has to be held for one second, so a stray click can never put a
 * player up. The fill is driven from script rather than a CSS animation, so it
 * still shows (and still takes a second) when motion is reduced.
 */
function HoldToBet({
  onConfirm,
  hint,
  label,
}: {
  /** Missing when the bet is not allowed right now. */
  onConfirm?: () => void
  hint: string
  label: string
}) {
  const button = useRef<HTMLButtonElement>(null)
  // The bet fires from a timer; the animation frames only draw the fill.
  const timer = useRef<number | null>(null)
  const frame = useRef<number | null>(null)
  const [holding, setHolding] = useState(false)
  const allowed = onConfirm !== undefined

  const setFill = (fraction: number) => button.current?.style.setProperty('--hold', String(fraction))
  const clear = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    timer.current = null
    frame.current = null
    setFill(0)
  }
  const stop = () => {
    clear()
    setHolding(false)
  }
  const start = () => {
    if (!onConfirm || timer.current !== null) return
    const began = performance.now()
    setHolding(true)
    const draw = () => {
      setFill(Math.min((performance.now() - began) / HOLD_MS, 1))
      frame.current = requestAnimationFrame(draw)
    }
    frame.current = requestAnimationFrame(draw)
    timer.current = window.setTimeout(() => {
      stop()
      onConfirm()
    }, HOLD_MS)
  }

  // Let go if the turn ends mid-hold, and stop everything when the card goes away.
  useEffect(() => {
    if (!allowed) clear()
  }, [allowed])
  useEffect(() => clear, [])

  return (
    <button
      ref={button}
      type="button"
      className={`hold-bet${holding && allowed ? ' is-holding' : ''}`}
      disabled={!allowed}
      title={allowed ? 'Hold for 1 second to bet' : hint}
      aria-label={label}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        start()
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onKeyDown={(event) => {
        if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
          event.preventDefault()
          start()
        }
      }}
      onKeyUp={(event) => {
        if (event.key === ' ' || event.key === 'Enter') stop()
      }}
      onBlur={stop}
      onContextMenu={(event) => event.preventDefault()}
    >
      <span className="hold-bet__fill" aria-hidden />
      <span className="hold-bet__label" aria-hidden>
        Bet
      </span>
    </button>
  )
}

function RoleChip({ role }: { role: DraftRole | null }) {
  if (!role) return null
  return (
    <span className="role-chip" title={DRAFT_ROLE_LABELS[role]}>
      {role === 'fill' ? <FillIcon /> : <RoleIcon role={role} size={26} />}
      <span className="sr-only">{DRAFT_ROLE_LABELS[role]}</span>
    </span>
  )
}

// --- sold -----------------------------------------------------------------------

function SoldList({ state, players }: { state: DraftState; players: Players }) {
  if (state.sales.length === 0) return null
  return (
    <section className="draft__section">
      <header className="page__head">
        <h2 className="page__title">Sold</h2>
      </header>
      <ol className="sold">
        {state.sales
          .map((sale, index) => ({ sale, index }))
          .reverse()
          .map(({ sale, index }) => {
            const player = players.get(sale.player)
            const team = state.teams[sale.team]
            return (
              <li key={index} style={teamColor(team)}>
                <span className="sold__pick">{index + 1}</span>
                <span className="sold__name">{player ? riotName(player) : sale.player}</span>
                <span className="sold__team">{team.name}</span>
                <span className="sold__price">${sale.amount}</span>
              </li>
            )
          })}
      </ol>
    </section>
  )
}

function Toast({ message }: { message: string }) {
  const [shown, setShown] = useState(true)
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(false), 4000)
    return () => window.clearTimeout(timer)
  }, [])
  if (!shown) return null
  return (
    <p className="toast" role="alert">
      {message}
    </p>
  )
}

// --- helpers --------------------------------------------------------------------

const teamColor = (team: DraftTeam) => ({ '--team-color': team.color }) as CSSProperties

/** The name without its #tag. */
const riotName = (player: DraftPlayer) => player.summonerName.split('#')[0]
