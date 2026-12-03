"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Dict, Lang } from "@/lib/i18n";

export const MAX_MS = 60_000;
const MIN_MS = 400;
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

/** How this browser can take voice: record audio, live speech-to-text, or neither. */
export type VoiceMode = "checking" | "record" | "speech" | "none";
export type VoiceState = "idle" | "starting" | "recording" | "listening";

/**
 * Voice capture for Ask. `start()` records up to 60 s (or 5 MB) with MediaRecorder and hands the
 * blob to `onAudio` on `stop()`; `cancel()` discards it. Without MediaRecorder it falls back to the
 * Web Speech API and hands text to `onTranscript`. The live `stream` drives the waveform. Leaving
 * the page discards an unfinished recording.
 */
export function useVoice({ t, lang, onAudio, onTranscript }: { t: Dict; lang: Lang; onAudio: (a: Blob) => void; onTranscript: (text: string) => void }) {
  const [mode, setMode] = useState<VoiceMode>("checking");
  const [state, setState] = useState<VoiceState>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const speechRef = useRef<SpeechRecognitionLike | null>(null);
  const startedAtRef = useRef<number>(0);
  const discardRef = useRef(false);
  const startingRef = useRef(false);
  const goneRef = useRef(false);
  const cb = useRef({ onAudio, onTranscript });
  useEffect(() => {
    cb.current = { onAudio, onTranscript };
  });

  const stopTimer = () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
  };

  const release = useCallback(() => {
    stopTimer();
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    goneRef.current = false;
    const canRecord = typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
    const next: VoiceMode = canRecord ? "record" : speechCtor() ? "speech" : "none";
    queueMicrotask(() => {
      if (!goneRef.current) setMode(next);
    });
    return () => {
      goneRef.current = true;
      const rec = recorderRef.current;
      if (rec) {
        rec.onstop = null;
        rec.ondataavailable = null;
        if (rec.state !== "inactive") rec.stop();
      }
      recorderRef.current = null;
      release();
      const sr = speechRef.current;
      if (sr) {
        sr.onresult = sr.onerror = sr.onend = null;
        sr.abort();
      }
      speechRef.current = null;
    };
  }, [release]);

  const stop = useCallback(() => {
    stopTimer();
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
    speechRef.current?.stop();
  }, []);

  const cancel = useCallback(() => {
    discardRef.current = true;
    stop();
    speechRef.current?.abort();
  }, [stop]);

  function listen() {
    const Ctor = speechCtor();
    if (!Ctor || speechRef.current) {
      if (!Ctor) setMode("none");
      return;
    }
    const r = new Ctor();
    r.lang = lang === "en" ? "en-US" : "ar-EG";
    r.interimResults = false;
    r.maxAlternatives = 1;
    discardRef.current = false;
    r.onresult = (e) => {
      const text = Array.from(e.results)
        .map((res) => res[0]?.transcript ?? "")
        .join(" ")
        .trim();
      if (text && !discardRef.current) cb.current.onTranscript(text);
    };
    r.onerror = (e) => setMessage(e.error === "not-allowed" ? t.micDenied : t.speechUnavailable);
    r.onend = () => {
      speechRef.current = null;
      if (!goneRef.current) setState("idle");
    };
    speechRef.current = r;
    setState("listening");
    r.start();
  }

  async function start() {
    if (startingRef.current || recorderRef.current || speechRef.current) return;
    setMessage(null);
    if (mode === "speech") return listen();
    if (mode !== "record") return;
    startingRef.current = true;
    setState("starting");
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch (e) {
      startingRef.current = false;
      if (goneRef.current) return;
      setState("idle");
      const denied = e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");
      setMessage(denied ? t.micDenied : t.micUnavailable);
      if (!denied && speechCtor()) setMode("speech");
      return;
    }
    startingRef.current = false;
    if (goneRef.current) {
      media.getTracks().forEach((tr) => tr.stop());
      return;
    }
    streamRef.current = media;
    setStream(media);
    const mime = pickMime();
    const rec = mime ? new MediaRecorder(media, { mimeType: mime }) : new MediaRecorder(media);
    const chunks: Blob[] = [];
    let size = 0;
    let tooLarge = false;
    discardRef.current = false;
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
      release();
      recorderRef.current = null;
      if (goneRef.current) return;
      setStream(null);
      setState("idle");
      setElapsed(0);
      if (discardRef.current) return;
      if (tooLarge) return setMessage(t.audioTooLarge);
      const durationMs = Date.now() - startedAtRef.current;
      if (durationMs < MIN_MS) {
        setMessage(t.voiceTooShort);
        return;
      }
      const blob = new Blob(chunks, { type: rec.mimeType || mime || "audio/webm" });
      if (blob.size > 0) cb.current.onAudio(blob);
    };
    recorderRef.current = rec;
    const startedAt = Date.now();
    startedAtRef.current = startedAt;
    rec.start(1000);
    setElapsed(0);
    setState("recording");
    timerRef.current = window.setInterval(() => {
      const ms = Date.now() - startedAt;
      setElapsed(Math.min(ms, MAX_MS));
      if (ms >= MAX_MS) stop();
    }, 200);
  }

  return { mode, state, elapsed, message, stream, start, stop, cancel, dismiss: () => setMessage(null) };
}

export type Voice = ReturnType<typeof useVoice>;
