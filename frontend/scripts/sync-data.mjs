// Copies the tournament data into the frontend's public/ folder so a static
// build can publish it alongside the bundle. Runs automatically before
// `npm run build` (see the "prebuild" script in package.json).
//
// backend/data/*.json stays the single source of truth; this only ever copies
// out of it, never back.

import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const from = join(here, '..', '..', 'backend', 'data')
const to = join(here, '..', 'public', 'data')
const FILES = ['tournament.json', 'teams.json', 'bracket.json']

await mkdir(to, { recursive: true })
for (const file of FILES) {
  await copyFile(join(from, file), join(to, file))
}
console.log(`sync-data: copied ${FILES.length} files into public/data`)
