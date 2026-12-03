# 0009. Telegram Channel and Shared Actions

Status: accepted

## Context

Masroof serves both the web app and Telegram using the same grounded assistant and the "nothing writes without confirmation" trust rule. Previously, the backend Telegram webhook was live and handled transaction **Drafts**, while `AgentAction` proposals (**Proposed Actions**) were silently dropped on Telegram and the frontend `/settings` page for linking Telegram was unreachable from app navigation.

## Decision

- Use one shared Telegram bot webhook (`POST /telegram/webhook`, verified with `X-Telegram-Bot-Api-Secret-Token`, with automatic long-polling when `TELEGRAM_WEBHOOK_URL` is unset) paired with strict 1-to-1 per-**User Profile** **Channel Links** established via single-use `/start` tokens. Linking a new Telegram chat for a profile replaces its previous Telegram link and clears stale pending state.
- Route both transaction **Drafts** and all 11 **Proposed Actions** through a shared server-side confirmation/execution layer (`backend/src/services/actions.ts`), keeping per-field inline editing for **Drafts** and `[Confirm]` / `[Cancel]` (plus conversational adjustment and `[Undo]` for deleted entries) for **Proposed Actions**.
- Consolidate Telegram connection onto `/setup` alongside profile, **Fixed Commitments**, and PWA install, redirecting `/settings` to `/setup`.

## Considered Options

- **Per-user webhooks or bot tokens**: Rejected because Telegram's Bot API supports one webhook per bot token and managing separate bots per user adds unnecessary operational overhead without isolation benefits.
- **Per-field Telegram inline keyboards for all 11 action types**: Rejected because 40+ field flows create noisy multi-tap UX when users can already adjust a proposed goal, bill, or target conversationally before confirming.

## Consequences

- Web and Telegram stay in behavioral parity through shared backend route handlers and validation, while keeping Telegram UI localized to the **User Profile**'s language.
- Changing to a per-user bot model later would require storing per-user encrypted credentials and managing webhook lifecycles, though the **Channel Link** and shared action executor remain decoupled from transport.
