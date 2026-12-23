-- Flexible personal debts: money owed to a person, with no agreed dates.
--
-- `personal_debts` records one debt: the person it is owed to, the amount that was owed to begin
-- with and the user's own note. There is no due date, no payment count and no reserve: an
-- undated debt never holds money back, and a promise or a note is never a payment.
--
-- `personal_debt_repayments` records one repayment: the Ledger expense that reduced what the debt
-- owed. The expense keeps its own date, amount, category and channel, and the channel is never
-- charged a second time for an expense the user linked.
--
-- The rollout is safe before this migration is applied: the ordinary reads name the tables they
-- need and fall back to "no debt was ever created" when the tables are missing, and the paths
-- that write ask the catalog first. A debt is never created and no repayment is ever recorded
-- until the tables are here.

-- CreateTable
CREATE TABLE "personal_debts" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "original_amount" INTEGER NOT NULL,
    "notes" TEXT,
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "personal_debts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "personal_debt_repayments" (
    "id" SERIAL NOT NULL,
    "debt_id" INTEGER NOT NULL,
    "transaction_id" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "origin" TEXT NOT NULL DEFAULT 'payment',
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "personal_debt_repayments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "personal_debts_user_idx" ON "personal_debts"("user_id");

-- CreateIndex
CREATE INDEX "personal_debt_repayments_debt_idx" ON "personal_debt_repayments"("debt_id");

-- CreateIndex
CREATE UNIQUE INDEX "personal_debt_repayments_transaction_id_key" ON "personal_debt_repayments"("transaction_id");

-- AddForeignKey
ALTER TABLE "personal_debts" ADD CONSTRAINT "personal_debts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "personal_debt_repayments" ADD CONSTRAINT "personal_debt_repayments_debt_id_fkey" FOREIGN KEY ("debt_id") REFERENCES "personal_debts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "personal_debt_repayments" ADD CONSTRAINT "personal_debt_repayments_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Supabase exposes every public table through PostgREST; the backend reaches these as the
-- owning role and enforces per-user access itself, so RLS with no policies denies direct access.
ALTER TABLE "personal_debts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "personal_debt_repayments" ENABLE ROW LEVEL SECURITY;
