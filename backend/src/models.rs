//! Data shapes shared by the API and the React client.
//!
//! Everything is plain `serde` structs persisted as JSON on disk (see
//! [`crate::store`]). Keeping ids as strings lets the admin tools mint new
//! records without a migration step.

use serde::{Deserialize, Serialize};

// ---------------------------------------------------------------------------
// Tournament (home page)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tournament {
    pub name: String,
    pub tagline: String,
    pub season: String,
    pub status: TournamentStatus,
    pub start_date: String,
    pub location: String,
    pub format: String,
    pub prize: String,
    /// Paragraphs rendered in the "about" information section.
    pub about: Vec<String>,
    pub rules: Vec<String>,
    pub links: Vec<ExternalLink>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TournamentStatus {
    Upcoming,
    Live,
    Complete,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalLink {
    pub label: String,
    pub url: String,
    pub description: String,
}

// ---------------------------------------------------------------------------
// Rosters
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Team {
    pub id: String,
    pub name: String,
    /// Short tag shown in the bracket, e.g. "IRN".
    pub tag: String,
    /// Hex accent colour used for crests and bracket highlights.
    pub color: String,
    pub motto: String,
    pub wins: u32,
    pub losses: u32,
    pub players: Vec<Player>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Player {
    pub id: String,
    pub display_name: String,
    pub summoner_name: String,
    pub role: Role,
    pub rank: String,
    pub is_captain: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    Top,
    Jungle,
    Mid,
    Bot,
    Support,
}

impl Role {
    /// Every team fills exactly these, in this order.
    pub const ALL: [Role; 5] = [Role::Top, Role::Jungle, Role::Mid, Role::Bot, Role::Support];
}

// ---------------------------------------------------------------------------
// Bracket
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bracket {
    pub format: String,
    /// Round-robin pools played before the knockout stage.
    pub groups: Vec<Group>,
    /// The knockout stage: semifinals, then the final.
    pub rounds: Vec<Round>,
    /// Tie-break and format notes shown under the bracket.
    #[serde(default)]
    pub notes: Vec<String>,
}

/// A pool of teams that all play each other once.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    pub id: String,
    pub name: String,
    /// Accent colour for the group's column, as on the planning sheet.
    pub color: String,
    /// Who is in the group is derived from `matches` rather than listed
    /// separately, so the table can never disagree with the fixtures.
    pub matches: Vec<Match>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Round {
    pub id: String,
    pub name: String,
    pub matches: Vec<Match>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Match {
    pub id: String,
    pub best_of: u32,
    pub scheduled_for: Option<String>,
    pub state: MatchState,
    pub side_a: MatchSide,
    pub side_b: MatchSide,
    /// Set once the match is `Complete`; must match one side's `teamId`.
    pub winner_team_id: Option<String>,
}

/// One half of a match. Either a concrete team or a placeholder such as
/// "Winner of Quarterfinal 1" while the bracket is still filling in.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchSide {
    pub team_id: Option<String>,
    pub placeholder: Option<String>,
    pub score: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MatchState {
    Pending,
    Scheduled,
    Live,
    Complete,
}
