-- Cancelling a plan and paying one off.
--
-- `installment_cancellations` records one period during which a plan was cancelled: when it
-- stopped reserving, when it started again, what was unpaid at the time (the dated snapshot) and
-- the reason the user gave. A plan can be cancelled more than once, so the periods are rows.
--
-- `installment_settlements` records one payoff: a single Ledger expense that settles every row
-- of one plan. `installment_settlement_allocations` says which rows it covers and what it pays
-- in each of them.
--
-- The rollout is safe before this migration is applied: the ordinary reads name the tables they
-- need and fall back to "no plan was cancelled" when the tables are missing, and the paths that
-- write ask the catalog first. A plan is never cancelled and never paid off until the tables are
-- here, so the schedule always reads the same way before and after the migration.

-- CreateTable
CREATE TABLE "installment_cancellations" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "plan_id" INTEGER NOT NULL,
    "started_at" TEXT NOT NULL,
    "ended_at" TEXT,
    "unpaid_amount" INTEGER NOT NULL,
    "reason" TEXT,
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "installment_cancellations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "installment_settlements" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "plan_id" INTEGER NOT NULL,
    "transaction_id" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "installment_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "installment_settlement_allocations" (
    "id" SERIAL NOT NULL,
    "settlement_id" INTEGER NOT NULL,
    "schedule_id" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,

    CONSTRAINT "installment_settlement_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "installment_cancellations_user_idx" ON "installment_cancellations"("user_id");

-- CreateIndex
CREATE INDEX "installment_cancellations_plan_idx" ON "installment_cancellations"("plan_id");

-- CreateIndex
CREATE INDEX "installment_settlements_user_idx" ON "installment_settlements"("user_id");

-- CreateIndex
CREATE INDEX "installment_settlements_plan_idx" ON "installment_settlements"("plan_id");

-- CreateIndex
CREATE UNIQUE INDEX "installment_settlements_transaction_id_key" ON "installment_settlements"("transaction_id");

-- CreateIndex
CREATE UNIQUE INDEX "installment_settlement_allocations_uq" ON "installment_settlement_allocations"("settlement_id", "schedule_id");

-- CreateIndex
CREATE INDEX "installment_settlement_allocations_schedule_idx" ON "installment_settlement_allocations"("schedule_id");

-- AddForeignKey
ALTER TABLE "installment_cancellations" ADD CONSTRAINT "installment_cancellations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_cancellations" ADD CONSTRAINT "installment_cancellations_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "installment_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_settlements" ADD CONSTRAINT "installment_settlements_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_settlements" ADD CONSTRAINT "installment_settlements_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "installment_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_settlements" ADD CONSTRAINT "installment_settlements_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_settlement_allocations" ADD CONSTRAINT "installment_settlement_allocations_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "installment_settlements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_settlement_allocations" ADD CONSTRAINT "installment_settlement_allocations_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "scheduled_installments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Supabase exposes every public table through PostgREST; the backend reaches these as the
-- owning role and enforces per-user access itself, so RLS with no policies denies direct access.
ALTER TABLE "installment_cancellations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "installment_settlements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "installment_settlement_allocations" ENABLE ROW LEVEL SECURITY;
