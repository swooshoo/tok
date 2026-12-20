//! The live draft's connection: one WebSocket per open page.
//!
//! A page joins by sending a passcode from `[draft]` in secrets.toml. A
//! captain's code lets it nominate and bid for that captain's team; the host
//! code adds the host controls. One page can send both. The spectator code
//! (optional) only watches. Until a page has sent a good code it is told
//! nothing about the draft.
//!
//! Every change is sent to every page that has joined, and saved to
//! `TOK_DRAFT_STATE_FILE` (default `draft-state.json`) so a restart can pick
//! up where it left off. Every page also gets the draft log; the host's
//! pages get it with the switch for the bots ([`crate::draft::Bots`]), which
//! captains never see.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::Router;
use axum::extract::State;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::response::Response;
use axum::routing::get;
use serde::Deserialize;
use serde_json::json;
use tokio::sync::watch;

use crate::draft::{Bots, Draft, LogKind, Snapshot};
use crate::secrets::DraftSecrets;

/// How often the clocks are checked.
const TICK: Duration = Duration::from_millis(100);
/// Keeps idle connections from being dropped by proxies along the way.
const KEEPALIVE: Duration = Duration::from_secs(25);
/// A wrong passcode costs this long, which makes guessing slow.
const WRONG_CODE_DELAY: Duration = Duration::from_millis(800);

#[derive(Debug, Clone, Copy)]
enum Access {
    Host,
    Captain(usize),
    /// Sees everything a captain does, and can do nothing.
    Spectator,
}

pub struct DraftHub {
    draft: Mutex<Draft>,
    codes: HashMap<String, Access>,
    /// The team the host also drafts for, so one passcode does both.
    host_team: Option<usize>,
    /// Why every code is refused, when the draft has no passcodes set.
    unconfigured: Option<String>,
    /// The latest state as JSON, for every page that has joined.
    state: watch::Sender<Arc<str>>,
    /// The draft log as JSON: with the bots' switch for the host's pages,
    /// and without it (or the bots' own lines) for captains.
    log: watch::Sender<LogMessages>,
    /// Stand-in captains for teams nobody is drafting for, unless
    /// `TOK_DRAFT_BOTS=0`. Locked after `draft`.
    bots: Option<Mutex<Bots>>,
    /// How many open pages draft for each team. Locked after `draft`.
    present: Mutex<Vec<usize>>,
    save_to: PathBuf,
}

impl DraftHub {
    /// Checks the passcodes against the captains, restores a saved draft if
    /// there is one, and starts the clock.
    pub fn start(mut draft: Draft, secrets: Option<DraftSecrets>) -> Result<Arc<Self>, String> {
        let save_to = PathBuf::from(
            std::env::var("TOK_DRAFT_STATE_FILE").unwrap_or_else(|_| "draft-state.json".to_string()),
        );

        let mut codes = HashMap::new();
        let unconfigured = match secrets {
            None => Some(
                "The draft has no passcodes yet. Add a [draft] section to the server's secrets.toml."
                    .to_string(),
            ),
            Some(secrets) => {
                let mut add = |code: &str, access: Access, whose: &str| -> Result<(), String> {
                    let code = code.trim();
                    if code.is_empty() {
                        return Err(format!("secrets.toml: the draft passcode for {whose} is empty"));
                    }
                    if codes.insert(code.to_string(), access).is_some() {
                        return Err(format!("secrets.toml: two draft passcodes are the same ({whose})"));
                    }
                    Ok(())
                };
                add(&secrets.host, Access::Host, "the host")?;
                if let Some(code) = &secrets.spectator {
                    add(code, Access::Spectator, "spectators")?;
                }
                for (captain, code) in &secrets.captains {
                    let team = draft.team_by_captain(captain).ok_or_else(|| {
                        format!("secrets.toml: [draft.captains] has \"{captain}\", who is not a captain in draft.json")
                    })?;
                    // The host's own passcode drafts for this team; a second
                    // code for it would only be confusing.
                    if draft.host_team == Some(team) {
                        tracing::warn!(captain = %captain, "ignored this captain's draft passcode: they host, so the host passcode is theirs");
                        continue;
                    }
                    add(code, Access::Captain(team), captain)?;
                }
                for team in 0..draft.teams.len() {
                    if draft.host_team == Some(team) {
                        continue;
                    }
                    let id = draft.team_id(team);
                    if !secrets.captains.keys().any(|captain| captain.trim().eq_ignore_ascii_case(id)) {
                        tracing::warn!(captain = %id, "no draft passcode for this captain: they cannot join");
                    }
                }
                None
            }
        };

        if let Ok(raw) = std::fs::read_to_string(&save_to) {
            let restored = serde_json::from_str::<Snapshot>(&raw)
                .map_err(|error| error.to_string())
                .and_then(|snapshot| {
                    draft.restore(&snapshot, "The draft server restarted. The host can resume.", now_ms())
                });
            match restored {
                Ok(()) => tracing::info!(file = %save_to.display(), "picked up the saved draft"),
                Err(error) => tracing::warn!(file = %save_to.display(), %error, "ignored the saved draft"),
            }
        }

        // Bots stand in for captains who are not here, when the host turns
        // them on. TOK_DRAFT_BOTS=0 takes the switch away.
        let bots_allowed = std::env::var("TOK_DRAFT_BOTS").map_or(true, |value| value.trim() != "0");
        let bots = bots_allowed.then(|| Mutex::new(Bots::new(now_ms())));

        let (state, _) = watch::channel(Arc::from(draft.view().to_string()));
        let (log, _) = watch::channel(LogMessages { host: Arc::from(""), captain: Arc::from("") });
        let host_team = draft.host_team;
        let present = Mutex::new(vec![0; draft.teams.len()]);
        let hub = Arc::new(Self {
            draft: Mutex::new(draft),
            codes,
            host_team,
            unconfigured,
            state,
            log,
            bots,
            present,
            save_to,
        });
        hub.publish_log(&hub.draft.lock().expect("draft lock"));

        let clock = Arc::clone(&hub);
        tokio::spawn(async move {
            let mut every = tokio::time::interval(TICK);
            loop {
                every.tick().await;
                let now = now_ms();
                let mut draft = clock.draft.lock().expect("draft lock");
                let mut changed = draft.tick(now);
                if let Some(bots) = &clock.bots {
                    let mut bots = bots.lock().expect("bots lock");
                    let playing = clock.playing(&draft, &bots);
                    changed |= bots.step(&mut draft, &playing, now);
                }
                if changed {
                    clock.publish(&draft);
                }
            }
        });

        Ok(hub)
    }

    /// Sends the new state to everyone and saves it.
    fn publish(&self, draft: &Draft) {
        self.state.send_replace(Arc::from(draft.view().to_string()));
        self.publish_log(draft);
        let saved = serde_json::to_string_pretty(&draft.snapshot()).expect("snapshot serialises");
        if let Err(error) = std::fs::write(&self.save_to, saved) {
            tracing::warn!(file = %self.save_to.display(), %error, "could not save the draft");
        }
    }

    /// Sends the log to every page: the host's with the bots' switch.
    fn publish_log(&self, draft: &Draft) {
        let bots = self.bots.as_ref().map(|bots| {
            let bots = bots.lock().expect("bots lock");
            let playing = self.playing(draft, &bots);
            let teams: Vec<usize> = (0..playing.len()).filter(|&team| playing[team]).collect();
            json!({ "available": true, "on": bots.on, "mine": bots.mine, "teams": teams })
        });
        let off = json!({ "available": false, "on": false, "mine": false, "teams": [] });
        let host = json!({
            "type": "log",
            "lines": draft.log(),
            "bots": bots.unwrap_or_else(|| off.clone()),
        });
        let lines: Vec<_> = draft.log().iter().filter(|line| !matches!(line.kind, LogKind::Bots)).collect();
        let captain = json!({ "type": "log", "lines": lines, "bots": off });
        self.log.send_replace(LogMessages {
            host: Arc::from(host.to_string()),
            captain: Arc::from(captain.to_string()),
        });
    }

    /// The teams the bots play: every team nobody is drafting for, and the
    /// host's own team if the host asked.
    fn playing(&self, draft: &Draft, bots: &Bots) -> Vec<bool> {
        let present = self.present.lock().expect("present lock");
        (0..draft.teams.len())
            .map(|team| present[team] == 0 || (bots.mine && self.host_team == Some(team)))
            .collect()
    }

    /// Moves a page from one team to another (or to none), so the bots know
    /// who is here, and tells the host.
    fn seat(&self, who: &mut Seat, team: Option<usize>) {
        let draft = self.draft.lock().expect("draft lock");
        {
            let mut present = self.present.lock().expect("present lock");
            if let Some(old) = who.team {
                present[old] = present[old].saturating_sub(1);
            }
            if let Some(new) = team {
                present[new] += 1;
            }
        }
        who.team = team;
        self.publish_log(&draft);
    }

    async fn handle(&self, who: &mut Seat, text: &str) -> Option<String> {
        let Ok(message) = serde_json::from_str::<ClientMessage>(text) else {
            return Some(error("The server did not understand that."));
        };

        if let ClientMessage::Join { code } = &message {
            if let Some(reason) = &self.unconfigured {
                return Some(refused(reason));
            }
            let Some(access) = self.codes.get(code.trim()).copied() else {
                tokio::time::sleep(WRONG_CODE_DELAY).await;
                return Some(refused("That passcode is not right."));
            };
            match access {
                Access::Host => {
                    who.host = true;
                    if self.host_team.is_some() {
                        self.seat(who, self.host_team);
                    }
                }
                Access::Captain(team) => self.seat(who, Some(team)),
                Access::Spectator => who.spectator = true,
            }
            return Some(
                json!({ "type": "joined", "team": who.team, "host": who.host, "spectator": who.spectator }).to_string(),
            );
        }

        if !who.joined() {
            return Some(error("Enter your passcode first."));
        }

        let now = now_ms();
        let mut draft = self.draft.lock().expect("draft lock");

        // Someone pressing Leave pauses a running draft, so nobody is bid
        // against or timed out while they are away. A dropped connection (a
        // refresh, a phone going to sleep) does not.
        // A spectator leaving changes nothing.
        if let ClientMessage::Leave = message {
            let reason = match who.team {
                Some(team) if !who.host => {
                    Some(format!("{} left the draft. The host can resume once they are back.", draft.teams[team].name))
                }
                _ if who.host => Some("The host left the draft. It picks up again when they are back.".to_string()),
                _ => None,
            };
            if let Some(reason) = reason
                && draft.pause_because(now, reason).is_ok()
            {
                self.publish(&draft);
            }
            drop(draft);
            self.seat(who, None);
            *who = Seat::default();
            return None;
        }

        let captain = || who.team.ok_or("Only captains can do that.".to_string());
        let host = || if who.host { Ok(()) } else { Err("Only the host can do that.".to_string()) };
        let outcome = match message {
            ClientMessage::Join { .. } | ClientMessage::Leave => unreachable!("handled above"),
            ClientMessage::Nominate { player, amount } => {
                captain().and_then(|team| draft.nominate(team, &player, amount, now))
            }
            ClientMessage::Bid { amount } => captain().and_then(|team| draft.bid(team, amount, now)),
            ClientMessage::Move { from, to } => captain().and_then(|team| draft.move_player(team, from, to)),
            ClientMessage::Host { action } => host().and_then(|()| match action {
                HostAction::Start => draft.start(now),
                HostAction::Pause => draft.pause(now),
                HostAction::Resume => draft.resume(now),
                HostAction::Cancel => draft.cancel(now),
                HostAction::Undo => draft.undo(now),
                HostAction::Reset => {
                    draft.reset(now);
                    Ok(())
                }
            }),
            ClientMessage::Restore { snapshot } => host().and_then(|()| {
                draft.restore(&snapshot, "Restored from the host's backup. The host can resume.", now)
            }),
            ClientMessage::Bots { on, mine } => host().and_then(|()| {
                let bots = self.bots.as_ref().ok_or("Bots only run on a test server.")?;
                let mut bots = bots.lock().expect("bots lock");
                bots.mine = mine;
                let playing = self.playing(&draft, &bots);
                bots.set(&mut draft, on, mine, &playing, now);
                Ok(())
            }),
        };

        match outcome {
            Ok(()) => {
                self.publish(&draft);
                None
            }
            Err(message) => Some(error(&message)),
        }
    }
}

/// The log as the host sees it, and as captains do.
#[derive(Debug, Clone)]
struct LogMessages {
    host: Arc<str>,
    captain: Arc<str>,
}

impl LogMessages {
    fn for_seat(&self, who: &Seat) -> String {
        if who.host { self.host.to_string() } else { self.captain.to_string() }
    }
}

/// What one open page is allowed to do.
#[derive(Debug, Default)]
struct Seat {
    team: Option<usize>,
    host: bool,
    spectator: bool,
}

impl Seat {
    fn joined(&self) -> bool {
        self.host || self.team.is_some() || self.spectator
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum ClientMessage {
    Join {
        code: String,
    },
    Nominate {
        player: String,
        #[serde(default = "one_dollar")]
        amount: u32,
    },
    Bid {
        amount: u32,
    },
    /// A captain swaps two of their lanes (0 top to 4 support).
    Move {
        from: usize,
        to: usize,
    },
    Host {
        action: HostAction,
    },
    /// The page is leaving on purpose (the Leave button), not just dropping.
    Leave,
    /// The host switches the bots on or off (`mine`: they play the host's
    /// team too).
    Bots {
        on: bool,
        #[serde(default)]
        mine: bool,
    },
    Restore {
        snapshot: Snapshot,
    },
}

fn one_dollar() -> u32 {
    1
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
enum HostAction {
    Start,
    Pause,
    Resume,
    Cancel,
    Undo,
    Reset,
}

pub fn router<S>(hub: Arc<DraftHub>) -> Router<S>
where
    S: Clone + Send + Sync + 'static,
{
    Router::new()
        .route("/draft/ws", get(connect))
        .route("/draft/health", get(|| async { "ok" }))
        .with_state(hub)
}

async fn connect(socket: WebSocketUpgrade, State(hub): State<Arc<DraftHub>>) -> Response {
    socket.on_upgrade(move |socket| serve(socket, hub))
}

async fn serve(mut socket: WebSocket, hub: Arc<DraftHub>) {
    let mut updates = hub.state.subscribe();
    let mut logs = hub.log.subscribe();
    let mut who = Seat::default();
    let mut keepalive = tokio::time::interval(KEEPALIVE);

    'serve: loop {
        let outgoing = tokio::select! {
            incoming = socket.recv() => {
                let text = match incoming {
                    Some(Ok(Message::Text(text))) => text,
                    Some(Ok(Message::Close(_))) | Some(Err(_)) | None => break,
                    Some(Ok(_)) => continue,
                };
                let (had_joined, was_host) = (who.joined(), who.host);
                let mut replies: Vec<String> = hub.handle(&mut who, text.as_str()).await.into_iter().collect();
                // Someone who just joined gets the draft and the log straight
                // away (the host's log, with the bots' switch, if they host).
                if !had_joined && who.joined() {
                    replies.push(state_message(&updates.borrow_and_update()));
                }
                if who.joined() && (!had_joined || (!was_host && who.host)) {
                    replies.push(logs.borrow_and_update().for_seat(&who));
                }
                replies
            }
            changed = logs.changed() => {
                if changed.is_err() {
                    break;
                }
                let log = logs.borrow_and_update().clone();
                if who.joined() { vec![log.for_seat(&who)] } else { Vec::new() }
            }
            changed = updates.changed() => {
                if changed.is_err() {
                    break;
                }
                let state = updates.borrow_and_update().clone();
                if who.joined() { vec![state_message(&state)] } else { Vec::new() }
            }
            _ = keepalive.tick() => {
                if socket.send(Message::Ping(Default::default())).await.is_err() {
                    break;
                }
                continue;
            }
        };

        for message in outgoing {
            if socket.send(Message::Text(message.into())).await.is_err() {
                break 'serve;
            }
        }
    }
    // A page that closes no longer counts as here, so the bots can take over
    // its team.
    hub.seat(&mut who, None);
}

/// The time goes in as it is sent, so the page can line its clock up with the
/// server's and show the countdowns right.
fn state_message(state: &str) -> String {
    format!(r#"{{"type":"state","serverNow":{},"state":{state}}}"#, now_ms())
}

/// The answer to a passcode that does not get in.
fn refused(message: &str) -> String {
    json!({ "type": "refused", "message": message }).to_string()
}

fn error(message: &str) -> String {
    json!({ "type": "error", "message": message }).to_string()
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis() as u64)
        .unwrap_or_default()
}
