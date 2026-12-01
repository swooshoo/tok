//! In-memory admin sessions.
//!
//! Tokens live only for the lifetime of the process — restarting the server
//! logs the admin out, which is acceptable for a one-weekend tournament and
//! avoids standing up a session table.

use std::collections::HashSet;
use std::sync::RwLock;

use uuid::Uuid;

#[derive(Default)]
pub struct SessionStore {
    tokens: RwLock<HashSet<String>>,
}

impl SessionStore {
    pub fn issue(&self) -> String {
        let token = Uuid::new_v4().to_string();
        self.tokens
            .write()
            .expect("session lock poisoned")
            .insert(token.clone());
        token
    }

    pub fn is_valid(&self, token: &str) -> bool {
        self.tokens
            .read()
            .expect("session lock poisoned")
            .contains(token)
    }

    pub fn revoke(&self, token: &str) {
        self.tokens
            .write()
            .expect("session lock poisoned")
            .remove(token);
    }
}
