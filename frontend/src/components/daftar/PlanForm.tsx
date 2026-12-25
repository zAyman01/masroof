"use client";

import { useCallback, useId, useMemo, useState } from "react";
import { PlusIcon, SaveIcon } from "lucide-react";
import { toast } from "sonner";
import { CategoryPicker } from "@/components/CategoryPicker";
import { Affordability } from "./Affordability";
import { ScheduleEditor } from "@/components/daftar/ScheduleEditor";
import { ScheduleReview, type ReviewRow } from "@/components/daftar/ScheduleReview";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/Money";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { activeCategories, type CategoryOption } from "@/lib/category-options";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import {
  draftChanged,
  draftOverrides,
  draftRows,
  namedDate,
  planBase,
  storedOverrides,
  type ScheduleDraft,
  type ScheduleOverrides,
} from "@/lib/installments";
import type { Dict, DictKey, Lang } from "@/lib/i18n";
import { useCreateInstallmentPlanMutation, useUpdateInstallmentPlanMutation } from "@/store/api";
import type { InstallmentPlanDto } from "@/services/installments";
import { toPiasters } from "@masroof/domain/money";

type Errors = Partial<
  Record<
    | "name"
    | "category"
    | "amount"
    | "date"
    | "count"
    | "cashPrice"
    | "downPayment"
    | "priorCount"
    | "priorAmount",
    DictKey
  >
>;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COUNT_RE = /^\d{1,3}$/;

/** An optional amount: blank stays unknown, a readable one is saved. */
function optionalPiasters(text: string): number | null {
  if (text.trim() === "") return null;
  try {
    return toPiasters(text.replace(/[,٬\s]/g, "").replace(/٫/g, "."));
  } catch {
    return null;
  }
}

function optionalEgp(text: string): string | null {
  const piasters = optionalPiasters(text);
  return piasters === null ? null : `${Math.floor(piasters / 100)}${piasters % 100 ? `.${String(piasters % 100).padStart(2, "0")}` : ""}`;
}

function optionalInputText(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : value === 0 ? "0" : piastersToEgpText(value);
}

/** True when an optional amount cannot be read, so the user is told instead of losing it. */
function brokenAmount(text: string): boolean {
  return text.trim() !== "" && optionalPiasters(text) === null;
}

/**
 * The plan form: the required facts, the optional ones, and the payment schedule.
 *
 * The schedule is generated at once and can be changed inline. Nothing is
 * saved before the user reviews the whole list and confirms it, and leaving the form writes nothing.
 */
export function PlanForm({
  t,
  lang,
  today,
  categories,
  plan,
  onDone,
}: {
  t: Dict;
  lang: Lang;
  today: string;
  categories: CategoryOption[];
  /** The plan to change. A new plan when it is absent. */
  plan?: InstallmentPlanDto;
  onDone: (savedPlanId?: number) => void;
}) {
  const ids = useId();
  /** The payments of the plan that carry no payment: the ones the user can change. */
  const editableRows = useMemo(
    () => (plan ? plan.rows.filter((row) => !row.voided && row.status === "unpaid") : []),
    [plan],
  );
  /** The payments already made: they keep their dates, their amounts and their links. */
  const lockedRows = useMemo(
    () => (plan ? plan.rows.filter((row) => !row.voided && row.status !== "unpaid") : []),
    [plan],
  );
  /** The plan's own unpaid payments, with their stored rows. */
  const storedRows = useMemo<ScheduleDraft[]>(
    () => editableRows.map((row) => ({ id: row.id, dueDate: row.dueDate, amount: row.plannedAmount })),
    [editableRows],
  );

  const [stage, setStage] = useState<"form" | "review">("form");
  const [name, setName] = useState(plan?.name ?? "");
  const [categoryKey, setCategoryKey] = useState(
    () => categories.find((option) => option.id === plan?.categoryId)?.key ?? activeCategories(categories, "expense")[0]?.key ?? "",
  );
  const [amountText, setAmountText] = useState(plan ? piastersToEgpText(plan.monthlyAmount) : "");
  const [nextDueDate, setNextDueDate] = useState(() => editableRows[0]?.dueDate ?? plan?.nextDueDate ?? today);
  const scheduleEditable = plan === undefined || editableRows.length > 0;
  const [countText, setCountText] = useState(() => String(plan ? editableRows.length : 1));
  const [anchorDay, setAnchorDay] = useState(() => plan?.anchorDay ?? Number(today.slice(8, 10)));
  const [provider, setProvider] = useState(plan?.provider ?? "");
  const [purchaseDate, setPurchaseDate] = useState(plan?.purchaseDate ?? "");
  const [cashPriceText, setCashPriceText] = useState(() => optionalInputText(plan?.cashPrice));
  const [downPaymentText, setDownPaymentText] = useState(() => optionalInputText(plan?.downPaymentAmount));
  const [downPaymentDate, setDownPaymentDate] = useState(plan?.downPaymentDate ?? "");
  const [priorAmountText, setPriorAmountText] = useState(() => optionalInputText(plan?.priorAmount));
  const [priorLastPaidDate, setPriorLastPaidDate] = useState(plan?.priorLastPaidDate ?? "");
  const [notes, setNotes] = useState(plan?.notes ?? "");
  const [overrides, setOverrides] = useState<ScheduleOverrides>(() =>
    plan ? storedOverrides(storedRows, plan.monthlyAmount) : {},
  );
  const [scheduleInvalid, setScheduleInvalid] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [failed, setFailed] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [createPlan, { isLoading: creating }] = useCreateInstallmentPlanMutation();
  const [updatePlan, { isLoading: updating }] = useUpdateInstallmentPlanMutation();
  const saving = creating || updating;

  const amountPiasters = egpTextToPiasters(amountText);
  const countNumber = COUNT_RE.test(countText) ? Number(countText) : 0;
  const effectiveCategoryKey = categoryKey || activeCategories(categories, "expense")[0]?.key || "";
  const category = categories.find((option) => option.key === effectiveCategoryKey);

  /** The rows the schedule starts from: the equal ones, or the plan's own unpaid payments. */
  const base = useMemo<ScheduleDraft[]>(() => {
    if (amountPiasters === null || countNumber < 1 || countNumber > 600 || !DATE_RE.test(nextDueDate)) return [];
    return planBase(nextDueDate, countNumber, amountPiasters, anchorDay, storedRows);
  }, [storedRows, amountPiasters, countNumber, nextDueDate, anchorDay]);

  const rows = useMemo(() => draftRows(base, overrides), [base, overrides]);
  const cashPrice = optionalPiasters(cashPriceText);
  const downPayment = optionalPiasters(downPaymentText);
  const priorPaid = optionalPiasters(priorAmountText);
  const installmentTotal = rows.reduce((sum, row) => sum + row.amount, 0)
    + lockedRows.reduce((sum, row) => sum + row.plannedAmount, 0);
  const knownTotal = installmentTotal + (downPayment ?? 0) + (priorPaid ?? 0);
  const comparisonComplete = downPayment !== null && priorPaid !== null;

  /** What the payments looked like when the editor opened: the highlight is the difference. */
  const loaded = useMemo<ScheduleDraft[]>(() => (plan ? storedRows : base), [plan, storedRows, base]);
  const changed = rows.map((row, index) => draftChanged(row, loaded[index]));

  /** Every dated row of the plan, paid ones included: what the review shows. */
  const reviewRows = useMemo<ReviewRow[]>(
    () =>
      [
        ...lockedRows.map((row) => ({
          dueDate: row.dueDate,
          amount: row.plannedAmount,
          paidAmount: row.paidAmount,
          status: row.status,
        })),
        ...rows.map((row) => ({ dueDate: row.dueDate, amount: row.amount, paidAmount: 0, status: "unpaid" as const })),
      ].sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [lockedRows, rows],
  );

  const handleValidity = useCallback((value: boolean) => setScheduleInvalid(value), []);

  function validate(): Errors {
    const found: Errors = {};
    if (!name.trim()) found.name = "daftarErrName";
    if (!category || category.kind !== "expense" || category.archived) found.category = "daftarErrCategory";
    if (amountPiasters === null || amountPiasters <= 0) found.amount = "daftarErrAmount";
    if (scheduleEditable) {
      if (!DATE_RE.test(nextDueDate)) found.date = "daftarErrDate";
      if (countNumber < 1 || countNumber > 600) found.count = "daftarErrCount";
      if (rows.length === 0 || rows.some((row) => row.amount <= 0)) found.amount = "daftarErrAmount";
    }
    if (brokenAmount(cashPriceText)) found.cashPrice = "daftarErrOptionalAmount";
    if (brokenAmount(downPaymentText)) found.downPayment = "daftarErrOptionalAmount";
    if (brokenAmount(priorAmountText)) found.priorAmount = "daftarErrOptionalAmount";
    return found;
  }

  async function save() {
    const found = validate();
    setErrors(found);
    setFailed(false);
    setConflict(false);
    if (Object.keys(found).length > 0 || !category || amountPiasters === null) return;
    const facts = {
      name: name.trim(),
      categoryId: category.id,
      monthlyAmount: piastersToEgpText(amountPiasters),
      provider: provider.trim() || null,
      purchaseDate: purchaseDate || null,
      cashPrice: optionalEgp(cashPriceText),
      financedAmount: plan?.financedAmount == null ? null : piastersToEgpText(plan.financedAmount),
      downPaymentAmount: optionalEgp(downPaymentText),
      downPaymentDate: downPayment === 0 ? null : downPaymentDate || null,
      priorCount: plan?.priorCount ?? null,
      priorAmount: optionalEgp(priorAmountText),
      priorLastPaidDate: priorPaid === 0 ? null : priorLastPaidDate || null,
      notes: notes.trim() || null,
    };
    try {
      if (plan) {
        await updatePlan({
          id: plan.id,
          ...facts,
          anchorDay,
          paidRowIds: lockedRows.map((row) => row.id),
          ...(scheduleEditable && {
            schedule: rows.map((row) => ({
              ...(row.id === undefined ? {} : { id: row.id }),
              dueDate: row.dueDate,
              plannedAmount: piastersToEgpText(row.amount),
            })),
          }),
        }).unwrap();
        onDone(plan.id);
      } else {
        const created = await createPlan({
          ...facts,
          nextDueDate,
          paymentsRemaining: rows.length,
          schedule: rows.map((row) => ({ dueDate: row.dueDate, plannedAmount: piastersToEgpText(row.amount) })),
        }).unwrap();
        onDone(created.plan.id);
      }
      toast.success(t.daftarPlanSaved);
    } catch (cause) {
      const status = (cause as { status?: number })?.status;
      setConflict(status === 409);
      setFailed(status !== 409);
    }
  }

  const error = (key: keyof Errors) =>
    errors[key] ? (
      <p role="alert" className="text-sm text-margin">
        {t[errors[key]!]}
      </p>
    ) : null;

  if (stage === "review") {
    return (
      <ScheduleReview
        t={t}
        lang={lang}
        rows={reviewRows}
        onEdit={() => setStage("form")}
        onCancel={onDone}
        onConfirm={() => void save()}
        saving={saving}
        errorKey={conflict ? "daftarErrChanged" : failed ? "daftarErrFailed" : null}
      />
    );
  }

  return (
    <section aria-labelledby={`${ids}-title`} className="paper-stock-2 relative mt-5 space-y-4 px-4 py-6 shadow-[var(--shadow-1)] sm:rotate-[0.3deg] sm:px-6">
      <h2 id={`${ids}-title`} className="sr-only">{plan ? plan.name : t.daftarNew}</h2>
      <span aria-hidden className="tape -top-3 start-1/3 -rotate-2" />
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const found = validate();
          setErrors(found);
          setFailed(false);
          setConflict(false);
          if (scheduleInvalid || Object.keys(found).length > 0) return;
          setStage("review");
        }}
        className="grid gap-x-5 gap-y-4 sm:grid-cols-2"
      >
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor={`${ids}-name`}>{t.daftarPlanName}</Label>
          <Input
            id={`${ids}-name`}
            className="h-11"
            value={name}
            maxLength={60}
            disabled={saving}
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
            disabled={saving}
          />
          {error("category")}
        </div>

        {scheduleEditable && <div className="space-y-1.5">
          <Label htmlFor={`${ids}-amount`}>{t.daftarPlanAmount}</Label>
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
          {error("amount")}
        </div>}

        {scheduleEditable && <div className="space-y-1.5">
          <Label htmlFor={`${ids}-date`}>{plan ? t.daftarPlanNextDueUnpaid : t.daftarPlanNextDue}</Label>
          <Input
            id={`${ids}-date`}
            type="date"
            className="num h-11"
            value={nextDueDate}
            disabled={saving}
            aria-invalid={errors.date ? true : undefined}
            onChange={(event) => {
              const date = event.target.value;
              setNextDueDate(date);
              setAnchorDay(Number(date.slice(8, 10)) || 1);
            }}
          />
          {error("date")}
        </div>}

        {scheduleEditable && <div className="space-y-1.5">
          <Label htmlFor={`${ids}-count`}>{t.daftarPlanCount}</Label>
          <Input
            id={`${ids}-count`}
            type="number"
            min={1}
            max={600}
            inputMode="numeric"
            className="num h-11"
            value={countText}
            disabled={saving}
            aria-describedby={`${ids}-count-hint`}
            aria-invalid={errors.count ? true : undefined}
            onChange={(event) => setCountText(event.target.value)}
          />
          <p id={`${ids}-count-hint`} className="text-xs text-ink-2">
            {t.daftarPlanCountHint}
          </p>
          {error("count")}
        </div>}

        {lockedRows.length > 0 && (
          <div className="sm:col-span-2">
            <p className="kicker">{t.daftarAlreadyPaid}</p>
            <ul className="mt-1 space-y-0.5 text-sm text-ink-2">
              {lockedRows.map((row) => (
                <li key={row.id} className="flex items-baseline justify-between gap-3 border-b border-rule/60 py-1">
                  <bdi>{namedDate(row.dueDate, lang)}</bdi>
                  <span>{t[row.status === "settled" ? "daftarSettled" : "daftarPartial"]}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {scheduleEditable && <ScheduleEditor
          t={t}
          lang={lang}
          rows={rows}
          changed={changed}
          regularAmount={amountPiasters ?? 0}
          onChange={(next) => setOverrides(draftOverrides(base, next))}
          onValidityChange={handleValidity}
        />}

        <details className="sm:col-span-2">
          <summary className="min-h-11 cursor-pointer font-display text-lg font-bold text-blue">{t.daftarMoreDetails}</summary>
          <div className="mt-3 grid gap-x-5 gap-y-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${ids}-provider`}>{t.daftarProvider}</Label>
              <Input
                id={`${ids}-provider`}
                className="h-11"
                value={provider}
                maxLength={120}
                disabled={saving}
                onChange={(event) => setProvider(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${ids}-cash`}>{t.daftarCashPrice}</Label>
              <Input
                id={`${ids}-cash`}
                className="num h-11"
                inputMode="decimal"
                value={cashPriceText}
                placeholder={t.placeholderAmount}
                disabled={saving}
                aria-invalid={errors.cashPrice ? true : undefined}
                onChange={(event) => setCashPriceText(event.target.value)}
              />
              {error("cashPrice")}
            </div>
            {(purchaseDate || (cashPrice !== null && cashPrice > 0)) && <div className="space-y-1.5">
              <Label htmlFor={`${ids}-purchase`}>{t.daftarPurchaseDate}</Label>
              <Input id={`${ids}-purchase`} type="date" className="num h-11" value={purchaseDate} disabled={saving}
                onChange={(event) => setPurchaseDate(event.target.value)} />
            </div>}
            <div className="space-y-1.5">
              <Label htmlFor={`${ids}-down`}>{t.daftarDownPayment}</Label>
              <Input
                id={`${ids}-down`}
                className="num h-11"
                inputMode="decimal"
                value={downPaymentText}
                placeholder={t.placeholderAmount}
                disabled={saving}
                aria-invalid={errors.downPayment ? true : undefined}
                onChange={(event) => setDownPaymentText(event.target.value)}
              />
              {error("downPayment")}
            </div>
            {(downPaymentDate || (downPayment !== null && downPayment > 0)) && <div className="space-y-1.5">
              <Label htmlFor={`${ids}-down-date`}>{t.daftarDownPaymentDate}</Label>
              <Input
                id={`${ids}-down-date`}
                type="date"
                className="num h-11"
                value={downPaymentDate}
                disabled={saving}
                onChange={(event) => setDownPaymentDate(event.target.value)}
              />
            </div>}
            <div className="space-y-1.5">
              <Label htmlFor={`${ids}-prior-amount`}>{t.daftarPriorAmount}</Label>
              <Input
                id={`${ids}-prior-amount`}
                className="num h-11"
                inputMode="decimal"
                value={priorAmountText}
                placeholder={t.placeholderAmount}
                disabled={saving}
                aria-invalid={errors.priorAmount ? true : undefined}
                onChange={(event) => setPriorAmountText(event.target.value)}
              />
              {error("priorAmount")}
            </div>
            {(priorLastPaidDate || (priorPaid !== null && priorPaid > 0)) && <div className="space-y-1.5">
              <Label htmlFor={`${ids}-prior-date`}>{t.daftarPriorLastPaid}</Label>
              <Input id={`${ids}-prior-date`} type="date" className="num h-11" value={priorLastPaidDate} disabled={saving}
                onChange={(event) => setPriorLastPaidDate(event.target.value)} />
            </div>}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={`${ids}-notes`}>{t.daftarNotes}</Label>
              <Input
                id={`${ids}-notes`}
                className="h-11"
                value={notes}
                maxLength={500}
                disabled={saving}
                onChange={(event) => setNotes(event.target.value)}
              />
            </div>
            {cashPrice !== null && (
              <div className="rounded-sm border border-rule bg-green-soft/40 p-3 text-sm sm:col-span-2">
                <p className="font-medium">{t.daftarCostCompare}</p>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
                  <dt>{t.daftarCostCash}</dt><dd className="text-end"><Money value={cashPrice} lang={lang} /></dd>
                  <dt>{t.daftarCostDown}</dt><dd className="text-end">{downPayment === null ? t.daftarCostUnknown : <Money value={downPayment} lang={lang} />}</dd>
                  <dt>{t.daftarCostPrior}</dt><dd className="text-end">{priorPaid === null ? t.daftarCostUnknown : <Money value={priorPaid} lang={lang} />}</dd>
                  <dt>{t.daftarCostInstallments}</dt><dd className="text-end"><Money value={installmentTotal} lang={lang} /></dd>
                  <dt className="border-t border-rule pt-1 font-medium">{t.daftarCostPlan}</dt>
                  <dd className="border-t border-rule pt-1 text-end font-medium"><Money value={knownTotal} lang={lang} /></dd>
                  <dt>{t.daftarCostExtra}</dt>
                  <dd className="text-end">
                    {!comparisonComplete ? t.daftarCostUnknown : <>
                      <Money value={Math.max(0, knownTotal - cashPrice)} lang={lang} />
                      {cashPrice > 0 && knownTotal > cashPrice && <> · {Math.round(((knownTotal - cashPrice) / cashPrice) * 100)}%</>}
                    </>}
                  </dd>
                </dl>
              </div>
            )}
          </div>
        </details>

        {!plan && rows.length > 0 && !scheduleInvalid && (
          <Affordability rows={rows} today={today} lang={lang} t={t}
            down={{ amount: egpTextToPiasters(downPaymentText) ?? 0, dueDate: downPaymentDate }} />
        )}

        {(failed || conflict) && (
          <p role="alert" className="text-sm font-medium text-margin sm:col-span-2">
            {conflict ? t.daftarErrChanged : t.daftarErrFailed}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2">
          <Button type="button" variant="ghost" className="h-12" onClick={() => onDone()} disabled={saving}>
            {t.cancel}
          </Button>
          <Button
            type="submit"
            className="h-12 text-base"
            disabled={saving || scheduleInvalid}
            aria-busy={saving}
          >
            {plan ? <SaveIcon aria-hidden /> : <PlusIcon aria-hidden />}
            {plan ? t.daftarSaveChanges : t.daftarReviewSchedule}
          </Button>
        </div>
      </form>
    </section>
  );
}
