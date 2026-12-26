import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "../../generated/prisma/client";
import type { MemorySource, NewPersonalMemory, PersonalMemory, PersonalMemoryStore } from "./store";
import { MemoryPausedError } from "./store";

type Client = PrismaClient | Prisma.TransactionClient;
const now = () => Math.floor(Date.now() / 1000);
const conversationNumber = (id: string) => /^\d{1,10}$/.test(id) && Number(id) > 0 ? Number(id) : null;
const include = { sources: { orderBy: { conversationId: "asc" as const } } };
type Row = { id: string; text: string; source: string; createdAt: number; updatedAt: number; sources: { conversationId: number }[] };
const toMemory = (row: Row): PersonalMemory => ({
  id: row.id, text: row.text, source: row.source as MemorySource,
  sources: row.sources.map((s) => ({ conversationId: String(s.conversationId) })),
  createdAt: row.createdAt, updatedAt: row.updatedAt,
});

export class PrismaPersonalMemoryStore implements PersonalMemoryStore {
  constructor(private readonly client: Client) {}

  async list(userId: number) {
    const [user, rows] = await Promise.all([
      this.client.user.findUnique({ where: { id: userId }, select: { personalMemoryEnabled: true } }),
      this.client.personalMemory.findMany({ where: { userId }, include, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    ]);
    return { enabled: user?.personalMemoryEnabled ?? false, memories: rows.map(toMemory) };
  }

  async setEnabled(userId: number, enabled: boolean) {
    await this.client.user.update({ where: { id: userId }, data: { personalMemoryEnabled: enabled } });
  }

  async create(userId: number, input: NewPersonalMemory) {
    // Creation runs in a transaction. Lock the profile against a concurrent pause.
    const users = await this.client.$queryRaw<{ enabled: boolean }[]>`
      SELECT personal_memory_enabled AS enabled FROM users WHERE id = ${userId} FOR UPDATE
    `;
    if (!users[0]?.enabled) throw new MemoryPausedError();
    const ids = [...new Set(input.conversationIds ?? [])].map(conversationNumber);
    if (ids.some((id) => id === null)) throw new Error("Invalid memory source");
    const owned = await this.client.conversation.findMany({
      where: { userId, id: { in: ids as number[] } }, select: { id: true },
    });
    if (owned.length !== ids.length) throw new Error("Invalid memory source");
    const timestamp = now();
    const row = await this.client.personalMemory.create({
      data: {
        id: randomUUID(), userId, text: input.text, source: input.source, createdAt: timestamp, updatedAt: timestamp,
        sources: { create: owned.map(({ id }) => ({ conversation: { connect: { id } } })) },
      }, include,
    });
    return toMemory(row);
  }

  async update(userId: number, id: string, text: string, independent = true) {
    // The caller uses a transaction so the source detachment and edit succeed together.
    const changed = await this.client.personalMemory.updateMany({
      where: { id, userId }, data: { text, ...(independent ? { source: "settings" } : {}), updatedAt: now() },
    });
    if (!changed.count) return null;
    if (independent) await this.client.personalMemorySource.deleteMany({ where: { memoryId: id } });
    const row = await this.client.personalMemory.findFirst({ where: { id, userId }, include });
    return row ? toMemory(row) : null;
  }

  async delete(userId: number, id: string) {
    return (await this.client.personalMemory.deleteMany({ where: { id, userId } })).count > 0;
  }

  async clear(userId: number) {
    await this.client.personalMemory.deleteMany({ where: { userId } });
  }

  async exclusiveToConversation(userId: number, conversationId: string) {
    const id = conversationNumber(conversationId);
    if (id === null) return [];
    const rows = await this.client.personalMemory.findMany({
      where: { userId, sources: { some: { conversationId: id }, every: { conversationId: id } } }, include,
    });
    return rows.map(toMemory);
  }

  async removeConversationSources(userId: number, conversationId: string) {
    const id = conversationNumber(conversationId);
    if (id === null) return;
    await this.client.personalMemory.deleteMany({
      where: { userId, sources: { some: { conversationId: id }, every: { conversationId: id } } },
    });
    await this.client.personalMemorySource.deleteMany({ where: { conversationId: id, memory: { userId } } });
  }
}
