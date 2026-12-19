# Security and performance audit — masroof-web and masroof-api

Date: 2026-12-17
Baseline: [OWASP Top 10:2025](../adr/0018-security-baseline.md), OWASP ASVS 5.0 Level 2, OWASP API
Security Top 10, OWASP LLM Top 10:2025 for the assistant, and Core Web Vitals for performance.

## What was audited

| Surface | What it is |
|---|---|
| `frontend/` | masroof-web: a Next.js 16 static export with a React 19 client, Redux Toolkit and RTK Query |
| `backend/` | masroof-api: a Hono 4 API on Node, Prisma 7 and PostgreSQL, with Supabase for identity and storage |
| `packages/domain/` | the shared business logic, compiled into both |
| `render.yaml`, `Dockerfile.backend` | the deployment |
| `.github/workflows/` | the pipeline |
| third-party trust boundaries | Supabase (identity, database, storage), OpenRouter and Gemini (models), Whisper (speech), Telegram (chat), the email provider |

The audit was a read of the code, a review of the deployed configuration, live checks against the
Supabase project, and a browser check of the built site. Every finding below was confirmed before
it was written down, and each one either ships with a fix or is recorded as accepted risk.

## Vocabulary

The domain has its own words, and the audit does not borrow them loosely.

- An **Audit Finding** is a problem in the code or the configuration. It is not a **Finding**, which
  the glossary already reserves for a Pattern Coach observation.
- **Proof** is the evidence for a control. It is not **Evidence**, which the glossary reserves for a
  receipt photo.
- The messaging side is the **Telegram chat**. It is not a **channel**; a **Spending Channel** holds
  money.
- The database table is the `transactions` table. The **Ledger** is the user's whole record.

## The one thing to do first

`frontend/.env` held the live Supabase `service_role` key in a variable named
`NEXT_PUBLIC_SUPABASE_ANON_KEY`, under a comment saying *"Safe for browser exposure; NEVER put
SUPABASE_SERVICE_ROLE_KEY here."* The key was byte-identical to the one the API uses.

Every `NEXT_PUBLIC_` value is inlined into the public bundle. A `service_role` key bypasses Row
Level Security on every table and grants full read and write on the database and on Storage.

The key was never in git and never in a build context, so nothing was published. The API now uses
the modern `sb_secret_` key, which carries the same rights and can be revoked on its own. The
remaining steps need a dashboard:

1. Supabase Dashboard → Project Settings → API Keys → revoke the legacy `service_role` key.
2. Render → `masroof-api` → Environment → set `SUPABASE_SERVICE_ROLE_KEY` to the `sb_secret_` value
   now in `backend/.env`. Set it before step 1, or the receipts stop working.
3. Delete `frontend/.env` and rebuild it from `frontend/.env.example`. It needs two variables now
   and no Supabase material at all.

`pnpm secrets` now fails the build if secret material reaches a tracked file or a `NEXT_PUBLIC_`
variable, and it runs in CI.

## Audit Findings

### Critical

**C1 — The Supabase service key was reachable from the browser bundle.** Fixed as above, and
guarded.

### High

**H1 — No Content-Security-Policy anywhere.** The repo had zero occurrences of the header. The
static site had four security headers and the API had none. Now every exported page carries a
policy written at build time, and the API sends its own set. See
[ADR 0019](../adr/0019-content-security-policy.md).

**H2 — No security headers on the API.** The API answered with no `Strict-Transport-Security`, no
`X-Content-Type-Options`, no `X-Frame-Options`, no `Referrer-Policy` and no `Permissions-Policy`.
Now it sends all of them, plus a `default-src 'none'` policy of its own.

**H3 — Authenticated responses were cacheable.** Nothing marked them `no-store`, so a shared cache
could hold a user's financial data. Every `/api` response is now `no-store`; the public category
list still sets its own.

**H4 — The recovery cookie could be forged.** The cookie carrying a password-recovery session was
unsigned, and it gates the whole API while a recovery is pending. On the shared `onrender.com`
domain another tenant can set a cookie for the API's origin, so a forged cookie could lock a user
out of their own account. The gate is now honoured only when the token inside the cookie is one the
key set vouches for. An expired recovery window also stops gating, rather than locking the user
out until the cookie's seven-day max-age ran out.

**H5 — The `Secure` attribute depended on an environment variable that was never set.** The
session and recovery cookies carried `Secure` only when `NODE_ENV` was exactly `production`. A
hosting platform that leaves `NODE_ENV` unset produced cookies without it. The attribute is now
fail-closed: only an explicit `development` drops it.

**H6 — API-provided URLs reached `href` and `src` unchecked.** A `javascript:` URL returned by the
API would have run on click. Every such URL now passes a scheme allow-list.

**H7 — The ledger was read whole.** `GET /api/ledger` with no year or month returned every record
the user had ever entered, on every visit, with no pagination and no cap. One edit to a single
record read the entire table to find that record. Both are now bounded: the endpoint serves a page
at a time with a cursor, and a single record is fetched by id.

**H8 — The auth rate limits were per-process and could be reset by an attacker.** The counters
lived in a map inside the process. A free hosting tier sleeps after fifteen idle minutes, so every
counter was lost each time the service woke up. The buckets were evicted in insertion order, so
generating two thousand addresses evicted every other user's counters. Sign-in had no per-account
limit at all, only a per-address one, and the address came from the caller-supplied
`x-forwarded-for` header. The limits now live in Postgres, there is a per-account limit, and the
address is read from the trusted end of the chain.

**H9 — There was no way to change a password while signed in.** A user who suspected a compromise
had to go through email recovery. `POST /api/auth/password` now requires the current password, so
a stolen session cookie alone cannot take an account over, and every other session is revoked when
the password changes.

**H10 — `c.var.userId` could be `undefined`.** The middleware that resolves the user was skipped
on the public paths, and every guard in the codebase tests `userId === null`. `undefined === null`
is false, so a handler mounted under a public path would have queried with `userId: undefined`. The
variable is now always a number or null.

**H11 — The interface did not refresh after a mutation.** `router.refresh()` re-reads a build-time
payload that holds no user data; in a static export it does nothing. The mutations that went
through a raw request left the interface stale: a deleted ledger row stayed on screen and a
channel change showed the old value. They now use the query mutations that already existed with
the right invalidations.

**H12 — Two query mutations pointed at endpoints that do not exist.** The language patch was sent
to `/api/profile`, which only answers `GET`. The channel setup was sent to
`/api/spending-channels`, which only answers `POST /setup`. Neither had ever worked; both are
fixed.

**H13 — The confirmation token sat in the address bar.** Supabase sends it in the query string, and
it was only removed after the page hydrated. A head script now moves it to `sessionStorage` and
rewrites the address bar before the first paint. If `sessionStorage` is unavailable the URL is
left alone, so the flow still works.

**H14 — Financial chat history survived sign-out.** Up to fifty threads of the user's own
conversation sat in `localStorage` and were never cleared, on a device that may not be theirs.
Signing out now clears them.

**H15 — A signed-out visitor was signed out, again.** The query layer treated every `401` as "the
session is gone" and answered it by clearing the cookies and reloading the page. But on a public
page a `401` is the normal answer to "who am I" for someone who is not signed in. The sign-in
page asked, was told `401`, signed the visitor out and reloaded the page - and the reload
cancelled the sign-in they had just submitted, leaving them staring at the same form. The
`401` handler now leaves a public page alone.

The reason it was not caught by reading the code is that it is a race: the sign-in has to land
between the probe and the reload. It was found by driving the deployed site in a real browser
and reading the request log, which is now how the change is verified.

### Medium

**M1 — No AI spend ceiling.** The rate limits said how often a user could ask a question; nothing
said how much a month could cost. The tokens a turn costs are now counted and capped, per user
and globally.

**M2 — The user's free text went to the model provider.** An email address or a phone number in
the user's own words left the device. The conversation is now masked before it leaves the server,
and the API restores the original text when the model hands the words back, so the record the user
saves is the one they actually said.

**M3 — A record's note went to the model provider.** A note is the part of the ledger that can
name a person. It is now shown to the model as `[private note]`; the amounts, categories, dates
and merchants around it stay readable, because those are what make the advice specific. The model
can ask for a note deliberately with `read_note`, and that read is rate-limited and logged. A test
now proves that a note carrying injected instructions does not reach the model at all — before
this change it did, inside a tool result.

**M4 — The provider's data-retention posture was left to chance.** OpenRouter is now pinned to
providers that do not collect the submitted data, so it is a setting rather than a hope. The
Gemini API does not train on API data.

**M5 — The user was not told.** The assistant screen now says what happens: the assistant reads
the records, the messages go to an external model provider, the data is not used for training, and
receipt photos are never read.

**M6 — Five tables grew forever.** The rate-limit counters, the pending drafts, the one-time
Telegram link tokens, the media-group markers and the Telegram update ledger were append-only, and
nothing deleted them. There is no scheduler on this hosting tier, so the sweep runs from the
request path, at most once every five minutes.

**M7 — A hung upstream pinned a request for the full server timeout.** The calls to the speech
service, to Storage and to the Telegram API had no timeout. All of them have one now.

**M8 — The evidence decoder could be made to allocate a great deal.** A ten megabyte image can
expand into an enormous bitmap. The pixel limit is now forty megapixels instead of sharp's
default of two hundred and sixty-eight.

**M9 — There was no per-user storage quota.** The rate limit bounded uploads per day, not bytes
kept: a user could park a gigabyte a day in a bucket the service pays for.

**M10 — The Telegram webhook had no body limit.** It lives outside `/api/*` and had no cap of its
own.

**M11 — The client IP was read from the forgeable end of the chain.** The leftmost entry of
`x-forwarded-for` is supplied by the caller. It is now the rightmost, which the platform's proxy
wrote.

**M12 — The `Retry-After` header could not be read cross-origin.** A client that respects the
header had no way to learn when to retry. CORS now exposes it.

**M13 — The static site's HTML could be served stale.** The documents are not content-hashed, so a
long-lived cache would serve markup pointing at chunks a new build no longer has. They are now
revalidated; the content-hashed assets stay immutable.

**M14 — The chat history was fetched twice.** The layout and the ledger each fetched the channel
list. It now comes from the shared query cache.

**M15 — The landing page asked who the visitor was.** On a public page the language comes from the
cookie, so the profile was never needed. An anonymous visitor paid for a request that answered
`401`.

**M16 — Four brand images, half a megabyte, were published and referenced by nothing.**

**M17 — `Dockerfile.backend` ran as root, had no health check, and was not the deployment path.**
The Render blueprint uses the native Node runtime. One deployment truth is easier to keep honest
than two, so it is deleted.

**M18 — `NODE_ENV` was read but never documented, and `NODE_ENV=production` was never set on the
API service.** The behaviour is now explicit in the blueprint.

**M19 — The API had no linter.** `pnpm lint` ran `tsc --noEmit`, a type check wearing a lint
script's name. It runs ESLint now.

**M20 — Every GitHub Action was a floating tag.** A tag is mutable, so whoever controls it
controls the code that runs with the repository's credentials. Every action is pinned to a commit
SHA.

**M21 — The artifact that ships was never built in CI.** A build that only broke on Render
reached production unnoticed.

**M22 — The API could not be told what was wrong with it.** The errors carried no request id, so
a report from a user could not be tied to the log lines. Every request now carries an id, the
request log is one structured line, and `/health/deep` checks the database.

**M23 — The housekeeping sweep ran without a database on every preflight.** It was registered
before the middleware that opens the connection, and the CORS middleware answers a preflight
with a `204` without calling the rest of the chain. Every preflight therefore failed the sweep
with a `TypeError` and logged it. Harmless, and noisy enough to hide a real error. It is
registered after the connection now, and the log is clean.

### Low

**L0 — A command line tool was in the production dependencies.** `shadcn` is a command line
program; the app only uses its stylesheet, at build time. It shipped in the frontend's runtime
dependencies, and with it an advisory in `minimatch`. It is a development dependency now.

**L1 — `apiFetch` did not normalise the configured origin.** A trailing slash produced a double
slash in every path.

**L2 — `next.config.ts` carried three blocks that did nothing.** A static export drops the
`headers()` block, and `images.formats` and `experimental.proxyTimeout` have no effect without an
image optimiser or a proxy. Next.js itself warned about the first one. The file now says where the
real headers live.

**L3 — Two dead files were tracked in git**, importing modules that no longer existed.

**L4 — The backend carried a backlog of `any` and non-null assertions** from before there was a
linter. They are warnings now, visible on every run.

## The dependency inventory

The scanner covers the whole lockfile and finds **fifteen advisories across ten packages: none
critical, eight high**. Every one of them is in a chain the running application never loads:

| Package | Reached through | In the running app? |
|---|---|---|
| `basic-ftp`, `extract-zip`, `tmp` | Lighthouse's Puppeteer, from the `@lhci/cli` development dependency | no |
| `effect` | Prisma's command line, from the `prisma` development dependency | no |
| `minimatch` | the shadcn command line, which was in the production dependencies and is not any more | no |
| `glob`, `uuid`, `cookie`, `zod@3` | build-time chains | no |

The production tree holds one high advisory, in Prisma's command line chain, which the API never
loads at runtime. So the dependency scan and the dependency review both **report rather than
block**: a gate that fails on every run over the development tree is a gate people learn to
ignore.

The secret scan, the policy check, the type, lint and test gate, and the byte budget all block.
The dependency review was removed: it needs the repository's dependency graph enabled, and that
setting was declined, so the job could only ever report that it could not run.

## What was already right

The audit did not try to replace these. They are better than most applications of this size, and
the work here was to protect them rather than rewrite them.

- **Token verification.** JWKS-based, with the issuer and audience pinned and an explicit
  algorithm allow-list. `alg: none` is rejected, and an unreachable key set answers `503` rather
  than `401`, so a network blip does not sign everyone out.
- **No password storage.** There is no hash column: Supabase Auth owns it. The password policy
  respects bcrypt's seventy-two byte limit.
- **The CSRF design.** The API only accepts JSON, the CORS allow-list gates the preflight, the
  cookie is `SameSite=Lax`, and every cookie-authenticated request must carry an allow-listed
  `Origin`. A replayed cookie with no `Origin` is rejected.
- **Login CSRF is closed.** An attacker's page cannot sign the victim into the attacker's account.
- **Recovery is isolated.** A separate cookie, a thirty-minute window, and the whole API answers
  `403` until it is completed.
- **Anti-enumeration.** Sign-up, resend and recovery answer the same way whether or not the
  account exists.
- **Row Level Security is on every table**, verified across all nine migrations.
- **No IDOR.** Every query is scoped by user id, every handler validates the id format, and a
  two-user isolation test covers the ledger, the dashboard, the goals, the findings, the entries,
  the settings and the agent.
- **No raw SQL.** Two parameterized tagged templates, nothing else.
- **No prototype pollution.** Tested.
- **The assistant cannot write.** Twenty-two tools, none of them a write; every change becomes a
  confirmation card.
- **The model's numbers are grounded.** Every figure in an answer must be a placeholder bound to a
  tool result.
- **Receipts are private.** A signed URL with ten minutes left on it, a MIME allow-list, real
  image validation, and never read by a model.
- **The Telegram webhook is compared in constant time**, and its link tokens are single-use and
  stored hashed.
- **Rate limits count before the expensive work**, and survive a restart.
- **The interface is careful.** A skip link, focus moved on navigation, landmarks, live regions,
  native `<dialog>` overlays, forty-four pixel targets, `prefers-reduced-motion` in twenty-four
  places, a no-JavaScript fallback that never hides content, and machine-checked contrast in both
  themes.
- **No third-party scripts, frames, analytics or runtime font requests.** The only runtime egress
  is to the API.

## Performance

Measured on the built export. The numbers are the ceiling: CI fails a build that goes past them.

| Measure | Baseline | Ceiling |
|---|---|---|
| Critical path of the landing page | 330 KB gzip | 330 KB |
| All JavaScript | 653 KB gzip | 653 KB |
| The landing page's HTML | 19 KB gzip | 19 KB |
| Core Web Vitals | — | LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 |
| API, warm | — | p95 read ≤ 300 ms, p95 write ≤ 800 ms |

The two things that were slow were the ledger and the assistant, and both were slow for the same
reason: they read everything, every time.

- The ledger is now a page at a time, newest first, with a cursor. The summary strip and the year
  and month lists are computed in the database, because they are aggregates over the whole history
  and cannot be derived from the rows on screen.
- One edit to one record read the entire transaction table to find that record. It now fetches
  that record by id. The two assistant tools that prepared an edit did the same thing.
- Two indexes were missing: `transactions(user_id, created_at)`, which the recent-transaction
  lookup that every parse call makes filters on, and `transactions(user_id, date, deleted_at)`.
- A confirm wrote one row per statement. It is now one statement for the batch.
- Applying a Pattern Coach finding built the whole ledger snapshot twice. The transactions never
  change when a finding is dismissed, so the second computation reuses the first snapshot.
- The tokens a turn costs are counted, so the monthly ceilings are real numbers rather than a
  guess.

Measured with Lighthouse against the built export: **performance 0.97**, **accessibility 1.00**,
and best practices 0.78, which is the local test server rather than the product - it is not
serving over TLS and is not compressing, and the deployed site does both.

One thing the audit flagged and then verified: the export writes `login.html` and
`ledger/2026/01.html`, while the app links to `/login` and `/ledger/2026/01`. If the host did not
resolve those, every deep link would have been a dead end. Checked against the live site, and
`/`, `/login`, `/login/`, `/dashboard` and `/ledger/2026/01` all answer `200`.

## Accepted risks

| Risk | Why it is accepted | The control that covers it |
|---|---|---|
| Both services share the `onrender.com` domain, so another Render tenant is same-site with the API | The domain move was deferred to after launch | The `Origin` allow-list is the only barrier; `SameSite=Lax` alone does not stop a same-site page |
| The Supabase-managed database is outside the audit | It is a managed service | Row Level Security is enabled on every table and verified |
| No certification target | The product is pre-launch and single-tenant | The baseline in [ADR 0018](../adr/0018-security-baseline.md) and the gates in CI |
| The model provider sees the ledger's structure and the user's words | It has to, to advise precisely | The identifiers are masked, the notes are not sent, the provider is pinned to no-collection, and the user is told |
| The assistant runs TypeScript through `tsx` in production | A compiled build needs the path aliases rewritten, which touches every import | `tsx` is now an explicit runtime dependency rather than a dev one |

## Deferred

These were found, understood, and deliberately left for a later pass. Each one is a decision, not
an oversight.

- **The locale dictionaries are both bundled.** About twenty-eight kilobytes of English is sent to
  every Arabic reader. Splitting them means making `dict()` asynchronous, which touches every
  screen.
- **The chart library is a 375 KB chunk.** It is already deferred to the dashboard route, so it
  costs the landing page nothing; splitting it further would need a chart-level rewrite.
- **`noUncheckedIndexedAccess` is not on.** It would catch a class of undefined access that the
  current code guards by hand, and turning it on is a wide mechanical change.
- **The API is not compiled for production.** It runs TypeScript directly.
- **There is no error tracking service.** The errors are structured and carry a request id, but
  they go to the log.
- **The client-IP rule assumes one proxy hop.** It reads the rightmost entry of
  `x-forwarded-for`, which is correct for one proxy in front of the API.
- **There is no browser-level end-to-end test.** The policy is verified in Chrome, and the login
  flow was verified by driving a real browser, but neither is a permanent test. A Playwright suite
  would catch the kind of bug the browser run found: a race between a request and a navigation.

## Manual steps

Everything else in this report ships with the code. These need an account:

1. **Revoke the legacy Supabase `service_role` key**, after the Render environment variable holds
   the `sb_secret_` value from `backend/.env`.
2. **Run the migration** `20261217120000_ledger_indexes` with
   `pnpm --filter masroof-backend exec prisma migrate deploy`.
3. **Shorten the Supabase access-token lifetime** from the default one hour to fifteen minutes,
   in Supabase Dashboard → Authentication → Settings. The API refreshes a minute early, so this
   costs one refresh every quarter of an hour and closes the window in which a stolen access token
   stays useful.
4. **Buy the domain** and point both services at it, so "one registrable domain" is true by
   design rather than by accident.

## The key rotation, in order

Supabase's API keys page now issues a **publishable** key (`sb_publishable_...`) and a **secret**
key (`sb_secret_...`) alongside the legacy JWT keys, and the legacy ones can be switched off.
This project is on the new keys.

The order matters, because the API uses two of them:

1. The API's storage key is the **secret** key. The backend now uses it, and the legacy
   `service_role` key no longer authenticates: it cannot write to the bucket, and the object
   listing that would have shown every stored receipt is refused.
2. The API's public auth key - the one that signs users in - is the **publishable** key. The
   legacy `anon` key was retired at the same time, so `SUPABASE_ANON_KEY` has to hold the
   publishable key, not the old `eyJ...` one.

The signing key was not rotated, so **every live session survived**: the JWKS is unchanged, and
no one was signed out.

The verification was end to end rather than by log-reading: a probe account was created through
the admin API, signed in through the **deployed** API, and used to upload a receipt, which
exercises the deployed service's own storage key. The probe account, its profile row and the
uploaded image were all removed afterwards.
