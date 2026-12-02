"use client";

import { useId, useRef, useState } from "react";
import { CheckIcon, ImagePlusIcon, MicIcon, SendIcon, XIcon } from "lucide-react";
import { LiveWave } from "@/components/ask/LiveWave";
import { MAX_MS, type Voice } from "@/components/ask/useVoice";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { MAX_TEXT } from "@/lib/chat";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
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
 * the recorder itself. Attachments are receipt photos uploaded before Confirm (evidence only).
 */
export function Composer({
  t,
  lang,
  pending,
  voice,
  attachments,
  uploading,
  onAddFiles,
  onRemoveAttachment,
  onSend,
}: {
  t: Dict;
  lang: Lang;
  pending: boolean;
  voice: Voice;
  attachments: PendingAttachment[];
  uploading: boolean;
  onAddFiles: (files: File[]) => void;
  onRemoveAttachment: (id: number) => void;
  onSend: (text: string) => void;
}) {
  const id = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState("");
  const live = voice.state === "recording" || voice.state === "listening";
  const canSend = (input.trim().length > 0 || attachments.length > 0) && !pending && !uploading;

  function send() {
    if (!canSend) return;
    onSend(input);
    setInput("");
  }

  function pickFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length > 0) onAddFiles(files);
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      className="sticky bottom-[calc(var(--tab-height)+env(safe-area-inset-bottom)+0.75rem)] z-10 grid gap-2 lg:bottom-5"
    >
      {voice.message && (
        <p role="alert" className="flex items-start justify-between gap-3 rounded-md border border-margin/40 bg-paper px-3 py-2 text-sm text-margin shadow-[var(--shadow-1)]">
          {voice.message}
          <button type="button" onClick={voice.dismiss} className="-m-1 grid size-8 shrink-0 place-items-center rounded-full hover:bg-paper-2">
            <XIcon className="size-4" aria-hidden />
            <span className="sr-only">{t.dialogClose}</span>
          </button>
        </p>
      )}
      {attachments.length > 0 && (
        <ul className="flex flex-wrap gap-2 px-1" aria-label={t.receiptPhotos}>
          {attachments.map((a) => (
            <li key={a.id} className="group relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={a.url} alt="" className="size-16 rounded-md border border-rule object-cover shadow-[var(--shadow-1)]" />
              <button
                type="button"
                onClick={() => onRemoveAttachment(a.id)}
                className="absolute -top-1.5 -end-1.5 grid size-6 place-items-center rounded-full border border-rule bg-paper text-ink shadow-[var(--shadow-1)] hover:bg-paper-2"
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
      <div className="flex items-end gap-2 rounded-2xl border border-rule bg-paper p-2 shadow-[var(--shadow-2)] transition-[border-color,box-shadow] focus-within:border-green focus-within:shadow-[0_0_0_4px_color-mix(in_srgb,var(--green)_14%,transparent),var(--shadow-2)]">
        {live ? (
          <>
            <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0 rounded-full" onClick={voice.cancel}>
              <XIcon aria-hidden />
              <span className="sr-only">{t.askVoiceDiscard}</span>
            </Button>
            <div className="flex min-h-11 flex-1 items-center gap-3 px-1" role="status">
              <span aria-hidden className="size-2.5 shrink-0 animate-pulse rounded-full bg-stamp motion-reduce:animate-none" />
              <span className="num shrink-0 text-sm font-bold text-ink tabular-nums">{clock(voice.elapsed, lang)}</span>
              <span className="sr-only">{t.recording}</span>
              {voice.state === "recording" ? (
                <LiveWave stream={voice.stream} className="h-9 min-w-0 flex-1 text-green" />
              ) : (
                <span className="text-sm text-ink-2">{t.speechListening}</span>
              )}
              <span className="hidden shrink-0 text-xs text-pencil num sm:inline">{clock(MAX_MS, lang)}</span>
            </div>
            <Button type="button" size="icon" className="size-11 shrink-0 rounded-full" onClick={voice.stop}>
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
              className="size-11 shrink-0 rounded-full text-green hover:bg-green-soft"
              onClick={() => void voice.start()}
              disabled={pending || voice.state === "starting" || voice.mode === "none" || voice.mode === "checking"}
            >
              <MicIcon aria-hidden />
              <span className="sr-only">{t.askMic}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn("size-11 shrink-0 rounded-full text-ink-2 hover:bg-paper-2", attachments.length > 0 && "text-green")}
              onClick={() => fileRef.current?.click()}
              disabled={pending || uploading || attachments.length >= MAX_ATTACHMENTS}
            >
              <ImagePlusIcon aria-hidden />
              <span className="sr-only">{t.askAttachPhoto}</span>
            </Button>
            <Label htmlFor={`${id}-q`} className="sr-only">
              {t.chatInputLabel}
            </Label>
            <textarea
              id={`${id}-q`}
              rows={1}
              dir="auto"
              value={input}
              maxLength={MAX_TEXT}
              placeholder={t.askPlaceholder}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
              className="field-sizing-content max-h-40 min-h-11 flex-1 resize-none bg-transparent px-1 py-2.5 outline-none placeholder:text-pencil"
            />
            <Button type="submit" size="icon" className="size-11 shrink-0 rounded-full" disabled={!canSend}>
              <SendIcon className="rtl:-scale-x-100" aria-hidden />
              <span className="sr-only">{t.chatSend}</span>
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
