import { config as loadEnv } from "dotenv";

// backend/.env first, then the repo-root .env (dotenv never overrides values already set).
loadEnv();
loadEnv({ path: "../.env" });
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx src/db/seed.ts",
  },
  // Migrations need a direct (non-pooled) connection; runtime uses DATABASE_URL.
  datasource: {
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "",
  },
});
