"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { egpTextToPiasters } from "@/lib/drafts";
import { formatMoney } from "@masroof/domain/money";
import type { Dict, Lang } from "@/lib/i18n";
import { apiErrorMessage, useContributeGoalMutation } from "@/store/api";

/**
 * One explicit Contribute action: claims money already sitting in the goal's Savings channel and
 * transfers only the shortfall from the income source. Never a silent second deduction.
 */
export function ContributeForm({
  t,
  lang,
  goalId,
  goalName,
  remaining,
  savingsChannelName,
  archived,
  unattributed,
}: {
  t: Dict;
  lang: Lang;
  goalId: number;
  goalName: string;
  remaining: number;
  savingsChannelName: string | null;
  archived: boolean;
  unattributed: number;
}) {
  const ids = useId();
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contributeGoal] = useContributeGoalMutation();

  if (remaining <= 0) return null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const piasters = egpTextToPiasters(amount);
    if (piasters === null || piasters <= 0) {
      setError(t.errAmount);
      return;
    }
    if (piasters > remaining) {
      setError(t.goalErrSaved);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // The mutation invalidates the Goals, Dashboard, Channels and Ledger tags, so the goal and
      // the channel balances refresh. A router.refresh() would not: in a static export it
      // re-reads a build-time payload that holds no user data.
      const payload = await contributeGoal({ id: goalId, amount: piasters }).unwrap();
      toast.success(`${t.goalContributed} · ${goalName}`, {
        description: `${t.claimed} ${formatMoney(payload.claimed, lang)} · ${t.transferOffshoot} ${formatMoney(payload.transferred, lang)}`,
      });
      setAmount("");
    } catch (e) {
      setError(apiErrorMessage(e, t.saveFailed));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2 border-t border-dashed border-rule pt-4">
      <p className="text-sm text-ink-2">
        {savingsChannelName ? t.goalClaimNote : t.goalChooseChannel}
        {savingsChannelName && unattributed > 0 && (
          <span className="num ms-1">
            {t.unattributedSavings}: {formatMoney(unattributed, lang)}
          </span>
        )}
      </p>
      {archived && <p className="text-sm font-medium text-destructive">{t.goalArchivedChannel}</p>}
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-2">
          <Label htmlFor={`${ids}-amount`}>{t.goalContributeAmount}</Label>
          <Input
            id={`${ids}-amount`}
            className="num h-11 w-full min-[400px]:w-40"
            inputMode="decimal"
            value={amount}
            disabled={busy || archived}
            onChange={(event) => setAmount(event.target.value)}
          />
        </div>
        <Button type="submit" className="h-11" disabled={busy || archived} aria-busy={busy}>
          {t.goalContributeAction}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
