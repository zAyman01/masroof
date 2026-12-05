import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_GEMINI_GUARD_MODELS,
  DEFAULT_GEMINI_MODELS,
  createGeminiModel,
  fromGeminiSteps,
  geminiGuardModelChain,
  geminiModelChain,
  resetGeminiModelCooldown,
  stripUnsupportedSchemaKeywords,
  toGeminiSteps,
} from "./gemini-agent";

describe("Gemini model chains & schema helpers", () => {
  it("uses documented Gemini chains by default and supports env overrides", () => {
    expect(geminiModelChain({})).toEqual([...DEFAULT_GEMINI_MODELS]);
    expect(geminiGuardModelChain({})).toEqual([...DEFAULT_GEMINI_GUARD_MODELS]);
    expect(geminiModelChain({ GEMINI_MODELS: " gemini-4-neon , gemini-4-hydrogen " })).toEqual([
      "gemini-4-neon",
      "gemini-4-hydrogen",
    ]);
    expect(geminiModelChain({ GEMINI_MODEL: "gemini-3.8-flash" })).toEqual(["gemini-3.8-flash"]);
    expect(geminiGuardModelChain({ GEMINI_GUARD_MODELS: "gemini-3.1-flash-lite" })).toEqual(["gemini-3.1-flash-lite"]);
  });

  it("strips propertyOrdering recursively without mutating input", () => {
    const input = {
      type: "object",
      properties: {
        entries: {
          type: "array",
          items: {
            type: "object",
            properties: { amount: { type: "string" } },
            propertyOrdering: ["amount"],
          },
        },
      },
      propertyOrdering: ["entries"],
    };
    const cleaned = stripUnsupportedSchemaKeywords(input) as Record<string, unknown>;
    expect(cleaned).not.toHaveProperty("propertyOrdering");
    expect((cleaned as { properties: { entries: { items: Record<string, unknown> } } }).properties.entries.items).not.toHaveProperty(
      "propertyOrdering",
    );
    expect(input).toHaveProperty("propertyOrdering");
  });

  it("round-trips thoughtSignature, function calls/results, and model output", () => {
    const steps = toGeminiSteps([
      { role: "user", parts: [{ text: "how much?" }] },
      {
        role: "model",
        parts: [
          { thought: true, thoughtSignature: "sig_123" },
          { functionCall: { name: "spend_summary", args: { period: "month" } } },
        ],
      },
      {
        role: "user",
        parts: [{ functionResponse: { name: "spend_summary", response: { ref: "t1", output: { total: 500 } } } }],
      },
    ]);

    expect(steps).toEqual([
      { type: "user_input", content: [{ type: "text", text: "how much?" }] },
      { type: "thought", signature: "sig_123" },
      { type: "function_call", id: "call_1", name: "spend_summary", arguments: { period: "month" } },
      {
        type: "function_result",
        call_id: "call_1",
        name: "spend_summary",
        result: [{ type: "text", text: '{"ref":"t1","output":{"total":500}}' }],
      },
    ]);

    expect(
      fromGeminiSteps([
        { type: "thought", signature: "sig_abc", summary: [{ type: "text", text: "thinking" }] },
        { type: "function_call", id: "fc_1", name: "spend_summary", arguments: { period: "week" } },
        { type: "model_output", content: [{ type: "text", text: "Done." }] },
      ]),
    ).toEqual({
      role: "model",
      parts: [
        { thought: true, thoughtSignature: "sig_abc", text: "thinking" },
        { functionCall: { id: "fc_1", name: "spend_summary", args: { period: "week" } } },
        { text: "Done." },
      ],
    });
  });
});

describe("Gemini per-model fallback", () => {
  beforeEach(() => resetGeminiModelCooldown());
  afterEach(() => resetGeminiModelCooldown());

  it("falls back across Gemini models on 429/503/empty output and skips cooled-down models next call", async () => {
    const attemptedModels: string[] = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { model: string };
      attemptedModels.push(body.model);
      if (body.model === "gemini-4-hydrogen") {
        return new Response("rate limited", { status: 429 });
      }
      if (body.model === "gemini-3.5-flash-lite") {
        return new Response(JSON.stringify({ status: "completed", steps: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          status: "completed",
          steps: [{ type: "model_output", content: [{ type: "text", text: "from 3.1-flash-lite" }] }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;

    try {
      const client = createGeminiModel({ GEMINI_API_KEY: "gem-key-1" }, [...DEFAULT_GEMINI_MODELS])!;
      const first = await client.chat({
        systemInstruction: "sys",
        contents: [{ role: "user", parts: [{ text: "hi" }] }],
        tools: [],
        toolMode: "none",
      });
      expect(first.parts).toEqual([{ text: "from 3.1-flash-lite" }]);

      const second = await client.chat({
        systemInstruction: "sys",
        contents: [{ role: "user", parts: [{ text: "hi again" }] }],
        tools: [],
        toolMode: "none",
      });
      expect(second.parts).toEqual([{ text: "from 3.1-flash-lite" }]);

      expect(attemptedModels).toEqual([
        "gemini-4-hydrogen",
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
        "gemini-3.1-flash-lite",
      ]);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("fails immediately on 401/403 without trying other Gemini models", async () => {
    const attemptedModels: string[] = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { model: string };
      attemptedModels.push(body.model);
      return new Response("unauthorized", { status: 401 });
    }) as typeof fetch;

    try {
      const client = createGeminiModel({ GEMINI_API_KEY: "bad-gem-key" }, [...DEFAULT_GEMINI_MODELS])!;
      await expect(
        client.chat({
          systemInstruction: "sys",
          contents: [{ role: "user", parts: [{ text: "hi" }] }],
          tools: [],
          toolMode: "none",
        }),
      ).rejects.toMatchObject({ status: 401 });
      expect(attemptedModels).toEqual(["gemini-4-hydrogen"]);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("sends stateless Interactions response_format and falls back on generateJson errors", async () => {
    const requests: Record<string, unknown>[] = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      requests.push(body);
      if (body.model === "gemini-4-hydrogen") {
        return new Response("service unavailable", { status: 503 });
      }
      return new Response(
        JSON.stringify({
          status: "completed",
          steps: [{ type: "model_output", content: [{ type: "text", text: '{"entries":[]}' }] }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;

    try {
      const client = createGeminiModel({ GEMINI_API_KEY: "gem-json-key" }, [...DEFAULT_GEMINI_MODELS])!;
      const json = await client.generateJson({
        systemInstruction: "extract",
        text: "hello",
        responseJsonSchema: { type: "object", properties: {}, propertyOrdering: ["x"] },
      });
      expect(json).toBe('{"entries":[]}');
      expect(requests).toHaveLength(2);
      expect(requests[1]).toMatchObject({
        model: "gemini-3.5-flash-lite",
        store: false,
        system_instruction: "extract",
        input: "hello",
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: { type: "object", properties: {} },
        },
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
