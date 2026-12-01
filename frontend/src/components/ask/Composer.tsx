"use client";

import { useId, useState } from "react";
import { MicIcon, SendIcon, XIcon } from "lucide-react";
import { Recorder } from "@/components/Recorder";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { MAX_TEXT } from "@/lib/chat";
import type { Dict, Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Multiline text, send, and a mic that opens the recorder panel. Pinned above the tab bar. */
export function Composer({
  t,
  lang,
  pending,
  onSend,
  onAudio,
  onTranscript,
}: {
  t: Dict;
  lang: Lang;
  pending: boolean;
  onSend: (text: string) => void;
  onAudio: (audio: Blob) => void;
  onTranscript: (text: string) => void;
}) {
  const id = useId();
  const [input, setInput] = useState("");
  const [recording, setRecording] = useState(false);

  function send() {
    if (!input.trim() || pending) return;
    onSend(input);
    setInput("");
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      className="sticky bottom-[calc(var(--tab-height)+env(safe-area-inset-bottom)+0.5rem)] z-10 space-y-2 lg:bottom-4"
    >
      {recording && (
        <div className="paper-slip rounded-sm p-2">
          <Recorder
            t={t}
            lang={lang}
            disabled={pending}
            onAudio={(a) => {
              setRecording(false);
              onAudio(a);
            }}
            onTranscript={(x) => {
              setRecording(false);
              onTranscript(x);
            }}
          />
        </div>
      )}
      <Label htmlFor={`${id}-q`} className="sr-only">
        {t.chatInputLabel}
      </Label>
      <div className="flex items-end gap-2 rounded-sm border border-rule bg-paper p-2 shadow-[var(--shadow-2)] focus-within:border-green focus-within:ring-2 focus-within:ring-ring/40">
        <Button type="button" variant={recording ? "secondary" : "ghost"} size="icon" className={cn("size-11 shrink-0 rounded-full", recording && "mic-live text-stamp")} aria-pressed={recording} onClick={() => setRecording((r) => !r)}>
          {recording ? <XIcon aria-hidden /> : <MicIcon aria-hidden />}
          <span className="sr-only">{recording ? t.askMicClose : t.askMic}</span>
        </Button>
        <textarea
          id={`${id}-q`}
          rows={1}
          dir="auto"
          value={input}
          maxLength={MAX_TEXT}
          placeholder={t.chatPlaceholder}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          className="field-sizing-content max-h-40 min-h-11 flex-1 resize-none bg-transparent px-2 py-2.5 outline-none placeholder:text-pencil"
        />
        <Button type="submit" size="icon" className="size-11 shrink-0 rounded-md" disabled={pending || !input.trim()}>
          <SendIcon className="rtl:-scale-x-100" aria-hidden />
          <span className="sr-only">{t.chatSend}</span>
        </Button>
      </div>
    </form>
  );
}
