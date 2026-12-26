ALTER TABLE "users" ADD COLUMN "personal_memory_enabled" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "personal_memories" (
  "id" UUID NOT NULL,
  "user_id" INTEGER NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "text" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "created_at" INTEGER NOT NULL,
  "updated_at" INTEGER NOT NULL,
  CONSTRAINT "personal_memories_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "personal_memories_user_idx" ON "personal_memories"("user_id");

CREATE TABLE "personal_memory_sources" (
  "memory_id" UUID NOT NULL REFERENCES "personal_memories"("id") ON DELETE CASCADE,
  "conversation_id" INTEGER NOT NULL REFERENCES "conversations"("id") ON DELETE CASCADE,
  CONSTRAINT "personal_memory_sources_pkey" PRIMARY KEY ("memory_id", "conversation_id")
);
CREATE INDEX "personal_memory_sources_conversation_idx" ON "personal_memory_sources"("conversation_id");
