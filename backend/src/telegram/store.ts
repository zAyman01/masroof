import type { TxnSource } from "../db/types";
import type { HistoryMessage } from "../ai/agent";
import type { Draft } from "../ai/postprocess";
import type { AgentAction } from "../ai/tools";

export type ConversationSummary = { id: number; createdAt: number; updatedAt: number };

export type TelegramChannel = "telegram";

export type PendingDraftStatus = "collecting" | "open" | "confirming" | "saved" | "cancelled" | "expired";

export type PendingDraftRecord = {
  id: number;
  userId: number;
  channel: TelegramChannel;
  address: string;
  batchId: string;
  source: TxnSource;
  originalDrafts: Draft[];
  editedDrafts: Draft[];
  pendingActions: AgentAction[];
  evidenceIds: number[];
  savedIds: number[];
  deletedEntryIds: number[];
  revision: number;
  status: PendingDraftStatus;
  expiresAt: number;
  editingDraftIndex: number | null;
  editingField: string | null;
  createdAt: number;
  updatedAt: number;
};

export type NewPendingDraft = Omit<
  PendingDraftRecord,
  "id" | "revision" | "savedIds" | "deletedEntryIds" | "createdAt" | "updatedAt" | "editingDraftIndex" | "editingField"
>;

export type PendingDraftPatch = Partial<
  Pick<
    PendingDraftRecord,
    "editedDrafts" | "pendingActions" | "evidenceIds" | "savedIds" | "deletedEntryIds" | "status" | "expiresAt" | "editingDraftIndex" | "editingField"
  >
>;

export type TelegramLinkResult = "linked" | "conflict";

export interface TelegramStore {
  findTelegramUserId(chatId: string): Promise<number | null>;
  getTelegramLinkByUserId(userId: number): Promise<{ chatId: string; createdAt: number } | null>;
  createTelegramLinkToken(userId: number, tokenHash: string, expiresAt: number, nowSec: number): Promise<void>;
  consumeTelegramLinkToken(tokenHash: string, nowSec: number): Promise<number | null>;
  linkTelegram(userId: number, chatId: string, nowSec: number): Promise<TelegramLinkResult>;
  unlinkTelegram(chatId: string): Promise<boolean>;
  unlinkTelegramByUserId(userId: number): Promise<boolean>;

  createConversation(userId: number, channel: "web" | "telegram", address: string | null, nowSec: number): Promise<ConversationSummary>;
  getConversation(userId: number, channel: "web" | "telegram", id: number): Promise<ConversationSummary | null>;
  /** Lock the owned conversation and its dependent memories in a transaction. */
  lockConversationDeletion(userId: number, channel: "web" | "telegram", id: number): Promise<boolean>;
  conversationDeletionRevision(userId: number, channel: "web" | "telegram", id: number): Promise<number>;
  deleteConversation(userId: number, channel: "web" | "telegram", id: number): Promise<boolean>;
  listConversations(userId: number, channel: "web" | "telegram"): Promise<ConversationSummary[]>;
  getTelegramConversation(userId: number, address: string): Promise<ConversationSummary | null>;
  appendConversationMessage(userId: number, channel: "web" | "telegram", id: number, role: HistoryMessage["role"], text: string, nowSec: number): Promise<void>;
  appendConversationTurn(userId: number, channel: "web" | "telegram", id: number, userText: string, modelText: string, nowSec: number): Promise<void>;
  listConversationMessages(userId: number, channel: "web" | "telegram", id: number, limit: number): Promise<HistoryMessage[]>;

  claimTelegramUpdate(updateId: number, nowSec: number): Promise<boolean>;
  claimTelegramMediaGroup(key: string, nowSec: number): Promise<boolean>;

  getPendingDraft(userId: number, address: string): Promise<PendingDraftRecord | null>;
  addPendingEvidence(userId: number, address: string, evidenceId: number, maxImages: number, nowSec: number, source: TxnSource): Promise<PendingDraftRecord | null>;
  savePendingDraft(draft: NewPendingDraft, nowSec: number): Promise<PendingDraftRecord>;
  updatePendingDraft(userId: number, address: string, patch: PendingDraftPatch, nowSec: number): Promise<PendingDraftRecord | null>;
  deletePendingDraft(userId: number, address: string): Promise<void>;
}

