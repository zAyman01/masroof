import type { ChatMessage } from "./chat";

export type ChatThread = {
  id: string;
  /** Absent for device-local conversations created before server threads. */
  serverThreadId?: number;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
  linkedTxnIds: number[];
};

const MAX_THREADS = 50;
const TITLE_MAX = 70;

/** Every stored thread starts with this, followed by the account id. */
const CHAT_KEY_PREFIX = "masroof:chats:v1:";

function storageKey(userId: number): string {
  return `${CHAT_KEY_PREFIX}u${userId}`;
}

function getStorage(): Storage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function deriveTitle(messages: ChatMessage[], fallback: string): string {
  const firstUser = messages.find((m) => m.role === "user" && m.text.trim() !== "");
  if (!firstUser) return fallback;
  const clean = firstUser.text.trim().replace(/\s+/g, " ");
  const cps = Array.from(clean);
  return cps.length > TITLE_MAX ? `${cps.slice(0, TITLE_MAX - 1).join("")}…` : clean;
}

function writeThreads(userId: number, threads: ChatThread[]): ChatThread[] {
  const sorted = [...threads].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_THREADS);
  const store = getStorage();
  if (store) {
    try {
      store.setItem(storageKey(userId), JSON.stringify(sorted));
    } catch {
      // Ignore quota/storage failures so chat never breaks.
    }
  }
  return sorted;
}

/**
 * Removes every stored thread on this device, for every account.
 *
 * A thread holds the user's own financial conversation. On a shared device it would otherwise
 * still be readable after sign-out, because the service worker's no-private-data policy covers
 * the network cache and not localStorage. Signing out is the moment the user expects their
 * conversations to be gone.
 */
export function clearAllChats(): void {
  const store = getStorage();
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key && key.startsWith(CHAT_KEY_PREFIX)) keys.push(key);
    }
    for (const key of keys) store.removeItem(key);
  } catch {
    // Ignore storage failures so signing out never breaks.
  }
}

export function loadChats(userId: number): ChatThread[] {  const store = getStorage();
  if (!store) return [];
  try {
    const raw = store.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is ChatThread => Boolean(x && typeof x.id === "string" && Array.isArray(x.messages)))
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  } catch {
    return [];
  }
}

export function getChat(userId: number, chatId: string): ChatThread | null {
  return loadChats(userId).find((c) => c.id === chatId) ?? null;
}

export function saveChat(
  userId: number,
  thread: { id: string; serverThreadId?: number; title?: string; createdAt?: number; updatedAt?: number; messages: ChatMessage[]; linkedTxnIds?: number[] },
): ChatThread[] {
  const existing = loadChats(userId);
  const prev = existing.find((c) => c.id === thread.id);
  const now = thread.updatedAt ?? Date.now();
  const linked = Array.from(
    new Set([
      ...(prev?.linkedTxnIds ?? []),
      ...(thread.linkedTxnIds ?? []),
      ...thread.messages.flatMap((m) => (m.savedUndone ? [] : (m.savedIds ?? []))),
    ]),
  );
  const next: ChatThread = {
    id: thread.id,
    serverThreadId: thread.serverThreadId ?? prev?.serverThreadId,
    title: thread.title?.trim() || prev?.title || deriveTitle(thread.messages, "Chat"),
    createdAt: thread.createdAt ?? prev?.createdAt ?? now,
    updatedAt: now,
    messages: thread.messages,
    linkedTxnIds: linked,
  };
  return writeThreads(userId, [next, ...existing.filter((c) => c.id !== thread.id)]);
}

export function deleteChat(userId: number, chatId: string): ChatThread[] {
  const existing = loadChats(userId);
  return writeThreads(
    userId,
    existing.filter((c) => c.id !== chatId),
  );
}

/** Remove cached server threads absent from an authoritative server listing. */
export function pruneServerChats(userId: number, knownIds: number[], remoteIds: number[]): ChatThread[] {
  const known = new Set(knownIds);
  const remote = new Set(remoteIds);
  const existing = loadChats(userId);
  const retained = existing.filter((chat) =>
    chat.serverThreadId === undefined || !known.has(chat.serverThreadId) || remote.has(chat.serverThreadId),
  );
  return retained.length === existing.length ? existing : writeThreads(userId, retained);
}

export function linkTxnsToChat(userId: number, chatId: string, txnIds: number[]): ChatThread[] {
  if (txnIds.length === 0) return loadChats(userId);
  const existing = loadChats(userId);
  const target = existing.find((c) => c.id === chatId);
  if (!target) return existing;
  const linkedTxnIds = Array.from(new Set([...(target.linkedTxnIds ?? []), ...txnIds]));
  return writeThreads(
    userId,
    existing.map((c) => (c.id === chatId ? { ...c, linkedTxnIds, updatedAt: Math.max(c.updatedAt, Date.now()) } : c)),
  );
}

export function unlinkTxnsFromChat(userId: number, chatId: string, txnIds: number[]): ChatThread[] {
  if (txnIds.length === 0) return loadChats(userId);
  const drop = new Set(txnIds);
  const existing = loadChats(userId);
  return writeThreads(
    userId,
    existing.map((c) =>
      c.id === chatId ? { ...c, linkedTxnIds: (c.linkedTxnIds ?? []).filter((id) => !drop.has(id)) } : c,
    ),
  );
}

export function loadTxnChatMap(userId: number): Record<number, string> {
  const map: Record<number, string> = {};
  for (const chat of loadChats(userId)) {
    for (const id of chat.linkedTxnIds ?? []) {
      if (!(id in map)) map[id] = chat.id;
    }
    for (const m of chat.messages) {
      if (m.savedUndone) continue;
      for (const id of m.savedIds ?? []) {
        if (!(id in map)) map[id] = chat.id;
      }
    }
  }
  return map;
}
