import type { AgentModel, ChatContent, ChatPart } from "./model";

const DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1";
export const DEFAULT_GEMINI_MODELS = ["gemini-4-hydrogen", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"] as const;
export const DEFAULT_GEMINI_GUARD_MODELS = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"] as const;

const GEMINI_TIMEOUT_MS = 30_000;
const MAX_OUTPUT_TOKENS = 2048;
const GUARD_MAX_OUTPUT_TOKENS = 256;
const MODEL_COOLDOWN_MS = 60_000;

const modelCooldownUntil = new Map<string, number>();

/** Clears the in-memory per-model Gemini cooldown map (used in tests). */
export function resetGeminiModelCooldown(): void {
  modelCooldownUntil.clear();
}

function parseList(value: string | undefined, fallback: readonly string[]): string[] {
  const list = (value ?? "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return list.length > 0 ? list : [...fallback];
}

/** Ordered Gemini models for answer/parse turns. Override with `GEMINI_MODELS` (comma-separated) or `GEMINI_MODEL`. */
export function geminiModelChain(env: NodeJS.ProcessEnv = process.env): string[] {
  return parseList(env.GEMINI_MODELS || env.GEMINI_MODEL, DEFAULT_GEMINI_MODELS);
}

/** Ordered Gemini models for guard classification. Override with `GEMINI_GUARD_MODELS` (comma-separated). */
export function geminiGuardModelChain(env: NodeJS.ProcessEnv = process.env): string[] {
  return parseList(env.GEMINI_GUARD_MODELS, DEFAULT_GEMINI_GUARD_MODELS);
}

export type GeminiContentBlock = { type: string; text?: string };

export type GeminiStep =
  | { type: "user_input"; content: GeminiContentBlock[] }
  | { type: "model_output"; content: GeminiContentBlock[] }
  | { type: "thought"; signature?: string; summary?: GeminiContentBlock[] }
  | { type: "function_call"; id: string; name: string; arguments: Record<string, unknown> }
  | { type: "function_result"; call_id: string; name: string; result: GeminiContentBlock[] };

type GeminiInteractionResponse = {
  id?: string;
  status?: string;
  steps?: GeminiStep[];
  error?: { message?: string };
};

/**
 * Recursively clones plain objects/arrays while dropping legacy Gemini keys like `propertyOrdering`
 * that Interactions API JSON Schema validation rejects.
 */
export function stripUnsupportedSchemaKeywords(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(stripUnsupportedSchemaKeywords);
  if (schema !== null && typeof schema === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
      if (key === "propertyOrdering") continue;
      out[key] = stripUnsupportedSchemaKeywords(value);
    }
    return out;
  }
  return schema;
}

/** Converts Masroof chat contents to stateless Interactions API `Step[]` inputs. */
export function toGeminiSteps(contents: ChatContent[]): GeminiStep[] {
  const steps: GeminiStep[] = [];
  const pending: string[] = [];
  let n = 0;

  for (const c of contents) {
    const text = c.parts
      .filter((p) => typeof p.text === "string" && !p.thought)
      .map((p) => p.text)
      .join("");

    if (c.role === "model") {
      for (const p of c.parts) {
        if (p.thought && p.thoughtSignature) {
          steps.push({ type: "thought", signature: p.thoughtSignature });
        }
      }
      for (const p of c.parts) {
        if (!p.functionCall) continue;
        const id = p.functionCall.id || `call_${++n}`;
        pending.push(id);
        steps.push({
          type: "function_call",
          id,
          name: p.functionCall.name ?? "",
          arguments: p.functionCall.args ?? {},
        });
      }
      if (text) {
        steps.push({ type: "model_output", content: [{ type: "text", text }] });
      }
      continue;
    }

    for (const p of c.parts) {
      if (!p.functionResponse) continue;
      const given = p.functionResponse.id;
      const at = given ? pending.indexOf(given) : 0;
      const id = given || pending[0] || `call_${++n}`;
      if (at >= 0 && pending.length) pending.splice(at, 1);
      steps.push({
        type: "function_result",
        call_id: id,
        name: p.functionResponse.name ?? "",
        result: [{ type: "text", text: JSON.stringify(p.functionResponse.response ?? {}) }],
      });
    }
    if (text) {
      steps.push({ type: "user_input", content: [{ type: "text", text }] });
    }
  }

  return steps;
}

/** Converts Interactions API response `steps` back to Masroof `ChatContent`. */
export function fromGeminiSteps(steps: GeminiStep[] | undefined): ChatContent {
  const parts: ChatPart[] = [];
  for (const step of steps ?? []) {
    if (step.type === "thought") {
      const summaryText = (step.summary ?? [])
        .filter((b) => b.type === "text" && typeof b.text === "string" && b.text.length > 0)
        .map((b) => b.text)
        .join("");
      parts.push({
        thought: true,
        ...(step.signature ? { thoughtSignature: step.signature } : {}),
        ...(summaryText ? { text: summaryText } : {}),
      });
    } else if (step.type === "function_call") {
      parts.push({
        functionCall: {
          id: step.id,
          name: step.name,
          args: step.arguments ?? {},
        },
      });
    } else if (step.type === "model_output") {
      for (const block of step.content ?? []) {
        if (block.type === "text" && typeof block.text === "string" && block.text.length > 0) {
          parts.push({ text: block.text });
        }
      }
    }
  }
  return { role: "model", parts };
}

export type GeminiOptions = {
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  thinkingLevel?: "minimal" | "low" | "medium" | "high";
};

/**
 * Direct Google Gemini Interactions API (`v1`) client with automatic per-model fallback
 * across `models`. Returns null when `GEMINI_API_KEY` is missing or empty.
 */
export function createGeminiModel(
  env: NodeJS.ProcessEnv,
  models: string[],
  options: GeminiOptions = {},
): AgentModel | null {
  const rawApiKey = env.GEMINI_API_KEY?.trim();
  if (!rawApiKey) return null;
  const apiKey: string = rawApiKey;
  const baseURL = (env.GEMINI_BASE_URL?.trim() || DEFAULT_GEMINI_BASE_URL).replace(/\/$/, "");
  const maxTokens = options.maxTokens ?? MAX_OUTPUT_TOKENS;
  const temperature = options.temperature ?? 0;
  const timeoutMs = options.timeoutMs ?? GEMINI_TIMEOUT_MS;
  const thinkingLevel = options.thinkingLevel ?? "low";

  async function callWithModelFallback<T>(
    buildBody: (model: string) => Record<string, unknown>,
    extractResult: (json: GeminiInteractionResponse, model: string) => T,
  ): Promise<T> {
    const now = Date.now();
    const ready = models.filter((m) => now >= (modelCooldownUntil.get(`${apiKey}:${m}`) ?? 0));
    const attempts = ready.length > 0 ? [...ready, ...models.filter((m) => !ready.includes(m))] : [...models];

    let lastError: unknown;
    for (const model of attempts) {
      try {
        const res = await fetch(`${baseURL}/interactions`, {
          method: "POST",
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            "x-goog-api-key": apiKey,
            "content-type": "application/json",
          },
          body: JSON.stringify(buildBody(model)),
        });
        // The Gemini API does not use submitted data for training, and the request is not
        // retained beyond what the response needs. That is the counterpart to the provider
        // preference the OpenRouter path pins.
        if (!res.ok) {
          const err = Object.assign(
            new Error(`gemini ${model} ${res.status}: ${(await res.text()).slice(0, 200)}`),
            { status: res.status },
          );
          if (res.status === 401 || res.status === 403) throw err;
          throw err;
        }
        const json = (await res.json()) as GeminiInteractionResponse;
        if (json.status === "failed" || !Array.isArray(json.steps) || json.steps.length === 0) {
          throw new Error(`gemini ${model} failed: ${json.error?.message || json.status || "empty steps"}`);
        }
        return extractResult(json, model);
      } catch (err) {
        const status = (err as { status?: unknown })?.status;
        if (status === 401 || status === 403) throw err;
        modelCooldownUntil.set(`${apiKey}:${model}`, Date.now() + MODEL_COOLDOWN_MS);
        lastError = err;
        console.warn(
          `gemini model ${model} failed, trying fallback:`,
          err instanceof Error ? err.message.slice(0, 160) : typeof err,
        );
      }
    }
    throw lastError ?? new Error("gemini: all fallback models failed");
  }

  return {
    async chat(req) {
      return callWithModelFallback(
        (model) => ({
          model,
          store: false,
          system_instruction: req.systemInstruction,
          input: toGeminiSteps(req.contents),
          ...(req.tools.length > 0
            ? {
                tools: req.tools.map((t) => ({
                  type: "function",
                  name: t.name,
                  description: t.description,
                  parameters: stripUnsupportedSchemaKeywords(t.parameters),
                })),
              }
            : {}),
          generation_config: {
            temperature,
            max_output_tokens: maxTokens,
            thinking_level: thinkingLevel,
            ...(req.tools.length > 0 ? { tool_choice: req.toolMode === "none" ? "none" : "auto" } : {}),
          },
        }),
        (json, model) => {
          const content = fromGeminiSteps(json.steps);
          const hasOutput = content.parts.some(
            (p) => Boolean(p.functionCall) || (typeof p.text === "string" && !p.thought && p.text.length > 0),
          );
          if (!hasOutput) throw new Error(`gemini ${model}: empty chat output`);
          return content;
        },
      );
    },

    async generateJson(req) {
      return callWithModelFallback(
        (model) => ({
          model,
          store: false,
          system_instruction: req.systemInstruction,
          input: req.text,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: stripUnsupportedSchemaKeywords(req.responseJsonSchema),
          },
          generation_config: {
            temperature,
            max_output_tokens: maxTokens,
            thinking_level: thinkingLevel,
          },
        }),
        (json, model) => {
          const content = fromGeminiSteps(json.steps);
          const text = content.parts
            .filter((p) => typeof p.text === "string" && !p.thought)
            .map((p) => p.text)
            .join("");
          if (!text) throw new Error(`gemini ${model}: empty json output`);
          return text;
        },
      );
    },
  };
}

/** Direct Gemini answer/parse model chain, or null without `GEMINI_API_KEY`. */
export function getGeminiAgentModel(env: NodeJS.ProcessEnv = process.env): AgentModel | null {
  return createGeminiModel(env, geminiModelChain(env), { thinkingLevel: "low" });
}

/** Direct Gemini guard classifier model chain, or null without `GEMINI_API_KEY`. */
export function getGeminiGuardModel(env: NodeJS.ProcessEnv = process.env): AgentModel | null {
  return createGeminiModel(env, geminiGuardModelChain(env), {
    maxTokens: GUARD_MAX_OUTPUT_TOKENS,
    temperature: 0,
    timeoutMs: 3_000,
    thinkingLevel: "minimal",
  });
}
