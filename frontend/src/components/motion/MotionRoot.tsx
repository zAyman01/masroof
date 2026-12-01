"use client";

import { LazyMotion, MotionConfig } from "motion/react";
import { createContext, useContext, type ReactNode } from "react";
import type { Dir } from "@/lib/motion";

const DirContext = createContext<Dir>("rtl");

/** The page's writing direction, known on the server, so directional entrances hydrate without a mismatch. */
export function useDir(): Dir {
  return useContext(DirContext);
}

/** Framer's `domAnimation` features, fetched as their own chunk so they stay out of first-load JS. */
const loadFeatures = () => import("./features").then((m) => m.default);

/**
 * Loads Framer's small `domAnimation` feature set once, after first paint (only `m.*` components are allowed under it)
 * and honours the OS reduced-motion setting for every animation below.
 */
export function MotionRoot({ dir, children }: { dir: Dir; children: ReactNode }) {
  return (
    <DirContext.Provider value={dir}>
      <LazyMotion features={loadFeatures} strict>
        <MotionConfig reducedMotion="user">{children}</MotionConfig>
      </LazyMotion>
    </DirContext.Provider>
  );
}
