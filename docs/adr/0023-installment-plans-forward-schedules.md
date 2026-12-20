# 0023. Installment Plans Are Forward Schedules, Not Fixed Costs

Status: accepted.

## Context

A recurring Fixed Cost has no payoff: rent reserves the same amount every month
forever. A purchase paid over twelve months needs a finish line, an amount left, and a
count of payments left. Users also start tracking partway through an agreement, may
already have paid a down payment, and often know only the next payment.

Recording installment payments as ordinary expenses makes the budget count the
reserve and the payment twice: the schedule reserves the due money, and the payment
also lands in its category. Two plans sharing one category must not share a reserve.
A payment dated after a closed Pay Cycle must not rewrite what that cycle reserved.

## Decision

- **The plan is a Fixed Commitment, not a Fixed Cost.** It is a separate user-owned
  record (`installment_plans`) with a required name, expense category, positive
  monthly amount, monthly frequency, next due date, and at least one remaining
  payment. Provider, purchase date, cash price, financed amount, down payment,
  prior progress, and notes are optional; blank means unknown, never zero. A plan
  creates no Fixed Cost row.
- **The schedule is forward-only.** On save, one `scheduled_installments` row is
  generated per remaining payment from the next due date, which may already be
  overdue. Dates keep the anchor day, clamp to short months, and recover the anchor
  when the month is long enough. Prior progress and a down payment create no past
  rows and no expenses.
- **Progress is derived, never stored.** Each row's paid amount is the sum of its
  linked payments; its status is unpaid, partially paid, or settled. Remaining Amount
  is the sum of unpaid portions of non-voided rows, the remaining count is how many
  are not settled, and the Finish Line is the last non-voided due date. A plan
  completes when every non-voided row is settled; a correction that reopens one
  returns it to active.
- **One explicit link per payment.** An installment payment is a normal Ledger
  expense plus one `installment_payments` row pointing at one Scheduled Installment.
  Nothing links automatically by category, amount or date. The expense, the link, the
  Spending Channel debit, and the channel-cycle validation commit in one
  transaction, and a replayed Confirm batch returns the first result.
- **Reserve exactly once per obligation.** For a Pay Cycle, the installments' impact
  is the linked payments dated inside it plus the unpaid portion of every row due on
  or before its last day, overdue rows included. A closed cycle measures the unpaid
  portion as of its end; the current cycle measures it as of today. A due on payday
  belongs to the new cycle. A row settled before its due cycle reserves nothing
  there. A payment replaces the reserve it settles with actual spending, so the
  total stays flat.
- **Linked payments leave the ordinary deductions.** Linked installment expenses are
  excluded from the Fixed Costs category calculation (`max(expected, paid)`) and from
  other expense deductions in Safe-to-Spend, whatever category they carry. Unlinked
  spending in the same category keeps the existing rules, and the Ledger still shows
  the real expense.
- **Corrections restore everything.** Immediate Undo removes the link and
  soft-deletes the expense created from the plan; the Ledger's own Undo later
  restores it as ordinary spending. Unlink (a follow-up) keeps the expense. Any
  change replays the affected cycles, and an invalid channel outcome leaves no
  partial changes.
- **Lifecycle.** Cancellation (a later ticket) voids unpaid remainders and releases
  current and future reserves while keeping actual payments. A plan may be deleted
  only when it has no linked payments; the MVP ships no delete action yet.

## Consequences

- Safe-to-Spend can be lower than the sum of the Ledger's expenses suggests during a
  cycle with unpaid dues, and unchanged right after a due payment is recorded.
- The dashboard snapshot now reads the whole schedule, so every formula sees the
  same rows the Daftar shows.
- Existing Fixed Costs keep working untouched; a plan in the same category as a
  Fixed Cost reserves separately, and each is counted once.
- Dedicated fee fields, unequal schedules, partial payments, linking existing
  expenses, cancellation and payoff are follow-up tickets; the stored shape was
  chosen to support them without a rewrite.
