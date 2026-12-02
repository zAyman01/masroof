-- CreateTable
CREATE TABLE "transaction_evidence" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "transaction_id" INTEGER,
    "storage_path" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "transaction_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_counters" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "expires_at" INTEGER NOT NULL,

    CONSTRAINT "usage_counters_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "transaction_evidence_txn_idx" ON "transaction_evidence"("transaction_id");

-- CreateIndex
CREATE INDEX "transaction_evidence_user_idx" ON "transaction_evidence"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_evidence_uq" ON "transaction_evidence"("transaction_id", "storage_path");

-- CreateIndex
CREATE INDEX "usage_counters_expires_idx" ON "usage_counters"("expires_at");

-- AddForeignKey
ALTER TABLE "transaction_evidence" ADD CONSTRAINT "transaction_evidence_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_evidence" ADD CONSTRAINT "transaction_evidence_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- DropColumn
ALTER TABLE "transactions" DROP COLUMN "evidence_path";

-- RLS: the backend reaches these tables only as the owning `postgres` role (bypasses RLS);
-- no policies denies all direct client access, as in the previous migration.
ALTER TABLE "transaction_evidence" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "usage_counters" ENABLE ROW LEVEL SECURITY;
