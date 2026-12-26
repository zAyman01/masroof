import { z } from "zod";
import { MissingApiKeyError, type AgentModel, type ModelClient } from "@/ai/model";
import { getGuardModel, getModel } from "@/ai/openrouter-agent";
import {
  GLOBAL_TOKEN_CEILING_UNITS,
  USER_TOKEN_CEILING_UNITS,
  globalTokenKey,
  monthEndSec,
  unitsFor,
  userTokenKey,
} from "@/ai/tokens";
import { getDb, type Db } from "@/db/client";
import { clientIp, enforceRateLimit, rateLimitResponse } from "@/rate-limit";
import { askAssistant, mergeTurns } from "@/services/assistant";
import { todayCairo } from "@/lib/today";

export type AgentDeps = {
  getClient: () => AgentModel;
  getGuard?: () => ModelClient | null;
  getDb: () => Db | Promise<Db>;
  now: () => Date;
};

export const defaultDeps: AgentDeps = {
  getClient: () => getModel(),
  getGuard: () => getGuardModel(),
  getDb: () => getDb(),
  now: () => new Date(),
};

const MAX_MESSAGES = 20;
const MAX_TEXT = 2000;

const bodySchema = z.strictObject({
  history: z
    .array(z.strictObject({ role: z.enum(["user", "model"]), text: z.string().trim().min(1).max(MAX_TEXT) }))
    .min(1)
    .max(MAX_MESSAGES)
    .refine((h) => h[0]?.role === "user" && h.at(-1)?.role === "user", "the first and last messages must be from the user"),
  threadId: z.number().int().positive().optional(),
  /** Server-side prompt context: a receipt photo is attached to this turn (evidence only). */
  receiptAttached: z.boolean().optional(),
});

function error(status: number, message: string, code?: string): Response {
  return Response.json(code ? { error: message, code } : { error: message }, { status });
}

function dropTrailingUserTurns<T extends { role: "user" | "model" }>(messages: T[]): T[] {
  const copy = [...messages];
  while (copy.at(-1)?.role === "user") copy.pop();
  return copy;
}

function classifyAgentError(e: unknown): { status: number; message: string; code: string } {
  if (e instanceof MissingApiKeyError) return { status: 503, message: "OPENROUTER_API_KEY not set", code: "not_configured" };
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
    return { status: 504, message: "model timeout", code: "timeout" };
  }
  const upstreamStatus = typeof (e as { status?: unknown })?.status === "number" ? (e as { status: number }).status : null;
  if (upstreamStatus === 429) return { status: 502, message: "model rate limited", code: "upstream_rate_limit" };
  if (upstreamStatus === 402) return { status: 502, message: "model unavailable", code: "upstream_credits" };
  return { status: 502, message: "model unavailable", code: "model_unavailable" };
}

/**
 * POST /api/agent `{ history, receiptAttached? }` (1..20 messages, text 1..2000 chars, first and
 * last from the user; adjacent same-role messages are merged) -> `{ text, evidenceIds, drafts? }`.
 * Rate-limited per user and per IP, then guarded: user turns are checked before the answer model.
 * A blocked turn is `200 { text, evidenceIds: [], blocked: true, reason }` and no model runs.
 * Errors: 400 invalid body, 409 no profile, 429 rate limited, 502 model call failed,
 * 503 OPENROUTER_API_KEY not set.
 */
export async function handleAgent(req: Request, userId: number | null, deps: AgentDeps = defaultDeps): Promise<Response> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return error(400, "invalid agent body", "invalid_input");

  if (userId === null) return error(409, "no profile");
  const db = await deps.getDb();
  const now = deps.now();

  // Counted in parallel before the guard and the model call.
  const [ipDecision, decision] = await Promise.all([
    enforceRateLimit(db, `ip:${clientIp(req)}`, "ai_ip", now),
    enforceRateLimit(db, `user:${userId}`, "agent", now),
  ]);
  if (!ipDecision.allowed) return rateLimitResponse(ipDecision);
  if (!decision.allowed) return rateLimitResponse(decision);

  const incoming = mergeTurns(parsed.data.history);
  const currentMessage = incoming.at(-1);
  if (!currentMessage) return error(400, "invalid agent body", "invalid_input");

  // The monthly token ceiling. The request rate limits say how often a user may ask; this says
  // how much a month may cost.
  const month = todayCairo(now).slice(0, 7);
  const [userTokens, globalTokens] = await Promise.all([
    db.getCounter(userTokenKey(userId, month)),
    db.getCounter(globalTokenKey(month)),
  ]);
  if (userTokens >= USER_TOKEN_CEILING_UNITS) {
    return error(429, "You have reached your monthly assistant limit. It resets next month.", "monthly_limit");
  }
  if (globalTokens >= GLOBAL_TOKEN_CEILING_UNITS) {
    return error(503, "The assistant is temporarily over its monthly limit. Try again next month.", "monthly_limit");
  }

  const conversationStore = db.telegramStore;
  const nowSec = Math.floor(now.getTime() / 1000);
  const thread = parsed.data.threadId === undefined
    ? await conversationStore.createConversation(userId, "web", null, nowSec)
    : await conversationStore.getConversation(userId, "web", parsed.data.threadId);
  if (!thread) return error(404, "conversation not found", "thread_not_found");
  const storedHistory = dropTrailingUserTurns(await conversationStore.listConversationMessages(userId, "web", thread.id, MAX_MESSAGES));
  let history = [...storedHistory, currentMessage];
  history = mergeTurns(history)
    .filter((message) => message.text.trim() !== "")
    .map((message) => ({ ...message, text: message.text.trim().slice(0, MAX_TEXT) }))
    .slice(-MAX_MESSAGES);
  while (history.length > 0 && history[0].role !== "user") history.shift();

  try {
    const out = await askAssistant(
      {
        userId,
        history,
        receiptAttached: parsed.data.receiptAttached,
        channel: "web",
        conversationId: String(thread.id),
        onUsage: (tokens) => {
          // Counted after the turn: the units are counted, so a small turn still counts as one.
          void Promise.all([
            db.bumpCounterBy(userTokenKey(userId, month), unitsFor(tokens), monthEndSec(month)),
            db.bumpCounterBy(globalTokenKey(month), unitsFor(tokens), monthEndSec(month)),
          ]).catch((e) => console.error("token accounting failed", e instanceof Error ? e.name : typeof e));
        },
      },
      { db, getClient: deps.getClient, guard: deps.getGuard?.() ?? null, now },
    );
    if (out.blocked) console.warn(`agent blocked: ${out.reason}`);
    if (!out.blocked) {
      await conversationStore.appendConversationTurn(userId, "web", thread.id, currentMessage.text, out.text, nowSec);
    }
    return Response.json({ ...out, threadId: thread.id });
  } catch (e) {
    const info = classifyAgentError(e);
    if (info.status !== 503) console.error("agent failed", e instanceof Error ? e.name : typeof e, info.code);
    return error(info.status, info.message, info.code);
  }
}
