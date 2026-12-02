import { z } from "zod";
import { MissingApiKeyError, type AgentModel, type ModelClient } from "@/ai/model";
import { getGuardModel, getModel } from "@/ai/openrouter-agent";
import { getDb, type Db } from "@/db/client";
import { clientIp, enforceRateLimit, rateLimitResponse } from "@/rate-limit";
import { askAssistant, mergeTurns } from "@/services/assistant";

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
  /** Server-side prompt context: a receipt photo is attached to this turn (evidence only). */
  receiptAttached: z.boolean().optional(),
});

type Message = z.infer<typeof bodySchema>["history"][number];


function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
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
  if (!parsed.success) return error(400, "invalid agent body");

  if (userId === null) return error(409, "no profile");
  const db = await deps.getDb();
  const now = deps.now();

  // Counted before the guard and the model call.
  const ipDecision = await enforceRateLimit(db, `ip:${clientIp(req)}`, "ai_ip", now);
  if (!ipDecision.allowed) return rateLimitResponse(ipDecision);
  const decision = await enforceRateLimit(db, `user:${userId}`, "agent", now);
  if (!decision.allowed) return rateLimitResponse(decision);

  const incoming = mergeTurns(parsed.data.history);
  const currentMessage = incoming.at(-1);
  if (!currentMessage) return error(400, "invalid agent body");
  const conversationStore = db.telegramStore;
  const nowSec = Math.floor(now.getTime() / 1000);
  await conversationStore.appendConversationMessage(userId, currentMessage.role, "web", currentMessage.text, nowSec);
  const storedHistory = await conversationStore.listConversationMessages(userId, MAX_MESSAGES);
  let history = storedHistory.length >= incoming.length ? storedHistory : incoming;
  history = mergeTurns(history)
    .filter((message) => message.text.trim() !== "")
    .map((message) => ({ ...message, text: message.text.trim().slice(0, MAX_TEXT) }))
    .slice(-MAX_MESSAGES);
  while (history.length > 0 && history[0].role !== "user") history.shift();

  try {
    const out = await askAssistant(
      { userId, history, receiptAttached: parsed.data.receiptAttached, channel: "web" },
      { db, getClient: deps.getClient, guard: deps.getGuard?.() ?? null, now },
    );
    if (out.blocked) console.warn(`agent blocked: ${out.reason}`);
    if (!out.blocked) {
      await conversationStore.appendConversationMessage(userId, "model", "web", out.text, Math.floor(deps.now().getTime() / 1000));
    }
    return Response.json(out);
  } catch (e) {
    if (e instanceof MissingApiKeyError) return error(503, "OPENROUTER_API_KEY not set");
    console.error("agent failed", e instanceof Error ? e.name : typeof e);
    return error(502, "model unavailable");
  }
}
