import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate as runMigrations } from "drizzle-orm/better-sqlite3/migrator";
import { seedCategories } from "./categories";
import * as schema from "./schema";

export type Db = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

const MEMORY = ":memory:";

/** Cached on globalThis so the singleton survives Next dev hot reloads. */
const cache = globalThis as typeof globalThis & { __masroofDb?: Db };

/** DATABASE_PATH, or ./data/masroof.db. */
export function databasePath(): string {
  return process.env.DATABASE_PATH ?? "./data/masroof.db";
}

function open(file: string): Db {
  if (file !== MEMORY) fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("foreign_keys = ON");
  // The seed script and the dev server may hold the file at the same time.
  sqlite.pragma("busy_timeout = 5000");
  if (file !== MEMORY) sqlite.pragma("journal_mode = WAL");
  return drizzle(sqlite, { schema });
}

/**
 * Opens a database. With no argument it uses DATABASE_PATH (default ./data/masroof.db),
 * creating the parent directory, migrating it (idempotent, so a fresh install works before
 * `pnpm db:seed`), and returns a process-wide singleton.
 * An explicit path (including ':memory:') always opens a fresh, uncached, unmigrated connection.
 */
export function getDb(file?: string): Db {
  if (file !== undefined) return open(file);
  if (!cache.__masroofDb) {
    const db = open(databasePath());
    migrate(db);
    cache.__masroofDb = db;
  }
  return cache.__masroofDb;
}

/**
 * Applies the drizzle-kit generated migrations, then seeds categories (idempotent).
 * The folder is resolved from process.cwd() (the project root under Vitest, tsx and
 * `next dev/start`), not import.meta.url, which bundlers rewrite.
 */
export function migrate(db: Db, migrationsFolder: string = path.resolve(process.cwd(), "drizzle")): void {
  runMigrations(db, { migrationsFolder });
  seedCategories(db);
}
