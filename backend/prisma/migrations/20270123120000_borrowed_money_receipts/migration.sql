-- The optional Borrowed-Money Receipt of a personal debt: the money the user actually received.
--
-- `borrowed_money_receipts` records one receipt for one debt: the actual amount, the actual date,
-- the Spending Channel it arrived in and the user's optional note. It is a distinct channel
-- inflow, never an income or an expense row: it raises the channel's recorded money once in the
-- Pay Cycle of its date, and it never changes the debt's original amount or its repayment history.
--
-- A debt has at most one live receipt, kept by the partial unique index below: a soft-deleted
-- receipt keeps its row, frees the debt for another receipt, and can be restored only while the
-- debt has no other live one. The request key makes a retried Confirm safe: the same request
-- returns the first receipt.
--
-- The rollout is safe before this migration is applied: the ordinary reads name the table they
-- need and fall back to "no receipt was ever recorded" when it is missing, and the paths that
-- write ask the catalog first. No receipt is ever recorded until the table is here.

-- CreateTable
CREATE TABLE "borrowed_money_receipts" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "debt_id" INTEGER NOT NULL,
    "channel_id" INTEGER,
    "amount" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "note" TEXT,
    "request_id" TEXT NOT NULL,
    "deleted_at" INTEGER,
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "borrowed_money_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "borrowed_receipts_user_idx" ON "borrowed_money_receipts"("user_id");

-- CreateIndex
CREATE INDEX "borrowed_receipts_debt_idx" ON "borrowed_money_receipts"("debt_id");

-- CreateIndex
CREATE INDEX "borrowed_receipts_channel_idx" ON "borrowed_money_receipts"("channel_id");

-- CreateIndex
CREATE UNIQUE INDEX "borrowed_receipts_request_uq" ON "borrowed_money_receipts"("user_id", "request_id");

-- CreateIndex
-- One live receipt per debt; a soft-deleted one no longer counts, so it can be restored or replaced.
CREATE UNIQUE INDEX "borrowed_receipts_live_debt_uq" ON "borrowed_money_receipts"("debt_id") WHERE "deleted_at" IS NULL;

-- AddForeignKey
ALTER TABLE "borrowed_money_receipts" ADD CONSTRAINT "borrowed_money_receipts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "borrowed_money_receipts" ADD CONSTRAINT "borrowed_money_receipts_debt_id_fkey" FOREIGN KEY ("debt_id") REFERENCES "personal_debts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "borrowed_money_receipts" ADD CONSTRAINT "borrowed_money_receipts_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "spending_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Supabase exposes every public table through PostgREST; the backend reaches these as the
-- owning role and enforces per-user access itself, so RLS with no policies denies direct access.
ALTER TABLE "borrowed_money_receipts" ENABLE ROW LEVEL SECURITY;
