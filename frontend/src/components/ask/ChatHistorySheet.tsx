"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MessageSquareTextIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ChatThread } from "@/lib/chat-history";
import { deleteServerThread, previewThreadDeletion, type ThreadDeletionPreview } from "@/lib/server-threads";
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
  busy,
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
  busy: boolean;
  t: Dict;
  lang: Lang;
}) {
  const [target, setTarget] = useState<ChatThread | null>(null);
  const [preview, setPreview] = useState<ThreadDeletionPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(false);
  const [changed, setChanged] = useState(false);
  const request = useRef(0);

  const cancelDelete = useCallback(() => {
    if (deleting) return;
    request.current += 1;
    setTarget(null);
    setPreview(null);
    setLoading(false);
    setError(false);
    setChanged(false);
  }, [deleting]);

  async function askDelete(chat: ChatThread) {
    const seq = ++request.current;
    setTarget(chat);
    setPreview(null);
    setError(false);
    setChanged(false);
    if (chat.serverThreadId === undefined) return;
    setLoading(true);
    try {
      const result = await previewThreadDeletion(chat.serverThreadId);
      if (request.current === seq) setPreview(result);
    } catch {
      if (request.current === seq) setError(true);
    } finally {
      if (request.current === seq) setLoading(false);
    }
  }

  async function confirmDelete() {
    if (!target || deleting || busy || (target.serverThreadId !== undefined && !preview)) return;
    setDeleting(true);
    setError(false);
    try {
      if (target.serverThreadId !== undefined && preview) {
        const result = await deleteServerThread(target.serverThreadId, preview.token);
        if (result.status === "changed") {
          setPreview(result.preview);
          setChanged(true);
          return;
        }
      }
      onDelete(target.id);
      setTarget(null);
      setPreview(null);
      setChanged(false);
    } catch {
      setError(true);
    } finally {
      setDeleting(false);
    }
  }

  // While the sheet is open, the page behind must not scroll on a phone, and Escape closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (target) cancelDelete();
        else onClose();
      }
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose, target, cancelDelete]);

  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="chat-history-title"
      className="fixed inset-0 z-50 flex items-end justify-center overscroll-contain bg-black/45 p-0 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !deleting) onClose();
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
              disabled={!!target || busy}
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
              disabled={deleting}
              className="grid size-11 place-items-center rounded-full text-ink-2 hover:bg-paper-2"
            >
              <XIcon className="size-5" aria-hidden />
              <span className="sr-only">{t.dialogClose}</span>
            </button>
          </div>
        </header>

        <div data-lenis-prevent className="flex-1 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {target ? (
            <section className="space-y-4" aria-label={t.chatDelete}>
              <h3 className="font-semibold text-ink">{t.chatDelete}</h3>
              <p dir="auto" className="break-words text-sm text-ink-2">{target.title}</p>
              <p className="text-sm text-ink-2">{t.chatDeleteHint}</p>
              {target.serverThreadId !== undefined && (
                <div className="space-y-2" aria-live="polite">
                  {loading && <p className="text-sm">{t.chatDeleteLoading}</p>}
                  {preview && (
                    <>
                      <h4 className="font-semibold text-ink">{t.chatDeleteMemories}</h4>
                      {preview.memories.length ? (
                        <ul className="list-disc space-y-1 ps-5 text-sm">
                          {preview.memories.map((memory) => (
                            <li key={memory.id} dir="auto" className="break-words whitespace-pre-wrap">{memory.text}</li>
                          ))}
                        </ul>
                      ) : <p className="text-sm text-ink-2">{t.chatDeleteNoMemories}</p>}
                    </>
                  )}
                </div>
              )}
              {changed && <p role="alert" className="text-sm text-ink-2">{t.chatDeleteChanged}</p>}
              {error && <p role="alert" className="text-sm text-destructive">{t.chatDeleteError}</p>}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={deleting} onClick={cancelDelete}>{t.cancel}</Button>
                {error && target.serverThreadId !== undefined && !preview && (
                  <Button type="button" variant="outline" disabled={loading} onClick={() => void askDelete(target)}>{t.chatRetry}</Button>
                )}
                <Button type="button" disabled={deleting || busy || loading || (target.serverThreadId !== undefined && !preview)}
                  onClick={() => void confirmDelete()}>{t.chatDelete}</Button>
              </div>
            </section>
          ) : chats.length === 0 ? (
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
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-11 shrink-0 text-ink-2 hover:text-destructive"
                      disabled={busy}
                      onClick={() => void askDelete(c)}
                    >
                      <Trash2Icon className="size-4" aria-hidden />
                      <span className="sr-only">{t.chatDelete}</span>
                    </Button>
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
