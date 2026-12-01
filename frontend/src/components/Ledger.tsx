"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { apiFetch } from "@/lib/api";
import { useRouter } from "next/navigation";
import { Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@masroof/domain/money";
import { catName } from "@/lib/category-options";
import type { LedgerRow } from "@/lib/dashboard";
import { localDigits, shortDate, type Dict, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

function subscribeHash(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** Records, newest first, each anchored as `#txn-<id>` (the linked one is highlighted). Delete soft-deletes and offers Undo (restore). */
export function Ledger({ rows, t, lang, title }: { rows: LedgerRow[]; t: Dict; lang: Lang; title?: string }) {
  const router = useRouter();
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash, () => "");
  const [pending, setPending] = useState<Set<number>>(new Set());
  // Synchronous guard against a double tap before `pending` re-renders.
  const busyRef = useRef(new Set<number>());

  const setBusy = (id: number, busy: boolean) => {
    if (busy) busyRef.current.add(id);
    else busyRef.current.delete(id);
    setPending((p) => {
      const next = new Set(p);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  async function restore(id: number) {
    try {
      const res = await apiFetch(`/api/entries/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ restore: true }),
      });
      if (!res.ok) throw new Error(String(res.status));
      toast.success(t.restored);
      router.refresh();
    } catch {
      toast.error(t.restoreFailed);
    }
  }

  async function remove(id: number) {
    if (busyRef.current.has(id)) return;
    setBusy(id, true);
    try {
      const res = await apiFetch(`/api/entries/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(String(res.status));
      toast(`${t.deleted} ${localDigits(`#${id}`, lang)}`, {
        duration: 8000,
        action: { label: t.undo, onClick: () => void restore(id) },
      });
      router.refresh();
    } catch {
      toast.error(t.deleteFailed);
    } finally {
      setBusy(id, false);
    }
  }

  return (
    <section aria-labelledby="ledger-title" className="space-y-3">
      <h2 id="ledger-title" className="text-base font-semibold">
        {title ?? t.ledger}
      </h2>
      {rows.length === 0 ? (
        <p className="rounded-2xl bg-card p-5 text-sm text-muted-foreground ring-1 ring-border">{t.ledgerEmpty}</p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-2xl bg-card ring-1 ring-border">
          {rows.map((r) => {
            const income = r.type === "income";
            const tag = income ? t.tagIncome : r.nature === "fixed" ? t.tagFixed : t.tagVariable;
            return (
              // `txn-<id>` anchors: evidence chips (chat, insights) link straight to a record.
              <li
                key={r.id}
                id={`txn-${r.id}`}
                className={cn(
                  "flex scroll-mt-20 items-center gap-3 px-4 py-3 transition-colors",
                  hash === `#txn-${r.id}` && "bg-flag-soft shadow-[inset_3px_0_0_var(--flag)] rtl:shadow-[inset_-3px_0_0_var(--flag)]",
                )}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium">{catName(r, lang)}</span>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                        income
                          ? "bg-primary/10 text-primary"
                          : r.nature === "fixed"
                            ? "bg-fixed/12 text-fixed"
                            : "bg-variable/12 text-primary",
                      )}
                    >
                      {tag}
                    </span>
                  </div>
                  <div className="flex min-w-0 items-center gap-3 text-xs text-muted-foreground">
                    <span dir="ltr" className="num shrink-0">{localDigits(`#${r.id}`, lang)}</span>
                    <span className="num shrink-0">{shortDate(r.date, lang)}</span>
                    {(r.note || r.merchantNorm) && <span className="truncate">{r.note || r.merchantNorm}</span>}
                  </div>
                </div>
                <span className={cn("num shrink-0 font-semibold", income && "text-primary")}>
                  {income ? "+" : ""}
                  {formatMoney(r.amount, lang)}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-9 shrink-0 text-muted-foreground hover:text-destructive"
                  disabled={pending.has(r.id)}
                  onClick={() => void remove(r.id)}
                >
                  <Trash2Icon aria-hidden />
                  <span className="sr-only">
                    {t.deleteLabel} {localDigits(`#${r.id}`, lang)}
                  </span>
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
