ALTER TABLE "users"
  ADD COLUMN "income_receiving_channel_id" INTEGER;

ALTER TABLE "users"
  ADD CONSTRAINT "users_income_receiving_channel_id_fkey"
  FOREIGN KEY ("income_receiving_channel_id")
  REFERENCES "spending_channels"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "users_income_receiving_channel_idx"
  ON "users"("income_receiving_channel_id");
