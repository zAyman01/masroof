import { randomUUID } from "node:crypto";
import type { NewPersonalMemory, PersonalMemory, PersonalMemoryStore } from "./store";
import { MemoryPausedError } from "./store";

/** In-process adapter for offline tests. The source ownership check is supplied by the host. */
export class MemoryPersonalMemoryStore implements PersonalMemoryStore {
  private enabled = new Map<number, boolean>();
  private rows: { userId: number; memory: PersonalMemory }[] = [];

  constructor(private readonly ownsConversation: (userId: number, id: string) => boolean | Promise<boolean> = () => false) {}

  snapshot() { return structuredClone({ enabled: this.enabled, rows: this.rows }); }
  restore(snapshot: ReturnType<MemoryPersonalMemoryStore["snapshot"]>) {
    this.enabled = snapshot.enabled;
    this.rows = snapshot.rows;
  }

  async list(userId: number) {
    return {
      enabled: this.enabled.get(userId) ?? true,
      memories: structuredClone(this.rows.filter((r) => r.userId === userId).map((r) => r.memory)),
    };
  }

  async setEnabled(userId: number, enabled: boolean) { this.enabled.set(userId, enabled); }

  async create(userId: number, input: NewPersonalMemory) {
    if (this.enabled.get(userId) === false) throw new MemoryPausedError();
    const ids = [...new Set(input.conversationIds ?? [])];
    for (const id of ids) if (!(await this.ownsConversation(userId, id))) throw new Error("Invalid memory source");
    const time = Math.floor(Date.now() / 1000);
    const memory: PersonalMemory = {
      id: randomUUID(), text: input.text, source: input.source,
      sources: ids.map((conversationId) => ({ conversationId })), createdAt: time, updatedAt: time,
    };
    this.rows.push({ userId, memory });
    return structuredClone(memory);
  }

  async update(userId: number, id: string, text: string, independent = true) {
    const row = this.rows.find((r) => r.userId === userId && r.memory.id === id);
    if (!row) return null;
    Object.assign(row.memory, { text, updatedAt: Math.floor(Date.now() / 1000) });
    if (independent) Object.assign(row.memory, { source: "settings", sources: [] });
    return structuredClone(row.memory);
  }

  async delete(userId: number, id: string) {
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => r.userId !== userId || r.memory.id !== id);
    return before !== this.rows.length;
  }

  async clear(userId: number) { this.rows = this.rows.filter((r) => r.userId !== userId); }

  async exclusiveToConversation(userId: number, conversationId: string) {
    return structuredClone(this.rows.filter((r) => r.userId === userId && r.memory.sources.length === 1 &&
      r.memory.sources[0]?.conversationId === conversationId).map((r) => r.memory));
  }

  async removeConversationSources(userId: number, conversationId: string) {
    this.rows = this.rows.filter((r) => {
      if (r.userId !== userId || !r.memory.sources.some((s) => s.conversationId === conversationId)) return true;
      r.memory.sources = r.memory.sources.filter((s) => s.conversationId !== conversationId);
      return r.memory.sources.length > 0;
    });
  }
}
