/**
 * `pnpm db:seed`: migrates the configured PostgreSQL database, seeds the stable categories,
 * and loads Karim's demo ledger relative to today's date in Cairo.
 * Apply schema changes first with `pnpm db:migrate:deploy`.
 */
import { getDb, migrate } from "./client";
import { countRows } from "./repo";
import { generateKarim, loadLedger } from "./seed-data";

function cairoToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
}

async function main(): Promise<void> {
  const db = await getDb();
  try {
    await migrate(db);
    const today = cairoToday();
    const ledger = generateKarim(today);
    const userId = await loadLedger(db, ledger);

    console.log(`Seeded for ${today} (user ${userId}, pay day ${ledger.user.payDay})`);
    console.table({
      users: await countRows(db, "users"),
      categories: await countRows(db, "categories"),
      fixedItems: await countRows(db, "fixedItems"),
      goals: await countRows(db, "goals"),
      transactions: await countRows(db, "transactions"),
    });
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
