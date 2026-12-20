//! Stand-in captains, for trying the draft out before the real one.
//!
//! The host switches them on from the page, and only on a server built for
//! testing (`cargo run`) or started with `TOK_DRAFT_BOTS=1`. They play every
//! team whose captain has not joined, and the host's own team too if the host
//! asks. They make moves through the same rules as everyone else, after a
//! pause to think, so the draft plays out at about the pace of a real one.

use super::{Draft, LogKind, Phase};

/// A bot raises this long after bids open again: 2 s after the 3 s lock, so
/// 5 s after the last bid.
const BOT_RAISE_MS: u64 = 2_000;

pub struct Bots {
    pub on: bool,
    /// Also play the host's own team.
    pub mine: bool,
    seed: u64,
    /// The draft as it was last looked at. When it changes, the bots take a
    /// new moment to think before they act on it.
    seen: Option<Moment>,
    act_at: u64,
}

#[derive(Debug, Clone, PartialEq)]
struct Moment {
    turn: usize,
    sales: usize,
    phase: u8,
    leader: Option<usize>,
    amount: u32,
}

impl Moment {
    fn of(draft: &Draft) -> Self {
        let (phase, auction) = match &draft.phase {
            Phase::Waiting => (0, None),
            Phase::Nominating { .. } => (1, None),
            Phase::Bidding { auction, .. } => (2, Some(auction)),
            Phase::Paused { .. } => (3, None),
            Phase::Done => (4, None),
        };
        Moment {
            turn: draft.turn,
            sales: draft.sales.len(),
            phase,
            leader: auction.map(|auction| auction.leader),
            amount: auction.map_or(0, |auction| auction.amount),
        }
    }
}

impl Bots {
    pub fn new(seed: u64) -> Self {
        Bots { on: false, mine: false, seed: seed | 1, seen: None, act_at: u64::MAX }
    }

    /// Switches the bots on or off, and notes it in the log.
    pub fn set(&mut self, draft: &mut Draft, on: bool, mine: bool, playing: &[bool], now: u64) {
        let was = (self.on, self.mine);
        self.on = on;
        self.mine = mine;
        self.seen = None;
        if was == (on, mine) {
            return;
        }
        let text = if on {
            let names: Vec<&str> = playing
                .iter()
                .enumerate()
                .filter(|&(_, &bot)| bot)
                .map(|(team, _)| draft.teams[team].name.as_str())
                .collect();
            if names.is_empty() {
                "Bots are on, but every captain is here, so they have no team to play.".to_string()
            } else {
                format!("Bots are on for {}.", names.join(", "))
            }
        } else {
            "Bots are off.".to_string()
        };
        draft.note(now, None, LogKind::Bots, text);
    }

    /// Makes at most one move for a bot team. True if the draft changed.
    pub fn step(&mut self, draft: &mut Draft, playing: &[bool], now: u64) -> bool {
        if !self.on {
            return false;
        }
        let moment = Moment::of(draft);
        if self.seen.as_ref() != Some(&moment) {
            // Thinking starts once bids open again, so bots keep the lock too.
            let from = draft.bids_open_at().map_or(now, |opens| opens.max(now));
            self.act_at = from + self.think(&moment);
            self.seen = Some(moment);
            return false;
        }
        if now < self.act_at {
            return false;
        }
        // One try per moment: if no bot wants to move, wait for the next change.
        self.act_at = u64::MAX;

        match &draft.phase {
            Phase::Nominating { .. } => {
                let team = draft.slot_team(draft.turn);
                if !playing[team] {
                    return false;
                }
                let Some((player, value)) = self.choose_player(draft, team) else {
                    return false;
                };
                let max = draft.max_bid(team).max(1);
                let opening = (1 + self.below((value / 3).max(1))).min(max);
                let id = draft.players[player].id.clone();
                draft.nominate(team, &id, opening, now).is_ok()
            }
            Phase::Bidding { auction, .. } => {
                let (player, leader, amount) = (auction.player, auction.leader, auction.amount);
                let keen: Vec<(usize, u32)> = (0..draft.teams.len())
                    .filter(|&team| playing[team] && team != leader)
                    .filter(|&team| draft.max_bid(team) > amount && draft.can_take(team, player))
                    .map(|team| (team, self.value(draft, team, player)))
                    .filter(|&(_, value)| value > amount)
                    .collect();
                if keen.is_empty() {
                    return false;
                }
                let (team, value) = keen[self.below(keen.len() as u32) as usize];
                // Big jumps while the price is far below what it is worth to
                // them, small ones near the top.
                let step = if value - amount > 20 && self.below(2) == 0 {
                    3 + self.below(6)
                } else {
                    match self.below(20) {
                        0..12 => 1,
                        12..17 => 2 + self.below(2),
                        _ => 5,
                    }
                };
                let raise = (amount + step).min(value).min(draft.max_bid(team)).max(amount + 1);
                draft.bid(team, raise, now).is_ok()
            }
            _ => false,
        }
    }

    /// How long a bot waits before acting on what just happened. For a raise
    /// this counts from when bids open again (see `step`).
    fn think(&mut self, moment: &Moment) -> u64 {
        match moment.phase {
            1 => 1_000 + u64::from(self.below(2_000)),
            // A steady 2 seconds after bids open (the user's choice), so a
            // test draft has a predictable rhythm.
            2 => BOT_RAISE_MS,
            _ => u64::MAX / 2,
        }
    }

    /// A player worth putting up: among the five this team values most.
    fn choose_player(&mut self, draft: &Draft, team: usize) -> Option<(usize, u32)> {
        let owners = draft.owners();
        let mut options: Vec<(usize, u32)> = (0..draft.players.len())
            .filter(|&player| owners[player].is_none() && draft.can_take(team, player))
            .map(|player| (player, self.value(draft, team, player)))
            .collect();
        options.sort_by_key(|&(_, value)| std::cmp::Reverse(value));
        options.truncate(5);
        if options.is_empty() {
            return None;
        }
        Some(options[self.below(options.len() as u32) as usize])
    }

    /// The most this team would pay for this player: its money per open spot,
    /// scaled by the player's rank and a fixed bit of taste per team.
    fn value(&self, draft: &Draft, team: usize, player: usize) -> u32 {
        let needed = draft.needed(team).max(1) as f64;
        let share = f64::from(draft.money(team)) / needed;
        let taste = 0.75 + 0.5 * unit(self.seed ^ ((team as u64) << 32) ^ player as u64);
        let value = (0.8 * share * rank_weight(&draft.players[player].peak_rank) * taste).round() as u32;
        value.clamp(1, draft.max_bid(team).max(1))
    }

    /// A random number below `below`.
    fn below(&mut self, below: u32) -> u32 {
        self.seed ^= self.seed << 13;
        self.seed ^= self.seed >> 7;
        self.seed ^= self.seed << 17;
        (self.seed % u64::from(below.max(1))) as u32
    }
}

/// Higher ranks are worth more of a team's money.
fn rank_weight(rank: &str) -> f64 {
    let tier = rank.split_whitespace().next().unwrap_or("").to_lowercase();
    match tier.as_str() {
        "iron" => 0.3,
        "bronze" => 0.35,
        "silver" => 0.45,
        "gold" => 0.6,
        "platinum" => 0.8,
        "emerald" => 1.0,
        "diamond" => 1.25,
        "master" => 1.5,
        "grandmaster" => 1.7,
        "challenger" => 1.9,
        _ => 0.5,
    }
}

/// A fixed number in 0..1 for a key.
fn unit(key: u64) -> f64 {
    let mut x = key.wrapping_mul(0x9E37_79B9_7F4A_7C15);
    x ^= x >> 31;
    x = x.wrapping_mul(0xBF58_476D_1CE4_E5B9);
    x ^= x >> 29;
    (x % 10_000) as f64 / 10_000.0
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::draft::TEAM_SIZE;
    use std::path::Path;

    /// Bots playing every team finish a whole draft on their own.
    #[test]
    fn bots_finish_a_draft() {
        let mut draft = Draft::load(Path::new("data")).unwrap();
        let playing = vec![true; draft.teams.len()];
        let mut bots = Bots::new(42);
        bots.set(&mut draft, true, true, &playing, 0);
        draft.start(0).unwrap();
        let mut now = 0;
        while !matches!(draft.phase, Phase::Done) {
            now += 100;
            draft.tick(now);
            bots.step(&mut draft, &playing, now);
            assert!(now < 3_600_000, "the bots should finish within an hour of draft time");
            assert!(!matches!(draft.phase, Phase::Paused { .. }), "a bot never misses its turn");
        }
        for team in 0..draft.teams.len() {
            assert_eq!(draft.needed(team), 0);
            assert!(draft.view()["teams"][team]["lineup"].as_array().unwrap().iter().all(|player| !player.is_null()));
        }
        assert_eq!(draft.sales.len(), draft.teams.len() * (TEAM_SIZE - 1));
        assert!(draft.sales.iter().any(|sale| sale.amount > 1), "bots bid each other up");
    }
}
