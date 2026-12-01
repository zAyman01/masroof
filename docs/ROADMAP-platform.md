# Platform Roadmap: Multi-user, Telegram, Push, Stronger Agent

Status: proposal, 2026-12-01. Builds on the backend split (PR #1).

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

- Add auth. Options: Supabase Auth (we already use Supabase Postgres) or our own JWT. Decide as a team.
- Replace `currentUserId(db)` with a Hono middleware that reads the verified user from the request and puts `userId` on the context. Routes stop calling `currentUserId`.
- Add a `ChannelLink` table: `userId`, `channel` (`telegram` | `webpush` | `expo`), `address` (Telegram `chat_id`, push subscription JSON, or Expo token), `createdAt`, unique on `(channel, address)`.
- Restrict CORS to the frontend origin(s).
- Run the repo test suite against Postgres too (a test database or Supabase branch), not only `MemoryDb`.

Done when: two accounts can use the app at once and never see each other's data, with a test proving it.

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
- Run them from a Postgres-backed queue (pg-boss) or the hosting platform's cron calling a protected endpoint. Either way the job logic lives in `backend/src/jobs/`.
- `services/notify.ts`: `notify(userId, message)` sends to every linked channel of the user.
  - Telegram: `sendMessage` to the linked `chat_id`.
  - PWA: Web Push with VAPID keys (`web-push` package). On iOS, Web Push works only when the PWA is installed to the home screen (iOS 16.4+).
  - Native mobile (later): Expo push tokens.
- Store sent notifications to dedupe ("don't alert the same finding twice") and to respect quiet hours and user opt-outs.

### Phase 5: PWA

- Web app manifest, service worker with a `push` handler and offline shell, "Install app" prompt.
- Settings page: notification opt-in per channel, quiet hours.
- A native app (Expo/React Native) is optional after this. It reuses the same API and `@masroof/domain`.

### Phase 6: Stronger agent

- Settle on one model layer (team decision):
  - Option A, recommended: keep our own `AgentModel` interface (`backend/src/ai/gemini.ts`), drop LangChain. Add OpenRouter as a second `AgentModel` implementation only if we need a fallback model.
  - Option B: move both parser and chat fully onto LangChain. It must still keep Gemini's thought signatures across tool turns, which is why chat bypasses LangChain today.
- Memory: per-user facts the user confirmed ("rent is paid on the 3rd"), stored in a table and loaded into the system prompt.
- Proactive: phase 4 jobs call the agent to explain new findings in the user's language, using the same grounding and placeholders.
- Write actions through drafts: edit/delete records, create goals, accept targets. All go through the confirm step, never direct writes.
- Grow the eval suite (`backend/tests/eval`) with each new tool before shipping it.

## Open decisions

1. Auth provider (Supabase Auth or own JWT).
2. Agent model layer (Option A or B above).
3. Hosting for the backend and where scheduled jobs run.
4. PWA only, or PWA plus a native app.
