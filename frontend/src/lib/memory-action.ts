import type { AgentAction } from "./actions";

export type MemoryAction = Extract<AgentAction, { kind: "memory_save" | "memory_update" | "memory_delete" | "memory_clear" }>;

export function memoryConfirmation(action: MemoryAction, draft: string): MemoryAction | null {
  if (action.kind === "memory_save" || action.kind === "memory_update") {
    const text = draft.trim();
    return text && text.length <= 500 ? { ...action, text } : null;
  }
  return action;
}
