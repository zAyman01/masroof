import { GoogleGenAI } from "@google/genai";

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

/** `GEMINI_API_KEY` is empty or missing. API routes map this to HTTP 503. */
export class MissingApiKeyError extends Error {
  constructor() {
    super("GEMINI_API_KEY not set");
    this.name = "MissingApiKeyError";
  }
}

const DEFAULT_MODEL = "gemini-flash-latest";

/**
 * A Gemini-backed `ModelClient`, configured from `GEMINI_API_KEY` and `GEMINI_MODEL`
 * (default `gemini-flash-latest`). Throws `MissingApiKeyError` when the key is empty.
 * Replies are JSON (`responseMimeType: application/json`) constrained by the request's schema.
 */
export function getModel(env: NodeJS.ProcessEnv = process.env): ModelClient {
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
  };
}
