CREATE TABLE "assistant_confirmations" (
  "user_id" INTEGER NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "key" TEXT NOT NULL,
  "digest" TEXT NOT NULL,
  CONSTRAINT "assistant_confirmations_pkey" PRIMARY KEY ("user_id", "key")
);
