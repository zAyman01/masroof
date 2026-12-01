"use client";

import { useEffect, useId, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { useRouter } from "next/navigation";
import { CheckCircle2Icon, Loader2Icon, RotateCcwIcon, SendIcon } from "lucide-react";
import type { Draft } from "@/lib/drafts";
import { ConfirmCard } from "@/components/ConfirmCard";
import { EvidenceChips } from "@/components/EvidenceChips";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { CategoryOption } from "@/lib/category-options";
import { buildHistory, MAX_TEXT, type ChatMessage } from "@/lib/chat";
import type { Dict, DictKey, Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type DraftState = "open" | "saved" | "closed";
type AgentReply = { text: string; evidenceIds: number[]; drafts?: Draft[] };

/** /api/agent status -> the message shown in place of an answer. */
function errorKey(status: number): DictKey {
  if (status === 503) return "chatErrNotConfigured";
  if (status === 400) return "chatErrBadInput";
  return "chatErrUnavailable";
}

/**
 * The chat with the read-only agent. Each answer shows its evidence as `#id` chips. When an answer
 * carries drafts, a ConfirmCard under it saves them through /api/entries (the agent never writes).
 * A failed answer shows a plain message with a retry and is never sent back to the model.
 */
export function ChatThread({
  t,
  lang,
  categories,
  today,
}: {
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
  today: string;
}) {
  const router = useRouter();
  const ids = useId();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [drafts, setDrafts] = useState<Record<string, DraftState>>({});
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  // Synchronous guard: a double tap on Send posts once.
  const inFlight = useRef(false);
  const counter = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages, pending]);

  const nextId = (role: string) => `${role}-${++counter.current}`;

  async function ask(thread: ChatMessage[]) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setMessages(thread);
    let reply: ChatMessage;
    try {
      const res = await apiFetch("/api/agent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ history: buildHistory(thread) }),
      });
      if (res.status === 409) {
        router.push("/setup");
        return;
      }
      if (!res.ok) {
        reply = { id: nextId("model"), role: "model", text: t[errorKey(res.status)], evidenceIds: [], failed: true };
      } else {
        const data = (await res.json()) as AgentReply;
        reply = { id: nextId("model"), role: "model", text: data.text, evidenceIds: data.evidenceIds ?? [], drafts: data.drafts };
        if (data.drafts?.length) setDrafts((d) => ({ ...d, [reply.id]: "open" }));
      }
    } catch {
      reply = { id: nextId("model"), role: "model", text: t.errNetwork, evidenceIds: [], failed: true };
    } finally {
      inFlight.current = false;
      setPending(false);
    }
    setMessages([...thread, reply]);
  }

  function send(text: string) {
    const q = text.trim().slice(0, MAX_TEXT);
    if (!q || inFlight.current) return;
    setInput("");
    void ask([...messages, { id: nextId("user"), role: "user", text: q, evidenceIds: [] }]);
  }

  function retry(failedId: string) {
    void ask(messages.filter((m) => m.id !== failedId));
  }

  const suggestions = [t.chatSuggest1, t.chatSuggest2, t.chatSuggest3, t.chatSuggest4];
  const lastId = messages.at(-1)?.id;

  return (
    <div className="flex flex-col gap-5">
      {messages.length === 0 && (
        <section aria-labelledby={`${ids}-try`} className="space-y-3">
          <h2 id={`${ids}-try`} className="text-sm font-medium text-muted-foreground">
            {t.chatEmpty}
          </h2>
          <ul className="flex flex-wrap gap-2">
            {suggestions.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  onClick={() => send(s)}
                  className="rounded-full bg-card px-4 py-2 text-start text-sm ring-1 ring-border outline-none transition-colors hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {s}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ol aria-live="polite" aria-relevant="additions" className="flex flex-col gap-4">
        {messages.map((m) =>
          m.role === "user" ? (
            <li key={m.id} className="flex justify-end">
              <p className="sr-only">{t.chatYou}:</p>
              <p
                dir="auto"
                className="max-w-[85%] rounded-2xl rounded-ee-md bg-primary px-4 py-2.5 text-primary-foreground whitespace-pre-wrap"
              >
                {m.text}
              </p>
            </li>
          ) : (
            <li key={m.id} className="space-y-3">
              <div
                className={cn(
                  "max-w-[92%] space-y-3 rounded-2xl rounded-ss-md bg-card px-4 py-3 ring-1 ring-border",
                  m.failed && "bg-flag-soft/70 ring-flag/40",
                )}
              >
                <p className="sr-only">{t.chatAssistant}:</p>
                <p className="leading-relaxed whitespace-pre-wrap">{m.text}</p>
                {m.evidenceIds.length > 0 && (
                  <div className="border-t border-dashed border-border pt-2.5">
                    <EvidenceChips ids={m.evidenceIds} t={t} lang={lang} />
                  </div>
                )}
                {m.failed && m.id === lastId && (
                  <Button type="button" variant="outline" size="sm" onClick={() => retry(m.id)} disabled={pending}>
                    <RotateCcwIcon aria-hidden />
                    {t.chatRetry}
                  </Button>
                )}
              </div>
              {m.drafts?.length && drafts[m.id] === "open" ? (
                <div className="rounded-2xl bg-paper p-3 sm:p-4">
                  <ConfirmCard
                    t={t}
                    lang={lang}
                    drafts={m.drafts}
                    source="text"
                    categories={categories}
                    today={today}
                    onCancel={() => setDrafts((d) => ({ ...d, [m.id]: "closed" }))}
                    onSaved={() => setDrafts((d) => ({ ...d, [m.id]: "saved" }))}
                  />
                </div>
              ) : null}
              {drafts[m.id] === "saved" && (
                <p role="status" className="flex items-center gap-2 text-sm font-medium text-primary">
                  <CheckCircle2Icon className="size-4" aria-hidden />
                  {t.chatDraftsSaved}
                </p>
              )}
            </li>
          ),
        )}
      </ol>
      {/* Outside the aria-live list, so the status is announced once and not as a list addition. */}
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground empty:hidden">
        {pending && (
          <>
            <Loader2Icon className="size-4 animate-spin" aria-hidden />
            {t.chatThinking}
          </>
        )}
      </p>
      <div ref={endRef} />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="sticky bottom-20 z-10 sm:bottom-4"
      >
        <Label htmlFor={`${ids}-q`} className="sr-only">
          {t.chatInputLabel}
        </Label>
        <div className="flex items-end gap-2 rounded-2xl bg-card p-2 shadow-[0_6px_24px_-12px_rgb(20_48_43/0.35)] ring-1 ring-border focus-within:ring-2 focus-within:ring-ring">
          <textarea
            id={`${ids}-q`}
            ref={inputRef}
            rows={1}
            dir="auto"
            value={input}
            maxLength={MAX_TEXT}
            placeholder={t.chatPlaceholder}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(input);
              }
            }}
            className="field-sizing-content max-h-40 min-h-11 flex-1 resize-none bg-transparent px-2 py-2.5 outline-none placeholder:text-muted-foreground"
          />
          <Button type="submit" size="icon" className="size-11 shrink-0 rounded-xl" disabled={pending || !input.trim()}>
            <SendIcon className="rtl:-scale-x-100" aria-hidden />
            <span className="sr-only">{t.chatSend}</span>
          </Button>
        </div>
      </form>
    </div>
  );
}
