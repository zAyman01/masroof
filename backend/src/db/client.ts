import { MemoryDb } from "./memory";
import { createPrismaDb } from "./prisma";
import type { Db } from "./types";

export type { Db } from "./types";

/** Cached on globalThis so the singleton survives tsx watch restarts in the same process. */
const cache = globalThis as typeof globalThis & { __masroofDb?: Db };

/**
 * `:memory:` always returns a fresh offline database (used by unit tests and evals).
 * With no argument, returns the process-wide PostgreSQL/Prisma database.
 */
export async function getDb(file?: string): Promise<Db> {
  if (file === ":memory:") return new MemoryDb();
  if (file !== undefined) throw new Error("Only ':memory:' is accepted for an explicit backend database");
  if (!cache.__masroofDb) {
    cache.__masroofDb = createPrismaDb();
    await migrate(cache.__masroofDb);
  }
  return cache.__masroofDb;
}

/**
 * Idempotently seeds the 16 stable categories. Schema changes are applied with
 * `pnpm db:migrate:deploy`, not implicitly here.
 */
export async function migrate(db: Db): Promise<void> {
  await db.seedCategories();
}

/** Closes the cached connection; used by scripts and graceful shutdown. */
export async function closeDb(): Promise<void> {
  if (!cache.__masroofDb) return;
  await cache.__masroofDb.close();
  delete cache.__masroofDb;
}
