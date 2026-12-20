-- Installment plans: a finite purchase or loan schedule, its dated rows, and the explicit
-- link between a Ledger expense and a row.

-- CreateEnum
CREATE TYPE "InstallmentFrequency" AS ENUM ('monthly');

-- CreateTable
CREATE TABLE "installment_plans" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "category_id" INTEGER NOT NULL,
    "monthly_amount" INTEGER NOT NULL,
    "frequency" "InstallmentFrequency" NOT NULL DEFAULT 'monthly',
    "anchor_day" INTEGER NOT NULL,
    "next_due_date" TEXT NOT NULL,
    "provider" TEXT,
    "purchase_date" TEXT,
    "cash_price" INTEGER,
    "financed_amount" INTEGER,
    "down_payment_amount" INTEGER,
    "down_payment_date" TEXT,
    "prior_count" INTEGER,
    "prior_amount" INTEGER,
    "prior_last_paid_date" TEXT,
    "notes" TEXT,
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "installment_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scheduled_installments" (
    "id" SERIAL NOT NULL,
    "plan_id" INTEGER NOT NULL,
    "sequence" INTEGER NOT NULL,
    "due_date" TEXT NOT NULL,
    "planned_amount" INTEGER NOT NULL,
    "voided_at" INTEGER,

    CONSTRAINT "scheduled_installments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "installment_payments" (
    "id" SERIAL NOT NULL,
    "schedule_id" INTEGER NOT NULL,
    "transaction_id" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "installment_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "installment_plans_user_idx" ON "installment_plans"("user_id");

-- CreateIndex
CREATE INDEX "installment_plans_category_idx" ON "installment_plans"("category_id");

-- CreateIndex
CREATE UNIQUE INDEX "scheduled_installments_plan_sequence_uq" ON "scheduled_installments"("plan_id", "sequence");

-- CreateIndex
CREATE INDEX "scheduled_installments_plan_due_idx" ON "scheduled_installments"("plan_id", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "installment_payments_transaction_id_key" ON "installment_payments"("transaction_id");

-- CreateIndex
CREATE INDEX "installment_payments_schedule_idx" ON "installment_payments"("schedule_id");

-- AddForeignKey
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_installments" ADD CONSTRAINT "scheduled_installments_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "installment_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_payments" ADD CONSTRAINT "installment_payments_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "scheduled_installments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_payments" ADD CONSTRAINT "installment_payments_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Supabase exposes every public table through PostgREST; the backend reaches these as the
-- owning role and enforces per-user access itself, so RLS with no policies denies direct access.
ALTER TABLE "installment_plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "scheduled_installments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "installment_payments" ENABLE ROW LEVEL SECURITY;
