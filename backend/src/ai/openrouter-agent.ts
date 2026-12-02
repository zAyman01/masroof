import type { AgentModel, ChatContent, ChatPart, ModelPart } from "./model";
import { MissingApiKeyError } from "./model";

const DEFAULT_BASE_URL = "https://openrouter.ai/api/v1";
/** Primary, then progressively cheaper fallbacks. OpenRouter fails over inside one request. */
export const DEFAULT_MODELS = [
  "anthropic/claude-haiku-5.5",
  "deepseek/deepseek-v4.1-flash",
  "baidu/ernie-5.5-flash-preview:free",
] as const;
export const DEFAULT_GUARD_MODELS = ["baidu/ernie-5.5-flash-preview:free"] as const;
const TIMEOUT_MS = 45_000;
/** Without a cap OpenRouter reserves the model's whole output window against the account's credits (402). */
const MAX_TOKENS = 2048;
const GUARD_MAX_TOKENS = 256;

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
  return parseModelList(env.GUARD_MODEL ?? env.OPENROUTER_GUARD_MODEL, DEFAULT_GUARD_MODELS);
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

function toOpenAIContent(parts: ModelPart[]): unknown[] {
  return parts.map((p) => {
    if ("text" in p) return { type: "text", text: p.text };
    const { data, mimeType } = p.inlineData;
    if (mimeType.startsWith("audio/")) return { type: "input_audio", input_audio: { data, format: mimeType.split(/[/;]/)[1] } };
    return { type: "image_url", image_url: { url: `data:${mimeType};base64,${data}` } };
  });
}

export type OpenRouterOptions = {
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  reasoningEffort?: "low" | "medium" | "high";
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
  const apiKey = env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) return null;
  const baseURL = (env.OPENROUTER_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/$/, "");
  const maxTokens = options.maxTokens ?? MAX_TOKENS;
  const temperature = options.temperature ?? 0;
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  const reasoningEffort = options.reasoningEffort ?? "low";

  async function complete(body: Record<string, unknown>) {
    const res = await fetch(`${baseURL}/chat/completions`, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        "HTTP-Referer": env.OPENROUTER_APP_URL?.trim() || "https://masroof.local",
        "X-Title": env.OPENROUTER_APP_NAME?.trim() || "Masroof",
      },
      body: JSON.stringify({ models, temperature, max_tokens: maxTokens, reasoning: { effort: reasoningEffort }, ...body }),
    });
    if (!res.ok) throw new Error(`openrouter ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const json = (await res.json()) as { choices?: { message?: { content?: string | null; tool_calls?: OpenAIToolCall[] } }[] };
    return json.choices?.[0]?.message;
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
          { role: "user", content: toOpenAIContent(req.parts) },
        ],
        response_format: { type: "json_schema", json_schema: { name: "masroof_parse", schema: req.responseJsonSchema } },
      });
      if (!msg?.content) throw new Error("openrouter: empty reply");
      return msg.content;
    },
  };
}

/** The answer model chain, or null without a key. */
export function getOpenRouterAgentModel(env: NodeJS.ProcessEnv = process.env): AgentModel | null {
  return createOpenRouterModel(env, modelChain(env));
}

/** The small scope-classifier model chain, or null without a key. */
export function getGuardModel(env: NodeJS.ProcessEnv = process.env): AgentModel | null {
  return createOpenRouterModel(env, guardModelChain(env), {
    maxTokens: GUARD_MAX_TOKENS,
    temperature: 0,
    timeoutMs: 3_000,
    reasoningEffort: "low",
  });
}

/** The app's answer model. Throws `MissingApiKeyError` when `OPENROUTER_API_KEY` is not set. */
export function getModel(env: NodeJS.ProcessEnv = process.env): AgentModel {
  const model = getOpenRouterAgentModel(env);
  if (!model) throw new MissingApiKeyError();
  return model;
}
