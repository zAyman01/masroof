"use client";

import { useEffect } from "react";
import { MessageSquareTextIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ChatThread } from "@/lib/chat-history";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { cn } from "@/lib/utils";

function formatChatTime(ms: number, lang: Lang): string {
  try {
    return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(ms));
  } catch {
    return "";
  }
}

export function RecentChatsStrip({
  chats,
  t,
  lang,
  onSelect,
}: {
  chats: ChatThread[];
  t: Dict;
  lang: Lang;
  onSelect: (chatId: string) => void;
}) {
  const recent = chats.slice(0, 3);
  if (recent.length === 0) return null;
  return (
    <section aria-labelledby="recent-chats-heading" className="grid gap-2.5">
      <h2 id="recent-chats-heading" className="inline-flex items-center gap-2 text-sm font-bold text-ink-2">
        <MessageSquareTextIcon className="size-4 text-green" aria-hidden />
        {t.chatRecentTitle}
      </h2>
      <ul className="grid gap-2 sm:grid-cols-3">
        {recent.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => onSelect(c.id)}
              className="flex w-full flex-col items-start gap-1 rounded-lg border border-rule bg-paper px-3.5 py-2.5 text-start outline-none transition-[transform,border-color,background-color] duration-150 hover:-translate-y-0.5 hover:border-green/50 hover:bg-green-soft/40 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span dir="auto" className="line-clamp-1 w-full font-semibold text-ink">
                {c.title}
              </span>
              <span className="num flex flex-wrap items-center gap-x-2 text-xs text-ink-2">
                <span>{formatChatTime(c.updatedAt, lang)}</span>
                {c.linkedTxnIds.length > 0 && (
                  <span className="rounded-full bg-green-soft px-1.5 py-0.5 font-medium text-green">
                    {fill(t.chatSavedCount, { n: localDigits(c.linkedTxnIds.length, lang) })}
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ChatHistorySheet({
  open,
  onClose,
  chats,
  activeId,
  onSelect,
  onDelete,
  onNewChat,
  t,
  lang,
}: {
  open: boolean;
  onClose: () => void;
  chats: ChatThread[];
  activeId: string;
  onSelect: (chatId: string) => void;
  onDelete: (chatId: string) => void;
  onNewChat: () => void;
  t: Dict;
  lang: Lang;
}) {
  // While the sheet is open, the page behind must not scroll on a phone, and Escape closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="chat-history-title"
      className="fixed inset-0 z-50 flex items-end justify-center overscroll-contain bg-black/45 p-0 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="paper-stock flex max-h-[85dvh] w-full max-w-lg flex-col rounded-t-2xl border border-rule shadow-[var(--shadow-2)] max-sm:max-h-[calc(100dvh-env(safe-area-inset-top)-1rem)] sm:rounded-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-rule px-5 py-4">
          <h2 id="chat-history-title" className="font-display text-xl font-bold text-ink">
            {t.chatHistoryTitle}
          </h2>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              className="min-h-11 gap-1.5 px-3.5"
              onClick={() => {
                onNewChat();
                onClose();
              }}
            >
              <PlusIcon className="size-4" aria-hidden />
              {t.chatNew}
            </Button>
            <button
              type="button"
              onClick={onClose}
              className="grid size-11 place-items-center rounded-full text-ink-2 hover:bg-paper-2"
            >
              <XIcon className="size-5" aria-hidden />
              <span className="sr-only">{t.dialogClose}</span>
            </button>
          </div>
        </header>

        <div data-lenis-prevent className="flex-1 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {chats.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-2">{t.chatHistoryEmpty}</p>
          ) : (
            <ul className="space-y-2">
              {chats.map((c) => {
                const active = c.id === activeId;
                return (
                  <li
                    key={c.id}
                    className={cn(
                      "flex items-center gap-2 rounded-lg border p-2 transition-colors",
                      active ? "border-green/60 bg-green-soft/40" : "border-rule bg-paper hover:bg-paper-2/60",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(c.id);
                        onClose();
                      }}
                      className="min-w-0 flex-1 px-2 py-1 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      <p dir="auto" className="truncate font-semibold text-ink">
                        {c.title}
                      </p>
                      <p className="num mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-2">
                        <span>{formatChatTime(c.updatedAt, lang)}</span>
                        <span>· {fill(t.chatMessagesCount, { n: localDigits(c.messages.length, lang) })}</span>
                        {c.linkedTxnIds.length > 0 && (
                          <span className="rounded-full bg-green-soft px-1.5 py-0.5 font-medium text-green">
                            {fill(t.chatSavedCount, { n: localDigits(c.linkedTxnIds.length, lang) })}
                          </span>
                        )}
                      </p>
                    </button>
                    {c.serverThreadId === undefined && <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-11 shrink-0 text-ink-2 hover:text-destructive"
                      onClick={() => onDelete(c.id)}
                    >
                      <Trash2Icon className="size-4" aria-hidden />
                      <span className="sr-only">{t.chatDelete}</span>
                    </Button>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
