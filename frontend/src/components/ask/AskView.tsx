"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { useRouter } from "next/navigation";
import { PencilLineIcon, RotateCcwIcon } from "lucide-react";
import { Composer } from "@/components/ask/Composer";
import { ExamplePrompts } from "@/components/ask/ExamplePrompts";
import { ManualEntrySheet } from "@/components/ask/ManualEntrySheet";
import { SaveCard } from "@/components/ask/SaveCard";
import { useVoice } from "@/components/ask/useVoice";
import { VoiceHero } from "@/components/ask/VoiceHero";
import { EvidenceChips } from "@/components/EvidenceChips";
import { NotebookLoader } from "@/components/NotebookLoader";
import { Button } from "@/components/ui/button";
import type { CategoryOption } from "@/lib/category-options";
import { buildHistory, isHandwritten, MAX_TEXT, type ChatMessage } from "@/lib/chat";
import { parseErrorAction, type Draft, type EntrySource } from "@/lib/drafts";
import type { Dict, DictKey, Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type AgentReply = { text: string; evidenceIds: number[]; drafts?: Draft[] };

/** /api/agent status -> the message shown in place of an answer. */
function errorKey(status: number): DictKey {
  if (status === 503) return "chatErrNotConfigured";
  if (status === 400) return "chatErrBadInput";
  return "chatErrUnavailable";
}

/**
 * Ask: one thread for questions and for logging. Typed text goes to /api/agent, voice to /api/parse,
 * the manual form builds a draft locally. Any draft renders a SaveCard; nothing is saved until Save.
 * A failed answer is a plain message with a retry and is never sent back to the model.
 */
export function AskView({ t, lang, categories, today }: { t: Dict; lang: Lang; categories: CategoryOption[]; today: string }) {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sources, setSources] = useState<Record<string, EntrySource>>({});
  const [pending, setPending] = useState(false);
  const [manual, setManual] = useState(false);
  // Synchronous guard: a double tap on Send posts once.
  const inFlight = useRef(false);
  const counter = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages, pending]);

  const nextId = (role: string) => `${role}-${++counter.current}`;

  /** Runs one request; `build` turns the response into the model's reply. Returns false when the user was sent to setup. */
  async function run(update: (m: ChatMessage[]) => ChatMessage[], request: () => Promise<Response>, build: (res: Response) => Promise<ChatMessage>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setMessages(update);
    let reply: ChatMessage;
    try {
      const res = await request();
      if (res.status === 409) {
        router.push("/setup");
        return;
      }
      reply = await build(res);
    } catch {
      reply = { id: nextId("model"), role: "model", text: t.errNetwork, evidenceIds: [], failed: true };
    } finally {
      inFlight.current = false;
      setPending(false);
    }
    // Functional: anything added while the request was pending (a manual draft, a saved card) stays.
    setMessages((m) => [...m, reply]);
  }

  const failed = (text: string): ChatMessage => ({ id: nextId("model"), role: "model", text, evidenceIds: [], failed: true });

  function ask(update: (m: ChatMessage[]) => ChatMessage[]) {
    const thread = update(messagesRef.current);
    return run(
      update,
      () =>
        apiFetch("/api/agent", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ history: buildHistory(thread) }),
        }),
      async (res) => {
        if (!res.ok) return failed(t[errorKey(res.status)]);
        const data = (await res.json()) as AgentReply;
        const reply: ChatMessage = { id: nextId("model"), role: "model", text: data.text, evidenceIds: data.evidenceIds ?? [], drafts: data.drafts };
        if (data.drafts?.length) setSources((s) => ({ ...s, [reply.id]: "text" }));
        return reply;
      },
    );
  }

  function parse(body: FormData | { text: string }) {
    return run(
      (m) => m,
      () =>
        body instanceof FormData
          ? apiFetch("/api/parse", { method: "POST", body })
          : apiFetch("/api/parse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      async (res) => {
        if (!res.ok) {
          const action = parseErrorAction(res.status);
          return failed(action.kind === "setup" ? t.chatErrUnavailable : t[action.key]);
        }
        const data = (await res.json()) as { drafts?: Draft[] };
        if (!data.drafts?.length) return failed(t.noDrafts);
        const reply: ChatMessage = { id: nextId("model"), role: "model", text: t.askVoiceReply, evidenceIds: [], drafts: data.drafts };
        setSources((s) => ({ ...s, [reply.id]: "voice" }));
        return reply;
      },
    );
  }

  function send(text: string) {
    const q = text.trim().slice(0, MAX_TEXT);
    if (!q || inFlight.current) return;
    const msg: ChatMessage = { id: nextId("user"), role: "user", text: q, evidenceIds: [] };
    void ask((m) => [...m, msg]);
  }

  function onAudio(audio: Blob) {
    const fd = new FormData();
    fd.append("audio", audio, `voice.${audio.type.includes("ogg") ? "ogg" : "webm"}`);
    void parse(fd);
  }

  function onDraft(draft: Draft) {
    const id = nextId("model");
    setMessages((m) => [...m, { id, role: "model", text: t.askVoiceReply, evidenceIds: [], drafts: [draft] }]);
    setSources((s) => ({ ...s, [id]: "form" }));
    setManual(false);
  }

  const voice = useVoice({ t, onAudio, onTranscript: (x) => void parse({ text: x }) });
  const lastId = messages.at(-1)?.id;
  const empty = messages.length === 0;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="space-y-2">
          <h1 className="font-display text-[clamp(1.875rem,4.8vw,2.75rem)] leading-tight font-bold">{t.askTitle}</h1>
          <p className="max-w-prose text-ink-2">{t.askIntro}</p>
        </div>
        <button
          type="button"
          onClick={() => setManual(true)}
          className="inline-flex h-11 items-center gap-1.5 rounded-full border border-rule px-4 text-sm font-bold text-green outline-none transition-colors hover:border-green/50 hover:bg-green-soft focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <PencilLineIcon className="size-4" aria-hidden />
          {t.askManual}
        </button>
      </header>

      {empty && (
        <div className="grid gap-6">
          <VoiceHero t={t} lang={lang} voice={voice} pending={pending} />
          <ExamplePrompts t={t} onPick={send} />
        </div>
      )}

      <ol aria-live="polite" aria-relevant="additions" className="ruled pad-margin -mx-[var(--margin-x)] flex flex-col gap-5 py-2 empty:hidden">
        {messages.map((m) =>
          m.role === "user" ? (
            <li key={m.id} className="flex justify-end">
              <p className="sr-only">{t.chatYou}:</p>
              <p
                dir="auto"
                className={cn(
                  "max-w-[85%] rounded-2xl rounded-ee-sm bg-green-soft px-4 py-2 whitespace-pre-wrap text-blue",
                  isHandwritten(m.text) ? "font-hand text-[1.375rem] leading-snug" : "leading-relaxed",
                )}
              >
                {m.text}
              </p>
            </li>
          ) : (
            <li key={m.id} className="space-y-3">
              <div className={cn("paper-slip max-w-[92%] space-y-3 rounded-sm px-4 py-3", m.failed && "border-s-[3px]! border-s-stamp!")}>
                <p className="sr-only">{t.chatAssistant}:</p>
                <p className="leading-relaxed whitespace-pre-wrap">{m.text}</p>
                {m.evidenceIds.length > 0 && (
                  <div className="border-t border-dashed border-rule pt-2.5">
                    <EvidenceChips ids={m.evidenceIds} t={t} lang={lang} />
                  </div>
                )}
                {/* Retry re-asks the agent, so only an agent failure (it follows a user message) can retry. */}
                {m.failed && m.id === lastId && messages.at(-2)?.role === "user" && (
                  <Button type="button" variant="outline" size="sm" className="h-11" onClick={() => void ask((all) => all.filter((x) => x.id !== m.id))} disabled={pending}>
                    <RotateCcwIcon aria-hidden />
                    {t.chatRetry}
                  </Button>
                )}
              </div>
              {m.drafts?.length ? (
                <SaveCard t={t} lang={lang} drafts={m.drafts} source={sources[m.id] ?? "text"} categories={categories} today={today} />
              ) : null}
            </li>
          ),
        )}
      </ol>
      {/* Outside the aria-live list, so the status is announced once and not as a list addition. */}
      {/* The live region stays mounted so the loader's caption is announced when it appears. */}
      <div aria-live="polite" className="self-start empty:hidden">
        {pending && <NotebookLoader size="sm" label={t.chatThinking} />}
      </div>
      <div ref={endRef} />

      <Composer t={t} lang={lang} pending={pending} voice={voice} onSend={send} />
      <ManualEntrySheet t={t} lang={lang} categories={categories} today={today} open={manual} onClose={() => setManual(false)} onDraft={onDraft} />
    </div>
  );
}
