//! Passwords and passcodes, loaded from a gitignored secrets file.
//!
//! The file is `TOK_SECRETS_FILE` (default `./secrets.toml`). It has two
//! sections, both edited by hand: `[admin]` for the admin console and
//! `[draft]` for the live auction draft. There is deliberately no signup flow.
//!
//! For the admin login, `TOK_ADMIN_USERNAME` / `TOK_ADMIN_PASSWORD` env vars
//! (handy on Render) override the file.

use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
pub struct AdminCredentials {
    pub username: String,
    pub password: String,
}

/// Who may join the draft. Nobody gets in without one of these codes.
#[derive(Debug, Clone, Deserialize)]
pub struct DraftSecrets {
    /// Unlocks the host controls: start, pause, resume, undo, reset.
    pub host: String,
    /// Each captain's own code, keyed by their summoner name as written in
    /// `data/draft.json` (case does not matter).
    #[serde(default)]
    pub captains: HashMap<String, String>,
    /// Watches the draft without the auction block: no bids, no host
    /// controls. Optional.
    #[serde(default)]
    pub spectator: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SecretsFile {
    admin: Option<AdminCredentials>,
    draft: Option<DraftSecrets>,
}

#[derive(Debug)]
pub enum SecretsError {
    NoAdmin(PathBuf),
    Unreadable { path: PathBuf, source: std::io::Error },
    Malformed { path: PathBuf, source: toml::de::Error },
}

impl std::fmt::Display for SecretsError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SecretsError::NoAdmin(path) => write!(
                f,
                "no admin credentials found. Copy secrets.example.toml to {} \
                 (or set TOK_ADMIN_USERNAME and TOK_ADMIN_PASSWORD)",
                path.display()
            ),
            SecretsError::Unreadable { path, source } => {
                write!(f, "could not read {}: {source}", path.display())
            }
            SecretsError::Malformed { path, source } => {
                write!(f, "{} is not valid TOML: {source}", path.display())
            }
        }
    }
}

impl std::error::Error for SecretsError {}

fn secrets_path() -> PathBuf {
    PathBuf::from(std::env::var("TOK_SECRETS_FILE").unwrap_or_else(|_| "secrets.toml".to_string()))
}

/// `None` when there is no secrets file at all.
fn read_file() -> Result<Option<SecretsFile>, SecretsError> {
    let path = secrets_path();
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&path).map_err(|source| SecretsError::Unreadable {
        path: path.clone(),
        source,
    })?;
    toml::from_str(&raw)
        .map(Some)
        .map_err(|source| SecretsError::Malformed { path, source })
}

impl AdminCredentials {
    pub fn load() -> Result<Self, SecretsError> {
        if let (Ok(username), Ok(password)) = (
            std::env::var("TOK_ADMIN_USERNAME"),
            std::env::var("TOK_ADMIN_PASSWORD"),
        ) && !username.is_empty()
            && !password.is_empty()
        {
            return Ok(Self { username, password });
        }

        read_file()?
            .and_then(|file| file.admin)
            .ok_or_else(|| SecretsError::NoAdmin(secrets_path()))
    }

    /// Constant-ish comparison. Not timing-safe, which is fine for a league of
    /// friends behind a single shared login.
    pub fn matches(&self, username: &str, password: &str) -> bool {
        self.username == username && self.password == password
    }
}

impl DraftSecrets {
    /// `None` when the file has no `[draft]` section: the draft then turns
    /// every passcode away and says why.
    pub fn load() -> Result<Option<Self>, SecretsError> {
        Ok(read_file()?.and_then(|file| file.draft))
    }
}
