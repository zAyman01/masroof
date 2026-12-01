# Phase 1: Accounts and Multiple Users — Design

Date: 2026-12-01. Roadmap: `docs/ROADMAP-platform.md` (Phase 1). Branch: `feat/phase1-multi-user`.

## Why

Masroof is going multi-channel: web, Telegram bot, then PWA push. Every channel must know *which user* is talking. Today the backend has no identity: `currentUserId(db)` (`backend/src/lib/session.ts`) returns the first row in `users`, and 12 routes use it. Nothing else in the roadmap can ship until each request carries a verified user.

## Goals

- Users sign in, and each request to the backend resolves to exactly one `users.id`.
- Two users never see or change each other's data, proven by a test.
- Web and app clients reach the backend with one identity format, a Supabase Bearer token. The "which user is this" lookup is separate from token checking, so Telegram (Phase 3) can resolve users through `channel_links` instead.
- `channel_links` table exists so later phases (Telegram, Web Push, Expo) can attach channels to a user.
- CORS restricted to known frontend origins.

## Non-goals

- Telegram, push, scheduler, conversations table: Phases 2 to 4.
- Running repo tests against real Postgres. Kept on the roadmap; not in this phase.
- Roles, admin, teams, account deletion, Google sign-in.

## Anti-goals (failure even if it "works")

- A request with a missing, expired or forged token reaches user data.
- An existing `users` row gets silently attached to whoever logs in first.
- The agent's grounding rules change: the model still writes no digits, and nothing is saved without the user pressing Confirm.

## Decisions

| Topic | Decision | Decided by |
|---|---|---|
| Auth provider | Supabase Auth (same Supabase project as the database) | user |
| Token path | Approach A: Next `proxy.ts` and `backendFetch` attach `Authorization: Bearer`; backend only reads Bearer | user |
| Sign-in method | Email one-time code (OTP). Works inside an installed PWA, where magic links open the wrong browser | my call |
| Existing rows | Never auto-claimed. All current data is seed/demo data, so old rows simply become unreachable; no claim script. `pnpm db:seed` takes an optional auth id to attach Karim's demo ledger to a real account | user (data is demo) + my call (seed) |
| Who can sign up | Open signup, no allowlist, no per-user limits. Hackathon demo, not production use. Revisit before any public launch (allowlist or per-user daily caps on `/api/agent` and `/api/parse`) | user |
| Telegram identity (Phase 3) | Not a Bearer token. The webhook is verified by Telegram's secret header and resolves the user from `channel_links` by `chat_id`. So Phase 1 keeps "verify token → authId" separate from "authId → userId", and Phase 3 adds a second resolver | my call |
| Backend exposure | Backend on Railway stays publicly reachable (future mobile clients call it directly); every `/api/*` route except `/api/categories` requires a valid token. `FRONTEND_ORIGINS` = Vercel domain + `http://localhost:3000` | my call |

## Approaches considered (token path)

- **A. Next proxy attaches the token (chosen).** Supabase session lives in an httpOnly cookie on the frontend origin. `frontend/src/proxy.ts` refreshes it and, for `/api/*`, sets the `authorization` request header on the rewritten request. Server pages' `backendFetch` reads the session and adds the same header. Browser components stay unchanged. Backend sees only Bearer tokens, same as future Telegram/mobile clients.
- **B. Browser calls the backend directly** with a token from supabase-js. Needs CORS for the frontend and changes every client `fetch`. Rejected: more surface, no gain.
- **C. Backend reads Supabase's cookie.** Rejected: couples the backend to Supabase's cookie format and doesn't serve Telegram or mobile.

## Design

### Database (Prisma migration, expand-only)

- `users.auth_id` `uuid`, nullable, unique. Nullable so existing rows and the seed keep working. No backfill.
- New `channel_links`: `id` serial PK, `user_id` FK → `users.id` on delete cascade, `channel` enum (`telegram`, `webpush`, `expo`), `address` text (Telegram `chat_id`, push subscription JSON, Expo token), `created_at` int (seconds, same convention as other tables). Unique `(channel, address)`. Index on `user_id`.
- Rollback: drop `channel_links`, drop `users.auth_id`. No existing data is touched.
- `Db` interface gains `userIdByAuthId(authId)` and `createUser` accepts an optional `authId`. Both `MemoryDb` and `PrismaDb` implement them. `firstUserId()` is removed with `currentUserId`.

### Backend

- `backend/src/auth/verify.ts`: `verifyToken(token) -> { authId }`, using `jose` `jwtVerify` with `createRemoteJWKSet(${SUPABASE_URL}/auth/v1/.well-known/jwks.json)`, checking issuer `${SUPABASE_URL}/auth/v1` and audience `authenticated`. Throws on any failure.
- `backend/src/auth/middleware.ts`, mounted on `/api/*` except `/api/categories` (public reference data):
  - `requireAuth`: missing or invalid Bearer → 401 `{ error: "unauthorized" }`. Sets `c.var.authId`.
  - `resolveUser`: looks up `userIdByAuthId`. Sets `c.var.userId` (number or `null`).
  - Verifier is injected (Hono context var or factory) so tests use a fake verifier, no network.
- Handlers: replace every `currentUserId(db)` with a `userId` argument passed from the route (`c.var.userId`). A handler that needs a profile returns 409 `no profile` when `userId` is null, keeping today's behavior so the frontend still redirects to setup.
- `GET /api/profile`: `{ profile: null }` when `userId` is null, as today.
- `POST /api/settings`: when `userId` is null, creates the user with `authId = c.var.authId`; otherwise updates that user. A unique violation on `auth_id` (double submit) returns the existing user, never a second row.
- Delete `backend/src/lib/session.ts` and `NoProfileError` usages that depended on it, or keep `NoProfileError` only if handlers still need it internally.
- CORS: `cors({ origin: FRONTEND_ORIGINS })` from a comma-separated env var. Default in dev: `http://localhost:3000`.
- New env: `SUPABASE_URL` (already in `.env.example`), `FRONTEND_ORIGINS`.

### Frontend

- Deps: `@supabase/ssr`, `@supabase/supabase-js`.
- `frontend/src/lib/supabase/server.ts` and `client.ts`: standard `createServerClient` / `createBrowserClient` with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (publishable key).
- `frontend/src/proxy.ts`: refresh session on every request; if no session and path is not `/login` or `/api/*` → redirect to `/login`; for `/api/*`, forward with `authorization: Bearer <access_token>` (no session → let the backend answer 401).
- `backendFetch` (`frontend/src/lib/backend.ts`): read the session server-side and add the Bearer header. 401 from backend → redirect to `/login`.
- `/login` page: email field → `signInWithOtp({ email, options: { shouldCreateUser: true } })` → 6-digit code field → `verifyOtp({ email, token, type: "email" })` → redirect to `/` (which already routes to setup or dashboard). Arabic and English via existing `dict`.
- Sign-out button in `NavBar`.

### Seed

- `pnpm db:seed [authId]`: when given, Karim's user row is created with that `auth_id`, so a developer signs in and sees the demo ledger.

## Tests (written first)

- `verify.test.ts`: valid token (locally generated key pair, fake JWKS) passes; expired, wrong issuer, wrong audience, bad signature, missing header each → 401.
- Middleware: `userId` null for an unknown `authId`; set for a known one.
- **Isolation test** (`backend/tests/isolation.test.ts`): two users A and B, each with transactions, a goal and a finding state, on `MemoryDb`, called through the real Hono `app` with fake tokens. B's `GET /api/dashboard`, `/api/ledger`, `/api/goals`, `/api/insights`, `/api/findings`, and `/api/agent` (fake model calling `month_summary`) contain none of A's ids or amounts; B's `DELETE` and `PATCH /api/entries/:idOfA` → 404 and A's row is unchanged.
- Settings: first POST with a new `authId` creates one user; second POST updates it; two parallel POSTs leave one row.
- Existing handler tests switch from "first user" setup to passing `userId` explicitly.
- Requires exporting `app` from `server.ts` without starting the listener (split `app.ts` / `server.ts`).

## Left to the builder

- Exact Hono typing for context variables.
- Whether handler signatures take `userId` directly or inside deps.
- Login page styling (follow existing `components/ui`).

## To verify before shipping

- The Supabase project issues asymmetric JWTs (JWKS endpoint returns keys). Older projects sign with a shared HS256 secret; if so, enable JWT signing keys in the Supabase dashboard rather than adding a secret-based path.
- Email OTP is enabled in Supabase Auth, and the email template includes `{{ .Token }}`.
- Supabase's built-in email sender allows only a few emails per hour and is for development. For the demo with more than a handful of sign-ins, configure custom SMTP in the Supabase dashboard (for example Resend's free tier). Dashboard configuration, no code.
