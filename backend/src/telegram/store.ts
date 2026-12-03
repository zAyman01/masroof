import type { TxnSource } from "../db/types";
import type { HistoryMessage } from "../ai/agent";
import type { Draft } from "../ai/postprocess";
import type { AgentAction } from "../ai/tools";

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

  appendConversationMessage(userId: number, role: HistoryMessage["role"], channel: string, text: string, nowSec: number): Promise<void>;
  listConversationMessages(userId: number, limit: number): Promise<HistoryMessage[]>;

  claimTelegramUpdate(updateId: number, nowSec: number): Promise<boolean>;
  claimTelegramMediaGroup(key: string, nowSec: number): Promise<boolean>;

  getPendingDraft(userId: number, address: string): Promise<PendingDraftRecord | null>;
  addPendingEvidence(userId: number, address: string, evidenceId: number, maxImages: number, nowSec: number, source: TxnSource): Promise<PendingDraftRecord | null>;
  savePendingDraft(draft: NewPendingDraft, nowSec: number): Promise<PendingDraftRecord>;
  updatePendingDraft(userId: number, address: string, patch: PendingDraftPatch, nowSec: number): Promise<PendingDraftRecord | null>;
  deletePendingDraft(userId: number, address: string): Promise<void>;
}

