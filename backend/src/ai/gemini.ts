import { FunctionCallingConfigMode, GoogleGenAI, type Content } from "@google/genai";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { ChatGoogle } from "@langchain/google";
import { getOpenRouterAgentModel, withFailover } from "./openrouter-agent";

/** One part of the user turn: text, or base64 inline media. */
export type ModelPart = { text: string } | { inlineData: { data: string; mimeType: string } };

export type ModelRequest = {
  /** Fixed instructions. Never contains user content. */
  systemInstruction: string;
  /** The user turn: the data to extract from. */
  parts: ModelPart[];
  /** JSON Schema the reply must follow. */
  responseJsonSchema: unknown;
};

/** The seam tests replace: send one request, get the model's raw JSON text back. */
export interface ModelClient {
  generateJson(req: ModelRequest): Promise<string>;
}

/** One part of a chat turn. Model parts are kept verbatim (including `thoughtSignature`) and sent back as-is. */
export type ChatPart = {
  text?: string;
  /** True for model thought summaries; never shown to the user. */
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { id?: string; name?: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name?: string; response?: Record<string, unknown> };
};

export type ChatContent = { role: "user" | "model"; parts: ChatPart[] };

/** A function the model may call. `parameters` is a plain JSON Schema object. */
export type ToolDeclaration = { name: string; description: string; parameters: Record<string, unknown> };

export type ChatRequest = {
  /** Fixed instructions. Never contains user content. */
  systemInstruction: string;
  contents: ChatContent[];
  tools: ToolDeclaration[];
  /** `none` forbids function calls (forces a text answer). */
  toolMode: "auto" | "none";
};

/** The function-calling seam tests replace: one model turn in, the model's content back. */
export interface ChatClient {
  chat(req: ChatRequest): Promise<ChatContent>;
}

/** What the agent needs: chat with tools, plus structured JSON for the `parse_entries` tool. */
export type AgentModel = ModelClient & ChatClient;

/** `GEMINI_API_KEY` is empty or missing. API routes map this to HTTP 503. */
export class MissingApiKeyError extends Error {
  constructor() {
    super("GEMINI_API_KEY not set");
    this.name = "MissingApiKeyError";
  }
}

const DEFAULT_MODEL = "gemini-3.5-flash";
/** One Gemini attempt, no SDK retries: an overloaded model (503) fails fast and the backup answers. */
const GEMINI_TIMEOUT_MS = 15_000;

function toLangChainContent(parts: ModelPart[]) {
  return parts.map((p) =>
    "text" in p
      ? { type: "text" as const, text: p.text }
      : {
          type: "file" as const,
          mimeType: p.inlineData.mimeType,
          data: p.inlineData.data,
        },
  );
}

/**
 * The agent model: Gemini, failing over to OpenRouter (`OPENROUTER_API_KEY`) when a Gemini call
 * errors or times out; OpenRouter alone when only its key is set. Throws `MissingApiKeyError` with neither.
 *
 * - `generateJson` uses LangChain `ChatGoogle` structured output (JSON schema), satisfying the
 *   backend LangChain integration while keeping parser behavior deterministic.
 * - `chat` uses the @google/genai SDK to preserve raw model parts verbatim, including
 *   `thoughtSignature`, which Gemini tool-calling turns require.
 */
export function getModel(env: NodeJS.ProcessEnv = process.env): AgentModel {
  const backup = getOpenRouterAgentModel(env);
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    if (backup) return backup;
    throw new MissingApiKeyError();
  }
  return withFailover(getGeminiModel(apiKey, env), backup, (e) =>
    console.warn("gemini failed, using openrouter:", e instanceof Error ? e.message.slice(0, 160) : typeof e),
  );
}

function getGeminiModel(apiKey: string, env: NodeJS.ProcessEnv): AgentModel {
  const model = env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: GEMINI_TIMEOUT_MS, retryOptions: { attempts: 1 } } });
  const lc = new ChatGoogle({ model, apiKey, temperature: 0, maxRetries: 0 });

  return {
    async generateJson(req) {
      const structured = lc.withStructuredOutput(
        req.responseJsonSchema as Record<string, unknown>,
        { method: "jsonSchema", name: "masroof_parse" },
      );
      const msg = new HumanMessage({ content: toLangChainContent(req.parts) as any });
      const result = await structured.invoke([new SystemMessage(req.systemInstruction), msg], {
        signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
      });
      return typeof result === "string" ? result : JSON.stringify(result);
    },

    async chat(req) {
      const res = await ai.models.generateContent({
        model,
        contents: req.contents as Content[],
        config: {
          systemInstruction: req.systemInstruction,
          tools: [
            {
              functionDeclarations: req.tools.map((t) => ({
                name: t.name,
                description: t.description,
                parametersJsonSchema: t.parameters,
              })),
            },
          ],
          toolConfig: {
            functionCallingConfig: {
              mode: req.toolMode === "none" ? FunctionCallingConfigMode.NONE : FunctionCallingConfigMode.AUTO,
            },
          },
        },
      });
      const parts = res.candidates?.[0]?.content?.parts ?? [];
      return { role: "model", parts: parts as ChatPart[] };
    },
  };
}
