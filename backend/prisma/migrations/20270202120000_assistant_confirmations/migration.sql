CREATE TABLE "assistant_confirmations" (
  "user_id" INTEGER NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "key" TEXT NOT NULL,
  "digest" TEXT NOT NULL,
  CONSTRAINT "assistant_confirmations_pkey" PRIMARY KEY ("user_id", "key")
);

ALTER TABLE "assistant_confirmations" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE "assistant_confirmations" FROM PUBLIC;
DO $$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE "assistant_confirmations" FROM %I', client_role);
    END IF;
  END LOOP;
END $$;
