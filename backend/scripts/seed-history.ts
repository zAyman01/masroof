/**
 * `pnpm db:seed-history`: idempotently fills multi-year historical demo transactions (2022-2026,
 * strictly before each user's earliest existing record) for all users (or a single userId).
 * Usage:
 *   pnpm db:seed-history              # seeds all users
 *   pnpm db:seed-history 3            # seeds userId 3 only
 */
import { getDb, migrate } from "../src/db/client";
import { generateHistoricalTxns, loadHistoricalTxns } from "../src/db/seed-history";

async function main(): Promise<void> {
  const onlyUserId = process.argv[2] ? Number(process.argv[2]) : null;
  if (process.argv[2] && (!Number.isInteger(onlyUserId) || onlyUserId! <= 0)) {
    console.error("Optional userId must be a positive integer");
    process.exit(1);
  }

  const db = await getDb();
  try {
    await migrate(db);
    const users = await db.client.user.findMany({
      where: onlyUserId ? { id: onlyUserId } : undefined,
      select: { id: true, name: true, payDay: true },
    });

    for (const u of users) {
      const earliest = await db.client.transaction.findFirst({
        where: { userId: u.id, deletedAt: null },
        orderBy: { date: "asc" },
        select: { date: true },
      });
      const beforeDate = earliest?.date ?? "2026-05-20";
      const txns = generateHistoricalTxns({ startYear: 2022, beforeDate, payDay: u.payDay });
      const total = await loadHistoricalTxns(db, u.id, txns);
      console.log(`User ${u.id} (${u.name}): loaded ${total} historical records before ${beforeDate}`);
    }
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
