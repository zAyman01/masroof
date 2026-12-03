import { createHash, randomUUID } from "node:crypto";
import type { AgentModel, ModelClient } from "../ai/model";
import type { Draft } from "../ai/postprocess";
import { getGuardModel, getModel } from "../ai/openrouter-agent";
import { isConfirmation } from "../ai/confirm";
import type { Db } from "../db/client";
import { softDeleteTxn } from "../db/repo";
import { getCategories } from "../db/categories";
import { todayCairo } from "../lib/today";
import { enforceRateLimit } from "../rate-limit";
import { askAssistant, mergeTurns } from "../services/assistant";
import type { TelegramApi, TelegramInlineKeyboard } from "./api";
import type { TelegramCallbackQuery, TelegramMessage, TelegramUpdate } from "./update";
import { extractAudio, extractImage, storeTelegramReceipt, transcribeTelegramAudio } from "./media";
import {
  activePendingDraft,
  applyDraftEdit,
  discardPendingDraft,
  categoryKeyboard,
  confirmPendingDraft,
  draftKeyboard,
  editKeyboard,
  PENDING_DRAFT_TTL_SEC,
  renderPendingDraft,
  typeKeyboard,
  type DraftEditField,
} from "./drafts";
import type { PendingDraftRecord, TelegramStore } from "./store";
import { CONFIG } from "@masroof/domain/config";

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

async function processMessage(message: TelegramMessage, deps: TelegramDeps): Promise<void> {
  if (message.chat.type !== "private" || !message.from || message.from.id !== message.chat.id) return;
  const chatId = message.chat.id;
  const rawText = (message.text ?? message.caption ?? "").trim();
  const command = commandName(message.text ?? "");

  if (command) return handleCommand(command, rawText, chatId, deps);

  const userId = await deps.telegramStore.findTelegramUserId(chatId);
  if (userId === null) return sendLinkInstructions(chatId, deps);

  if (extractAudio(message)) return processVoice(message, userId, chatId, deps);
  if (extractImage(message)) return processImage(message, userId, chatId, deps);

  const pendingDraft = await deps.telegramStore.getPendingDraft(userId, chatId);
  if (pendingDraft?.editingField && pendingDraft.editingDraftIndex !== null) {
    return applyTextEdit(pendingDraft, rawText, deps);
  }

  const text = rawText.slice(0, MAX_TEXT_CHARS).trim();
  if (!text) return;
  await sendChatText(userId, chatId, text, pendingDraft, "text", deps);
}

async function handleCommand(command: string, rawText: string, chatId: string, deps: TelegramDeps): Promise<void> {
  if (command === "/start") return handleStart(rawText, chatId, deps);
  if (command === "/help") return deps.telegram.sendMessage(chatId, helpText);
  if (command === "/settings") {
  const origin = process.env.APP_ORIGIN?.trim().replace(/\/$/, "") ?? "";
  return deps.telegram.sendMessage(chatId, origin ? `Open Masroof settings: ${origin}/settings` : "Open Masroof settings in the web app.");
}
  if (command === "/unlink") {
    return deps.telegram.sendMessage(chatId, "Unlink this Telegram chat? Saved records stay in Masroof.", {
      inline_keyboard: [[{ text: "Unlink", callback_data: "unlink:confirm" }, { text: "Cancel", callback_data: "unlink:cancel" }]],
    });
  }
  if (command === "/cancel") {
    const userId = await deps.telegramStore.findTelegramUserId(chatId);
    if (userId !== null) await discardPendingDraft(deps.db, deps.telegramStore, userId, chatId);
    return deps.telegram.sendMessage(chatId, "Current pending draft cancelled. Saved records are unchanged.");
  }
  return deps.telegram.sendMessage(chatId, `Unknown command. ${helpText}`);
}

async function handleStart(rawText: string, chatId: string, deps: TelegramDeps): Promise<void> {
  const [, code = ""] = rawText.trim().split(/\s+/);
  if (code) return linkTelegramAccount(code, chatId, deps);

  const linked = await deps.telegramStore.findTelegramUserId(chatId);
  if (linked !== null) return deps.telegram.sendMessage(chatId, `Telegram is linked. ${helpText}`);
  return sendLinkInstructions(chatId, deps);
}

async function linkTelegramAccount(code: string, chatId: string, deps: TelegramDeps): Promise<void> {
  const nowSec = Math.floor(deps.now().getTime() / 1000);
  const userId = await deps.telegramStore.consumeTelegramLinkToken(hashTelegramToken(code), nowSec);
  if (userId === null) return deps.telegram.sendMessage(chatId, "That link code is invalid, expired, or already used. Generate a new one in Masroof.");

  const profile = await deps.db.getUser(userId);
  if (!profile) return deps.telegram.sendMessage(chatId, "Complete your Masroof profile first, then generate a new link.");

  const linked = await deps.telegramStore.linkTelegram(userId, chatId, nowSec);
  if (linked === "conflict") return deps.telegram.sendMessage(chatId, "This Telegram chat is already linked to another Masroof account.");
  return deps.telegram.sendMessage(chatId, `Telegram linked. ${helpText}`);
}

async function sendLinkInstructions(chatId: string, deps: TelegramDeps): Promise<void> {
  const origin = process.env.APP_ORIGIN?.trim().replace(/\/$/, "") ?? "";
  const settingsHint = origin ? `Open ${origin}/settings and tap Connect Telegram to get a one-time /start code.` : "Link this private chat from Masroof Settings first using a one-time /start code.";
  return deps.telegram.sendMessage(chatId, `${settingsHint} ${helpText}`);
}

async function processVoice(message: TelegramMessage, userId: number, chatId: string, deps: TelegramDeps): Promise<void> {
  const audio = extractAudio(message);
  if (!audio) return;
  void deps.telegram.sendChatAction?.(chatId, "typing").catch(() => undefined);
  try {
    const transcript = await transcribeTelegramAudio(audio, deps, userId);
    const caption = message.caption?.trim() ?? "";
    const text = `${transcript} ${caption}`.trim().slice(0, MAX_TEXT_CHARS);
    if (!text) return deps.telegram.sendMessage(chatId, "I couldn't hear anything to transcribe.");
    const pendingDraft = await deps.telegramStore.getPendingDraft(userId, chatId);
    return sendChatText(userId, chatId, text, pendingDraft, "voice", deps);
  } catch (error) {
    console.error("telegram voice failed", error instanceof Error ? `${error.name}: ${error.message}` : typeof error);
    return deps.telegram.sendMessage(chatId, "Voice transcription is unavailable. Nothing was saved.");
  }
}

async function processImage(message: TelegramMessage, userId: number, chatId: string, deps: TelegramDeps): Promise<void> {
  const image = extractImage(message);
  if (!image) return;
  try {
    const nowSec = Math.floor(deps.now().getTime() / 1000);
    const pendingDraft = await deps.telegramStore.getPendingDraft(userId, chatId);
    if ((pendingDraft?.evidenceIds.length ?? 0) >= CONFIG.capture.maxImagesPerMessage) {
      return deps.telegram.sendMessage(chatId, `A maximum of ${CONFIG.capture.maxImagesPerMessage} receipt images is allowed per message.`);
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
    if (!updatedPending) return deps.telegram.sendMessage(chatId, `A maximum of ${CONFIG.capture.maxImagesPerMessage} receipt images is allowed per message.`);

    const mediaGroupId = message.media_group_id;
    if (mediaGroupId) {
      const key = `${chatId}:${mediaGroupId}`;
      setTimeout(() => {
        void flushTelegramMediaGroup(key, userId, chatId, message, deps).catch((error: unknown) => {
          console.error("telegram album failed", error instanceof Error ? error.name : typeof error);
        });
      }, MEDIA_GROUP_DEBOUNCE_MS);
      return;
    }

    const text = `${message.caption?.trim() || "Receipt photo attached."}`.trim().slice(0, MAX_TEXT_CHARS);
    return sendChatText(userId, chatId, text, updatedPending, "text", deps);
  } catch (error) {
    console.error("telegram receipt failed", error instanceof Error ? `${error.name}: ${error.message}` : typeof error);
    return deps.telegram.sendMessage(chatId, "Receipt upload is unavailable. Nothing was saved.");
  }
}

async function flushTelegramMediaGroup(key: string, userId: number, chatId: string, message: TelegramMessage, deps: TelegramDeps): Promise<void> {
  const claimed = await deps.telegramStore.claimTelegramMediaGroup(key, Math.floor(deps.now().getTime() / 1000));
  if (!claimed) return;
  const pendingDraft = await deps.telegramStore.getPendingDraft(userId, chatId);
  const text = `${message.caption?.trim() || "Receipt photo attached."}`.trim().slice(0, MAX_TEXT_CHARS);
  return sendChatText(userId, chatId, text, pendingDraft, "text", deps);
}

async function sendChatText(
  userId: number,
  chatId: string,
  text: string,
  pendingDraft: PendingDraftRecord | null,
  source: "text" | "voice",
  deps: TelegramDeps,
): Promise<void> {
  const now = deps.now();
  const activeDraft = activePendingDraft(pendingDraft, Math.floor(now.getTime() / 1000)) ? pendingDraft : null;

  if (activeDraft && isConfirmation(text)) {
    return confirmDraft(userId, chatId, activeDraft, deps);
  }

  const allowed = await enforceRateLimit(deps.db, `user:${userId}`, "agent", now);
  if (!allowed.allowed) return deps.telegram.sendMessage(chatId, `Rate limit reached. Try again in ${allowed.retryAfterSec} seconds.`);

  void deps.telegram.sendChatAction?.(chatId, "typing").catch(() => undefined);
  await deps.telegramStore.appendConversationMessage(userId, "user", TELEGRAM_CHANNEL, text, Math.floor(now.getTime() / 1000));
  const storedHistory = await deps.telegramStore.listConversationMessages(userId, MAX_HISTORY_MESSAGES);
  const history = mergeTurns(normalizeTelegramHistory(storedHistory));
  const receiptAttached = (pendingDraft?.evidenceIds.length ?? 0) > 0;

  try {
    const out = await askAssistant(
      { userId, history, receiptAttached, channel: TELEGRAM_CHANNEL },
      { db: deps.db, getClient: deps.getClient, guard: deps.getGuard?.() ?? null, now },
    );
    if (out.blocked) return deps.telegram.sendMessage(chatId, out.text);

    await deps.telegramStore.appendConversationMessage(userId, "model", TELEGRAM_CHANNEL, out.text, Math.floor(deps.now().getTime() / 1000));
    if (out.drafts?.length) {
      const savedPending = await deps.telegramStore.savePendingDraft(
        {
          userId,
          channel: TELEGRAM_CHANNEL,
          address: chatId,
          batchId: randomUUID(),
          source,
          originalDrafts: out.drafts,
          editedDrafts: out.drafts,
          evidenceIds: pendingDraft?.evidenceIds ?? [],
          status: "open",
          expiresAt: Math.floor(deps.now().getTime() / 1000) + PENDING_DRAFT_TTL_SEC,
        },
        Math.floor(deps.now().getTime() / 1000),
      );
      return deps.telegram.sendMessage(chatId, `${out.text}\n\n${renderPendingDraft(savedPending)}`, draftKeyboard());
    }
    return deps.telegram.sendMessage(chatId, out.text);
  } catch (error) {
    console.error("telegram agent failed", error instanceof Error ? `${error.name}: ${error.message}` : typeof error);
    return deps.telegram.sendMessage(chatId, "The agent is unavailable. Your message was not saved.");
  }
}

async function confirmDraft(userId: number, chatId: string, pendingDraft: PendingDraftRecord, deps: TelegramDeps): Promise<void> {
  try {
    const savedIds = await confirmPendingDraft(deps.db, deps.telegramStore, userId, chatId, deps.now());
    if (savedIds === null) return deps.telegram.sendMessage(chatId, "No pending draft to confirm.");
    return deps.telegram.sendMessage(chatId, `Saved. ${savedIds.length} record${savedIds.length === 1 ? "" : "s"}.`, {
      inline_keyboard: [[{ text: "Undo", callback_data: "undo" }]],
    });
  } catch (error) {
    console.error("telegram confirmation failed", error instanceof Error ? `${error.name}: ${error.message}` : typeof error);
    return deps.telegram.sendMessage(chatId, "Could not save. The pending draft is still available.");
  }
}

async function processCallbackQuery(callbackQuery: TelegramCallbackQuery, deps: TelegramDeps): Promise<void> {
  await deps.telegram.answerCallbackQuery(callbackQuery.id);
  const message = callbackQuery.message;
  if (!message || message.chat.type !== "private" || callbackQuery.from.id !== message.chat.id) return;
  const chatId = message.chat.id;
  const userId = await deps.telegramStore.findTelegramUserId(chatId);
  if (userId === null) return sendLinkInstructions(chatId, deps);

  const callbackData = callbackQuery.data ?? "";
  const nowSec = Math.floor(deps.now().getTime() / 1000);

  if (callbackData === "unlink:confirm") {
    await deps.telegramStore.unlinkTelegram(chatId);
    return deps.telegram.sendMessage(chatId, "Telegram unlinked. Saved Masroof records are unchanged.");
  }
  if (callbackData === "unlink:cancel") return deps.telegram.sendMessage(chatId, "Unlink cancelled.");
  if (callbackData === "undo") return undoLastSave(userId, chatId, deps);

  const pendingDraft = await deps.telegramStore.getPendingDraft(userId, chatId);
  if (!activePendingDraft(pendingDraft, nowSec)) return deps.telegram.sendMessage(chatId, "No pending draft.");

  if (callbackData === "draft:confirm") return confirmDraft(userId, chatId, pendingDraft, deps);
  if (callbackData === "draft:cancel") {
    await discardPendingDraft(deps.db, deps.telegramStore, userId, chatId);
    return deps.telegram.sendMessage(chatId, "Draft cancelled. Saved records are unchanged.");
  }
  if (callbackData === "draft:edit") return sendEditKeyboard(chatId, pendingDraft, deps);
  if (callbackData === "edit:cancel") return clearEditing(pendingDraft, chatId, deps);

  return handleDraftEditCallback(callbackData, pendingDraft, chatId, userId, nowSec, deps);
}

async function undoLastSave(userId: number, chatId: string, deps: TelegramDeps): Promise<void> {
  const pendingDraft = await deps.telegramStore.getPendingDraft(userId, chatId);
  if (pendingDraft?.status !== "saved" || pendingDraft.savedIds.length === 0) return deps.telegram.sendMessage(chatId, "Nothing to undo.");
  for (const id of pendingDraft.savedIds) await softDeleteTxn(deps.db, userId, id);
  await deps.telegramStore.updatePendingDraft(userId, chatId, { status: "cancelled", savedIds: [] }, Math.floor(deps.now().getTime() / 1000));
  return deps.telegram.sendMessage(chatId, "Saved records undone.");
}

async function handleDraftEditCallback(
  callbackData: string,
  pendingDraft: PendingDraftRecord,
  chatId: string,
  userId: number,
  nowSec: number,
  deps: TelegramDeps,
): Promise<void> {
  const [kind, rawIndex, ...rest] = callbackData.split(":");
  const index = Number(kind === "draft" && rawIndex === "remove" ? rest[0] : rawIndex);
  if (!Number.isInteger(index)) return;

  if (kind === "draft" && rawIndex === "remove") {
    return updateEditedDraft(userId, chatId, pendingDraft, applyDraftEdit(pendingDraft.editedDrafts, index, "remove", ""), deps);
  }

  if (kind === "edit" && isDraftEditField(rest[0] ?? "")) {
    const field = rest[0] as DraftEditField;
    if (field === "type") return deps.telegram.sendMessage(chatId, `Choose a type for draft ${index + 1}.`, typeKeyboard(index));
    if (field === "category") {
      const categories = await getCategories(deps.db);
      const draftKind = pendingDraft.editedDrafts[index]?.type ?? "expense";
      return deps.telegram.sendMessage(chatId, `Choose a category for draft ${index + 1}.`, categoryKeyboard(index, draftKind, categories));
    }
    await deps.telegramStore.updatePendingDraft(userId, chatId, { editingDraftIndex: index, editingField: field }, nowSec);
    return deps.telegram.sendMessage(chatId, `Send the new ${field} for draft ${index + 1}.`);
  }

  if (kind === "type" && (rest[0] === "income" || rest[0] === "expense")) {
    return applyTelegramTypeChange(userId, chatId, pendingDraft, index, rest[0], deps);
  }

  if (kind === "draft-select") return deps.telegram.sendMessage(chatId, `Draft ${index + 1}`, editKeyboard(index));

  if (kind === "category") {
    const edited = applyDraftEdit(pendingDraft.editedDrafts, index, "category", rest[0] ?? "");
    return updateEditedDraft(userId, chatId, pendingDraft, edited, deps);
  }

  if (kind === "draft" && rawIndex === "edit") return sendEditKeyboard(chatId, pendingDraft, deps);
}

function isDraftEditField(field: string): field is DraftEditField {
  return field === "amount" || field === "type" || field === "category" || field === "date" || field === "note";
}

async function sendEditKeyboard(chatId: string, pendingDraft: PendingDraftRecord, deps: TelegramDeps): Promise<void> {
  if (pendingDraft.editedDrafts.length === 0) return deps.telegram.sendMessage(chatId, "No drafts to edit.");
  if (pendingDraft.editedDrafts.length === 1) return deps.telegram.sendMessage(chatId, renderPendingDraft(pendingDraft), editKeyboard(0));
  const rows = pendingDraft.editedDrafts.map((draft, index) => [{ text: `${index + 1}. ${draft.type} ${draft.amount / 100}`, callback_data: `draft-select:${index}` }]);
  const keyboard: TelegramInlineKeyboard = { inline_keyboard: [...rows, [{ text: "Cancel editing", callback_data: "edit:cancel" }]] };
  return deps.telegram.sendMessage(chatId, "Choose a draft. Note editing is available directly; use Confirm when finished.", keyboard);
}

async function applyTextEdit(pendingDraft: PendingDraftRecord, value: string, deps: TelegramDeps): Promise<void> {
  const userId = pendingDraft.userId;
  const chatId = pendingDraft.address;
  const index = pendingDraft.editingDraftIndex ?? 0;
  const field = pendingDraft.editingField as DraftEditField;
  const edited = applyDraftEdit(pendingDraft.editedDrafts, index, field, value, todayCairo(deps.now()));
  if (edited === null) return deps.telegram.sendMessage(chatId, `Invalid ${field}. Send a valid value or /cancel.`);
  await updateEditedDraft(userId, chatId, pendingDraft, edited, deps);
}

async function applyTelegramTypeChange(
  userId: number,
  chatId: string,
  pendingDraft: PendingDraftRecord,
  index: number,
  type: Draft["type"],
  deps: TelegramDeps,
): Promise<void> {
  const current = pendingDraft.editedDrafts[index];
  if (!current) return;
  const categories = await getCategories(deps.db);
  const categoryKind = categories.find((category) => category.key === current.categoryKey)?.kind;
  const fallback = categories.find((category) => category.kind === type && category.key === (type === "income" ? "salary" : "other"))
    ?? categories.find((category) => category.kind === type);
  const edited = applyDraftEdit(pendingDraft.editedDrafts, index, "type", type);
  if (!edited) return;
  if (categoryKind !== type && fallback) edited[index] = { ...edited[index], categoryKey: fallback.key };
  return updateEditedDraft(userId, chatId, pendingDraft, edited, deps);
}

async function updateEditedDraft(
  userId: number,
  chatId: string,
  pendingDraft: PendingDraftRecord,
  editedDrafts: Draft[] | null,
  deps: TelegramDeps,
): Promise<void> {
  if (editedDrafts === null) return deps.telegram.sendMessage(chatId, "Invalid edit. Nothing was changed.");
  const updated = await deps.telegramStore.updatePendingDraft(
    userId,
    chatId,
    { editedDrafts, editingDraftIndex: null, editingField: null },
    Math.floor(deps.now().getTime() / 1000),
  );
  if (!updated) return deps.telegram.sendMessage(chatId, "Draft changed. Please try again.");
  if (updated.editedDrafts.length === 0) return deps.telegram.sendMessage(chatId, "All drafts removed. Confirm is disabled.", { inline_keyboard: [[{ text: "Cancel", callback_data: "draft:cancel" }]] });
  return deps.telegram.sendMessage(chatId, renderPendingDraft(updated), draftKeyboard());
}

async function clearEditing(pendingDraft: PendingDraftRecord, chatId: string, deps: TelegramDeps): Promise<void> {
  await deps.telegramStore.updatePendingDraft(
    pendingDraft.userId,
    chatId,
    { editingDraftIndex: null, editingField: null },
    Math.floor(deps.now().getTime() / 1000),
  );
  return deps.telegram.sendMessage(chatId, renderPendingDraft(pendingDraft), draftKeyboard());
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

const helpText = "Commands: /help, /settings, /unlink, /cancel. Send text, voice, or receipt photos. Nothing is saved until Confirm.";



