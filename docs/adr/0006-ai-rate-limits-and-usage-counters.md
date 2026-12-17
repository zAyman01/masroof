# 0006. AI Rate Limits and Usage Counters

Status: accepted

## Context

AI and upload endpoints are cost-bearing and abuse-prone. Limits must be enforced before expensive work, be understandable to users, and work in the existing Postgres deployment.

## Decision

- Enforce per-user limits in Postgres `usage_counters`, counted before guard/model/storage work.
- Window rules: rolling minute window and Cairo-calendar-day window where configured; day reset is at Africa/Cairo midnight.
- Policies: agent 60/min + 500/day; parse text 30/min + 200/day; parse audio 30/min + 150/day; entries 60/min + 500/day; evidence 20/min + 150/day; global AI IP burst 120/min.
- Exceeded limits return HTTP 429 with `Retry-After`.
- The counter store is best-effort for availability: counter failures are logged and do not take the product offline.
- A request rate limit says how often a user may ask a question; it says nothing about what a month
  costs. The tokens a turn costs are therefore counted as well, and two monthly ceilings apply: one
  per user, and one for every user together. The global ceiling is the circuit breaker: it trips
  before the bill does. The tokens are estimated from the text sent and received, over-counting
  rather than under-counting, because a ceiling that is slightly too low costs a user a turn and a
  ceiling that is slightly too high costs money.

## Consequences

- Limits are simple and predictable, but coarse-grained.
- Cairo-day reset requires timezone-aware expiry calculation.
- IP burst limiting protects anonymous/public edges; authenticated user limits are the primary control.
- 429 responses are part of normal operation and should be handled by the frontend.
- A user who reaches their monthly ceiling gets a clear message and no answer until the month
  resets. The per-user ceiling is deliberately generous; the global one is the backstop.
- The monthly counters are counted in units of a thousand tokens, so the counter table holds a
  handful of rows per user per month rather than one row per turn.
