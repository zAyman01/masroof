import { beforeEach, describe, expect, it } from "vitest";
import {
  clearAllChats,
  deleteChat,
  getChat,
  linkTxnsToChat,
  loadChats,
  loadTxnChatMap,
  pruneServerChats,
  saveChat,
  unlinkTxnsFromChat,
} from "./chat-history";

function installMemoryStorage() {
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
    clear: () => {
      data.clear();
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
  Object.defineProperty(globalThis, "window", { value: { localStorage: storage }, configurable: true });
}

describe("chat-history", () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it("removes remotely deleted cached threads while retaining legacy and newly created chats", () => {
    const messages = [{ id: "u", role: "user" as const, text: "hello", evidenceIds: [] }];
    saveChat(1, { id: "legacy", messages });
    saveChat(1, { id: "removed", serverThreadId: 1, messages });
    saveChat(1, { id: "present", serverThreadId: 2, messages });
    saveChat(1, { id: "new", serverThreadId: 3, messages });
    expect(pruneServerChats(1, [1, 2], [2]).map((c) => c.id).sort()).toEqual(["legacy", "new", "present"]);
    expect(getChat(1, "removed")).toBeNull();
  });

  it("removes every stored thread on sign-out, for every account", () => {
    saveChat(1, { id: "c1", updatedAt: 100, messages: [{ id: "u1", role: "user", text: "one", evidenceIds: [] }] });
    saveChat(2, { id: "c2", updatedAt: 200, messages: [{ id: "u2", role: "user", text: "two", evidenceIds: [] }] });
    expect(loadChats(1)).toHaveLength(1);
    expect(loadChats(2)).toHaveLength(1);

    clearAllChats();

    expect(loadChats(1)).toHaveLength(0);
    expect(loadChats(2)).toHaveLength(0);
  });

  it("leaves unrelated storage keys alone", () => {
    saveChat(1, { id: "c1", updatedAt: 100, messages: [{ id: "u1", role: "user", text: "one", evidenceIds: [] }] });
    window.localStorage.setItem("masroof-theme", "dark");

    clearAllChats();

    expect(window.localStorage.getItem("masroof-theme")).toBe("dark");
  });

  it("saves, orders newest-first, and derives title from the first user message", () => {
    saveChat(1, {
      id: "c1",
      updatedAt: 100,
      messages: [{ id: "u1", role: "user", text: "  دفعت ٢٥٠   بنزين النهارده  ", evidenceIds: [] }],
    });
    saveChat(1, {
      id: "c2",
      updatedAt: 200,
      messages: [{ id: "u2", role: "user", text: "How much can I spend?", evidenceIds: [] }],
    });

    const list = loadChats(1);
    expect(list.map((c) => c.id)).toEqual(["c2", "c1"]);
    expect(list[1].title).toBe("دفعت ٢٥٠ بنزين النهارده");
    expect(getChat(1, "c1")?.id).toBe("c1");
    expect(loadChats(2)).toEqual([]);
  });

  it("links and unlinks transaction ids to chats and builds lookup map", () => {
    saveChat(7, {
      id: "chat-a",
      updatedAt: 100,
      messages: [{ id: "u1", role: "user", text: "spent 200", evidenceIds: [] }],
    });
    linkTxnsToChat(7, "chat-a", [42, 43]);
    expect(loadTxnChatMap(7)).toEqual({ 42: "chat-a", 43: "chat-a" });

    unlinkTxnsFromChat(7, "chat-a", [42]);
    expect(loadTxnChatMap(7)).toEqual({ 43: "chat-a" });

    deleteChat(7, "chat-a");
    expect(loadChats(7)).toEqual([]);
    expect(loadTxnChatMap(7)).toEqual({});
  });
});
