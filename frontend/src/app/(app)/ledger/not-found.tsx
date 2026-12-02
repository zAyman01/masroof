import Link from "next/link";
import { NotebookArt } from "@/components/NotebookLoader";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";

export default async function LedgerNotFound() {
  const t = dict(await resolveLang());
  return (
    <div className="mx-auto flex min-h-[45vh] max-w-md flex-col items-center justify-center gap-5 py-8 text-center">
      <div aria-hidden className="nb-loader nb-md nb-still">
        <NotebookArt />
      </div>
      <div className="space-y-2">
        <h1 className="font-display text-3xl font-bold">{t.ledgerNotFoundTitle}</h1>
        <p className="text-ink-2">{t.ledgerNotFoundBody}</p>
      </div>
      <Link
        href="/ledger"
        className="inline-flex h-11 items-center rounded-md bg-green px-5 text-sm font-bold text-paper transition-colors hover:bg-green/90 focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {t.ledgerBackAll}
      </Link>
    </div>
  );
}
