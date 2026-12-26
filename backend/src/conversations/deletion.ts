import { createHash } from "node:crypto";
import type { Db } from "../db/types";
import type { PersonalMemory } from "../personal-memory/store";

type Channel = "web" | "telegram";
export type ConversationDeletionPreview = { conversationId: number; memories: PersonalMemory[]; token: string };

async function lockedPreview(db: Db, userId: number, channel: Channel, id: number): Promise<ConversationDeletionPreview | null> {
  if (!Number.isSafeInteger(id) || id < 1 || !(await db.telegramStore.lockConversationDeletion(userId, channel, id))) return null;
  const memories = (await db.personalMemoryStore.exclusiveToConversation(userId, String(id)))
    .sort((a, b) => a.id.localeCompare(b.id));
  const revision = await db.telegramStore.conversationDeletionRevision(userId, channel, id);
  const token = createHash("sha256").update(JSON.stringify([userId, channel, id, revision, memories])).digest("hex");
  return { conversationId: id, memories, token };
}

/** Only the authenticated owner's selected channel is eligible. */
export function previewConversationDeletion(db: Db, userId: number, channel: Channel, id: number) {
  return db.transaction((tx) => lockedPreview(tx, userId, channel, id));
}

/** Recheck the preview under lock and delete the thread and exclusive memories together. */
export function confirmConversationDeletion(db: Db, userId: number, channel: Channel, id: number, token: string) {
  return db.transaction(async (tx): Promise<
    { status: "deleted" | "not_found" } | { status: "changed"; preview: ConversationDeletionPreview }
  > => {
    const preview = await lockedPreview(tx, userId, channel, id);
    if (!preview) return { status: "not_found" };
    if (preview.token !== token) return { status: "changed", preview };
    await tx.personalMemoryStore.removeConversationSources(userId, String(id));
    if (!(await tx.telegramStore.deleteConversation(userId, channel, id))) throw new Error("Conversation not found");
    return { status: "deleted" };
  });
}
