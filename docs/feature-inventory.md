# Feature inventory and assistant parity audit

Audit for parent spec #57: manual, app assistant, and Telegram workflows across Masroof features.

## Parity status

| Feature | Manual | App assistant | Telegram | Notes |
|---|---:|---:|---:|---|
| Entries: create/edit/delete/undo | yes | yes | yes | Shared reviewed actions and channel ledger. |
| Channels and income split | yes | yes | yes | Preview rechecks effects before save. |
| Goals: create/edit/delete | yes | yes | yes | Goal edits preserve savings channel state. |
| Fixed commitments: create/update/delete | yes | yes | yes | Shared fixed-item business operations. |
| Budget targets: create/delete | yes | yes | yes | All four target kinds covered. |
| Pattern Coach findings | yes | yes | yes | Dismiss, snooze, not helpful, accept. |
| Installments | yes | yes | yes | Pay, settle, cancel, restore, link expense. |
| Gameya | yes | yes | yes | Create, payout, completion. |
| Debts (Daftar) | yes | yes | yes | Create and repay with previews. |
| Personal memory | yes | yes | yes | Shared memory store, separate conversations. |
| Insights | yes | yes | yes | Live snapshot and coach payload. |
| Profile and language | yes | yes | yes | Language changes persist across entry points. |

## Missing or intentionally limited operations

- Account deletion, password changes, and Telegram linking remain in Settings by design (ADR 0026).
- Assistant goal editing does not change a goal's savings channel; manual editing remains the source for that field.
- Budget targets are created or deleted, not edited in place; both manual and assistant flows use delete plus create.
- Receipt photos are evidence only and are never parsed or sent to models.

## Regression results

- Backend: `pnpm --filter masroof-backend test` passed (1208 tests), `tsc --noEmit` passed, lint 0 errors.
- Frontend: `pnpm --filter masroof-frontend test` passed (411 tests), `typecheck` passed, lint 0 errors.
- Parity, isolation, revoked-access, stale-record, idempotent retry, and declined-change scenarios are covered by channel parity tests.

## Oversized production files

Files above 300 lines were reviewed for separate responsibilities. Cohesive exceptions and follow-up splits:

- `backend/src/ai/tools.ts` (981 lines): tool registry; plan tools were extracted to `backend/src/ai/plan-tools.ts`. Further domain grouping is a follow-up.
- `backend/src/ai/plan-tools.ts` (566 lines): cohesive plan proposal tools; could split by goal/fixed/target/finding if it grows.
- `backend/src/services/installments.ts` (2292 lines): large domain service; split by plan lifecycle, payments, and settlement is a follow-up.
- `backend/src/services/debts.ts` (925 lines): cohesive debt operations; split repayment/schedule helpers is a follow-up.
- `backend/src/services/channel-ledger.ts` (1086 lines): shared ledger invariants; split by transaction and channel operations is a follow-up.
- `backend/src/db/memory.ts` (1841 lines) and `backend/src/db/prisma.ts` (2496 lines): database adapters; split by entity is a follow-up.
- `frontend/src/store/api.ts` (848 lines): RTK Query endpoints; split by feature is a follow-up.
- `frontend/src/components/ask/AskView.tsx` (637 lines): screen composition; split conversation and composer sections is a follow-up.

## ADR compliance

- ADR 0009: shared assistant actions and Telegram confirmation path.
- ADR 0026: personal memory, live account data, Settings-owned account operations, shared business functions, and oversized-file review.
PY