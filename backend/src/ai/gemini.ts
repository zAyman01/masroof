import { FunctionCallingConfigMode, GoogleGenAI, type Content } from "@google/genai";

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

/**
 * A Gemini-backed `ModelClient`, configured from `GEMINI_API_KEY` and `GEMINI_MODEL`
 * (default `gemini-3.5-flash`). Throws `MissingApiKeyError` when the key is empty.
 * `generateJson` replies are JSON (`responseMimeType: application/json`) constrained by the request's
 * schema. `chat` uses function calling; the model's parts come back verbatim so thought signatures
 * survive the next turn.
 */
export function getModel(env: NodeJS.ProcessEnv = process.env): AgentModel {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new MissingApiKeyError();
  const model = env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const ai = new GoogleGenAI({ apiKey });
  return {
    async generateJson(req) {
      const res = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: req.parts }],
        config: {
          systemInstruction: req.systemInstruction,
          responseMimeType: "application/json",
          responseJsonSchema: req.responseJsonSchema,
          temperature: 0,
        },
      });
      return res.text ?? "";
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
