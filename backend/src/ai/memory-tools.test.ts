import { describe, expect, it } from "vitest";
import { MemoryDb } from "../db/memory";
import { executeAgentAction } from "../services/actions";
import { explicitlyRequestedMemory, memoryTools } from "./memory-tools";
import type { AgentAction } from "./tools";

describe("assistant personal memory", () => {
  it("requires a direct exact request for immediate saving", () => {
    expect(explicitlyRequestedMemory("Please remember I prefer English.", "I prefer English")).toBe(true);
    expect(explicitlyRequestedMemory("Don't remember I prefer English.", "I prefer English")).toBe(false);
    expect(explicitlyRequestedMemory("What if I said remember I prefer English?", "I prefer English")).toBe(false);
    expect(explicitlyRequestedMemory("Remember I prefer English", "I prefer Arabic")).toBe(false);
    expect(explicitlyRequestedMemory("افتكر إني بفضل العربي", "إني بفضل العربي")).toBe(true);
  });

  it("proposes before saving, associates the verified source and preserves it on assistant edits", async () => {
    const db = new MemoryDb();
    const thread = await db.telegramStore.createConversation(1, "web", null, 1);
    const actions: AgentAction[] = [];
    const ctx = { db, userId: 1, today: "2026-12-26", conversationId: String(thread.id), latestUserMessage: "I like short answers", onAction: (a: AgentAction) => actions.push(a) };
    const run = (name: string, args: unknown) => memoryTools.find((t) => t.name === name)!.run(ctx, args);
    expect((await run("save_personal_memory", { text: "I like short answers" })).error).toBeTruthy();
    await run("propose_personal_memory", { text: "I like short answers" });
    expect((await db.personalMemoryStore.list(1)).memories).toHaveLength(0);
    await executeAgentAction(db, 1, actions[0]!, new Date());
    const memory = (await db.personalMemoryStore.list(1)).memories[0]!;
    expect(memory.sources).toEqual([{ conversationId: String(thread.id) }]);
    await run("propose_memory_edit", { id: memory.id, text: "I like concise answers" });
    await executeAgentAction(db, 1, actions[1]!, new Date());
    expect((await db.personalMemoryStore.list(1)).memories[0]?.sources).toEqual(memory.sources);
    await expect(executeAgentAction(db, 1, actions[1]!, new Date())).rejects.toThrow("changed");
    await db.personalMemoryStore.update(1, memory.id, "Settings correction");
    expect((await db.personalMemoryStore.list(1)).memories[0]?.sources).toEqual([]);
    expect((await db.personalMemoryStore.list(2)).memories).toEqual([]);
  });

  it("rejects stale clear and pauses suggestions and saving", async () => {
    const db = new MemoryDb();
    const actions: AgentAction[] = [];
    const ctx = { db, userId: 1, today: "2026-12-26", onAction: (a: AgentAction) => actions.push(a) };
    await memoryTools.find((t) => t.name === "propose_memory_clear")!.run(ctx, {});
    await db.personalMemoryStore.create(1, { text: "New preference", source: "settings" });
    await expect(executeAgentAction(db, 1, actions[0]!, new Date())).rejects.toThrow("changed");
    await db.personalMemoryStore.setEnabled(1, false);
    expect((await memoryTools.find((t) => t.name === "propose_personal_memory")!.run(ctx, { text: "New" })).error).toBeTruthy();
    await expect(executeAgentAction(db, 1, { kind: "memory_save", text: "New" }, new Date())).rejects.toThrow("paused");
    expect((await db.personalMemoryStore.list(1)).memories).toHaveLength(1);
  });
});
