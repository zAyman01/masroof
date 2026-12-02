import type { Db } from "../db/client";
import { getUser } from "../db/repo";
import { fallbackAnswer } from "./fallbacks";
import type { AgentModel, ChatContent, ChatPart, ToolDeclaration } from "./model";
import { getModel } from "./openrouter-agent";
import { renderAnswer, validateAnswer, type Locale, type ToolResults } from "./grounding";
import { ParseError } from "./parser";
import type { Draft } from "./postprocess";
import { buildSystemPrompt } from "./system-prompt";
import { TOOLS, type ToolContext, type ToolResult } from "./tools";

export type AgentContext = {
  db: Db;
  userId: number;
  today: string;
  nowMs?: number;
  /** Server-controlled context for the latest turn: is a receipt photo attached? */
  receiptAttached?: boolean;
};
export type HistoryMessage = { role: "user" | "model"; text: string };
export type AgentResult = { text: string; evidenceIds: number[]; drafts?: Draft[] };

/** Tool calls executed per user turn (SPEC §11). Further requests are answered with an error, not run. */
export const MAX_TOOL_CALLS = 5;
/** Model turns in the tool loop before a final answer is forced. */
const MAX_ROUNDS = MAX_TOOL_CALLS + 2;
const NAME_MAX = 64;

const LIMIT_ERROR = `Tool call limit reached (${MAX_TOOL_CALLS} per question). This call was not run. Answer now with the results you have.`;
const NOT_RUN_ERROR = "Tool calls are not allowed now. This call was not run. Answer in text.";

/** Used when no tool ran and the answer failed grounding twice. Contains no digits. */
export const NO_ANSWER: Readonly<Record<Locale, string>> = {
  en: "I couldn't put together a clear answer. Please try asking again.",
  ar: "مقدرتش أجهز إجابة واضحة. جرب تسأل تاني.",
};

const DECLARATIONS: ToolDeclaration[] = TOOLS.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));

type Call = { id: string; name: string; result: ToolResult };

const isError = (r: ToolResult) => typeof r.error === "string";

function textOf(reply: ChatContent): string {
  return reply.parts
    .filter((p) => typeof p.text === "string" && !p.thought)
    .map((p) => p.text)
    .join("")
    .trim();
}

const functionCalls = (reply: ChatContent) => reply.parts.filter((p) => p.functionCall).map((p) => p.functionCall!);

function respond(fc: NonNullable<ChatPart["functionCall"]>, response: Record<string, unknown>): ChatPart {
  return { functionResponse: { ...(fc.id ? { id: fc.id } : {}), name: fc.name ?? "", response } };
}

async function execute(name: string, args: unknown, ctx: ToolContext): Promise<ToolResult> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { error: `Unknown tool: ${name.slice(0, NAME_MAX)}`, evidenceIds: [] };
  try {
    return await tool.run(ctx, args);
  } catch (e) {
    if (e instanceof ParseError) return { error: "Could not read entries from that text.", evidenceIds: [] };
    // A model or network failure inside parse_entries is the caller's error (HTTP 502), not a tool result.
    if (name === "parse_entries") throw e;
    console.error("agent tool failed", name, e instanceof Error ? e.name : typeof e);
    return { error: "The tool failed.", evidenceIds: [] };
  }
}

function check(text: string, results: ToolResults): { ok: true } | { ok: false; error: string } {
  if (text.length === 0) return { ok: false, error: "The answer is empty. Write a short answer in text." };
  return validateAnswer(text, results);
}

/**
 * One grounded agent turn (SPEC §7, §11). The model may call up to `MAX_TOOL_CALLS` read-only
 * tools; results are bound as t1, t2, ... in call order and sent back as `{ ref, output }`.
 * The answer must pass `validateAnswer`; on failure the model gets one retry with the error,
 * then the fallback sentence of the last successful tool (or `NO_ANSWER` if none) is used.
 * Placeholders are rendered in the profile language. Nothing is ever saved: `drafts` come back
 * only when `parse_entries` ran. Model errors propagate.
 */
export async function runAgent(ctx: AgentContext, history: HistoryMessage[], model?: AgentModel): Promise<AgentResult> {
  const client = model ?? getModel();
  const locale: Locale = (await getUser(ctx.db, ctx.userId)).language;
  const systemInstruction = buildSystemPrompt(ctx.today, locale);
  let drafts: Draft[] | undefined;
  const toolCtx: ToolContext = {
    db: ctx.db,
    userId: ctx.userId,
    today: ctx.today,
    locale,
    model: client,
    nowMs: ctx.nowMs,
    // The UI gets drafts as parsed; only the model's copy is clipped.
    onDrafts: (d) => {
      drafts = [...(drafts ?? []), ...d];
    },
  };
  const contents: ChatContent[] = history.map((m) => ({ role: m.role, parts: [{ text: m.text }] }));
  // Server-controlled receipt context for the latest turn. It is not part of the stored history.
  const latest = contents.at(-1);
  if (latest && ctx.receiptAttached !== undefined) {
    latest.parts.push({
      text: ctx.receiptAttached
        ? "[Context: a receipt photo is attached to this turn; it is evidence only, never read it.]"
        : "[Context: no receipt photo is attached to this turn.]",
    });
  }
  const calls: Call[] = [];
  const results: ToolResults = {};

  const ask = async (toolMode: "auto" | "none"): Promise<ChatContent> => {
    const reply = await client.chat({ systemInstruction, contents: [...contents], tools: DECLARATIONS, toolMode });
    contents.push({ role: "model", parts: reply.parts });
    return reply;
  };

  /** Answers every function call in `reply` (running it if allowed). Returns the response parts. */
  const handleCalls = async (reply: ChatContent, allowRun: boolean): Promise<ChatPart[]> => {
    const parts: ChatPart[] = [];
    for (const fc of functionCalls(reply)) {
      if (calls.length >= MAX_TOOL_CALLS || !allowRun) {
        parts.push(respond(fc, { error: calls.length >= MAX_TOOL_CALLS ? LIMIT_ERROR : NOT_RUN_ERROR }));
        continue;
      }
      const id = `t${calls.length + 1}`;
      const name = fc.name ?? "";
      const result = await execute(name, fc.args ?? {}, toolCtx);
      calls.push({ id, name, result });
      results[id] = result;
      parts.push(respond(fc, { ref: id, output: result }));
    }
    return parts;
  };

  // Tool loop: runs until the model answers in text, or a forced text-only turn.
  let answer: string | null = null;
  let mode: "auto" | "none" = "auto";
  for (let round = 0; round < MAX_ROUNDS && answer === null; round++) {
    const reply = await ask(mode);
    if (functionCalls(reply).length === 0) {
      answer = textOf(reply);
      break;
    }
    const before = calls.length;
    const wasNone = mode === "none";
    const parts = await handleCalls(reply, !wasNone);
    contents.push({ role: "user", parts });
    // A text-only turn that still asked for tools: stop looping, go to the forced final answer.
    if (wasNone) break;
    const refused = parts.length - (calls.length - before);
    if (refused > 0 || calls.length >= MAX_TOOL_CALLS) mode = "none";
  }
  if (answer === null) answer = await finalText(await ask("none"));

  async function finalText(reply: ChatContent): Promise<string> {
    const stray = await handleCalls(reply, false);
    if (stray.length > 0) contents.push({ role: "user", parts: stray });
    return textOf(reply);
  }

  // Grounding: validate, retry once with the error, then fall back.
  let text = answer;
  let verdict = check(text, results);
  if (!verdict.ok) {
    const retry = `Your answer was rejected: ${verdict.error} Rewrite the whole answer. Write every number only as a {{tN.path}} placeholder that points to a numeric field in a tool result, and write no other digits.`;
    const last = contents.at(-1);
    if (last?.role === "user") last.parts.push({ text: retry });
    else contents.push({ role: "user", parts: [{ text: retry }] });
    text = await finalText(await ask("none"));
    verdict = check(text, results);
  }

  const evidenceIds = [
    ...new Set(calls.filter((c) => !isError(c.result)).flatMap((c) => (c.result.evidenceIds as number[] | undefined) ?? [])),
  ];

  let rendered: string;
  if (verdict.ok) {
    rendered = renderAnswer(text, results, locale);
  } else {
    const lastOk = calls.findLast((c) => !isError(c.result));
    rendered = lastOk ? fallbackAnswer(lastOk.name, lastOk.result, locale) : NO_ANSWER[locale];
  }
  return drafts ? { text: rendered, evidenceIds, drafts } : { text: rendered, evidenceIds };
}
