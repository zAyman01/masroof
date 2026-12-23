# 0024. A Personal Debt Moves Between Flexible and Scheduled Repayment

Status: accepted.

## Context

A **Personal Debt** shipped flexible: money owed to a person with no agreed dates, no count and
no reserve (`GLOSSARY.md`). That is right for an informal promise, but a person who agrees to
repay EGP 1,500 a month needs the same thing an **Installment Plan** gives a buyer: dated dues, a
finish line, and money held back for the dues that are due.

The debt must not become two records. The original amount, the repayments and the unpaid balance
are the debt's, whichever way it is being repaid, and a repayment is a **Ledger** expense that
reduces the balance once.

## Decision

- **One debt, two shapes.** A debt carries an optional **Debt Schedule**: dated dues agreed for
  exactly what the debt still owes. Agreeing a schedule writes no debt, no expense and no
  channel movement. The debt keeps its original amount and its repayment history.
- **The dues reserve what is due.** For a Pay Cycle, a scheduled debt reserves the unpaid portion
  of the dues that fall on or before the cycle's last day, overdue dues included. A flexible debt
  reserves nothing.
- **The repayments pay the oldest dues first.** The money walks the dues of one agreement from
  the oldest: the first due is settled first and the last one is left with whatever is over. A
  repayment therefore replaces the reserve it settles with actual spending, so the money is held
  once, and the part of a debt that is over the agreed dues stays flexible.
- **Only the payments made while an agreement stood pay it.** The order is the real order of the
  operations, not a date: each agreement records the last repayment link id at the moment it was
  made, and each waiver records the last one at the moment it happened. An expense id is not
  that order (an expense can be recorded long after the repayment it pays), and a date cannot
  tell two operations of one day apart. A repayment recorded before an agreement was already
  counted in what it covers, so it never pays its dues; a repayment made while the debt was
  flexible stays with the agreement it followed instead of being counted again. A repayment
  reaches a due that was still standing when it was recorded: a date waived by an earlier
  repayment no longer takes the money, so the payment goes to the next date that stands. A
  repayment recorded before a waiver keeps the due it paid, a partial one included.
- **A cycle measures the schedule as of its own end.** The open cycle measures it as of today. A
  cycle that closed before the agreement reserved nothing for the debt, and a waiver never
  rewrites a cycle that already closed.
- **A waiver removes a date, not the debt.** The lender waives the dates the user picked, an
  overdue date included. Only the dates of the standing agreement that still owe money can be
  dropped: a settled date has nothing left to release. A waived due keeps its row and stops
  reserving from the day the waiver happened; the money it covered goes back to flexible
  repayment, and the debt and its payments stay exactly as they are. A missed due that was not
  waived stays overdue.
- **The agreement can be made again.** When no date of the standing agreement still owes money
  unwaived - every one is paid or waived - the debt is flexible again, and a new agreement may be
  made for what is left. The earlier agreements stay as the dated history of the debt, each with
  its own period, so no two agreements ever hold the same money and the Pay Cycles that already
  closed keep what they reserved. A settled date is finished, never a blocker: it is not offered
  for waiver and it does not keep the debt scheduled.
- **The review is checked.** The schedule is saved with the dated rows, their total and the
  finish line the user reviewed. A total that does not add up with the rows is refused, and a
  total that does not match what the debt still owes is stale and is refused too, so the same
  debt is never scheduled twice over.

## Consequences

- Safe-to-Spend holds the money that is due and not the money that was already repaid: the card
  shows the actual repayments of the cycle apart from the reserved dues, and the Daftar shows
  both on the debt section.
- The Daftar's "due before payday" summary adds the debt's reserved dues to the plans', and
  Home's next-due note shows whichever of a plan's installment or a debt's due comes first.
- The schedule is stored in two new tables (`personal_debt_schedules` and
  `personal_debt_schedule_rows`) that the migration adds. The ordinary reads ask the catalog
  first, so a database without them keeps working and every debt stays flexible; the paths that
  write refuse until the tables are there.
- Follow-up: a borrowed-money receipt for the same debt, and choosing which due a payment
  settles instead of paying the oldest one first.
