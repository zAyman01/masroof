# 0020. Our Own Email/Password Auth, with Resend for Email

Status: accepted. Supersedes [ADR 0011](0011-self-service-email-password-auth.md) and
[ADR 0016](0016-api-owned-session-cookie.md).

## Context

Masroof has used Supabase Auth as its identity provider: the frontend started with Supabase SSR
cookies, and after the move to a static site the API relayed Supabase's access and refresh tokens in
its own httpOnly cookies (ADR 0016). That arrangement is coherent, but it makes Supabase the owner of
several things Masroof wants to own:

- **The password policy.** The requirement is a weak/medium/strong meter that the browser draws and
  the server enforces, with the *same* definition of "medium" in both. Supabase's
  `minimum_password_length` and `password_requirements` cannot express that, and a second copy of
  the rules in the frontend would drift.
- **The emails.** They must be branded to the Daftar design, Arabic by default and English on
  request, and sent from `send.masroof-ai.com` through Resend. Supabase Auth's templates and SMTP
  configuration are a second, parallel email system.
- **The session semantics.** The requirement is a 15-minute access token, a rotating 30-day sliding
  refresh token with a 90-day absolute cap, reuse detection that revokes the whole family, and a
  password reset that revokes every session. Relaying Supabase tokens cannot express the family
  revocation or the cap, and leaves the identity model outside the repository.
- **The data model.** The profile should point at an auth account in the same database, so a
  `User` and its login are one transaction, not two systems joined by a UUID from elsewhere.

What does *not* need replacing is Supabase's Postgres and Storage. The database is plain
PostgreSQL behind Prisma, and receipts live in a private Storage bucket accessed over HTTP. Only
the Auth product is in question.

## Decision

- **Auth is part of the API.** `AuthAccount` (email, argon2id hash, verified timestamp),
  `AuthSession` (a rotation family, hashed refresh token, expiry, absolute expiry, revocation) and
  `AuthToken` (single-use email tokens, hashed, with a purpose) are Prisma models in the same
  database as the ledger. `User.authAccountId` links a profile to its login.
- **Passwords are hashed with argon2id** (`@node-rs/argon2`, 19 MiB, two passes, one lane, per
  OWASP). Length is 10-128 characters, not the 72-byte bcrypt cap. A valid dummy hash is verified
  when the email is unknown, so a missing account costs the same time as a wrong password.
- **Strength rules live once**, in `@masroof/domain/password-strength`, imported by both the browser
  meter and the API. The API never trusts the browser's verdict and re-checks every password.
- **Sessions are ours.** The access token is a 15-minute HS256 JWT (`jose`, `JWT_SECRET` of at
  least 32 characters, issuer `masroof-api`, audience `masroof`, subject = account id, `sid` =
  session id). The refresh token is an opaque random value, stored only as a SHA-256 hash, valid 30
  days with a 90-day absolute cap, and rotated on every use. Presenting a rotated token revokes its
  whole family. The API sets `masroof-session` and `masroof-refresh` as host-only, `HttpOnly`,
  `Secure` in production, `SameSite=Lax` cookies (no `Domain`), and keeps `masroof-recovery` for an
  unfinished password reset.
- **Email tokens are single-use and hashed at rest**, with a 24-hour verification TTL, a 30-minute
  reset TTL, and at most five sends per account per purpose in a rolling 24 hours. Issuing a new link
  voids the earlier unused one.
- **Email goes through Resend**, from `Masroof <no-reply@send.masroof-ai.com>`, reply-to
  `support@masroof-ai.com`. Templates are built in the API in Arabic (default, RTL) and English.
  Production needs `RESEND_API_KEY`; `EMAIL_FROM` and `EMAIL_REPLY_TO` override the defaults.
- **A breached password is rejected** with the Have I Been Pwned k-anonymity range API: only the
  first five hex characters of the SHA-1 hash leave the process. If HIBP is unreachable the signup
  or reset proceeds with an error log (see Consequences).
- **The email is immutable once confirmed.** There is no email-change flow in this change.
- **Supabase stays for Postgres and Storage only.** `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and
  `SUPABASE_STORAGE_BUCKET` remain for receipts; `SUPABASE_ANON_KEY` is removed, and Supabase Auth is
  no longer configured or used.
- **The API stays on Render's free plan.** The cold starts are accepted for now (the static site is
  always up; the first API call after a sleep pays the wake-up), and the plan is revisited when
  traffic reaches the agreed "green flag".

## Considered Options

- **Keeping Supabase Auth**: coherent and zero-maintenance, but it cannot express the shared
  strength meter, the family revocation, the absolute session cap or the branded bilingual email,
  and it keeps the identity model outside the repository. Rejected.
- **A self-hosted identity server (Keycloak, Authentik, Ory)**: it moves the same requirements into
  a second service to operate, with its own database and upgrade path. Rejected - the feature set
  needed here is a few hundred lines over the database the app already has.
- **bcrypt instead of argon2id**: it has a hard 72-byte input cap (a long Arabic passphrase would be
  silently truncated), and argon2id is the current OWASP recommendation. Rejected.
- **Opaque access tokens checked against the database on every request**: the session row is
  checked on every request anyway, so the signed JWT is not buying statelessness here - but it
  carries the claims (account, session, issuer, audience, expiry) in a form the verifier can
  validate before touching the database, and a future native or Telegram client can hold one
  without a cookie. Kept.
- **`SameSite=None` for the session cookie**: needed only if the frontend and the API stop sharing
  a registrable domain. Both are on `masroof-ai.com`, so `Lax` still works and keeps the browser's
  own CSRF protection. Rejected.
- **PKCE `code` links**: a legacy of Supabase's flow. The own-auth confirm endpoint accepts
  `token_hash` + `type` only, and a `code`-only request answers `invalid_link`.

## Consequences

- **Render free tier, cold starts accepted.** The API sleeps after 15 idle minutes and wakes in
  about a minute. This is a deliberate trade while the product is pre-launch; the hosting plan is
  revisited once usage justifies it.
- **No email-change flow.** The address is fixed once confirmed. A user who loses their inbox can
  only be helped by an operator. Recorded as a known gap; a future change adds a verified change
  flow on both the old and the new address.
- **HIBP fails open.** If the breach check is unavailable, the signup or reset proceeds with an
  error log rather than blocking every new password. The alternative - failing closed - would make
  a third-party outage into a signup outage. The trade-off is accepted: the strength rules still
  apply, and the check runs whenever the service is reachable.
- **The language cookie does not cross origins.** `masroof-lang` is host-only on
  `masroof-ai.com`, so it is not sent to `api.masroof-ai.com`. The API reads it when present, and
  the frontend sends the page language in the signup, resend and recovery request bodies, so the
  email language follows the interface in production.
- **The recovery cookie is unsigned**, so a page on the shared registrable domain can set one. The
  API therefore honours it only when its tokens verify (or its refresh row is still live), and
  discards it otherwise - a forged cookie must not lock a user out of their own account.
- **Password reset revokes every session** of the account and starts a fresh one, so a user who
  resets is signed in only on the device that completed the reset.
- **The cutover wiped the pre-existing profiles.** The old `User` rows and their ledger data
  belonged to Supabase Auth identities that cannot be migrated (the passwords live in Supabase),
  so they were dumped to a local JSON backup and truncated before the `auth_account_id` migration
  was applied. Auth accounts start empty; everyone signs up again.
- The API now requires `JWT_SECRET` and, for signup and recovery emails, `RESEND_API_KEY`; both are
  server-side secrets. The frontend still needs no auth secret: the browser only holds the httpOnly
  cookies.
