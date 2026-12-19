//! The live auction draft: who is in it, and every rule it runs by.
//!
//! Six captains take turns, in snake order, putting a player up for auction.
//! The nominator opens the bidding, everyone else can raise, and each raise
//! restarts the bid clock. When the clock runs out the top bidder buys the
//! player. A team is done once it has five players, its captain included.
//!
//! Two rules keep every team able to finish:
//! - **Money**: a team must keep $1 for each spot it still has to fill after
//!   this one, so its highest bid is `money left − (spots left − 1)`.
//! - **Lanes** ("safe lock"): a team may only take a player who fits one of its
//!   open lanes, and never one that would leave some team, any team, unable to
//!   fill all five lanes from the players still in the pool. That is checked by
//!   matching every player to a team's lane (see [`Draft::feasible`]).
//!
//! The state lives in memory. [`crate::routes::draft`] saves a [`Snapshot`]
//! after every change, so a restart picks up where it left off.

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

mod bots;
pub use bots::Bots;

/// Players per team, captain included. One per lane.
pub const TEAM_SIZE: usize = 5;

/// A paused auction gets at least this long on the clock when it resumes.
const MIN_RESUME_MS: u64 = 5_000;

/// The draft log keeps this many lines, newest last.
const LOG_LINES: usize = 300;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Top,
    Jungle,
    Mid,
    Bot,
    Support,
    Fill,
}

/// The five lanes, in the order the page lists them. A lane's index here is
/// its slot number on a team.
const LANES: [Role; TEAM_SIZE] = [Role::Top, Role::Jungle, Role::Mid, Role::Bot, Role::Support];

impl Role {
    /// The same spellings `frontend/src/players.ts` accepts.
    fn parse(text: &str) -> Option<Role> {
        Some(match text.trim().to_lowercase().as_str() {
            "top" => Role::Top,
            "jungle" | "jungler" | "jg" | "jng" => Role::Jungle,
            "mid" | "middle" => Role::Mid,
            "bot" | "bottom" | "adc" => Role::Bot,
            "support" | "supp" | "sup" => Role::Support,
            "fill" | "any" | "flex" => Role::Fill,
            _ => return None,
        })
    }

    fn lane(self) -> Option<usize> {
        LANES.iter().position(|&lane| lane == self)
    }
}

/// Someone in the pool, read from `players.csv`. Shaped like the frontend's
/// `DraftPlayer` so the page can draw the same card.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Player {
    /// The summoner name, which is unique.
    pub id: String,
    pub name: String,
    pub summoner_name: String,
    pub peak_rank: String,
    pub main_role: Option<Role>,
    pub secondary_role: Option<Role>,
    /// Always false: reserves are left out of the draft.
    pub is_reserve: bool,
}

impl Player {
    /// The lanes this player may be drafted to, best first: their main, their
    /// secondary, then (if either is Fill, or they gave none) every other lane.
    fn lanes(&self) -> Vec<usize> {
        let roles = [self.main_role, self.secondary_role];
        let mut lanes: Vec<usize> = Vec::with_capacity(TEAM_SIZE);
        for lane in roles.iter().flatten().filter_map(|role| role.lane()) {
            if !lanes.contains(&lane) {
                lanes.push(lane);
            }
        }
        let flexible = roles.contains(&Some(Role::Fill)) || roles == [None, None];
        if flexible {
            for lane in 0..TEAM_SIZE {
                if !lanes.contains(&lane) {
                    lanes.push(lane);
                }
            }
        }
        lanes
    }
}

/// `data/draft.json`: the parts of the draft that are not secret.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DraftFile {
    nominate_seconds: u64,
    bid_seconds: u64,
    /// The captain who also hosts: the host's passcode drafts for their team.
    #[serde(default)]
    host: Option<String>,
    /// In first-round nomination order.
    teams: Vec<TeamFile>,
}

#[derive(Debug, Deserialize)]
struct TeamFile {
    /// The captain's summoner name, as in players.csv.
    captain: String,
    name: String,
    color: String,
    budget: u32,
}

#[derive(Debug, Clone)]
pub struct Team {
    pub name: String,
    pub color: String,
    pub budget: u32,
    /// Index into [`Draft::players`].
    pub captain: usize,
}

#[derive(Debug, Clone)]
struct Sale {
    player: usize,
    team: usize,
    amount: u32,
    /// The nomination turn it was sold on, so an undo can go back to it.
    turn: usize,
}

#[derive(Debug, Clone)]
struct Auction {
    player: usize,
    nominator: usize,
    leader: usize,
    amount: u32,
}

#[derive(Debug, Clone)]
enum Phase {
    /// The host has not started the draft.
    Waiting,
    /// The team whose turn it is has until `deadline` to put a player up.
    Nominating { deadline: u64 },
    /// `auction.leader` wins at `deadline` unless someone bids more.
    Bidding { auction: Auction, deadline: u64 },
    /// Nothing moves until the host resumes. An auction that was paused keeps
    /// its bids and the time it had left.
    Paused {
        auction: Option<Auction>,
        remaining: Option<u64>,
        reason: String,
    },
    /// Every team has five players.
    Done,
}

/// Everything needed to rebuild a draft: saved to disk after every change and
/// kept in the host's browser as a backup. Teams and players are named, not
/// numbered, so a reordered config file still lines up.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub started: bool,
    pub turn: usize,
    pub sales: Vec<SaleRecord>,
    #[serde(default)]
    pub auction: Option<AuctionRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleRecord {
    pub player: String,
    /// The captain's summoner name.
    pub team: String,
    pub amount: u32,
    pub turn: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuctionRecord {
    pub player: String,
    pub nominator: String,
    pub leader: String,
    pub amount: u32,
}

/// One line of the draft log the host sees: who did what, and when.
#[derive(Debug, Clone, Serialize)]
pub struct LogLine {
    /// Server time, in milliseconds.
    pub at: u64,
    /// The team that made the move, if a team did.
    pub team: Option<usize>,
    pub kind: LogKind,
    pub text: String,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LogKind {
    Nominate,
    Bid,
    Sold,
    Pause,
    Host,
    Bots,
    Done,
}

#[derive(Debug, Clone)]
pub struct Draft {
    pub players: Vec<Player>,
    pub teams: Vec<Team>,
    /// The team whose captain hosts, if one does (`host` in draft.json).
    pub host_team: Option<usize>,
    nominate_ms: u64,
    bid_ms: u64,
    sales: Vec<Sale>,
    /// The current nomination turn, counted along the snake order.
    turn: usize,
    phase: Phase,
    /// What has happened, for the host's log. Not saved: a restart starts a
    /// new log.
    log: Vec<LogLine>,
}

type Rule = Result<(), String>;

impl Draft {
    /// Reads `players.csv` (reserves left out) and `draft.json` from `dir`.
    pub fn load(dir: &Path) -> Result<Self, String> {
        let csv_path = dir.join("players.csv");
        let csv = fs::read_to_string(&csv_path)
            .map_err(|error| format!("could not read {}: {error}", csv_path.display()))?;
        let players = read_players(&csv)?;

        let config_path = dir.join("draft.json");
        let raw = fs::read_to_string(&config_path)
            .map_err(|error| format!("could not read {}: {error}", config_path.display()))?;
        let config: DraftFile = serde_json::from_str(&raw)
            .map_err(|error| format!("{} is not valid: {error}", config_path.display()))?;

        let mut teams = Vec::with_capacity(config.teams.len());
        for team in config.teams {
            let captain = players
                .iter()
                .position(|player| player.id.eq_ignore_ascii_case(team.captain.trim()))
                .ok_or_else(|| {
                    format!(
                        "draft.json: captain \"{}\" is not a player in players.csv \
                         (reserves cannot captain)",
                        team.captain
                    )
                })?;
            if teams.iter().any(|other: &Team| other.captain == captain) {
                return Err(format!("draft.json: \"{}\" captains two teams", team.captain));
            }
            teams.push(Team {
                name: team.name,
                color: team.color,
                budget: team.budget,
                captain,
            });
        }
        if teams.len() < 2 {
            return Err("draft.json: the draft needs at least two teams".to_string());
        }
        if players.len() < teams.len() * TEAM_SIZE {
            return Err(format!(
                "players.csv has {} players outside the reserves, but {} teams of {TEAM_SIZE} need {}",
                players.len(),
                teams.len(),
                teams.len() * TEAM_SIZE
            ));
        }
        for team in &teams {
            if team.budget < (TEAM_SIZE - 1) as u32 {
                return Err(format!(
                    "draft.json: {} needs a budget of at least ${} ($1 a player)",
                    team.name,
                    TEAM_SIZE - 1
                ));
            }
        }

        let host_team = match &config.host {
            None => None,
            Some(host) => Some(
                teams
                    .iter()
                    .position(|team| players[team.captain].id.eq_ignore_ascii_case(host.trim()))
                    .ok_or_else(|| format!("draft.json: the host \"{host}\" is not one of the captains"))?,
            ),
        };

        let draft = Draft {
            players,
            teams,
            host_team,
            nominate_ms: config.nominate_seconds.max(1) * 1000,
            bid_ms: config.bid_seconds.max(1) * 1000,
            sales: Vec::new(),
            turn: 0,
            phase: Phase::Waiting,
            log: Vec::new(),
        };
        if !draft.feasible(None) {
            return Err(
                "the captains and players.csv cannot make full teams: there are not enough \
                 players for some lane"
                    .to_string(),
            );
        }
        Ok(draft)
    }

    /// The team's id: its captain's summoner name.
    pub fn team_id(&self, team: usize) -> &str {
        &self.players[self.teams[team].captain].id
    }

    pub fn team_by_captain(&self, captain: &str) -> Option<usize> {
        let captain = captain.trim();
        (0..self.teams.len()).find(|&team| self.team_id(team).eq_ignore_ascii_case(captain))
    }

    /// A player's Riot ID without the #tag, as the page shows it.
    fn short_name(&self, player: usize) -> &str {
        let name = &self.players[player].summoner_name;
        name.split('#').next().unwrap_or(name)
    }

    pub fn log(&self) -> &[LogLine] {
        &self.log
    }

    /// Adds a line to the host's log.
    pub fn note(&mut self, now: u64, team: Option<usize>, kind: LogKind, text: String) {
        self.log.push(LogLine { at: now, team, kind, text });
        if self.log.len() > LOG_LINES {
            let extra = self.log.len() - LOG_LINES;
            self.log.drain(..extra);
        }
    }

    fn player_by_id(&self, id: &str) -> Option<usize> {
        self.players.iter().position(|player| player.id == id)
    }

    /// Which team each player is on, if any.
    fn owners(&self) -> Vec<Option<usize>> {
        let mut owners = vec![None; self.players.len()];
        for (team, details) in self.teams.iter().enumerate() {
            owners[details.captain] = Some(team);
        }
        for sale in &self.sales {
            owners[sale.player] = Some(sale.team);
        }
        owners
    }

    /// Captain first, then in the order they were bought.
    fn roster(&self, team: usize) -> Vec<usize> {
        std::iter::once(self.teams[team].captain)
            .chain(self.sales.iter().filter(|sale| sale.team == team).map(|sale| sale.player))
            .collect()
    }

    fn needed(&self, team: usize) -> usize {
        TEAM_SIZE.saturating_sub(self.roster(team).len())
    }

    fn money(&self, team: usize) -> u32 {
        let spent: u32 = self.sales.iter().filter(|sale| sale.team == team).map(|sale| sale.amount).sum();
        self.teams[team].budget.saturating_sub(spent)
    }

    /// The most a team can bid and still have $1 for every other open spot.
    fn max_bid(&self, team: usize) -> u32 {
        match self.needed(team) {
            0 => 0,
            needed => self.money(team).saturating_sub(needed as u32 - 1),
        }
    }

    fn all_full(&self) -> bool {
        (0..self.teams.len()).all(|team| self.needed(team) == 0)
    }

    /// Snake order: 0 1 2 3 4 5, then 5 4 3 2 1 0, and so on.
    fn slot_team(&self, slot: usize) -> usize {
        let count = self.teams.len();
        let position = slot % count;
        if (slot / count).is_multiple_of(2) { position } else { count - 1 - position }
    }

    /// Moves the turn past teams that are already full. False once every team
    /// is.
    fn skip_full_teams(&mut self) -> bool {
        if self.all_full() {
            return false;
        }
        while self.needed(self.slot_team(self.turn)) == 0 {
            self.turn += 1;
        }
        true
    }

    /// The next few nominators after the current one, as things stand now.
    fn upcoming(&self, count: usize) -> Vec<usize> {
        if self.all_full() {
            return Vec::new();
        }
        (self.turn + 1..)
            .map(|slot| self.slot_team(slot))
            .filter(|&team| self.needed(team) > 0)
            .take(count)
            .collect()
    }

    /// Whether `team` may take `player` from the pool: it has room, the player
    /// fits one of its lanes, and every team can still fill all five lanes.
    fn can_take(&self, team: usize, player: usize) -> bool {
        self.needed(team) > 0 && self.feasible(Some((player, team)))
    }

    /// Can every team still fill all five lanes? Each team has a slot per
    /// lane; each player can fill the slots for their lanes, on their own team
    /// if they have one and on any team if they are still in the pool. Every
    /// slot must get a player, and everyone already on a team must get a slot.
    ///
    /// `extra` tries one more pool player on a team first.
    fn feasible(&self, extra: Option<(usize, usize)>) -> bool {
        let mut owners = self.owners();
        if let Some((player, team)) = extra {
            if owners[player].is_some() {
                return false;
            }
            owners[player] = Some(team);
        }

        let teams = self.teams.len();
        let mut sizes = vec![0; teams];
        for &team in owners.iter().flatten() {
            sizes[team] += 1;
        }
        if sizes.iter().any(|&size| size > TEAM_SIZE) {
            return false;
        }

        let slots_for = |player: usize| -> Vec<usize> {
            let lanes = self.players[player].lanes();
            match owners[player] {
                Some(team) => lanes.iter().map(|lane| team * TEAM_SIZE + lane).collect(),
                None => (0..teams)
                    .flat_map(|team| lanes.iter().map(move |lane| team * TEAM_SIZE + lane))
                    .collect(),
            }
        };
        let options: Vec<Vec<usize>> = (0..self.players.len()).map(slots_for).collect();

        // Players on a team go first. Adding a player never unseats one who
        // already has a slot, so if they all fit, they stay fitted.
        let mut order: Vec<usize> = (0..self.players.len()).collect();
        order.sort_by_key(|&player| owners[player].is_none());

        let mut holder = vec![None; teams * TEAM_SIZE];
        let mut filled = 0;
        for player in order {
            let mut seen = vec![false; holder.len()];
            if seat(player, &options, &mut holder, &mut seen) {
                filled += 1;
            } else if owners[player].is_some() {
                return false;
            }
        }
        filled == holder.len()
    }

    /// The team's players in their lanes, mains first where it can.
    fn lineup(&self, team: usize) -> Vec<Option<usize>> {
        let mut roster = self.roster(team);
        // Players with fewer lanes choose first, so a Fill player takes what
        // is left.
        roster.sort_by_key(|&player| self.players[player].lanes().len());
        let options: Vec<Vec<usize>> = roster.iter().map(|&player| self.players[player].lanes()).collect();
        let mut holder = vec![None; TEAM_SIZE];
        for index in 0..roster.len() {
            let mut seen = vec![false; TEAM_SIZE];
            seat(index, &options, &mut holder, &mut seen);
        }
        holder.into_iter().map(|index| index.map(|index| roster[index])).collect()
    }

    // --- moves ---------------------------------------------------------------

    pub fn start(&mut self, now: u64) -> Rule {
        if !matches!(self.phase, Phase::Waiting) {
            return Err("The draft has already started.".into());
        }
        self.note(now, None, LogKind::Host, "The host started the draft.".to_string());
        self.open_nominations(now);
        Ok(())
    }

    fn open_nominations(&mut self, now: u64) {
        self.phase = if self.skip_full_teams() {
            Phase::Nominating { deadline: now + self.nominate_ms }
        } else {
            self.note(now, None, LogKind::Done, "The draft is done: every team has five players.".to_string());
            Phase::Done
        };
    }

    pub fn nominate(&mut self, team: usize, player_id: &str, amount: u32, now: u64) -> Rule {
        self.tick(now);
        if !matches!(self.phase, Phase::Nominating { .. }) {
            return Err("It is not time to put a player up.".into());
        }
        if self.slot_team(self.turn) != team {
            return Err("It is not your turn to put a player up.".into());
        }
        let player = self.player_by_id(player_id).ok_or("There is no such player.")?;
        if self.owners()[player].is_some() {
            return Err("That player is already on a team.".into());
        }
        if !self.can_take(team, player) {
            return Err(self.lane_refusal(player));
        }
        let max = self.max_bid(team);
        if amount < 1 || amount > max {
            return Err(format!("Open the bidding at $1 to ${max}."));
        }
        self.phase = Phase::Bidding {
            auction: Auction { player, nominator: team, leader: team, amount },
            deadline: now + self.bid_ms,
        };
        let text = format!("{} put up {} at ${amount}.", self.teams[team].name, self.short_name(player));
        self.note(now, Some(team), LogKind::Nominate, text);
        Ok(())
    }

    pub fn bid(&mut self, team: usize, amount: u32, now: u64) -> Rule {
        // A bid that lands after the clock ran out is too late.
        self.tick(now);
        let Phase::Bidding { auction, .. } = &self.phase else {
            return Err("Nobody is up for auction right now.".into());
        };
        let (player, nominator, leader, current) =
            (auction.player, auction.nominator, auction.leader, auction.amount);

        if leader == team {
            return Err("You already have the top bid.".into());
        }
        if self.needed(team) == 0 {
            return Err("Your team is full.".into());
        }
        if amount <= current {
            return Err(format!("Bid more than ${current}."));
        }
        let max = self.max_bid(team);
        if amount > max {
            return Err(format!(
                "You can bid at most ${max}: you need $1 for each other spot you still have to fill."
            ));
        }
        if !self.can_take(team, player) {
            return Err(self.lane_refusal(player));
        }

        self.phase = Phase::Bidding {
            auction: Auction { player, nominator, leader: team, amount },
            deadline: now + self.bid_ms,
        };
        let text = format!("{} raised the bid to ${amount}.", self.teams[team].name);
        self.note(now, Some(team), LogKind::Bid, text);
        Ok(())
    }

    fn lane_refusal(&self, player: usize) -> String {
        format!(
            "Your team cannot take {}: either no open lane of yours fits them, or it would leave \
             a team unable to fill every lane.",
            self.players[player].summoner_name
        )
    }

    /// Runs the clocks. True when something changed.
    pub fn tick(&mut self, now: u64) -> bool {
        match &self.phase {
            Phase::Nominating { deadline } if now >= *deadline => {
                let team = self.slot_team(self.turn);
                let reason = format!("{} ran out of time to put a player up.", self.teams[team].name);
                self.note(now, Some(team), LogKind::Pause, format!("{reason} The draft is paused."));
                self.phase = Phase::Paused { auction: None, remaining: None, reason };
                true
            }
            Phase::Bidding { auction, deadline } if now >= *deadline => {
                let auction = auction.clone();
                self.sales.push(Sale {
                    player: auction.player,
                    team: auction.leader,
                    amount: auction.amount,
                    turn: self.turn,
                });
                let text = format!(
                    "{} bought {} for ${}.",
                    self.teams[auction.leader].name,
                    self.short_name(auction.player),
                    auction.amount
                );
                self.note(now, Some(auction.leader), LogKind::Sold, text);
                self.turn += 1;
                self.open_nominations(now);
                true
            }
            _ => false,
        }
    }

    // --- host ----------------------------------------------------------------

    pub fn pause(&mut self, now: u64) -> Rule {
        self.pause_because(now, "The host paused the draft.".to_string())
    }

    /// Stops the clock with `reason` shown to everyone, keeping any auction.
    pub fn pause_because(&mut self, now: u64, reason: String) -> Rule {
        self.tick(now);
        let logged = reason.clone();
        self.phase = match &self.phase {
            Phase::Nominating { .. } => Phase::Paused { auction: None, remaining: None, reason },
            Phase::Bidding { auction, deadline } => Phase::Paused {
                auction: Some(auction.clone()),
                remaining: Some(deadline.saturating_sub(now)),
                reason,
            },
            _ => return Err("The draft is not running.".into()),
        };
        self.note(now, None, LogKind::Pause, logged);
        Ok(())
    }

    pub fn resume(&mut self, now: u64) -> Rule {
        let Phase::Paused { auction, remaining, .. } = &self.phase else {
            return Err("The draft is not paused.".into());
        };
        match auction {
            Some(auction) => {
                let left = remaining.unwrap_or(self.bid_ms).max(MIN_RESUME_MS);
                self.phase = Phase::Bidding { auction: auction.clone(), deadline: now + left };
            }
            None => self.open_nominations(now),
        }
        self.note(now, None, LogKind::Host, "The host resumed the draft.".to_string());
        Ok(())
    }

    /// Calls off the auction in progress. The same team nominates again once
    /// the host resumes.
    pub fn cancel(&mut self, now: u64) -> Rule {
        let auction = match &self.phase {
            Phase::Bidding { auction, .. } | Phase::Paused { auction: Some(auction), .. } => auction,
            _ => return Err("There is no auction to call off.".into()),
        };
        let reason = format!(
            "The host called off the auction for {}.",
            self.players[auction.player].summoner_name
        );
        self.note(now, None, LogKind::Host, reason.clone());
        self.phase = Phase::Paused { auction: None, remaining: None, reason };
        Ok(())
    }

    /// Takes back the last sale: the player returns to the pool, the money to
    /// the team, and the turn to whoever nominated them.
    pub fn undo(&mut self, now: u64) -> Rule {
        let sale = self.sales.pop().ok_or("Nobody has been bought yet.")?;
        self.turn = sale.turn;
        let reason = format!(
            "The host undid {}'s sale to {}. The ${} is back in their budget.",
            self.players[sale.player].summoner_name, self.teams[sale.team].name, sale.amount
        );
        self.note(now, Some(sale.team), LogKind::Host, reason.clone());
        self.phase = Phase::Paused { auction: None, remaining: None, reason };
        Ok(())
    }

    /// Wipes every sale and the log.
    pub fn reset(&mut self, now: u64) {
        self.sales.clear();
        self.turn = 0;
        self.phase = Phase::Waiting;
        self.log.clear();
        self.note(now, None, LogKind::Host, "The host reset the draft.".to_string());
    }

    // --- saving --------------------------------------------------------------

    pub fn snapshot(&self) -> Snapshot {
        let auction = match &self.phase {
            Phase::Bidding { auction, .. } | Phase::Paused { auction: Some(auction), .. } => Some(AuctionRecord {
                player: self.players[auction.player].id.clone(),
                nominator: self.team_id(auction.nominator).to_string(),
                leader: self.team_id(auction.leader).to_string(),
                amount: auction.amount,
            }),
            _ => None,
        };
        Snapshot {
            started: !matches!(self.phase, Phase::Waiting),
            turn: self.turn,
            sales: self
                .sales
                .iter()
                .map(|sale| SaleRecord {
                    player: self.players[sale.player].id.clone(),
                    team: self.team_id(sale.team).to_string(),
                    amount: sale.amount,
                    turn: sale.turn,
                })
                .collect(),
            auction,
        }
    }

    /// Replaces the draft with a saved one. It comes back paused, so nothing
    /// moves until the host resumes. Nothing changes if the snapshot does not
    /// fit the current players and captains.
    pub fn restore(&mut self, snapshot: &Snapshot, reason: &str, now: u64) -> Rule {
        let mut next = self.clone();
        next.sales.clear();
        for record in &snapshot.sales {
            let player = next
                .player_by_id(&record.player)
                .ok_or_else(|| format!("The backup has a player who is not in the pool: {}.", record.player))?;
            let team = next
                .team_by_captain(&record.team)
                .ok_or_else(|| format!("The backup has a captain who is not in the draft: {}.", record.team))?;
            if next.owners()[player].is_some() {
                return Err(format!("The backup puts {} on two teams.", record.player));
            }
            next.sales.push(Sale { player, team, amount: record.amount, turn: record.turn });
        }
        if !next.feasible(None) {
            return Err("The backup does not leave every team able to fill its lanes.".into());
        }

        let auction = match &snapshot.auction {
            Some(record) => {
                let find_team = |id: &str| {
                    next.team_by_captain(id)
                        .ok_or_else(|| format!("The backup has a captain who is not in the draft: {id}."))
                };
                let player = next
                    .player_by_id(&record.player)
                    .filter(|&player| next.owners()[player].is_none())
                    .ok_or("The backup's auction is for a player who is not in the pool.")?;
                Some(Auction {
                    player,
                    nominator: find_team(&record.nominator)?,
                    leader: find_team(&record.leader)?,
                    amount: record.amount,
                })
            }
            None => None,
        };

        next.turn = snapshot.turn;
        next.phase = if !snapshot.started {
            Phase::Waiting
        } else if next.all_full() {
            Phase::Done
        } else {
            if auction.is_none() {
                next.skip_full_teams();
            }
            Phase::Paused {
                remaining: auction.as_ref().map(|_| next.bid_ms),
                auction,
                reason: reason.to_string(),
            }
        };
        next.note(now, None, LogKind::Host, reason.to_string());
        *self = next;
        Ok(())
    }

    // --- what the page sees --------------------------------------------------

    /// The whole draft, for the page. Nothing in it is secret.
    pub fn view(&self) -> Value {
        let owners = self.owners();
        let pool: Vec<usize> = (0..self.players.len()).filter(|&player| owners[player].is_none()).collect();
        let id = |player: usize| self.players[player].id.as_str();

        let teams: Vec<Value> = self
            .teams
            .iter()
            .enumerate()
            .map(|(team, details)| {
                let eligible: Vec<&str> = if self.needed(team) == 0 {
                    Vec::new()
                } else {
                    pool.iter().filter(|&&player| self.can_take(team, player)).map(|&player| id(player)).collect()
                };
                json!({
                    "id": self.team_id(team),
                    "name": details.name,
                    "color": details.color,
                    "budget": details.budget,
                    "money": self.money(team),
                    "needed": self.needed(team),
                    "maxBid": self.max_bid(team),
                    "captain": id(details.captain),
                    "roster": self.roster(team).into_iter().map(id).collect::<Vec<_>>(),
                    "lineup": self.lineup(team).into_iter().map(|player| player.map(id)).collect::<Vec<_>>(),
                    "eligible": eligible,
                })
            })
            .collect();

        let (status, deadline, remaining, reason, auction) = match &self.phase {
            Phase::Waiting => ("waiting", None, None, None, None),
            Phase::Nominating { deadline } => ("nominating", Some(*deadline), None, None, None),
            Phase::Bidding { auction, deadline } => ("bidding", Some(*deadline), None, None, Some(auction)),
            Phase::Paused { auction, remaining, reason } => {
                ("paused", None, *remaining, Some(reason.as_str()), auction.as_ref())
            }
            Phase::Done => ("done", None, None, None, None),
        };
        let nominator = match self.phase {
            Phase::Done | Phase::Waiting => None,
            _ => Some(self.slot_team(self.turn)),
        };

        json!({
            "status": status,
            "deadline": deadline,
            "remaining": remaining,
            "reason": reason,
            "nominator": nominator,
            "auction": auction.map(|auction| json!({
                "player": id(auction.player),
                "nominator": auction.nominator,
                "leader": auction.leader,
                "amount": auction.amount,
            })),
            "upcoming": self.upcoming(TEAM_SIZE + 1),
            "nominateSeconds": self.nominate_ms / 1000,
            "bidSeconds": self.bid_ms / 1000,
            "teams": teams,
            "players": self.players,
            "sales": self.sales.iter().map(|sale| json!({
                "player": id(sale.player),
                "team": sale.team,
                "amount": sale.amount,
            })).collect::<Vec<_>>(),
            "snapshot": self.snapshot(),
        })
    }
}

/// One step of Kuhn's matching: finds `player` a slot, moving earlier players
/// to other slots of theirs if that frees one up.
fn seat(player: usize, options: &[Vec<usize>], holder: &mut [Option<usize>], seen: &mut [bool]) -> bool {
    for &slot in &options[player] {
        if seen[slot] {
            continue;
        }
        seen[slot] = true;
        if holder[slot].is_none_or(|other| seat(other, options, holder, seen)) {
            holder[slot] = Some(player);
            return true;
        }
    }
    false
}

/// Reads players.csv the same way `frontend/src/players.ts` does, leaving out
/// reserves.
fn read_players(text: &str) -> Result<Vec<Player>, String> {
    let rows = parse_csv(text);
    let Some((header, rows)) = rows.split_first() else {
        return Err("players.csv is empty".to_string());
    };
    let names: Vec<String> = header.iter().map(|name| name.to_lowercase()).collect();
    let column = |name: &str| {
        names
            .iter()
            .position(|column| column == name)
            .ok_or_else(|| format!("players.csv has no \"{name}\" column"))
    };
    let (name, summoner, rank, main, secondary) = (
        column("name")?,
        column("summoner name")?,
        column("peak rank")?,
        column("main role")?,
        column("secondary role")?,
    );
    let reserve = column("reserve").ok();
    let cell = |row: &[String], index: usize| row.get(index).cloned().unwrap_or_default();

    let mut players: Vec<Player> = Vec::new();
    for row in rows {
        let summoner_name = cell(row, summoner);
        if summoner_name.is_empty() {
            continue;
        }
        if reserve.is_some_and(|index| cell(row, index).eq_ignore_ascii_case("yes")) {
            continue;
        }
        if players.iter().any(|player| player.id.eq_ignore_ascii_case(&summoner_name)) {
            return Err(format!("players.csv lists {summoner_name} twice"));
        }
        let peak_rank = cell(row, rank);
        players.push(Player {
            id: summoner_name.clone(),
            name: cell(row, name),
            summoner_name,
            peak_rank: if peak_rank.is_empty() { "Unranked".to_string() } else { peak_rank },
            main_role: Role::parse(&cell(row, main)),
            secondary_role: Role::parse(&cell(row, secondary)),
            is_reserve: false,
        });
    }
    Ok(players)
}

/// Splits CSV into trimmed cells. Handles quoted cells and Excel's BOM.
fn parse_csv(text: &str) -> Vec<Vec<String>> {
    let source = text.trim_start_matches('\u{feff}').replace("\r\n", "\n").replace('\r', "\n");
    let mut rows = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut cell = String::new();
    let mut quoted = false;
    let mut chars = source.chars().peekable();

    let end_row = |row: &mut Vec<String>, cell: &mut String, rows: &mut Vec<Vec<String>>| {
        row.push(cell.trim().to_string());
        cell.clear();
        if row.iter().any(|value| !value.is_empty()) {
            rows.push(std::mem::take(row));
        } else {
            row.clear();
        }
    };

    while let Some(char) = chars.next() {
        if quoted {
            if char != '"' {
                cell.push(char);
            } else if chars.peek() == Some(&'"') {
                cell.push('"');
                chars.next();
            } else {
                quoted = false;
            }
        } else {
            match char {
                '"' => quoted = true,
                ',' => {
                    row.push(cell.trim().to_string());
                    cell.clear();
                }
                '\n' => end_row(&mut row, &mut cell, &mut rows),
                _ => cell.push(char),
            }
        }
    }
    end_row(&mut row, &mut cell, &mut rows);
    rows
}

#[cfg(test)]
mod tests {
    use super::*;

    fn draft() -> Draft {
        Draft::load(Path::new("data")).expect("the committed draft config loads")
    }

    fn pool_player(draft: &Draft, team: usize) -> String {
        let view = draft.view();
        view["teams"][team]["eligible"][0].as_str().expect("someone is eligible").to_string()
    }

    #[test]
    fn snake_order_turns_back() {
        let draft = draft();
        let order: Vec<usize> = (0..12).map(|slot| draft.slot_team(slot)).collect();
        assert_eq!(order, vec![0, 1, 2, 3, 4, 5, 5, 4, 3, 2, 1, 0]);
    }

    #[test]
    fn max_bid_keeps_a_dollar_per_spot() {
        let draft = draft();
        let budget = draft.teams[0].budget;
        assert_eq!(draft.max_bid(0), budget - 3);
    }

    #[test]
    fn a_full_auction_runs_to_the_end() {
        let mut draft = draft();
        let mut now = 1_000;
        draft.start(now).unwrap();
        let mut sold = 0;
        while !matches!(draft.phase, Phase::Done) {
            let Phase::Nominating { .. } = draft.phase else { panic!("expected a nomination") };
            let team = draft.slot_team(draft.turn);
            let player = pool_player(&draft, team);
            draft.nominate(team, &player, 1, now).unwrap();
            // Someone else outbids if they can.
            let other = (0..draft.teams.len())
                .find(|&other| other != team && draft.view()["teams"][other]["eligible"]
                    .as_array().unwrap().iter().any(|id| id == player.as_str()));
            if let Some(other) = other {
                draft.bid(other, 2, now).unwrap();
            }
            now += draft.bid_ms;
            assert!(draft.tick(now));
            sold += 1;
        }
        assert_eq!(sold, draft.teams.len() * (TEAM_SIZE - 1));
        for team in 0..draft.teams.len() {
            assert_eq!(draft.needed(team), 0);
            assert!(draft.lineup(team).iter().all(Option::is_some), "every lane is filled");
        }
    }

    /// Up next follows the snake (the last team in a round goes twice in a
    /// row), and a full team drops out of it and loses its turns.
    #[test]
    fn full_teams_drop_out_of_the_order() {
        let mut draft = draft();
        let mut now = 0;
        draft.start(now).unwrap();
        assert_eq!(draft.upcoming(TEAM_SIZE + 1), vec![1, 2, 3, 4, 5, 5]);

        // Ben (team 0) buys whoever the first four nominators put up.
        while draft.needed(0) > 0 {
            let nominator = draft.slot_team(draft.turn);
            let view = draft.view();
            let fits = |team: usize, id: &serde_json::Value| view["teams"][team]["eligible"].as_array().unwrap().contains(id);
            let player = view["teams"][nominator]["eligible"].as_array().unwrap().iter()
                .find(|id| fits(0, id)).expect("a player both teams can take").as_str().unwrap().to_string();
            draft.nominate(nominator, &player, 1, now).unwrap();
            if nominator != 0 {
                draft.bid(0, 2, now).unwrap();
            }
            now += draft.bid_ms;
            draft.tick(now);
        }
        assert_eq!(draft.turn, 4, "Ben filled up on the first four turns");
        assert_eq!(draft.upcoming(TEAM_SIZE + 1), vec![5, 5, 4, 3, 2, 1], "Ben is gone from Up next");

        // From here every nominator keeps their own pick, to the end; Ben's
        // snake turns (slots 11 and 12) are skipped.
        while !matches!(draft.phase, Phase::Done) {
            let nominator = draft.slot_team(draft.turn);
            assert_ne!(nominator, 0, "a full team never nominates");
            assert!(!draft.upcoming(TEAM_SIZE + 1).contains(&0));
            let player = pool_player(&draft, nominator);
            draft.nominate(nominator, &player, 1, now).unwrap();
            now += draft.bid_ms;
            draft.tick(now);
        }
        assert!(draft.upcoming(TEAM_SIZE + 1).is_empty());
    }

    /// A hundred random drafts: whatever captains pick, every team ends up
    /// with all five lanes filled, and the lock turns some picks away.
    #[test]
    fn random_drafts_always_finish() {
        let mut seed: u64 = 7;
        let mut random = move |below: usize| {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            ((seed >> 33) as usize) % below
        };
        let mut refused = 0;
        for _ in 0..100 {
            let mut draft = draft();
            let mut now = 0;
            draft.start(now).unwrap();
            while !matches!(draft.phase, Phase::Done) {
                let team = draft.slot_team(draft.turn);
                let view = draft.view();
                let eligible = view["teams"][team]["eligible"].as_array().unwrap().clone();
                let pool = draft.owners().iter().filter(|owner| owner.is_none()).count();
                refused += pool - eligible.len();
                let player = eligible[random(eligible.len())].as_str().unwrap().to_string();
                draft.nominate(team, &player, 1, now).unwrap();
                for _ in 0..random(4) {
                    let bidder = random(draft.teams.len());
                    let Phase::Bidding { auction, .. } = &draft.phase else { unreachable!() };
                    let amount = auction.amount + 1 + random(20) as u32;
                    let _ = draft.bid(bidder, amount, now);
                }
                now += draft.bid_ms;
                draft.tick(now);
            }
            for team in 0..draft.teams.len() {
                assert!(draft.lineup(team).iter().all(Option::is_some));
                assert!(draft.money(team) <= draft.teams[team].budget);
            }
        }
        assert!(refused > 0, "the lane lock should turn some picks away");
    }

    #[test]
    fn nominating_late_pauses() {
        let mut draft = draft();
        draft.start(0).unwrap();
        assert!(draft.tick(draft.nominate_ms));
        assert!(matches!(draft.phase, Phase::Paused { auction: None, .. }));
        draft.resume(100_000).unwrap();
        assert!(matches!(draft.phase, Phase::Nominating { .. }));
    }

    #[test]
    fn undo_and_restore_round_trip() {
        let mut draft = draft();
        draft.start(0).unwrap();
        let team = draft.slot_team(draft.turn);
        let player = pool_player(&draft, team);
        draft.nominate(team, &player, 7, 0).unwrap();
        draft.tick(draft.bid_ms);
        assert_eq!(draft.money(team), draft.teams[team].budget - 7);

        let saved = draft.snapshot();
        let mut copy = self::draft();
        copy.restore(&saved, "restored", 0).unwrap();
        assert_eq!(copy.snapshot().sales.len(), 1);

        draft.undo(0).unwrap();
        assert_eq!(draft.money(team), draft.teams[team].budget);
        assert_eq!(draft.slot_team(draft.turn), team);
    }

    #[test]
    fn bids_respect_the_rules() {
        let mut draft = draft();
        draft.start(0).unwrap();
        let team = draft.slot_team(draft.turn);
        let player = pool_player(&draft, team);
        assert!(draft.nominate(team, &player, 0, 0).is_err());
        draft.nominate(team, &player, 1, 0).unwrap();
        assert!(draft.bid(team, 5, 0).is_err(), "cannot outbid yourself");
        let other = (team + 1) % draft.teams.len();
        assert!(draft.bid(other, 1, 0).is_err(), "must beat the current bid");
        let too_much = draft.max_bid(other) + 1;
        assert!(draft.bid(other, too_much, 0).is_err(), "must keep $1 a spot");
    }
}
