CREATE TYPE "RecurringSplitMode" AS ENUM ('percentage', 'flat_amount');

ALTER TABLE "transactions"
  ADD COLUMN "spending_channel_id" INTEGER,
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE "spending_channels" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "kind_name" TEXT NOT NULL,
    "normalized_kind_name" TEXT NOT NULL,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "created_at" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "spending_channels_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "spending_channels_kind_name_nonempty" CHECK (length(trim("kind_name")) > 0)
);

CREATE TABLE "channel_transfers" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "from_channel_id" INTEGER NOT NULL,
    "to_channel_id" INTEGER NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "batch_id" TEXT NOT NULL,
    "recurring_key" TEXT,
    "deleted_at" INTEGER,
    "created_at" INTEGER NOT NULL DEFAULT 0,
    "revision" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "channel_transfers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "channel_transfers_amount_positive" CHECK ("amount" > 0),
    CONSTRAINT "channel_transfers_distinct_channels" CHECK ("from_channel_id" <> "to_channel_id")
);

CREATE TABLE "recurring_channel_splits" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "source_channel_id" INTEGER NOT NULL,
    "mode" "RecurringSplitMode" NOT NULL,
    "created_at" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "recurring_channel_splits_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "recurring_channel_split_destinations" (
    "id" SERIAL NOT NULL,
    "split_id" INTEGER NOT NULL,
    "channel_id" INTEGER NOT NULL,
    "share_basis_points" INTEGER,
    "flat_amount" INTEGER,
    CONSTRAINT "recurring_channel_split_destinations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "recurring_split_share_positive" CHECK ("share_basis_points" IS NULL OR ("share_basis_points" > 0 AND "share_basis_points" <= 10000)),
    CONSTRAINT "recurring_split_flat_amount_positive" CHECK ("flat_amount" IS NULL OR "flat_amount" > 0)
);

CREATE UNIQUE INDEX "spending_channels_user_kind_uq" ON "spending_channels"("user_id", "normalized_kind_name");
CREATE INDEX "spending_channels_user_idx" ON "spending_channels"("user_id");
CREATE INDEX "transactions_spending_channel_idx" ON "transactions"("spending_channel_id");
CREATE UNIQUE INDEX "channel_transfers_user_batch_uq" ON "channel_transfers"("user_id", "batch_id");
CREATE UNIQUE INDEX "channel_transfers_recurring_key_uq" ON "channel_transfers"("recurring_key");
CREATE INDEX "channel_transfers_user_date_idx" ON "channel_transfers"("user_id", "date");
CREATE INDEX "channel_transfers_from_idx" ON "channel_transfers"("from_channel_id");
CREATE INDEX "channel_transfers_to_idx" ON "channel_transfers"("to_channel_id");
CREATE UNIQUE INDEX "recurring_splits_user_source_uq" ON "recurring_channel_splits"("user_id", "source_channel_id");
CREATE INDEX "recurring_splits_user_idx" ON "recurring_channel_splits"("user_id");
CREATE UNIQUE INDEX "recurring_split_destinations_split_channel_uq" ON "recurring_channel_split_destinations"("split_id", "channel_id");

ALTER TABLE "transactions" ADD CONSTRAINT "transactions_spending_channel_id_fkey" FOREIGN KEY ("spending_channel_id") REFERENCES "spending_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "spending_channels" ADD CONSTRAINT "spending_channels_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "channel_transfers" ADD CONSTRAINT "channel_transfers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "channel_transfers" ADD CONSTRAINT "channel_transfers_from_channel_id_fkey" FOREIGN KEY ("from_channel_id") REFERENCES "spending_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "channel_transfers" ADD CONSTRAINT "channel_transfers_to_channel_id_fkey" FOREIGN KEY ("to_channel_id") REFERENCES "spending_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "recurring_channel_splits" ADD CONSTRAINT "recurring_channel_splits_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "recurring_channel_splits" ADD CONSTRAINT "recurring_channel_splits_source_channel_id_fkey" FOREIGN KEY ("source_channel_id") REFERENCES "spending_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "recurring_channel_split_destinations" ADD CONSTRAINT "recurring_channel_split_destinations_split_id_fkey" FOREIGN KEY ("split_id") REFERENCES "recurring_channel_splits"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "recurring_channel_split_destinations" ADD CONSTRAINT "recurring_channel_split_destinations_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "spending_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "spending_channels" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "channel_transfers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "recurring_channel_splits" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "recurring_channel_split_destinations" ENABLE ROW LEVEL SECURITY;
