"use client";

import { useId, useState } from "react";
import { PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { CategoryPicker } from "@/components/CategoryPicker";
import { Money } from "@/components/Money";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { activeCategories, type CategoryOption } from "@/lib/category-options";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import { fill } from "@/lib/insights";
import { namedDate } from "@/lib/installments";
import type { Dict, DictKey, Lang } from "@/lib/i18n";
import { useCreateInstallmentPlanMutation } from "@/store/api";
import { generateInstallmentSchedule } from "@masroof/domain/installments";

type Errors = Partial<Record<"name" | "category" | "amount" | "date" | "count", DictKey>>;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The dated list, last date and total, reviewed before anything is saved. */
function SchedulePreview({ schedule, amount, lang, t }: { schedule: string[]; amount: number; lang: Lang; t: Dict }) {
  return (
    <div className="sm:col-span-2">
      <h2 className="kicker">{t.daftarPreviewTitle}</h2>
      <p className="text-sm text-ink-2">{t.daftarPreviewHint}</p>
      <ol className="mt-2 max-h-56 overflow-auto rounded-sm border border-rule p-2 text-sm">
        {schedule.map((date, index) => (
          <li key={date} className="flex items-baseline justify-between gap-3 border-b border-rule/60 py-1 last:border-0">
            <span className="num text-ink-2">{index + 1}</span>
            <bdi className="flex-1">{namedDate(date, lang)}</bdi>
            <Money value={amount} lang={lang} />
          </li>
        ))}
      </ol>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2 font-semibold">
        <span>{t.daftarScheduleTotal}</span>
        <span className="text-lg">
          <Money value={amount * schedule.length} lang={lang} />
        </span>
      </div>
      <p className="mt-1 text-sm text-ink-2">
        {fill(t.daftarPaymentsCount, { n: String(schedule.length) })} · {t.daftarLast}{" "}
        <bdi>{namedDate(schedule[schedule.length - 1]!, lang)}</bdi>
      </p>
    </div>
  );
}

/**
 * New-plan form: the required facts only. Before saving it shows the generated dated schedule,
 * the last date and the total, so nothing is created unseen.
 */
export function PlanForm({
  t,
  lang,
  today,
  categories,
  onDone,
}: {
  t: Dict;
  lang: Lang;
  today: string;
  categories: CategoryOption[];
  onDone: () => void;
}) {
  const ids = useId();
  const [name, setName] = useState("");
  const [categoryKey, setCategoryKey] = useState(() => activeCategories(categories, "expense")[0]?.key ?? "");
  const [amount, setAmount] = useState("");
  const [nextDue, setNextDue] = useState(today);
  const [count, setCount] = useState("1");
  const [errors, setErrors] = useState<Errors>({});
  const [failed, setFailed] = useState(false);
  const [createPlan, { isLoading }] = useCreateInstallmentPlanMutation();

  const amountPiasters = egpTextToPiasters(amount);
  const countNumber = /^\d{1,3}$/.test(count) ? Number(count) : 0;
  const schedule =
    amountPiasters !== null && DATE_RE.test(nextDue) && countNumber >= 1 && countNumber <= 600
      ? generateInstallmentSchedule(nextDue, countNumber)
      : [];
  const effectiveCategoryKey = categoryKey || activeCategories(categories, "expense")[0]?.key || "";
  const category = categories.find((option) => option.key === effectiveCategoryKey);

  function validate(): Errors {
    const found: Errors = {};
    if (!name.trim()) found.name = "daftarErrName";
    if (!category || category.kind !== "expense" || category.archived) found.category = "daftarErrCategory";
    if (amountPiasters === null || amountPiasters <= 0) found.amount = "daftarErrAmount";
    if (!DATE_RE.test(nextDue)) found.date = "daftarErrDate";
    if (countNumber < 1 || countNumber > 600) found.count = "daftarErrCount";
    return found;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const found = validate();
    setErrors(found);
    setFailed(false);
    if (Object.keys(found).length > 0 || !category || amountPiasters === null) return;
    try {
      await createPlan({
        name: name.trim(),
        categoryId: category.id,
        monthlyAmount: piastersToEgpText(amountPiasters),
        nextDueDate: nextDue,
        paymentsRemaining: countNumber,
      }).unwrap();
      toast.success(t.daftarPlanSaved);
      setName("");
      setAmount("");
      setCount("1");
      onDone();
    } catch {
      setFailed(true);
    }
  }

  const error = (key: keyof Errors) =>
    errors[key] ? (
      <p role="alert" className="text-sm text-margin">
        {t[errors[key]!]}
      </p>
    ) : null;

  return (
    <section aria-labelledby={`${ids}-title`} className="paper-stock-2 relative mt-5 space-y-4 px-4 py-6 shadow-[var(--shadow-1)] sm:rotate-[0.3deg] sm:px-6">
      <span aria-hidden className="tape -top-3 start-1/3 -rotate-2" />
      <form noValidate onSubmit={submit} className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor={`${ids}-name`}>{t.daftarPlanName}</Label>
          <Input
            id={`${ids}-name`}
            className="h-11"
            value={name}
            maxLength={60}
            disabled={isLoading}
            aria-invalid={errors.name ? true : undefined}
            onChange={(event) => setName(event.target.value)}
          />
          {error("name")}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-category`}>{t.daftarPlanCategory}</Label>
          <CategoryPicker
            id={`${ids}-category`}
            t={t}
            lang={lang}
            categories={categories}
            value={effectiveCategoryKey}
            onChange={setCategoryKey}
            kind="expense"
            nature="variable"
            disabled={isLoading}
          />
          {error("category")}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-amount`}>{t.daftarPlanAmount}</Label>
          <Input
            id={`${ids}-amount`}
            className="num h-11"
            inputMode="decimal"
            value={amount}
            placeholder={t.placeholderAmount}
            disabled={isLoading}
            aria-invalid={errors.amount ? true : undefined}
            onChange={(event) => setAmount(event.target.value)}
          />
          {error("amount")}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-date`}>{t.daftarPlanNextDue}</Label>
          <Input
            id={`${ids}-date`}
            type="date"
            className="num h-11"
            value={nextDue}
            disabled={isLoading}
            aria-invalid={errors.date ? true : undefined}
            onChange={(event) => setNextDue(event.target.value)}
          />
          {error("date")}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-count`}>{t.daftarPlanCount}</Label>
          <Input
            id={`${ids}-count`}
            type="number"
            min={1}
            max={600}
            inputMode="numeric"
            className="num h-11"
            value={count}
            disabled={isLoading}
            aria-describedby={`${ids}-count-hint`}
            aria-invalid={errors.count ? true : undefined}
            onChange={(event) => setCount(event.target.value)}
          />
          <p id={`${ids}-count-hint`} className="text-xs text-ink-2">
            {t.daftarPlanCountHint}
          </p>
          {error("count")}
        </div>

        {schedule.length > 0 && amountPiasters !== null && (
          <SchedulePreview schedule={schedule} amount={amountPiasters} lang={lang} t={t} />
        )}

        {failed && (
          <p role="alert" className="text-sm font-medium text-margin sm:col-span-2">
            {t.daftarErrFailed}
          </p>
        )}

        <Button type="submit" className="h-12 text-base sm:col-span-2" disabled={isLoading} aria-busy={isLoading}>
          <PlusIcon aria-hidden />
          {isLoading ? t.daftarCreating : t.daftarCreate}
        </Button>
      </form>
    </section>
  );
}
