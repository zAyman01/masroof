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

/** One part of a chat turn. Model parts are kept verbatim so function calls round-trip. */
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

/** `OPENROUTER_API_KEY` is empty or missing. API routes map this to HTTP 503. */
export class MissingApiKeyError extends Error {
  constructor() {
    super("OPENROUTER_API_KEY not set");
    this.name = "MissingApiKeyError";
  }
}
