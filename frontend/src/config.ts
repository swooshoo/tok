/**
 * How this build gets its data.
 *
 * Production is a **static site**: Render serves the compiled bundle and the
 * three JSON files as plain assets, with no server running. That is why it is
 * free and has no cold starts — and why the admin console cannot save there.
 *
 * Development runs the Rust API, so the admin console works. The workflow is:
 * edit through the admin UI locally, commit the changed JSON, push, and Render
 * redeploys. The committed files in `backend/data/` are the real tournament.
 */
export const STATIC_BUILD = import.meta.env.PROD

/** The admin console needs the Rust API, which only runs locally. */
export const ADMIN_AVAILABLE = !STATIC_BUILD
