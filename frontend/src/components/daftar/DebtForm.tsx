"use client";

import { useId, useState } from "react";
import { PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import type { Dict, DictKey } from "@/lib/i18n";
import { useCreateDebtMutation } from "@/store/api";

/**
 * The form that records a debt: who the money is owed to, how much was owed and an optional note.
 *
 * Creating a debt records no funds. There is no date, no payment count and nothing reserved: the
 * debt only knows what is owed, and the repayments come later, one at a time.
 */
export function DebtForm({ t, onDone }: { t: Dict; onDone: () => void }) {
  const ids = useId();
  const [name, setName] = useState("");
  const [amountText, setAmountText] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<{ name?: DictKey; amount?: DictKey }>({});
  const [failed, setFailed] = useState(false);
  const [createDebt, { isLoading: saving }] = useCreateDebtMutation();

  const amount = egpTextToPiasters(amountText);

  async function save() {
    const found: { name?: DictKey; amount?: DictKey } = {};
    if (!name.trim()) found.name = "debtErrName";
    if (amount === null || amount <= 0) found.amount = "debtErrAmount";
    setErrors(found);
    setFailed(false);
    if (Object.keys(found).length > 0 || amount === null) return;
    try {
      await createDebt({
        name: name.trim(),
        originalAmount: piastersToEgpText(amount),
        notes: notes.trim() || null,
      }).unwrap();
      toast.success(t.debtSaved);
      onDone();
    } catch {
      setFailed(true);
    }
  }

  return (
    <section aria-labelledby={`${ids}-title`} className="paper-stock-2 relative mt-5 space-y-4 px-4 py-6 shadow-[var(--shadow-1)] sm:rotate-[0.3deg] sm:px-6">
      <span aria-hidden className="tape -top-3 start-1/3 -rotate-2" />
      <h2 id={`${ids}-title`} className="font-hand text-2xl">
        {t.debtNew}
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
            disabled={saving}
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
            disabled={saving}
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
            disabled={saving}
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>

        <p className="text-xs text-ink-2 sm:col-span-2">{t.debtNoReserve}</p>

        {failed && (
          <p role="alert" className="text-sm font-medium text-margin sm:col-span-2">
            {t.debtFailed}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2">
          <Button type="button" variant="ghost" className="h-12" onClick={onDone} disabled={saving}>
            {t.cancel}
          </Button>
          <Button type="submit" className="h-12 text-base" disabled={saving} aria-busy={saving}>
            <PlusIcon aria-hidden />
            {saving ? t.debtSaving : t.debtSave}
          </Button>
        </div>
      </form>
    </section>
  );
}
