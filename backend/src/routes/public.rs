//! Read-only endpoints. Every visitor-facing page reads from exactly these,
//! which is what makes an admin save show up site-wide.

use axum::Json;
use axum::extract::State;
use axum::routing::get;
use axum::{Router, response::IntoResponse};
use serde::Serialize;

use crate::AppState;
use crate::models::{Bracket, Team, Tournament};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/health", get(health))
        .route("/tournament", get(tournament))
        .route("/teams", get(teams))
        .route("/bracket", get(bracket))
}

#[derive(Serialize)]
struct Health {
    status: &'static str,
}

async fn health() -> impl IntoResponse {
    Json(Health { status: "ok" })
}

async fn tournament(State(state): State<AppState>) -> Json<Tournament> {
    Json(state.store.tournament())
}

async fn teams(State(state): State<AppState>) -> Json<Vec<Team>> {
    Json(state.store.teams())
}

async fn bracket(State(state): State<AppState>) -> Json<Bracket> {
    Json(state.store.bracket())
}
