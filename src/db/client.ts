import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate as runMigrations } from "drizzle-orm/better-sqlite3/migrator";
import { seedCategories } from "./categories";
import * as schema from "./schema";

export type Db = BetterSQLite3Database<typeof schema>;

const MEMORY = ":memory:";
let defaultDb: Db | undefined;

function defaultPath(): string {
  return process.env.DATABASE_PATH ?? "./data/masroof.db";
}

function open(file: string): Db {
  if (file !== MEMORY) fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("foreign_keys = ON");
  if (file !== MEMORY) sqlite.pragma("journal_mode = WAL");
  return drizzle(sqlite, { schema });
}

/**
 * Opens a database. With no argument it uses DATABASE_PATH (default ./data/masroof.db),
 * creating the parent directory, and returns a process-wide singleton.
 * An explicit path (including ':memory:') always opens a fresh, uncached connection.
 */
export function getDb(file?: string): Db {
  if (file !== undefined) return open(file);
  defaultDb ??= open(defaultPath());
  return defaultDb;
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
