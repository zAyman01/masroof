import { describe, expect, it } from "vitest";
import { EXAMPLE_PROMPT_KEYS, nextSaveState } from "./ask";

describe("nextSaveState", () => {
  it("tap opens a save", () => expect(nextSaveState("open", "tap")).toBe("saving"));
  it("a second tap while saving is ignored", () => expect(nextSaveState("saving", "tap")).toBe("saving"));
  it("ok finishes the save", () => expect(nextSaveState("saving", "ok")).toBe("saved"));
  it("fail returns to open so Save can be retried", () => expect(nextSaveState("saving", "fail")).toBe("open"));
  it("undo keeps the saved state until undoOk", () => {
    expect(nextSaveState("saved", "undo")).toBe("saved");
    expect(nextSaveState("saved", "undoOk")).toBe("undone");
  });
  it("undone is terminal", () => {
    for (const ev of ["tap", "ok", "fail", "undo", "undoOk"] as const) expect(nextSaveState("undone", ev)).toBe("undone");
  });
  it("ignores events that do not apply", () => {
    expect(nextSaveState("open", "ok")).toBe("open");
    expect(nextSaveState("open", "undo")).toBe("open");
    expect(nextSaveState("saved", "tap")).toBe("saved");
  });
});

describe("EXAMPLE_PROMPT_KEYS", () => {
  it("has three keys", () => expect(EXAMPLE_PROMPT_KEYS).toEqual(["askExample1", "askExample2", "askExample3"]));
});
