/**
 * Provisions the shared Demo Account (`demo@masroof.app` by default) in Supabase Auth and seeds
 * Karim's full 2022-2026 ledger into PostgreSQL.
 *
 * Run from `backend/`: `pnpm db:seed-demo` (pass `--reset` to wipe & re-seed only this demo profile).
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { getDb, migrate } from "../src/db/client";
import { listTxns, userIdByAuthId } from "../src/db/repo";
import { generateKarim, loadLedger } from "../src/db/seed-data";
import { generateHistoricalTxns, loadHistoricalTxns } from "../src/db/seed-history";
import { todayCairo } from "../src/lib/today";

const DEMO_EMAIL = (process.env.DEMO_USER_EMAIL ?? "demo@masroof.app").trim();
const DEMO_PASSWORD = process.env.DEMO_USER_PASSWORD ?? "123456789";
const START_YEAR = 2022;

interface AdminUser {
  id: string;
  email?: string;
}

interface ListUsersResponse {
  users: AdminUser[];
  nextPage?: number | null;
}

async function adminFetch<T>(baseUrl: string, serviceKey: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${baseUrl}/auth/v1/admin${path}`, {
    ...init,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Supabase Admin API ${res.status} on ${path}: ${body}`);
  }
  return (await res.json()) as T;
}

async function ensureDemoAuthUser(supabaseUrl: string, serviceKey: string): Promise<string> {
  let page = 1;
  while (true) {
    const data = await adminFetch<ListUsersResponse>(supabaseUrl, serviceKey, `/users?page=${page}&per_page=100`);
    const users = data.users ?? [];
    const found = users.find((u) => u.email?.toLowerCase() === DEMO_EMAIL.toLowerCase());
    if (found) {
      await adminFetch(supabaseUrl, serviceKey, `/users/${found.id}`, {
        method: "PUT",
        body: JSON.stringify({ password: DEMO_PASSWORD, email_confirm: true }),
      });
      return found.id;
    }
    if (!data.nextPage || users.length < 100) break;
    page = data.nextPage;
  }

  const created = await adminFetch<{ id?: string; user?: { id?: string } }>(supabaseUrl, serviceKey, "/users", {
    method: "POST",
    body: JSON.stringify({ email: DEMO_EMAIL, password: DEMO_PASSWORD, email_confirm: true }),
  });
  const id = created.id ?? created.user?.id;
  if (!id) throw new Error("Supabase Admin API created demo user without an id");
  return id;
}

async function deleteDemoProfileOnly(authId: string): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    await prisma.user.deleteMany({ where: { authId } });
  } finally {
    await prisma.$disconnect();
  }
}

async function main(): Promise<void> {
  const reset = process.argv.includes("--reset");
  const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in the environment.");
  }

  const authId = await ensureDemoAuthUser(supabaseUrl, serviceKey);
  const db = await getDb();
  try {
    await migrate(db);
    const today = todayCairo();
    const ledger = generateKarim(today);
    const earliestDate = ledger.txns[0]?.date ?? today;

    let userId = await userIdByAuthId(db, authId);
    if (userId !== null && reset) {
      await deleteDemoProfileOnly(authId);
      userId = null;
    }

    if (userId === null) {
      userId = await loadLedger(db, ledger, authId);
    } else {
      console.log(`Demo profile already exists (userId=${userId}); ensuring ${START_YEAR}-${today.slice(0, 4)} history...`);
    }

    const historical = generateHistoricalTxns({
      startYear: START_YEAR,
      beforeDate: earliestDate,
      payDay: ledger.user.payDay,
    });
    await loadHistoricalTxns(db, userId, historical);

    const allTxns = await listTxns(db, userId, `${START_YEAR}-01-01`, "9999-12-31");
    const firstDate = allTxns[0]?.date ?? "none";
    const lastDate = allTxns.at(-1)?.date ?? "none";
    console.log(
      `Demo account ready: email=${DEMO_EMAIL} authId=${authId} userId=${userId} txns=${allTxns.length} range=${firstDate}..${lastDate}`,
    );
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
