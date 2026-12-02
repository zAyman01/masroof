import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Load backend/.env for Prisma CLI commands (migrations, push, studio).
if (existsSync(".env")) process.loadEnvFile(".env");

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
