import { randomUUID } from "node:crypto";
import type { HistoryMessage } from "../ai/agent";
import type { TxnSource } from "../db/types";
import type { NewPendingDraft, PendingDraftPatch, PendingDraftRecord, TelegramLinkResult, TelegramStore } from "./store";

type ConversationMessage = { id: number; conversationId: number; userId: number; role: HistoryMessage["role"]; channel: string; text: string; createdAt: number };
type TelegramLink = { userId: number; chatId: string; createdAt: number };
type LinkToken = { userId: number; tokenHash: string; expiresAt: number; usedAt: number | null; createdAt: number };

export class MemoryTelegramStore implements TelegramStore {
  private links: TelegramLink[] = [];
  private tokens: LinkToken[] = [];
  private messages: ConversationMessage[] = [];
  private conversations: { id: number; userId: number; channel: "web" | "telegram"; address: string | null; createdAt: number; updatedAt: number }[] = [];
  private nextConversationId = 1;
  private updates = new Set<number>();
  private mediaGroups = new Set<string>();
  private pendingDrafts: PendingDraftRecord[] = [];
  private nextMessageId = 1;
  private nextPendingDraftId = 1;

  snapshot() {
    return structuredClone({ conversations: this.conversations, messages: this.messages, nextConversationId: this.nextConversationId, nextMessageId: this.nextMessageId });
  }

  restore(snapshot: ReturnType<MemoryTelegramStore["snapshot"]>) {
    Object.assign(this, snapshot);
  }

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

  async createConversation(userId: number, channel: "web" | "telegram", address: string | null, nowSec: number) {
    const row = { id: this.nextConversationId++, userId, channel, address, createdAt: nowSec, updatedAt: nowSec };
    this.conversations.push(row);
    return { id: row.id, createdAt: nowSec, updatedAt: nowSec };
  }

  async getConversation(userId: number, channel: "web" | "telegram", id: number) {
    const row = this.conversations.find((c) => c.id === id && c.userId === userId && c.channel === channel);
    return row ? { id: row.id, createdAt: row.createdAt, updatedAt: row.updatedAt } : null;
  }

  async lockConversationDeletion(userId: number, channel: "web" | "telegram", id: number) {
    return !!(await this.getConversation(userId, channel, id));
  }

  async deleteConversation(userId: number, channel: "web" | "telegram", id: number) {
    const index = this.conversations.findIndex((c) => c.id === id && c.userId === userId && c.channel === channel);
    if (index < 0) return false;
    this.conversations.splice(index, 1);
    this.messages = this.messages.filter((m) => m.conversationId !== id);
    return true;
  }

  async conversationDeletionRevision(userId: number, channel: "web" | "telegram", id: number) {
    if (!(await this.getConversation(userId, channel, id))) return 0;
    return this.messages.reduce((max, message) => message.conversationId === id ? Math.max(max, message.id) : max, 0);
  }

  async listConversations(userId: number, channel: "web" | "telegram") {
    return this.conversations.filter((c) => c.userId === userId && c.channel === channel).reverse()
      .map(({ id, createdAt, updatedAt }) => ({ id, createdAt, updatedAt }));
  }

  async getTelegramConversation(userId: number, address: string) {
    const row = [...this.conversations].reverse().find((c) => c.userId === userId && c.channel === "telegram" && c.address === address);
    return row ? { id: row.id, createdAt: row.createdAt, updatedAt: row.updatedAt } : null;
  }

  async appendConversationMessage(userId: number, channel: "web" | "telegram", id: number, role: HistoryMessage["role"], text: string, nowSec: number): Promise<void> {
    const row = this.conversations.find((c) => c.id === id && c.userId === userId && c.channel === channel);
    if (!row) throw new Error("Conversation not found");
    row.updatedAt = nowSec;
    this.messages.push({ id: this.nextMessageId++, conversationId: id, userId, role, channel, text: text.slice(0, 2000), createdAt: nowSec });
  }

  async appendConversationTurn(userId: number, channel: "web" | "telegram", id: number, userText: string, modelText: string, nowSec: number): Promise<void> {
    const row = this.conversations.find((c) => c.id === id && c.userId === userId && c.channel === channel);
    if (!row) throw new Error("Conversation not found");
    row.updatedAt = nowSec;
    for (const [role, text] of [["user", userText], ["model", modelText]] as const) {
      this.messages.push({ id: this.nextMessageId++, conversationId: id, userId, role, channel, text: text.slice(0, 2000), createdAt: nowSec });
    }
  }

  async listConversationMessages(userId: number, channel: "web" | "telegram", id: number, limit: number): Promise<HistoryMessage[]> {
    if (!(await this.getConversation(userId, channel, id))) return [];
    return this.messages.filter((m) => m.conversationId === id).slice(-limit).map(({ role, text }) => ({ role, text }));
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
