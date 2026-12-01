//! Admin endpoints: login plus the team, roster, and bracket editors.
//!
//! Every write goes through [`crate::store`], which caches in memory and
//! flushes to the JSON data files, so a save here is visible on the public
//! pages as soon as they refetch.

use axum::extract::{FromRequestParts, Path, State};
use axum::http::StatusCode;
use axum::http::request::Parts;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};

use crate::AppState;
use crate::models::{Bracket, Match, MatchState, Player, Role, Team};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/login", post(login))
        .route("/logout", post(logout))
        .route("/session", get(session))
        // --- teams ---
        .route("/teams", post(create_team))
        .route("/teams/{team_id}", put(update_team).delete(delete_team))
        // --- players ---
        .route("/teams/{team_id}/players", post(create_player))
        .route(
            "/teams/{team_id}/players/{player_id}",
            put(update_player).delete(delete_player),
        )
        // --- bracket ---
        .route("/bracket", put(replace_bracket))
        .route("/bracket/matches/{match_id}", put(update_match))
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

pub enum AdminError {
    Unauthorized(String),
    NotFound(String),
    BadRequest(String),
    Conflict(String),
    Internal(String),
}

#[derive(Serialize)]
struct ErrorBody {
    message: String,
}

impl IntoResponse for AdminError {
    fn into_response(self) -> Response {
        let (status, message) = match self {
            AdminError::Unauthorized(m) => (StatusCode::UNAUTHORIZED, m),
            AdminError::NotFound(m) => (StatusCode::NOT_FOUND, m),
            AdminError::BadRequest(m) => (StatusCode::BAD_REQUEST, m),
            AdminError::Conflict(m) => (StatusCode::CONFLICT, m),
            AdminError::Internal(m) => (StatusCode::INTERNAL_SERVER_ERROR, m),
        };
        (status, Json(ErrorBody { message })).into_response()
    }
}

impl From<crate::store::StoreError> for AdminError {
    fn from(error: crate::store::StoreError) -> Self {
        AdminError::Internal(format!("Could not save: {error}"))
    }
}

type AdminResult<T> = Result<T, AdminError>;

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
pub struct LoginRequest {
    username: String,
    password: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginResponse {
    token: String,
    username: String,
}

async fn login(State(state): State<AppState>, Json(body): Json<LoginRequest>) -> Response {
    if !state.admin.matches(&body.username, &body.password) {
        return AdminError::Unauthorized("Incorrect username or password.".into()).into_response();
    }
    Json(LoginResponse {
        token: state.sessions.issue(),
        username: state.admin.username.clone(),
    })
    .into_response()
}

async fn logout(State(state): State<AppState>, admin: AdminToken) -> StatusCode {
    state.sessions.revoke(&admin.0);
    StatusCode::NO_CONTENT
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SessionResponse {
    username: String,
}

async fn session(State(state): State<AppState>, _admin: AdminToken) -> Json<SessionResponse> {
    Json(SessionResponse {
        username: state.admin.username.clone(),
    })
}

// ---------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamInput {
    name: String,
    tag: String,
    color: String,
    #[serde(default)]
    motto: String,
    #[serde(default)]
    wins: u32,
    #[serde(default)]
    losses: u32,
}

async fn create_team(
    State(state): State<AppState>,
    _admin: AdminToken,
    Json(body): Json<TeamInput>,
) -> AdminResult<(StatusCode, Json<Team>)> {
    let _guard = state.writes.lock().await;

    let name = clean(&body.name, "Team name", 48)?;
    let tag = clean_tag(&body.tag)?;
    let color = clean_color(&body.color)?;

    let mut teams = state.store.teams();
    if teams.iter().any(|t| t.name.eq_ignore_ascii_case(&name)) {
        return Err(AdminError::Conflict(format!("A team called {name} already exists.")));
    }
    if teams.iter().any(|t| t.tag == tag) {
        return Err(AdminError::Conflict(format!("The tag {tag} is already taken.")));
    }

    let team = Team {
        id: unique_id(&name, |candidate| teams.iter().any(|t| t.id == candidate)),
        name,
        tag,
        color,
        motto: body.motto.trim().to_string(),
        wins: body.wins,
        losses: body.losses,
        players: Vec::new(),
    };

    teams.push(team.clone());
    state.store.save_teams(teams)?;
    Ok((StatusCode::CREATED, Json(team)))
}

async fn update_team(
    State(state): State<AppState>,
    _admin: AdminToken,
    Path(team_id): Path<String>,
    Json(body): Json<TeamInput>,
) -> AdminResult<Json<Team>> {
    let _guard = state.writes.lock().await;

    let name = clean(&body.name, "Team name", 48)?;
    let tag = clean_tag(&body.tag)?;
    let color = clean_color(&body.color)?;

    let mut teams = state.store.teams();
    let index = find_team(&teams, &team_id)?;

    if teams
        .iter()
        .enumerate()
        .any(|(i, t)| i != index && t.name.eq_ignore_ascii_case(&name))
    {
        return Err(AdminError::Conflict(format!("A team called {name} already exists.")));
    }
    if teams.iter().enumerate().any(|(i, t)| i != index && t.tag == tag) {
        return Err(AdminError::Conflict(format!("The tag {tag} is already taken.")));
    }

    let team = &mut teams[index];
    team.name = name;
    team.tag = tag;
    team.color = color;
    team.motto = body.motto.trim().to_string();
    team.wins = body.wins;
    team.losses = body.losses;

    let updated = team.clone();
    state.store.save_teams(teams)?;
    Ok(Json(updated))
}

async fn delete_team(
    State(state): State<AppState>,
    _admin: AdminToken,
    Path(team_id): Path<String>,
) -> AdminResult<StatusCode> {
    let _guard = state.writes.lock().await;

    let mut teams = state.store.teams();
    let index = find_team(&teams, &team_id)?;
    teams.remove(index);
    state.store.save_teams(teams)?;

    // Drop the team from the bracket too, otherwise the pages would render
    // matches pointing at a team that no longer exists.
    let mut bracket = state.store.bracket();
    scrub_team(&mut bracket, &team_id);
    state.store.save_bracket(bracket)?;

    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerInput {
    display_name: String,
    summoner_name: String,
    role: Role,
    #[serde(default)]
    rank: String,
    #[serde(default)]
    is_captain: bool,
}

async fn create_player(
    State(state): State<AppState>,
    _admin: AdminToken,
    Path(team_id): Path<String>,
    Json(body): Json<PlayerInput>,
) -> AdminResult<(StatusCode, Json<Player>)> {
    let _guard = state.writes.lock().await;

    let display_name = clean(&body.display_name, "Player name", 32)?;
    let summoner_name = clean(&body.summoner_name, "Summoner name", 32)?;

    let mut teams = state.store.teams();
    let index = find_team(&teams, &team_id)?;

    if teams[index].players.iter().any(|p| p.role == body.role) {
        return Err(AdminError::Conflict(
            "That lane is already filled on this team.".into(),
        ));
    }

    let player = Player {
        id: unique_id(&format!("{}-{}", teams[index].tag, display_name), |candidate| {
            teams
                .iter()
                .any(|t| t.players.iter().any(|p| p.id == candidate))
        }),
        display_name,
        summoner_name,
        role: body.role,
        rank: body.rank.trim().to_string(),
        is_captain: body.is_captain,
    };

    if player.is_captain {
        clear_captains(&mut teams[index].players);
    }
    teams[index].players.push(player.clone());
    sort_roster(&mut teams[index].players);

    state.store.save_teams(teams)?;
    Ok((StatusCode::CREATED, Json(player)))
}

async fn update_player(
    State(state): State<AppState>,
    _admin: AdminToken,
    Path((team_id, player_id)): Path<(String, String)>,
    Json(body): Json<PlayerInput>,
) -> AdminResult<Json<Player>> {
    let _guard = state.writes.lock().await;

    let display_name = clean(&body.display_name, "Player name", 32)?;
    let summoner_name = clean(&body.summoner_name, "Summoner name", 32)?;

    let mut teams = state.store.teams();
    let index = find_team(&teams, &team_id)?;

    let slot = teams[index]
        .players
        .iter()
        .position(|p| p.id == player_id)
        .ok_or_else(|| AdminError::NotFound("No such player on that team.".into()))?;

    if teams[index]
        .players
        .iter()
        .enumerate()
        .any(|(i, p)| i != slot && p.role == body.role)
    {
        return Err(AdminError::Conflict(
            "That lane is already filled on this team.".into(),
        ));
    }

    if body.is_captain {
        clear_captains(&mut teams[index].players);
    }

    let player = &mut teams[index].players[slot];
    player.display_name = display_name;
    player.summoner_name = summoner_name;
    player.role = body.role;
    player.rank = body.rank.trim().to_string();
    player.is_captain = body.is_captain;

    let updated = player.clone();
    sort_roster(&mut teams[index].players);
    state.store.save_teams(teams)?;
    Ok(Json(updated))
}

async fn delete_player(
    State(state): State<AppState>,
    _admin: AdminToken,
    Path((team_id, player_id)): Path<(String, String)>,
) -> AdminResult<StatusCode> {
    let _guard = state.writes.lock().await;

    let mut teams = state.store.teams();
    let index = find_team(&teams, &team_id)?;
    let before = teams[index].players.len();
    teams[index].players.retain(|p| p.id != player_id);

    if teams[index].players.len() == before {
        return Err(AdminError::NotFound("No such player on that team.".into()));
    }

    state.store.save_teams(teams)?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------
// Bracket
// ---------------------------------------------------------------------------

async fn replace_bracket(
    State(state): State<AppState>,
    _admin: AdminToken,
    Json(bracket): Json<Bracket>,
) -> AdminResult<Json<Bracket>> {
    let _guard = state.writes.lock().await;

    let teams = state.store.teams();
    validate_bracket(&bracket, &teams)?;
    state.store.save_bracket(bracket.clone())?;
    Ok(Json(bracket))
}

/// Replaces a single match in place, wherever it lives (a group or a knockout
/// round). The client sends the whole match back, so there is no ambiguity
/// between "field omitted" and "field set to null".
async fn update_match(
    State(state): State<AppState>,
    _admin: AdminToken,
    Path(match_id): Path<String>,
    Json(updated): Json<Match>,
) -> AdminResult<Json<Match>> {
    let _guard = state.writes.lock().await;

    if updated.id != match_id {
        return Err(AdminError::BadRequest(
            "The match id in the body does not match the one in the URL.".into(),
        ));
    }

    let teams = state.store.teams();
    validate_match(&updated, &teams)?;

    let mut bracket = state.store.bracket();
    let found = bracket
        .groups
        .iter_mut()
        .flat_map(|g| g.matches.iter_mut())
        .chain(bracket.rounds.iter_mut().flat_map(|r| r.matches.iter_mut()))
        .find(|m| m.id == match_id);

    match found {
        Some(slot) => *slot = updated.clone(),
        None => return Err(AdminError::NotFound(format!("No match called {match_id}."))),
    }

    state.store.save_bracket(bracket)?;
    Ok(Json(updated))
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

fn clean(value: &str, label: &str, max: usize) -> AdminResult<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(AdminError::BadRequest(format!("{label} cannot be empty.")));
    }
    if trimmed.chars().count() > max {
        return Err(AdminError::BadRequest(format!(
            "{label} cannot be longer than {max} characters."
        )));
    }
    Ok(trimmed.to_string())
}

fn clean_tag(value: &str) -> AdminResult<String> {
    let tag = value.trim().to_uppercase();
    if !(2..=4).contains(&tag.chars().count()) {
        return Err(AdminError::BadRequest(
            "Tag must be 2 to 4 characters.".into(),
        ));
    }
    if !tag.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(AdminError::BadRequest(
            "Tag can only use letters and numbers.".into(),
        ));
    }
    Ok(tag)
}

fn clean_color(value: &str) -> AdminResult<String> {
    let color = value.trim().to_lowercase();
    let valid = color.len() == 7
        && color.starts_with('#')
        && color[1..].chars().all(|c| c.is_ascii_hexdigit());
    if !valid {
        return Err(AdminError::BadRequest(
            "Colour must be a hex value like #c0392b.".into(),
        ));
    }
    Ok(color)
}

fn find_team(teams: &[Team], team_id: &str) -> AdminResult<usize> {
    teams
        .iter()
        .position(|t| t.id == team_id)
        .ok_or_else(|| AdminError::NotFound(format!("No team called {team_id}.")))
}

fn clear_captains(players: &mut [Player]) {
    for player in players.iter_mut() {
        player.is_captain = false;
    }
}

/// Keeps rosters in lane order so the API never returns them shuffled.
fn sort_roster(players: &mut [Player]) {
    players.sort_by_key(|p| Role::ALL.iter().position(|r| *r == p.role).unwrap_or(usize::MAX));
}

/// Turns a name into a url-safe id, with a numeric suffix if taken.
fn unique_id(source: &str, taken: impl Fn(&str) -> bool) -> String {
    let base: String = source
        .trim()
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let base = base.trim_matches('-').replace("--", "-");
    let base = if base.is_empty() { "item".to_string() } else { base };

    if !taken(&base) {
        return base;
    }
    (2..)
        .map(|n| format!("{base}-{n}"))
        .find(|candidate| !taken(candidate))
        .unwrap_or(base)
}

fn validate_bracket(bracket: &Bracket, teams: &[Team]) -> AdminResult<()> {
    let mut seen_match_ids: Vec<&str> = Vec::new();

    for group in &bracket.groups {
        for m in &group.matches {
            validate_match(m, teams)?;
            seen_match_ids.push(&m.id);
        }
    }

    for round in &bracket.rounds {
        for m in &round.matches {
            validate_match(m, teams)?;
            seen_match_ids.push(&m.id);
        }
    }

    let mut sorted = seen_match_ids.clone();
    sorted.sort_unstable();
    sorted.dedup();
    if sorted.len() != seen_match_ids.len() {
        return Err(AdminError::BadRequest(
            "Two matches share the same id.".into(),
        ));
    }

    Ok(())
}

fn validate_match(m: &Match, teams: &[Team]) -> AdminResult<()> {
    if m.best_of == 0 || m.best_of.is_multiple_of(2) {
        return Err(AdminError::BadRequest(format!(
            "Match {} must be a best-of odd number (1, 3, 5).",
            m.id
        )));
    }

    for side in [&m.side_a, &m.side_b] {
        if let Some(team_id) = &side.team_id
            && !teams.iter().any(|t| t.id == *team_id)
        {
            return Err(AdminError::BadRequest(format!(
                "Match {} refers to a team that does not exist ({team_id}).",
                m.id
            )));
        }
    }

    if let Some(winner) = &m.winner_team_id {
        let is_participant = m.side_a.team_id.as_deref() == Some(winner.as_str())
            || m.side_b.team_id.as_deref() == Some(winner.as_str());
        if !is_participant {
            return Err(AdminError::BadRequest(format!(
                "The winner of match {} must be one of the two teams playing it.",
                m.id
            )));
        }
    }

    if m.state == MatchState::Complete && m.winner_team_id.is_none() {
        return Err(AdminError::BadRequest(format!(
            "Match {} is marked final, so it needs a winner.",
            m.id
        )));
    }

    // A best-of-N is won at ceil(N/2) games; anything above that is impossible.
    let cap = m.best_of.div_ceil(2);
    if m.side_a.score > cap || m.side_b.score > cap {
        return Err(AdminError::BadRequest(format!(
            "A Bo{} cannot be won with more than {cap} games.",
            m.best_of
        )));
    }

    Ok(())
}

/// Removes every reference to a deleted team from the bracket.
fn scrub_team(bracket: &mut Bracket, team_id: &str) {
    let clear = |m: &mut Match| {
        for side in [&mut m.side_a, &mut m.side_b] {
            if side.team_id.as_deref() == Some(team_id) {
                side.team_id = None;
                side.placeholder = Some("TBD".to_string());
                side.score = 0;
            }
        }
        if m.winner_team_id.as_deref() == Some(team_id) {
            m.winner_team_id = None;
            m.state = MatchState::Pending;
        }
    };

    for group in &mut bracket.groups {
        group.matches.iter_mut().for_each(&clear);
    }
    for round in &mut bracket.rounds {
        round.matches.iter_mut().for_each(&clear);
    }
}

// ---------------------------------------------------------------------------
// Extractor
// ---------------------------------------------------------------------------

/// Requires a valid `Authorization: Bearer <token>` header. Applying it to a
/// handler is all it takes to put that route behind the admin login.
pub struct AdminToken(pub String);

impl FromRequestParts<AppState> for AdminToken {
    type Rejection = Response;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let token = parts
            .headers
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.strip_prefix("Bearer "))
            .map(str::trim)
            .filter(|token| !token.is_empty())
            .ok_or_else(|| {
                AdminError::Unauthorized("Missing admin credentials.".into()).into_response()
            })?;

        if !state.sessions.is_valid(token) {
            return Err(AdminError::Unauthorized(
                "Your admin session expired. Please sign in again.".into(),
            )
            .into_response());
        }

        Ok(AdminToken(token.to_string()))
    }
}
