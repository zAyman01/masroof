import { useState } from "react";
import { toast } from "sonner";
import { LoadCard, LoadErrorCard } from "@/components/LoadCard";
import { NumInput } from "@/components/NumInput";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { ChannelOverview } from "@/lib/channels";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { useCycleIncomeQuery, useUpdateIncomeMutation, type CycleIncome, type IncomeChange } from "@/store/income";
import { formatMoney } from "@masroof/domain/money";
import { incomeChange, incomeDraft, previewPayday, type IncomeDraft } from "./income-edit";

type PanelProps = { t: Dict; lang: Lang; overview: ChannelOverview };
type IncomeProps = PanelProps & { income: CycleIncome };

export function MonthlyIncomePanel(props: PanelProps) {
  const { t } = props;
  const { data: income, isError, isFetching, refetch } = useCycleIncomeQuery();
  if (isError && !isFetching) {
    return <LoadErrorCard message={t.loadFailed} retryLabel={t.retry} onRetry={() => void refetch()} />;
  }
  if (!income) return <LoadCard label={t.loadingChannels} />;
  return <IncomeEditor {...props} income={income} />;
}

function IncomeOverview({ t, lang, overview, income }: IncomeProps) {
  const channelName = (id: number | null) => overview.channels.find((row) => row.channelId === id)?.kindName ?? t.unassigned;
  const next = {
    date: localDigits(income.nextPayday, lang),
    amount: formatMoney(income.pending?.salary ?? income.salary, lang),
    channel: channelName(income.pending?.channelId ?? income.channelId),
  };
  return (
    <div className="space-y-2">
      <h2 id="income-title" className="font-display text-2xl font-bold">{t.incomePanel}</h2>
      <p className="text-sm text-ink-2">{t.incomeReceivingChannelHint}</p>
      <dl className="grid gap-4 sm:grid-cols-3">
        <div>
          <dt className="text-sm text-ink-2">{t.incomePosted}</dt>
          <dd className="num text-lg font-bold">{formatMoney(income.postedSalary, lang)}</dd>
        </div>
        <div>
          <dt className="text-sm text-ink-2">{t.incomeReceivingChannel}</dt>
          <dd className="break-words text-lg font-semibold"><bdi>{channelName(income.channelId)}</bdi></dd>
        </div>
        <div>
          <dt className="text-sm text-ink-2">{t.payDay}</dt>
          <dd className="num text-lg font-semibold">{localDigits(income.payDay, lang)}</dd>
        </div>
      </dl>
      <p className="break-words text-sm font-semibold text-green">{fill(t.incomeScheduled, next)}</p>
      {income.delayed && <p className="text-sm font-medium text-destructive">{t.incomeDelayed}</p>}
      {income.allocationConflict && <p role="alert" className="text-sm text-destructive">{t.incomeConflict}</p>}
    </div>
  );
}

function shortfallMessage(details: unknown, t: Dict, lang: Lang): string {
  if (!details || typeof details !== "object" || !("channel" in details) || !("shortfall" in details)) return t.incomeConflict;
  if (typeof details.channel !== "string" || typeof details.shortfall !== "number" || !Number.isSafeInteger(details.shortfall)) {
    return t.incomeConflict;
  }
  return fill(t.incomeShortfall, { channel: details.channel, amount: formatMoney(details.shortfall, lang) });
}

type SaveError = ReturnType<typeof useUpdateIncomeMutation>[1]["error"];

function hasConflict(error: SaveError) {
  return error && "status" in error && error.status === 409;
}

function IncomeErrors({ t, lang, income, overview, error }: IncomeProps & { error: SaveError }) {
  const conflict = hasConflict(error);
  return (
    <>
      {error && <p role="alert" className="text-sm text-destructive">{conflict && "data" in error ? shortfallMessage(error.data, t, lang) : t.saveFailed}</p>}
      {overview.incomeReceivingChannelId !== null && (income.allocationConflict || conflict) && (
        <a className="inline-flex min-h-11 items-center underline" href="#income-split" onClick={() => {
          const panel = document.getElementById("income-split");
          if (panel instanceof HTMLDetailsElement) panel.open = true;
        }}>{t.incomeAdjustSplit}</a>
      )}
    </>
  );
}

type ActionProps = {
  t: Dict;
  lang: Lang;
  income: CycleIncome;
  draft: IncomeDraft | null;
  edit: (effective: IncomeDraft["effective"]) => void;
  submit: (change: IncomeChange) => Promise<void>;
};

function IncomeActions({ t, lang, income, draft, edit, submit }: ActionProps) {
  return (
    <>
      {income.outstanding?.map(({ start, amount }) => (
        <div key={start} className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-rule py-2">
          <span>{fill(t.incomeOutstanding, { date: localDigits(start, lang), amount: formatMoney(amount, lang) })}</span>
          <Button type="button" variant="outline" className="h-11" disabled={!!draft}
            aria-label={fill(t.incomePastConfirm, { date: localDigits(start, lang) })}
            onClick={() => void submit({ effective: "current", delayed: false, cycleStart: start })}>
            {t.incomeConfirm}
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-11" aria-pressed={draft?.effective === "current"} onClick={() => edit("current")}>
          {income.delayed ? t.incomeConfirm : t.incomeThisCycle}
        </Button>
        <Button type="button" variant="outline" className="h-11" aria-pressed={draft?.effective === "next"} onClick={() => edit("next")}>
          {t.incomeScheduleEdit}
        </Button>
        {!income.delayed && !draft && income.postedSalary > 0 && (
          <Button type="button" variant="ghost" className="h-11" onClick={() => void submit({ effective: "current", delayed: true })}>
            {t.incomeDelay}
          </Button>
        )}
      </div>
    </>
  );
}

function IncomeEditor(props: IncomeProps) {
  const { t, lang, income } = props;
  const [draft, setDraft] = useState<IncomeDraft | null>(null);
  const [save, { isLoading: busy, error, reset }] = useUpdateIncomeMutation();
  const conflict = hasConflict(error);

  function edit(effective: IncomeDraft["effective"]) {
    if (draft?.effective === effective) return;
    reset();
    const next = incomeDraft(income, effective);
    if (conflict && draft?.effective === "current" && effective === "next") {
      setDraft({ ...next, amount: draft.amount, channelId: draft.channelId });
    } else {
      setDraft(next);
    }
  }

  async function submit(change: IncomeChange) {
    if (busy) return;
    const response = await save(change);
    if (response.error) return;
    setDraft(null);
    toast.success(t.incomeSaved);
  }

  return (
    <section aria-labelledby="income-title" className="sheet ruled pad-margin space-y-4 py-5 pe-5">
      <IncomeOverview {...props} />
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <IncomeActions t={t} lang={lang} income={income} draft={draft} edit={edit} submit={submit} />
        {draft && (
          <IncomeForm {...props} draft={draft} onEdit={setDraft} onSave={submit} onCancel={() => { reset(); setDraft(null); }} />
        )}
      </fieldset>
      <IncomeErrors {...props} error={error} />
    </section>
  );
}

type FormProps = IncomeProps & {
  draft: IncomeDraft;
  onEdit: (draft: IncomeDraft) => void;
  onSave: (change: IncomeChange) => Promise<void>;
  onCancel: () => void;
};

function IncomeForm(props: FormProps) {
  const { t, lang, overview, income, draft, onSave, onCancel } = props;
  const next = draft.effective === "next";
  const payday = previewPayday(overview.today, draft, income);
  const change = incomeChange(income, draft);
  const changed = change !== null && ("salary" in change || "channelId" in change || "payDay" in change);
  const currentLabel = income.delayed ? t.incomeConfirm : t.incomeSaveCurrent;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (change && changed && payday) void onSave(change);
  }

  return (
    <form onSubmit={submit} className="space-y-4 border-t border-dashed border-rule pt-4">
      <p aria-live="polite" className="text-sm font-semibold">
        {next && payday && fill(t.incomeNextHint, { date: localDigits(payday, lang) })}
        {!next && t.incomeCurrentHint}
      </p>
      <IncomeFields {...props} payday={payday} amountValid={!!change} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-11" disabled={!changed || !payday}>{next ? t.incomeSaveNext : currentLabel}</Button>
        <Button type="button" variant="ghost" className="h-11" onClick={onCancel}>{t.cancel}</Button>
      </div>
    </form>
  );
}

type FieldProps = Pick<FormProps, "t" | "lang" | "overview" | "income" | "draft" | "onEdit"> & {
  payday: string | null;
  amountValid: boolean;
};

function IncomeFields({ t, lang, draft, overview, income, onEdit, payday, amountValid }: FieldProps) {
  const next = draft.effective === "next";
  const channels = overview.channels.filter((channel) => !channel.archived);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor="income-amount">{next ? t.salary : t.incomeSettlement}</Label>
        <NumInput id="income-amount" lang={lang} className="num h-11" inputMode="decimal" value={draft.amount}
          onChange={(amount) => onEdit({ ...draft, amount })} aria-invalid={!amountValid} aria-describedby="income-amount-hint" />
        <p id="income-amount-hint" className="text-xs text-ink-2">{!amountValid ? t.errSalary : next && t.incomeEstimateHint}</p>
      </div>
      {next && <PaydayField t={t} lang={lang} draft={draft} onEdit={onEdit} payday={payday} />}
      {channels.length > 0 && (
        <div className="space-y-2">
          <Label htmlFor="income-source">{t.incomeReceivingChannel}</Label>
          <NativeSelect id="income-source" className="h-11" value={draft.channelId ?? ""}
            onChange={(event) => onEdit({ ...draft, channelId: Number(event.target.value) })}>
            {draft.channelId === null && <option value="" disabled>{t.unassigned}</option>}
            {channels.map((channel) => <option key={channel.channelId} value={channel.channelId}>{channel.kindName}</option>)}
          </NativeSelect>
          {!next && draft.channelId !== income.channelId && <p className="text-xs text-ink-2">{t.incomeMoveHint}</p>}
        </div>
      )}
    </div>
  );
}

function PaydayField({ t, lang, draft, payday, onEdit }: Pick<FieldProps, "t" | "lang" | "draft" | "payday" | "onEdit">) {
  return (
    <div className="space-y-2">
      <Label htmlFor="income-day">{t.payDay}</Label>
      <NumInput
        id="income-day"
        lang={lang}
        className="num h-11"
        inputMode="numeric"
        value={draft.payDay}
        onChange={(payDay) => onEdit({ ...draft, payDay })}
        aria-invalid={!payday}
        aria-describedby="income-day-hint"
      />
      <p id="income-day-hint" className="text-xs text-ink-2">{payday ? t.payDayHint : t.errPayDay}</p>
    </div>
  );
}
