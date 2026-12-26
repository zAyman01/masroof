import { runAgent, type AgentResult, type HistoryMessage } from "../ai/agent";
import type { AgentModel, ModelClient } from "../ai/model";
import { checkInput, guardRefusal, type GuardReason } from "../ai/guard";
import { detectInjection } from "../ai/guard-patterns";
import type { Db } from "../db/client";
import { getUser } from "../db/repo";
import { todayCairo } from "../lib/today";

export type AssistantResult = AgentResult & { blocked?: boolean; reason?: GuardReason };

export type AssistantRequest = {
  userId: number;
  history: HistoryMessage[];
  receiptAttached?: boolean;
  channel: "web" | "telegram";
  conversationId?: string;
  /** Tokens this turn cost, estimated from the text sent and received. */
  onUsage?: (tokens: number) => void;
};

export type AssistantDeps = {
  db: Db;
  getClient: () => AgentModel;
  guard?: ModelClient | null;
  now: Date;
};

export function mergeTurns(history: HistoryMessage[]): HistoryMessage[] {
  const merged: HistoryMessage[] = [];
  for (const message of history) {
    const last = merged.at(-1);
    if (last && last.role === message.role) {
      merged[merged.length - 1] = { role: message.role, text: `${last.text}\n\n${message.text}` };
    } else {
      merged.push({ ...message });
    }
  }
  return merged;
}

export async function askAssistant(request: AssistantRequest, deps: AssistantDeps): Promise<AssistantResult> {
  const history = mergeTurns(request.history);
  const userText = [...history].reverse().find((message) => message.role === "user")?.text ?? "";
  // Fetch the user profile alongside the guard check to avoid an extra sequential DB roundtrip.
  const userPromise = getUser(deps.db, request.userId);

  let reason: GuardReason | null = null;
  if (history.some((message) => message.role === "user" && detectInjection(message.text))) reason = "injection";
  let user = reason !== null ? await userPromise : null;
  if (reason === null) {
    const [loadedUser, verdict] = await Promise.all([
      userPromise,
      checkInput(userText, { model: deps.guard ?? null }),
    ]);
    user = loadedUser;
    if (!verdict.allow) reason = verdict.reason;
  }

  const locale = user!.language;
  if (reason !== null) {
    return { text: guardRefusal(locale, reason), evidenceIds: [], blocked: true, reason };
  }

  return runAgent(
    {
      db: deps.db,
      userId: request.userId,
      conversationId: request.conversationId,
      locale,
      today: todayCairo(deps.now),
      nowMs: deps.now.getTime(),
      receiptAttached: request.receiptAttached,
      onUsage: request.onUsage,
    },
    history,
    deps.getClient(),
  );
}

