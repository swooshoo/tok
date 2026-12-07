# Tournament of Kings

A website for a friendly local League of Legends tournament: six teams of five,
two groups of three, one crown.

**Starts Saturday 9 January 2027, 9:00 AM PST.**

- **Frontend** — React + TypeScript (Vite), React Router
- **Backend** — Rust (Axum), JSON files on disk. Runs locally only; it is the
  admin tool, not part of the published site.
- **Deploy** — Render, as a free static site

## Format

```
Group A (3 teams) ─ round robin, Bo1 ─┐
                                      ├─ Semifinal (Bo3) ─┐
Group B (3 teams) ─ round robin, Bo1 ─┘                   ├─ Final (Bo3) ─ Crown
                                       Semifinal (Bo3) ───┘
```

Each group plays a three-game round robin. The top two in each group play that
group's semifinal, and each semifinal winner goes to the final.

The site ships **empty**: no teams, and a bracket that is all structure and no
names. The six group fixtures, two semifinals and the final already exist as
slots, so the admin can assign teams and record results without needing to
build a bracket first.

Group tables are **derived from recorded match results**, never typed in by
hand, so the standings cannot drift from what actually happened. When the teams
either side of the qualifying cut are level on record — three teams at 1–1 is a
real possibility here — the site highlights nobody and says so: that tie is
broken by Nexus time-to-kill, which this site does not track.

## Pages

| Route      | What it is                                                           |
| ---------- | -------------------------------------------------------------------- |
| `/`        | Tournament home — the name, and a crown that unlocks the nav and shows the start time when clicked. Sections with nothing in them yet (about, rules, prize, location) hide themselves rather than showing empty boxes. |
| `/rosters` | All six teams, their five lanes, captains, and win–loss records, then a card for everyone who signed up (`backend/data/players.csv`) |
| `/bracket` | "Standings" in the nav — group tables and fixtures, then the knockout stage, champion and tie-breaks |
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
| `GET`  | `/api/bracket`    | Groups, knockout rounds, tie-breaks |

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
- Deleting a team removes it from every group and match it appeared in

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
| `TOK_SECRETS_FILE` | `secrets.toml`     | Admin credentials file                         |
| `TOK_ALLOW_CORS`   | on in debug builds | Permissive CORS, for the Vite dev server       |
| `RUST_LOG`         | `tok_backend=info` | Log filter                                     |

`TOK_DATA_DIR`, `TOK_SEED_DIR` and `TOK_STATIC_DIR` only matter for the Docker
web-service path below. Running locally, the defaults are right.

## Deploying to Render

The published site is a **static site**: no server, no cold starts, nothing to
keep awake, free. Render builds the React bundle and publishes the tournament
JSON alongside it.

In Render choose **New > Blueprint** and point it at this repo. `render.yaml`
does the rest — there is nothing to configure and no environment variables to
set, because there are no secrets in play on the published site.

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
   git commit -m "Record the Group A results"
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

### If you ever want live admin saves

Point `render.yaml` at the `Dockerfile` instead (it builds the Rust server and
serves the bundle itself), switch the service to `runtime: docker`, and add a
disk mounted at `/data` with `TOK_DATA_DIR=/data`. Set `TOK_ADMIN_USERNAME`
and `TOK_ADMIN_PASSWORD` in the dashboard. A persistent disk needs a paid
instance type — without one the filesystem resets on every restart and the
saves disappear, which is exactly why the site is static today.

## Project layout

```
render.yaml          the static-site blueprint Render reads
Dockerfile           unused; the web-service path, kept for reference
backend/
  src/
    main.rs          server setup, routing, static file serving
    models.rs        data shapes, shared with the client via camelCase JSON
    store.rs         JSON file store, in-memory cache, atomic writes, seeding
    secrets.rs       admin credentials loading
    session.rs       in-memory bearer tokens
    routes/
      public.rs      GET tournament / teams / bracket
      admin.rs       login plus the team, roster, and bracket editors
  data/              THE TOURNAMENT. Three JSON files, the source of truth
                     for both the local server and the published site.
frontend/
  scripts/
    sync-data.mjs    copies backend/data into public/ for the static build
  public/roles/      the five lane icons (webp)
  public/icons/ranks/  rank emblems, one png per tier
  src/
    config.ts        whether this build reads the API or static files
    types.ts         mirrors backend/src/models.rs, plus standings derivation
    auth.tsx         admin session context
    api/
      client.ts      fetch wrapper, typed endpoints
      useResource.ts load-on-mount hook with abort handling
    components/      Layout (nav + footer), icons, RoleIcon, loading/error states
    pages/
      TournamentPage.tsx  RostersPage.tsx  BracketPage.tsx  AdminPage.tsx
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
2. Decide whether reporting a group result should auto-fill the semifinal slots,
   or stay manual because of the time-to-kill tie-break.
3. Hash the admin password rather than comparing plaintext. This matters much
   less than it did when a web service was planned: the login now only exists
   on `localhost`, so the password is never reachable from the internet. It
   would become important again if the site ever moves back to a web service.
