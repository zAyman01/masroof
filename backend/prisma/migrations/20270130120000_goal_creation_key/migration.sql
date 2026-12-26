ALTER TABLE "goals" ADD COLUMN "creation_key" TEXT;
CREATE UNIQUE INDEX "goals_user_id_creation_key_key" ON "goals"("user_id", "creation_key");
