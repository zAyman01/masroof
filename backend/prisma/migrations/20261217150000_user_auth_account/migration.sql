-- The profile now points at our own AuthAccount instead of a Supabase Auth user.
-- Existing rows keep a null link; the cutover migration wipes legacy ledger data.
DROP INDEX IF EXISTS "users_auth_id_key";

ALTER TABLE "users" DROP COLUMN "auth_id";

ALTER TABLE "users" ADD COLUMN "auth_account_id" UUID;

CREATE UNIQUE INDEX "users_auth_account_id_key" ON "users"("auth_account_id");
