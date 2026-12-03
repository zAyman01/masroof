import { randomUUID } from "node:crypto";
import type { HistoryMessage } from "../ai/agent";
import type { TxnSource } from "../db/types";
import type { NewPendingDraft, PendingDraftPatch, PendingDraftRecord, TelegramLinkResult, TelegramStore } from "./store";

type ConversationMessage = { id: number; userId: number; role: HistoryMessage["role"]; channel: string; text: string; createdAt: number };
type TelegramLink = { userId: number; chatId: string; createdAt: number };
type LinkToken = { userId: number; tokenHash: string; expiresAt: number; usedAt: number | null; createdAt: number };

export class MemoryTelegramStore implements TelegramStore {
  private links: TelegramLink[] = [];
  private tokens: LinkToken[] = [];
  private messages: ConversationMessage[] = [];
  private updates = new Set<number>();
  private mediaGroups = new Set<string>();
  private pendingDrafts: PendingDraftRecord[] = [];
  private nextMessageId = 1;
  private nextPendingDraftId = 1;

  async findTelegramUserId(chatId: string): Promise<number | null> {
    return this.links.find((link) => link.chatId === chatId)?.userId ?? null;
  }

  async getTelegramLinkByUserId(userId: number): Promise<{ chatId: string; createdAt: number } | null> {
    const link = this.links.find((candidate) => candidate.userId === userId);
    return link ? { chatId: link.chatId, createdAt: link.createdAt } : null;
  }

  async createTelegramLinkToken(userId: number, tokenHash: string, expiresAt: number, nowSec: number): Promise<void> {
    this.tokens.push({ userId, tokenHash, expiresAt, usedAt: null, createdAt: nowSec });
  }

  async consumeTelegramLinkToken(tokenHash: string, nowSec: number): Promise<number | null> {
    const token = this.tokens.find((candidate) => candidate.tokenHash === tokenHash && candidate.usedAt === null && candidate.expiresAt > nowSec);
    if (!token) return null;
    token.usedAt = nowSec;
    return token.userId;
  }

  async linkTelegram(userId: number, chatId: string, nowSec: number): Promise<TelegramLinkResult> {
    const existing = this.links.find((link) => link.chatId === chatId);
    if (existing && existing.userId !== userId) return "conflict";
    this.links = this.links.filter((link) => link.userId !== userId || link.chatId === chatId);
    this.pendingDrafts = this.pendingDrafts.filter((draft) => draft.userId !== userId || draft.address === chatId);
    if (!existing) this.links.push({ userId, chatId, createdAt: nowSec });
    return "linked";
  }

  async unlinkTelegram(chatId: string): Promise<boolean> {
    const before = this.links.length;
    this.links = this.links.filter((link) => link.chatId !== chatId);
    return this.links.length !== before;
  }

  async unlinkTelegramByUserId(userId: number): Promise<boolean> {
    const before = this.links.length;
    this.links = this.links.filter((link) => link.userId !== userId);
    this.pendingDrafts = this.pendingDrafts.filter((draft) => draft.userId !== userId);
    return this.links.length !== before;
  }

  async appendConversationMessage(userId: number, role: HistoryMessage["role"], channel: string, text: string, nowSec: number): Promise<void> {
    this.messages.push({ id: this.nextMessageId++, userId, role, channel, text: text.slice(0, 2000), createdAt: nowSec });
  }

  async listConversationMessages(userId: number, limit: number): Promise<HistoryMessage[]> {
    return this.messages
      .filter((message) => message.userId === userId)
      .slice(-limit)
      .map((message) => ({ role: message.role, text: message.text }));
  }

  async claimTelegramMediaGroup(key: string, _nowSec: number): Promise<boolean> {
    if (this.mediaGroups.has(key)) return false;
    this.mediaGroups.add(key);
    return true;
  }

  async claimTelegramUpdate(updateId: number, _nowSec: number): Promise<boolean> {
    if (this.updates.has(updateId)) return false;
    this.updates.add(updateId);
    return true;
  }

  async getPendingDraft(userId: number, address: string): Promise<PendingDraftRecord | null> {
    return structuredClone(this.pendingDrafts.find((draft) => draft.userId === userId && draft.address === address) ?? null);
  }

  async addPendingEvidence(userId: number, address: string, evidenceId: number, maxImages: number, nowSec: number, source: TxnSource): Promise<PendingDraftRecord | null> {
    const pendingDraft = this.pendingDrafts.find((candidate) => candidate.userId === userId && candidate.address === address);
    if (!pendingDraft) {
      const created: PendingDraftRecord = {
        id: this.nextPendingDraftId++,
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
        editingDraftIndex: null,
        editingField: null,
        createdAt: nowSec,
        updatedAt: nowSec,
      };
      this.pendingDrafts.push(created);
      return structuredClone(created);
    }
    const isActive = (pendingDraft.status === "collecting" || pendingDraft.status === "open") && pendingDraft.expiresAt > nowSec;
    if (!isActive) {
      Object.assign(pendingDraft, {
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
        revision: pendingDraft.revision + 1,
        updatedAt: nowSec,
      });
      return structuredClone(pendingDraft);
    }
    if (pendingDraft.evidenceIds.includes(evidenceId)) return structuredClone(pendingDraft);
    if (pendingDraft.evidenceIds.length >= maxImages) return null;
    pendingDraft.evidenceIds.push(evidenceId);
    pendingDraft.revision++;
    pendingDraft.updatedAt = nowSec;
    return structuredClone(pendingDraft);
  }

  async savePendingDraft(draft: NewPendingDraft, nowSec: number): Promise<PendingDraftRecord> {
    const existing = this.pendingDrafts.find((candidate) => candidate.userId === draft.userId && candidate.address === draft.address);
    if (existing) {
      Object.assign(existing, {
        ...draft,
        revision: existing.revision + 1,
        editingDraftIndex: null,
        editingField: null,
        savedIds: [],
        deletedEntryIds: [],
        updatedAt: nowSec,
      });
      return structuredClone(existing);
    }
    const created: PendingDraftRecord = {
      ...structuredClone(draft),
      id: this.nextPendingDraftId++,
      savedIds: [],
      deletedEntryIds: [],
      revision: 0,
      editingDraftIndex: null,
      editingField: null,
      createdAt: nowSec,
      updatedAt: nowSec,
    };
    this.pendingDrafts.push(created);
    return structuredClone(created);
  }

  async updatePendingDraft(userId: number, address: string, patch: PendingDraftPatch, nowSec: number): Promise<PendingDraftRecord | null> {
    const pendingDraft = this.pendingDrafts.find((candidate) => candidate.userId === userId && candidate.address === address);
    if (!pendingDraft) return null;
    Object.assign(pendingDraft, structuredClone(patch), { revision: pendingDraft.revision + 1, updatedAt: nowSec });
    return structuredClone(pendingDraft);
  }

  async deletePendingDraft(userId: number, address: string): Promise<void> {
    this.pendingDrafts = this.pendingDrafts.filter((draft) => draft.userId !== userId || draft.address !== address);
  }
}
