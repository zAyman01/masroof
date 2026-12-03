"use client";

import { useCallback, useEffect, useSyncExternalStore, type AnimationEvent } from "react";
import { LogoMark } from "@/components/Logo";
import type { Lang } from "@/lib/i18n";
import { INTRO_KEY } from "@/lib/intro";

const FALLBACK_DONE_MS = 1650;
const INTRO_DONE_EVENT = "masroof-intro-done";

function subscribeIntro(onChange: () => void) {
  const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
  mql.addEventListener("change", onChange);
  window.addEventListener(INTRO_DONE_EVENT, onChange);
  return () => {
    mql.removeEventListener("change", onChange);
    window.removeEventListener(INTRO_DONE_EVENT, onChange);
  };
}

function getIntroClientSnapshot() {
  return document.documentElement.dataset.introSeen === "1" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const getIntroServerSnapshot = () => false;

/**
 * Opening screen beat for first-time visitors on the landing page: a linen-bound ledger cover with
 * hot-foil emblem and brass clasp that unlatches and swings open from the spine (right edge in RTL,
 * left in LTR) to reveal the Hero underneath. Respects `prefers-reduced-motion` and never repeats in
 * the same session unless `?intro=1` is passed.
 */
export function DaftarIntro({ lang }: { lang: Lang }) {
  const done = useSyncExternalStore(subscribeIntro, getIntroClientSnapshot, getIntroServerSnapshot);

  const finish = useCallback(() => {
    try {
      sessionStorage.setItem(INTRO_KEY, "1");
    } catch {
      // Ignore storage errors in private contexts.
    }
    document.documentElement.dataset.introSeen = "1";
    window.dispatchEvent(new Event(INTRO_DONE_EVENT));
  }, []);

  useEffect(() => {
    if (done) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Enter" || event.key === " ") finish();
    };
    window.addEventListener("keydown", onKeyDown);
    const timer = window.setTimeout(finish, FALLBACK_DONE_MS);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.clearTimeout(timer);
    };
  }, [done, finish]);

  if (done) return null;

  const ar = lang === "ar";
  const handleAnimationEnd = (event: AnimationEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && event.animationName.startsWith("daftar-open-")) {
      finish();
    }
  };

  return (
    <div data-m="cover" aria-hidden="true" className="daftar-intro" onClick={finish}>
      <div className="daftar-veil" />
      <div className="daftar-cover" onAnimationEnd={handleAnimationEnd}>
        <span className="daftar-spine" />
        <span className="daftar-frame" />
        <span className="daftar-clasp">
          <span className="daftar-clasp-stud" />
        </span>

        <div className="daftar-emblem">
          <LogoMark className="size-16 sm:size-20 drop-shadow-[0_3px_0_rgb(0_0_0_/_0.35)]" />
          <div className="grid justify-items-center gap-1">
            <span className={ar ? "font-display text-[clamp(2.5rem,7vw,4.5rem)] font-extrabold leading-tight" : "font-sans text-[clamp(2.35rem,6.5vw,4rem)] font-extrabold tracking-tight leading-tight"}>
              {ar ? "مصروف" : "Masroof"}
            </span>
            <span className="text-xs font-semibold tracking-[0.22em] opacity-80">
              {ar ? "MASROOF" : "مصروف"}
            </span>
          </div>
          <span className="daftar-rule" />
          <p className="daftar-sub">{ar ? "دفتر مصاريفك اليومي" : "Your daily money ledger"}</p>
        </div>
      </div>
    </div>
  );
}
