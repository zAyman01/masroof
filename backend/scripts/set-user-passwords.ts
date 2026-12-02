/**
 * Sets a uniform password on all existing Supabase Auth users via the Admin REST API.
 * Run from `backend/`: `pnpm exec tsx --env-file-if-exists=.env scripts/set-user-passwords.ts`
 */
const DEFAULT_PASSWORD = process.env.DEFAULT_USER_PASSWORD ?? "123456789";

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

async function main() {
  const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in the environment.");
  }

  let page = 1;
  let updated = 0;

  while (true) {
    const data = await adminFetch<ListUsersResponse>(supabaseUrl, serviceKey, `/users?page=${page}&per_page=100`);
    const users = data.users ?? [];
    if (users.length === 0) break;

    for (const user of users) {
      await adminFetch(supabaseUrl, serviceKey, `/users/${user.id}`, {
        method: "PUT",
        body: JSON.stringify({ password: DEFAULT_PASSWORD }),
      });
      updated += 1;
    }

    if (!data.nextPage || users.length < 100) break;
    page = data.nextPage;
  }

  console.log(`Updated password for ${updated} Supabase Auth user(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
