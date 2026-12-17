-- Sign-in identities move in-house: an AuthAccount (email + password) is separate from the
-- User profile. Sessions and emailed tokens are stored hashed; no credential material is kept
-- in plaintext.
CREATE TYPE "AuthTokenPurpose" AS ENUM ('verify_email', 'reset_password');

CREATE TABLE "auth_accounts" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "email_verified_at" INTEGER,
    "created_at" INTEGER NOT NULL DEFAULT 0,
    "updated_at" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "auth_accounts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "auth_sessions" (
    "id" UUID NOT NULL,
    "auth_account_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "refresh_token_hash" TEXT NOT NULL,
    "user_agent" TEXT,
    "ip" TEXT,
    "created_at" INTEGER NOT NULL DEFAULT 0,
    "last_used_at" INTEGER NOT NULL,
    "expires_at" INTEGER NOT NULL,
    "absolute_expires_at" INTEGER NOT NULL,
    "revoked_at" INTEGER,
    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "auth_tokens" (
    "id" UUID NOT NULL,
    "auth_account_id" UUID NOT NULL,
    "purpose" "AuthTokenPurpose" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" INTEGER NOT NULL,
    "used_at" INTEGER,
    "created_at" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "auth_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "auth_accounts_email_key" ON "auth_accounts"("email");
CREATE UNIQUE INDEX "auth_sessions_refresh_token_hash_key" ON "auth_sessions"("refresh_token_hash");
CREATE INDEX "auth_sessions_account_idx" ON "auth_sessions"("auth_account_id");
CREATE INDEX "auth_sessions_family_idx" ON "auth_sessions"("family_id");
CREATE INDEX "auth_sessions_expires_idx" ON "auth_sessions"("expires_at");
CREATE UNIQUE INDEX "auth_tokens_token_hash_key" ON "auth_tokens"("token_hash");
CREATE INDEX "auth_tokens_account_purpose_idx" ON "auth_tokens"("auth_account_id", "purpose");
CREATE INDEX "auth_tokens_expires_idx" ON "auth_tokens"("expires_at");

ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_auth_account_id_fkey"
  FOREIGN KEY ("auth_account_id") REFERENCES "auth_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_auth_account_id_fkey"
  FOREIGN KEY ("auth_account_id") REFERENCES "auth_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The API reaches these tables only as the owning postgres role (bypasses RLS), the same
-- convention every other table follows: RLS with no policies denies all direct client access.
ALTER TABLE "auth_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "auth_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "auth_tokens" ENABLE ROW LEVEL SECURITY;
