-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Language" AS ENUM ('ar', 'en');

-- CreateEnum
CREATE TYPE "CategoryKind" AS ENUM ('expense', 'income');

-- CreateEnum
CREATE TYPE "Nature" AS ENUM ('fixed', 'variable');

-- CreateEnum
CREATE TYPE "TxnType" AS ENUM ('income', 'expense');

-- CreateEnum
CREATE TYPE "TxnSource" AS ENUM ('voice', 'text', 'form', 'salary', 'seed');

-- CreateEnum
CREATE TYPE "TargetKind" AS ENUM ('weekly_allowance', 'category_cap', 'goal_boost', 'bill_review');

-- CreateEnum
CREATE TYPE "FindingStatus" AS ENUM ('accepted', 'dismissed', 'snoozed');

-- CreateTable
CREATE TABLE "users" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "language" "Language" NOT NULL,
    "salary" INTEGER NOT NULL,
    "pay_day" INTEGER NOT NULL,
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "name_ar" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "kind" "CategoryKind" NOT NULL,
    "nature" "Nature" NOT NULL,
    "essential" BOOLEAN NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fixed_items" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "category_id" INTEGER NOT NULL,
    "expected_amount" INTEGER NOT NULL,

    CONSTRAINT "fixed_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transactions" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "type" "TxnType" NOT NULL,
    "category_id" INTEGER NOT NULL,
    "merchant_norm" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "nature_override" "Nature",
    "source" "TxnSource" NOT NULL,
    "batch_id" TEXT NOT NULL,
    "batch_index" INTEGER NOT NULL DEFAULT 0,
    "evidence_path" TEXT,
    "deleted_at" INTEGER,
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "merchant_memory" (
    "user_id" INTEGER NOT NULL,
    "merchant_norm" TEXT NOT NULL,
    "category_id" INTEGER NOT NULL,

    CONSTRAINT "merchant_memory_pkey" PRIMARY KEY ("user_id","merchant_norm")
);

-- CreateTable
CREATE TABLE "goals" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "target" INTEGER NOT NULL,
    "saved" INTEGER NOT NULL DEFAULT 0,
    "deadline" TEXT,
    "monthly_contribution" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "targets" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "finding_key" TEXT NOT NULL,
    "kind" "TargetKind" NOT NULL,
    "category_id" INTEGER,
    "amount" INTEGER,
    "from_cycle" TEXT NOT NULL,
    "created_on" TEXT,

    CONSTRAINT "targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finding_state" (
    "user_id" INTEGER NOT NULL,
    "finding_key" TEXT NOT NULL,
    "status" "FindingStatus" NOT NULL,
    "until_cycle" TEXT,

    CONSTRAINT "finding_state_pkey" PRIMARY KEY ("user_id","finding_key")
);

-- CreateTable
CREATE TABLE "finding_feedback" (
    "user_id" INTEGER NOT NULL,
    "finding_type" TEXT NOT NULL,
    "not_helpful_count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "finding_feedback_pkey" PRIMARY KEY ("user_id","finding_type")
);

-- CreateIndex
CREATE UNIQUE INDEX "categories_key_key" ON "categories"("key");

-- CreateIndex
CREATE INDEX "fixed_items_user_idx" ON "fixed_items"("user_id");

-- CreateIndex
CREATE INDEX "transactions_user_date_idx" ON "transactions"("user_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_user_id_batch_id_batch_index_key" ON "transactions"("user_id", "batch_id", "batch_index");

-- CreateIndex
CREATE INDEX "goals_user_idx" ON "goals"("user_id");

-- CreateIndex
CREATE INDEX "targets_user_idx" ON "targets"("user_id");

-- AddForeignKey
ALTER TABLE "fixed_items" ADD CONSTRAINT "fixed_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fixed_items" ADD CONSTRAINT "fixed_items_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merchant_memory" ADD CONSTRAINT "merchant_memory_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merchant_memory" ADD CONSTRAINT "merchant_memory_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goals" ADD CONSTRAINT "goals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "targets" ADD CONSTRAINT "targets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "targets" ADD CONSTRAINT "targets_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finding_state" ADD CONSTRAINT "finding_state_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finding_feedback" ADD CONSTRAINT "finding_feedback_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

