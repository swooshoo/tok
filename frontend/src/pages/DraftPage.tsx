import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react'

import { DraftPlayerCard, FillIcon } from '../components/DraftPlayerCard'
import { CrownMark } from '../components/icons'
import { RoleIcon } from '../components/RoleIcon'
import {
  BACKUP_KEY,
  useCountdown,
  useDraft,
  type ClientMessage,
  type DraftState,
  type DraftTeam,
  type Notice,
  type Seat,
  type Snapshot,
} from '../draft'
import { PLAYER_SORTS } from '../players'
import { DRAFT_ROLE_LABELS, ROLE_ORDER, rankTier, type DraftPlayer, type DraftRole } from '../types'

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
      seat={draft.seat}
      offset={draft.offset}
      connected={draft.connection === 'open'}
      notice={draft.notice}
      send={draft.send}
      join={draft.join}
      refusal={draft.refusal}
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
  seat,
  offset,
  connected,
  notice,
  send,
  join,
  refusal,
  leave,
}: {
  state: DraftState
  seat: Seat
  offset: number
  connected: boolean
  notice: Notice | null
  send: Send
  join: (code: string) => void
  refusal: string | null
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

  return (
    <div className="shell draft">
      <header className="page__head draft__head">
        <h1 className="page__title">The Draft</h1>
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
          <button type="button" className="btn btn--sm" onClick={leave}>
            Leave
          </button>
        </div>
      </header>

      <Stage
        state={state}
        seat={seat}
        offset={offset}
        players={players}
        send={send}
        opening={opening}
        setOpening={setOpening}
      />

      {seat.host ? (
        <HostBar state={state} players={players} send={send} />
      ) : (
        <HostJoin join={join} refusal={refusal} />
      )}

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

      {notice && <Toast key={notice.id} message={notice.message} />}
    </div>
  )
}

// --- the auction block ----------------------------------------------------------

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
  const lastSale = state.sales.at(-1)
  const nominatingTeam = nominator === null ? null : teams[nominator]
  const myTeam = seat.team === null ? null : teams[seat.team]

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
    if (seat.team === nominator) detail = 'Choose someone from the pool below. You open the bidding.'
  } else {
    title = 'Bidding'
  }

  return (
    <section className="stage card" aria-live="polite">
      <div className="stage__lot">
        {lot ? (
          <DraftPlayerCard player={lot} />
        ) : lastSale && status !== 'waiting' ? (
          <LastSale state={state} players={players} />
        ) : (
          <div className="stage__empty">
            <CrownMark size={46} />
          </div>
        )}
      </div>

      <div className="stage__panel">
        <p className="eyebrow">
          {status === 'bidding' || (status === 'paused' && auction) ? 'On the block' : 'The draft'}
        </p>
        <h2 className="stage__title">{title}</h2>
        {detail && <p className="stage__detail">{detail}</p>}

        {auction && (
          <div className="stage__bid">
            <span key={auction.amount} className="stage__amount">
              ${auction.amount}
            </span>
            <span className="stage__leader" style={teamColor(teams[auction.leader])}>
              {teams[auction.leader].name}
              {seat.team === auction.leader && ' (you)'}
            </span>
          </div>
        )}

        {status === 'nominating' && (
          <Clock deadline={state.deadline} total={state.nominateSeconds} offset={offset} />
        )}
        {status === 'bidding' && <Clock deadline={state.deadline} total={state.bidSeconds} offset={offset} />}
        {status === 'paused' && state.remaining !== null && (
          <p className="stage__frozen">{Math.ceil(state.remaining / 1000)} seconds left when it resumes</p>
        )}

        {status === 'bidding' && auction && myTeam && seat.team !== null && (
          <BidControls team={myTeam} index={seat.team} state={state} send={send} />
        )}

        {status === 'nominating' && seat.team === nominator && myTeam && (
          <div className="stage__opening">
            <label htmlFor="opening-bid">Opening bid</label>
            <Stepper id="opening-bid" value={opening} min={1} max={myTeam.maxBid} onChange={setOpening} />
            <span className="muted">max ${myTeam.maxBid}</span>
          </div>
        )}

        {state.upcoming.length > 0 && status !== 'done' && (
          <p className="stage__next">
            <span className="stage__next-label">Up next</span>
            {state.upcoming.map((team, index) => (
              <span key={index} className="stage__next-team" style={teamColor(teams[team])}>
                {teams[team].name}
              </span>
            ))}
          </p>
        )}
      </div>
    </section>
  )
}

function LastSale({ state, players }: { state: DraftState; players: Players }) {
  const sale = state.sales.at(-1)
  const player = sale && players.get(sale.player)
  if (!sale || !player) return null
  const team = state.teams[sale.team]
  return (
    <div className="stage__sold">
      <p className="eyebrow">Last sold</p>
      <p className="stage__sold-name">{riotName(player)}</p>
      <p className="stage__sold-to" style={teamColor(team)}>
        to {team.name} for <strong>${sale.amount}</strong>
      </p>
    </div>
  )
}

/** Seconds left, with a bar that drains and turns red near the end. */
function Clock({ deadline, total, offset }: { deadline: number | null; total: number; offset: number }) {
  const ms = useCountdown(deadline, offset)
  const fraction = Math.min(1, ms / (total * 1000))
  return (
    <div className={`clock${ms <= 3000 ? ' clock--late' : ''}`}>
      <span className="clock__seconds">{Math.ceil(ms / 1000)}</span>
      <span className="clock__bar">
        <span className="clock__fill" style={{ transform: `scaleX(${fraction})` }} />
      </span>
    </div>
  )
}

function BidControls({ team, index, state, send }: { team: DraftTeam; index: number; state: DraftState; send: Send }) {
  const auction = state.auction!
  const lowest = auction.amount + 1
  const [typed, setCustom] = useState(lowest)
  // Stays above the current bid as others raise it.
  const custom = Math.max(typed, lowest)

  let blocked: string | null = null
  if (auction.leader === index) blocked = 'You have the top bid.'
  else if (team.needed === 0) blocked = 'Your team is full.'
  else if (!team.eligible.includes(auction.player)) blocked = 'None of your open lanes fit this player.'
  else if (team.maxBid < lowest) blocked = `Your max bid is $${team.maxBid}.`

  const bid = (amount: number) => send({ type: 'bid', amount })

  return (
    <div className="bid">
      {blocked ? (
        <p className="bid__blocked">{blocked}</p>
      ) : (
        <>
          <div className="bid__quick">
            {[1, 5, 10].map((step) => {
              const amount = auction.amount + step
              return (
                <button
                  key={step}
                  type="button"
                  className="btn btn--accent bid__btn"
                  disabled={amount > team.maxBid}
                  onClick={() => bid(amount)}
                >
                  ${amount}
                </button>
              )
            })}
          </div>
          <form
            className="bid__custom"
            onSubmit={(event) => {
              event.preventDefault()
              bid(custom)
            }}
          >
            <Stepper id="custom-bid" value={custom} min={lowest} max={team.maxBid} onChange={setCustom} />
            <button type="submit" className="btn">
              Bid ${custom}
            </button>
          </form>
        </>
      )}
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
}: {
  id: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}) {
  const clamp = (amount: number) => Math.max(min, Math.min(max, Math.round(amount) || min))
  return (
    <span className="stepper">
      <button type="button" aria-label="Less" onClick={() => onChange(clamp(value - 1))} disabled={value <= min}>
        −
      </button>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(clamp(Number(event.target.value)))}
      />
      <button type="button" aria-label="More" onClick={() => onChange(clamp(value + 1))} disabled={value >= max}>
        +
      </button>
    </span>
  )
}

// --- host -----------------------------------------------------------------------

function HostBar({ state, players, send }: { state: DraftState; players: Players; send: Send }) {
  const host = (action: Extract<ClientMessage, { type: 'host' }>['action']) => send({ type: 'host', action })
  const { status } = state
  const backup = readBackup()
  const canRestore = backup !== null && backup.sales.length > state.snapshot.sales.length

  return (
    <div className="admin-bar draft-host">
      <span className="draft-host__label">Host</span>
      {status === 'waiting' && (
        <button type="button" className="btn btn--accent btn--sm" onClick={() => host('start')}>
          Start the draft
        </button>
      )}
      {(status === 'nominating' || status === 'bidding') && (
        <button type="button" className="btn btn--sm" onClick={() => host('pause')}>
          Pause
        </button>
      )}
      {status === 'paused' && (
        <button type="button" className="btn btn--accent btn--sm" onClick={() => host('resume')}>
          Resume
        </button>
      )}
      {state.auction && (
        <button
          type="button"
          className="btn btn--sm"
          onClick={() => confirm('Call off this auction? The same captain puts a player up again.') && host('cancel')}
        >
          Call off auction
        </button>
      )}
      {state.sales.length > 0 && (
        <button
          type="button"
          className="btn btn--sm"
          onClick={() => confirm('Undo the last sale? The player goes back in the pool.') && host('undo')}
        >
          Undo last sale
        </button>
      )}
      {canRestore && (
        <button
          type="button"
          className="btn btn--sm"
          onClick={() =>
            confirm(`Restore this browser's backup (${backup.sales.length} sold)? It replaces the draft on the server.`) &&
            send({ type: 'restore', snapshot: backup })
          }
        >
          Restore backup
        </button>
      )}
      <span className="draft-host__spacer" />
      {state.sales.length > 0 && (
        <button type="button" className="btn btn--sm" onClick={() => downloadResults(state, players)}>
          Download results
        </button>
      )}
      {status !== 'waiting' && (
        <button
          type="button"
          className="btn btn--sm btn--danger"
          onClick={() => {
            if (!confirm('Reset the whole draft? Every sale is wiped.')) return
            localStorage.removeItem(BACKUP_KEY)
            host('reset')
          }}
        >
          Reset
        </button>
      )}
    </div>
  )
}

/** A captain who is also the host adds the host code here. */
function HostJoin({ join, refusal }: { join: (code: string) => void; refusal: string | null }) {
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  if (!open) {
    return (
      <p className="draft-host-join">
        <button type="button" className="draft-host-join__link" onClick={() => setOpen(true)}>
          Hosting? Add the host code
        </button>
      </p>
    )
  }
  return (
    <form
      className="draft-host-join"
      onSubmit={(event) => {
        event.preventDefault()
        if (code.trim()) join(code.trim())
      }}
    >
      <input
        type="password"
        aria-label="Host code"
        placeholder="Host code"
        autoComplete="off"
        value={code}
        onChange={(event) => setCode(event.target.value)}
      />
      <button type="submit" className="btn btn--sm">
        Add
      </button>
      {refusal && <span className="draft-host-join__error">{refusal}</span>}
    </form>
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
          return (
            <li key={lane} className={player ? undefined : 'is-open'}>
              <RoleIcon role={lane} size={20} />
              <span className="roster__player">
                <span className="roster__name">
                  {player ? riotName(player) : 'Open'}
                  {id === team.captain && (
                    <>
                      <CrownMark size={11} className="crown-tag" />
                      <span className="sr-only">(captain)</span>
                    </>
                  )}
                </span>
                {player && <span className="roster__summoner">{player.name}</span>}
              </span>
              {id && price.has(id) && <span className="draft-team__price">${price.get(id)}</span>}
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
  const pool = [...players.values()].filter((player) => !taken.has(player.id)).toSorted(sort.compare)

  return (
    <section className="draft__section">
      <header className="page__head">
        <h2 className="page__title">
          Pool <span className="draft__count">{pool.length} left</span>
        </h2>
        <button type="button" className="btn sort-btn" onClick={() => setSortIndex((sortIndex + 1) % PLAYER_SORTS.length)}>
          <span className="sr-only">Sort by: </span>
          {sort.label}
        </button>
      </header>
      {pool.length === 0 ? (
        <p className="muted">Everyone has been drafted.</p>
      ) : (
        <div className="pool">
          {pool.map((player) => {
            const fits = myTeam ? myTeam.eligible.includes(player.id) : true
            const onBlock = state.auction?.player === player.id
            return (
              <PoolCard
                key={player.id}
                player={player}
                blocked={!fits}
                onBlock={onBlock}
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

function PoolCard({
  player,
  blocked,
  onBlock,
  onNominate,
  opening,
}: {
  player: DraftPlayer
  blocked: boolean
  onBlock: boolean
  onNominate?: () => void
  opening: number
}) {
  const tier = rankTier(player.peakRank)
  const classes = ['pool-card', blocked && 'is-blocked', onBlock && 'is-on-block', onNominate && 'is-pickable']
  const body = (
    <>
      {tier ? (
        <img className="pool-card__rank" src={`/icons/ranks/${tier}.png`} alt="" width={44} height={44} />
      ) : (
        <span className="pool-card__rank" />
      )}
      <span className="pool-card__who">
        <span className="pool-card__name">{riotName(player)}</span>
        <span className="pool-card__real">
          {player.name}
          {player.name && ' · '}
          {player.peakRank}
        </span>
      </span>
      <span className="pool-card__roles">
        <RoleChip role={player.mainRole} />
        <RoleChip role={player.secondaryRole} />
      </span>
      {onNominate && <span className="pool-card__action">Put up for ${opening}</span>}
      {blocked && <span className="pool-card__note">No open lane for you</span>}
      {onBlock && <span className="pool-card__note pool-card__note--live">On the block</span>}
    </>
  )

  return onNominate ? (
    <button type="button" className={classes.filter(Boolean).join(' ')} onClick={onNominate}>
      {body}
    </button>
  ) : (
    <div className={classes.filter(Boolean).join(' ')}>{body}</div>
  )
}

function RoleChip({ role }: { role: DraftRole | null }) {
  if (!role) return null
  return (
    <span className="role-chip" title={DRAFT_ROLE_LABELS[role]}>
      {role === 'fill' ? <FillIcon /> : <RoleIcon role={role} size={18} />}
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
