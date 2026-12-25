"use client";

import { useState } from "react";
import { Money } from "@/components/Money";
import { SpendingChannelPicker } from "@/components/SpendingChannelPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import type { Dict, Lang } from "@/lib/i18n";
import { namedDate } from "@/lib/installments";
import { cn } from "@/lib/utils";
import type { InstallmentPlanDto } from "@/services/installments";
import {
  useCreateGameyaMutation,
  useRecordGameyaPayoutMutation,
  useCompleteGameyaPayoutMutation,
  useSpendingChannelsQuery,
} from "@/store/api";

type Copy = { t: Dict; lang: Lang };
type PlanProps = Copy & { plan: InstallmentPlanDto; today: string };

function requestId() {
  return crypto.randomUUID?.() ?? `gameya-${Date.now()}`;
}

function NewGameya({ t, today, close }: { t: Dict; today: string; close: (id?: number) => void }) {
  const [create, result] = useCreateGameyaMutation();
  const [key] = useState(requestId);
  const [amount, setAmount] = useState("");
  const [expected, setExpected] = useState("");
  const regular = egpTextToPiasters(amount);
  const gross = egpTextToPiasters(expected);
  const valid = regular && (!expected || gross);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!regular || !valid || result.isLoading) return;
    const fields = new FormData(event.currentTarget);
    const turnDate = String(fields.get("turnDate"));
    const response = await create({
      name: String(fields.get("name")).trim(),
      regularAmount: piastersToEgpText(regular),
      frequency: fields.get("frequency") === "weekly" ? "weekly" : "monthly",
      nextDueDate: String(fields.get("nextDueDate")),
      remainingCount: Number(fields.get("count")),
      expectedGross: gross ? piastersToEgpText(gross) : undefined,
      turnDate: turnDate || undefined,
      requestId: key,
    });
    if (response.data) close(response.data.plan.id);
  }

  return (
    <form className="grid gap-3 py-4 text-sm sm:grid-cols-2" onSubmit={save}>
      <label>{t.gameyaName}<Input name="name" required maxLength={60} /></label>
      <label>{t.gameyaAmount}<Input inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <label>{t.gameyaFrequency}
        <NativeSelect name="frequency">
          <option value="monthly">{t.gameyaMonthly}</option>
          <option value="weekly">{t.gameyaWeekly}</option>
        </NativeSelect>
      </label>
      <label>{t.gameyaNext}<Input type="date" name="nextDueDate" defaultValue={today} required /></label>
      <label>{t.gameyaCount}<Input type="number" inputMode="numeric" name="count" min={1} max={600} required /></label>
      <details className="sm:col-span-2">
        <summary className="min-h-11 cursor-pointer font-medium">{t.daftarMoreDetails}</summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <label>{t.gameyaExpected}<Input inputMode="decimal" value={expected} onChange={(e) => setExpected(e.target.value)} /></label>
          <label>{t.gameyaTurn}<Input type="date" name="turnDate" /></label>
        </div>
      </details>
      {result.isError && <p role="alert" className="text-margin">{t.gameyaError}</p>}
      <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
        <Button type="button" variant="ghost" className="h-11" onClick={() => close()}>{t.cancel}</Button>
        <Button type="submit" className="h-11" disabled={!valid || result.isLoading}>{t.save}</Button>
      </div>
    </form>
  );
}

function PayoutForm({ plan, today, t, lang, close }: PlanProps & { close: () => void }) {
  const { data, isError } = useSpendingChannelsQuery({});
  const [record, result] = useRecordGameyaPayoutMutation();
  const [key] = useState(requestId);
  const [amount, setAmount] = useState("");
  const [channel, setChannel] = useState<number | null>(null);
  const [rowId, setRowId] = useState<number | null>(null);
  const rows = plan.rows.filter((row) => !row.voided && row.status !== "settled" &&
    !plan.gameya?.payouts.some((payout) => payout.withheldRowId === row.id));
  const chosen = rows.find((row) => row.id === rowId);
  const cash = egpTextToPiasters(amount);
  const deduction = chosen ? chosen.plannedAmount - chosen.paidAmount : null;
  const valid = cash && (!chosen || (deduction && deduction > 0));

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || !cash || result.isLoading) return;
    const response = await record({
      id: plan.id,
      date: String(new FormData(event.currentTarget).get("date")),
      amount: piastersToEgpText(cash),
      spendingChannelId: channel ?? undefined,
      withheldRowId: chosen?.id,
      withheldAmount: deduction ? piastersToEgpText(deduction) : undefined,
      requestId: key,
    });
    if (response.data) close();
  }

  return (
    <form onSubmit={save} className="space-y-3 border-s-2 border-green ps-3 text-sm">
      <p>{t.gameyaHint}</p>
      <label className="block">{t.gameyaCash}<Input required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <label className="block">{t.debtReceiptDate}<Input required type="date" name="date" max={today} defaultValue={today} /></label>
      <SpendingChannelPicker
        id={`payout-channel-${plan.id}`}
        label={t.debtReceiptChannel}
        value={channel}
        unassignedLabel={t.unassigned}
        channels={data?.spendingChannels ?? []}
        onChange={setChannel}
      />
      {rows.length > 0 && (
        <label className="block">{t.gameyaWithheld}
          <NativeSelect value={chosen?.id ?? ""} onChange={(event) => {
            const next = rows.find((row) => row.id === Number(event.target.value));
            setRowId(next?.id ?? null);
          }}>
            <option value="">{t.gameyaSeparate}</option>
            {rows.map((row) => (
              <option key={row.id} value={row.id}>{row.sequence} · {namedDate(row.dueDate, lang)}</option>
            ))}
          </NativeSelect>
        </label>
      )}
      {chosen && (
        <label className="block">{t.gameyaWithheld}
 · <Money value={deduction ?? 0} lang={lang} />
        </label>
      )}
      {valid && <p>{t.gameyaGross} <Money value={(cash ?? 0) + (deduction ?? 0)} lang={lang} /></p>}
      {(result.isError || isError) && <p role="alert" className="text-margin">{t.gameyaError}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" className="h-11" variant="ghost" onClick={close}>{t.cancel}</Button>
        <Button type="submit" className="h-11" disabled={!valid || !data || result.isLoading}>{t.gameyaPayout}</Button>
      </div>
    </form>
  );
}

function GameyaCard({ plan, today, t, lang, onPay, expanded, onExpand, highlighted, onDraftChange }: PlanProps & {
  onPay: (rowId: number) => void;
  expanded: boolean;
  onExpand: () => void;
  highlighted: boolean;
  onDraftChange: (open: boolean) => void;
}) {
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [expected, setExpected] = useState("");
  const [complete, result] = useCompleteGameyaPayoutMutation();
  const gameya = plan.gameya;
  if (!gameya) return null;
  const corrected = egpTextToPiasters(expected);
  const canComplete = gameya.grossReceived > 0 && !gameya.received;
  const short = gameya.expectedGross !== null && gameya.expectedGross > gameya.grossReceived;

  return (
    <article id={`gameya-${plan.id}`} className={cn("space-y-3 border-b border-rule py-5 motion-safe:transition-shadow", expanded && "max-h-[55vh] overflow-y-auto overscroll-contain", highlighted && "ring-2 ring-green ring-offset-4 ring-offset-paper")}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-hand text-2xl">{plan.name}</h3>
        <span>{gameya.frequency === "weekly" ? t.gameyaWeekly : t.gameyaMonthly}</span>
        {gameya.received && !plan.nextDue && <span className="stamp">{t.gameyaFinished}</span>}
      </div>
      <p>{t.gameyaLeft} · {plan.remainingCount} / {plan.totalCount} · <Money value={plan.remainingAmount} lang={lang} /></p>
      {plan.nextDue && (
        <p className="text-sm">
          {t.gameyaNext} · <Money value={plan.nextDue.amount} lang={lang} /> · <bdi>{namedDate(plan.nextDue.dueDate, lang)}</bdi>
          {plan.overdue && <> · <span className="stamp">{t.daftarOverdue}</span></>}
        </p>
      )}
      <p className="text-sm font-medium text-green">{t.gameyaGross} · <Money value={gameya.grossReceived} lang={lang} /></p>
      {gameya.turnDate && today >= gameya.turnDate && !gameya.received && (
        <p className="border-s-2 border-green ps-3 text-sm font-medium text-green">{t.gameyaTurnArrived}</p>
      )}
      <details open={expanded}>
      <summary className="min-h-11 cursor-pointer text-sm font-medium text-blue" onClick={(event) => { event.preventDefault(); onExpand(); }}>
        {t.daftarMoreDetails}
      </summary>
      {plan.nextDue && <Button className="h-11" onClick={() => onPay(plan.nextDue!.rowId)}>{t.gameyaPay}</Button>}
      <div className="space-y-1 border-t border-dashed border-rule pt-3 text-sm">
        <p>{t.gameyaExpectedLabel} · {gameya.expectedGross === null ? t.gameyaUnknown : <Money value={gameya.expectedGross} lang={lang} />}</p>
        {gameya.turnDate && <p>{t.gameyaTurnLabel} · <bdi>{namedDate(gameya.turnDate, lang)}</bdi></p>}
        {gameya.payouts.map((payout) => (
          <p key={payout.id}>
            <bdi>{namedDate(payout.date, lang)}</bdi> · {t.gameyaCash} <Money value={payout.amount} lang={lang} />
            {payout.withheldAmount > 0 && <> · {t.gameyaWithheld} <Money value={payout.withheldAmount} lang={lang} /></>}
          </p>
        ))}
      </div>
      {gameya.received && <span className="stamp inline-block">{t.gameyaReceived}</span>}
      {payoutOpen && !gameya.received ? (
        <PayoutForm plan={plan} today={today} lang={lang} t={t} close={() => { setPayoutOpen(false); onDraftChange(false); }} />
      ) : (
        <div className="flex flex-wrap gap-2">
          {!gameya.received && !correcting && (
            <Button variant="outline" className="h-11" onClick={() => { setPayoutOpen(true); onDraftChange(true); }}>{t.gameyaPayout}</Button>
          )}
          {!correcting && canComplete && (short || gameya.expectedGross === null) && (
            <Button
              variant="ghost"
              className="h-11"
              disabled={result.isLoading}
              onClick={() => complete({ id: plan.id, action: short ? "accept" : "complete" })}
            >
              {short ? t.gameyaShort : t.gameyaComplete}
            </Button>
          )}
          <Button variant="ghost" className="h-11" onClick={() => {
            if (correcting && !window.confirm(t.daftarDiscardDraft)) return;
            setExpected("");
            setCorrecting(!correcting);
            onDraftChange(!correcting);
          }}>{t.gameyaCorrect}</Button>
          {correcting && (
            <form className="w-full space-y-2" onSubmit={async (event) => {
              event.preventDefault();
              if (!corrected || corrected < gameya.grossReceived || result.isLoading) return;
              const response = await complete({ id: plan.id, action: "correct", expectedGross: piastersToEgpText(corrected) });
              if (response.data) { setCorrecting(false); onDraftChange(false); }
            }}>
              <label>{t.gameyaExpectedLabel}<Input inputMode="decimal" value={expected} onChange={(event) => setExpected(event.target.value)} required /></label>
              <Button type="submit" className="h-11" disabled={!corrected || corrected < gameya.grossReceived || result.isLoading}>{t.save}</Button>
            </form>
          )}
          {result.isError && <p role="alert" className="text-margin">{t.gameyaError}</p>}
        </div>
      )}
      </details>
    </article>
  );
}

export function GameyaSection({ plans, today, t, lang, onPay, highlightedId, onCreated, expandedId, onExpandedChange, onDraftChange, draftOpen }: Copy & {
  draftOpen: boolean;
  plans: InstallmentPlanDto[];
  today: string;
  onPay: (planId: number, rowId: number) => void;
  highlightedId: number | null;
  onCreated: (id?: number) => void;
  expandedId: number | null;
  onExpandedChange: (id: number | null) => void;
  onDraftChange: (open: boolean) => void;
}) {
  const [adding, setAdding] = useState(false);
  const active = plans.filter((plan) => !(plan.completed || (plan.gameya?.received && !plan.nextDue)));
  const history = plans.filter((plan) => plan.completed || (plan.gameya?.received && !plan.nextDue));
  const setAddingForm = (open: boolean) => {
    if (draftOpen && !window.confirm(t.daftarDiscardDraft)) return;
    setAdding(open);
    onDraftChange(open);
  };
  return (
    <section className="mt-6" aria-labelledby="gameya-title">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule">
        <h2 className="sr-only" id="gameya-title">{t.gameyaTitle}</h2>
        <button className="ms-auto min-h-11 font-hand text-lg text-blue" onClick={() => setAddingForm(!adding)}>{t.gameyaNew}</button>
      </div>
      {adding && <NewGameya t={t} today={today} close={(id) => { setAdding(false); onDraftChange(false); onCreated(id); }} />}
      {!adding && active.map((plan) => (
        <GameyaCard
          key={`${plan.id}-${expandedId === plan.id}`}
          plan={plan}
          today={today}
          t={t}
          lang={lang}
          expanded={expandedId === plan.id}
          highlighted={highlightedId === plan.id}
          onDraftChange={onDraftChange}
          onExpand={() => onExpandedChange(expandedId === plan.id ? null : plan.id)}
          onPay={(rowId) => onPay(plan.id, rowId)}
        />
      ))}
      {!adding && history.length > 0 && <details className="mt-4">
        <summary className="min-h-11 cursor-pointer border-b border-rule pb-1 font-hand text-xl text-ink-2">{t.daftarHistory} · {history.length}</summary>
        {history.map((plan) => <GameyaCard key={`${plan.id}-${expandedId === plan.id}`} plan={plan} today={today} t={t} lang={lang}
          onPay={(rowId) => onPay(plan.id, rowId)} expanded={expandedId === plan.id}
          onExpand={() => onExpandedChange(expandedId === plan.id ? null : plan.id)} highlighted={highlightedId === plan.id}
          onDraftChange={onDraftChange} />)}
      </details>}
    </section>
  );
}
