-- Existing mixed conversations are retained without automatic replay.
ALTER TABLE "conversations" DROP CONSTRAINT IF EXISTS "conversations_user_id_key";
DROP INDEX IF EXISTS "conversations_user_id_key";
ALTER TABLE "conversations" ADD COLUMN "channel" TEXT NOT NULL DEFAULT 'legacy',
  ADD COLUMN "address" TEXT;
CREATE INDEX "conversations_scope_idx" ON "conversations"("user_id", "channel", "address", "id");
