import { ChatOpenAI } from "@langchain/openai";

const DEFAULT_BASE_URL = "https://openrouter.ai/api/v1";
const DEFAULT_THINKING_MODEL = "deepseek/deepseek-r1";

/** OpenRouter API key missing. Routes/features that require it can map this to 503. */
export class MissingOpenRouterKeyError extends Error {
  constructor() {
    super("OPENROUTER_API_KEY not set");
    this.name = "MissingOpenRouterKeyError";
  }
}

export type OpenRouterThinkingOptions = {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  /** Forward OpenRouter reasoning options when supported by the selected model. */
  reasoningEffort?: "low" | "medium" | "high";
};

/**
 * LangChain chat model backed by OpenRouter's OpenAI-compatible API.
 * Use this for reasoning/thinking tasks; keep deterministic money math in code/tools.
 */
export function getOpenRouterThinkingModel(
  env: NodeJS.ProcessEnv = process.env,
  opts: OpenRouterThinkingOptions = {},
) {
  const apiKey = env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) throw new MissingOpenRouterKeyError();

  const model = opts.model ?? (env.OPENROUTER_THINKING_MODEL?.trim() || DEFAULT_THINKING_MODEL);
  const baseURL = env.OPENROUTER_BASE_URL?.trim() || DEFAULT_BASE_URL;

  return new ChatOpenAI({
    apiKey,
    model,
    temperature: opts.temperature ?? 0,
    maxTokens: opts.maxTokens,
    configuration: {
      baseURL,
      defaultHeaders: {
        "HTTP-Referer": env.OPENROUTER_APP_URL?.trim() || "https://masroof.local",
        "X-Title": env.OPENROUTER_APP_NAME?.trim() || "Masroof",
      },
    },
    // OpenRouter accepts reasoning params on compatible models; passed through modelKwargs.
    ...(opts.reasoningEffort
      ? { modelKwargs: { reasoning: { effort: opts.reasoningEffort } } }
      : {}),
  });
}
