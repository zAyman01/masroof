/**
 * `pnpm db:seed`: migrates the configured PostgreSQL database, seeds the stable categories,
 * and loads Karim's demo ledger relative to today's date in Cairo.
 * Apply schema changes first with `pnpm db:migrate:deploy`.
 * `pnpm db:seed <authAccountId>` attaches the demo ledger to that account (copy the id from
 * `auth_accounts` after signing up once).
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
  const authAccountId = process.argv[2];
  if (authAccountId !== undefined && !UUID_RE.test(authAccountId)) {
    console.error("authAccountId must be an AuthAccount UUID");
    process.exit(1);
  }
  const db = await getDb();
  try {
    await migrate(db);
    const today = cairoToday();
    const ledger = generateKarim(today);
    const userId = await loadLedger(db, ledger, authAccountId);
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
