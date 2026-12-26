import { describe, expect, it } from "vitest";
import { memoryConfirmation } from "./memory-action";

describe("memory confirmation", () => {
  it("submits only the reviewed text while preserving source information", () => {
    expect(memoryConfirmation({ kind: "memory_save", text: "Original", conversationId: "42" }, "  Prefers tea  "))
      .toEqual({ kind: "memory_save", text: "Prefers tea", conversationId: "42" });
    expect(memoryConfirmation({ kind: "memory_update", memoryId: "id", oldText: "Old", text: "New" }, "Edited"))
      .toEqual({ kind: "memory_update", memoryId: "id", oldText: "Old", text: "Edited" });
  });

  it("rejects empty and oversized edits and preserves destructive previews", () => {
    const save = { kind: "memory_save", text: "Tea" } as const;
    expect(memoryConfirmation(save, "  ")).toBeNull();
    expect(memoryConfirmation(save, "a".repeat(501))).toBeNull();
    const clear = { kind: "memory_clear" as const, count: 3, memoryIds: ["a", "b", "c"] };
    const remove = { kind: "memory_delete", memoryId: "id", text: "Tea" } as const;
    expect(memoryConfirmation(clear, "")).toEqual(clear);
    expect(memoryConfirmation(remove, "")).toEqual(remove);
  });
});
