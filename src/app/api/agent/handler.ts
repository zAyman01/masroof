import { z } from "zod";
import { runAgent } from "@/ai/agent";
import { getModel, MissingApiKeyError, type AgentModel } from "@/ai/gemini";
import { getDb, type Db } from "@/db/client";
import { currentUserId, NoProfileError } from "@/lib/session";
import { todayCairo } from "@/lib/today";

export type AgentDeps = {
  getClient: () => AgentModel;
  getDb: () => Db;
  now: () => Date;
};

const defaultDeps: AgentDeps = { getClient: () => getModel(), getDb: () => getDb(), now: () => new Date() };

const MAX_MESSAGES = 20;
const MAX_TEXT = 2000;

const bodySchema = z.strictObject({
  history: z
    .array(z.strictObject({ role: z.enum(["user", "model"]), text: z.string().trim().min(1).max(MAX_TEXT) }))
    .min(1)
    .max(MAX_MESSAGES)
    .refine((h) => h.at(-1)?.role === "user", "the last message must be from the user"),
});

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/**
 * POST /api/agent `{ history: { role: 'user'|'model', text }[] }` (1..20 messages, text 1..2000
 * chars, last one from the user) -> `{ text, evidenceIds, drafts? }` from `runAgent`.
 * Errors: 400 invalid body, 409 no profile, 502 model call failed, 503 GEMINI_API_KEY not set.
 */
export async function handleAgent(req: Request, deps: AgentDeps = defaultDeps): Promise<Response> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return error(400, "invalid agent body");

  try {
    const client = deps.getClient();
    const db = deps.getDb();
    const userId = currentUserId(db);
    const now = deps.now();
    const out = await runAgent({ db, userId, today: todayCairo(now), nowMs: now.getTime() }, parsed.data.history, client);
    return Response.json(out);
  } catch (e) {
    if (e instanceof MissingApiKeyError) return error(503, "GEMINI_API_KEY not set");
    if (e instanceof NoProfileError) return error(409, "no profile");
    console.error("agent failed", e instanceof Error ? e.name : typeof e);
    return error(502, "model unavailable");
  }
}
