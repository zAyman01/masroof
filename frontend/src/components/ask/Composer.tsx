"use client";

import { useEffect, useId, useRef } from "react";
import { CheckIcon, ImagePlusIcon, MicIcon, RotateCcwIcon, SendIcon, XIcon } from "lucide-react";
import { LiveWave } from "@/components/ask/LiveWave";
import { MAX_MS, type Voice } from "@/components/ask/useVoice";
import { NotebookLoader } from "@/components/NotebookLoader";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { MAX_TEXT } from "@/lib/chat";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { safeUrl } from "@/lib/safe-url";
import { cn } from "@/lib/utils";
import { MAX_RECEIPTS_PER_MESSAGE, RECEIPT_ACCEPT, type PendingReceipt } from "@/lib/evidence";

export type PendingAttachment = PendingReceipt;
export const MAX_ATTACHMENTS = MAX_RECEIPTS_PER_MESSAGE;
const ACCEPT = RECEIPT_ACCEPT;

export function clock(ms: number, lang: Lang) {
  const s = Math.floor(ms / 1000);
  return `${localDigits(Math.floor(s / 60), lang)}:${localDigits(String(s % 60).padStart(2, "0"), lang)}`;
}

/**
 * Pinned above the tab bar. Idle: mic, photo picker, text, send. While recording the row becomes
 * the recorder itself. When voice finishes, it populates `value` and shows a confirmation bar so
 * the user can verify/edit what was caught before sending.
 */
export function Composer({
  t,
  lang,
  value,
  onChange,
  pending,
  transcribing,
  voice,
  voiceDraft,
  voiceError,
  onDismissVoiceError,
  onConfirmVoice,
  onRerecordVoice,
  onDiscardVoice,
  attachments,
  uploading,
  onAddFiles,
  onRemoveAttachment,
  onSend,
}: {
  t: Dict;
  lang: Lang;
  value: string;
  onChange: (next: string) => void;
  pending: boolean;
  transcribing: boolean;
  voice: Voice;
  voiceDraft: string | null;
  voiceError: string | null;
  onDismissVoiceError: () => void;
  onConfirmVoice: () => void;
  onRerecordVoice: () => void;
  onDiscardVoice: () => void;
  attachments: PendingAttachment[];
  uploading: boolean;
  onAddFiles: (files: File[]) => void;
  onRemoveAttachment: (id: number) => void;
  onSend: (text: string) => void;
}) {
  const id = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const live = voice.state === "recording" || voice.state === "listening";
  const canSend = (value.trim().length > 0 || attachments.length > 0) && !pending && !uploading && !transcribing;

  useEffect(() => {
    if (voiceDraft !== null) {
      textareaRef.current?.focus();
    }
  }, [voiceDraft]);

  function send() {
    if (!canSend) return;
    if (voiceDraft !== null) {
      onConfirmVoice();
      return;
    }
    onSend(value);
  }

  function pickFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length > 0) onAddFiles(files);
  }

  const alertMessage = voiceError ?? voice.message;
  const dismissAlert = () => {
    if (voiceError) onDismissVoiceError();
    if (voice.message) voice.dismiss();
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      className="sticky bottom-[calc(var(--tab-height)+env(safe-area-inset-bottom)+2.25rem)] z-10 grid gap-2 lg:bottom-5"
    >
      {alertMessage && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-margin/40 bg-paper px-3 py-2 text-sm text-margin shadow-[var(--shadow-1)]">
          <p className="min-w-0 flex-1">{alertMessage}</p>
          <div className="flex items-center gap-1.5">
            {voiceError && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1 px-2.5 text-xs text-ink"
                onClick={() => {
                  onDismissVoiceError();
                  onRerecordVoice();
                }}
                disabled={pending || transcribing}
              >
                <RotateCcwIcon className="size-3.5" aria-hidden />
                {t.voiceRerecord}
              </Button>
            )}
            <button type="button" onClick={dismissAlert} className="relative -m-1 grid size-8 shrink-0 place-items-center rounded-full after:absolute after:-inset-1.5 hover:bg-paper-2">
              <XIcon className="size-4" aria-hidden />
              <span className="sr-only">{t.dialogClose}</span>
            </button>
          </div>
        </div>
      )}

      {transcribing && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-rule bg-paper px-3.5 py-2.5 text-sm text-ink-2 shadow-[var(--shadow-1)]">
          <NotebookLoader size="sm" label={t.voiceTranscribing} />
        </div>
      )}

      {voiceDraft !== null && !live && !transcribing && (
        <section
          role="region"
          aria-label={t.voiceCaughtLabel}
          className="grid gap-2.5 rounded-xl border border-green/40 bg-paper px-3.5 py-3 shadow-[var(--shadow-1)]"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-green">{t.voiceCaughtLabel}</p>
              <p className="text-xs text-ink-2">{t.voiceReviewHint}</p>
            </div>
            <button
              type="button"
              onClick={onDiscardVoice}
              className="relative -m-1 grid size-8 shrink-0 place-items-center rounded-full text-ink-2 after:absolute after:-inset-1.5 hover:bg-paper-2"
            >
              <XIcon className="size-4" aria-hidden />
              <span className="sr-only">{t.cancel}</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" className="min-h-11 gap-1.5 px-4" onClick={onConfirmVoice} disabled={!canSend}>
              <CheckIcon className="size-4" aria-hidden />
              {t.voiceConfirmSend}
            </Button>
            <Button type="button" variant="outline" size="sm" className="min-h-11 gap-1.5 px-4" onClick={onRerecordVoice} disabled={pending || transcribing}>
              <RotateCcwIcon className="size-3.5" aria-hidden />
              {t.voiceRerecord}
            </Button>
            <Button type="button" variant="ghost" size="sm" className="min-h-11 px-3 text-ink-2" onClick={onDiscardVoice}>
              {t.cancel}
            </Button>
          </div>
        </section>
      )}

      {attachments.length > 0 && (
        <ul className="flex flex-wrap gap-2 px-1" aria-label={t.receiptPhotos}>
          {attachments.map((a) => (
            <li key={a.id} className="group relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={safeUrl(a.url, { image: true })} alt="" className="size-16 rounded-md border border-rule object-cover shadow-[var(--shadow-1)]" />
              <button
                type="button"
                onClick={() => onRemoveAttachment(a.id)}
                className="absolute -top-1.5 -end-1.5 grid size-6 place-items-center rounded-full border border-rule bg-paper text-ink shadow-[var(--shadow-1)] after:absolute after:-inset-2 hover:bg-paper-2"
              >
                <XIcon className="size-3" aria-hidden />
                <span className="sr-only">{t.askPhotoRemove}</span>
              </button>
            </li>
          ))}
          {uploading && (
            <li className="grid size-16 place-items-center rounded-md border border-dashed border-rule bg-paper-2 text-xs text-ink-2" role="status">
              {t.askPhotoUploading}
            </li>
          )}
        </ul>
      )}
      <div
        className={cn(
          "flex rounded-2xl border border-rule paper-stock p-1.5 shadow-[var(--shadow-2)] transition-[border-color] focus-within:border-green focus-within:shadow-[0_0_0_4px_color-mix(in_srgb,var(--green)_14%,transparent),var(--shadow-2)] sm:gap-2 sm:p-2",
          value.length === 0 && !live ? "items-center gap-1" : "items-end gap-1.5",
        )}
      >
        {live ? (
          <>
            <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0 rounded-full min-[375px]:size-11" onClick={voice.cancel}>
              <XIcon aria-hidden />
              <span className="sr-only">{t.askVoiceDiscard}</span>
            </Button>
            <div className="flex min-h-10 flex-1 items-center gap-3 px-1 min-[375px]:min-h-11" role="status">
              <span aria-hidden className="size-2.5 shrink-0 animate-pulse rounded-full bg-stamp motion-reduce:animate-none" />
              <span className="num shrink-0 text-sm font-bold text-ink tabular-nums">{clock(voice.elapsed, lang)}</span>
              <span className="sr-only">{t.recording}</span>
              {voice.state === "recording" ? (
                <LiveWave stream={voice.stream} className="h-9 min-w-0 flex-1 text-blue" />
              ) : (
                <span className="text-sm text-ink-2">{t.speechListening}</span>
              )}
              <span className="hidden shrink-0 text-xs text-pencil num sm:inline">{clock(MAX_MS, lang)}</span>
            </div>
            <Button type="button" size="icon" className="size-10 shrink-0 rounded-full min-[375px]:size-11" onClick={voice.stop}>
              <CheckIcon aria-hidden />
              <span className="sr-only">{t.recordStop}</span>
            </Button>
          </>
        ) : (
          <>
            <input ref={fileRef} type="file" accept={ACCEPT} capture="environment" multiple className="hidden" onChange={pickFiles} />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-10 shrink-0 rounded-full text-green hover:bg-green-soft min-[375px]:size-11"
              onClick={() => void voice.start()}
              disabled={pending || transcribing || voice.state === "starting" || voice.mode === "none" || voice.mode === "checking"}
            >
              <MicIcon aria-hidden />
              <span className="sr-only">{t.askMic}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn("size-10 shrink-0 rounded-full text-ink-2 hover:bg-paper-2 min-[375px]:size-11", attachments.length > 0 && "text-green")}
              onClick={() => fileRef.current?.click()}
              disabled={pending || transcribing || uploading || attachments.length >= MAX_ATTACHMENTS}
            >
              <ImagePlusIcon aria-hidden />
              <span className="sr-only">{t.askAttachPhoto}</span>
            </Button>
            <Label htmlFor={`${id}-q`} className="sr-only">
              {t.chatInputLabel}
            </Label>
            <textarea
              ref={textareaRef}
              id={`${id}-q`}
              data-lenis-prevent
              rows={1}
              dir="auto"
              enterKeyHint="send"
              value={value}
              maxLength={MAX_TEXT}
              placeholder={t.askPlaceholder}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
              className={cn(
                "min-w-0 flex-1 resize-none bg-transparent px-1 text-base leading-6 outline-none placeholder:text-pencil",
                value.length === 0
                  ? "h-10 overflow-hidden py-2 whitespace-nowrap min-[375px]:h-11 min-[375px]:py-2.5"
                  : "field-sizing-content max-h-40 min-h-10 py-2 whitespace-pre-wrap min-[375px]:min-h-11 min-[375px]:py-2.5",
              )}
            />
            <Button type="submit" size="icon" className="size-10 shrink-0 rounded-full min-[375px]:size-11" disabled={!canSend}>
              <SendIcon className="rtl:-scale-x-100" aria-hidden />
              <span className="sr-only">{t.chatSend}</span>
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
