import { describe, expect, it } from "vitest";
import type { AgentModel } from "./gemini";
import { fromOpenAIMessage, toOpenAIMessages, withFailover } from "./openrouter-agent";

const stub = (name: string, fail = false): AgentModel & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    async chat() {
      calls.push("chat");
      if (fail) throw new Error(`${name} down`);
      return { role: "model", parts: [{ text: name }] };
    },
    async generateJson() {
      calls.push("json");
      if (fail) throw new Error(`${name} down`);
      return `"${name}"`;
    },
  };
};
const req = { systemInstruction: "s", contents: [], tools: [], toolMode: "auto" as const };

describe("withFailover", () => {
  it("uses the primary while it works", async () => {
    const p = stub("p");
    const b = stub("b");
    expect((await withFailover(p, b).chat(req)).parts[0].text).toBe("p");
    expect(b.calls).toEqual([]);
  });

  it("switches to the backup on failure and stays there", async () => {
    const p = stub("p", true);
    const b = stub("b");
    const m = withFailover(p, b);
    expect((await m.chat(req)).parts[0].text).toBe("b");
    expect(await m.generateJson({ systemInstruction: "", parts: [], responseJsonSchema: {} })).toBe('"b"');
    expect(p.calls).toEqual(["chat"]);
  });

  it("returns the primary unchanged without a backup", () => {
    const p = stub("p");
    expect(withFailover(p, null)).toBe(p);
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
