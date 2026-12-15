# 0013. Per-Cycle Income Split Allocation Snapshots with Freeze

Status: accepted

## Context

The **Income Split** is a rule, not a set of transfers. When a user sets "30% to Savings" in `/setup`, they expect that split to exist on `/channels` — previously it only wrote a `RecurringChannelSplit` row, so `/channels` showed zero everywhere while salary records still carried `spendingChannelId = null`. At the same time, long-term analysis needs each **Pay Cycle** to remember the split it actually used, not the split the user happens to have today.

## Decision

- Treat the **Income Split** as a **derived allocation rule** applied automatically to the current **Pay Cycle** against the **Income Receiving Channel**'s total assigned income. It never creates **Channel Transfer** rows and never changes income/expense totals.
- Freeze the result as per-cycle **Channel Allocation** rows (`channel_allocations`) that store the rule used, the requested amount, and the applied amount.
- For the current cycle, **re-derive** allocations idempotently on every read (replace, don't append) from the live split and income; for past cycles, read the frozen rows only and never backfill or rewrite history.
- Reject a split edit that would overdraw the source (naming the channel and shortfall); re-derive the current cycle whenever its income changes, and reject an income edit that would overdraw a destination.
- Percentage shares are integer basis points with a total ≤ 100% and a floor per destination with the remainder retained on the source; flat amounts exceeding income are applied proportionally, storing requested vs applied.

## Considered Options

- **Recurring split generates confirmed transfers**: Rejected — it duplicated money as both a transfer and income and required a Confirm step the user never asked for.
- **Recompute every past cycle from the current rule**: Rejected — it rewrites history and breaks long-term comparison.
- **A shadow "allocated" balance on the channel**: Rejected — it cannot survive retroactive edits without the replay machinery 0012 already provides.

## Consequences

- `/channels` is server-rendered from one aggregate endpoint that returns the frozen allocation, the projection, manual transfers, the split rule, goal claims, and the savings view in a single call (no N+1).
- Past cycles are immutable; editing the split only affects the current cycle onward.
- Allocation snapshots and opening entries are counted as references so channels cannot be archived or removed while any cycle depends on them.
