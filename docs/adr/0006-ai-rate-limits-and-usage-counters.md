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

## Consequences

- Limits are simple and predictable, but coarse-grained.
- Cairo-day reset requires timezone-aware expiry calculation.
- IP burst limiting protects anonymous/public edges; authenticated user limits are the primary control.
- 429 responses are part of normal operation and should be handled by the frontend.
