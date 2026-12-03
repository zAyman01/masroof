ALTER TABLE "pending_drafts"
  ADD COLUMN "pending_actions" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN "deleted_entry_ids" JSONB NOT NULL DEFAULT '[]'::jsonb;
