"use client";

import { useEffect } from "react";

const TYPING =
  'input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="submit"], [type="file"], [type="date"]), textarea, [contenteditable="true"]';
const MAX_BURSTS = 4;

function resolveTone(target: Element | null): string {
  if (!target) return "var(--ink)";
  if (target.closest('[data-variant="destructive"], .text-destructive, .text-margin, [data-cursor="delete"]')) {
    return "var(--stamp)";
  }
  if (target.closest('button[type="submit"], .bg-green, .bg-primary, .text-green')) {
    return "var(--green)";
  }
  if (target.closest('a[href], [role="tab"]')) {
    return "var(--blue)";
  }
  return "var(--ink)";
}

/**
 * Tactile ink-burst feedback on click for fine pointers when reduced motion is off.
 * Zero `pointermove` listeners and zero rAF loops: pointer rendering uses native OS hardware
 * CSS cursors (`--cursor-pen`, `--cursor-ink`, `--cursor-text`, `--cursor-press`, etc.).
 */
export function InkCursor() {
  useEffect(() => {
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    if (!fine.matches) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "touch" || e.button !== 0 || still.matches) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(TYPING)) return;

      const existing = document.body.querySelectorAll(".ink-burst");
      if (existing.length >= MAX_BURSTS) existing[0]?.remove();

      const burst = document.createElement("span");
      burst.className = "ink-burst";
      burst.setAttribute("aria-hidden", "true");
      burst.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
      burst.style.color = resolveTone(target);
      burst.innerHTML =
        '<span class="ink-ring"></span><span class="ink-blot"></span><span class="ink-fleck ink-fleck-1"></span><span class="ink-fleck ink-fleck-2"></span><span class="ink-fleck ink-fleck-3"></span>';

      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        burst.remove();
      };
      const timer = window.setTimeout(cleanup, 650);
      burst.addEventListener(
        "animationend",
        () => {
          window.clearTimeout(timer);
          cleanup();
        },
        { once: true },
      );
      document.body.append(burst);
    };

    window.addEventListener("pointerdown", onDown, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onDown);
    };
  }, []);
  return null;
}
