import { getGeminiAgentModel, getGeminiGuardModel } from "./gemini-agent";
import type { AgentModel, ChatContent, ChatPart } from "./model";
import { MissingApiKeyError } from "./model";

const DEFAULT_BASE_URL = "https://openrouter.ai/api/v1";
/** Primary, then progressively cheaper fallbacks. OpenRouter fails over inside one request. */
export const DEFAULT_MODELS = [
  "anthropic/claude-haiku-5.5",
  "deepseek/deepseek-v4.1-flash",
  "baidu/ernie-5.5-flash-preview:free",
] as const;
export const DEFAULT_FREE_FALLBACK_MODELS = [
  "baidu/ernie-5.5-flash-preview:free",
  "particle-ai/particle-1:free",
  "nvidia/nemotron-3.5-super-vl:free",
] as const;
export const DEFAULT_GUARD_MODELS = ["baidu/ernie-5.5-flash-preview:free", "particle-ai/particle-1:free"] as const;
const TIMEOUT_MS = 45_000;
/** Without a cap OpenRouter reserves the model's whole output window against the account's credits (402). */
const MAX_TOKENS = 2048;
const GUARD_MAX_TOKENS = 256;
const PAID_COOLDOWN_MS = 5 * 60_000;
const paidCooldownUntil = new Map<string, number>();

/** Clears the in-memory paid-model cooldown map (used in tests). */
export function resetPaidModelCooldown(): void {
  paidCooldownUntil.clear();
}

type OpenAIToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
type OpenAIMessage =
  | { role: "system" | "user"; content: string | unknown[] }
  | { role: "assistant"; content: string | null; tool_calls?: OpenAIToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

/** Comma-separated model ids from the environment, or `fallback`. */
export function parseModelList(value: string | undefined, fallback: readonly string[]): string[] {
  const list = (value ?? "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return list.length > 0 ? list : [...fallback];
}

/** The answer-model chain. Set `OPENROUTER_MODELS` to override (comma-separated). */
export function modelChain(env: NodeJS.ProcessEnv = process.env): string[] {
  return parseModelList(env.OPENROUTER_MODELS, DEFAULT_MODELS);
}

/** The guard classifier chain. Set `GUARD_MODEL` to override (comma-separated). */
export function guardModelChain(env: NodeJS.ProcessEnv = process.env): string[] {
  return parseModelList(env.GUARD_MODEL, DEFAULT_GUARD_MODELS);
}

/**
 * Gemini-style chat contents -> OpenAI chat messages. Function calls without an id get one, and
 * their responses are matched to it in call order.
 */
export function toOpenAIMessages(systemInstruction: string, contents: ChatContent[]): OpenAIMessage[] {
  const out: OpenAIMessage[] = [{ role: "system", content: systemInstruction }];
  const pending: string[] = [];
  let n = 0;
  for (const c of contents) {
    const text = c.parts
      .filter((p) => typeof p.text === "string" && !p.thought)
      .map((p) => p.text)
      .join("");
    if (c.role === "model") {
      const calls: OpenAIToolCall[] = c.parts
        .filter((p) => p.functionCall)
        .map((p) => {
          const id = p.functionCall!.id || `call_${++n}`;
          pending.push(id);
          return { id, type: "function", function: { name: p.functionCall!.name ?? "", arguments: JSON.stringify(p.functionCall!.args ?? {}) } };
        });
      out.push(calls.length ? { role: "assistant", content: text || null, tool_calls: calls } : { role: "assistant", content: text });
      continue;
    }
    for (const p of c.parts) {
      if (!p.functionResponse) continue;
      const given = p.functionResponse.id;
      const at = given ? pending.indexOf(given) : 0;
      const id = given || pending[0] || `call_${++n}`;
      if (at >= 0 && pending.length) pending.splice(at, 1);
      out.push({ role: "tool", tool_call_id: id, content: JSON.stringify(p.functionResponse.response ?? {}) });
    }
    if (text) out.push({ role: "user", content: text });
  }
  return out;
}

/** One OpenAI-style reply message -> a Gemini-style model turn. */
export function fromOpenAIMessage(msg: { content?: string | null; tool_calls?: OpenAIToolCall[] } | undefined): ChatContent {
  const parts: ChatPart[] = [];
  if (msg?.content) parts.push({ text: msg.content });
  for (const tc of msg?.tool_calls ?? []) {
    let args: Record<string, unknown> = {};
    try {
      args = JSON.parse(tc.function.arguments || "{}") as Record<string, unknown>;
    } catch {}
    parts.push({ functionCall: { id: tc.id, name: tc.function.name, args } });
  }
  return { role: "model", parts };
}

export type OpenRouterOptions = {
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  reasoningEffort?: "none" | "low" | "medium" | "high";
};

/**
 * One OpenRouter client over a model chain. OpenRouter tries the models in order within the same
 * request; any error moves to the next. Null without an API key.
 */
export function createOpenRouterModel(
  env: NodeJS.ProcessEnv,
  models: string[],
  options: OpenRouterOptions = {},
): AgentModel | null {
  const rawApiKey = env.OPENROUTER_API_KEY?.trim();
  if (!rawApiKey) return null;
  const apiKey: string = rawApiKey;
  const baseURL = (env.OPENROUTER_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/$/, "");
  const maxTokens = options.maxTokens ?? MAX_TOKENS;
  const temperature = options.temperature ?? 0;
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  const reasoningEffort = options.reasoningEffort ?? "low";

  const listedFree = models.filter((m) => m.endsWith(":free"));
  const hasPaid = models.some((m) => !m.endsWith(":free"));
  // OpenRouter caps `models` at 3 per request.
  const freeFallback =
    hasPaid && listedFree.length > 0
      ? [...new Set([...listedFree, ...DEFAULT_FREE_FALLBACK_MODELS])].slice(0, 3)
      : [];

  async function post(activeModels: string[], body: Record<string, unknown>) {
    const res = await fetch(`${baseURL}/chat/completions`, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        "HTTP-Referer": env.OPENROUTER_APP_URL?.trim() || "https://masroof.local",
        "X-Title": env.OPENROUTER_APP_NAME?.trim() || "Masroof",
      },
      body: JSON.stringify({
        models: activeModels,
        temperature,
        max_tokens: maxTokens,
        ...(reasoningEffort !== "none" ? { reasoning: { effort: reasoningEffort } } : {}),
        // A hard requirement, not a preference we hope for: providers that collect or train on
        // the submitted data are excluded. If every provider in the chain is excluded, the
        // request fails rather than quietly sending the user's financial conversation somewhere
        // it will be retained.
        provider: { data_collection: "deny" },
        ...body,
      }),
    });
    if (!res.ok) throw Object.assign(new Error(`openrouter ${res.status}: ${(await res.text()).slice(0, 200)}`), { status: res.status });
    const json = (await res.json()) as { choices?: { message?: { content?: string | null; tool_calls?: OpenAIToolCall[] } }[] };
    return json.choices?.[0]?.message;
  }

  async function complete(body: Record<string, unknown>) {
    if (freeFallback.length > 0) {
      if (Date.now() < (paidCooldownUntil.get(apiKey) ?? 0)) {
        return post(freeFallback, body);
      }
      try {
        return await post(models, body);
      } catch (err) {
        if ((err as { status?: unknown })?.status === 402) {
          paidCooldownUntil.set(apiKey, Date.now() + PAID_COOLDOWN_MS);
          console.warn("openrouter 402 on paid model chain; falling back to free models");
          return post(freeFallback, body);
        }
        throw err;
      }
    }
    return post(models, body);
  }

  return {
    async chat(req) {
      const msg = await complete({
        messages: toOpenAIMessages(req.systemInstruction, req.contents),
        tools: req.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } })),
        tool_choice: req.toolMode === "none" ? "none" : "auto",
      });
      return fromOpenAIMessage(msg);
    },
    async generateJson(req) {
      const msg = await complete({
        messages: [
          { role: "system", content: req.systemInstruction },
          { role: "user", content: req.text },
        ],
        response_format: { type: "json_schema", json_schema: { name: "masroof_parse", schema: req.responseJsonSchema } },
      });
      if (!msg?.content) throw new Error("openrouter: empty reply");
      return msg.content;
    },
  };
}

/** Wraps `primary` with an automatic fallback to `backup` whenever `primary` throws. */
export function withFailover(
  primary: AgentModel,
  backup: AgentModel | null,
  onFallback?: (err: unknown) => void,
): AgentModel {
  if (!backup) return primary;
  return {
    async chat(req) {
      try {
        return await primary.chat(req);
      } catch (err) {
        onFallback?.(err);
        return backup.chat(req);
      }
    },
    async generateJson(req) {
      try {
        return await primary.generateJson(req);
      } catch (err) {
        onFallback?.(err);
        return backup.generateJson(req);
      }
    },
  };
}

/** The answer model chain, or null without a key. */
export function getOpenRouterAgentModel(env: NodeJS.ProcessEnv = process.env): AgentModel | null {
  return createOpenRouterModel(env, modelChain(env));
}

/** The small scope-classifier model chain, falling back to Gemini when configured. */
export function getGuardModel(env: NodeJS.ProcessEnv = process.env): AgentModel | null {
  const primary = createOpenRouterModel(env, guardModelChain(env), {
    maxTokens: GUARD_MAX_TOKENS,
    temperature: 0,
    timeoutMs: 3_000,
    reasoningEffort: "none",
  });
  const backup = getGeminiGuardModel(env);
  if (primary && backup) {
    return withFailover(primary, backup, (e) =>
      console.warn("openrouter guard failed, falling back to gemini:", e instanceof Error ? e.message.slice(0, 160) : typeof e),
    );
  }
  return primary ?? backup;
}

/**
 * The app's answer model: OpenRouter, falling back to direct Gemini (with internal Gemini model
 * fallback) when `GEMINI_API_KEY` is set; Gemini alone if only `GEMINI_API_KEY` is set.
 * Throws `MissingApiKeyError` when neither key is configured.
 */
export function getModel(env: NodeJS.ProcessEnv = process.env): AgentModel {
  const primary = getOpenRouterAgentModel(env);
  const backup = getGeminiAgentModel(env);
  if (primary && backup) {
    return withFailover(primary, backup, (e) =>
      console.warn("openrouter failed, falling back to gemini:", e instanceof Error ? e.message.slice(0, 160) : typeof e),
    );
  }
  if (primary) return primary;
  if (backup) return backup;
  throw new MissingApiKeyError();
}
