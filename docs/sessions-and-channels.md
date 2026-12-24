# Returning users and pay-cycle income

These are agreed requirements for the planned changes. Production diagnosis and implementation are pending.

## Returning users

Keep a session across browser restarts for 30 days since last activity, with an absolute limit of 90 days from sign-in. Renew a valid session automatically. Login opens the dashboard for a returning user with a valid session. Explicit sign-out ends the session immediately.

## Failed requests

Dashboard, Ledger, Insights, Installments and Statements must distinguish loading, successful empty results and failed requests. Provide Retry on failure. A month with a successful count and failed rows must show a row-loading error while preserving the count.

## Channels → Manage

Move salary and payday editing out of Settings and leave a shortcut to Channels → Manage. Show the receiving channel alongside the amount and payday. Explain where salary goes and how much each channel receives.

Show salary for the viewed pay cycle, additional income, total income, spending and remaining money separately. For example, EGP 18,000 salary plus EGP 2,000 freelance income gives EGP 20,000 total income. After EGP 5,000 spending, EGP 15,000 remains across channels. A 30% savings split allocates EGP 5,400 from salary. Moving money between channels leaves total income unchanged.

Offer current-cycle correction or next-payday scheduling when salary changes. Follow [ADR 0025](adr/0025-salary-only-income-splits.md) for allocation and history rules.

## Payday and income changes

Record salary automatically on payday. In Channels → Manage, allow the user to correct the amount or mark the salary as delayed. Exclude delayed salary from available spending until the user confirms receipt. Confirming receipt updates the same entry.

Use one monthly income amount and payday for everyone. Keep the existing onboarding flow. The amount can be exact or estimated. For example, a freelancer who estimates EGP 18,000 and receives EGP 16,500 can correct the current salary entry to EGP 16,500 and keep the EGP 18,000 estimate for next payday. This needs no account classification or migration.

- If a manual or assistant entry looks like another salary for that cycle, show the existing entry and offer to correct it or record a separate payment as additional income.
- When changing the receiving channel, offer to move the current salary and recalculate its split or schedule the change for next payday. Leave unrelated transactions where they are.
- Preview the next salary date before confirming a payday change. Apply the change prospectively, preserving completed periods without overlapping dates or duplicate pay.
- Block a current correction that would leave a channel short. Show the channel and exact amount, then offer to adjust the split or schedule the change for next payday. For example, EGP 4,500 already spent against a revised allocation of EGP 3,000 leaves a shortfall of EGP 1,500 if there are no other funds.

## Current-cycle reconciliation

Assign an identifiable, unassigned current-cycle salary to the receiving channel automatically. Leave unrelated unassigned income for the user to place. Recalculate the current split on salary alone when safe. If that would create a shortfall, retain the existing allocation and prompt the user to resolve it. Preserve completed cycles.

