"use client";

import { LazyMotion, MotionConfig } from "motion/react";
import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import type { Dir } from "@/lib/motion";
import { SmoothScroll } from "./SmoothScroll";

const DirContext = createContext<Dir>("rtl");
const ReducedContext = createContext(false);

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";
const subscribeReduced = (onChange: () => void) => {
  const mql = window.matchMedia(REDUCED_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
};
const getReducedSnapshot = () => window.matchMedia(REDUCED_QUERY).matches;
const getReducedServerSnapshot = () => false;

/** The page's writing direction, known on the server, so directional entrances hydrate without a mismatch. */
export function useDir(): Dir {
  return useContext(DirContext);
}

/**
 * Hydration-safe reduced-motion flag: `false` on the server and during initial hydration so SSR
 * matches (CSS `@media (prefers-reduced-motion: reduce)` already keeps `[data-m]` visible before
 * hydration), then switches to the live `prefers-reduced-motion` media query.
 */
export function useReduced(): boolean {
  return useContext(ReducedContext);
}

/** Framer's `domAnimation` features, fetched as their own chunk so they stay out of first-load JS. */
const loadFeatures = () => import("./features").then((m) => m.default);

/**
 * Loads Framer's small `domAnimation` feature set once, after first paint (only `m.*` components are allowed under it)
 * and honours the OS reduced-motion setting for every animation below.
 */
export function MotionRoot({ dir, children }: { dir: Dir; children: ReactNode }) {
  const reduced = useSyncExternalStore(subscribeReduced, getReducedSnapshot, getReducedServerSnapshot);
  return (
    <DirContext.Provider value={dir}>
      <ReducedContext.Provider value={reduced}>
        <LazyMotion features={loadFeatures} strict>
          <MotionConfig reducedMotion="user">
            <SmoothScroll />
            {children}
          </MotionConfig>
        </LazyMotion>
      </ReducedContext.Provider>
    </DirContext.Provider>
  );
}
