/**
 * The app is served from the same origin it calls: the Vite dev server (and
 * nginx in production) proxies /api to java-backend. So the base URL is empty —
 * requests go to "/api/...", the browser never makes a cross-origin request, and
 * there is no CORS configuration anywhere in this project.
 */
export const API_BASE = ''

/**
 * Single-tenant. The user-scoped endpoints (nutrition summary/log, spending,
 * dashboard) all use this id; everything else takes no userId at all. Revisit if
 * auth is ever added — see TODO(auth) in client.ts.
 *
 * db/init/008_users_seed.sql seeds this row, so it exists on a fresh volume.
 */
export const CURRENT_USER_ID = 1

/** Give up on a request after this long. */
export const REQUEST_TIMEOUT_MS = 30_000
