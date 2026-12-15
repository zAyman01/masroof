-- Income Split becomes a derived, per-cycle allocation snapshot; goals claim a Savings channel's money.
ALTER TABLE "users"
  ADD COLUMN "last_spending_channel_id" INTEGER,
  ADD COLUMN "legacy_goals_converted_at" INTEGER;

ALTER TABLE "users"
  ADD CONSTRAINT "users_last_spending_channel_id_fkey"
  FOREIGN KEY ("last_spending_channel_id")
  REFERENCES "spending_channels"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "users_last_spending_channel_idx"
  ON "users"("last_spending_channel_id");

ALTER TABLE "goals"
  ADD COLUMN "savings_channel_id" INTEGER,
  ADD COLUMN "savings_converted_at" INTEGER;

ALTER TABLE "goals"
  ADD CONSTRAINT "goals_savings_channel_id_fkey"
  FOREIGN KEY ("savings_channel_id")
  REFERENCES "spending_channels"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "goals_savings_channel_idx"
  ON "goals"("savings_channel_id");

CREATE TABLE "channel_allocations" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "pay_cycle_start" TEXT NOT NULL,
    "source_channel_id" INTEGER NOT NULL,
    "channel_id" INTEGER NOT NULL,
    "mode" "RecurringSplitMode" NOT NULL,
    "requested_amount" INTEGER NOT NULL,
    "applied_amount" INTEGER NOT NULL,
    "created_at" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "channel_allocations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "channel_allocations_amounts_nonnegative" CHECK ("requested_amount" >= 0 AND "applied_amount" >= 0),
    CONSTRAINT "channel_allocations_distinct_channels" CHECK ("source_channel_id" <> "channel_id")
);

CREATE TABLE "channel_opening_entries" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "channel_id" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "created_at" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "channel_opening_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "channel_opening_entries_amount_positive" CHECK ("amount" > 0)
);

CREATE UNIQUE INDEX "channel_allocations_user_cycle_channel_uq"
  ON "channel_allocations"("user_id", "pay_cycle_start", "channel_id");
CREATE INDEX "channel_allocations_user_cycle_idx"
  ON "channel_allocations"("user_id", "pay_cycle_start");
CREATE INDEX "channel_allocations_channel_idx"
  ON "channel_allocations"("channel_id");
CREATE INDEX "channel_opening_entries_user_idx"
  ON "channel_opening_entries"("user_id");
CREATE INDEX "channel_opening_entries_channel_idx"
  ON "channel_opening_entries"("channel_id");

ALTER TABLE "channel_allocations"
  ADD CONSTRAINT "channel_allocations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "channel_allocations"
  ADD CONSTRAINT "channel_allocations_source_channel_id_fkey" FOREIGN KEY ("source_channel_id") REFERENCES "spending_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "channel_allocations"
  ADD CONSTRAINT "channel_allocations_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "spending_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "channel_opening_entries"
  ADD CONSTRAINT "channel_opening_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "channel_opening_entries"
  ADD CONSTRAINT "channel_opening_entries_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "spending_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "channel_allocations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "channel_opening_entries" ENABLE ROW LEVEL SECURITY;
