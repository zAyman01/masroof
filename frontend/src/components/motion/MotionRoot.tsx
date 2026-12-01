"use client";

import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { createContext, useContext, type ReactNode } from "react";
import type { Dir } from "@/lib/motion";

const DirContext = createContext<Dir>("rtl");

/** The page's writing direction, known on the server, so directional entrances hydrate without a mismatch. */
export function useDir(): Dir {
  return useContext(DirContext);
}

/**
 * Loads Framer's small `domAnimation` feature set once (only `m.*` components are allowed under it)
 * and honours the OS reduced-motion setting for every animation below.
 */
export function MotionRoot({ dir, children }: { dir: Dir; children: ReactNode }) {
  return (
    <DirContext.Provider value={dir}>
      <LazyMotion features={domAnimation} strict>
        <MotionConfig reducedMotion="user">{children}</MotionConfig>
      </LazyMotion>
    </DirContext.Provider>
  );
}
