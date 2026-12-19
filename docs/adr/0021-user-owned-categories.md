# 0021. Categories Owned by a Profile, Not Only the Seeded List

Status: accepted.

## Context

Categories were a single global list of sixteen seeded rows (`backend/src/db/categories.ts`), and every
profile shared it. Users need their own: a fixed bill that is not rent or internet ("the gym"), a
ledger expense that is not "أخرى". A free-text label on the record was the cheaper option, but the
label has to behave like a category everywhere - it appears in the ledger, the category filter, the
dashboard chart, insights and targets, and the assistant suggests it. A text label has no identity:
a typo is a second category, there is no rename, and a target cannot point at it. The trade-off was
real: per-user category rows touch every category lookup and the AI key set, while a label only
touches display code.

## Decision

- `Category.userId` is nullable: seeded rows keep `null` and stay shared; a profile's rows point at it.
- A **Custom Category** is private to one profile, has one name used in both languages (never
  translated), and is unique per profile, kind and folded name. Creating an existing name reuses the
  row; a matching archived row is restored instead of duplicated.
- Categories are **archived, never deleted**: history, filters and old records keep the name, and
  restore is possible. `Category.archived` hides a row from creation pickers and the AI prompt.
- Category lookup is cached per database *and owner* (`getCategories(db, userId)`), so one profile's
  list can never be served to another.
- Fixed items accept **any expense category**. A commitment is fixed because it is a `FixedItem`,
  not because its category was seeded with `nature = fixed` (see ADR 0022).
- The parse prompt and assistant tools accept the profile's active custom keys; runtime validation
  checks every AI-chosen key against that profile's list.

## Consequences

- The seeded list is immutable through the API; only the owner can rename, re-nature or archive a row.
- `key` stays globally unique and opaque for custom rows (`custom_<random>`), so existing consumers
  that treat a key as an identifier keep working and a rename never changes it.
- Archived categories still appear in the ledger filter (history) but not in pickers.
