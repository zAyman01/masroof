"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRightIcon, X } from "lucide-react";
import { toast } from "sonner";
import { CategoryPicker } from "@/components/CategoryPicker";
import { Money } from "@/components/Money";
import { SpendingChannelPicker } from "@/components/SpendingChannelPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { type CategoryOption } from "@/lib/category-options";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import { namedDate } from "@/lib/installments";
import type { Dict, DictKey, Lang } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { moveCostCanConfirm, moveCostGates, moveCostPlan, type MoveCostErrorKey, type MoveDueChoice } from "@/lib/move-cost";
import { formatMoney } from "@masroof/domain/money";
import type { MovePreviewDto } from "@/services/installments";
import { apiErrorMessage } from "@/store/api";
import {
  useMoveFixedItemToInstallmentsMutation,
  usePreviewFixedItemMoveMutation,
  useSpendingChannelsQuery,
} from "@/store/api";

/** The Fixed Cost the user wants to move: its own facts, as the settings page shows them. */
export type MovableFixedItem = {
  id: number;
  name: string;
  categoryKey: string;
  expected: number;
};

/**
 * The preview of the move: the reserve before and after, Safe-to-Spend before and after, and what
 * explains the difference.
 *
 * It is read-only: nothing here writes anything, and leaving the sheet writes nothing either.
 */
export function MovePreviewPanel({
  preview,
  t,
  lang,
}: {
  preview: MovePreviewDto;
  t: Dict;
  lang: Lang;
}) {
  const beforeAfter = (before: number, after: number) => (
    <>
      <Money value={after} lang={lang} />{" "}
      <span className="text-xs text-ink-2">
        ({t.daftarBefore} <Money value={before} lang={lang} />)
      </span>
    </>
  );
  const safeChange = preview.safeToSpendAfter.available - preview.safeToSpendBefore.available;
  return (
    <div className="space-y-2">
      <dl className="space-y-1.5 rounded-sm border border-rule p-3 text-sm">
        <PreviewRow label={t.payCycle}>
          <bdi>{namedDate(preview.cycle.start, lang)}</bdi> – <bdi>{namedDate(preview.cycle.end, lang)}</bdi>
        </PreviewRow>
        <PreviewRow label={t.moveFixedReserve}>{beforeAfter(preview.fixedTotalBefore, preview.fixedTotalAfter)}</PreviewRow>
        <PreviewRow label={t.movePlanReserve}>
          {preview.planReserve > 0 ? <Money value={preview.planReserve} lang={lang} /> : <span className="text-ink-2">—</span>}
        </PreviewRow>
        <PreviewRow label={t.moveInstallmentReserve}>
          {beforeAfter(preview.installmentTotalBefore, preview.installmentTotalAfter)}
        </PreviewRow>
        <PreviewRow label={t.moveSafe}>{beforeAfter(preview.safeToSpendBefore.available, preview.safeToSpendAfter.available)}</PreviewRow>
        <PreviewRow label={t.moveSafePerDay}>
          {beforeAfter(preview.safeToSpendBefore.safePerDay, preview.safeToSpendAfter.safePerDay)}
        </PreviewRow>
      </dl>

      <ul className="space-y-1 text-sm text-ink-2">
        {preview.fixedTotalBefore > preview.fixedTotalAfter && (
          <li>
            {fill(t.moveReleased, {
              amount: formatMoney(preview.fixedTotalBefore - preview.fixedTotalAfter, lang),
            })}
          </li>
        )}
        {preview.planReserve > 0 && (
          <li>{fill(t.movePlanTakes, { amount: formatMoney(preview.planReserve, lang) })}</li>
        )}
        {preview.categorySpent > 0 && (
          <li>{fill(t.moveCategorySpent, { amount: formatMoney(preview.categorySpent, lang) })}</li>
        )}
        {safeChange !== 0 && (
          <li>
            {fill(safeChange > 0 ? t.moveSafeUp : t.moveSafeDown, { amount: formatMoney(Math.abs(safeChange), lang) })}
          </li>
        )}
      </ul>
    </div>
  );
}

function PreviewRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-rule/70 pb-1 last:border-0">
      <dt className="text-ink-2">{label}</dt>
      <dd className="text-end font-medium">{children}</dd>
    </div>
  );
}

/**
 * Moving one Fixed Cost into an installment plan.
 *
 * The cost's own name, category and expected amount come filled in; the dates and the count of the
 * payments left are the user's to confirm. The preview shows the reserve and Safe-to-Spend before
 * and after, and the current-cycle due is settled the way the user says: linked to the expense
 * they already recorded, recorded once here, or left unpaid on its scheduled date.
 *
 * Two previews run side by side: one for the plan's own terms, which keeps the payment controls
 * on screen while the user types, and one for the whole move, which is the one the confirmation
 * sends. Confirming moves once: the same request key comes back with the first move instead of
 * moving a second time, and closing the sheet writes nothing.
 */
export function MoveToInstallmentsSheet({
  t,
  lang,
  today,
  cost,
  categories,
  onClose,
}: {
  t: Dict;
  lang: Lang;
  today: string;
  cost: MovableFixedItem;
  categories: CategoryOption[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(cost.name);
  const [categoryKey, setCategoryKey] = useState(cost.categoryKey);
  const [amountText, setAmountText] = useState(piastersToEgpText(cost.expected));
  const [nextDueDate, setNextDueDate] = useState("");
  const [countText, setCountText] = useState("");
  const [priorCountText, setPriorCountText] = useState("");
  const [priorAmountText, setPriorAmountText] = useState("");
  const [priorLastPaidDate, setPriorLastPaidDate] = useState("");
  const [choice, setChoice] = useState<MoveDueChoice>("none");
  const [linkId, setLinkId] = useState<number | null>(null);
  const [recordAmountText, setRecordAmountText] = useState("");
  const [recordDate, setRecordDate] = useState("");
  const [channelId, setChannelId] = useState<number | null>(null);
  const [error, setError] = useState<DictKey | null>(null);
  const [apiMessage, setApiMessage] = useState("");
  const [requestId] = useState(() =>
    typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `move-${Date.now()}`,
  );
  const [triggerBase, baseResult] = usePreviewFixedItemMoveMutation();
  const [triggerFinal, finalResult] = usePreviewFixedItemMoveMutation();
  const [move, { isLoading }] = useMoveFixedItemToInstallmentsMutation();
  const { data: channelData } = useSpendingChannelsQuery({});
  const channels = channelData?.spendingChannels ?? [];

  const category = categories.find((option) => option.key === categoryKey);
  const costCategory = categories.find((option) => option.key === cost.categoryKey);
  // The payments made before tracking began: a baseline only, never a row and never an expense.
  const priorCount = priorCountText.trim() === "" ? null : Number(priorCountText);
  const priorAmount = priorAmountText.trim() === "" ? null : egpTextToPiasters(priorAmountText);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  /**
   * The plan's own terms: the preview that keeps the payment controls on screen.
   *
   * The payment is not part of it. The terms do not change when the user types what he paid, so
   * the preview stays the same one and the payment controls stay on screen while he types.
   */
  const baseBody = useMemo(() => {
    const plan = moveCostPlan({
      name,
      categoryId: category?.id ?? null,
      amountText,
      nextDueDate,
      countText,
    });
    if (!plan) return null;
    return { fixedItemId: cost.id, ...plan };
  }, [cost.id, name, category?.id, amountText, nextDueDate, countText]);

  useEffect(() => {
    if (!baseBody) return;
    const request = triggerBase(baseBody);
    return () => request.abort();
  }, [baseBody, triggerBase]);

  // The preview that is on screen belongs to the form that is on screen.
  const basePreview = baseResult.originalArgs === baseBody ? baseResult.data ?? null : null;
  const due = basePreview?.currentDue ?? null;
  const linkable = basePreview?.linkable ?? [];

  /** The gates of the form: what is still wrong, and the payment the user chose. */
  const gates = useMemo(
    () =>
      moveCostGates(
        { name, categoryId: category?.id ?? null, amountText, nextDueDate, countText, choice, linkId, recordAmountText, recordDate, channelId },
        { today, base: basePreview },
      ),
    [name, category, amountText, nextDueDate, countText, choice, linkId, recordAmountText, recordDate, channelId, today, basePreview],
  );
  const payment = gates.payment;
  const recordAmountValue = gates.recordAmount;
  const recordDateValue = gates.recordDate;

  /** The whole move: the plan's terms and the payment, as the confirmation sends them. */
  const finalBody = useMemo(() => (payment && baseBody ? { ...baseBody, payment } : null), [baseBody, payment]);

  useEffect(() => {
    if (!finalBody) return;
    const request = triggerFinal(finalBody);
    return () => request.abort();
  }, [finalBody, triggerFinal]);

  const finalPreview = finalResult.originalArgs === finalBody ? finalResult.data ?? null : null;
  // The numbers the user reads: the whole move's when there is a payment, the plan's own otherwise.
  const numbersPreview = payment ? finalPreview : basePreview;

  // A due that moved to a later cycle leaves the payment choice behind: it is cleared when the
  // date changes, so the move goes through as it stands and the user can pick a new one when the
  // due comes back.
  function changeDueDate(date: string) {
    setNextDueDate(date);
    setChoice("none");
    setLinkId(null);
    setRecordAmountText("");
    setRecordDate("");
  }

  const errors: Partial<Record<MoveCostErrorKey | "priorCount" | "priorAmount", DictKey>> = { ...gates.errors };
  // The payments made before tracking began: a baseline, so a broken one is told, not lost.
  if (priorCountText.trim() !== "" && (priorCount === null || priorCount < 0)) errors.priorCount = "daftarErrOptionalCount";
  if (priorAmountText.trim() !== "" && priorAmount === null) errors.priorAmount = "daftarErrOptionalAmount";
  const hasErrors = Object.keys(errors).length > 0;

  const previewFailed = baseResult.isError || (payment !== null && finalResult.isError);
  const previewBusy = baseResult.isLoading || (payment !== null && finalResult.isLoading);
  // Only a preview that is current, successful and matching the form may be confirmed.
  const canConfirm = moveCostCanConfirm(
    { ...gates, hasErrors },
    { base: basePreview, final: finalPreview, failed: previewFailed, busy: previewBusy, saving: isLoading },
  );

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    if (!canConfirm || !baseBody || !basePreview) return;
    setError(null);
    setApiMessage("");
    try {
      await move({
        ...baseBody,
        ...(payment ? { payment } : {}),
        requestId,
        // The cost as the user saw it: a cost that changed under the form is refused.
        expected: {
          name: cost.name,
          ...(costCategory ? { categoryId: costCategory.id } : {}),
          ...(cost.expected > 0 ? { expectedAmount: piastersToEgpText(cost.expected) } : {}),
        },
        priorCount: priorCount,
        priorAmount: priorAmount === null ? null : piastersToEgpText(priorAmount),
        priorLastPaidDate: priorLastPaidDate || null,
      }).unwrap();
      toast.success(t.moveSaved);
      onClose();
    } catch (cause) {
      const status = (cause as { status?: number })?.status;
      const code = (cause as { data?: { code?: string } })?.data?.code;
      if (status === 409 && code === "insufficient_channel_funds") setError("moveChannelRejected");
      else if (status === 409) setError("moveChanged");
      else if (status === 404) setError("moveGone");
      else setError("moveFailed");
      setApiMessage(apiErrorMessage(cause, ""));
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="move-sheet-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current?.close();
      }}
      className="paper-stock m-0 mt-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-md p-0 shadow-(--shadow-2) backdrop:bg-ink/30"
    >
      <form onSubmit={confirm} className="space-y-4 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="move-sheet-title" className="font-hand text-2xl">
              {t.moveTitle}
            </h2>
            <p className="text-sm text-ink-2 wrap-anywhere">{t.moveIntro}</p>
          </div>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label={t.cancel}
            className="inline-grid size-10 shrink-0 place-items-center rounded-md text-ink-2 hover:bg-paper-2 hover:text-ink"
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="move-name">{t.daftarPlanName}</Label>
            <Input
              id="move-name"
              className="h-11"
              maxLength={60}
              value={name}
              aria-invalid={errors.name ? true : undefined}
              onChange={(event) => setName(event.target.value)}
            />
            {errors.name && <p role="alert" className="text-sm text-margin">{t[errors.name]}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="move-category">{t.daftarPlanCategory}</Label>
            <CategoryPicker
              id="move-category"
              t={t}
              lang={lang}
              categories={categories}
              value={categoryKey}
              onChange={setCategoryKey}
              kind="expense"
              nature="variable"
            />
            {errors.category && <p role="alert" className="text-sm text-margin">{t[errors.category]}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="move-amount">{t.daftarPlanAmount}</Label>
            <Input
              id="move-amount"
              className="num h-11"
              inputMode="decimal"
              value={amountText}
              placeholder={t.placeholderAmount}
              aria-invalid={errors.amount ? true : undefined}
              onChange={(event) => setAmountText(event.target.value)}
            />
            {errors.amount && <p role="alert" className="text-sm text-margin">{t[errors.amount]}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="move-date">{t.daftarPlanNextDue}</Label>
            <Input
              id="move-date"
              type="date"
              className="num h-11"
              value={nextDueDate}
              aria-invalid={errors.date ? true : undefined}
              onChange={(event) => changeDueDate(event.target.value)}
            />
            {errors.date && <p role="alert" className="text-sm text-margin">{t[errors.date]}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="move-count">{t.daftarPlanCount}</Label>
            <Input
              id="move-count"
              type="number"
              min={1}
              max={600}
              inputMode="numeric"
              className="num h-11"
              value={countText}
              aria-invalid={errors.count ? true : undefined}
              onChange={(event) => setCountText(event.target.value)}
            />
            {errors.count && <p role="alert" className="text-sm text-margin">{t[errors.count]}</p>}
          </div>
        </div>

        <details>
          <summary className="cursor-pointer font-display text-lg font-bold text-blue">{t.daftarMoreDetails}</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="move-prior-count">{t.daftarPriorCount}</Label>
              <Input
                id="move-prior-count"
                type="number"
                min={0}
                inputMode="numeric"
                className="num h-11"
                value={priorCountText}
                onChange={(event) => setPriorCountText(event.target.value)}
              />
              {errors.priorCount && <p role="alert" className="text-sm text-margin">{t[errors.priorCount]}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="move-prior-amount">{t.daftarPriorAmount}</Label>
              <Input
                id="move-prior-amount"
                className="num h-11"
                inputMode="decimal"
                value={priorAmountText}
                placeholder={t.placeholderAmount}
                onChange={(event) => setPriorAmountText(event.target.value)}
              />
              {errors.priorAmount && <p role="alert" className="text-sm text-margin">{t[errors.priorAmount]}</p>}
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="move-prior-date">{t.daftarPriorLastPaid}</Label>
              <Input
                id="move-prior-date"
                type="date"
                className="num h-11"
                value={priorLastPaidDate}
                onChange={(event) => setPriorLastPaidDate(event.target.value)}
              />
            </div>
          </div>
        </details>

        {due && (
          <fieldset className="space-y-2 rounded-sm border border-rule p-3">
            <legend className="px-1 text-sm font-semibold">{t.moveDueTitle}</legend>
            <p className="text-sm text-ink-2">
              <Money value={due.amount} lang={lang} /> · <bdi>{namedDate(due.dueDate, lang)}</bdi>
            </p>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="move-due" checked={choice === "none"} onChange={() => setChoice("none")} />
              {t.moveDueUnpaid}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="move-due" checked={choice === "link"} onChange={() => setChoice("link")} />
              {t.moveDueLink}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="move-due" checked={choice === "record"} onChange={() => setChoice("record")} />
              {t.moveDueRecord}
            </label>

            {choice === "link" && (
              <div className="space-y-1.5">
                <Label htmlFor="move-link">{t.moveLinkLabel}</Label>
                {linkable.length === 0 ? (
                  <p className="text-sm text-ink-2">{t.moveLinkEmpty}</p>
                ) : (
                  <NativeSelect
                    id="move-link"
                    value={linkId === null ? "" : String(linkId)}
                    onChange={(event) => setLinkId(event.target.value === "" ? null : Number(event.target.value))}
                  >
                    <option value="">{t.moveLinkChoose}</option>
                    {linkable.map((expense) => (
                      <option key={expense.id} value={expense.id} disabled={!expense.fits}>
                        {namedDate(expense.date, lang)} · {formatMoney(expense.amount, lang)} ·{" "}
                        {lang === "ar" ? expense.categoryNameAr : expense.categoryNameEn}
                        {expense.fits ? "" : ` — ${t.moveLinkTooBig}`}
                      </option>
                    ))}
                  </NativeSelect>
                )}
                <p className="text-xs text-ink-2">{t.moveLinkHint}</p>
                {errors.link && <p role="alert" className="text-sm text-margin">{t[errors.link]}</p>}
              </div>
            )}

            {choice === "record" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="move-record-amount">{t.moveRecordAmount}</Label>
                  <Input
                    id="move-record-amount"
                    className="num h-11"
                    inputMode="decimal"
                    value={recordAmountValue}
                    placeholder={t.placeholderAmount}
                    aria-invalid={errors.record ? true : undefined}
                    onChange={(event) => setRecordAmountText(event.target.value)}
                  />
                  {errors.record && <p role="alert" className="text-sm text-margin">{t[errors.record]}</p>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="move-record-date">{t.moveRecordDate}</Label>
                  <Input
                    id="move-record-date"
                    type="date"
                    max={today}
                    className="num h-11"
                    value={recordDateValue}
                    aria-invalid={errors.recordDate ? true : undefined}
                    onChange={(event) => setRecordDate(event.target.value)}
                  />
                  {errors.recordDate && <p role="alert" className="text-sm text-margin">{t[errors.recordDate]}</p>}
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <SpendingChannelPicker
                    id="move-record-channel"
                    label={t.daftarPayChannel}
                    unassignedLabel={basePreview?.defaultChannelId == null ? t.unassigned : undefined}
                    value={channelId ?? basePreview?.defaultChannelId ?? null}
                    channels={channels}
                    onChange={setChannelId}
                  />
                </div>
              </div>
            )}
          </fieldset>
        )}

        {numbersPreview ? (
          <MovePreviewPanel preview={numbersPreview} t={t} lang={lang} />
        ) : (
          <p className="text-sm text-ink-2">{t.movePreviewHint}</p>
        )}

        {previewFailed && (
          <p role="alert" className="text-sm font-medium text-margin">
            {t.movePreviewFailed}
          </p>
        )}

        <p className="text-xs text-ink-2">{t.moveOneWay}</p>

        {error && (
          <p role="alert" className="text-sm font-medium text-margin">
            {t[error]}
          </p>
        )}
        {error && apiMessage && <p className="text-xs text-ink-2">{apiMessage}</p>}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="ghost" className="h-11" onClick={() => dialog.current?.close()}>
            {t.cancel}
          </Button>
          <Button type="submit" className="h-11" disabled={!canConfirm} aria-busy={isLoading}>
            <ArrowLeftRightIcon aria-hidden />
            {isLoading ? t.moveSaving : t.moveConfirm}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
