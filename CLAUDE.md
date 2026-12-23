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
- `backend/data/*.json` is the live tournament and ships on push. On
  2026-12-19 the test data (pro teams like T1 and BLG, with results) was
  replaced at the user's request: `teams.json` holds the six captain teams
  (Team Alan, Team Elliot, ... in draft order, draft colours, 0-0), and
  `bracket.json` is empty (every Swiss match TBD, semifinals
  "Swiss · 1st" v "Swiss · 4th" and 2nd v 3rd, final "Semifinal 1/2
  winner"). Until a team is placed, the Result column shows blank slots: a
  Top 4 card and an "Out" card for the other two, with the tie-break button.
- Rosters after the draft (2026-12-22, user's request): `teams.json` holds
  each team's five players in lane order (top, jungle, mid, bot, support),
  with the name, Riot ID and peak rank from `players.csv`. Lanes follow the
  draft page, except Team Preston (Preston's own list) and Team Alan
  (Alan's list). Two changes were made after the draft: Kendrick (meken,
  a reserve) joined Team Preston in place of Nicolas Bourbaki, who moved
  to Team Elliot, and donkatsucombo left the tournament and was taken out
  of `players.csv`. Then Emmazing (Team Alan) and Prodlax (Team Ben) were
  traded: Prodlax plays mid for Alan as his list says, and Emmazing takes
  Prodlax's bot lane on Team Ben until Ben says otherwise. Alan's "Dave
  Han" is David H. (Snowsurfer0#NA1, added to `players.csv` from his OP.GG:
  Silver 2 now, Gold 4 in 2025, about 77% mid and 20% bot). He plays
  support for Alan in place of PorcelainPlate, who became a reserve, so
  there are still exactly 30 non-reserves (the draft server needs that).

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

- "Teams" (the six teams), a divider, then
  "Players" and "Reserves". All three have the same header and are three cards
  across (two under 960px, one under 720px). The "Rosters" eyebrow, the intro
  blurb and the team and player counts were removed at the user's request.
- Team cards (2026-12-22, user's request) look like the draft page's team
  boards: the three-letter tag (a box in the team's colour), the name and
  W–L in the banner (no money), then one row per lane
  with the same player row (`LanePlayerInfo` in `components/LanePlayer.tsx`,
  shared with the draft): Riot ID, captain crown, out-of-position warning,
  main and secondary role, then the rank emblem on the far right with its
  glow. There is no OP.GG button: the whole row (`.team-row__link`) links
  to OP.GG, like the Players cards (user's request; `linked` on
  `LanePlayerInfo`). The draft page keeps its button and order. Roles come
  from the player's row in `players.csv`, matched by Riot ID. Real names and
  rank text are gone from the card. Team Preston was renamed "The
  Bollectors" (tag BOL) on 2026-12-22, in `teams.json` only; its id stays
  `team-preston`.
- The sort switch by "Players" (`SortSwitch`, shared with the draft pool)
  picks Rank (low to high) or Name (the default here). Sorting by role was
  removed on 2026-12-19. It is a "liquid" pill in the flat role-icon gold
  (`--accent`, not the bright title gold, at the user's request): the
  leading edge moves first and the trailing edge catches up, with a small
  squash that plays only on a flip. It sorts the reserves too
  (`PLAYER_SORTS` in `src/players.ts`).
- Left of the switch are the draft pool's five lane toggles (added
  2026-12-19, user's request), with the same dimming and ordering (see the
  Draft pool note). One filter covers Players and Reserves. The component is
  `components/LaneFilter.tsx`, the logic `src/lanes.ts`.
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
  get their own section (3 again since 2026-12-22: meken left them,
  PorcelainPlate joined; see the rosters note above). The sign-up form's dates, comments and current rank
  were left out on purpose, and last names cut to initials, because the whole
  file is published.

## Draft (`/draft`, `DraftPage.tsx`)

Built 2026-12-15. README "The live draft" has the rules and the Render steps.

- The server owns everything (`backend/src/draft.rs` for rules,
  `routes/draft.rs` for the WebSocket at `/api/draft/ws`); the page only shows
  state and sends clicks. Reserves are left out, so the pool is the 24
  non-captains.
- User's choices: captains and host only, nothing sent before a passcode
  (a spectator code was added on 2026-12-19, see below); **safe lock** (a bid must fit an open lane, and the server
  checks with a bipartite matching that every team can still fill five lanes);
  snake order (first set to lowest-ranked captain first, then on 2026-12-19
  to Alan, Elliot, Preston, Ben, Aaron, Eliot); a missed nomination
  **pauses** until the host resumes.
- Passcodes are in `[draft]` of `secrets.toml`, which is never committed. The
  user said on 2026-12-19 that reading and editing it is fine (low-stakes
  site). The local file has test codes (`host-test`, `ben-test`, `aaron-test`,
  `elliot-test`, `preston-test`, `alan-test`) that the user should replace
  before the real draft.
- One code for the host (2026-12-19, user's request): the user hosts and
  captains Team Eliot, so `"host": "Swooshoo#4444"` in `draft.json` makes the
  host code join as host and as that team. A captain code for the host's team
  is skipped with a startup warning (not an error, so an old secrets file
  still starts). The "Hosting? Add the host code" link was removed.
- `data/draft.json`: captains in first-round order (Alan, Elliot, Preston,
  Ben, Aaron, Eliot; the team boards follow it, three across then the next
  row), budgets set by the user on 2026-12-18 (Ben $195,
  Aaron $205, Elliot $210, Preston $190, Eliot $185, Alan $190), 30 s to
  nominate (20 s until 2026-12-19), 10 s bid clock.
  Team names are placeholders ("Team Ben").
- Production: a second Render service with `TOK_MODE=draft` (no admin, no
  data), passcodes as a Secret File, and `VITE_DRAFT_URL` on the static site.
  The host's browser keeps a backup (`tok-draft-backup` in localStorage) with a
  Restore button, because Render's disk is wiped on sleep or redeploy.
- Pool (2026-12-18, user's requests): two cards across; each card reads
  rank emblem, main role, secondary role, then Riot ID and name, with no rank
  text, and the rank's colour glows out from the emblem as on the Rosters
  cards. Five lane toggles by the sort switch (Rank by default; all lanes on by default): a player
  whose main role is on stays bright, one whose secondary only is on is half
  dimmed, one with neither is dark. Fill counts as every lane. The pool is
  reordered in that order (each group keeps the chosen sort), instantly: a
  gliding animation was tried and the user found it clunky. (At first only
  "neither" dimmed, and the user saw nothing happen when one lane was off.) Team Alan is
  bright yellow (`#ffe600`) so it doesn't read as Team Eliot's green.
- Pool cards end with two buttons: an OP.GG link (person icon, glows in the
  rank's colour on hover) and "Bet", which nominates at the opening bid (set in the price box on
  your turn). Bet
  must be held for 1 second (first 3 s; the user found it too long) and fills
  left to right; the old click-the-card-to-nominate is gone. The fill is drawn
  from script and the bet fires from a timer, so it works with reduced motion.
  The host alone (no team) sees no Bet button.
- Layout (user's request, so captains can bid while looking through teams
  and the pool): from 1100px wide the auction block and the host bar sit in a
  sticky 400px sidebar on the right (`.draft__side`). Its header holds the
  Captain/Host pills and a red Leave button on the right, over a divider that
  lines up with "The Draft" (both headers 68px tall). A heading "The Auction"
  was tried and removed at the user's request. Below 1100px the order is The
  Draft, the status strip, the auction, then teams and pool. The page is
  wider than others (1640px). Teams and pool size
  by the main column with container queries (`draft-main`): teams 3/2/1
  across, pool one card per row unless the column is 1080px or wider.
- Fixed sidebar (2026-12-19, user's request that it not be "reactive"): the
  auction block always has the same parts in the same places, greyed out
  when they don't apply: the player card (a dashed blank card of the same
  size when nobody is on the block), price and leader ("$–", "No bids yet"),
  clock ("–" when idle, frozen while paused), the bid controls, Up next (a row of team colour
  dots to the block's edge, no names or arrows; the name is the dot's
  tooltip; the server sends up to 30 turns, never more than the picks
  left). The host controls are a fixed 3 x 2 grid (Start/Pause/Resume, Call off, Undo sale,
  Restore, Export, Reset); the user likes it as it is. Only the body is
  pinned; the header scrolls away.
- Raise lock (2026-12-19, user's request): for 3 s after a player is put
  up or a bid is raised (and after the host resumes an auction) nobody can
  bid (`RAISE_LOCK_MS`, enforced by the server; `opensAt` on the auction).
  The server's deadline is lock + 10 s, and the page shows it as one 13 s
  clock (user's choice, after a version that held the clock at 10 during
  the lock blipped): bids unlock at the 10 s mark. During the lock the
  quick raises are greyed out and Bid reads "Wait 3s"; the raise box can
  still be set. A paused auction shows its time plus the 3 s it will
  resume with. `useCountdown` ticks all the time, so it never measures a
  new deadline from a stale time.
- Bid controls (2026-12-19, user's request, replacing the three quick
  raises and the arrows-and-box row): one row of -5, -1, the bid amount,
  +1, +5 (plus steps in royal indigo `--raise`, minus steps quieter), then
  one long green BID button (`--bid`) the width of the block. The amount
  cannot be typed, only stepped; it is the price BID sends (current price
  + a kept raise, so it follows the price as others bid). During the 3 s
  lock BID is greyed with "opens in Ns". Under it, centred: "max bid $X"
  (muted) and "$X left" (gold). On your turn to put a player up, before
  anyone is on the block, the amount is the opening bid that Bet uses.
  Why you can't bid is the row's hover tooltip.
- **Spectator code** (2026-12-19, user's request): `spectator` in `[draft]`
  of secrets.toml (local test value `tok-spectator`) joins view-only: the
  same page without the sidebar (one column, "Spectating" and a Leave that
  asks nothing in "The Draft" header), the captains' log, no bot controls,
  and leaving never pauses. Render's secret file needs the line added.
- **Lanes captains arrange** (2026-12-19, user's design): each team has
  five saved lane slots on the server (`Draft::slots`, in the snapshot as
  `lanes` by captain; an older backup without them gets the old best-fit
  layout). A sale goes into an open lane the player plays, else a teammate
  in one of their own lanes shifts to another of theirs (Kuhn augmenting
  path), else any open lane. Captains send `move {from, to}` (a swap, any
  phase). The safe lock still goes by which lanes players can play, not
  where they sit. On the page, the captain's own team (`TeamBoard` with
  `onMove`) is in the sidebar under the auction, without the money (it is
  in the bid controls); a gold "?" (`InfoTip` with `icon="question"`,
  opening downward) top right explains dragging and the warning (the
  user moved the "Drag players to swap lanes" subtext into it). Dragging works
  like reordering a Discord server list (`useLaneDrag`): mouse after 4px,
  touch after a 250 ms hold; the player lifts and follows the pointer, the
  one it is over slides into the gap, letting go swaps, Escape cancels,
  arrow keys swap with a neighbour. The lane icon stays put; the chip
  beside it moves (keyed by player so a swap never animates from the wrong
  row). The move shows at once and the server's next lineup takes over.
  A red warning triangle (`Danger`) after the name marks a lane that is not
  the player's main or secondary (Fill fits anything), on every board.
- Draft log (2026-12-19, user's request): the **draft log**
  (`DraftLogPanel`), at first under the auction block, now sits beside the
  status strip in the main column (under it where the column is under
  820px), 240px tall: each nomination, raise, sale and pause
  with its time, team names in team colour, following new lines unless
  scrolled up (also when the box resizes). Format (2026-12-19, user's
  request): 24-hour time, then the line, which starts with the price in
  gold and a single space: "$8 raised by Team X", "$5 <player> put up by
  Team X", "$104 <player> bought by Team X" (the price is `amount` on the
  log line). Every line starts at the same place and wraps under its start
  (a separate price column was tried and left a gap). Every captain sees
  it (2026-12-19, user's request) as a minimisable window: a button at the
  right of its header folds it to one bar under the status strip with the
  latest move (status then takes the full width), remembered in
  `tok-draft-log`. The server keeps it (`Draft::note`, last 300 lines, not
  saved) and sends it on a separate channel (`LogMessages`): host pages get
  the bot switch, captains get the lines without the bots' own lines and
  no switch. At the
  bottom of the host's sidebar, the host controls are a **fold-down block** (`HostDock`, header
  "Host controls" with the status, open/folded remembered in
  `tok-draft-host-dock`) stuck to the bottom of the sidebar; below 1100px
  it is fixed to the bottom right of the screen. `useFitToScreen` sets the
  host sidebar's height to the room left on screen as the page scrolls, so
  the block is always visible; the sidebar scrolls under it when the
  auction and team don't fit. Every sidebar's auction block is the tight
  version (clock beside the price, smaller gaps), to leave room for the
  team; a captain's sidebar fits in a 950px-tall window.
- **Bot captains** (2026-12-19, user's request to simulate drafts as host):
  `backend/src/draft/bots.rs`. At first only in debug builds; since the
  user asked to have them back on the live draft, every server has them
  unless `TOK_DRAFT_BOTS=0`. "Run bots" in the host's log; they play
  every team with no connected page, plus the host's team if "Bot my team"
  is ticked. They value players by rank weight x money per open spot x a
  fixed per-team taste, nominate from their top five after 1-3 s, and
  raise exactly 2 s after bids open (user's request; `BOT_RAISE_MS`), in
  small steps near their limit. A faster-clock option was not built.
- Status strip (`DraftStatus`) between "The Draft" and "Teams": whose turn it
  is, pause reasons and the last sale, with no small label above the title. It has a 150px minimum height so the
  teams don't move as the message changes.
- Leave asks first, in a `<dialog>` ("Stay" or "Leave the draft"). Leaving
  sends `leave`, and the server pauses a running draft ("Team X left the
  draft. The host can resume once they are back."; for the host, "The host
  left the draft. It picks up again when they are back."), keeps any auction
  and freezes its clock. A dropped connection or refresh does not pause.
- Team cards: name and money in the banner, "$X" over a small gold
  "left", right-aligned (2026-12-19; it was "max bid $X", which the bid
  controls still show for your own team). (The "4 to buy" / "Top bid"
  line under the name was removed on 2026-12-19; the glowing frame shows
  whose turn it is and who leads). Team rows: lane, Riot ID (the #tag was removed on
  2026-12-19 to make room; it is the name's tooltip), captain crown, the
  out-of-position warning, then on the right the rank emblem (moved there
  on 2026-12-19), the main and secondary role icons, both silver, side by
  side, and a small OP.GG button. The price paid was taken off the rows (2026-12-19); it
  is in the results export (`price` per player, `spent`/`left` per team). No real names. A faint rank glow per row, from the emblem; during a drag it moves with each player.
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
