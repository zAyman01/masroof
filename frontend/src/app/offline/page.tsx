"use client";

import { Logo } from "@/components/Logo";
import { NotebookArt } from "@/components/NotebookLoader";
import { RetryButton } from "@/components/pwa/RetryButton";
import { useDict } from "@/lib/use-dict";

/** Public, static-looking shell the service worker serves when the network is down: the notebook lies open and still. */
export default function OfflinePage() {
  const t = useDict();
  return (
    <main id="main" className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-5 px-6 text-center">
      <Logo className="text-green" />
      <div aria-hidden className="nb-loader nb-md nb-still">
        <NotebookArt />
      </div>
      <h1 className="font-display text-3xl font-bold">{t.offlineTitle}</h1>
      <p className="text-ink-2">{t.offlineBody}</p>
      <RetryButton label={t.offlineRetry} />
    </main>
  );
}
