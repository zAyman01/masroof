"use client";

import { MicIcon, SquareIcon, XIcon } from "lucide-react";
import { clock } from "@/components/ask/Composer";
import { LiveWave } from "@/components/ask/LiveWave";
import { MAX_MS, type Voice } from "@/components/ask/useVoice";
import type { Dict, Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** A circle drawn freehand in one go, overshooting where it closes, in a 120×120 box. */
const RING = "M66 7 C98 9 116 34 112 64 C108 95 82 114 54 111 C25 108 6 84 9 55 C12 26 36 6 70 9 C78 10 84 12 89 15";
/** The same hand going round once more, a little wider: the 60 seconds are inked along it. */
const CLOCK = "M60 3 C96 3 118 30 117 61 C116 94 89 118 58 117 C27 116 3 91 3 59 C3 28 28 3 60 3";

/**
 * The empty Ask page leads with the voice: a mic drawn in ballpoint on the page. Tap, say what you
 * spent, tap again; the parse comes back as a save card. While it records the ring turns red, the
 * 60 seconds are inked round it, and your voice is traced under it in pen. The same recorder lives
 * in the composer.
 */
export function VoiceHero({ t, lang, voice, pending, transcribing }: { t: Dict; lang: Lang; voice: Voice; pending: boolean; transcribing?: boolean }) {
  const live = voice.state === "recording" || voice.state === "listening";
  const unavailable = voice.mode === "none";
  const progress = Math.min(1, voice.elapsed / MAX_MS);

  return (
    <section aria-labelledby="voice-hero" className="grid justify-items-center gap-6 px-2 py-6 text-center sm:py-8">
      <div className="grid gap-1.5">
        <h2 id="voice-hero" className="font-display text-2xl font-bold sm:text-3xl">
          {live ? t.recording : transcribing ? t.voiceTranscribing : t.askHeroTitle}
        </h2>
        <p className="mx-auto max-w-sm text-ink-2">{unavailable ? t.speechUnavailable : t.recordHint}</p>
      </div>

      <div className={cn("solid-on-hover relative grid size-40 place-items-center", live ? "text-stamp" : "text-green")}>
        <svg aria-hidden viewBox="0 0 120 120" className="ballpoint pointer-events-none absolute inset-0 size-full overflow-visible" fill="none" stroke="currentColor" strokeLinecap="round">
          {/* Light pencil hatching inside the ring, like a shaded button in a margin. */}
          <defs>
            <pattern id="mic-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-40)">
              <line x1="0" y1="0" x2="0" y2="6" stroke="currentColor" strokeWidth="1" strokeOpacity={live ? 0.35 : 0.18} />
            </pattern>
          </defs>
          <path d={RING} pathLength={1} fill="url(#mic-hatch)" strokeWidth="2.6" className={cn("mic-ring", live && "mic-ring-live")} />
          {live && <path d={CLOCK} pathLength={1} strokeWidth="2" strokeDasharray={`${progress} 1`} className="transition-[stroke-dasharray] duration-300" />}
        </svg>
        <button
          type="button"
          onClick={live ? voice.stop : () => void voice.start()}
          disabled={pending || transcribing || unavailable || voice.state === "starting" || voice.mode === "checking"}
          aria-pressed={live}
          className="relative grid size-32 place-items-center rounded-full outline-none transition-transform duration-200 hover:scale-[1.04] focus-visible:ring-4 focus-visible:ring-ring/40 active:scale-95 disabled:opacity-50 disabled:hover:scale-100 motion-reduce:transition-none"
        >
          {live ? <SquareIcon className="size-10 fill-current" aria-hidden /> : <MicIcon className="size-12" strokeWidth={2.2} aria-hidden />}
          <span className="sr-only">{live ? t.recordStop : t.recordStart}</span>
        </button>
      </div>

      <div className="grid h-14 w-full max-w-sm place-items-center" aria-live="polite">
        {live ? (
          <div className="flex w-full items-center gap-3">
            <span className="num w-12 shrink-0 text-sm font-bold">{clock(voice.elapsed, lang)}</span>
            {voice.state === "recording" ? <LiveWave stream={voice.stream} className="h-12 min-w-0 flex-1 text-blue" /> : <span className="flex-1 text-ink-2">{t.speechListening}</span>}
            <button type="button" onClick={voice.cancel} className="grid size-11 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-paper-2">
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
