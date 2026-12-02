import { z } from "zod";
import { runAgent } from "@/ai/agent";
import { detectInjection } from "@/ai/guard-patterns";
import { checkInput, guardRefusal, type GuardReason } from "@/ai/guard";
import { MissingApiKeyError, type AgentModel, type ModelClient } from "@/ai/model";
import { getGuardModel, getModel } from "@/ai/openrouter-agent";
import { getUser } from "@/db/repo";
import { getDb, type Db } from "@/db/client";
import { clientIp, enforceRateLimit, rateLimitResponse } from "@/rate-limit";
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
  /** Server-side prompt context: a receipt photo is attached to this turn (evidence only). */
  receiptAttached: z.boolean().optional(),
});

type Message = z.infer<typeof bodySchema>["history"][number];

/** Joins adjacent same-role messages so turns alternate user/model, as the model API expects. */
function mergeTurns(history: Message[]): Message[] {
  const out: Message[] = [];
  for (const m of history) {
    const last = out.at(-1);
    if (last && last.role === m.role) out[out.length - 1] = { role: m.role, text: `${last.text}\n\n${m.text}` };
    else out.push({ ...m });
  }
  return out;
}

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

  const history = mergeTurns(parsed.data.history);
  const userText = [...history].reverse().find((m) => m.role === "user")?.text ?? "";

  let reason: GuardReason | null = null;
  if (history.some((m) => m.role === "user" && detectInjection(m.text))) reason = "injection";
  if (reason === null) {
    const verdict = await checkInput(userText, { model: deps.getGuard?.() ?? null });
    if (!verdict.allow) reason = verdict.reason;
  }
  if (reason !== null) {
    const locale = (await getUser(db, userId)).language;
    console.warn(`agent blocked: ${reason}`);
    return Response.json({ text: guardRefusal(locale, reason), evidenceIds: [], blocked: true, reason });
  }

  try {
    const client = deps.getClient();
    const out = await runAgent(
      { db, userId, today: todayCairo(now), nowMs: now.getTime(), receiptAttached: parsed.data.receiptAttached },
      history,
      client,
    );
    return Response.json(out);
  } catch (e) {
    if (e instanceof MissingApiKeyError) return error(503, "OPENROUTER_API_KEY not set");
    console.error("agent failed", e instanceof Error ? e.name : typeof e);
    return error(502, "model unavailable");
  }
}
