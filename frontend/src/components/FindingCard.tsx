"use client";

import { useId, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { useRouter } from "next/navigation";
import { BellOffIcon, CheckIcon, ShieldCheckIcon, ShieldIcon, ThumbsDownIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { EvidenceChips } from "@/components/EvidenceChips";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMoney } from "@masroof/domain/money";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import type { Dict, DictKey, Lang } from "@/lib/i18n";
import { fill, type AcceptSpec } from "@/lib/insights";
import { cn } from "@/lib/utils";

/** Everything the card shows, prepared on the server. */
export type FindingView = {
  key: string;
  title: string;
  body: string;
  impact: number | null;
  impactType: "saving" | "timing" | "risk";
  confidence: "medium" | "high";
  card: "reduce" | "review";
  evidenceIds: number[];
  accept: AcceptSpec;
  /** Category name for a category-cap target. */
  categoryName: string | null;
};

type Action = "accept" | "dismiss" | "snooze" | "not_helpful";

const DONE: Record<Action, DictKey> = {
  accept: "toastAccepted",
  dismiss: "toastDismissed",
  snooze: "toastSnoozed",
  not_helpful: "toastNotHelpful",
};

/**
 * One ranked insight with its evidence, monthly impact and confidence, and the four actions.
 * Accept opens a small dialog to confirm the target (and its amount, when the target has one).
 * Every action goes through POST /api/findings, then the page re-renders from the server.
 */
export function FindingCard({ f, t, lang }: { f: FindingView; t: Dict; lang: Lang }) {
  const router = useRouter();
  const ids = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState(() => (f.accept.suggested ? piastersToEgpText(f.accept.suggested) : ""));
  const [amountError, setAmountError] = useState(false);
  /** A failed accept, shown inside the open dialog (a toast would sit behind the modal). */
  const [acceptError, setAcceptError] = useState(false);

  function openAccept() {
    setAmount(f.accept.suggested ? piastersToEgpText(f.accept.suggested) : "");
    setAmountError(false);
    setAcceptError(false);
    dialogRef.current?.showModal();
  }

  const needsAmount = f.accept.kind !== "bill_review";
  const acceptText =
    f.accept.kind === "category_cap"
      ? fill(t.acceptCap, { category: f.categoryName ?? "" })
      : f.accept.kind === "weekly_allowance"
        ? t.acceptWeekly
        : t.acceptBill;

  async function act(action: Action, target?: Record<string, unknown>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    if (action === "accept") setAcceptError(false);
    try {
      const res = await apiFetch("/api/findings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: f.key, action, target }),
      });
      if (res.status === 409) {
        router.push("/setup");
        return;
      }
      if (res.status === 404) {
        // Already acted on elsewhere: just show the current state.
        router.refresh();
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      dialogRef.current?.close();
      toast.success(t[DONE[action]]);
      router.refresh();
    } catch {
      if (action === "accept") setAcceptError(true);
      else toast.error(t.actFailed);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function confirmAccept(e: React.FormEvent) {
    e.preventDefault();
    if (!needsAmount) {
      void act("accept", { kind: f.accept.kind });
      return;
    }
    const p = egpTextToPiasters(amount);
    if (p === null) {
      setAmountError(true);
      return;
    }
    setAmountError(false);
    void act("accept", { kind: f.accept.kind, categoryId: f.accept.categoryId, amount: piastersToEgpText(p) });
  }

  const review = f.card === "review";

  return (
    <article
      aria-labelledby={`${ids}-title`}
      className={cn(
        "relative space-y-4 overflow-hidden rounded-2xl bg-card p-5 shadow-[var(--shadow-1)] ring-1 ring-border",
        "before:absolute before:inset-y-0 before:start-0 before:w-1",
        review ? "before:bg-fixed" : "before:bg-variable",
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
            <span className={cn("rounded-full px-2 py-0.5", review ? "bg-fixed/12 text-fixed" : "bg-variable/12 text-primary")}>
              {review ? t.cardReview : t.cardReduce}
            </span>
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              {f.confidence === "high" ? <ShieldCheckIcon className="size-3.5" aria-hidden /> : <ShieldIcon className="size-3.5" aria-hidden />}
              {f.confidence === "high" ? t.confHigh : t.confMedium}
            </span>
          </div>
          <h3 id={`${ids}-title`} className="text-lg leading-snug font-semibold">
            {f.title}
          </h3>
        </div>
        <div className="shrink-0 text-end">
          <p className="text-xs text-muted-foreground">{f.impact === null ? t.impactTiming : t.impactMonthly}</p>
          {f.impact !== null && <p className="num text-xl font-bold tracking-tight">{formatMoney(f.impact, lang)}</p>}
        </div>
      </div>

      <p className="num text-sm leading-relaxed text-muted-foreground">{f.body}</p>

      <EvidenceChips ids={f.evidenceIds} t={t} lang={lang} />

      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <Button type="button" className="h-10" disabled={busy} onClick={openAccept}>
          <CheckIcon aria-hidden />
          {t.actAccept}
        </Button>
        <Button type="button" variant="outline" className="h-10" disabled={busy} onClick={() => void act("snooze")}>
          <BellOffIcon aria-hidden />
          {t.actSnooze}
        </Button>
        <Button type="button" variant="ghost" className="h-10" disabled={busy} onClick={() => void act("dismiss")}>
          <XIcon aria-hidden />
          {t.actDismiss}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-10 text-muted-foreground ms-auto"
          disabled={busy}
          onClick={() => void act("not_helpful")}
        >
          <ThumbsDownIcon aria-hidden />
          {t.actNotHelpful}
        </Button>
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby={`${ids}-dlg`}
        className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl bg-card p-0 text-foreground shadow-xl ring-1 ring-border backdrop:bg-foreground/30"
      >
        <form onSubmit={confirmAccept} className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <h4 id={`${ids}-dlg`} className="text-lg font-semibold">
                {t.acceptTitle}
              </h4>
              <p className="text-sm text-muted-foreground">{f.title}</p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="-me-2 -mt-1 size-9 shrink-0 text-muted-foreground"
              onClick={() => dialogRef.current?.close()}
            >
              <XIcon aria-hidden />
              <span className="sr-only">{t.dialogClose}</span>
            </Button>
          </div>
          <p className="text-sm font-medium">{acceptText}</p>
          {needsAmount && (
            <div className="space-y-2">
              <Label htmlFor={`${ids}-amt`}>{t.acceptAmount}</Label>
              <Input
                id={`${ids}-amt`}
                inputMode="decimal"
                className="num h-11 text-lg font-semibold"
                value={amount}
                autoFocus
                aria-invalid={amountError || undefined}
                aria-describedby={amountError ? `${ids}-amt-err` : undefined}
                onChange={(e) => setAmount(e.target.value)}
              />
              {amountError && (
                <p id={`${ids}-amt-err`} role="alert" className="text-sm font-medium text-destructive">
                  {t.errAmount}
                </p>
              )}
            </div>
          )}
          {acceptError && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {t.actFailed}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" className="h-11" onClick={() => dialogRef.current?.close()} disabled={busy}>
              {t.cancel}
            </Button>
            <Button type="submit" className="h-11" disabled={busy} aria-busy={busy}>
              <CheckIcon aria-hidden />
              {t.acceptConfirm}
            </Button>
          </div>
        </form>
      </dialog>
    </article>
  );
}
