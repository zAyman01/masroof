"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { apiFetch } from "@/lib/api";
import { useRouter } from "next/navigation";
import { HistoryIcon, PencilLineIcon, PlusIcon, RotateCcwIcon } from "lucide-react";
import { LegacyMemoryPicker } from "@/components/ask/LegacyMemoryPicker";
import { ActionCard } from "@/components/ask/ActionCard";
import { ChatHistorySheet, RecentChatsStrip } from "@/components/ask/ChatHistorySheet";
import { Composer, MAX_ATTACHMENTS, type PendingAttachment } from "@/components/ask/Composer";
import { ReceiptUploadError, uploadReceiptImage } from "@/lib/evidence";
import { ExamplePrompts } from "@/components/ask/ExamplePrompts";
import { ManualEntrySheet } from "@/components/ask/ManualEntrySheet";
import { SaveCard } from "@/components/ask/SaveCard";
import { useVoice } from "@/components/ask/useVoice";
import { VoiceHero } from "@/components/ask/VoiceHero";
import { EvidenceChips } from "@/components/EvidenceChips";
import { NotebookLoader } from "@/components/NotebookLoader";
import type { SpendingChannelOption } from "@/components/SpendingChannelPicker";
import { Button } from "@/components/ui/button";
import type { AgentAction } from "@/lib/actions";
import type { CategoryOption } from "@/lib/category-options";
import { Answer } from "@/components/ask/Answer";
import { LogoMark } from "@/components/Logo";
import { isHandwritten, MAX_TEXT, textDir, type ChatMessage } from "@/lib/chat";
import { agentTurn, createServerThread, listServerThreads, mergeServerThreads, readServerThread, restoreServerMessages, updateThreadList } from "@/lib/server-threads";
import { deleteChat, getChat, linkTxnsToChat, loadChats, pruneServerChats, saveChat, unlinkTxnsFromChat, type ChatThread } from "@/lib/chat-history";
import { isConfirmation } from "@/lib/confirm";
import { type Draft, type EntrySource } from "@/lib/drafts";
import { dirOf, type Dict, type DictKey, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

type AgentReply = { text: string; evidenceIds: number[]; drafts?: Draft[]; actions?: AgentAction[]; blocked?: boolean; reason?: string };

/** /api/agent status + optional server `code` -> detailed message shown in place of an answer. */
function agentErrorKey(status: number, code?: string): DictKey {
  if (code === "timeout" || status === 504) return "chatErrTimeout";
  if (code === "upstream_rate_limit") return "chatErrBusy";
  if (status === 429) return "errRateLimited";
  if (code === "not_configured" || status === 503) return "chatErrNotConfigured";
  if (code === "invalid_input" || status === 400) return "chatErrBadInput";
  return "chatErrUnavailable";
}

function transcribeErrorKey(status: number, code?: string): DictKey {
  if (code === "inaudible" || status === 422) return "voiceInaudible";
  if (status === 413) return "audioTooLarge";
  if (status === 415) return "errUnsupportedAudio";
  if (status === 429) return "errRateLimited";
  if (status === 503) return "errAiNotConfigured";
  return "voiceErrFailed";
}

type OpenConfirm = { confirm: () => void };

/**
 * Ask: one thread for questions, logging, and actions. Typed text goes to /api/agent; voice
 * transcribes via /api/transcribe first and shows what it caught for confirmation before sending;
 * the manual form builds a draft locally. Drafts render a SaveCard and proposed actions render an
 * ActionCard; nothing is saved until Confirm.
 */
export function AskView({
  t,
  lang,
  categories,
  spendingChannels = [],
  defaultChannelId = null,
  today,
  userId,
  initialChatId = null,
}: {
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
  spendingChannels?: SpendingChannelOption[];
  /** The channel the user used last; drafts that name none start there instead of unassigned. */
  defaultChannelId?: number | null;
  today: string;
  userId?: number;
  initialChatId?: string | null;
}) {
  const router = useRouter();
  const [chatId, setChatId] = useState<string>(() => initialChatId || crypto.randomUUID());
  const [chats, setChats] = useState<ChatThread[]>([]);
  const [serverThreadId, setServerThreadId] = useState<number | undefined>();
  const serverIdRef = useRef<number | undefined>(undefined);
  const legacyRef = useRef(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sources, setSources] = useState<Record<string, EntrySource>>({});
  const [input, setInput] = useState("");
  const [voiceDraft, setVoiceDraft] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [pending, setPending] = useState(false);
  const [manual, setManual] = useState(false);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  // The newest answer is written in word by word; older ones (and failures) are already on the page.
  const [writingId, setWritingId] = useState<string | null>(null);
  // Synchronous guard: a double tap on Send posts once.
  const inFlight = useRef(false);
  const counter = useRef(0);
  const hydratedRef = useRef(false);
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
    if (userId === undefined) return;
    let cancelled = false;
    const stored = loadChats(userId);
    queueMicrotask(() => {
      if (cancelled) return;
      setChats(stored);
      hydratedRef.current = true;
      if (initialChatId) void openChat(initialChatId);
    });
    void listServerThreads().then((remote) => {
      if (!cancelled) {
        const cachedIds = stored.flatMap((chat) => chat.serverThreadId === undefined ? [] : [chat.serverThreadId]);
        const retained = pruneServerChats(userId, cachedIds, remote.map((chat) => chat.id));
        // A new thread may have been created while the listing was in flight.
        const listed = new Set(remote.map((chat) => chat.id));
        const added = retained.flatMap((chat) => chat.serverThreadId !== undefined && !cachedIds.includes(chat.serverThreadId) && !listed.has(chat.serverThreadId)
          ? [{ id: chat.serverThreadId, createdAt: chat.createdAt / 1000, updatedAt: chat.updatedAt / 1000 }]
          : []);
        setChats(mergeServerThreads(retained, [...remote, ...added], t.chatHistoryTitle));
      }
    }).catch(() => {
      // Device-local conversations remain available while offline.
    });
    return () => { cancelled = true; };
    // The initial URL is hydrated once per account or navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, initialChatId, t.chatHistoryTitle]);

  useEffect(() => {
    if (userId === undefined || !hydratedRef.current || messages.length === 0) return;
    const nextChats = saveChat(userId, { id: chatId, serverThreadId, messages });
    queueMicrotask(() => setChats((current) => updateThreadList(current, nextChats, t.chatHistoryTitle)));
    const targetUrl = `/ask?chat=${encodeURIComponent(chatId)}`;
    if (window.location.pathname === "/ask" && `${window.location.pathname}${window.location.search}` !== targetUrl) {
      window.history.replaceState(null, "", targetUrl);
    }
  }, [userId, chatId, messages, serverThreadId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages, pending]);

  const nextId = (role: string) => `${role}-${Date.now()}-${++counter.current}`;

  async function openChat(id: string) {
    if (userId === undefined || inFlight.current) return;
    const found = getChat(userId, id);
    const synthetic = /^server:(\d+)$/.exec(id);
    const remoteId = found?.serverThreadId ?? (synthetic ? Number(synthetic[1]) : undefined);
    if (!found && remoteId === undefined) return;
    inFlight.current = true;
    setPending(true);
    try {
      const restored = remoteId === undefined
        ? found!.messages
        : restoreServerMessages(await readServerThread(remoteId), found?.messages);
      openConfirmRef.current = null;
      serverIdRef.current = remoteId;
      setServerThreadId(remoteId);
      legacyRef.current = remoteId === undefined;
      setChatId(found?.id ?? id);
      setMessages(restored);
      setWritingId(null);
      setVoiceDraft(null);
      setVoiceError(null);
      setInput("");
      setAttachments([]);
      window.history.replaceState(null, "", `/ask?chat=${encodeURIComponent(found?.id ?? id)}`);
    } catch {
      toast.error(t.chatErrUnavailable);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  function startNewChat() {
    if (inFlight.current) return;
    openConfirmRef.current = null;
    serverIdRef.current = undefined;
    setServerThreadId(undefined);
    legacyRef.current = false;
    setChatId(crypto.randomUUID());
    setMessages([]);
    setWritingId(null);
    setVoiceDraft(null);
    setVoiceError(null);
    setInput("");
    setAttachments([]);
    window.history.replaceState(null, "", "/ask");
  }

  function removeChat(id: string) {
    if (userId === undefined || inFlight.current) return;
    const next = deleteChat(userId, id);
    setChats((current) => updateThreadList(current.filter((c) => c.id !== id), next, t.chatHistoryTitle));
    if (id === chatId) startNewChat();
  }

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
      reply = { id: nextId("model"), role: "model", text: t.chatErrNetwork, evidenceIds: [], failed: true };
    } finally {
      inFlight.current = false;
      setPending(false);
    }
    // Functional: anything added while the request was pending stays.
    if (reply) {
      if (!reply.failed) setWritingId(reply.id);
      setMessages((m) => [...m, reply]);
    }
  }

  const failed = (text: string): ChatMessage => ({ id: nextId("model"), role: "model", text, evidenceIds: [], failed: true });

  function ask(update: (m: ChatMessage[]) => ChatMessage[], receiptAttached: boolean) {
    const thread = update(messagesRef.current);
    const lastUser = [...thread].reverse().find((m) => m.role === "user");
    if (!lastUser) return Promise.resolve();
    // Legacy chats stay on this device. Continuing starts a separate server conversation.
    const fork = legacyRef.current;
    if (fork) {
      legacyRef.current = false;
      serverIdRef.current = undefined;
      setServerThreadId(undefined);
      setChatId(crypto.randomUUID());
    }
    return run(
      fork ? () => [lastUser] : update,
      async () => {
        let id = serverIdRef.current;
        if (id === undefined) {
          id = await createServerThread();
          serverIdRef.current = id;
          setServerThreadId(id);
        }
        return apiFetch("/api/agent", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(agentTurn(id, lastUser.text, receiptAttached)),
        });
      },
      async (res) => {
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { code?: string };
          return failed(t[agentErrorKey(res.status, errBody.code)]);
        }
        const data = (await res.json()) as AgentReply;
        const reply: ChatMessage = {
          id: nextId("model"), role: "model",
          text: data.text,
          evidenceIds: data.evidenceIds ?? [],
          drafts: data.drafts,
          actions: data.actions,
          blocked: data.blocked,
        };
        if (data.drafts?.length) setSources((s) => ({ ...s, [reply.id]: "text" }));
        return reply;
      },
    );
  }

  function send(text: string) {
    const q = text.trim().slice(0, MAX_TEXT);
    const receiptAttached = attachmentsRef.current.length > 0;
    if ((!q && !receiptAttached) || inFlight.current) return;

    setVoiceDraft(null);
    setVoiceError(null);
    setInput("");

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
    await transcribeForReview(form);
  }

  /** Transcribe recorded voice with Whisper, then show what was caught for confirmation before sending. */
  async function transcribeForReview(form: FormData) {
    setTranscribing(true);
    setVoiceError(null);
    try {
      const res = await apiFetch("/api/transcribe", { method: "POST", body: form });
      if (res.status === 409) {
        router.push("/setup");
        return;
      }
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { code?: string };
        setVoiceError(t[transcribeErrorKey(res.status, errBody.code)]);
        return;
      }
      const { text } = (await res.json()) as { text: string };
      const cleaned = text.trim().slice(0, MAX_TEXT);
      if (!cleaned) {
        setVoiceError(t.voiceInaudible);
        return;
      }
      setInput(cleaned);
      setVoiceDraft(cleaned);
    } catch {
      setVoiceError(t.chatErrNetwork);
    } finally {
      setTranscribing(false);
    }
  }

  function onTranscript(text: string) {
    const cleaned = text.trim().slice(0, MAX_TEXT);
    if (!cleaned) {
      setVoiceError(t.voiceInaudible);
      return;
    }
    setVoiceError(null);
    setInput(cleaned);
    setVoiceDraft(cleaned);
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

  const voice = useVoice({ t, lang, onAudio, onTranscript });
  const pageDir = dirOf(lang);
  /** Keeps the line being written in view, unless the reader has scrolled up to reread. */
  const follow = () => {
    const end = endRef.current;
    if (!end) return;
    if (end.getBoundingClientRect().top - window.innerHeight < 160) end.scrollIntoView({ block: "end" });
  };
  const lastId = messages.at(-1)?.id;
  const empty = messages.length === 0;
  const pendingEvidenceIds = attachments.map((a) => a.id);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b-[3px] border-double border-ink pb-3.5">
        <div className="space-y-2">
          <h1 className="page-title">{t.askTitle}</h1>
          <p className="page-subtitle">{t.askIntro}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {userId !== undefined && (
            <>
              {!empty && (
                <button
                  type="button"
                  onClick={startNewChat}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-rule px-3.5 text-xs font-bold text-ink outline-none transition-colors hover:border-green/50 hover:bg-green-soft focus-visible:ring-3 focus-visible:ring-ring/50 sm:px-4 sm:text-sm"
                >
                  <PlusIcon className="size-4" aria-hidden />
                  {t.chatNew}
                </button>
              )}
              <button
                type="button"
                onClick={() => setHistoryOpen(true)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-rule px-3.5 text-xs font-bold text-ink-2 outline-none transition-colors hover:border-green/50 hover:bg-paper-2 hover:text-ink focus-visible:ring-3 focus-visible:ring-ring/50 sm:px-4 sm:text-sm"
              >
                <HistoryIcon className="size-4" aria-hidden />
                {t.chatHistory}
                {chats.length > 0 && (
                  <span className="num rounded-full bg-paper-2 px-1.5 py-0.5 text-xs text-ink">
                    {chats.length}
                  </span>
                )}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setManual(true)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-rule px-3.5 text-xs font-bold text-green outline-none transition-colors hover:border-green/50 hover:bg-green-soft focus-visible:ring-3 focus-visible:ring-ring/50 sm:px-4 sm:text-sm"
          >
            <PencilLineIcon className="size-4" aria-hidden />
            {t.askManual}
          </button>
        </div>
      </header>

      {legacyRef.current && !empty && (
        <div className="space-y-3">
          <p className="text-sm text-ink-2">{t.chatLegacyNotice}</p>
          <LegacyMemoryPicker key={chatId} messages={messages} t={t} />
        </div>
      )}

      {empty && (
        <div className="grid gap-6">
          <VoiceHero t={t} lang={lang} voice={voice} pending={pending} transcribing={transcribing} />
          <ExamplePrompts t={t} onPick={send} />
          {userId !== undefined && <RecentChatsStrip chats={chats} t={t} lang={lang} onSelect={openChat} />}
        </div>
      )}

      <ol aria-live="polite" aria-relevant="additions" className="ruled pad-margin -mx-3 pe-3 sm:-mx-8 sm:pe-8 flex flex-col gap-7 py-3 empty:hidden">
        {messages.map((m) => {
          const dir = textDir(m.text, pageDir);
          return m.role === "user" ? (
            <li key={m.id} className="flex justify-start">
              <p className="sr-only">{t.chatYou}:</p>
              <p
                dir={dir}
                style={{ "--write": `${Math.min(1.4, 0.35 + m.text.length * 0.025)}s` } as CSSProperties}
                className={cn(
                  "user-line scribe max-w-[min(100%,46rem)] rounded-e-xl rounded-s-sm border-s-[3px] border-blue/60 bg-blue/[0.06] px-3.5 py-1.5 text-start whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-blue",
                  isHandwritten(m.text) ? "font-hand text-[1.375rem] leading-[2rem]" : "leading-8",
                )}
              >
                {m.text}
              </p>
            </li>
          ) : (
            <li key={m.id} className="relative grid gap-3">
              <span aria-hidden className="absolute top-0.5 start-[calc(-1.25rem-var(--margin-x)/2-0.625rem)] grid size-5 place-items-center text-green sm:start-[calc(-1.25rem-var(--margin-x)/2-0.875rem)] sm:size-7">
                <LogoMark className="size-4 sm:size-5" />
              </span>
              <div className={cn("grid max-w-[min(100%,46rem)] gap-3", m.failed && "border-s-[3px] border-stamp ps-3")}>
                <p className="sr-only">{t.chatAssistant}:</p>
                {m.failed && <p className="text-xs font-bold text-stamp">{t.chatErrLabel}</p>}
                {m.failed || m.blocked ? (
                  <p dir={dir} className="leading-8 text-start whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{m.text}</p>
                ) : (
                  <Answer
                    text={m.text}
                    dir={dir}
                    animate={m.id === writingId}
                    onTick={follow}
                    onDone={() => setWritingId((w) => (w === m.id ? null : w))}
                  />
                )}
                {m.evidenceIds.length > 0 && m.id !== writingId && (
                  <div className="border-t border-dashed border-rule pt-2.5">
                    <EvidenceChips ids={m.evidenceIds} t={t} lang={lang} />
                  </div>
                )}
                {/* Retry re-asks the agent, so only an agent failure (it follows a user message) can retry. */}
                {m.failed && m.id === lastId && messages.at(-2)?.role === "user" && (
                  <Button type="button" variant="outline" size="sm" className="h-11 justify-self-start" onClick={() => void ask((all) => all.filter((x) => x.id !== m.id), attachmentsRef.current.length > 0)} disabled={pending}>
                    <RotateCcwIcon aria-hidden />
                    {t.chatRetry}
                  </Button>
                )}
              </div>
              {m.drafts?.length && m.id !== writingId ? (
                <SaveCard
                  t={t}
                  lang={lang}
                  drafts={m.drafts}
                  source={sources[m.id] ?? "text"}
                  categories={categories}
                  spendingChannels={spendingChannels}
                  defaultChannelId={defaultChannelId ?? null}
                  today={today}
                  evidenceIds={m.receiptIds ?? pendingEvidenceIds}
                  initialSavedIds={m.savedIds}
                  initialUndone={m.savedUndone}
                  registerConfirm={(fn) => {
                    openConfirmRef.current = fn ? { confirm: fn } : null;
                  }}
                  onSaved={(ids) => {
                    setAttachments([]);
                    if (userId !== undefined) linkTxnsToChat(userId, chatId, ids);
                    setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, savedIds: ids, savedUndone: false } : x)));
                  }}
                  onUndone={(ids) => {
                    if (userId !== undefined) unlinkTxnsFromChat(userId, chatId, ids);
                    setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, savedUndone: true } : x)));
                  }}
                />
              ) : null}
              {m.actions?.length && m.id !== writingId
                ? m.actions.map((action, idx) => (
                    <ActionCard
                      key={`${m.id}-act-${idx}`}
                      action={action}
                      t={t}
                      lang={lang}
                      categories={categories}
                      today={today}
                      proposalId={userId === undefined ? undefined : `${userId}:${chatId}:${m.id}:${idx}`}
                      initialStatus={m.actionStates?.[idx]}
                      onStatusChange={(nextStatus) => {
                        setMessages((prev) =>
                          prev.map((x) =>
                            x.id === m.id
                              ? { ...x, actionStates: { ...(x.actionStates ?? {}), [idx]: nextStatus } }
                              : x,
                          ),
                        );
                      }}
                      registerConfirm={(fn) => {
                        openConfirmRef.current = fn ? { confirm: fn } : null;
                      }}
                    />
                  ))
                : null}
            </li>
          );
        })}
      </ol>
      <div aria-live="polite" className="self-start empty:hidden">
        {pending && <NotebookLoader size="sm" label={t.chatThinking} />}
      </div>
      <div ref={endRef} />

      <Composer
        t={t}
        lang={lang}
        value={input}
        onChange={setInput}
        pending={pending}
        transcribing={transcribing}
        voice={voice}
        voiceDraft={voiceDraft}
        voiceError={voiceError}
        onDismissVoiceError={() => setVoiceError(null)}
        onConfirmVoice={() => send(input)}
        onRerecordVoice={() => {
          setVoiceDraft(null);
          setVoiceError(null);
          setInput("");
          void voice.start();
        }}
        onDiscardVoice={() => {
          setVoiceDraft(null);
          setVoiceError(null);
          setInput("");
        }}
        attachments={attachments}
        uploading={uploading}
        onAddFiles={(files) => void addFiles(files)}
        onRemoveAttachment={(id) => setAttachments((a) => a.filter((x) => x.id !== id))}
        onSend={send}
      />
      {/* The assistant reads the ledger to answer, so say so where the questions are typed. */}
      <p className="px-1 text-xs leading-relaxed text-ink-2">{t.askPrivacyNote}</p>
      {manual && (
        <ManualEntrySheet
          t={t}
          lang={lang}
          categories={categories}
          spendingChannels={spendingChannels}
          defaultChannelId={defaultChannelId ?? null}
          today={today}
          open
          onClose={() => setManual(false)}
          onDraft={onDraft}
        />
      )}
      {userId !== undefined && historyOpen && (
        <ChatHistorySheet
          open
          onClose={() => setHistoryOpen(false)}
          chats={chats}
          activeId={chatId}
          onSelect={openChat}
          onDelete={removeChat}
          onNewChat={startNewChat}
          busy={pending}
          t={t}
          lang={lang}
        />
      )}
    </div>
  );
}
