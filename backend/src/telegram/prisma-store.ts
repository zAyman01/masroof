import { randomUUID } from "node:crypto";
import { Prisma, type PendingDraft as PendingDraftRow, type PrismaClient } from "../../generated/prisma/client";
import type { HistoryMessage } from "../ai/agent";
import type { Draft } from "../ai/postprocess";
import type { AgentAction } from "../ai/tools";
import type { TxnSource } from "../db/types";
import type { NewPendingDraft, PendingDraftPatch, PendingDraftRecord, TelegramLinkResult, TelegramStore } from "./store";

type TelegramClient = PrismaClient | Prisma.TransactionClient;

const toDrafts = (value: Prisma.JsonValue): Draft[] => (Array.isArray(value) ? (value as unknown as Draft[]) : []);
const toActions = (value: Prisma.JsonValue): AgentAction[] => (Array.isArray(value) ? (value as unknown as AgentAction[]) : []);
const toEvidenceIds = (value: Prisma.JsonValue): number[] =>
  Array.isArray(value) ? value.filter((id): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0) : [];

function toPendingDraft(row: PendingDraftRow): PendingDraftRecord {
  return {
    id: row.id,
    userId: row.userId,
    channel: "telegram",
    address: row.address,
    batchId: row.batchId,
    source: row.source as TxnSource,
    originalDrafts: toDrafts(row.originalDrafts),
    editedDrafts: toDrafts(row.editedDrafts),
    pendingActions: toActions(row.pendingActions),
    evidenceIds: toEvidenceIds(row.evidenceIds),
    savedIds: toEvidenceIds(row.savedIds),
    deletedEntryIds: toEvidenceIds(row.deletedEntryIds),
    revision: row.revision,
    status: row.status as PendingDraftRecord["status"],
    expiresAt: row.expiresAt,
    editingDraftIndex: row.editingDraftIndex,
    editingField: row.editingField,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PrismaTelegramStore implements TelegramStore {
  constructor(private readonly client: TelegramClient) {}

  async findTelegramUserId(chatId: string): Promise<number | null> {
    const link = await this.client.channelLink.findUnique({
      where: { channel_address: { channel: "telegram", address: chatId } },
      select: { userId: true },
    });
    return link?.userId ?? null;
  }

  async getTelegramLinkByUserId(userId: number): Promise<{ chatId: string; createdAt: number } | null> {
    const link = await this.client.channelLink.findFirst({
      where: { userId, channel: "telegram" },
      select: { address: true, createdAt: true },
    });
    return link ? { chatId: link.address, createdAt: link.createdAt } : null;
  }

  async createTelegramLinkToken(userId: number, tokenHash: string, expiresAt: number, nowSec: number): Promise<void> {
    await this.client.telegramLinkToken.create({ data: { userId, tokenHash, expiresAt, createdAt: nowSec } });
  }

  async consumeTelegramLinkToken(tokenHash: string, nowSec: number): Promise<number | null> {
    const consumed = await this.client.telegramLinkToken.updateMany({
      where: { tokenHash, usedAt: null, expiresAt: { gt: nowSec } },
      data: { usedAt: nowSec },
    });
    if (consumed.count !== 1) return null;
    const token = await this.client.telegramLinkToken.findUnique({ where: { tokenHash }, select: { userId: true } });
    return token?.userId ?? null;
  }

  async linkTelegram(userId: number, chatId: string, nowSec: number): Promise<TelegramLinkResult> {
    const existing = await this.client.channelLink.findUnique({
      where: { channel_address: { channel: "telegram", address: chatId } },
      select: { userId: true },
    });
    if (existing && existing.userId !== userId) return "conflict";
    await this.client.channelLink.deleteMany({
      where: { userId, channel: "telegram", address: { not: chatId } },
    });
    await this.client.pendingDraft.deleteMany({
      where: { userId, channel: "telegram", address: { not: chatId } },
    });
    await this.client.channelLink.upsert({
      where: { channel_address: { channel: "telegram", address: chatId } },
      create: { userId, channel: "telegram", address: chatId, createdAt: nowSec },
      update: {},
    });
    const linked = await this.client.channelLink.findUnique({
      where: { channel_address: { channel: "telegram", address: chatId } },
      select: { userId: true },
    });
    return linked?.userId === userId ? "linked" : "conflict";
  }

  async unlinkTelegram(chatId: string): Promise<boolean> {
    const removed = await this.client.channelLink.deleteMany({ where: { channel: "telegram", address: chatId } });
    return removed.count > 0;
  }

  async unlinkTelegramByUserId(userId: number): Promise<boolean> {
    const removed = await this.client.channelLink.deleteMany({ where: { userId, channel: "telegram" } });
    await this.client.pendingDraft.deleteMany({ where: { userId, channel: "telegram" } });
    return removed.count > 0;
  }

  async createConversation(userId: number, channel: "web" | "telegram", address: string | null, nowSec: number) {
    return this.client.conversation.create({ data: { userId, channel, address, createdAt: nowSec, updatedAt: nowSec }, select: { id: true, createdAt: true, updatedAt: true } });
  }

  async getConversation(userId: number, channel: "web" | "telegram", id: number) {
    return this.client.conversation.findFirst({ where: { id, userId, channel }, select: { id: true, createdAt: true, updatedAt: true } });
  }

  async lockConversationDeletion(userId: number, channel: "web" | "telegram", id: number) {
    const rows = await this.client.$queryRaw<{ id: number }[]>`
      SELECT id FROM conversations WHERE id = ${id} AND user_id = ${userId} AND channel = ${channel} FOR UPDATE
    `;
    if (!rows.length) return false;
    await this.client.$queryRaw`
      SELECT m.id FROM personal_memories m
      JOIN personal_memory_sources s ON s.memory_id = m.id
      WHERE m.user_id = ${userId} AND s.conversation_id = ${id}
      ORDER BY m.id FOR UPDATE OF m
    `;
    return true;
  }

  async deleteConversation(userId: number, channel: "web" | "telegram", id: number) {
    return (await this.client.conversation.deleteMany({ where: { id, userId, channel } })).count === 1;
  }

  async conversationDeletionRevision(userId: number, channel: "web" | "telegram", id: number) {
    const result = await this.client.conversationMessage.aggregate({
      where: { conversationId: id, conversation: { userId, channel } }, _max: { id: true },
    });
    return result._max.id ?? 0;
  }

  async listConversations(userId: number, channel: "web" | "telegram") {
    return this.client.conversation.findMany({ where: { userId, channel }, orderBy: { id: "desc" }, select: { id: true, createdAt: true, updatedAt: true } });
  }

  async getTelegramConversation(userId: number, address: string) {
    return this.client.conversation.findFirst({ where: { userId, channel: "telegram", address }, orderBy: { id: "desc" }, select: { id: true, createdAt: true, updatedAt: true } });
  }

  async appendConversationMessage(userId: number, channel: "web" | "telegram", id: number, role: HistoryMessage["role"], text: string, nowSec: number): Promise<void> {
    const owned = await this.client.conversation.updateMany({ where: { id, userId, channel }, data: { updatedAt: nowSec } });
    if (owned.count !== 1) throw new Error("Conversation not found");
    await this.client.conversationMessage.create({ data: { conversationId: id, role, channel, text: text.slice(0, 2000), createdAt: nowSec } });
  }

  async appendConversationTurn(userId: number, channel: "web" | "telegram", id: number, userText: string, modelText: string, nowSec: number): Promise<void> {
    const owned = await this.client.conversation.updateMany({ where: { id, userId, channel }, data: { updatedAt: nowSec } });
    if (owned.count !== 1) throw new Error("Conversation not found");
    await this.client.conversationMessage.createMany({ data: [
      { conversationId: id, role: "user", channel, text: userText.slice(0, 2000), createdAt: nowSec },
      { conversationId: id, role: "model", channel, text: modelText.slice(0, 2000), createdAt: nowSec },
    ] });
  }

  async listConversationMessages(userId: number, channel: "web" | "telegram", id: number, limit: number): Promise<HistoryMessage[]> {
    const rows = await this.client.conversationMessage.findMany({
      where: { conversationId: id, conversation: { userId, channel }, role: { in: ["user", "model"] } },
      orderBy: { id: "desc" }, take: limit, select: { role: true, text: true },
    });
    return rows.reverse().map((row) => ({ role: row.role as HistoryMessage["role"], text: row.text }));
  }

  async claimTelegramMediaGroup(key: string, nowSec: number): Promise<boolean> {
    const inserted = await this.client.telegramMediaGroup.createMany({ data: { key, createdAt: nowSec }, skipDuplicates: true });
    return inserted.count === 1;
  }

  async claimTelegramUpdate(updateId: number, nowSec: number): Promise<boolean> {
    const inserted = await this.client.telegramUpdate.createMany({ data: { updateId, processedAt: nowSec }, skipDuplicates: true });
    return inserted.count === 1;
  }

  async getPendingDraft(userId: number, address: string): Promise<PendingDraftRecord | null> {
    const row = await this.client.pendingDraft.findUnique({
      where: { pending_drafts_user_channel_address_uq: { userId, channel: "telegram", address } },
    });
    return row ? toPendingDraft(row) : null;
  }

  async addPendingEvidence(userId: number, address: string, evidenceId: number, maxImages: number, nowSec: number, source: TxnSource): Promise<PendingDraftRecord | null> {
    const key = { pending_drafts_user_channel_address_uq: { userId, channel: "telegram" as const, address } };
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await this.client.pendingDraft.findUnique({ where: key });
      if (!current) {
        const inserted = await this.client.pendingDraft.createMany({
          data: {
            userId,
            channel: "telegram",
            address,
            batchId: randomUUID(),
            source,
            originalDrafts: [],
            editedDrafts: [],
            pendingActions: [],
            evidenceIds: [evidenceId],
            savedIds: [],
            deletedEntryIds: [],
            revision: 0,
            status: "collecting",
            expiresAt: nowSec + 24 * 60 * 60,
            createdAt: nowSec,
            updatedAt: nowSec,
          },
          skipDuplicates: true,
        });
        if (inserted.count === 1) return this.getPendingDraft(userId, address);
        continue;
      }
      const isActive = (current.status === "collecting" || current.status === "open") && current.expiresAt > nowSec;
      if (!isActive) {
        const reset = await this.client.pendingDraft.updateMany({
          where: { id: current.id, revision: current.revision },
          data: {
            batchId: randomUUID(),
            source,
            originalDrafts: [],
            editedDrafts: [],
            pendingActions: [],
            evidenceIds: [evidenceId],
            savedIds: [],
            deletedEntryIds: [],
            status: "collecting",
            expiresAt: nowSec + 24 * 60 * 60,
            editingDraftIndex: null,
            editingField: null,
            revision: current.revision + 1,
            updatedAt: nowSec,
          },
        });
        if (reset.count === 1) {
          const row = await this.client.pendingDraft.findUnique({ where: { id: current.id } });
          return row ? toPendingDraft(row) : null;
        }
        continue;
      }
      const evidenceIds = toEvidenceIds(current.evidenceIds);
      if (evidenceIds.includes(evidenceId)) return toPendingDraft(current);
      if (evidenceIds.length >= maxImages) return null;
      const changed = await this.client.pendingDraft.updateMany({
        where: { id: current.id, revision: current.revision },
        data: { evidenceIds: [...evidenceIds, evidenceId], revision: current.revision + 1, updatedAt: nowSec },
      });
      if (changed.count === 1) {
        const row = await this.client.pendingDraft.findUnique({ where: { id: current.id } });
        return row ? toPendingDraft(row) : null;
      }
    }
    return null;
  }

  async savePendingDraft(draft: NewPendingDraft, nowSec: number): Promise<PendingDraftRecord> {
    const row = await this.client.pendingDraft.upsert({
      where: { pending_drafts_user_channel_address_uq: { userId: draft.userId, channel: "telegram", address: draft.address } },
      create: {
        userId: draft.userId,
        channel: "telegram",
        address: draft.address,
        batchId: draft.batchId,
        source: draft.source,
        originalDrafts: draft.originalDrafts as unknown as Prisma.InputJsonValue,
        editedDrafts: draft.editedDrafts as unknown as Prisma.InputJsonValue,
        pendingActions: draft.pendingActions as unknown as Prisma.InputJsonValue,
        evidenceIds: draft.evidenceIds as unknown as Prisma.InputJsonValue,
        savedIds: [],
        deletedEntryIds: [],
        revision: 0,
        status: draft.status,
        expiresAt: draft.expiresAt,
        createdAt: nowSec,
        updatedAt: nowSec,
      },
      update: {
        batchId: draft.batchId,
        source: draft.source,
        originalDrafts: draft.originalDrafts as unknown as Prisma.InputJsonValue,
        editedDrafts: draft.editedDrafts as unknown as Prisma.InputJsonValue,
        pendingActions: draft.pendingActions as unknown as Prisma.InputJsonValue,
        evidenceIds: draft.evidenceIds as unknown as Prisma.InputJsonValue,
        status: draft.status,
        expiresAt: draft.expiresAt,
        editingDraftIndex: null,
        editingField: null,
        savedIds: [],
        deletedEntryIds: [],
        revision: { increment: 1 },
        updatedAt: nowSec,
      },
    });
    return toPendingDraft(row);
  }

  async updatePendingDraft(userId: number, address: string, patch: PendingDraftPatch, nowSec: number): Promise<PendingDraftRecord | null> {
    const current = await this.client.pendingDraft.findUnique({ where: { pending_drafts_user_channel_address_uq: { userId, channel: "telegram", address } } });
    if (!current) return null;
    const changed = await this.client.pendingDraft.updateMany({
      where: { id: current.id, revision: current.revision },
      data: {
        ...(patch.editedDrafts === undefined ? {} : { editedDrafts: patch.editedDrafts as unknown as Prisma.InputJsonValue }),
        ...(patch.pendingActions === undefined ? {} : { pendingActions: patch.pendingActions as unknown as Prisma.InputJsonValue }),
        ...(patch.evidenceIds === undefined ? {} : { evidenceIds: patch.evidenceIds as unknown as Prisma.InputJsonValue }),
        ...(patch.savedIds === undefined ? {} : { savedIds: patch.savedIds as unknown as Prisma.InputJsonValue }),
        ...(patch.deletedEntryIds === undefined ? {} : { deletedEntryIds: patch.deletedEntryIds as unknown as Prisma.InputJsonValue }),
        ...(patch.status === undefined ? {} : { status: patch.status }),
        ...(patch.expiresAt === undefined ? {} : { expiresAt: patch.expiresAt }),
        ...(patch.editingDraftIndex === undefined ? {} : { editingDraftIndex: patch.editingDraftIndex }),
        ...(patch.editingField === undefined ? {} : { editingField: patch.editingField }),
        revision: current.revision + 1,
        updatedAt: nowSec,
      },
    });
    if (changed.count !== 1) return null;
    const row = await this.client.pendingDraft.findUnique({ where: { id: current.id } });
    return row ? toPendingDraft(row) : null;
  }

  async deletePendingDraft(userId: number, address: string): Promise<void> {
    await this.client.pendingDraft.deleteMany({ where: { userId, channel: "telegram", address } });
  }
}

