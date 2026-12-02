"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { useRouter } from "next/navigation";
import { PencilLineIcon, RotateCcwIcon } from "lucide-react";
import { Composer, MAX_ATTACHMENTS, type PendingAttachment } from "@/components/ask/Composer";
import { ReceiptUploadError, uploadReceiptImage } from "@/lib/evidence";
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
import { isConfirmation } from "@/lib/confirm";
import { parseErrorAction, type Draft, type EntrySource } from "@/lib/drafts";
import type { Dict, DictKey, Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

type AgentReply = { text: string; evidenceIds: number[]; drafts?: Draft[]; blocked?: boolean; reason?: string };
type ParseReply = { drafts?: Draft[]; blocked?: boolean; reason?: string; confirmIntent?: boolean };

/** /api/agent status -> the message shown in place of an answer. */
function errorKey(status: number): DictKey {
  if (status === 429) return "errRateLimited";
  if (status === 503) return "chatErrNotConfigured";
  if (status === 400) return "chatErrBadInput";
  return "chatErrUnavailable";
}

type OpenConfirm = { confirm: () => void };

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
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  // Synchronous guard: a double tap on Send posts once.
  const inFlight = useRef(false);
  const counter = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const attachmentsRef = useRef<PendingAttachment[]>([]);
  const openConfirmRef = useRef<OpenConfirm | null>(null);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages, pending]);

  const nextId = (role: string) => `${role}-${++counter.current}`;

  /** Runs one request; `build` turns the response into the model's reply. */
  async function run(
    update: (m: ChatMessage[]) => ChatMessage[],
    request: () => Promise<Response>,
    build: (res: Response) => Promise<ChatMessage | null>,
  ) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setMessages(update);
    let reply: ChatMessage | null = null;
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
    // Functional: anything added while the request was pending stays.
    if (reply) setMessages((m) => [...m, reply]);
  }

  const failed = (text: string): ChatMessage => ({ id: nextId("model"), role: "model", text, evidenceIds: [], failed: true });

  function ask(update: (m: ChatMessage[]) => ChatMessage[], receiptAttached: boolean) {
    const thread = update(messagesRef.current);
    return run(
      update,
      () =>
        apiFetch("/api/agent", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ history: buildHistory(thread), receiptAttached }),
        }),
      async (res) => {
        if (!res.ok) return failed(t[errorKey(res.status)]);
        const data = (await res.json()) as AgentReply;
        const reply: ChatMessage = {
          id: nextId("model"),
          role: "model",
          text: data.text,
          evidenceIds: data.evidenceIds ?? [],
          drafts: data.drafts,
          blocked: data.blocked,
        };
        if (data.drafts?.length) setSources((s) => ({ ...s, [reply.id]: "text" }));
        return reply;
      },
    );
  }

  function parse(body: FormData | { text: string }) {
    const pendingConfirm = openConfirmRef.current !== null;
    return run(
      (m) => m,
      () => {
        if (body instanceof FormData) {
          if (pendingConfirm) body.append("pendingConfirm", "1");
          return apiFetch("/api/parse", { method: "POST", body });
        }
        // Text parse doesn't carry pendingConfirm; confirm-by-yes is handled client-side.
        return apiFetch("/api/parse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      },
      async (res) => {
        if (!res.ok) {
          const action = parseErrorAction(res.status);
          return failed(action.kind === "setup" ? t.chatErrUnavailable : t[action.key]);
        }
        const data = (await res.json()) as ParseReply;
        if (data.confirmIntent) {
          openConfirmRef.current?.confirm();
          return null;
        }
        if (data.blocked) return { id: nextId("model"), role: "model", text: t.chatBlocked, evidenceIds: [], blocked: true };
        if (!data.drafts?.length) return failed(t.noDrafts);
        const reply: ChatMessage = { id: nextId("model"), role: "model", text: t.askVoiceReply, evidenceIds: [], drafts: data.drafts };
        setSources((s) => ({ ...s, [reply.id]: "voice" }));
        return reply;
      },
    );
  }

  function send(text: string) {
    const q = text.trim().slice(0, MAX_TEXT);
    const receiptAttached = attachmentsRef.current.length > 0;
    if ((!q && !receiptAttached) || inFlight.current) return;

    if (q && isConfirmation(q) && openConfirmRef.current) {
      openConfirmRef.current.confirm();
      setMessages((m) => [...m, { id: nextId("user"), role: "user", text: q, evidenceIds: [] }]);
      return;
    }

    const msg: ChatMessage = { id: nextId("user"), role: "user", text: q || t.receiptPhoto, evidenceIds: [] };
    void ask((m) => [...m, msg], receiptAttached);
  }

  async function onAudio(audio: Blob) {
    const form = new FormData();
    form.append("audio", audio, `voice.${audio.type.includes("ogg") ? "ogg" : "webm"}`);
    // A short "yes"/"ok" while a confirm card is open confirms it via /api/parse pendingConfirm.
    if (openConfirmRef.current) {
      void parse(form);
      return;
    }
    await transcribeAndSend(form);
  }

  /** Transcribe recorded voice with Whisper, then route the transcript through the agent. */
  async function transcribeAndSend(form: FormData) {
    try {
      const res = await apiFetch("/api/transcribe", { method: "POST", body: form });
      if (!res.ok) return toast.error(res.status === 503 ? t.errAiNotConfigured : res.status === 429 ? t.errRateLimited : t.errAiUnavailable);
      const { text } = (await res.json()) as { text: string };
      if (!text.trim()) return toast.error(t.noDrafts);
      send(text);
    } catch {
      toast.error(t.errNetwork);
    }
  }

  function onTranscript(text: string) {
    // A short confirmation while a confirm card is open confirms it without clicking.
    if (isConfirmation(text) && openConfirmRef.current) {
      openConfirmRef.current.confirm();
      return;
    }
    // Web Speech voice goes through the agent so it can ask for a receipt photo or accept "skip".
    send(text);
  }

  async function addFiles(files: File[]) {
    const room = MAX_ATTACHMENTS - attachmentsRef.current.length;
    if (room <= 0) {
      toast.error(t.askPhotoLimit);
      return;
    }
    const selected = files.slice(0, room);
    if (files.length > room) toast.error(t.askPhotoLimit);
    setUploading(true);
    try {
      for (const file of selected) {
        try {
          const receipt = await uploadReceiptImage(file);
          setAttachments((a) => (a.length >= MAX_ATTACHMENTS ? a : [...a, receipt]));
        } catch (e) {
          toast.error(t[e instanceof ReceiptUploadError ? e.key : "errNetwork"]);
        }
      }
    } finally {
      setUploading(false);
    }
  }

  function onDraft(draft: Draft, receiptIds: number[] = []) {
    const id = nextId("model");
    setMessages((m) => [...m, { id, role: "model", text: t.askVoiceReply, evidenceIds: [], drafts: [draft], receiptIds }]);
    setSources((s) => ({ ...s, [id]: "form" }));
    setManual(false);
  }

  const voice = useVoice({ t, onAudio, onTranscript });
  const lastId = messages.at(-1)?.id;
  const empty = messages.length === 0;
  const pendingEvidenceIds = attachments.map((a) => a.id);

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
                  <Button type="button" variant="outline" size="sm" className="h-11" onClick={() => void ask((all) => all.filter((x) => x.id !== m.id), attachmentsRef.current.length > 0)} disabled={pending}>
                    <RotateCcwIcon aria-hidden />
                    {t.chatRetry}
                  </Button>
                )}
              </div>
              {m.drafts?.length ? (
                <SaveCard
                  t={t}
                  lang={lang}
                  drafts={m.drafts}
                  source={sources[m.id] ?? "text"}
                  categories={categories}
                  today={today}
                  evidenceIds={m.receiptIds ?? pendingEvidenceIds}
                  registerConfirm={(fn) => {
                    openConfirmRef.current = fn ? { confirm: fn } : null;
                  }}
                  onSaved={() => setAttachments([])}
                />
              ) : null}
            </li>
          ),
        )}
      </ol>
      <div aria-live="polite" className="self-start empty:hidden">
        {pending && <NotebookLoader size="sm" label={t.chatThinking} />}
      </div>
      <div ref={endRef} />

      <Composer
        t={t}
        lang={lang}
        pending={pending}
        voice={voice}
        attachments={attachments}
        uploading={uploading}
        onAddFiles={(files) => void addFiles(files)}
        onRemoveAttachment={(id) => setAttachments((a) => a.filter((x) => x.id !== id))}
        onSend={send}
      />
      <ManualEntrySheet t={t} lang={lang} categories={categories} today={today} open={manual} onClose={() => setManual(false)} onDraft={onDraft} />
    </div>
  );
}
