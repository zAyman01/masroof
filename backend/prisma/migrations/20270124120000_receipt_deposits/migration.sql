-- A linked deposit retains its transaction identity, category and evidence.
-- Soft-deleted receipts still own their transaction until conversion.
ALTER TABLE "borrowed_money_receipts"
    ADD COLUMN "transaction_id" INTEGER REFERENCES "transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD COLUMN "converted_at" INTEGER,
    ADD CONSTRAINT "converted_receipt_inactive" CHECK (
        "converted_at" IS NULL OR ("transaction_id" IS NOT NULL AND "deleted_at" IS NOT NULL)
    );

CREATE UNIQUE INDEX "borrowed_receipts_deposit_uq"
    ON "borrowed_money_receipts"("transaction_id") WHERE "converted_at" IS NULL;
