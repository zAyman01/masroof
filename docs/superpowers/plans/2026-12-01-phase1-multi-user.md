# Phase 1: Accounts and Multiple Users — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every backend request resolves to one verified user (Supabase Auth), so many users can use Masroof without seeing each other's data.

**Architecture:** Supabase issues JWTs; the Next.js `proxy.ts` and `backendFetch` attach them as `Authorization: Bearer`. The Hono backend verifies them against Supabase's JWKS (`jose`), maps `sub` to `users.auth_id`, and passes `userId` to every handler in place of today's `currentUserId(db)`. A new `channel_links` table is created for later phases.

**Tech Stack:** Hono 4, Prisma 7 (Postgres), `jose`, Vitest; Next.js 16 (`proxy.ts`), `@supabase/ssr`, `@supabase/supabase-js`.

**Spec:** `docs/superpowers/specs/2026-12-01-phase1-multi-user-design.md`

## Global Constraints

- Branch: `feat/phase1-multi-user`. Before every commit: `pnpm -r test` and `pnpm -r typecheck` both pass.
- Backend reads identity only from `Authorization: Bearer <token>`. Never from cookies.
- JWT checks: issuer `${SUPABASE_URL}/auth/v1`, audience `authenticated`, JWKS `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`, user id = `sub`.
- `/api/categories` and `/health` need no token. Every other `/api/*` route: no/invalid token → `401 { error: "unauthorized" }`.
- Valid token, no `users` row → routes that need a profile answer `409 { error: "no profile" }` (unchanged frontend behavior). `GET /api/profile` answers `{ profile: null }`.
- Existing rows are never attached to a login automatically. Migration is expand-only: nullable `users.auth_id`, new `channel_links`. No data rewritten.
- Signup is open, no allowlist, no rate limits (hackathon demo).
- Agent grounding unchanged: model writes no digits; nothing saved without the user's Confirm.
- CORS origin list from `FRONTEND_ORIGINS` (comma-separated). Default `http://localhost:3000`.
- Log lines never include tokens, emails or auth ids (keep the existing `e instanceof Error ? e.name : typeof e` style).

## Review Focus

1. **Double submit of setup** (two `POST /api/settings` at once for a new login) must leave exactly one `users` row. Test in Task 1 (`createUserForAuth` idempotent) and Task 4.
2. **Token signed by a different key, or `alg: none`** must be rejected, not just expired ones. Test in Task 2.
3. **Another user's numeric id in a URL** (`DELETE /api/entries/:id`, goals, findings keys) must look like "not found", not leak existence. Test in Task 6.
4. **Expired session in the browser**: `backendFetch` gets 401 → user lands on `/login`, not a crash page. Test in Task 7.
5. **Signed-in user with no profile** opening `/dashboard` directly still goes to `/setup` (409 path), not 401/500. Test in Task 4.

---

### Task 1: Schema, migration, Db identity methods

**Files:**
- Modify: `backend/prisma/schema.prisma` (model `User`, new enum `Channel`, new model `ChannelLink`)
- Create: `backend/prisma/migrations/20261201130000_auth_and_channel_links/migration.sql`
- Modify: `backend/src/db/types.ts` (`Db` interface), `backend/src/db/memory.ts`, `backend/src/db/prisma.ts`, `backend/src/db/repo.ts`
- Test: `backend/src/db/repo.test.ts`

**Interfaces:**
- Produces on `Db`: `userIdByAuthId(authId: string): Promise<number | null>`; `createUserForAuth(authId: string, u: NewUser): Promise<number>` (returns the existing id if that `authId` already has a user; never creates a second row).
- Produces in `repo.ts`: `userIdByAuthId(db, authId)`, `createUserForAuth(db, authId, u)` thin wrappers, same style as `createUser`.
- `firstUserId()` stays until Task 4 removes it.

- [ ] **Step 1: Write failing tests** in `repo.test.ts` (MemoryDb via `getDb(":memory:")`):

```ts
it("createUserForAuth creates once per authId", async () => {
  const a = await createUserForAuth(db, "auth-a", mona);
  const again = await createUserForAuth(db, "auth-a", { ...mona, name: "Other" });
  expect(again).toBe(a);
  expect(await countRows(db, "users")).toBe(1);
});
it("parallel createUserForAuth leaves one row", async () => {
  const ids = await Promise.all([createUserForAuth(db, "auth-a", mona), createUserForAuth(db, "auth-a", mona)]);
  expect(ids[0]).toBe(ids[1]);
  expect(await countRows(db, "users")).toBe(1);
});
it("userIdByAuthId maps only its own authId", async () => {
  const a = await createUserForAuth(db, "auth-a", mona);
  await createUser(db, mona); // legacy row, no authId
  expect(await userIdByAuthId(db, "auth-a")).toBe(a);
  expect(await userIdByAuthId(db, "auth-b")).toBeNull();
});
```

- [ ] **Step 2: Run** `pnpm --filter masroof-backend exec vitest run src/db/repo.test.ts` → FAIL (`createUserForAuth` not exported).

- [ ] **Step 3: Schema.** On `User` add `authId String? @unique @db.Uuid @map("auth_id")` and `channelLinks ChannelLink[]`. Add:

```prisma
enum Channel {
  telegram
  webpush
  expo
}

model ChannelLink {
  id        Int     @id @default(autoincrement())
  userId    Int     @map("user_id")
  channel   Channel
  address   String
  createdAt Int     @default(0) @map("created_at")
  user      User    @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([channel, address])
  @@index([userId])
  @@map("channel_links")
}
```

- [ ] **Step 4: Migration SQL.** Generate offline: `git show HEAD:backend/prisma/schema.prisma > <scratch>/old.prisma` then `pnpm --filter masroof-backend exec prisma migrate diff --from-schema <scratch>/old.prisma --to-schema prisma/schema.prisma --script`. Save output as the migration file. It must contain only: `CREATE TYPE "Channel"`, `ALTER TABLE "users" ADD COLUMN "auth_id" UUID`, unique index on `users(auth_id)`, `CREATE TABLE "channel_links"`, its unique and user_id indexes, and the FK with `ON DELETE CASCADE`. No `DROP`, no `ALTER ... TYPE` on existing columns.

- [ ] **Step 5: Implement** `userIdByAuthId` and `createUserForAuth` in `MemoryDb` (store `authId` on the user row; check-then-insert is safe because memory has no awaits between check and push) and `PrismaDb` (`user.upsert({ where: { authId }, create: { ...u, authId, createdAt: nowSec() }, update: {} })`; on Prisma `P2002` re-read with `findUnique({ where: { authId } })`). Add repo wrappers.

- [ ] **Step 6: Run** `pnpm --filter masroof-backend test` → PASS. `pnpm --filter masroof-backend typecheck` → clean.

- [ ] **Step 7: Commit** `feat(db): users.auth_id and channel_links with idempotent createUserForAuth`.

---

### Task 2: Token verifier

**Files:**
- Modify: `backend/package.json` (add `jose`)
- Create: `backend/src/auth/verify.ts`
- Test: `backend/src/auth/verify.test.ts`

**Interfaces:**
- Produces: `type VerifyToken = (token: string) => Promise<{ authId: string }>` (throws on any failure).
- Produces: `createVerifier(opts: { issuer: string; jwks: JWTVerifyGetKey }): VerifyToken`.
- Produces: `supabaseVerifier(env = process.env): VerifyToken` — `issuer = ${SUPABASE_URL}/auth/v1`, `jwks = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks.json"))`, created once. Throws `Error("SUPABASE_URL not set")` if missing.

- [ ] **Step 1: Failing tests.** Use `generateKeyPair("ES256")`, `exportJWK`, `createLocalJWKSet({ keys: [{ ...jwk, kid: "k1", alg: "ES256" }] })`, `new SignJWT(...)`. Cases, each `await expect(verify(token)).rejects.toThrow()` unless noted:
  - valid (`sub: "11111111-1111-1111-1111-111111111111"`, `aud: "authenticated"`, right issuer, exp +1h) → resolves `{ authId: sub }`
  - expired (exp −1m)
  - wrong issuer
  - wrong audience (`"anon"`)
  - signed by a second key pair not in the JWKS
  - unsigned `alg: "none"` token (build header/payload base64url by hand + `.`)
  - missing `sub`
- [ ] **Step 2: Run** `pnpm --filter masroof-backend exec vitest run src/auth/verify.test.ts` → FAIL.
- [ ] **Step 3: Implement** with `jwtVerify(token, jwks, { issuer, audience: "authenticated", algorithms: ["ES256", "RS256"] })`; require `typeof payload.sub === "string"`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(auth): Supabase JWT verifier`.

---

### Task 3: App factory, middleware, CORS

**Files:**
- Create: `backend/src/app.ts` (builds the Hono app; everything from `server.ts` except `serve`/signals)
- Create: `backend/src/auth/middleware.ts`
- Modify: `backend/src/server.ts` (imports `createApp`, starts listener)
- Modify: every `backend/src/routes/*/route.ts` to use `new Hono<AppEnv>()`
- Modify: `backend/.env.example` (add `FRONTEND_ORIGINS=http://localhost:3000`)
- Test: `backend/src/app.test.ts`

**Interfaces:**
- Produces: `type AppEnv = { Variables: { db: Db; authId: string; userId: number | null } }` (in `middleware.ts`).
- Produces: `createApp(opts?: { getDb?: () => Promise<Db>; verify?: VerifyToken; origins?: string[] }): Hono<AppEnv>`; defaults `getDb` from `db/client`, `supabaseVerifier()` (created lazily on first authed request so tests and `/health` don't need `SUPABASE_URL`), origins from `FRONTEND_ORIGINS` split on `,` and trimmed, default `["http://localhost:3000"]`.
- Middleware order on `/api/*`: `db` (sets `c.var.db`) → for every path except `/api/categories`: `requireAuth(verify)` (Bearer → `authId`, else 401) → `resolveUser` (`userId = await userIdByAuthId(db, authId)`).
- `/api/categories` route reads `c.var.db`.

- [ ] **Step 1: Failing tests** in `app.test.ts` with `createApp({ getDb: async () => db, verify: fake })`, where `fake = async (t) => { if (!t.startsWith("ok:")) throw new Error(); return { authId: t.slice(3) }; }` and `db` is a fresh MemoryDb with categories migrated:
  - `GET /api/dashboard` with no header → 401 `{ error: "unauthorized" }`
  - with `Authorization: Bearer bad` → 401
  - with `Authorization: Basic ok:x` → 401
  - `GET /api/categories` with no header → 200
  - `GET /health` → 200
  - `GET /api/profile` with `Bearer ok:new` → 200 `{ profile: null }` (needs Task 4 for full routing; in this task assert only that the request passed auth: status ≠ 401)
  - preflight `OPTIONS /api/dashboard` with `Origin: http://localhost:3000` → `access-control-allow-origin: http://localhost:3000`; with `Origin: https://evil.example` → header absent
- [ ] **Step 2: Run** → FAIL (`createApp` missing).
- [ ] **Step 3: Implement** `app.ts`, `middleware.ts`; `server.ts` becomes `serve({ fetch: createApp().fetch, port })` plus the existing `getDb()` warm-up and shutdown.
- [ ] **Step 4: Run** `pnpm --filter masroof-backend test` → PASS (old handler tests untouched still pass: handlers still use `currentUserId` until Task 4).
- [ ] **Step 5: Commit** `feat(auth): app factory with Bearer auth, user resolution, CORS allowlist`.

---

### Task 4: Handlers take `userId`; remove first-user lookup

**Files:**
- Modify handlers: `backend/src/routes/{agent,entries,entries/[id],findings,goals,parse,settings}/handler.ts`
- Modify routes: `backend/src/routes/*/route.ts` (pass `c.var.userId`, `c.var.authId`, and `getDb: () => c.var.db`)
- Modify inline routes: `dashboard`, `insights`, `ledger`, `profile` route files
- Delete: `backend/src/lib/session.ts`; remove `firstUserId` from `Db`, `MemoryDb`, `PrismaDb`
- Test: the six handler test files listed by `grep -rl "handle[A-Z]" backend/src --include=*.test.ts`, plus `backend/src/app.test.ts`

**Interfaces:**
- Consumes: `AppEnv` (Task 3), `createUserForAuth` (Task 1).
- Produces: every handler gets `userId: number | null` as the parameter right after `req` (or first, for handlers with no `req`), e.g. `handleGetGoals(userId, deps)`, `handlePostGoals(req, userId, deps)`, `handleDeleteEntry(rawId, userId, deps)`, `handlePatchEntry(req, rawId, userId, deps)`, `handleAgent(req, userId, deps)`, `handleParse(req, userId, deps)`, `handleFindings(req, userId, deps)`, `handleEntries(req, userId, deps)`, `handleGetSettings(userId, deps)`.
- Produces: `handlePostSettings(req, viewer: { authId: string; userId: number | null }, deps)`: `userId = viewer.userId ?? await createUserForAuth(db, viewer.authId, profile)`, then `updateUser` + fixed items as today.
- `userId === null` → same 409/404 responses today's `NoProfileError` branches return. `NoProfileError` is deleted with `session.ts`.

- [ ] **Step 1: Update existing handler tests first** to pass the id returned by `createUser(...)` / `loadLedger(...)` explicitly, and `null` where they test "no profile" (expect 409, or 404 for `GET /api/settings`). Add to `settings/handler.test.ts`:

```ts
it("first POST for a new login creates one user; second updates it", async () => {
  const viewer = { authId: "auth-a", userId: null };
  const r1 = await handlePostSettings(post(valid), viewer, deps());
  const { userId } = await r1.json();
  const r2 = await handlePostSettings(post({ ...valid, name: "Mona 2" }), { authId: "auth-a", userId }, deps());
  expect(r2.status).toBe(200);
  expect(await countRows(db, "users")).toBe(1);
  expect((await getUser(db, userId)).name).toBe("Mona 2");
});
it("two parallel first POSTs leave one user", async () => {
  const viewer = { authId: "auth-a", userId: null };
  await Promise.all([handlePostSettings(post(valid), viewer, deps()), handlePostSettings(post(valid), viewer, deps())]);
  expect(await countRows(db, "users")).toBe(1);
});
```

  Add to `app.test.ts`: signed-in user with no profile → `GET /api/dashboard` 409 `{ error: "no profile" }`, `GET /api/profile` 200 `{ profile: null }`.
- [ ] **Step 2: Run** `pnpm --filter masroof-backend test` → FAIL (signatures).
- [ ] **Step 3: Implement** the signature changes and route wiring; delete `session.ts` and `firstUserId`.
- [ ] **Step 4: Verify** `grep -rn "currentUserId\|firstUserId\|NoProfileError" backend/src backend/tests backend/scripts` → no matches (scripts/evals that used `currentUserId` pass the seeded user's id instead).
- [ ] **Step 5: Run** `pnpm -r test` and `pnpm -r typecheck` → PASS.
- [ ] **Step 6: Commit** `refactor(api): routes pass verified userId to handlers; drop first-user session`.

---

### Task 5: Seed onto a real login

**Files:**
- Modify: `backend/src/db/seed.ts`, `backend/src/db/seed-data.ts` (`loadLedger`)
- Test: `backend/src/db/seed-data.test.ts`

**Interfaces:**
- Produces: `loadLedger(db, ledger, authId?: string): Promise<number>` — with `authId`, the user row is created via `createUserForAuth`.
- `pnpm db:seed [authId]`: reads `process.argv[2]`; must match `/^[0-9a-f-]{36}$/i` or exit 1 with "authId must be a Supabase user UUID".

- [ ] **Step 1: Failing test:** `loadLedger(db, generateKarim(TODAY), "11111111-1111-1111-1111-111111111111")` → `userIdByAuthId(db, that uuid)` equals returned id.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `pnpm -r test` → PASS.
- [ ] **Step 5: Commit** `feat(seed): attach demo ledger to a Supabase user`.

---

### Task 6: Isolation test

**Files:**
- Create: `backend/tests/isolation.test.ts`

**Interfaces:**
- Consumes: `createApp` (Task 3), `createUserForAuth` (Task 1), `loadLedger(db, ledger, authId)` (Task 5), `generateKarim` (existing), `handleAgent` (Task 4), the fake-model pattern from `backend/src/routes/agent/handler.test.ts`.

- [ ] **Step 1: Write the test.** Setup: one MemoryDb with categories; user A = `loadLedger(db, generateKarim(TODAY), "auth-a")` (Karim's full demo ledger, so A has transactions, goals and findings); user B = `createUserForAuth(db, "auth-b", …)` plus 3 transactions with amounts not present in A's ledger and one goal. Requests through `app.request(path, { headers: { authorization: "Bearer ok:auth-b" } })` with the fake verifier from Task 3. Assertions:
  - `GET /api/ledger`, `/api/dashboard`: every returned transaction id ∈ B's ids; none of A's ids.
  - `GET /api/goals`: only B's goal.
  - `GET /api/insights`: none of A's finding keys. `POST /api/findings` acting on one of A's finding keys (accept/dismiss body per `findings/handler.ts`) leaves A's `finding_state` rows unchanged (read with `getFindingStates(db, aId)` before and after).
  - `DELETE /api/entries/<A's txn id>` → 404; `PATCH` same with `{ restore: true }` → 404; A's txn still listed for A (`Bearer ok:auth-a` `GET /api/ledger`).
  - `GET /api/settings` as B returns B's name and fixed items only.
  - Agent: `handleAgent(req, bId, { getDb: () => db, getClient: () => fakeModelCalling("month_summary"), now })` → every `evidenceIds` entry ∈ B's ids.
- [ ] **Step 2: Run** `pnpm --filter masroof-backend exec vitest run tests/isolation.test.ts` → PASS (if anything leaks, fix the handler/repo and add the case to that handler's own test).
- [ ] **Step 3: Commit** `test(api): two-user isolation across routes and agent`.

---

### Task 7: Frontend login, proxy, token forwarding

**Files:**
- Modify: `frontend/package.json` (add `@supabase/ssr`, `@supabase/supabase-js`)
- Create: `frontend/src/lib/supabase/server.ts`, `frontend/src/lib/supabase/client.ts`
- Create: `frontend/src/proxy.ts`
- Modify: `frontend/next.config.ts` (remove the `/api/:path*` rewrite; the proxy now does it)
- Modify: `frontend/src/lib/backend.ts`
- Create: `frontend/src/app/login/page.tsx`, `frontend/src/components/LoginForm.tsx`
- Modify: `frontend/src/components/NavBar.tsx` (sign-out button), `frontend/src/lib/i18n.ts` (keys in both `ar` and `en`)
- Modify: `frontend/.env.example` (`NEXT_PUBLIC_SUPABASE_URL=`, `NEXT_PUBLIC_SUPABASE_ANON_KEY=`)
- Test: `frontend/src/lib/backend.test.ts`

**Interfaces:**
- Produces: `createSupabaseServerClient(): Promise<SupabaseClient>` (uses `cookies()` from `next/headers`, standard `@supabase/ssr` getAll/setAll pattern); `createSupabaseBrowserClient(): SupabaseClient`.
- Produces: `backendFetch<T>(path, init?, getToken = defaultGetToken)` where `defaultGetToken(): Promise<string | null>` reads `(await createSupabaseServerClient()).auth.getSession()` access token. Adds `authorization: Bearer <token>` when present. On 401 → `redirect("/login")` (`next/navigation`). Other errors unchanged (`BackendError`).
- `proxy.ts`: `export async function proxy(request: NextRequest)`; `config.matcher` excludes `_next/static`, `_next/image`, `favicon.ico`, files with an extension.
  - Build a Supabase server client over request/response cookies; call `supabase.auth.getUser()` (refreshes the session).
  - Path starts with `/api/` → `NextResponse.rewrite(new URL(pathname + search, BACKEND_ORIGIN), { request: { headers } })` with `authorization: Bearer <session.access_token>` set when a session exists; copy refreshed cookies onto the response.
  - No user and path not `/login` → redirect `/login`. User on `/login` → redirect `/`.
- i18n keys (both langs): `loginTitle`, `emailLabel`, `sendCode`, `codeLabel`, `verifyCode`, `codeSent`, `loginError`, `signOut`.
- `LoginForm` (client): step 1 `signInWithOtp({ email, options: { shouldCreateUser: true } })` → step 2 six-digit input → `verifyOtp({ email, token, type: "email" })` → `router.replace("/")`. Errors show `loginError` via existing `FieldError`. Language: `ar` default, `dir` from `dirOf`.

- [ ] **Step 1: Failing tests** in `backend.test.ts` (mock `fetch` with `vi.stubGlobal`, mock `next/navigation` `redirect` to throw `"REDIRECT:/login"`):
  - token getter returns `"t1"` → request has header `authorization: Bearer t1`
  - getter returns `null` → no `authorization` header
  - backend answers 401 → `backendFetch` throws `"REDIRECT:/login"`
  - backend answers 409 → throws `BackendError` with `status` 409 (setup redirect path unchanged)
- [ ] **Step 2: Run** `pnpm --filter masroof-frontend exec vitest run src/lib/backend.test.ts` → FAIL.
- [ ] **Step 3: Implement** the files above.
- [ ] **Step 4: Run** `pnpm -r test`, `pnpm -r typecheck`, `pnpm --filter masroof-frontend build` → PASS.
- [ ] **Step 5: Manual check** (needs real Supabase keys in `frontend/.env.local` and `backend/.env`): `pnpm dev`; open `http://localhost:3000` → redirected to `/login`; sign in with an email code → `/setup`; save → `/dashboard`; backend log shows `GET /api/dashboard 200`; sign out → `/login`; `curl -i http://localhost:3001/api/dashboard` → 401. If no keys are available, record "manual check pending keys" in the commit body.
- [ ] **Step 6: Commit** `feat(web): Supabase email-code login, proxy token forwarding, sign out`.

---

### Task 8: Docs

**Files:**
- Modify: `README.md` (env vars `SUPABASE_URL`, `FRONTEND_ORIGINS`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`; run steps: `db:migrate:deploy`, sign in once, copy your user id from Supabase → `pnpm --filter masroof-backend db:seed <authId>`)
- Modify: `docs/ROADMAP-platform.md` Phase 1 → mark done items.

- [ ] **Step 1:** Update docs, including the spec's "To verify before shipping" items (JWKS signing keys on, email OTP template has `{{ .Token }}`, custom SMTP for the demo).
- [ ] **Step 2:** `pnpm -r test` and `pnpm -r typecheck` → PASS.
- [ ] **Step 3: Commit** `docs: Phase 1 auth setup and seed steps`.
