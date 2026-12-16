//! Tournament of Kings API server.
//!
//! Serves the JSON API under `/api` and, in production, the compiled React
//! bundle for everything else. In development you run Vite separately and it
//! proxies `/api` here (see `frontend/vite.config.ts`).
//!
//! With `TOK_MODE=draft` it runs only the live draft (`/api/draft/...`): no
//! tournament data, no admin and no login needed. That is how it runs on
//! Render, next to the static site.

mod draft;
mod models;
mod routes;
mod secrets;
mod session;
mod store;

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use axum::Router;
use tower_http::cors::CorsLayer;
use tower_http::services::{ServeDir, ServeFile};
use tower_http::trace::TraceLayer;
use tracing_subscriber::EnvFilter;

use draft::Draft;
use routes::draft::DraftHub;
use secrets::{AdminCredentials, DraftSecrets};
use session::SessionStore;
use store::Store;

#[derive(Clone)]
pub struct AppState {
    pub store: Arc<Store>,
    pub admin: Arc<AdminCredentials>,
    pub sessions: Arc<SessionStore>,
    /// Serialises admin writes. Each one is a read-modify-write of a whole
    /// data file, so without this two concurrent edits could lose one.
    pub writes: Arc<tokio::sync::Mutex<()>>,
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| EnvFilter::new("tok_backend=info,tower_http=warn")),
        )
        .init();

    if let Err(error) = run().await {
        // These are all setup problems with an actionable message (missing
        // secrets file, malformed JSON), so print it plainly rather than
        // panicking with a backtrace.
        eprintln!("\nTournament of Kings failed to start:\n  {error}\n");
        std::process::exit(1);
    }
}

async fn run() -> Result<(), Box<dyn std::error::Error>> {
    // In development both point at ./data. In production TOK_DATA_DIR is a
    // mounted disk and TOK_SEED_DIR holds the copies baked into the image.
    let data_dir =
        PathBuf::from(std::env::var("TOK_DATA_DIR").unwrap_or_else(|_| "data".to_string()));
    let seed_dir = PathBuf::from(
        std::env::var("TOK_SEED_DIR").unwrap_or_else(|_| data_dir.display().to_string()),
    );
    let draft_only = std::env::var("TOK_MODE").is_ok_and(|mode| mode.eq_ignore_ascii_case("draft"));

    // The draft reads players.csv and draft.json, which are never edited by
    // the server, so it takes them from the seed copies.
    let draft_hub = match Draft::load(&seed_dir) {
        Ok(draft) => Some(DraftHub::start(draft, DraftSecrets::load()?)?),
        // The draft is the whole point of draft mode; elsewhere the rest of
        // the site still runs without it.
        Err(error) if !draft_only => {
            tracing::warn!(%error, "the live draft is off");
            None
        }
        Err(error) => return Err(error.into()),
    };

    // The /api subtree gets its own fallback so an unknown endpoint answers
    // with a JSON 404 instead of falling through to the SPA's index.html — a
    // client fetch would otherwise try to parse a page of HTML as JSON.
    let mut api = Router::new();
    if let Some(hub) = draft_hub {
        api = api.merge(routes::draft::router(hub));
    }

    if draft_only {
        tracing::info!("draft mode: serving the live draft only");
    } else {
        let store = Arc::new(Store::load(&data_dir, &seed_dir)?);
        let admin = Arc::new(AdminCredentials::load()?);
        tracing::info!(
            data_dir = %data_dir.display(),
            admin_user = %admin.username,
            "loaded tournament data"
        );

        let state = AppState {
            store,
            admin,
            sessions: Arc::new(SessionStore::default()),
            writes: Arc::new(tokio::sync::Mutex::new(())),
        };

        api = api.merge(
            Router::new()
                .merge(routes::public::router())
                .nest("/admin", routes::admin::router())
                .with_state(state),
        );
    }

    let mut app = Router::new().nest("/api", api.fallback(api_not_found));

    // Serve the built frontend when it is present, falling back to index.html
    // so client-side routes like /bracket survive a hard refresh.
    let static_dir = PathBuf::from(
        std::env::var("TOK_STATIC_DIR").unwrap_or_else(|_| "../frontend/dist".to_string()),
    );
    if draft_only {
        // The pages come from the static site.
    } else if static_dir.join("index.html").is_file() {
        tracing::info!(static_dir = %static_dir.display(), "serving frontend bundle");
        let index = static_dir.join("index.html");
        // `fallback`, not `not_found_service`: the latter forces the response
        // status to 404, which would make every client-side route (/bracket,
        // /rosters, ...) answer 404 even though it renders correctly.
        app = app.fallback_service(ServeDir::new(&static_dir).fallback(ServeFile::new(index)));
    } else {
        tracing::info!(
            static_dir = %static_dir.display(),
            "no frontend bundle found - API only (run `npm run dev` in frontend/)"
        );
    }

    let app = app
        .layer(TraceLayer::new_for_http())
        .layer(cors_layer());

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(8080);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!("listening on http://localhost:{port}");

    axum::serve(listener, app).await?;
    Ok(())
}

async fn api_not_found() -> impl axum::response::IntoResponse {
    (
        axum::http::StatusCode::NOT_FOUND,
        axum::Json(serde_json::json!({ "message": "No such API route." })),
    )
}

/// In production the bundle is same-origin, so CORS is only needed for the Vite
/// dev server. Admin auth is a bearer header rather than a cookie, so a
/// permissive policy here does not expose authenticated routes.
fn cors_layer() -> CorsLayer {
    let allow = std::env::var("TOK_ALLOW_CORS")
        .map(|value| value == "1" || value.eq_ignore_ascii_case("true"))
        .unwrap_or(cfg!(debug_assertions));

    if allow {
        CorsLayer::permissive()
    } else {
        CorsLayer::new()
    }
}
