-- Moving a Fixed Cost into an installment plan.
--
-- `fixed_item_retirements` records one Fixed Cost that was moved: the cost's own facts (name,
-- category, expected amount), the day it was moved, the Pay Cycle it stopped reserving from, the
-- plan the move activated and the request key that makes a retried move safe.
--
-- The cost row itself is gone after the move, so this record is what keeps the history: a cycle
-- that closed before the move still reports the reserve it had, and a later cancellation of the
-- plan never brings the old cost back.
--
-- The rollout is safe before this migration is applied: the ordinary reads name the table they
-- need and fall back to "no cost was moved" when it is missing, and the path that writes asks the
-- catalog first. A cost is never moved until the table is here.

-- CreateTable
CREATE TABLE "fixed_item_retirements" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "fixed_item_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "category_id" INTEGER NOT NULL,
    "expected_amount" INTEGER NOT NULL,
    "retired_at" TEXT NOT NULL,
    "retired_from" TEXT NOT NULL,
    "plan_id" INTEGER NOT NULL,
    "request_id" TEXT NOT NULL,
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "fixed_item_retirements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fixed_item_retirements_user_idx" ON "fixed_item_retirements"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "fixed_item_retirements_request_uq" ON "fixed_item_retirements"("user_id", "request_id");

-- CreateIndex
CREATE UNIQUE INDEX "fixed_item_retirements_plan_id_key" ON "fixed_item_retirements"("plan_id");

-- AddForeignKey
ALTER TABLE "fixed_item_retirements" ADD CONSTRAINT "fixed_item_retirements_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fixed_item_retirements" ADD CONSTRAINT "fixed_item_retirements_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- There is deliberately no foreign key on plan_id: the record is the cost's history and it
-- outlives the plan it came from. A plan that is deleted later leaves the retirement behind, so
-- the cycles that closed before the move keep reporting the reserve they had.

-- Supabase exposes every public table through PostgREST; the backend reaches these as the
-- owning role and enforces per-user access itself, so RLS with no policies denies direct access.
ALTER TABLE "fixed_item_retirements" ENABLE ROW LEVEL SECURITY;
