/**
 * `pnpm db:seed`: wipes the database at DATABASE_PATH, migrates it, and loads Karim's demo ledger
 * relative to today's date in Cairo. Refuses to run against ':memory:'.
 */
import fs from "node:fs";
import { count } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { databasePath, getDb, migrate } from "./client";
import { categories, fixedItems, goals, transactions, users } from "./schema";
import { generateKarim, loadLedger } from "./seed-data";

function cairoToday(): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
}

function main(): void {
  const file = databasePath();
  if (file.trim() === ":memory:") {
    console.error("db:seed: DATABASE_PATH is ':memory:'; set it to a file path.");
    process.exit(1);
  }
  for (const f of [file, `${file}-wal`, `${file}-shm`]) fs.rmSync(f, { force: true });

  const db = getDb(file);
  try {
    migrate(db);
    const today = cairoToday();
    const ledger = generateKarim(today);
    const userId = loadLedger(db, ledger);

    const rows = (table: SQLiteTable) => db.select({ n: count() }).from(table).get()?.n ?? 0;
    console.log(`Seeded ${file} for ${today} (user ${userId}, pay day ${ledger.user.payDay})`);
    console.table({
      users: rows(users),
      categories: rows(categories),
      fixed_items: rows(fixedItems),
      goals: rows(goals),
      transactions: rows(transactions),
    });
  } finally {
    db.$client.close();
  }
}

main();
