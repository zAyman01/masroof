# Calendar-grouped ledger and route-scoped search

## Context

Masroof organizes budgeting and coaching around each **User Profile**'s **Pay Cycle**, and `/api/ledger` previously returned only the current **Pay Cycle** plus up to six completed cycles. Users browsing their **Ledger** expect to navigate historical records by calendar year and calendar month across all time, while still searching quickly.

## Decision

- **Calendar grouping across full history**: `/api/ledger` returns all historical records for the **User Profile** (or a `year` / `month` slice via the `(userId, date)` index) while still ensuring the current **Pay Cycle** salary entry exists.
- **Nested period routes**: `/ledger` shows non-empty calendar years (newest first), `/ledger/[year]` shows non-empty calendar months in that year, and `/ledger/[year]/[month]` renders the existing flat **Ledger** UI for that month. Invalid year/month parameters render `notFound()`.
- **Route-scoped search and month-level filters**: Text search filters only the active route's scope (`/ledger` searches all years and months, `/ledger/[year]` searches that year, `/ledger/[year]/[month]` searches that month). Type (`All / Expense / Income`) and nature (`All / Fixed / Variable`) filter chips live exclusively inside `/ledger/[year]/[month]` so `/ledger` and `/ledger/[year]` stay focused on period navigation and search.
- **Evidence deep-links**: Opening `/ledger#txn-<id>` forwards to the matching record's `/ledger/YYYY/MM#txn-<id>` month route so evidence chips continue highlighting exact rows.

## Consequences

- **Pay Cycle** vs calendar time remains separated by surface: Dashboard and Insights stay **Pay Cycle**-based while the **Ledger** is calendar-based.
- `/ledger` loads full transaction history once to power both year summaries and all-time search without extra search endpoints.
