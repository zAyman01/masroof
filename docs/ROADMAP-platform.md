# Platform Roadmap: Multi-user, Telegram, Push, Stronger Agent

Status: decisions settled 2026-12-01 (see bottom). Builds on the backend split (PR #1).

## Where we are

- `backend/` is a standalone Hono API on Postgres (Prisma). Any client (web, Telegram, PWA, mobile) can call it.
- `packages/domain` (`@masroof/domain`) holds all money, cycle, formula and detector logic. Frontend and backend both import it, so there is one copy.
- The agent (`backend/src/ai/agent.ts`) is grounded: 9 read-only tools, at most 5 tool calls per question, and the model may not write digits itself (it writes `{{tN.path}}` placeholders that code fills in). Keep this. It is our main safety property.
- Gaps:
  - Single-user. `currentUserId` returns the first user in the table. No auth.
  - `cors({ origin: "*" })` and no auth on any route.
  - Two AI SDK styles: `@google/genai` for chat, LangChain only for the parser's JSON output. `openrouter.ts` is not wired to anything.
  - No memory across conversations, no proactive messages, no scheduled jobs, no notification channels.
  - Prisma implementation (`backend/src/db/prisma.ts`) is not covered by tests. All tests use `MemoryDb`.

## Phases

Each phase is shippable on its own. Do them in order: every later phase depends on phase 1.

### Phase 1: Identity and multi-user (blocker for everything else)

- [x] Add auth with Supabase Auth (decided). Email one-time code at `/login`.
- [x] Replace `currentUserId(db)` with a Hono middleware that reads the verified user from the request and puts `userId` on the context. Routes stop calling `currentUserId`.
- [x] Add a `ChannelLink` table: `userId`, `channel` (`telegram` | `webpush` | `expo`), `address` (Telegram `chat_id`, push subscription JSON, or Expo token), `createdAt`, unique on `(channel, address)`.
- [x] Restrict CORS to the frontend origin(s) (`FRONTEND_ORIGINS`).
- [ ] Run the repo test suite against Postgres too (a test database or Supabase branch), not only `MemoryDb`. Deferred.
- [ ] Manual sign-in check with real Supabase keys, and the dashboard settings in README "Auth settings".

Done when: two accounts can use the app at once and never see each other's data, with a test proving it. Proven by `backend/tests/isolation.test.ts`.

### Phase 2: One agent entry point for every channel

- Pull the body of `routes/agent/handler.ts` into `services/assistant.ts`: `ask(userId, channel, message) -> { text, evidenceIds, drafts }`. Web chat, Telegram and later mobile all call this.
- Store conversations server-side (`Conversation`, `Message` tables) instead of the client sending history, so Telegram and web share one thread per user.
- Drafts get a server-side id and a `confirm` endpoint. Web shows the confirm card; Telegram shows inline keyboard buttons (Confirm / Edit / Cancel) that call the same endpoint. The rule stays: nothing is saved without the user pressing Confirm.

### Phase 3: Telegram bot

- `POST /telegram/webhook` route on the backend. Check the `X-Telegram-Bot-Api-Secret-Token` header against our secret on every request.
- Linking: the user taps "Connect Telegram" in the web app and gets a one-time code or deep link `t.me/<bot>?start=<code>`. The bot stores the `chat_id` in `ChannelLink`. Unlinked chats get only a "link your account" reply.
- Text messages go to `assistant.ask`. Voice notes: download the file and send it to the existing Whisper/parse path.
- Use a small library (grammY works well with Hono and webhooks) or plain `fetch` to the Bot API.

### Phase 4: Scheduler and notifications

- Jobs: daily safe-to-spend nudge, payday check-in, and "new finding" alerts after detectors run.
- Run them with `pg-boss` (decided) in the backend process. The job logic lives in `backend/src/jobs/`.
- `services/notify.ts`: `notify(userId, message)` sends to every linked channel of the user.
  - Telegram: `sendMessage` to the linked `chat_id`.
  - PWA: Web Push with VAPID keys (`web-push` package). On iOS, Web Push works only when the PWA is installed to the home screen (iOS 16.4+).
  - Native mobile (later): Expo push tokens.
- Store sent notifications to dedupe ("don't alert the same finding twice") and to respect quiet hours and user opt-outs.

### Phase 5: PWA

- [x] Web app manifest, icons, installable standalone shell, offline page, "Install app" prompt (frontend redesign branch).
- [x] Shell-only service worker: caches the app shell, never `/api` or signed-in pages.
- [ ] Service worker `push` handler.
- Settings page: notification opt-in per channel, quiet hours.
- A native app (Expo/React Native) is optional after this. It reuses the same API and `@masroof/domain`.

### Phase 6: Stronger agent

- Model layer (decided: keep LangChain, see Decisions):
  - Keep `AgentModel` as the seam and keep LangChain: the parser uses LangChain `ChatGoogle` structured output, chat keeps `@google/genai` for Gemini thought signatures. OpenRouter (`backend/src/ai/openrouter.ts`, already LangChain `ChatOpenAI`) can back a second `AgentModel` if needed.
  - Moving chat onto LangChain too is allowed later, once Gemini thought signatures survive tool turns through `@langchain/google`; prove it with the agent eval suite first.
- Memory: per-user facts the user confirmed ("rent is paid on the 3rd"), stored in a table and loaded into the system prompt.
- Proactive: phase 4 jobs call the agent to explain new findings in the user's language, using the same grounding and placeholders.
- Write actions through drafts: edit/delete records, create goals, accept targets. All go through the confirm step, never direct writes.
- Grow the eval suite (`backend/tests/eval`) with each new tool before shipping it.

## Decisions (settled 2026-12-01)

1. **Auth: Supabase Auth.** Same Supabase project as the database. Sign-in by email one-time code. The backend verifies Supabase JWTs against the project's JWKS and only ever reads `Authorization: Bearer`. The Next.js `proxy.ts` and `backendFetch` attach the token for web requests. Phase 1 design: `docs/superpowers/specs/2026-12-01-phase1-multi-user-design.md`.
2. **Agent model layer: keep LangChain.** LangChain stays (`langchain`, `@langchain/core`, `@langchain/google`, `@langchain/openai`). Current split stays: parser on LangChain `ChatGoogle` structured output, chat on `@google/genai` behind our `AgentModel` interface. New providers (for example OpenRouter) come in through LangChain models wrapped as `AgentModel`. Moving chat to LangChain waits until thought signatures are proven to survive.
3. **Hosting: Render (backend + frontend) + `pg-boss` (scheduled jobs in our Supabase Postgres).** This replaces the original Railway (backend) + Vercel (frontend) split — see [ADR 0015](adr/0015-migrate-hosting-to-render.md). Start on free tiers. Limits to watch:
   - A free Supabase project pauses after about a week without activity, which also stops `pg-boss` jobs.
   - Render free web services share one 750-instance-hour budget per workspace per month, spin down after 15 idle minutes, have no pre-deploy command (migrations run from a developer machine), and may be suspended if they generate unusually high outbound traffic.
4. **Clients: PWA first.** Native app (Expo) only if PWA push proves insufficient. `channel_links` accepts an `expo` channel from day one, so adding it later needs no data migration.
