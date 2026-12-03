"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import Lenis from "lenis";

const REDUCED = "(prefers-reduced-motion: reduce)";
const DESKTOP_FINE = "(hover: hover) and (pointer: fine)";

/**
 * Smooth desktop wheel scrolling via Lenis on fine-pointer desktop devices when reduced motion is
 * off. Touch devices keep native momentum scrolling with zero extra runtime overhead.
 */
export function SmoothScroll() {
  const pathname = usePathname();
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    const fine = window.matchMedia(DESKTOP_FINE);
    const reduced = window.matchMedia(REDUCED);
    if (!fine.matches || reduced.matches) return;

    let instance: Lenis | null = new Lenis({
      autoRaf: true,
      lerp: 0.1,
      duration: 1.05,
      smoothWheel: true,
      wheelMultiplier: 0.95,
      anchors: true,
      prevent: (node) => Boolean(node.closest("dialog[open], [data-lenis-prevent]")),
    });
    lenisRef.current = instance;

    const onChange = () => {
      if ((reduced.matches || !fine.matches) && instance) {
        instance.destroy();
        instance = null;
        lenisRef.current = null;
      }
    };
    reduced.addEventListener("change", onChange);
    fine.addEventListener("change", onChange);

    return () => {
      reduced.removeEventListener("change", onChange);
      fine.removeEventListener("change", onChange);
      if (instance) {
        instance.destroy();
        lenisRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!window.location.hash && lenisRef.current) {
      lenisRef.current.scrollTo(0, { immediate: true });
    }
  }, [pathname]);

  return null;
}
