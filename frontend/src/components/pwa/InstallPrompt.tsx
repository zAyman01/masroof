"use client";

import { DownloadIcon, XIcon } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import type { Dict } from "@/lib/i18n";

const DISMISS_KEY = "masroof-install-dismissed";

type InstallEvent = Event & { prompt: () => Promise<void> };

const noopSubscribe = () => () => {};

/** Installed (standalone) or dismissed earlier on this device. Server snapshot is `true`: render nothing. */
function installUnavailable(): boolean {
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;
  try {
    return Boolean(standalone) || localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return Boolean(standalone);
  }
}

/**
 * "Install the app" card. Chrome/Edge/Android: a button that fires the browser's own install
 * prompt. iOS Safari has no prompt, so it shows the Share, Add to Home Screen hint instead.
 * Hidden once installed (standalone) or dismissed; the dismissal is remembered on this device.
 */
export function InstallPrompt({ t }: { t: Dict }) {
  const unavailable = useSyncExternalStore(noopSubscribe, installUnavailable, () => true);
  const ios = useSyncExternalStore(noopSubscribe, () => /iphone|ipad|ipod/i.test(navigator.userAgent), () => false);
  const [event, setEvent] = useState<InstallEvent | null>(null);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvent(e as InstallEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  const mode = unavailable || closed ? "hidden" : event ? "native" : ios ? "ios" : "hidden";
  if (mode === "hidden") return null;
  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {}
    setClosed(true);
  };
  return (
    <section aria-label={t.installTitle} className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-1)]">
      <DownloadIcon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="font-semibold">{t.installTitle}</p>
        <p className="text-sm text-muted-foreground">{mode === "ios" ? t.installIosHint : t.installBody}</p>
        {mode === "native" && event && (
          <Button
            type="button"
            className="h-11"
            onClick={async () => {
              await event.prompt();
              dismiss();
            }}
          >
            {t.installAction}
          </Button>
        )}
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label={t.installDismiss}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <XIcon className="size-4" aria-hidden />
      </button>
    </section>
  );
}
