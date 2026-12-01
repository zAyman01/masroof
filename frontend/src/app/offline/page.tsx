import { WifiOffIcon } from "lucide-react";
import { Logo } from "@/components/Logo";
import { RetryButton } from "@/components/pwa/RetryButton";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";

export const metadata = { title: "Offline — Masroof" };

/** Public, static-looking shell the service worker serves when the network is down. */
export default async function OfflinePage() {
  const t = dict(await resolveLang());
  return (
    <main id="main" className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-5 px-6 text-center">
      <Logo />
      <WifiOffIcon className="size-12 text-muted-foreground" aria-hidden />
      <h1 className="text-2xl font-bold">{t.offlineTitle}</h1>
      <p className="text-muted-foreground">{t.offlineBody}</p>
      <RetryButton label={t.offlineRetry} />
    </main>
  );
}
