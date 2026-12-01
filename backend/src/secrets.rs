//! Admin credentials, loaded from a gitignored secrets file.
//!
//! Precedence: `TOK_ADMIN_USERNAME` / `TOK_ADMIN_PASSWORD` env vars (handy on
//! Render) override the file at `TOK_SECRETS_FILE` (default `./secrets.toml`).
//! There is deliberately no signup flow — you edit the file by hand.

use std::fs;
use std::path::PathBuf;

use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
pub struct AdminCredentials {
    pub username: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
struct SecretsFile {
    admin: AdminCredentials,
}

#[derive(Debug)]
pub enum SecretsError {
    Missing(PathBuf),
    Unreadable { path: PathBuf, source: std::io::Error },
    Malformed { path: PathBuf, source: toml::de::Error },
}

impl std::fmt::Display for SecretsError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SecretsError::Missing(path) => write!(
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

        let path = PathBuf::from(
            std::env::var("TOK_SECRETS_FILE").unwrap_or_else(|_| "secrets.toml".to_string()),
        );
        if !path.exists() {
            return Err(SecretsError::Missing(path));
        }

        let raw = fs::read_to_string(&path).map_err(|source| SecretsError::Unreadable {
            path: path.clone(),
            source,
        })?;
        let parsed: SecretsFile =
            toml::from_str(&raw).map_err(|source| SecretsError::Malformed { path, source })?;
        Ok(parsed.admin)
    }

    /// Constant-ish comparison. Not timing-safe, which is fine for a league of
    /// friends behind a single shared login.
    pub fn matches(&self, username: &str, password: &str) -> bool {
        self.username == username && self.password == password
    }
}
