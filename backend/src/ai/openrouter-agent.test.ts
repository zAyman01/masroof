import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetGeminiModelCooldown } from "./gemini-agent";
import { MissingApiKeyError } from "./model";
import {
  DEFAULT_FREE_FALLBACK_MODELS,
  DEFAULT_GUARD_MODELS,
  DEFAULT_MODELS,
  createOpenRouterModel,
  fromOpenAIMessage,
  getGuardModel,
  getModel,
  guardModelChain,
  modelChain,
  parseModelList,
  resetPaidModelCooldown,
  toOpenAIMessages,
} from "./openrouter-agent";

describe("model chain", () => {
  it("uses the documented answer chain by default", () => {
    expect(modelChain({})).toEqual([...DEFAULT_MODELS]);
    expect(modelChain({})).toEqual([
      "anthropic/claude-haiku-5.5",
      "deepseek/deepseek-v4.1-flash",
      "baidu/ernie-5.5-flash-preview:free",
    ]);
  });

  it("uses the free guard model by default", () => {
    expect(guardModelChain({})).toEqual([...DEFAULT_GUARD_MODELS]);
  });

  it("splits, trims and drops empty overrides", () => {
    expect(modelChain({ OPENROUTER_MODELS: " a , b ,, " })).toEqual(["a", "b"]);
    expect(guardModelChain({ GUARD_MODEL: "cheap/model" })).toEqual(["cheap/model"]);
    expect(parseModelList(undefined, ["x"])).toEqual(["x"]);
    expect(parseModelList("   ", ["x"])).toEqual(["x"]);
  });
});

describe("OpenAI message mapping", () => {
  it("maps calls and responses, giving id-less calls matching ids", () => {
    const msgs = toOpenAIMessages("sys", [
      { role: "user", parts: [{ text: "how much?" }] },
      { role: "model", parts: [{ text: "thinking", thought: true }, { functionCall: { name: "month_summary", args: { a: 1 } } }] },
      { role: "user", parts: [{ functionResponse: { name: "month_summary", response: { ref: "t1" } } }] },
    ]);
    expect(msgs).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "how much?" },
      { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "month_summary", arguments: '{"a":1}' } }] },
      { role: "tool", tool_call_id: "call_1", content: '{"ref":"t1"}' },
    ]);
  });

  it("reads text and tool calls back", () => {
    expect(
      fromOpenAIMessage({ content: "hi", tool_calls: [{ id: "x", type: "function", function: { name: "f", arguments: '{"k":2}' } }] }),
    ).toEqual({ role: "model", parts: [{ text: "hi" }, { functionCall: { id: "x", name: "f", args: { k: 2 } } }] });
  });
});

describe("OpenRouter reasoning options", () => {
  it("omits reasoning when reasoningEffort is none (including guard model)", async () => {
    const payloads: Record<string, unknown>[] = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (_url, init) => {
      payloads.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      return new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    try {
      const guard = getGuardModel({ OPENROUTER_API_KEY: "test-key" });
      expect(guard).not.toBeNull();
      await guard!.generateJson({ systemInstruction: "s", text: "hi", responseJsonSchema: {} });

      const explicitNone = createOpenRouterModel({ OPENROUTER_API_KEY: "test-key" }, ["m"], { reasoningEffort: "none" })!;
      await explicitNone.generateJson({ systemInstruction: "s", text: "hi", responseJsonSchema: {} });

      const defaultClient = createOpenRouterModel({ OPENROUTER_API_KEY: "test-key" }, ["m"])!;
      await defaultClient.generateJson({ systemInstruction: "s", text: "hi", responseJsonSchema: {} });

      expect(payloads[0]).not.toHaveProperty("reasoning");
      expect(payloads[1]).not.toHaveProperty("reasoning");
      expect(payloads[2]).toHaveProperty("reasoning", { effort: "low" });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe("OpenRouter 402 free-model failover", () => {
  beforeEach(() => resetPaidModelCooldown());
  afterEach(() => resetPaidModelCooldown());

  it("retries with free-only fallback chain on 402 and remembers cooldown for subsequent calls", async () => {
    const requestedModels: string[][] = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { models: string[] };
      requestedModels.push(body.models);
      if (body.models.some((m) => !m.endsWith(":free"))) {
        return new Response(JSON.stringify({ error: { code: 402, message: "no credits" } }), { status: 402 });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: "free reply" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    try {
      const client = createOpenRouterModel({ OPENROUTER_API_KEY: "test-402-key" }, [...DEFAULT_MODELS])!;
      const first = await client.chat({ systemInstruction: "s", contents: [{ role: "user", parts: [{ text: "hi" }] }], tools: [], toolMode: "none" });
      expect(first.parts[0]?.text).toBe("free reply");

      const second = await client.chat({ systemInstruction: "s", contents: [{ role: "user", parts: [{ text: "hi again" }] }], tools: [], toolMode: "none" });
      expect(second.parts[0]?.text).toBe("free reply");

      expect(requestedModels).toEqual([
        [...DEFAULT_MODELS],
        [...DEFAULT_FREE_FALLBACK_MODELS].slice(0, 3),
        [...DEFAULT_FREE_FALLBACK_MODELS].slice(0, 3),
      ]);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("propagates 402 when caller specifies only paid models", async () => {
    const requestedModels: string[][] = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { models: string[] };
      requestedModels.push(body.models);
      return new Response("no credits", { status: 402 });
    }) as typeof fetch;

    try {
      const client = createOpenRouterModel({ OPENROUTER_API_KEY: "test-paid-only-key" }, ["anthropic/claude-haiku-5.5"])!;
      await expect(
        client.chat({ systemInstruction: "s", contents: [{ role: "user", parts: [{ text: "hi" }] }], tools: [], toolMode: "none" }),
      ).rejects.toMatchObject({ status: 402 });
      expect(requestedModels).toEqual([["anthropic/claude-haiku-5.5"]]);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe("OpenRouter -> Gemini cross-provider failover", () => {
  beforeEach(() => {
    resetPaidModelCooldown();
    resetGeminiModelCooldown();
  });
  afterEach(() => {
    resetPaidModelCooldown();
    resetGeminiModelCooldown();
  });

  it("falls back from OpenRouter to Gemini and across Gemini models when OpenRouter fails", async () => {
    const calls: string[] = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (url, init) => {
      const target = String(url);
      const body = JSON.parse(String(init?.body ?? "{}")) as { model?: string; models?: string[] };
      if (target.includes("openrouter.ai")) {
        calls.push(`openrouter:${(body.models ?? []).join(",")}`);
        return new Response("upstream rate limit", { status: 429 });
      }
      calls.push(`gemini:${body.model}`);
      if (body.model === "gemini-4-hydrogen") {
        return new Response("overloaded", { status: 503 });
      }
      return new Response(
        JSON.stringify({
          status: "completed",
          steps: [{ type: "model_output", content: [{ type: "text", text: "gemini backup ok" }] }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;

    try {
      const client = getModel({ OPENROUTER_API_KEY: "or-key", GEMINI_API_KEY: "gem-key" });
      const reply = await client.chat({
        systemInstruction: "s",
        contents: [{ role: "user", parts: [{ text: "hi" }] }],
        tools: [],
        toolMode: "none",
      });
      expect(reply.parts).toEqual([{ text: "gemini backup ok" }]);
      expect(calls).toEqual([
        `openrouter:${DEFAULT_MODELS.join(",")}`,
        "gemini:gemini-4-hydrogen",
        "gemini:gemini-3.5-flash-lite",
      ]);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("works standalone with only GEMINI_API_KEY and throws MissingApiKeyError with neither key", async () => {
    expect(() => getModel({})).toThrow(MissingApiKeyError);
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          status: "completed",
          steps: [{ type: "model_output", content: [{ type: "text", text: "standalone gemini" }] }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )) as typeof fetch;

    try {
      const client = getModel({ GEMINI_API_KEY: "gem-only" });
      const reply = await client.chat({
        systemInstruction: "s",
        contents: [{ role: "user", parts: [{ text: "hi" }] }],
        tools: [],
        toolMode: "none",
      });
      expect(reply.parts).toEqual([{ text: "standalone gemini" }]);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("falls back from OpenRouter guard to Gemini guard when OpenRouter guard fails", async () => {
    const calls: string[] = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (url, init) => {
      const target = String(url);
      const body = JSON.parse(String(init?.body ?? "{}")) as { model?: string; models?: string[] };
      if (target.includes("openrouter.ai")) {
        calls.push("openrouter-guard");
        return new Response("down", { status: 502 });
      }
      calls.push(`gemini-guard:${body.model}`);
      return new Response(
        JSON.stringify({
          status: "completed",
          steps: [
            {
              type: "model_output",
              content: [{ type: "text", text: '{"in_scope":true,"injection":false,"confidence":0.95,"reason":"money"}' }],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;

    try {
      const guard = getGuardModel({ OPENROUTER_API_KEY: "or-key", GEMINI_API_KEY: "gem-key" });
      expect(guard).not.toBeNull();
      const raw = await guard!.generateJson({ systemInstruction: "s", text: "spent 50", responseJsonSchema: {} });
      expect(JSON.parse(raw)).toMatchObject({ in_scope: true });
      expect(calls).toEqual(["openrouter-guard", "gemini-guard:gemini-3.1-flash-lite"]);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
