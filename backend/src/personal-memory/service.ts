import type { Db } from "../db/types";
import type { NewPersonalMemory } from "./store";

export const MEMORY_TEXT_MAX = 500;
export function memoryText(text: string) {
  const value = text.trim();
  if (!value || value.length > MEMORY_TEXT_MAX) throw new Error("Invalid memory text");
  return value;
}

/** The assistant only receives approved, profile-owned memories while recall is enabled. */
export async function recallPersonalMemories(db: Db, userId: number) {
  const { enabled, memories } = await db.personalMemoryStore.list(userId);
  return enabled ? memories : [];
}

/** Call only after an explicit remember request or approval of a suggestion. */
export async function saveAssistantMemory(db: Db, userId: number, input: NewPersonalMemory & { source: "explicit" | "inferred" | "legacy" }) {
  const text = memoryText(input.text);
  return db.transaction(async (tx) => {
    if (!(await tx.personalMemoryStore.list(userId)).enabled) return null;
    return tx.personalMemoryStore.create(userId, { ...input, text });
  });
}
