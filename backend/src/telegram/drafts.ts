import { toPiasters } from "@masroof/domain/money";
import type { Db } from "../db/client";
import { isRealDate, todayCairo } from "../lib/today";
import { evidenceStorage } from "../storage";
import { handleEntries } from "../routes/entries/handler";
import { executeAgentActions } from "../services/actions";
import type { Draft, Flag } from "../ai/postprocess";
import type { PendingDraftRecord, TelegramStore } from "./store";
import type { TelegramInlineKeyboard } from "./api";
import { formatActionLine, formatDraftLine, tgButtons, tgCopy, type TelegramCategoryLabel, type TelegramLocale } from "./i18n";

export const PENDING_DRAFT_TTL_SEC = 24 * 60 * 60;
const MAX_NOTE = 200;
const DATE_RANGE_DAYS = 60;

export type DraftEditField = "amount" | "type" | "category" | "date" | "note";

export type ConfirmBatchResult = {
  savedIds: number[];
  appliedActionCount: number;
  deletedEntryIds: number[];
  languageChangedTo?: "ar" | "en";
};

export function activePendingDraft(pendingDraft: PendingDraftRecord | null, nowSec: number): pendingDraft is PendingDraftRecord {
  return (
    pendingDraft !== null &&
    pendingDraft.status === "open" &&
    pendingDraft.expiresAt > nowSec &&
    (pendingDraft.editedDrafts.length > 0 || pendingDraft.pendingActions.length > 0)
  );
}

export function draftKeyboard(locale: TelegramLocale = "en", opts: { canEdit?: boolean } = {}): TelegramInlineKeyboard {
  const b = tgButtons(locale);
  const canEdit = opts.canEdit ?? true;
  const row = canEdit
    ? [
        { text: b.confirm, callback_data: "draft:confirm" },
        { text: b.edit, callback_data: "draft:edit" },
        { text: b.cancel, callback_data: "draft:cancel" },
      ]
    : [
        { text: b.confirm, callback_data: "draft:confirm" },
        { text: b.cancel, callback_data: "draft:cancel" },
      ];
  return { inline_keyboard: [row] };
}

export function renderPendingBatch(
  pendingDraft: PendingDraftRecord,
  categories: readonly TelegramCategoryLabel[] = [],
  locale: TelegramLocale = "en",
): string {
  const sections: string[] = [tgCopy.reviewHeading(locale)];
  const hasDrafts = pendingDraft.editedDrafts.length > 0;
  const hasActions = pendingDraft.pendingActions.length > 0;

  if (hasDrafts) {
    if (hasActions) sections.push(tgCopy.draftsHeading(locale));
    sections.push(
      pendingDraft.editedDrafts.map((draft, index) => formatDraftLine(index, draft, categories, locale)).join("\n"),
    );
  }
  if (hasActions) {
    if (hasDrafts) sections.push(tgCopy.actionsHeading(locale));
    sections.push(
      pendingDraft.pendingActions.map((action, index) => formatActionLine(index, action, categories, locale)).join("\n"),
    );
  }
  return sections.join("\n");
}

export const renderPendingDraft = renderPendingBatch;

export function editKeyboard(index: number, locale: TelegramLocale = "en"): TelegramInlineKeyboard {
  const b = tgButtons(locale);
  return {
    inline_keyboard: [
      [
        { text: b.amount, callback_data: `edit:${index}:amount` },
        { text: b.type, callback_data: `edit:${index}:type` },
      ],
      [
        { text: b.category, callback_data: `edit:${index}:category` },
        { text: b.date, callback_data: `edit:${index}:date` },
      ],
      [
        { text: b.note, callback_data: `edit:${index}:note` },
        { text: b.remove, callback_data: `draft:remove:${index}` },
      ],
      [{ text: b.cancelEditing, callback_data: "edit:cancel" }],
    ],
  };
}

export function typeKeyboard(index: number, locale: TelegramLocale = "en"): TelegramInlineKeyboard {
  const b = tgButtons(locale);
  return {
    inline_keyboard: [
      [
        { text: b.expense, callback_data: `type:${index}:expense` },
        { text: b.income, callback_data: `type:${index}:income` },
      ],
    ],
  };
}

export function categoryKeyboard(
  index: number,
  kind: Draft["type"],
  categories: readonly TelegramCategoryLabel[],
  locale: TelegramLocale = "en",
): TelegramInlineKeyboard {
  const b = tgButtons(locale);
  return {
    inline_keyboard: [
      ...categories
        .filter((category) => category.kind === kind)
        .map((category) => [
          {
            text: locale === "ar" ? (category.nameAr ?? category.nameEn ?? category.key) : (category.nameEn ?? category.nameAr ?? category.key),
            callback_data: `category:${index}:${category.key}`,
          },
        ]),
      [{ text: b.cancelEditing, callback_data: "edit:cancel" }],
    ],
  };
}

export function egpTextToPiasters(text: string): number | null {
  try {
    const amount = toPiasters(text.replace(/[,٬\s]/g, "").replace(/٫/g, "."));
    return amount > 0 ? amount : null;
  } catch {
    return null;
  }
}

export function recomputeDraftFlags(draft: Draft, today = todayCairo()): Flag[] {
  const flags: Flag[] = draft.flags.filter((flag) => flag !== "amount_invalid" && flag !== "date_out_of_range");
  if (draft.amount <= 0 || !Number.isSafeInteger(draft.amount)) flags.push("amount_invalid");
  if (!isRealDate(draft.date) || draft.date > today || draft.date < shiftDays(today, -DATE_RANGE_DAYS)) flags.push("date_out_of_range");
  return [...new Set(flags)];
}

function shiftDays(date: string, days: number): string {
  const shifted = new Date(`${date}T00:00:00.000Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

export function applyDraftEdit(drafts: Draft[], index: number, field: DraftEditField | "remove", value: string, today = todayCairo()): Draft[] | null {
  if (!Number.isInteger(index) || index < 0 || index >= drafts.length) return null;
  if (field === "remove") return drafts.filter((_, draftIndex) => draftIndex !== index);
  const draft = drafts[index];
  const edited = { ...draft };
  if (field === "amount") {
    const amount = egpTextToPiasters(value);
    if (amount === null) return null;
    edited.amount = amount;
  } else if (field === "type") {
    if (value !== "income" && value !== "expense") return null;
    edited.type = value;
  } else if (field === "category") {
    edited.categoryKey = value;
  } else if (field === "date") {
    if (!isRealDate(value)) return null;
    edited.date = value;
  } else if (field === "note") {
    edited.note = value.trim().slice(0, MAX_NOTE);
  }
  edited.flags = recomputeDraftFlags(edited, today);
  return drafts.map((candidate, draftIndex) => (draftIndex === index ? edited : candidate));
}

export function computeCorrected(original: Draft[], edited: Draft[]): { merchantNorm: string; categoryKey: string }[] {
  const before = new Map(original.map((draft) => [draft.draftId, draft.categoryKey]));
  const corrected = new Map<string, string>();
  for (const draft of edited) {
    if (before.get(draft.draftId) === draft.categoryKey || !draft.merchantNorm.trim()) continue;
    corrected.set(draft.merchantNorm.trim(), draft.categoryKey);
  }
  return [...corrected].map(([merchantNorm, categoryKey]) => ({ merchantNorm, categoryKey }));
}

export class DuplicateSalaryError extends Error {}

export async function confirmPendingDraft(
  db: Db,
  store: TelegramStore,
  userId: number,
  address: string,
  now: Date,
): Promise<ConfirmBatchResult | null> {
  const nowSec = Math.floor(now.getTime() / 1000);
  const pendingDraft = await store.getPendingDraft(userId, address);
  if (!activePendingDraft(pendingDraft, nowSec)) return null;
  const locked = await store.updatePendingDraft(userId, address, { status: "confirming" }, nowSec);
  if (!locked) return null;

  try {
    let savedIds: number[] = [];
    if (locked.editedDrafts.length > 0) {
      const response = await handleEntries(
        new Request("http://telegram.local/api/entries", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            batchId: locked.batchId,
            source: locked.source,
            entries: locked.editedDrafts,
            corrected: computeCorrected(locked.originalDrafts, locked.editedDrafts),
            evidenceIds: locked.evidenceIds,
          }),
        }),
        userId,
        { getDb: async () => db, now: () => now },
      );
      if (response.status === 409 && (await response.json()).code === "salary_already_recorded") {
        throw new DuplicateSalaryError();
      }
      if (!response.ok) throw new Error("telegram confirmation rejected");
      const saved = (await response.json()) as { ids?: unknown };
      if (!Array.isArray(saved.ids) || !saved.ids.every((id) => Number.isSafeInteger(id))) {
        throw new Error("telegram confirmation response invalid");
      }
      savedIds = saved.ids as number[];
    }

    let appliedActionCount = 0;
    let deletedEntryIds: number[] = [];
    let languageChangedTo: "ar" | "en" | undefined;
    if (locked.pendingActions.length > 0) {
      const actionResult = await executeAgentActions(db, userId, locked.pendingActions, now, locked.batchId);
      appliedActionCount = actionResult.results.length;
      deletedEntryIds = actionResult.deletedEntryIds;
      languageChangedTo = actionResult.languageChangedTo;
    }

    await store.updatePendingDraft(
      userId,
      address,
      { status: "saved", savedIds, deletedEntryIds },
      nowSec,
    );
    return { savedIds, appliedActionCount, deletedEntryIds, languageChangedTo };
  } catch (error) {
    await store.updatePendingDraft(userId, address, { status: "open" }, nowSec);
    throw error;
  }
}

export async function discardPendingDraft(db: Db, store: TelegramStore, userId: number, address: string): Promise<void> {
  const pendingDraft = await store.getPendingDraft(userId, address);
  if (!pendingDraft) return;
  const evidence = await db.getEvidence(userId, pendingDraft.evidenceIds);
  const pendingEvidence = evidence.filter((candidate) => candidate.transactionId === null);
  if (pendingEvidence.length > 0) {
    const storage = evidenceStorage();
    for (const receipt of pendingEvidence) await storage.remove(receipt.storagePath);
    await db.deletePendingEvidence(userId, pendingEvidence.map((receipt) => receipt.id));
  }
  await store.deletePendingDraft(userId, address);
}
