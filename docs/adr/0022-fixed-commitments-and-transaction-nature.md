# 0022. Fixed Commitments Are Reserved Whatever Their Category's Nature

Status: accepted.

## Context

`fixedTotal` (`packages/domain/src/formulas.ts`) skipped fixed items whose category was seeded
`variable`, to avoid counting the same money twice: the item reserved from income, and the category's
spending was also subtracted as variable spending. That worked only while fixed items had to point at
fixed-nature categories. Once a commitment can sit in any expense category (ADR 0021), the skip
would make Safe-to-Spend ignore a real bill entirely.

The mirror problem: a payment in a reserved category is covered by the reserve, so counting it again
as variable spending double-subtracts it.

Finally, transaction nature is derived from the category at read time, so editing a category's nature
silently rewrote past cycles' reports.

## Decision

- Every fixed item is reserved, regardless of its category's nature.
- For a category with a fixed item, the fixed amount is `max(expected, paid)` where `paid` is every
  expense in that category, of any effective nature. Those payments are excluded from the variable
  sum, so the reserve and the payment never both subtract.
- Categories without a fixed item keep counting fixed-nature expenses as fixed actuals.
- When a category's nature changes, existing transactions of that category get their current
  effective nature pinned in `natureOverride` first, so past cycles keep the numbers they had; the
  new nature applies to records made from then on.

## Consequences

- A budgeted category reserves its full plan until the cycle ends, even after the bill is paid;
  spending above the reserve still reduces the available amount.
- The dashboard's fixed envelope can differ from before for profiles that put commitments in
  variable categories - it is now the correct, larger number.
- Nature is a property of a record at the time it was made, not a live projection of its category.
