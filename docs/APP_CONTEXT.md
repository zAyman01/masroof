# Masroof App Context

Masroof is a personal expense and pay-cycle budgeting assistant. It helps one authenticated user log spending and income, review drafts before saving, track fixed commitments, goals, and pay-cycle budgets, and ask questions about their own money.

## Product Principles

- **Confirm before save**: AI can parse or draft entries, but nothing is saved until the user presses Confirm.
- **User data only**: the assistant answers from the signed-in user's own records, categories, goals, targets, and findings.
- **Evidence is not AI input**: receipt photos are visual proof only. They are never OCR'd, never parsed, and never sent to any model.
- **Fixed copy for blocked input**: prompt injection or clearly off-topic requests are blocked with fixed refusal copy and do not reach the answer model.

## Core User Flows

### Ask / Log

- The Ask screen is one thread for questions and logging.
- Text questions go to `/api/agent`.
- Voice input is recorded in the browser. Recorded voice is always transcribed with Groq Whisper; transcripts are routed through the agent (or `/api/parse` when parsing directly). A short "yes/ok" while a confirm card is open confirms it instead.
- Voice transcription endpoints: `/api/parse` (transcribe + parse) and `/api/transcribe` (Whisper-only, returns `{ text }`). `WHISPER_API_KEY` is required.
- Manual entry builds a draft locally and can attach up to 3 optional receipt photos directly in the manual sheet; those photos are local to that draft.
- Any parsed draft renders a confirm card. Save happens only through Confirm.

### Confirm

- The confirm card is editable before save.
- A short "yes/ok" confirmation (text, Web Speech transcript, or audio transcript with a pending confirm card) confirms the open card.
- Confirm posts to `/api/entries` with `batchId`, entries, optional corrections, and optional `evidenceIds`.
- Save is idempotent by `batchId`.

### Installment plan actions

- Both assistants can propose a Gameya with weekly or monthly contributions, record a contribution as a linked expense, and record or complete a payout. A withheld contribution is selected from the circle's unpaid rows. Expected payout corrections and early completion require confirmation.
- Gameya proposals use the manual schedule and payment rules. Payouts enter the selected spending channel and withheld contributions count toward the gross payout. A changed preview requires a fresh confirmation.

- The assistants can propose a payoff, cancellation, or restoration of an ordinary installment plan. Each proposal uses the same preview as the manual flow.
- A payoff records one expense and allocates it to the unpaid rows. Cancellation keeps linked payments and releases unpaid reserves. Restoration resumes the plan's reserves without creating an expense.
- Confirmation rechecks the displayed effects and selected inputs within the plan mutation transaction. Changed effects require a new proposal and confirmation. Retrying the same reviewed confirmation does not repeat the mutation.
- A future-dated linked expense blocks cancellation until its date or link is corrected, or the expense is deleted.

### Spending Channel actions

- Both assistants can propose transfers, transfer edits, deletion and restoration, channel renames and replacement, channel setup, and recurring split changes.
- Proposals run the manual ledger operations in a transaction that rolls back. The preview shows channel balances, split rules, and affected transfer details. Moving a transfer between cycles also shows the other affected cycle.
- Confirmation rechecks the reviewed effects under the channel ledger lock. Changed effects require a fresh preview. Invalid destinations and insufficient funds leave the ledger unchanged. Retrying a confirmed proposal does not repeat it.
- Recurring split proposals use the same percentage and flat-amount allocation rules as the manual flow. Percentage shares are stored in basis points and flat amounts in piasters. When flat amounts exceed salary income, destinations receive proportional shares rounded down to whole piasters, with the remainder retained in the source Channel.

### Receipt Photos

- Users can attach up to 3 optional receipt images per message, via chat composer, manual add, or Telegram; the assistant never asks for a receipt photo when none is attached.
- Supported image types: JPEG, PNG, WEBP, HEIC, HEIF. Max 10 MB each. PDF is not accepted.
- Images are uploaded to `/api/evidence`, stored privately in Supabase Storage bucket `bill-evidence`, and recorded as pending evidence rows.
- On Confirm, each pending photo is attached to every transaction in the saved batch.
- Ledger rows can show receipt thumbnails through short-lived signed URLs.

### Ledger / Dashboard / Insights

- Ledger shows saved records, newest first, with calendar navigation, editing, and delete/undo. The manual screen filters the pages it has loaded.
- Both assistants can search the user's full saved history by category, merchant, dates, amounts, and type. Text search matches merchant and category names. Private notes are excluded from assistant search and require a separate note read.
- Assistant edits and deletions require confirmation and carry the record revision. Edits use the same category and linked-payment rules as manual edits. Changing an entry's type requires a matching category.
- Goal, fixed-item, target, and finding proposals carry a review token and execution rechecks the live record. Changes to a reviewed record require a fresh proposal.
- Dashboard summarizes the current pay cycle, safe-to-spend, category totals, and recent records.
- Insights and agent answers must cite/derive numbers from tool or stored data, not guess.

## AI Architecture

### Providers

- Primary provider: OpenRouter.
- Answer model chain: `anthropic/claude-haiku-5.5` → `deepseek/deepseek-v4.1-flash` → `baidu/ernie-5.5-flash-preview:free`.
- Guard model chain: `baidu/ernie-5.5-flash-preview:free`.
- Speech-to-text: Groq Whisper via OpenAI-compatible `/audio/transcriptions`. `WHISPER_API_KEY` is required for voice.

### Input Guard

1. **Regex/pattern guard**: obvious prompt injection is hard-blocked.
2. **Small classifier model**: blocks injection, or off-topic with confidence >= 0.7.
3. **Main model scope prompt**: final gate; classifier failures/timeouts fail open.

Blocked responses:
- Agent: `200 { text, evidenceIds: [], blocked: true, reason }`
- Parse: `200 { drafts: [], blocked: true, reason }`

Blocked/failed turns are not sent back in agent history.

## Rate Limits

Per-user limits (Postgres `usage_counters`, Cairo-day reset where applicable):
- Agent: 15/min, 200/day
- Parse text: 10/min, 100/day
- Parse audio: 10/min, 60/day
- Entries: 30/min, 500/day
- Evidence: 10/min, 100/day

Global AI IP burst: 60/min.

Limits are counted before guard/model/storage work. Exceeded requests return 429 with `Retry-After`.

## Data Notes

- `transactions` stores saved records. Drafts are not stored as transactions until confirmed.
- `transaction_evidence` stores receipt photos. Pending rows have `transactionId = null`; attached rows reference a transaction.
- `usage_counters` stores rate-limit windows by key.
- Auth is Supabase; backend resolves the signed-in user and scopes all data by user id.

## Configuration

Required for AI features:
- `OPENROUTER_API_KEY`
- `WHISPER_API_KEY` for voice
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` for evidence storage

Optional:
- `OPENROUTER_MODELS`
- `GUARD_MODEL`
- `OPENROUTER_BASE_URL`
- `WHISPER_BASE_URL`
- `WHISPER_MODEL`
- `SUPABASE_STORAGE_BUCKET` (default `bill-evidence`)
