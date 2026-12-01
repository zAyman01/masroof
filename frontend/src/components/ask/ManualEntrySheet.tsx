"use client";

import { useEffect, useId, useRef, useState } from "react";
import { XIcon } from "lucide-react";
import { FieldError } from "@/components/FieldError";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { catName, type CategoryOption } from "@/lib/category-options";
import { formToDraft, type Draft, type FormFields } from "@/lib/drafts";
import type { Dict, Lang } from "@/lib/i18n";

/** The typed form, as a modal sheet: the fallback when voice or the agent fails. It yields one draft for the thread. */
export function ManualEntrySheet({
  t,
  lang,
  categories,
  today,
  open,
  onClose,
  onDraft,
}: {
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
  today: string;
  open: boolean;
  onClose: () => void;
  onDraft: (draft: Draft) => void;
}) {
  const ids = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const firstOf = (kind: FormFields["type"]) => categories.find((c) => c.kind === kind)?.key ?? "";
  const blank = (): FormFields => ({ amount: "", type: "expense", categoryKey: firstOf("expense"), date: today, note: "" });
  const [form, setForm] = useState<FormFields>(blank);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const draft = formToDraft(form);
    if (!draft) {
      setError(t.errAmount);
      return;
    }
    setError(null);
    setForm(blank());
    onDraft(draft);
  }

  const options = categories.filter((c) => c.kind === form.type);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby={`${ids}-title`}
      className="m-auto max-h-[90dvh] w-[min(32rem,calc(100%-1.5rem))] overflow-y-auto ruled rounded-sm bg-paper p-5 text-ink shadow-[var(--shadow-2)] backdrop:bg-black/40 max-sm:mb-0 max-sm:rounded-b-none"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 id={`${ids}-title`} className="font-display text-2xl font-bold">
          {t.askManualTitle}
        </h2>
        <Button type="button" variant="ghost" size="icon" className="size-11" onClick={onClose}>
          <XIcon aria-hidden />
          <span className="sr-only">{t.cancel}</span>
        </Button>
      </div>
      <form onSubmit={submit} noValidate className="grid grid-cols-2 gap-4">
        <div className="col-span-2 space-y-2">
          <Label htmlFor={`${ids}-amount`}>{t.amount}</Label>
          <Input
            id={`${ids}-amount`}
            className="num h-12 text-lg font-semibold"
            inputMode="decimal"
            value={form.amount}
            aria-invalid={!!error}
            aria-describedby={error ? `${ids}-amount-err` : undefined}
            onChange={(e) => setForm({ ...form, amount: e.target.value })}
          />
          <FieldError id={`${ids}-amount-err`} text={error ?? undefined} />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${ids}-type`}>{t.type}</Label>
          <NativeSelect
            id={`${ids}-type`}
            value={form.type}
            onChange={(e) => {
              const type = e.target.value as FormFields["type"];
              setForm({ ...form, type, categoryKey: firstOf(type) });
            }}
          >
            <option value="expense">{t.typeExpense}</option>
            <option value="income">{t.typeIncome}</option>
          </NativeSelect>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${ids}-cat`}>{t.category}</Label>
          <NativeSelect id={`${ids}-cat`} value={form.categoryKey} onChange={(e) => setForm({ ...form, categoryKey: e.target.value })}>
            {options.map((c) => (
              <option key={c.key} value={c.key}>
                {catName(c, lang)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="col-span-2 space-y-2 sm:col-span-1">
          <Label htmlFor={`${ids}-date`}>{t.date}</Label>
          <Input id={`${ids}-date`} type="date" className="num h-11" value={form.date} max={today} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </div>
        <div className="col-span-2 space-y-2 sm:col-span-1">
          <Label htmlFor={`${ids}-note`}>{t.note}</Label>
          <Input id={`${ids}-note`} className="h-11" value={form.note} maxLength={200} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </div>
        <Button type="submit" className="col-span-2 h-12 text-base">
          {t.review}
        </Button>
      </form>
    </dialog>
  );
}
