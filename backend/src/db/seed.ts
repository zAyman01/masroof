/**
 * `pnpm db:seed`: migrates the configured PostgreSQL database, seeds the stable categories,
 * and loads Karim's demo ledger relative to today's date in Cairo.
 * Apply schema changes first with `pnpm db:migrate:deploy`.
 * `pnpm db:seed <authId>` attaches the demo ledger to that Supabase user (copy the id from
 * Supabase Auth after signing in once).
 */
import { getDb, migrate } from "./client";
import { countRows } from "./repo";
import { generateKarim, loadLedger } from "./seed-data";
import { generateHistoricalTxns, loadHistoricalTxns } from "./seed-history";

function cairoToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
}

const UUID_RE = /^[0-9a-f-]{36}$/i;

async function main(): Promise<void> {
  const authId = process.argv[2];
  if (authId !== undefined && !UUID_RE.test(authId)) {
    console.error("authId must be a Supabase user UUID");
    process.exit(1);
  }
  const db = await getDb();
  try {
    await migrate(db);
    const today = cairoToday();
    const ledger = generateKarim(today);
    const userId = await loadLedger(db, ledger, authId);
    const earliestDate = ledger.txns[0]?.date ?? today;
    const startYear = Number(today.slice(0, 4)) - 4;
    await loadHistoricalTxns(db, userId, generateHistoricalTxns({ startYear, beforeDate: earliestDate, payDay: ledger.user.payDay }));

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
