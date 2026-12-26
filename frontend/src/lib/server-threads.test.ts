import { describe, expect, it } from "vitest";
import { agentTurn, mergeServerThreads, restoreServerMessages, updateThreadList } from "./server-threads";
import type { ChatThread } from "./chat-history";

const legacy: ChatThread = {
  id: "legacy",
  title: "Old chat",
  createdAt: 1000,
  updatedAt: 2000,
  messages: [{ id: "old", role: "user", text: "Private legacy debt", evidenceIds: [] }],
  linkedTxnIds: [],
};

describe("server conversations", () => {
  it("sends only the current user turn, including when a legacy chat is continued", () => {
    expect(agentTurn(7, "New question", false)).toEqual({
      threadId: 7,
      history: [{ role: "user", text: "New question" }],
      receiptAttached: false,
    });
  });

  it("preserves legacy chats separately from server threads and converts timestamps", () => {
    const chats = mergeServerThreads([legacy], [{ id: 7, createdAt: 3, updatedAt: 4 }], "Chat");
    expect(chats.map((c) => c.id)).toEqual(["server:7", "legacy"]);
    expect(chats[0]).toMatchObject({ serverThreadId: 7, createdAt: 3000, updatedAt: 4000 });
    expect(chats[1]).toEqual(legacy);
  });

  it("restores only server-returned messages and keeps matching local card state", () => {
    const cached = [{ id: "m", role: "model" as const, text: "Allowed", evidenceIds: [12] }];
    expect(restoreServerMessages([{ role: "model", text: "Allowed" }], cached)).toEqual(cached);
    expect(restoreServerMessages([{ role: "user", text: "Other" }], cached)).toEqual([
      { id: "server-message-0", role: "user", text: "Other", evidenceIds: [] },
    ]);
    expect(restoreServerMessages([], cached)).toEqual([]);
  });

  it("keeps other server conversations when a local chat changes", () => {
    const current = mergeServerThreads([legacy], [{ id: 7, createdAt: 3, updatedAt: 4 }], "Chat");
    const saved = { ...legacy, id: "new", serverThreadId: 8 };
    expect(updateThreadList(current, [legacy, saved], "Chat").map((c) => c.id)).toEqual(["server:7", "legacy", "new"]);
  });
});
