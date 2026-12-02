"use client";

import { useEffect } from "react";
import { Logo } from "@/components/Logo";
import { useDir } from "@/components/motion/MotionRoot";
import { NotebookArt } from "@/components/NotebookLoader";
import { dict } from "@/lib/i18n";

/**
 * Any page (and the signed-in layout) that throws lands here instead of the raw error, most often
 * because the backend is down. The page's language follows the document direction set by the root
 * layout. Retry re-renders the segment.
 */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  const t = dict(useDir() === "rtl" ? "ar" : "en");
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main id="main" className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-5 px-6 text-center">
      <Logo className="text-green" />
      <div aria-hidden className="nb-loader nb-md nb-still">
        <NotebookArt />
      </div>
      <h1 className="font-display text-3xl font-bold">{t.serverDownTitle}</h1>
      <p className="text-ink-2">{t.serverDownBody}</p>
      <button type="button" onClick={() => retry()} className="inline-flex h-11 items-center rounded-full bg-green px-6 font-bold text-paper">
        {t.offlineRetry}
      </button>
    </main>
  );
}
