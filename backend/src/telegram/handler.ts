import { createHash, randomUUID } from "node:crypto";
import { CONFIG } from "@masroof/domain/config";
import type { AgentModel, ModelClient } from "../ai/model";
import type { Draft } from "../ai/postprocess";
import { getGuardModel, getModel } from "../ai/openrouter-agent";
import { isConfirmation } from "../ai/confirm";
import type { Db } from "../db/client";
import { getCategories } from "../db/categories";
import { todayCairo } from "../lib/today";
import { enforceRateLimit } from "../rate-limit";
import { askAssistant, mergeTurns } from "../services/assistant";
import { isChannelLedgerConflict, undoChannelAwareTxns } from "../services/channel-ledger";
import { handleConversationCallback, showConversationList } from "./conversation-deletion";
import type { TelegramApi, TelegramInlineKeyboard } from "./api";
import type { TelegramCallbackQuery, TelegramMessage, TelegramUpdate } from "./update";
import { extractAudio, extractImage, storeTelegramReceipt, transcribeTelegramAudio } from "./media";
import {
  activePendingDraft,
  applyDraftEdit,
  discardPendingDraft,
  categoryKeyboard,
  confirmPendingDraft,
  DuplicateSalaryError,
  draftKeyboard,
  editKeyboard,
  PENDING_DRAFT_TTL_SEC,
  renderPendingBatch,
  typeKeyboard,
  type DraftEditField,
} from "./drafts";
import { formatDraftLine, tgButtons, tgCopy, type TelegramLocale } from "./i18n";
import type { PendingDraftRecord, TelegramStore } from "./store";

const MAX_HISTORY_MESSAGES = 20;
const MAX_TEXT_CHARS = 2000;
const TELEGRAM_CHANNEL = "telegram";
const MEDIA_GROUP_DEBOUNCE_MS = 500;

export type TelegramDeps = {
  db: Db;
  telegramStore: TelegramStore;
  telegram: TelegramApi;
  getClient: () => AgentModel;
  getGuard?: () => ModelClient | null;
  now: () => Date;
};

export const defaultTelegramDeps = {
  getClient: getModel,
  getGuard: getGuardModel,
  now: () => new Date(),
};

export async function processTelegramUpdate(update: TelegramUpdate, deps: TelegramDeps): Promise<void> {
  if (update.callback_query) return processCallbackQuery(update.callback_query, deps);
  if (update.message) return processMessage(update.message, deps);
}

async function resolveUserLocale(deps: TelegramDeps, userId: number): Promise<TelegramLocale> {
  const profile = await deps.db.getUser(userId);
  return profile?.language === "en" ? "en" : "ar";
}

function activeEvidenceIds(pendingDraft: PendingDraftRecord | null, nowSec: number): number[] {
  if (!pendingDraft) return [];
  if (pendingDraft.status !== "collecting" && pendingDraft.status !== "open") return [];
  if (pendingDraft.expiresAt <= nowSec) return [];
  return pendingDraft.evidenceIds;
}

async function processMessage(message: TelegramMessage, deps: TelegramDeps): Promise<void> {
  if (message.chat.type !== "private" || !message.from || message.from.id !== message.chat.id) return;
  const chatId = message.chat.id;
  const rawText = (message.text ?? message.caption ?? "").trim();
  const command = commandName(message.text ?? "");

  if (command) return handleCommand(command, rawText, chatId, deps);

  const userId = await deps.telegramStore.findTelegramUserId(chatId);
  if (userId === null) return sendLinkInstructions(chatId, deps);
  const locale = await resolveUserLocale(deps, userId);

  if (extractAudio(message)) return processVoice(message, userId, chatId, locale, deps);
  if (extractImage(message)) return processImage(message, userId, chatId, locale, deps);

  const pendingDraft = await deps.telegramStore.getPendingDraft(userId, chatId);
  if (pendingDraft?.status === "open" && pendingDraft.editingField && pendingDraft.editingDraftIndex !== null) {
    return applyTextEdit(pendingDraft, rawText, locale, deps);
  }

  const text = rawText.slice(0, MAX_TEXT_CHARS).trim();
  if (!text) return;
  await sendChatText(userId, chatId, text, pendingDraft, "text", locale, deps);
}

async function handleCommand(command: string, rawText: string, chatId: string, deps: TelegramDeps): Promise<void> {
  if (command === "/start") return handleStart(rawText, chatId, deps);

  const userId = await deps.telegramStore.findTelegramUserId(chatId);
  const locale = userId !== null ? await resolveUserLocale(deps, userId) : null;

  if (command === "/help") {
    return deps.telegram.sendMessage(chatId, locale ? tgCopy.help(locale) : tgCopy.helpBilingual());
  }
  if (command === "/settings") {
    const origin = process.env.APP_ORIGIN?.trim().replace(/\/$/, "") ?? "";
    return deps.telegram.sendMessage(chatId, locale ? tgCopy.settingsLink(origin, locale) : tgCopy.settingsLinkBilingual(origin));
  }
  if (command === "/unlink") {
    if (userId === null || !locale) return sendLinkInstructions(chatId, deps);
    const b = tgButtons(locale);
    return deps.telegram.sendMessage(chatId, tgCopy.unlinkPrompt(locale), {
      inline_keyboard: [[{ text: b.unlink, callback_data: "unlink:confirm" }, { text: b.cancel, callback_data: "unlink:cancel" }]],
    });
  }
  if (command === "/conversations") {
    if (userId === null || !locale) return sendLinkInstructions(chatId, deps);
    return showConversationList(userId, chatId, locale, deps);
  }
  if (command === "/new" || command === "/fresh") {
    if (userId === null || !locale) return sendLinkInstructions(chatId, deps);
    await discardPendingDraft(deps.db, deps.telegramStore, userId, chatId);
    await deps.telegramStore.createConversation(userId, "telegram", chatId, Math.floor(deps.now().getTime() / 1000));
    return deps.telegram.sendMessage(chatId, locale === "ar" ? "بدأت محادثة جديدة." : "Started a fresh conversation.");
  }
  if (command === "/cancel") {
    if (userId !== null) await discardPendingDraft(deps.db, deps.telegramStore, userId, chatId);
    return deps.telegram.sendMessage(chatId, locale ? tgCopy.draftCancelled(locale) : tgCopy.draftCancelledBilingual());
  }
  return deps.telegram.sendMessage(chatId, locale ? tgCopy.unknownCommand(locale) : tgCopy.helpBilingual());
}

async function handleStart(rawText: string, chatId: string, deps: TelegramDeps): Promise<void> {
  const [, code = ""] = rawText.trim().split(/\s+/);
  if (code) return linkTelegramAccount(code, chatId, deps);

  const linkedUserId = await deps.telegramStore.findTelegramUserId(chatId);
  if (linkedUserId !== null) {
    const locale = await resolveUserLocale(deps, linkedUserId);
    return deps.telegram.sendMessage(chatId, tgCopy.alreadyLinked(locale));
  }
  return sendLinkInstructions(chatId, deps);
}

async function linkTelegramAccount(code: string, chatId: string, deps: TelegramDeps): Promise<void> {
  const nowSec = Math.floor(deps.now().getTime() / 1000);
  const userId = await deps.telegramStore.consumeTelegramLinkToken(hashTelegramToken(code), nowSec);
  if (userId === null) return deps.telegram.sendMessage(chatId, tgCopy.invalidLinkCode());

  const profile = await deps.db.getUser(userId);
  if (!profile) return deps.telegram.sendMessage(chatId, tgCopy.completeProfileFirst());

  const linked = await deps.telegramStore.linkTelegram(userId, chatId, nowSec);
  if (linked === "conflict") return deps.telegram.sendMessage(chatId, tgCopy.linkConflict());
  const locale: TelegramLocale = profile.language === "en" ? "en" : "ar";
  return deps.telegram.sendMessage(chatId, tgCopy.linkedSuccess(locale));
}

async function sendLinkInstructions(chatId: string, deps: TelegramDeps): Promise<void> {
  const origin = process.env.APP_ORIGIN?.trim().replace(/\/$/, "") ?? "";
  return deps.telegram.sendMessage(chatId, tgCopy.linkInstructions(origin));
}

async function processVoice(
  message: TelegramMessage,
  userId: number,
  chatId: string,
  locale: TelegramLocale,
  deps: TelegramDeps,
): Promise<void> {
  const audio = extractAudio(message);
  if (!audio) return;
  void deps.telegram.sendChatAction?.(chatId, "typing").catch(() => undefined);
  try {
    const transcript = await transcribeTelegramAudio(audio, deps, userId);
    const caption = message.caption?.trim() ?? "";
    const text = `${transcript} ${caption}`.trim().slice(0, MAX_TEXT_CHARS);
    if (!text) return deps.telegram.sendMessage(chatId, tgCopy.voiceEmpty(locale));
    const pendingDraft = await deps.telegramStore.getPendingDraft(userId, chatId);
    return sendChatText(userId, chatId, text, pendingDraft, "voice", locale, deps);
  } catch (error) {
    console.error("telegram voice failed", error instanceof Error ? `${error.name}: ${error.message}` : typeof error);
    return deps.telegram.sendMessage(chatId, tgCopy.voiceUnavailable(locale));
  }
}

async function processImage(
  message: TelegramMessage,
  userId: number,
  chatId: string,
  locale: TelegramLocale,
  deps: TelegramDeps,
): Promise<void> {
  const image = extractImage(message);
  if (!image) return;
  try {
    const nowSec = Math.floor(deps.now().getTime() / 1000);
    const pendingDraft = await deps.telegramStore.getPendingDraft(userId, chatId);
    if (activeEvidenceIds(pendingDraft, nowSec).length >= CONFIG.capture.maxImagesPerMessage) {
      return deps.telegram.sendMessage(chatId, tgCopy.receiptLimit(CONFIG.capture.maxImagesPerMessage, locale));
    }

    const evidenceId = await storeTelegramReceipt(image, deps, userId);
    const updatedPending = await deps.telegramStore.addPendingEvidence(
      userId,
      chatId,
      evidenceId,
      CONFIG.capture.maxImagesPerMessage,
      nowSec,
      "text",
    );
    if (!updatedPending) {
      return deps.telegram.sendMessage(chatId, tgCopy.receiptLimit(CONFIG.capture.maxImagesPerMessage, locale));
    }

    const mediaGroupId = message.media_group_id;
    if (mediaGroupId) {
      const key = `${chatId}:${mediaGroupId}`;
      setTimeout(() => {
        void flushTelegramMediaGroup(key, userId, chatId, message, locale, deps).catch((error: unknown) => {
          console.error("telegram album failed", error instanceof Error ? error.name : typeof error);
        });
      }, MEDIA_GROUP_DEBOUNCE_MS);
      return;
    }

    const text = `${message.caption?.trim() || tgCopy.receiptFallbackText(locale)}`.trim().slice(0, MAX_TEXT_CHARS);
    return sendChatText(userId, chatId, text, updatedPending, "text", locale, deps);
  } catch (error) {
    console.error("telegram receipt failed", error instanceof Error ? `${error.name}: ${error.message}` : typeof error);
    return deps.telegram.sendMessage(chatId, tgCopy.receiptUnavailable(locale));
  }
}

async function flushTelegramMediaGroup(
  key: string,
  userId: number,
  chatId: string,
  message: TelegramMessage,
  locale: TelegramLocale,
  deps: TelegramDeps,
): Promise<void> {
  const claimed = await deps.telegramStore.claimTelegramMediaGroup(key, Math.floor(deps.now().getTime() / 1000));
  if (!claimed) return;
  const pendingDraft = await deps.telegramStore.getPendingDraft(userId, chatId);
  const text = `${message.caption?.trim() || tgCopy.receiptFallbackText(locale)}`.trim().slice(0, MAX_TEXT_CHARS);
  return sendChatText(userId, chatId, text, pendingDraft, "text", locale, deps);
}

async function sendChatText(
  userId: number,
  chatId: string,
  text: string,
  pendingDraft: PendingDraftRecord | null,
  source: "text" | "voice",
  locale: TelegramLocale,
  deps: TelegramDeps,
): Promise<void> {
  const now = deps.now();
  const nowSec = Math.floor(now.getTime() / 1000);
  const activeDraft = activePendingDraft(pendingDraft, nowSec) ? pendingDraft : null;

  if (activeDraft && isConfirmation(text)) {
    return confirmDraft(userId, chatId, locale, deps);
  }

  const allowed = await enforceRateLimit(deps.db, `user:${userId}`, "agent", now);
  if (!allowed.allowed) return deps.telegram.sendMessage(chatId, tgCopy.rateLimit(allowed.retryAfterSec, locale));

  void deps.telegram.sendChatAction?.(chatId, "typing").catch(() => undefined);
  const thread = await deps.telegramStore.getTelegramConversation(userId, chatId)
    ?? await deps.telegramStore.createConversation(userId, "telegram", chatId, nowSec);
  const storedHistory = await deps.telegramStore.listConversationMessages(userId, "telegram", thread.id, MAX_HISTORY_MESSAGES);
  const cleanedStored = [...storedHistory];
  while (cleanedStored.at(-1)?.role === "user") cleanedStored.pop();
  const history = mergeTurns(normalizeTelegramHistory([...cleanedStored, { role: "user", text }]));
  const evidenceIds = activeEvidenceIds(pendingDraft, nowSec);
  const receiptAttached = evidenceIds.length > 0;

  try {
    const out = await askAssistant(
      { userId, history, receiptAttached, channel: TELEGRAM_CHANNEL, conversationId: String(thread.id) },
      { db: deps.db, getClient: deps.getClient, guard: deps.getGuard?.() ?? null, now },
    );
    if (out.blocked) return deps.telegram.sendMessage(chatId, out.text);

    const afterSec = Math.floor(deps.now().getTime() / 1000);
    await deps.telegramStore.appendConversationTurn(userId, "telegram", thread.id, text, out.text, afterSec);
    if (out.drafts?.length || out.actions?.length) {
      const savedPending = await deps.telegramStore.savePendingDraft(
        {
          userId,
          channel: TELEGRAM_CHANNEL,
          address: chatId,
          batchId: randomUUID(),
          source,
          originalDrafts: out.drafts ?? [],
          editedDrafts: out.drafts ?? [],
          pendingActions: out.actions ?? [],
          evidenceIds,
          status: "open",
          expiresAt: afterSec + PENDING_DRAFT_TTL_SEC,
        },
        afterSec,
      );
      const categories = await getCategories(deps.db, userId);
      return deps.telegram.sendMessage(
        chatId,
        `${out.text}\n\n${renderPendingBatch(savedPending, categories, locale)}`,
        draftKeyboard(locale, { canEdit: savedPending.editedDrafts.length > 0 }),
      );
    }
    return deps.telegram.sendMessage(chatId, out.text);
  } catch (error) {
    console.error("telegram agent failed", error instanceof Error ? `${error.name}: ${error.message}` : typeof error);
    return deps.telegram.sendMessage(chatId, tgCopy.agentUnavailable(locale));
  }
}

async function confirmDraft(
  userId: number,
  chatId: string,
  locale: TelegramLocale,
  deps: TelegramDeps,
): Promise<void> {
  try {
    const result = await confirmPendingDraft(deps.db, deps.telegramStore, userId, chatId, deps.now());
    if (result === null) return deps.telegram.sendMessage(chatId, tgCopy.nothingToConfirm(locale));
    const replyLocale = result.languageChangedTo ?? locale;
    const summary = tgCopy.savedSummary(result.savedIds.length, result.appliedActionCount, replyLocale);
    const canUndo = result.savedIds.length > 0 || result.deletedEntryIds.length > 0;
    if (!canUndo) return deps.telegram.sendMessage(chatId, summary);
    return deps.telegram.sendMessage(chatId, summary, {
      inline_keyboard: [[{ text: tgButtons(replyLocale).undo, callback_data: "undo" }]],
    });
  } catch (error) {
    if (error instanceof DuplicateSalaryError) {
      return deps.telegram.sendMessage(chatId, locale === "ar"
        ? "الدخل مسجّل بالفعل. صحّحه من القنوات ← إدارة، أو غيّر التصنيف إلى دخل آخر ثم أكّد."
        : "Regular income is already recorded. Correct it in Channels → Manage, or change the category to Other income and confirm.");
    }
    console.error("telegram confirmation failed", error instanceof Error ? `${error.name}: ${error.message}` : typeof error);
    return deps.telegram.sendMessage(chatId, tgCopy.saveFailed(locale));
  }
}

async function processCallbackQuery(callbackQuery: TelegramCallbackQuery, deps: TelegramDeps): Promise<void> {
  await deps.telegram.answerCallbackQuery(callbackQuery.id);
  const message = callbackQuery.message;
  if (!message || message.chat.type !== "private" || callbackQuery.from.id !== message.chat.id) return;
  const chatId = message.chat.id;
  const userId = await deps.telegramStore.findTelegramUserId(chatId);
  if (userId === null) return sendLinkInstructions(chatId, deps);
  const locale = await resolveUserLocale(deps, userId);

  const callbackData = callbackQuery.data ?? "";
  const nowSec = Math.floor(deps.now().getTime() / 1000);

  if (callbackData === "unlink:confirm") {
    await deps.telegramStore.unlinkTelegram(chatId);
    return deps.telegram.sendMessage(chatId, tgCopy.unlinkConfirmed(locale));
  }
  if (callbackData === "unlink:cancel") return deps.telegram.sendMessage(chatId, tgCopy.unlinkCancelled(locale));
  if (callbackData === "undo") return undoLastSave(userId, chatId, locale, deps);
  if (callbackData.startsWith("conv:")) {
    return handleConversationCallback(callbackData, userId, chatId, locale, deps);
  }

  const pendingDraft = await deps.telegramStore.getPendingDraft(userId, chatId);
  if (!activePendingDraft(pendingDraft, nowSec)) return deps.telegram.sendMessage(chatId, tgCopy.noPendingDraft(locale));

  if (callbackData === "draft:confirm") return confirmDraft(userId, chatId, locale, deps);
  if (callbackData === "draft:cancel") {
    await discardPendingDraft(deps.db, deps.telegramStore, userId, chatId);
    return deps.telegram.sendMessage(chatId, tgCopy.draftCancelled(locale));
  }
  if (callbackData === "draft:edit") return sendEditKeyboard(chatId, pendingDraft, locale, deps);
  if (callbackData === "edit:cancel") return clearEditing(pendingDraft, chatId, locale, deps);

  return handleDraftEditCallback(callbackData, pendingDraft, chatId, userId, nowSec, locale, deps);
}

async function undoLastSave(userId: number, chatId: string, locale: TelegramLocale, deps: TelegramDeps): Promise<void> {
  const pendingDraft = await deps.telegramStore.getPendingDraft(userId, chatId);
  const savedCount = pendingDraft?.savedIds.length ?? 0;
  const deletedCount = pendingDraft?.deletedEntryIds.length ?? 0;
  if (pendingDraft?.status !== "saved" || (savedCount === 0 && deletedCount === 0)) {
    return deps.telegram.sendMessage(chatId, tgCopy.nothingToUndo(locale));
  }
  try {
    await undoChannelAwareTxns(deps.db, userId, pendingDraft.savedIds, pendingDraft.deletedEntryIds);
  } catch (error) {
    if (!isChannelLedgerConflict(error)) throw error;
    return deps.telegram.sendMessage(chatId, tgCopy.saveFailed(locale));
  }
  await deps.telegramStore.updatePendingDraft(
    userId,
    chatId,
    { status: "cancelled", savedIds: [], deletedEntryIds: [] },
    Math.floor(deps.now().getTime() / 1000),
  );
  return deps.telegram.sendMessage(chatId, tgCopy.undoneSummary(savedCount, deletedCount, locale));
}

async function handleDraftEditCallback(
  callbackData: string,
  pendingDraft: PendingDraftRecord,
  chatId: string,
  userId: number,
  nowSec: number,
  locale: TelegramLocale,
  deps: TelegramDeps,
): Promise<void> {
  const [kind, rawIndex, ...rest] = callbackData.split(":");
  const index = Number(kind === "draft" && rawIndex === "remove" ? rest[0] : rawIndex);
  if (!Number.isInteger(index)) return;

  if (kind === "draft" && rawIndex === "remove") {
    return updateEditedDraft(userId, chatId, applyDraftEdit(pendingDraft.editedDrafts, index, "remove", ""), locale, deps);
  }

  if (kind === "edit" && isDraftEditField(rest[0] ?? "")) {
    const field = rest[0] as DraftEditField;
    if (field === "type") return deps.telegram.sendMessage(chatId, tgCopy.chooseTypePrompt(index, locale), typeKeyboard(index, locale));
    if (field === "category") {
      const categories = await getCategories(deps.db, userId);
      const draftKind = pendingDraft.editedDrafts[index]?.type ?? "expense";
      return deps.telegram.sendMessage(
        chatId,
        tgCopy.chooseCategoryPrompt(index, locale),
        categoryKeyboard(index, draftKind, categories, locale),
      );
    }
    await deps.telegramStore.updatePendingDraft(userId, chatId, { editingDraftIndex: index, editingField: field }, nowSec);
    return deps.telegram.sendMessage(chatId, tgCopy.sendFieldPrompt(index, field, locale));
  }

  if (kind === "type" && (rest[0] === "income" || rest[0] === "expense")) {
    return applyTelegramTypeChange(userId, chatId, pendingDraft, index, rest[0], locale, deps);
  }

  if (kind === "draft-select") {
    return deps.telegram.sendMessage(chatId, tgCopy.draftNLabel(index, locale), editKeyboard(index, locale));
  }

  if (kind === "category") {
    const edited = applyDraftEdit(pendingDraft.editedDrafts, index, "category", rest[0] ?? "");
    return updateEditedDraft(userId, chatId, edited, locale, deps);
  }

  if (kind === "draft" && rawIndex === "edit") return sendEditKeyboard(chatId, pendingDraft, locale, deps);
}

function isDraftEditField(field: string): field is DraftEditField {
  return field === "amount" || field === "type" || field === "category" || field === "date" || field === "note";
}

async function sendEditKeyboard(
  chatId: string,
  pendingDraft: PendingDraftRecord,
  locale: TelegramLocale,
  deps: TelegramDeps,
): Promise<void> {
  if (pendingDraft.editedDrafts.length === 0) return deps.telegram.sendMessage(chatId, tgCopy.noDraftsToEdit(locale));
  const categories = await getCategories(deps.db, pendingDraft.userId);
  if (pendingDraft.editedDrafts.length === 1) {
    return deps.telegram.sendMessage(chatId, renderPendingBatch(pendingDraft, categories, locale), editKeyboard(0, locale));
  }
  const rows = pendingDraft.editedDrafts.map((draft, index) => [
    { text: formatDraftLine(index, draft, categories, locale).slice(0, 60), callback_data: `draft-select:${index}` },
  ]);
  const keyboard: TelegramInlineKeyboard = {
    inline_keyboard: [...rows, [{ text: tgButtons(locale).cancelEditing, callback_data: "edit:cancel" }]],
  };
  return deps.telegram.sendMessage(chatId, tgCopy.chooseDraftPrompt(locale), keyboard);
}

async function applyTextEdit(pendingDraft: PendingDraftRecord, value: string, locale: TelegramLocale, deps: TelegramDeps): Promise<void> {
  const userId = pendingDraft.userId;
  const chatId = pendingDraft.address;
  const index = pendingDraft.editingDraftIndex ?? 0;
  const field = pendingDraft.editingField as DraftEditField;
  const edited = applyDraftEdit(pendingDraft.editedDrafts, index, field, value, todayCairo(deps.now()));
  if (edited === null) return deps.telegram.sendMessage(chatId, tgCopy.invalidFieldPrompt(field, locale));
  await updateEditedDraft(userId, chatId, edited, locale, deps);
}

async function applyTelegramTypeChange(
  userId: number,
  chatId: string,
  pendingDraft: PendingDraftRecord,
  index: number,
  type: Draft["type"],
  locale: TelegramLocale,
  deps: TelegramDeps,
): Promise<void> {
  const current = pendingDraft.editedDrafts[index];
  if (!current) return;
  const categories = await getCategories(deps.db, userId);
  const categoryKind = categories.find((category) => category.key === current.categoryKey)?.kind;
  const fallback =
    categories.find((category) => category.kind === type && category.key === (type === "income" ? "salary" : "other")) ??
    categories.find((category) => category.kind === type);
  const edited = applyDraftEdit(pendingDraft.editedDrafts, index, "type", type);
  if (!edited) return;
  if (categoryKind !== type && fallback) edited[index] = { ...edited[index], categoryKey: fallback.key };
  return updateEditedDraft(userId, chatId, edited, locale, deps);
}

async function updateEditedDraft(
  userId: number,
  chatId: string,
  editedDrafts: Draft[] | null,
  locale: TelegramLocale,
  deps: TelegramDeps,
): Promise<void> {
  if (editedDrafts === null) return deps.telegram.sendMessage(chatId, tgCopy.invalidEdit(locale));
  const updated = await deps.telegramStore.updatePendingDraft(
    userId,
    chatId,
    { editedDrafts, editingDraftIndex: null, editingField: null },
    Math.floor(deps.now().getTime() / 1000),
  );
  if (!updated) return deps.telegram.sendMessage(chatId, tgCopy.draftChanged(locale));
  if (updated.editedDrafts.length === 0 && updated.pendingActions.length === 0) {
    return deps.telegram.sendMessage(chatId, tgCopy.allDraftsRemoved(locale), {
      inline_keyboard: [[{ text: tgButtons(locale).cancel, callback_data: "draft:cancel" }]],
    });
  }
  const categories = await getCategories(deps.db, userId);
  return deps.telegram.sendMessage(
    chatId,
    renderPendingBatch(updated, categories, locale),
    draftKeyboard(locale, { canEdit: updated.editedDrafts.length > 0 }),
  );
}

async function clearEditing(
  pendingDraft: PendingDraftRecord,
  chatId: string,
  locale: TelegramLocale,
  deps: TelegramDeps,
): Promise<void> {
  await deps.telegramStore.updatePendingDraft(
    pendingDraft.userId,
    chatId,
    { editingDraftIndex: null, editingField: null },
    Math.floor(deps.now().getTime() / 1000),
  );
  const categories = await getCategories(deps.db, pendingDraft.userId);
  return deps.telegram.sendMessage(
    chatId,
    renderPendingBatch(pendingDraft, categories, locale),
    draftKeyboard(locale, { canEdit: pendingDraft.editedDrafts.length > 0 }),
  );
}

function normalizeTelegramHistory(history: { role: "user" | "model"; text: string }[]): { role: "user" | "model"; text: string }[] {
  const kept = history
    .filter((message) => message.text.trim() !== "")
    .map((message) => ({ role: message.role, text: message.text.trim().slice(0, MAX_TEXT_CHARS) }))
    .slice(-MAX_HISTORY_MESSAGES);
  while (kept.length > 0 && kept[0].role !== "user") kept.shift();
  return kept;
}

function commandName(text: string): string | null {
  if (!text.startsWith("/")) return null;
  const first = text.split(/\s+/, 1)[0].toLowerCase();
  const command = first.split("@", 1)[0];
  return command || null;
}

function hashTelegramToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
