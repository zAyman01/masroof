-- The agreed schedule of a personal debt: the same debt moves between flexible and scheduled
-- repayment.
--
-- `personal_debt_schedules` records one agreement: the debt it belongs to and the day it was
-- agreed. A debt keeps its earlier agreements as history: when every date of one is waived the
-- debt is flexible again, and a new agreement may be made for what is left. The activation date
-- keeps the history straight: a Pay Cycle that closed before an agreement reserved nothing from
-- it, and it never will.
--
-- `personal_debt_schedule_rows` records the dated dues of one agreement. A due the lender waived
-- keeps its row and its day of the waiver: it stops reserving from that day on, and the money it
-- covered goes back to flexible repayment. The debt itself and its repayments are never touched
-- by a waiver.
--
-- The rollout is safe before this migration is applied: the ordinary reads name the tables they
-- need and fall back to "no debt was ever scheduled" when the tables are missing, and the paths
-- that write ask the catalog first. No schedule is ever created and no date is ever waived until
-- the tables are here.

-- CreateTable
CREATE TABLE "personal_debt_schedules" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "debt_id" INTEGER NOT NULL,
    "activated_on" TEXT NOT NULL,
    "baseline_link_id" INTEGER NOT NULL DEFAULT 0,
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "personal_debt_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "personal_debt_schedule_rows" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "schedule_id" INTEGER NOT NULL,
    "sequence" INTEGER NOT NULL,
    "due_date" TEXT NOT NULL,
    "planned_amount" INTEGER NOT NULL,
    "waived_on" TEXT,
    "waived_at_link_id" INTEGER,
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "personal_debt_schedule_rows_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "personal_debt_schedules_user_idx" ON "personal_debt_schedules"("user_id");

-- CreateIndex
CREATE INDEX "personal_debt_schedules_debt_idx" ON "personal_debt_schedules"("debt_id", "activated_on");

-- CreateIndex
CREATE UNIQUE INDEX "personal_debt_schedule_rows_schedule_sequence_uq" ON "personal_debt_schedule_rows"("schedule_id", "sequence");

-- CreateIndex
CREATE INDEX "personal_debt_schedule_rows_schedule_due_idx" ON "personal_debt_schedule_rows"("schedule_id", "due_date");

-- AddForeignKey
ALTER TABLE "personal_debt_schedules" ADD CONSTRAINT "personal_debt_schedules_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "personal_debt_schedules" ADD CONSTRAINT "personal_debt_schedules_debt_id_fkey" FOREIGN KEY ("debt_id") REFERENCES "personal_debts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "personal_debt_schedule_rows" ADD CONSTRAINT "personal_debt_schedule_rows_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "personal_debt_schedule_rows" ADD CONSTRAINT "personal_debt_schedule_rows_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "personal_debt_schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Supabase exposes every public table through PostgREST; the backend reaches these as the
-- owning role and enforces per-user access itself, so RLS with no policies denies direct access.
ALTER TABLE "personal_debt_schedules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "personal_debt_schedule_rows" ENABLE ROW LEVEL SECURITY;
