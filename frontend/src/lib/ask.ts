/** Lifecycle of one save card. Saving is only entered by a tap, so a double tap cannot save twice. */
export type SaveCardState = "open" | "saving" | "saved" | "undone";
export type SaveCardEvent = "tap" | "ok" | "fail" | "undo" | "undoOk";

export function nextSaveState(s: SaveCardState, ev: SaveCardEvent): SaveCardState {
  switch (s) {
    case "open":
      return ev === "tap" ? "saving" : s;
    case "saving":
      return ev === "ok" ? "saved" : ev === "fail" ? "open" : s;
    case "saved":
      return ev === "undoOk" ? "undone" : s;
    case "undone":
      return s;
  }
}

export const EXAMPLE_PROMPT_KEYS = ["askExample1", "askExample2", "askExample3"] as const;
