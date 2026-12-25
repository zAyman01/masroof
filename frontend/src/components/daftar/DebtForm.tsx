"use client";

import { useId, useState } from "react";
import { PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import type { Dict, DictKey } from "@/lib/i18n";
import type { PersonalDebtDto } from "@/services/debts";
import { useCreateDebtMutation, useUpdateDebtMutation } from "@/store/api";

/**
 * The form that records a debt: who the money is owed to, how much was owed and an optional note.
 *
 * The optional reminder reserves nothing. Only an agreed schedule creates dated dues.
 */
export function DebtForm({ t, onDone, debt }: { t: Dict; onDone: (savedDebtId?: number) => void; debt?: PersonalDebtDto }) {
  const ids = useId();
  const [name, setName] = useState(debt?.name ?? "");
  const [amountText, setAmountText] = useState(debt ? piastersToEgpText(debt.originalAmount) : "");
  const [notes, setNotes] = useState(debt?.notes ?? "");
  const [repayByDate, setRepayByDate] = useState(debt?.repayByDate ?? "");
  const [errors, setErrors] = useState<{ name?: DictKey; amount?: DictKey }>({});
  const [failed, setFailed] = useState(false);
  const [createDebt, { isLoading: saving }] = useCreateDebtMutation();
  const [updateDebt, { isLoading: updating }] = useUpdateDebtMutation();
  const busy = saving || updating;

  const amount = egpTextToPiasters(amountText);

  async function save() {
    const found: { name?: DictKey; amount?: DictKey } = {};
    if (!name.trim()) found.name = "debtErrName";
    if (amount === null || amount <= 0) found.amount = "debtErrAmount";
    else if (debt && amount < debt.paidAmount + (debt.schedule?.unpaidAmount ?? 0)) found.amount = "debtAmountFloor";
    setErrors(found);
    setFailed(false);
    if (Object.keys(found).length > 0 || amount === null) return;
    try {
      const body = {
        name: name.trim(),
        originalAmount: piastersToEgpText(amount),
        notes: notes.trim() || null,
        repayByDate: repayByDate || null,
      };
      const saved = debt
        ? await updateDebt({ debtId: debt.id, ...body }).unwrap()
        : await createDebt(body).unwrap();
      toast.success(debt ? t.debtUpdated : t.debtSaved);
      onDone(saved.debt.id);
    } catch {
      setFailed(true);
    }
  }

  return (
    <section aria-labelledby={`${ids}-title`} className="paper-stock-2 relative mt-5 space-y-4 px-4 py-6 shadow-[var(--shadow-1)] sm:rotate-[0.3deg] sm:px-6">
      <span aria-hidden className="tape -top-3 start-1/3 -rotate-2" />
      <h2 id={`${ids}-title`} className="font-hand text-2xl">
        {debt ? t.debtEdit : t.debtNew}
      </h2>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        className="grid gap-x-5 gap-y-4 sm:grid-cols-2"
      >
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor={`${ids}-name`}>{t.debtName}</Label>
          <Input
            id={`${ids}-name`}
            className="h-11"
            value={name}
            maxLength={60}
            disabled={busy}
            aria-invalid={errors.name ? true : undefined}
            onChange={(event) => setName(event.target.value)}
          />
          {errors.name && (
            <p role="alert" className="text-sm text-margin">
              {t[errors.name]}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-amount`}>{t.debtAmount}</Label>
          <Input
            id={`${ids}-amount`}
            className="num h-11"
            inputMode="decimal"
            value={amountText}
            placeholder={t.placeholderAmount}
            disabled={busy}
            aria-invalid={errors.amount ? true : undefined}
            onChange={(event) => setAmountText(event.target.value)}
          />
          {errors.amount && (
            <p role="alert" className="text-sm text-margin">
              {t[errors.amount]}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-notes`}>{t.debtNotes}</Label>
          <Input
            id={`${ids}-notes`}
            className="h-11"
            value={notes}
            maxLength={500}
            disabled={busy}
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-repay-by`}>{t.debtRepayBy}</Label>
          <Input id={`${ids}-repay-by`} type="date" className="num h-11" value={repayByDate} disabled={busy} onChange={(event) => setRepayByDate(event.target.value)} />
        </div>
        <p className="text-xs text-ink-2 sm:col-span-2">{t.debtRepayByHint}</p>

        {failed && (
          <p role="alert" className="text-sm font-medium text-margin sm:col-span-2">
            {t.debtFailed}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2">
          <Button type="button" variant="ghost" className="h-12" onClick={() => onDone()} disabled={busy}>
            {t.cancel}
          </Button>
          <Button type="submit" className="h-12 text-base" disabled={busy} aria-busy={busy}>
            <PlusIcon aria-hidden />
            {saving ? t.debtSaving : t.debtSave}
          </Button>
        </div>
      </form>
    </section>
  );
}
