//! The live draft's connection: one WebSocket per open page.
//!
//! A page joins by sending a passcode from `[draft]` in secrets.toml. A
//! captain's code lets it nominate and bid for that captain's team; the host
//! code adds the host controls. One page can send both. Until a page has sent
//! a good code it is told nothing about the draft, so there are no spectators.
//!
//! Every change is sent to every page that has joined, and saved to
//! `TOK_DRAFT_STATE_FILE` (default `draft-state.json`) so a restart can pick
//! up where it left off.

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

use crate::draft::{Draft, Snapshot};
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
                    draft.restore(&snapshot, "The draft server restarted. The host can resume.")
                });
            match restored {
                Ok(()) => tracing::info!(file = %save_to.display(), "picked up the saved draft"),
                Err(error) => tracing::warn!(file = %save_to.display(), %error, "ignored the saved draft"),
            }
        }

        let (state, _) = watch::channel(Arc::from(draft.view().to_string()));
        let host_team = draft.host_team;
        let hub = Arc::new(Self { draft: Mutex::new(draft), codes, host_team, unconfigured, state, save_to });

        let clock = Arc::clone(&hub);
        tokio::spawn(async move {
            let mut every = tokio::time::interval(TICK);
            loop {
                every.tick().await;
                let mut draft = clock.draft.lock().expect("draft lock");
                if draft.tick(now_ms()) {
                    clock.publish(&draft);
                }
            }
        });

        Ok(hub)
    }

    /// Sends the new state to everyone and saves it.
    fn publish(&self, draft: &Draft) {
        self.state.send_replace(Arc::from(draft.view().to_string()));
        let saved = serde_json::to_string_pretty(&draft.snapshot()).expect("snapshot serialises");
        if let Err(error) = std::fs::write(&self.save_to, saved) {
            tracing::warn!(file = %self.save_to.display(), %error, "could not save the draft");
        }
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
                        who.team = self.host_team;
                    }
                }
                Access::Captain(team) => who.team = Some(team),
            }
            return Some(json!({ "type": "joined", "team": who.team, "host": who.host }).to_string());
        }

        if !who.joined() {
            return Some(error("Enter your passcode first."));
        }

        let now = now_ms();
        let mut draft = self.draft.lock().expect("draft lock");

        // Someone pressing Leave pauses a running draft, so nobody is bid
        // against or timed out while they are away. A dropped connection (a
        // refresh, a phone going to sleep) does not.
        if let ClientMessage::Leave = message {
            let reason = match who.team {
                Some(team) if !who.host => {
                    format!("{} left the draft. The host can resume once they are back.", draft.teams[team].name)
                }
                _ => "The host left the draft. It picks up again when they are back.".to_string(),
            };
            if draft.pause_because(now, reason).is_ok() {
                self.publish(&draft);
            }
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
            ClientMessage::Host { action } => host().and_then(|()| match action {
                HostAction::Start => draft.start(now),
                HostAction::Pause => draft.pause(now),
                HostAction::Resume => draft.resume(now),
                HostAction::Cancel => draft.cancel(),
                HostAction::Undo => draft.undo(),
                HostAction::Reset => {
                    draft.reset();
                    Ok(())
                }
            }),
            ClientMessage::Restore { snapshot } => host().and_then(|()| {
                draft.restore(&snapshot, "Restored from the host's backup. The host can resume.")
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

/// What one open page is allowed to do.
#[derive(Debug, Default)]
struct Seat {
    team: Option<usize>,
    host: bool,
}

impl Seat {
    fn joined(&self) -> bool {
        self.host || self.team.is_some()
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
    Host {
        action: HostAction,
    },
    /// The page is leaving on purpose (the Leave button), not just dropping.
    Leave,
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
    let mut who = Seat::default();
    let mut keepalive = tokio::time::interval(KEEPALIVE);

    loop {
        let outgoing = tokio::select! {
            incoming = socket.recv() => {
                let text = match incoming {
                    Some(Ok(Message::Text(text))) => text,
                    Some(Ok(Message::Close(_))) | Some(Err(_)) | None => break,
                    Some(Ok(_)) => continue,
                };
                let had_joined = who.joined();
                let mut replies: Vec<String> = hub.handle(&mut who, text.as_str()).await.into_iter().collect();
                // Someone who just joined gets the draft straight away.
                if !had_joined && who.joined() {
                    replies.push(state_message(&updates.borrow_and_update()));
                }
                replies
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
                return;
            }
        }
    }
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
