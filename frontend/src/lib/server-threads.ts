import { apiFetch } from "./api";
import type { ChatMessage } from "./chat";
import type { ChatThread } from "./chat-history";
import type { PersonalMemory } from "@/store/api";

type ServerThread = { id: number; createdAt: number; updatedAt: number };
type ServerMessage = { role: "user" | "model"; text: string };

export type ThreadDeletionPreview = { conversationId: number; memories: PersonalMemory[]; token: string };

export async function previewThreadDeletion(id: number): Promise<ThreadDeletionPreview> {
  const res = await apiFetch(`/api/agent/threads/${id}/deletion-preview`);
  if (!res.ok) throw new Error("Could not preview conversation deletion");
  return await res.json() as ThreadDeletionPreview;
}

export async function deleteServerThread(id: number, token: string): Promise<
  { status: "deleted" } | { status: "changed"; preview: ThreadDeletionPreview }
> {
  const res = await apiFetch(`/api/agent/threads/${id}/delete`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }),
  });
  if (res.status === 409) return await res.json() as { status: "changed"; preview: ThreadDeletionPreview };
  if (!res.ok) throw new Error("Could not delete conversation");
  return { status: "deleted" };
}

export async function createServerThread(): Promise<number> {
  const res = await apiFetch("/api/agent/threads", { method: "POST" });
  if (!res.ok) throw new Error("Could not create conversation");
  const { id } = await res.json() as { id: number };
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid conversation");
  return id;
}

export async function listServerThreads(): Promise<ServerThread[]> {
  const res = await apiFetch("/api/agent/threads");
  if (!res.ok) throw new Error("Could not load conversations");
  return (await res.json() as { threads: ServerThread[] }).threads;
}

export async function readServerThread(id: number): Promise<ServerMessage[]> {
  const res = await apiFetch(`/api/agent/threads/${id}`);
  if (!res.ok) throw new Error("Could not load conversation");
  return (await res.json() as { messages: ServerMessage[] }).messages;
}

/** Only the new user turn crosses the boundary. The server owns conversation history. */
export function agentTurn(threadId: number, text: string, receiptAttached: boolean) {
  return { threadId, history: [{ role: "user" as const, text }], receiptAttached };
}

/** Reuse local card state only for the corresponding server-returned message. */
export function restoreServerMessages(messages: ServerMessage[], local: ChatMessage[] = []): ChatMessage[] {
  return messages.map((m, i) => {
    const cached = local[i];
    if (cached && cached.role === m.role && cached.text === m.text) return cached;
    return { id: `server-message-${i}`, role: m.role, text: m.text, evidenceIds: [] };
  });
}

export function mergeServerThreads(local: ChatThread[], remote: ServerThread[], fallback: string): ChatThread[] {
  const byServerId = new Map(local.filter((c) => c.serverThreadId !== undefined).map((c) => [c.serverThreadId, c]));
  const legacy = local.filter((c) => c.serverThreadId === undefined);
  const server = remote.map((r): ChatThread => {
    const cached = byServerId.get(r.id);
    return {
      id: cached?.id ?? `server:${r.id}`,
      serverThreadId: r.id,
      title: cached?.title ?? `${fallback} #${r.id}`,
      createdAt: r.createdAt * 1000,
      updatedAt: r.updatedAt * 1000,
      messages: cached?.messages ?? [],
      linkedTxnIds: cached?.linkedTxnIds ?? [],
    };
  });
  return [...legacy, ...server].sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Keep server-only rows in the history list when a device cache changes. */
export function updateThreadList(current: ChatThread[], stored: ChatThread[], fallback: string): ChatThread[] {
  const remote = new Map<number, ServerThread>();
  for (const c of [...current, ...stored]) {
    if (c.serverThreadId === undefined) continue;
    const previous = remote.get(c.serverThreadId);
    remote.set(c.serverThreadId, {
      id: c.serverThreadId,
      createdAt: c.createdAt / 1000,
      updatedAt: Math.max(previous?.updatedAt ?? 0, c.updatedAt / 1000),
    });
  }
  return mergeServerThreads(stored, [...remote.values()], fallback);
}
