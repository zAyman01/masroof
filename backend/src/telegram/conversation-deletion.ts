import { confirmConversationDeletion, previewConversationDeletion } from "../conversations/deletion";
import type { TelegramDeps } from "./handler";
import { tgButtons, type TelegramLocale } from "./i18n";

const PAGE_SIZE = 8;
const copy = (locale: TelegramLocale, ar: string, en: string) => locale === "ar" ? ar : en;

function dateLabel(seconds: number): string {
  return new Date(seconds * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

export async function showConversationList(userId: number, chatId: string, locale: TelegramLocale, deps: TelegramDeps, page = 0) {
  const conversations = await deps.telegramStore.listConversations(userId, "telegram");
  if (!conversations.length) {
    return deps.telegram.sendMessage(chatId, copy(locale, "مفيش محادثات تيليجرام محفوظة.", "No saved Telegram conversations."));
  }
  const lastPage = Math.floor((conversations.length - 1) / PAGE_SIZE);
  const currentPage = Math.min(page, lastPage);
  const rows = conversations.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map((conversation) => [{
    text: `#${conversation.id} · ${dateLabel(conversation.updatedAt)}`,
    callback_data: `conv:select:${conversation.id.toString(36)}`,
  }]);
  const navigation: { text: string; callback_data: string }[] = [];
  if (currentPage > 0) navigation.push({ text: copy(locale, "السابق", "Previous"), callback_data: `conv:page:${currentPage - 1}` });
  if (currentPage < lastPage) navigation.push({ text: copy(locale, "التالي", "Next"), callback_data: `conv:page:${currentPage + 1}` });
  if (navigation.length) rows.push(navigation);
  return deps.telegram.sendMessage(chatId, copy(locale, "اختار محادثة تيليجرام لمراجعة حذفها.", "Select a Telegram conversation to review for deletion."), { inline_keyboard: rows });
}

async function showPreview(userId: number, chatId: string, id: number, locale: TelegramLocale, deps: TelegramDeps) {
  const preview = await previewConversationDeletion(deps.db, userId, "telegram", id);
  if (!preview) return deps.telegram.sendMessage(chatId, copy(locale, "المحادثة غير موجودة.", "Conversation not found."));
  const messages = await deps.telegramStore.listConversationMessages(userId, "telegram", id, 3);
  const b = tgButtons(locale);
  const token = Buffer.from(preview.token, "hex").toString("base64url");
  const lines = [
    copy(locale, `مراجعة حذف المحادثة #${id}`, `Review deletion of conversation #${id}`),
    copy(locale, "آخر الرسائل:", "Recent messages:"),
    ...messages.map((message) => `${message.role === "user" ? copy(locale, "أنت", "You") : copy(locale, "مساعد مصروف", "Masroof")}: ${message.text.slice(0, 250)}`),
    copy(locale, "الذكريات المرتبطة بالمحادثة فقط التي ستحذف:", "Personal memories exclusive to this conversation that will be deleted:"),
    ...(preview.memories.length ? preview.memories.map((memory) => `• ${memory.text}`) : [copy(locale, "لا توجد.", "None.")]),
    copy(locale, "الحذف نهائي. معاملاتك المالية لن تتغير.", "Deletion is permanent. Financial records will remain unchanged."),
  ];
  const controls = { inline_keyboard: [[
    { text: copy(locale, "تأكيد الحذف", "Confirm deletion"), callback_data: `conv:del:${id.toString(36)}:${token}` },
    { text: b.cancel, callback_data: "conv:cancel" },
  ]] };
  return deps.telegram.sendMessage(chatId, lines.join("\n"), controls);
}

export async function handleConversationCallback(data: string, userId: number, chatId: string, locale: TelegramLocale, deps: TelegramDeps) {
  if (data === "conv:cancel") return deps.telegram.sendMessage(chatId, copy(locale, "تم إلغاء الحذف.", "Deletion cancelled."));
  const page = /^conv:page:(\d{1,6})$/.exec(data);
  if (page) return showConversationList(userId, chatId, locale, deps, Number(page[1]));
  const select = /^conv:select:([0-9a-z]{1,11})$/.exec(data);
  const deletion = /^conv:del:([0-9a-z]{1,11}):([A-Za-z0-9_-]{43})$/.exec(data);
  const id = Number.parseInt(select?.[1] ?? deletion?.[1] ?? "", 36);
  if (!Number.isSafeInteger(id) || id <= 0) return;
  if (select) return showPreview(userId, chatId, id, locale, deps);
  if (!deletion) return;
  const token = Buffer.from(deletion[2], "base64url").toString("hex");
  const result = await confirmConversationDeletion(deps.db, userId, "telegram", id, token);
  if (result.status === "changed") {
    await deps.telegram.sendMessage(chatId, copy(locale, "اتغيرت المحادثة أو الذكريات المرتبطة. راجع الحذف مرة تانية.", "The conversation or associated memories changed. Review deletion again."));
    return showPreview(userId, chatId, id, locale, deps);
  }
  return deps.telegram.sendMessage(chatId, result.status === "deleted"
    ? copy(locale, "تم حذف المحادثة والذكريات المعروضة.", "Conversation and the listed memories deleted.")
    : copy(locale, "المحادثة غير موجودة.", "Conversation not found."));
}
