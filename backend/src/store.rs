//! JSON-file backed data store.
//!
//! The whole tournament lives in three files inside the data directory
//! (`TOK_DATA_DIR`, default `./data`). Reads are served from an in-memory cache
//! guarded by an `RwLock`; writes update the cache and flush to disk so every
//! page picks the change up on its next fetch.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::RwLock;

use serde::Serialize;
use serde::de::DeserializeOwned;

use crate::models::{Bracket, Team, Tournament};

#[derive(Debug)]
pub enum StoreError {
    Io(io::Error),
    Parse { file: String, source: serde_json::Error },
}

impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            StoreError::Io(e) => write!(f, "data directory i/o error: {e}"),
            StoreError::Parse { file, source } => write!(f, "{file} is not valid JSON: {source}"),
        }
    }
}

impl std::error::Error for StoreError {}

impl From<io::Error> for StoreError {
    fn from(e: io::Error) -> Self {
        StoreError::Io(e)
    }
}

pub struct Store {
    dir: PathBuf,
    tournament: RwLock<Tournament>,
    teams: RwLock<Vec<Team>>,
    bracket: RwLock<Bracket>,
}

const DATA_FILES: [&str; 3] = ["tournament.json", "teams.json", "bracket.json"];

impl Store {
    /// Loads all three data files from `dir`.
    ///
    /// Any file missing from `dir` is first copied from `seed_dir`. That is what
    /// makes a mounted persistent disk work on a fresh deploy: the disk starts
    /// empty, gets seeded from the files baked into the image, and from then on
    /// holds the live tournament.
    pub fn load(dir: impl Into<PathBuf>, seed_dir: impl Into<PathBuf>) -> Result<Self, StoreError> {
        let dir = dir.into();
        let seed_dir = seed_dir.into();
        fs::create_dir_all(&dir)?;

        if dir.canonicalize().ok() != seed_dir.canonicalize().ok() {
            for file in DATA_FILES {
                let target = dir.join(file);
                let seed = seed_dir.join(file);
                if !target.exists() && seed.is_file() {
                    fs::copy(&seed, &target)?;
                    tracing::info!(file, "seeded data file from {}", seed_dir.display());
                }
            }
        }

        Ok(Self {
            tournament: RwLock::new(read_json(&dir, "tournament.json")?),
            teams: RwLock::new(read_json(&dir, "teams.json")?),
            bracket: RwLock::new(read_json(&dir, "bracket.json")?),
            dir,
        })
    }

    pub fn tournament(&self) -> Tournament {
        self.tournament.read().expect("tournament lock poisoned").clone()
    }

    pub fn teams(&self) -> Vec<Team> {
        self.teams.read().expect("teams lock poisoned").clone()
    }

    pub fn bracket(&self) -> Bracket {
        self.bracket.read().expect("bracket lock poisoned").clone()
    }

    // The admin write paths are not wired up yet, but persistence lives here so
    // the handlers stay thin once they are.

    #[allow(dead_code)]
    pub fn save_tournament(&self, next: Tournament) -> Result<(), StoreError> {
        write_json(&self.dir, "tournament.json", &next)?;
        *self.tournament.write().expect("tournament lock poisoned") = next;
        Ok(())
    }

    #[allow(dead_code)]
    pub fn save_teams(&self, next: Vec<Team>) -> Result<(), StoreError> {
        write_json(&self.dir, "teams.json", &next)?;
        *self.teams.write().expect("teams lock poisoned") = next;
        Ok(())
    }

    #[allow(dead_code)]
    pub fn save_bracket(&self, next: Bracket) -> Result<(), StoreError> {
        write_json(&self.dir, "bracket.json", &next)?;
        *self.bracket.write().expect("bracket lock poisoned") = next;
        Ok(())
    }
}

fn read_json<T: DeserializeOwned>(dir: &Path, file: &str) -> Result<T, StoreError> {
    let path = dir.join(file);
    let raw = fs::read_to_string(&path).map_err(|e| {
        io::Error::new(
            e.kind(),
            format!("could not read {} ({e})", path.display()),
        )
    })?;
    serde_json::from_str(&raw).map_err(|source| StoreError::Parse {
        file: path.display().to_string(),
        source,
    })
}

fn write_json<T: Serialize>(dir: &Path, file: &str, value: &T) -> Result<(), StoreError> {
    let body = serde_json::to_string_pretty(value).map_err(|source| StoreError::Parse {
        file: file.to_string(),
        source,
    })?;
    // Write to a sibling temp file first so a crash mid-write cannot leave a
    // truncated data file behind.
    let tmp = dir.join(format!("{file}.tmp"));
    fs::write(&tmp, body)?;
    fs::rename(&tmp, dir.join(file))?;
    Ok(())
}
