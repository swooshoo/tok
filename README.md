# Tournament of Kings

A website for a friendly local League of Legends tournament: six teams of five,
three Swiss rounds, one crown.

**Starts Saturday 9 January 2027, 9:00 AM PST.**

- **Frontend** — React + TypeScript (Vite), React Router
- **Backend** — Rust (Axum), JSON files on disk. Locally it is the admin tool;
  in production it runs only the live draft.
- **Deploy** — Render, as a free static site, plus a small Rust server for the
  live draft

## Format

```
Swiss stage (Bo1)                    Knockout (Bo3)
Round 1 ─ Round 2 ─ Round 3 ─ top 4 ─ Semifinals ─ Final ─ Crown
```

Everyone plays all three Swiss rounds, so every team gets at least three
matches. Each round pairs teams on the same record, or the closest available,
with no rematches. The top four go to the semifinals: 1st v 4th and 2nd v 3rd.

The admin pairs each round and fills the knockout slots by hand. Records and
standings are **derived from recorded match results**, never typed in, so they
cannot drift from what actually happened. Two teams level on record are split by
the match between them. Any other tie at the cut shows as a tie until the
semifinals are filled in, because the site does not track what breaks it.

## Pages

| Route      | What it is                                                           |
| ---------- | -------------------------------------------------------------------- |
| `/`        | Tournament home — the name, and a crown that unlocks the nav and shows the start time when clicked. Sections with nothing in them yet (about, rules, prize, location) hide themselves rather than showing empty boxes. |
| `/rosters` | All six teams, their five lanes, captains, and win–loss records, then a card for everyone who signed up (`backend/data/players.csv`) |
| `/bracket` | "Standings" in the nav — the Swiss stage as a flow chart, then the knockout stage and champion. Tie-break rules are behind the info button |
| `/draft`   | The live auction draft. Captains and the host only, by passcode; "Draft" in the nav. See [The live draft](#the-live-draft). |
| `/admin`   | Login-gated console for teams, rosters, and results. **Local only** — on the published site this route explains itself and the nav link is hidden. |

Everything the site shows comes from three JSON files, plus `players.csv` for the
sign-ups. **`backend/data/` is the
tournament** — the published site is a copy of it.

How those files reach a page depends on where you are running:

```
                 development                     published site
backend/data/*.json                          backend/data/*.json
      |                                            |  (copied at build time)
  Rust API  ->  GET /api/teams              /data/teams.json  (a static file)
      |                                            |
   the pages                                   the pages
```

Locally the Rust API serves them and the admin console can write back. On
Render there is no server at all: the build copies the same files into the
published bundle and the pages fetch them directly.

## Running it locally

You need **Node 20+** and **Rust 1.85+** (edition 2024). Docker is not needed
for development or for deploying; see
[If you ever want live admin saves](#if-you-ever-want-live-admin-saves) for the
one path that would use it.

**1. Set the admin credentials.** They are read from a gitignored file:

```bash
cd backend
cp secrets.example.toml secrets.toml
# then edit secrets.toml and pick a username and password
```

**2. Start the Rust API** (port 8080):

```bash
cd backend
cargo run
```

**3. Start the Vite dev server** (port 5173) in a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open <http://localhost:5173>. Vite proxies `/api` to the Rust server, which is
what lets the admin console read and write.

### Previewing the published site

A production build behaves like the deployed site: it reads the JSON as static
files and hides the admin console. You can serve it with no backend at all:

```bash
cd frontend
npm run build     # also copies backend/data into public/data
npm run preview   # http://localhost:4173
```

Stop the Rust server first if it is running, so you can be sure the preview is
not quietly leaning on it.

## API

**This API only runs locally.** The published site is static files, so none of
these endpoints exist there — the pages read `/data/*.json` instead. What
follows is the local server the admin console talks to.

Public, read-only:

| Method | Path              | Returns                             |
| ------ | ----------------- | ----------------------------------- |
| `GET`  | `/api/health`     | `{"status":"ok"}`                   |
| `GET`  | `/api/tournament` | Tournament info and rules           |
| `GET`  | `/api/teams`      | All teams with rosters              |
| `GET`  | `/api/bracket`    | Swiss and knockout rounds, tie-breaks |

Admin — `login` issues a bearer token; every other admin route requires
`Authorization: Bearer <token>`:

| Method   | Path                                        | Does                             |
| -------- | ------------------------------------------- | -------------------------------- |
| `POST`   | `/api/admin/login`                          | Issue a token                    |
| `POST`   | `/api/admin/logout`                         | Revoke the current token         |
| `GET`    | `/api/admin/session`                        | Check a token is still good      |
| `POST`   | `/api/admin/teams`                          | Create a team                    |
| `PUT`    | `/api/admin/teams/{id}`                     | Update a team                    |
| `DELETE` | `/api/admin/teams/{id}`                     | Delete a team, scrub it from the bracket |
| `POST`   | `/api/admin/teams/{id}/players`             | Add a player to a lane           |
| `PUT`    | `/api/admin/teams/{id}/players/{player_id}` | Update a player                  |
| `DELETE` | `/api/admin/teams/{id}/players/{player_id}` | Remove a player                  |
| `PUT`    | `/api/admin/bracket/matches/{match_id}`     | Replace one match, wherever it lives |
| `PUT`    | `/api/admin/bracket`                        | Replace the whole bracket        |

Editing the tournament home page (`/api/admin/tournament`) is **not built yet** —
edit `backend/data/tournament.json` by hand for now.

### What the backend refuses

Validation lives in `backend/src/routes/admin.rs`, so a bad edit never reaches
the data files:

- Team tags must be 2–4 alphanumeric characters, and unique; so must team names
- Colours must be hex (`#c0392b`)
- One player per lane per team, and ticking a new captain clears the old one
- A match winner must be one of the two teams actually playing it
- A match marked Final needs a winner
- A Bo*N* cannot be won with more than `ceil(N/2)` games
- Deleting a team removes it from every match it appeared in

Admin writes are serialised behind a mutex, since each one is a read-modify-write
of a whole data file.

## Admin credentials

There is no sign-up. Credentials come from, in order of precedence:

1. `TOK_ADMIN_USERNAME` and `TOK_ADMIN_PASSWORD` environment variables
2. `backend/secrets.toml` (gitignored), or wherever `TOK_SECRETS_FILE` points

Sessions are held in memory, so restarting the server signs the admin out.

## Configuration

| Variable           | Default            | Purpose                                        |
| ------------------ | ------------------ | ---------------------------------------------- |
| `PORT`             | `8080`             | Port the local server listens on               |
| `TOK_DATA_DIR`     | `data`             | Where the live JSON data lives                 |
| `TOK_SEED_DIR`     | same as data dir   | Files copied in if the data dir is missing any |
| `TOK_STATIC_DIR`   | `../frontend/dist` | Bundle to serve, if one has been built         |
| `TOK_SECRETS_FILE` | `secrets.toml`     | Admin login and draft passcodes                |
| `TOK_MODE`         | (unset)            | `draft` runs the live draft only, no admin     |
| `TOK_DRAFT_STATE_FILE` | `draft-state.json` | Where the draft is saved after every change |
| `TOK_DRAFT_BOTS`   | on                 | `0` takes away the host's bot captains         |
| `TOK_ALLOW_CORS`   | on in debug builds | Permissive CORS, for the Vite dev server       |
| `RUST_LOG`         | `tok_backend=info` | Log filter                                     |

`TOK_DATA_DIR`, `TOK_SEED_DIR` and `TOK_STATIC_DIR` only matter for the Docker
web-service path below. Running locally, the defaults are right.

## Deploying to Render

The published site is a **static site**: no server, no cold starts, nothing to
keep awake, free. Render builds the React bundle and publishes the tournament
JSON alongside it.

In Render choose **New > Blueprint** and point it at this repo. `render.yaml`
does the rest for the site itself: there are no secrets in play on it. The one
exception is the live draft, which has its own server and a few steps of its
own (see [Putting the draft on Render](#putting-the-draft-on-render)).

Two consequences worth being clear about:

- **The admin console does not work on the live site.** There is no server
  there to log into, so `/admin` says so and the nav link is hidden. The
  console is a local tool.
- **Nothing on the site can be changed from a browser.** Every edit is a commit.

### Editing the tournament

1. Run it locally (`cargo run` in `backend/`, `npm run dev` in `frontend/`).
2. Open <http://localhost:5173/admin>, sign in, and make your changes — add
   teams, fill rosters, record results.
3. Those writes land in `backend/data/*.json`. Commit and push them:

   ```bash
   git add backend/data
   git commit -m "Record the round 1 results"
   git push
   ```

4. Render redeploys automatically. The change is live in a minute or two.

Tournament details that have no admin editor yet — `location`, `prize`,
`about` and `rules` — are edited directly in `backend/data/tournament.json`
and published the same way.

### Editing the sign-ups

Edit `backend/data/players.csv` (Excel or Google Sheets can export it), then
commit and push. It needs these columns, in any order; others are ignored on
the page but still published with the site, so leave private details out:

```
Name,Summoner Name,Peak Rank,Main Role,Secondary Role,Reserve
Alex,Player One#NA1,Diamond II,Top,Mid,
```

Roles are Top, Jungle, Mid, Bot (or ADC), Support or Fill. Put
`Yes` under Reserve to list someone in the Reserves section instead.

## The live draft

`/draft` is a live auction: six captains, 24 players (everyone in
`players.csv` except the captains and the reserves), each team buys four.

**The rules**, all enforced by the server (`backend/src/draft.rs`):

- Captains take turns putting a player up, in snake order: the order in
  `data/draft.json` (Alan, Elliot, Preston, Ben, Aaron, Eliot), then back the
  other way. A team that is full is skipped.
- Putting a player up opens the bidding at $1, or any opening bid the captain
  sets in the price box on their turn. After the player is put up, and after
  every raise, nobody can bid for 3 seconds (`RAISE_LOCK_MS`), so every
  captain sees the new price first; then the 10-second bid clock starts
  (the page shows the two as one 13-second clock, with bids opening at 10).
  When it runs out the top bidder buys the player. Resuming a paused auction
  also starts with the 3-second wait.
- A team must keep $1 for every other spot it still has to fill, so its
  highest bid is *money left − (spots left − 1)*.
- **Lane lock**: a team can only take a player who fits one of its open lanes
  (main or secondary, any lane for Fill), and never one that would leave some
  team unable to fill all five lanes from who is left.
- If a captain does not put a player up in time, the draft pauses until the
  host resumes it.
- **Arranging lanes**: a new player goes into an open lane they play (moving
  a teammate to another of their own lanes if that makes room). Each
  captain's own team sits under the auction block, where they can drag
  players between lanes at any time; the server saves it and every page
  shows it. A red warning marks a player in a lane that is neither their
  main nor secondary (Fill fits anywhere). The lock above goes by which
  lanes players can play, not where they are placed.

**Setup** lives in two places:

- `backend/data/draft.json` (committed, not secret): the captains in
  first-round order, each team's name, colour and budget, the two clock
  lengths in seconds, and `host`, the captain who runs the draft.
- `[draft]` in `secrets.toml` (never committed): the host code and one code
  per other captain, keyed by summoner name. See `secrets.example.toml`.
  Change them, restart the server, and send each captain only their own.

**Who sees what.** Nothing about the draft is sent until a passcode gets in. A
captain's code bids for their team. The optional spectator code (`spectator`
in `[draft]`) watches: the page without the auction sidebar, and nothing it
does changes the draft. The host code
gives start, pause, resume, call off, undo last sale, reset and download
results, and bids for the hosting captain's team (`host` in `draft.json`), so
the host needs only the one code. A separate captain code for the host's team
is ignored, with a warning when the server starts. The page remembers codes on
that device, so a refresh rejoins by itself.

**If the server restarts**, it reloads `draft-state.json` and comes back
paused. On Render that file is lost when the service sleeps or redeploys,
so the host's browser keeps its own copy: a **Restore backup** button appears
for the host whenever that copy is further along than the server.

**The draft log.** Every page has a log beside the status strip: every
nomination, raise, sale and pause, with the time. Each captain can minimise
it to one line showing the latest move. Captains get it without the bot
controls or the bots' own lines. It is kept in memory, so a server restart
starts a new one.

**Locally** it runs with everything else: `cargo run`, `npm run dev`, then
<http://localhost:5173/draft>. Open a few browser windows (or private
windows, since codes are remembered per browser) to play several captains.

**Bot captains.** The host's log has a **Run bots** button. Bots then nominate
and bid for every team whose captain is not connected, and for the host's
own team too if **Bot my team** is ticked. They go through the same rules as
everyone, take a second or two to think, value players by rank and their
money per open spot, and finish a whole draft in about 15 minutes. Any
server has them, Render included, unless `TOK_DRAFT_BOTS=0` is set; only the
host can turn them on.

### Putting the draft on Render

The static site cannot run an auction, so the blueprint adds a second service,
`tournament-of-kings-draft`: the same Rust server with `TOK_MODE=draft`, which
serves only the draft's WebSocket.

1. Push, then in Render sync the blueprint (or **New > Blueprint** the first
   time). It creates the draft service.
2. On the draft service, **Environment > Secret Files**: add a file named
   `secrets.toml` holding just the `[draft]` section with the real codes.
3. Copy the draft service's address (`https://….onrender.com`). On the static
   site, set `VITE_DRAFT_URL` to it under **Environment**, then redeploy the
   static site so the page knows where to connect.
4. Open `/draft` on the live site and try the host code.

On the free plan the draft server sleeps after 15 quiet minutes and takes up to
a minute to wake, and sleeping wipes its saved state. For draft day, switch it
to **Starter** (about $7 a month, billed by the hour), and do not push to
`backend/` during the draft: that redeploys the service mid-auction.

### If you ever want live admin saves

Point `render.yaml` at the `Dockerfile` instead (it builds the Rust server and
serves the bundle itself), switch the service to `runtime: docker`, and add a
disk mounted at `/data` with `TOK_DATA_DIR=/data`. Set `TOK_ADMIN_USERNAME`
and `TOK_ADMIN_PASSWORD` in the dashboard. A persistent disk needs a paid
instance type — without one the filesystem resets on every restart and the
saves disappear, which is exactly why the site is static today.

## Project layout

```
render.yaml          the Render blueprint: the static site and the draft server
Dockerfile           unused; the web-service path, kept for reference
backend/
  src/
    main.rs          server setup, routing, static file serving, draft-only mode
    draft.rs         the live draft's rules, lane lock, log and save format
    draft/bots.rs    test bots that play for absent captains
    models.rs        data shapes, shared with the client via camelCase JSON
    store.rs         JSON file store, in-memory cache, atomic writes, seeding
    secrets.rs       admin login and draft passcodes
    session.rs       in-memory bearer tokens
    routes/
      public.rs      GET tournament / teams / bracket
      admin.rs       login plus the team, roster, and bracket editors
      draft.rs       the draft's WebSocket: passcodes, clock, broadcasts
  data/              THE TOURNAMENT. Three JSON files, the source of truth
                     for both the local server and the published site, plus
                     players.csv (sign-ups) and draft.json (draft setup).
frontend/
  scripts/
    sync-data.mjs    copies backend/data into public/ for the static build
  public/roles/      the five lane icons (webp)
  public/icons/ranks/  rank emblems, one png per tier
  src/
    config.ts        whether this build reads the API or static files
    types.ts         mirrors backend/src/models.rs
    swiss.ts         Swiss records, standings and who goes through
    players.ts       reads players.csv into the player cards
    draft.ts         the draft page's connection to the draft server
    auth.tsx         admin session context
    api/
      client.ts      fetch wrapper, typed endpoints
      useResource.ts load-on-mount hook with abort handling
    components/      Layout (nav + footer), icons, RoleIcon, loading/error states
    pages/
      TournamentPage.tsx  RostersPage.tsx  BracketPage.tsx  DraftPage.tsx
      AdminPage.tsx
      admin/         TeamsAdmin, RostersAdmin, BracketAdmin, shared types
    styles.css       theme and public pages
    styles-admin.css admin console
```

## Assets

The five lane icons in `frontend/public/roles/` and the rank emblems in
`frontend/public/icons/ranks/` are Riot's. This site is a fan project for a private tournament and is not affiliated with or
endorsed by Riot Games.

## Design

Dark plum ground, gold for anything marking rank or status, and Figtree
throughout: a free match for Discord's gg sans, which is not licensed for other
sites. The palette lives as custom properties
at the top of `styles.css` — changing the theme means changing those tokens, not
hunting through rules.

## What is next

1. An editor for the tournament home page, so `tournament.json` is not hand-edited.
   `location`, `prize`, `about` and `rules` currently ship blank and are filled
   in by editing that file.
2. Decide whether finishing the Swiss stage should auto-fill the semifinal slots,
   or stay manual because of the tie-break.
3. Hash the admin password rather than comparing plaintext. This matters much
   less than it did when a web service was planned: the login now only exists
   on `localhost`, so the password is never reachable from the internet. It
   would become important again if the site ever moves back to a web service.
