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

## Font

Figtree everywhere, headings included. The user asked for Discord's gg sans,
which is not licensed for other sites, and chose to keep Figtree as the match.
Both `--display` and `--body` in `styles.css` are set to it.

## Landing page (`/`, `TournamentPage.tsx`)

A single centred column: the tournament name, then a crown on a pedestal, then
one line below it.

- **Title**: `data.name` in Figtree, gold gradient, one
  line on desktop and wrapping on phones. It is sized with container units
  (`cqi`) so it always fits. Letter spacing is a tight setting plus 4px, which
  the user asked for twice.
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
  line: **Info · Rosters | crown | Standings · Draft · Admin**.
- "Standings" is the `/bracket` route. "Admin" only appears in dev
  (`ADMIN_AVAILABLE`), so production has Standings · Draft on the right.
- There is no hamburger menu; all links fit at phone width.
- Nav items are defined in `src/nav.ts` (`NAV_LEFT`, `NAV_RIGHT`).

## Standings (`/bracket`, `BracketPage.tsx`)

- The title is "The Road to the Crown" only (`page__title--lg`), with no
  eyebrow or format line.
- The Swiss stage (`SwissBoard`) replaced the two groups on 2026-12-06: six
  teams, three Bo1 rounds, top four to Bo3 semifinals (1v4, 2v3). The point is
  that every team plays at least three matches. It is drawn as a flow chart,
  with a column per round, a Result column, and a line following each team
  (gold after a win, grey after a loss). Hovering or clicking a team picks out
  its route. The records above each match ("1–0 vs 0–1") were removed at the
  user's request. Under 900px only the team tags show, so the chart never scrolls.
- The data is `swiss` (rounds) and `rounds` (knockout) in `bracket.json`; the
  logic is `src/swiss.ts`. Ties at the cut show as tied until the semifinals
  are filled in. Pairings are set by hand in admin.
- Tie-breaks: head-to-head, then KPIs such as gold difference at 15 minutes
  (the user's ruling). They are `notes` in `bracket.json`, shown by an info
  button (`InfoTip`) on the "Out" row of the Result column. This replaced the
  Tie-breaks section at the bottom of the page.
- Knockout cards are joined by `FlowLines`, which the Swiss chart also uses.
- The label for a finished match is "Complete", not "Final", which reads as the
  bracket's final match (`MATCH_STATE_LABELS` in `types.ts`, shared with
  admin).
- Champion slot: it is its own column with a hidden header the same height as
  the round headers, so it centres exactly on the final. Before there is a
  champion it shows a dashed box with "To be crowned". Once there is one, it
  shows a solid gold frame, a "Champion" banner and the winner's compact
  `TeamCard`, with the record counted from bracket results
  (`withBracketRecord`: completed series won and lost across Swiss and
  knockout).
- `TeamCard` (`components/TeamCard.tsx`) is shared with the Rosters page; its
  `compact` prop gives the smaller version.

## Rosters (`/rosters`, `RostersPage.tsx`)

- "Teams" (the six teams, each framed in its own colour), a divider, then
  "Players" and "Reserves". All three have the same header and are three cards
  across (two under 960px, one under 720px). The "Rosters" eyebrow, the intro
  blurb and the team and player counts were removed at the user's request.
- The sort button by "Players" cycles name (the default), rank from low to
  high, then main role from top to support with fill last. It sorts the
  reserves too (`PLAYER_SORTS` in `src/players.ts`).
- Player cards (`DraftPlayerCard`) reuse the team card's `.team` styles at the
  user's request. The banner has the summoner name, the name, and the peak
  rank's emblem top right with its colour glowing out from it. Main and
  secondary role share the row below. The rank is shown by its emblem
  alone: the text under it and the abbreviations (D2, P4) were removed at the
  user's request. The whole card links to the player's op.gg page.
- Players come from `backend/data/players.csv`, read by `src/players.ts` and
  bundled into the site (no API route). The user wants this one file to feed
  both this grid and the later draft page. As of 2026-12-06 it
  holds the real sign-ups: 30 players (six teams of five) and 3 reserves, who
  get their own section. The sign-up form's dates, comments and current rank
  were left out on purpose, and last names cut to initials, because the whole
  file is published.

## Draft (`/draft`, `DraftPage.tsx`)

Built 2026-12-15. README "The live draft" has the rules and the Render steps.

- The server owns everything (`backend/src/draft.rs` for rules,
  `routes/draft.rs` for the WebSocket at `/api/draft/ws`); the page only shows
  state and sends clicks. Reserves are left out, so the pool is the 24
  non-captains.
- User's choices: captains and host only (no spectators, nothing sent before a
  passcode); **safe lock** (a bid must fit an open lane, and the server
  checks with a bipartite matching that every team can still fill five lanes);
  lowest-ranked captain nominates first, snake order; a missed nomination
  **pauses** until the host resumes.
- Passcodes are in `[draft]` of `secrets.toml`, never committed and never to be
  read or printed. The local file has test codes (`host-test`, `ben-test`,
  `aaron-test`, `elliot-test`, `preston-test`, `eliot-test`, `alan-test`) that
  the user should replace before the real draft.
- `data/draft.json`: captains in first-round order (Ben, Aaron, Elliot,
  Preston, Eliot, Alan), budgets Platinum $200 / Emerald $190 / Diamond $175
  (proposed, not yet confirmed by the user), 20 s to nominate, 10 s bid clock.
  Team names are placeholders ("Team Ben").
- Production: a second Render service with `TOK_MODE=draft` (no admin, no
  data), passcodes as a Secret File, and `VITE_DRAFT_URL` on the static site.
  The host's browser keeps a backup (`tok-draft-backup` in localStorage) with a
  Restore button, because Render's disk is wiped on sleep or redeploy.
- In the nav right of Standings (added 2026-12-18). Results come out as a JSON
  download from the host bar; copying them into `teams.json` is still by hand.
- Tested with `cargo test` (rules, plus 100 random drafts that must all
  finish) and by scripting captains over WebSockets
  (`node` with its built-in `WebSocket`).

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
