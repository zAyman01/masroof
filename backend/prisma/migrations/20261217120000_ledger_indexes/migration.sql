-- The ledger is read a page at a time now, and the recent-transaction lookup that every parse
-- call makes filters on created_at. Without this index that lookup is a sequential scan of the
-- user's whole history.
CREATE INDEX "transactions_user_created_at_idx"
  ON "transactions"("user_id", "created_at");

-- The ledger page query filters on the soft-delete marker inside the user/date range.
CREATE INDEX "transactions_user_date_deleted_idx"
  ON "transactions"("user_id", "date", "deleted_at");
