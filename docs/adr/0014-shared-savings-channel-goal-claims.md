# 0014. Shared Savings Channel with Goal Claims and Contribute

Status: accepted

## Context

Goals used to be independent "saved" counters that silently competed with the ledger: a user with two goals each needing 5,000 a month was shown a single 5,000, and money "saved" toward a goal had no connection to the money actually sitting in a channel. Saving must be **context aware** — the goal is the actual number needed to reach the target versus `saved` plus `monthlyContribution` — and spending from savings in an emergency must not destroy the record.

## Decision

- Link every goal to **one shared Savings channel** (the user's Visa by default), stored as `Goal.savingsChannelId`. `Goal.saved` is a **claim** against that channel's recorded money, not a second pot; there are no per-goal channels.
- Add an explicit **Contribute** action that is atomic: claim money already in the Savings channel first (no new transfer), transfer only the shortfall from the **Income Receiving Channel**, then raise `Goal.saved`. It never double-subtracts from **Safe-to-Spend**, and `saved` never exceeds `target`.
- Spending from the Savings channel does not change a goal's `saved`; the gap between claims and the channel's actual money is surfaced as unattributed savings (and `Spent from Savings this cycle`).
- Convert legacy `Goal.saved` exactly once, at first contribution after ship, into a labelled **Opening Entry** on the Savings channel — not income or expense, excluded from totals and **Safe-to-Spend**.
- An archived/removed funding channel blocks contributions with "choose another Savings channel"; claims stay visible and no money moves automatically.

## Considered Options

- **Per-goal channels**: Rejected — two goals each needing 5,000 a month must show 10,000, not a shared 5,000, and separate pots break the "one source feeds all channels" model.
- **Contribute as a pure transfer**: Rejected — it would double-subtract from Safe-to-Spend and leave the `saved` counter disconnected from actual money.
- **Auto-convert all legacy goals at migration time**: Rejected — it touches past cycles and history the user never asked to rewrite; a one-time conversion at first contribution is enough.

## Consequences

- Goals UI shows per-goal target/saved/remaining/needed-per-month plus a header total, with a quiet warning when total monthly need exceeds what remains after **Fixed Commitments** and the **Income Split**.
- Contribution guards enforce `claim ≤ Savings net − Σ goal.saved` and `transfer ≤ source remaining`; the operation runs in the 0012 per-user serialized transaction.
