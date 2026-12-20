// Everyone who signed up, from backend/data/players.csv. The file is bundled
// into the site, so the pages need no request for it: saving it updates the
// dev site straight away, and pushing it updates the published one.

import csv from '../../backend/data/players.csv?raw'
import { RANK_COLORS, rankTier, type DraftPlayer, type DraftRole } from './types'

/** Ways people write each lane, lower case. */
const ROLE_NAMES: Record<DraftRole, string[]> = {
  top: ['top'],
  jungle: ['jungle', 'jungler', 'jg', 'jng'],
  mid: ['mid', 'middle'],
  bot: ['bot', 'bottom', 'adc'],
  support: ['support', 'supp', 'sup'],
  fill: ['fill', 'any', 'flex'],
}

/** Columns may come in any order. Extra ones are ignored. */
const COLUMNS = {
  name: 'name',
  summonerName: 'summoner name',
  peakRank: 'peak rank',
  mainRole: 'main role',
  secondaryRole: 'secondary role',
  reserve: 'reserve',
}

export const PLAYERS: DraftPlayer[] = readPlayers(csv)

type Compare = (a: DraftPlayer, b: DraftPlayer) => number

const RANK_ORDER = Object.keys(RANK_COLORS)

/** Unranked comes out as -1, below everyone. */
const rankIndex = (player: DraftPlayer) => RANK_ORDER.indexOf(rankTier(player.peakRank) ?? '')

const byName: Compare = (a, b) => a.summonerName.localeCompare(b.summonerName)

export type PlayerSort = 'rank' | 'name'

/** The ways to list players, in the order the sort switch shows them. */
export const PLAYER_SORTS: Record<PlayerSort, { label: string; compare: Compare }> = {
  rank: { label: 'Rank', compare: (a, b) => rankIndex(a) - rankIndex(b) || byName(a, b) },
  name: { label: 'Name', compare: byName },
}

function readPlayers(text: string): DraftPlayer[] {
  const [header = [], ...rows] = parseCsv(text)
  const names = header.map((name) => name.toLowerCase())
  const column = (name: string) => {
    const index = names.indexOf(name)
    if (index === -1) console.warn(`players.csv has no "${name}" column`)
    return index
  }
  const at = {
    name: column(COLUMNS.name),
    summonerName: column(COLUMNS.summonerName),
    peakRank: column(COLUMNS.peakRank),
    mainRole: column(COLUMNS.mainRole),
    secondaryRole: column(COLUMNS.secondaryRole),
    reserve: column(COLUMNS.reserve),
  }

  return rows
    .filter((row) => row[at.summonerName])
    .map((row, index) => {
      const summonerName = row[at.summonerName] ?? ''
      return {
        id: `${index}-${summonerName}`,
        name: row[at.name] ?? '',
        summonerName,
        peakRank: row[at.peakRank] || 'Unranked',
        mainRole: readRole(row[at.mainRole], summonerName),
        secondaryRole: readRole(row[at.secondaryRole], summonerName),
        isReserve: row[at.reserve]?.toLowerCase() === 'yes',
      }
    })
}

function readRole(text: string | undefined, player: string): DraftRole | null {
  if (!text) return null
  const wanted = text.toLowerCase()
  for (const [role, names] of Object.entries(ROLE_NAMES)) {
    if (names.includes(wanted)) return role as DraftRole
  }
  console.warn(`players.csv: "${text}" is not a role (${player})`)
  return null
}

/** Splits CSV into trimmed cells. Handles quoted cells and Excel's BOM. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false

  const endCell = () => {
    row.push(cell.trim())
    cell = ''
  }
  const endRow = () => {
    endCell()
    if (row.some(Boolean)) rows.push(row)
    row = []
  }

  const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]
    if (quoted) {
      if (char !== '"') cell += char
      else if (source[i + 1] === '"') {
        cell += '"'
        i += 1
      } else quoted = false
    } else if (char === '"') quoted = true
    else if (char === ',') endCell()
    else if (char === '\n') endRow()
    else cell += char
  }
  endRow()
  return rows
}

/** Everyone plays on the North American server, where NA1 is the default tag. */
export function opggUrl(riotName: string, tag = 'NA1') {
  const path = `${encodeURIComponent(riotName)}-${encodeURIComponent(tag)}`
  return `https://op.gg/lol/summoners/na/${path}`
}
