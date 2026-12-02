# Tournament of Kings: working notes

Read README.md for the stack, data flow, deploy and admin setup. This file
holds the design decisions behind the current UI and what is still open, so a
new session can pick up where the last one stopped.

## Running it locally

- `cargo run` in `backend/` (API on :8080), `npm run dev` in `frontend/`
  (http://localhost:5173, proxies `/api` to :8080). Without the API the pages
  show a load error.
- After UI changes, give the user the localhost link to check.
- Checks: `npx tsc -b` and `npx oxlint src` in `frontend/`. There are no
  automated UI tests. Changes have been checked by driving headless Chrome over
  the DevTools protocol (load page, hover and click the crown, screenshot at
  1440, 1067, 768 and 390px wide, and measure element positions).
- `backend/data/*.json` is the live tournament and ships on push. As of
  2026-12-01 it holds placeholder test data (pro teams like T1 and BLG, with
  results), pushed on purpose by the user, who will replace it with the real
  teams.

## Landing page (`/`, `TournamentPage.tsx`)

A single centred column: the tournament name, then a crown on a pedestal, then
one line below it.

- **Title**: `data.name` in the display font (Marcellus), gold gradient, one
  line on desktop and wrapping on phones. It is sized with container units
  (`cqi`) so it always fits. Letter spacing is the font's tight setting plus
  4px, which the user asked for twice.
- **Crown**: a flat SVG (`CrownArt`) inside a `<button>` (`CrownButton`), with
  CSS pedestal blocks under it. The crown is not real 3D; doing that would mean
  three.js and a `.glb` model.
  - Hover (mouse only): one squash-and-hop (`crownHop`) that starts on the
    first frame, plus a halo pulse.
  - First click: a higher leap with a full Y-axis turn (`crownLeap`). This
    reveals the header nav links and the start time under the crown, and they
    stay revealed.
  - Later clicks: the hop plus gold confetti (`makeBurst`, `.confetti`), which
    is skipped under `prefers-reduced-motion`.
  - Three nested animation layers (idle float on the button, hop/leap on
    `.hero__crown-hop`, the ground shadow as a sibling) so no two animations
    write the same `transform`.
- **Reveal state** lives in `Layout` (`useState`, deliberately not persisted)
  and reaches pages through the router outlet (`useCrownNav` in `src/nav.ts`).
  A refresh resets it so the crown can be clicked again, by the user's request.
  Routes other than `/` always show the nav.
- **Under the crown**: "Click your crown" ("Tap" on touch screens) before the
  first click, then the start time as one gold line, for example
  `SATURDAY JANUARY 9 2027 @ 9:00 AM PST`. It is shown in the viewer's own
  timezone.
- **Removed at the user's request**: season labels, tagline, status/format
  pills, the "Jump in" link cards, the divider under the hero, and the
  Starts/Format facts. The facts box only renders Where/At stake when they are
  set.

## Header (`Layout.tsx`)

- A three-column grid with the crown logo (a link home) on the exact centre
  line: **Info · Rosters | crown | Standings · Admin**.
- "Standings" is the `/bracket` route. "Admin" only appears in dev
  (`ADMIN_AVAILABLE`), so production has Standings alone on the right.
- There is no hamburger menu; all links fit at phone width.
- Nav items are defined in `src/nav.ts` (`NAV_LEFT`, `NAV_RIGHT`).

## Standings (`/bracket`, `BracketPage.tsx`)

- The title is "The Road to the Crown" only (`page__title--lg`), with no
  eyebrow or format line.
- Group tables have no rank column. Numeric headers use `th.table__num` so they
  centre over their figures; `.table th` left-aligns everything else.
- The label for a finished match is "Complete", not "Final", which reads as the
  bracket's final match (`MATCH_STATE_LABELS` in `types.ts`, shared with
  admin).
- Champion slot: it is its own column with a hidden header the same height as
  the round headers, so it centres exactly on the final. Before there is a
  champion it shows a dashed box with "To be crowned". Once there is one, it
  shows a solid gold frame, a "Champion" banner and the winner's compact
  `TeamCard`, with the record counted from bracket results
  (`withBracketRecord`: completed series won and lost across groups and
  knockout).
- `TeamCard` (`components/TeamCard.tsx`) is shared with the Rosters page; its
  `compact` prop gives the smaller version.

## Open ideas (not decided)

- A true 3D crown (three.js / react-three-fiber with a model file).
- The start time could be fixed to Pacific time instead of the viewer's
  timezone.
- The date could use a handwritten script font instead of the display font
  ("gold scrawl" was read as the title's gold display face).
- The Rosters page W–L still uses the stored record; it could count bracket
  results like the champion card does.
- The reference look the user shared at the start is a light, grid-lined
  "studio" landing page with a product object on a plinth. The current site
  stays dark and gold.
