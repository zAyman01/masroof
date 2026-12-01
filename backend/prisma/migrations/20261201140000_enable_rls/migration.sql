-- Supabase exposes every `public` table through PostgREST to the anon/authenticated roles.
-- The backend reaches these tables only as the owning `postgres` role (bypasses RLS) and enforces
-- per-user access itself, so RLS with no policies denies all direct client access.
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fixed_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transactions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "merchant_memory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "goals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "targets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "finding_state" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "finding_feedback" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "channel_links" ENABLE ROW LEVEL SECURITY;
