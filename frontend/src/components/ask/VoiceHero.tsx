"use client";

import { MicIcon, SquareIcon, XIcon } from "lucide-react";
import { clock } from "@/components/ask/Composer";
import { LiveWave } from "@/components/ask/LiveWave";
import { MAX_MS, type Voice } from "@/components/ask/useVoice";
import type { Dict, Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * The empty Ask page leads with the voice: one large pen-ink button. Tap, say what you spent, tap
 * again; the parse comes back as a save card. The same recorder also lives in the composer.
 */
export function VoiceHero({ t, lang, voice, pending }: { t: Dict; lang: Lang; voice: Voice; pending: boolean }) {
  const live = voice.state === "recording" || voice.state === "listening";
  const unavailable = voice.mode === "none";
  const progress = Math.min(1, voice.elapsed / MAX_MS);

  return (
    <section aria-labelledby="voice-hero" className="grid justify-items-center gap-5 rounded-2xl border border-rule bg-paper px-5 py-8 text-center shadow-[var(--shadow-1)] sm:py-10">
      <div className="grid gap-1.5">
        <h2 id="voice-hero" className="font-display text-2xl font-bold sm:text-3xl">
          {live ? t.recording : t.askHeroTitle}
        </h2>
        <p className="mx-auto max-w-sm text-ink-2">{unavailable ? t.speechUnavailable : t.recordHint}</p>
      </div>

      <div className="relative grid size-36 place-items-center">
        {/* The ring fills as the 60 seconds run out. */}
        <svg aria-hidden viewBox="0 0 100 100" className="absolute inset-0 -rotate-90 rtl:-scale-x-100">
          <circle cx="50" cy="50" r="47" fill="none" strokeWidth="2" className="stroke-rule" />
          <circle
            cx="50"
            cy="50"
            r="47"
            fill="none"
            strokeWidth="3"
            strokeLinecap="round"
            pathLength={1}
            strokeDasharray={`${progress} 1`}
            className="stroke-stamp transition-[stroke-dasharray] duration-200"
          />
        </svg>
        {live && <span aria-hidden className="absolute inset-3 animate-ping rounded-full bg-stamp/15 [animation-duration:1.8s] motion-reduce:hidden" />}
        <button
          type="button"
          onClick={live ? voice.stop : () => void voice.start()}
          disabled={pending || unavailable || voice.state === "starting" || voice.mode === "checking"}
          aria-pressed={live}
          className={cn(
            "relative grid size-28 place-items-center rounded-full text-paper shadow-[0_14px_30px_-12px_color-mix(in_srgb,var(--green)_80%,#000)] outline-none transition-[transform,background-color] duration-200 hover:scale-[1.03] focus-visible:ring-4 focus-visible:ring-ring/40 active:scale-95 disabled:opacity-50 disabled:hover:scale-100 motion-reduce:transition-none",
            live ? "bg-stamp" : "bg-green",
          )}
        >
          {live ? <SquareIcon className="size-9 fill-current" aria-hidden /> : <MicIcon className="size-11" aria-hidden />}
          <span className="sr-only">{live ? t.recordStop : t.recordStart}</span>
        </button>
      </div>

      <div className="grid h-12 w-full max-w-xs place-items-center" aria-live="polite">
        {live ? (
          <div className="flex w-full items-center gap-3">
            <span className="num text-sm font-bold">{clock(voice.elapsed, lang)}</span>
            {voice.state === "recording" ? <LiveWave stream={voice.stream} className="h-10 min-w-0 flex-1 text-green" /> : <span className="flex-1 text-ink-2">{t.speechListening}</span>}
            <button type="button" onClick={voice.cancel} className="grid size-11 place-items-center rounded-full text-ink-2 hover:bg-paper-2">
              <XIcon className="size-5" aria-hidden />
              <span className="sr-only">{t.askVoiceDiscard}</span>
            </button>
          </div>
        ) : (
          <p className="font-hand text-xl text-blue">{t.askHeroTap}</p>
        )}
      </div>
    </section>
  );
}
