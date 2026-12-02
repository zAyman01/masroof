import { describe, expect, it } from "vitest";
import {
  DEFAULT_GUARD_MODELS,
  DEFAULT_MODELS,
  fromOpenAIMessage,
  guardModelChain,
  modelChain,
  parseModelList,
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
