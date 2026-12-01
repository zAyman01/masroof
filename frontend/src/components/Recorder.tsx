"use client";

import { useEffect, useRef, useState } from "react";
import { MicIcon, SquareIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const MAX_MS = 60_000;
const MAX_BYTES = 5 * 1024 * 1024;

/** Minimal Web Speech API surface (not in TypeScript's DOM lib). */
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type SpeechCtor = new () => SpeechRecognitionLike;

function speechCtor(): SpeechCtor | null {
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** ogg/opus when the browser can record it, else webm/opus, else the browser default. */
function pickMime(): string {
  for (const m of ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm"]) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return "";
}

type Mode = "checking" | "record" | "speech" | "none";

export function Recorder({
  t,
  lang,
  disabled,
  onAudio,
  onTranscript,
}: {
  t: Dict;
  lang: Lang;
  disabled: boolean;
  onAudio: (audio: Blob) => void;
  onTranscript: (text: string) => void;
}) {
  const [mode, setMode] = useState<Mode>("checking");
  const [recording, setRecording] = useState(false);
  const [starting, setStarting] = useState(false);
  const [listening, setListening] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const speechRef = useRef<SpeechRecognitionLike | null>(null);
  /** True while getUserMedia is pending: a second tap must not open a second stream. */
  const startingRef = useRef(false);
  /** Set on unmount: nothing may submit or touch state afterwards. */
  const cancelledRef = useRef(false);

  useEffect(() => {
    cancelledRef.current = false;
    // Feature detection must run in the browser, after hydration.
    const canRecord = typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
    const next: Mode = canRecord ? "record" : speechCtor() ? "speech" : "none";
    queueMicrotask(() => {
      if (!cancelledRef.current) setMode(next);
    });
    return () => {
      // Unmount (e.g. tab switch): discard the recording instead of submitting it.
      cancelledRef.current = true;
      if (timerRef.current) window.clearInterval(timerRef.current);
      timerRef.current = null;
      const rec = recorderRef.current;
      if (rec) {
        rec.onstop = null;
        rec.ondataavailable = null;
        if (rec.state !== "inactive") rec.stop();
      }
      recorderRef.current = null;
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
      const sr = speechRef.current;
      if (sr) {
        sr.onresult = null;
        sr.onerror = null;
        sr.onend = null;
        sr.abort();
      }
      speechRef.current = null;
    };
  }, []);

  function stopTimer() {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
  }

  async function start() {
    if (startingRef.current || recorderRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setMessage(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      startingRef.current = false;
      if (cancelledRef.current) return;
      setStarting(false);
      const denied = e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");
      setMessage(denied ? t.micDenied : t.micUnavailable);
      if (!denied && speechCtor()) setMode("speech");
      return;
    }
    startingRef.current = false;
    if (cancelledRef.current) {
      stream.getTracks().forEach((tr) => tr.stop());
      return;
    }
    setStarting(false);
    streamRef.current = stream;
    const mime = pickMime();
    const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    const chunks: Blob[] = [];
    let size = 0;
    let tooLarge = false;
    rec.ondataavailable = (ev) => {
      if (ev.data.size === 0) return;
      size += ev.data.size;
      if (size > MAX_BYTES) {
        tooLarge = true;
        if (rec.state !== "inactive") rec.stop();
        return;
      }
      chunks.push(ev.data);
    };
    rec.onstop = () => {
      stopTimer();
      stream.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
      recorderRef.current = null;
      if (cancelledRef.current) return;
      setRecording(false);
      if (tooLarge) {
        setMessage(t.audioTooLarge);
        return;
      }
      const blob = new Blob(chunks, { type: rec.mimeType || mime || "audio/webm" });
      if (blob.size > 0) onAudio(blob);
    };
    recorderRef.current = rec;
    rec.start(1000);
    const startedAt = Date.now();
    setElapsed(0);
    setRecording(true);
    timerRef.current = window.setInterval(() => {
      const ms = Date.now() - startedAt;
      setElapsed(Math.min(ms, MAX_MS));
      if (ms >= MAX_MS) stop();
    }, 250);
  }

  function stop() {
    stopTimer();
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
  }

  function listen() {
    if (speechRef.current) return;
    const Ctor = speechCtor();
    if (!Ctor) {
      setMode("none");
      return;
    }
    setMessage(null);
    const r = new Ctor();
    r.lang = "ar-EG";
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.onresult = (e) => {
      const text = Array.from(e.results)
        .map((res) => res[0]?.transcript ?? "")
        .join(" ")
        .trim();
      if (text) onTranscript(text);
    };
    r.onerror = (e) => setMessage(e.error === "not-allowed" ? t.micDenied : t.speechUnavailable);
    r.onend = () => {
      speechRef.current = null;
      setListening(false);
    };
    speechRef.current = r;
    setListening(true);
    r.start();
  }

  const seconds = Math.floor(elapsed / 1000);
  const timer = `${localDigits(Math.floor(seconds / 60), lang)}:${localDigits(String(seconds % 60).padStart(2, "0"), lang)}`;
  const progress = (elapsed / MAX_MS) * 100;

  return (
    <div className="flex flex-col items-center gap-5 py-4 text-center">
      {mode === "record" && (
        <>
          <button
            type="button"
            onClick={recording ? stop : start}
            disabled={disabled || starting}
            aria-pressed={recording}
            className={cn(
              "relative grid size-28 place-items-center rounded-full text-primary-foreground shadow-[0_10px_30px_-12px_var(--primary)] outline-none transition-transform focus-visible:ring-4 focus-visible:ring-ring/40 active:scale-95 disabled:opacity-50",
              recording ? "bg-over" : "bg-primary",
            )}
          >
            {recording && (
              <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-over/30 [animation-duration:1.6s]" />
            )}
            {recording ? <SquareIcon className="size-9" aria-hidden /> : <MicIcon className="size-10" aria-hidden />}
            <span className="sr-only">{recording ? t.recordStop : t.recordStart}</span>
          </button>
          <div aria-live="polite" className="min-h-12 space-y-2">
            {recording ? (
              <>
                <p className="font-medium text-over">
                  {t.recording} <span className="num">{timer}</span>
                </p>
                <div className="mx-auto h-1 w-48 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div className="h-full bg-over transition-[width]" style={{ width: `${progress}%` }} />
                </div>
              </>
            ) : (
              <p className="font-medium">{t.recordStart}</p>
            )}
          </div>
        </>
      )}

      {mode === "speech" && (
        <>
          <Button type="button" onClick={listen} disabled={disabled || listening} className="h-12 px-6 text-base">
            <MicIcon aria-hidden />
            {listening ? t.speechListening : t.speechStart}
          </Button>
          <p aria-live="polite" className="text-sm text-muted-foreground">
            {t.micUnavailable}
          </p>
        </>
      )}

      {mode === "none" && <p className="text-muted-foreground">{t.speechUnavailable}</p>}

      <p className="max-w-sm text-sm text-muted-foreground">{t.recordHint}</p>
      {message && (
        <p role="alert" className="max-w-sm rounded-lg bg-flag-soft px-3 py-2 text-sm font-medium text-flag">
          {message}
        </p>
      )}
    </div>
  );
}
