"use client";

import type { ReactNode } from "react";
import { InkCursor } from "@/components/InkCursor";
import { MotionRoot } from "@/components/motion/MotionRoot";
import { Toaster } from "@/components/ui/sonner";
import { dirOf } from "@/lib/i18n";
import { useDict, useLang } from "@/lib/use-dict";

/**
 * The parts of the root layout that follow the active language. The static export bakes Arabic
 * into the HTML; this corrects the direction and the copy once the store knows better.
 */
export function RootChrome({ children }: { children: ReactNode }) {
  const lang = useLang();
  const t = useDict();
  const dir = dirOf(lang);
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:ring-2 focus:ring-ring"
      >
        {t.skipToContent}
      </a>
      <InkCursor />
      <MotionRoot dir={dir}>{children}</MotionRoot>
      <Toaster dir={dir} position="bottom-center" mobileOffset={{ bottom: "calc(var(--tab-height) + env(safe-area-inset-bottom) + 1rem)" }} />
    </>
  );
}
