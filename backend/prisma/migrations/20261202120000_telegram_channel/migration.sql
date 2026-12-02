CREATE TABLE "conversations" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "created_at" INTEGER NOT NULL DEFAULT 0,
    "updated_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "conversation_messages" (
    "id" SERIAL NOT NULL,
    "conversation_id" INTEGER NOT NULL,
    "role" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "conversation_messages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "telegram_link_tokens" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" INTEGER NOT NULL,
    "used_at" INTEGER,
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "telegram_link_tokens_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pending_drafts" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "channel" "Channel" NOT NULL,
    "address" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "source" "TxnSource" NOT NULL,
    "original_drafts" JSONB NOT NULL,
    "edited_drafts" JSONB NOT NULL,
    "evidence_ids" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "saved_ids" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL,
    "expires_at" INTEGER NOT NULL,
    "editing_draft_index" INTEGER,
    "editing_field" TEXT,
    "created_at" INTEGER NOT NULL DEFAULT 0,
    "updated_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "pending_drafts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "telegram_media_groups" (
    "key" TEXT NOT NULL,
    "created_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "telegram_media_groups_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "telegram_updates" (
    "update_id" INTEGER NOT NULL,
    "processed_at" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "telegram_updates_pkey" PRIMARY KEY ("update_id")
);

CREATE UNIQUE INDEX "conversations_user_id_key" ON "conversations"("user_id");
CREATE INDEX "conversation_messages_conversation_idx" ON "conversation_messages"("conversation_id", "id");
CREATE UNIQUE INDEX "telegram_link_tokens_token_hash_key" ON "telegram_link_tokens"("token_hash");
CREATE INDEX "telegram_link_tokens_expires_idx" ON "telegram_link_tokens"("expires_at");
CREATE UNIQUE INDEX "pending_drafts_batch_id_key" ON "pending_drafts"("batch_id");
CREATE UNIQUE INDEX "pending_drafts_user_channel_address_uq" ON "pending_drafts"("user_id", "channel", "address");
CREATE INDEX "pending_drafts_expires_idx" ON "pending_drafts"("expires_at");

ALTER TABLE "conversations" ADD CONSTRAINT "conversations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "conversation_messages" ADD CONSTRAINT "conversation_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "telegram_link_tokens" ADD CONSTRAINT "telegram_link_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pending_drafts" ADD CONSTRAINT "pending_drafts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "conversations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "conversation_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "telegram_link_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pending_drafts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "telegram_media_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "telegram_updates" ENABLE ROW LEVEL SECURITY;
