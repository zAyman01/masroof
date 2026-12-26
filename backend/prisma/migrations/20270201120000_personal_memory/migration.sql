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

ALTER TABLE "personal_memories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "personal_memory_sources" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE "personal_memories", "personal_memory_sources" FROM PUBLIC;
DO $$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE "personal_memories", "personal_memory_sources" FROM %I', client_role);
    END IF;
  END LOOP;
END $$;
