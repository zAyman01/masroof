-- Protect existing deployments as well as fresh databases. The owning migration
-- role retains access because RLS is enabled without FORCE ROW LEVEL SECURITY.
ALTER TABLE "personal_memories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "personal_memory_sources" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "assistant_confirmations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "_prisma_migrations" ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE "personal_memories", "personal_memory_sources",
  "assistant_confirmations", "_prisma_migrations" FROM PUBLIC;
DO $$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE "personal_memories", "personal_memory_sources", "assistant_confirmations", "_prisma_migrations" FROM %I', client_role);
    END IF;
  END LOOP;
END $$;
