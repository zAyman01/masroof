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

function NewGameya({ t, today, close }: { t: Dict; today: string; close: () => void }) {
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
    if (response.data) close();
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
      <label>{t.gameyaExpected}<Input inputMode="decimal" value={expected} onChange={(e) => setExpected(e.target.value)} /></label>
      <label>{t.gameyaTurn}<Input type="date" name="turnDate" /></label>
      {result.isError && <p role="alert" className="text-margin">{t.gameyaError}</p>}
      <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
        <Button type="button" variant="ghost" className="h-11" onClick={close}>{t.cancel}</Button>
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

function GameyaCard({ plan, today, t, lang, onPay }: PlanProps & { onPay: (rowId: number) => void }) {
  const [open, setOpen] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [expected, setExpected] = useState("");
  const [complete, result] = useCompleteGameyaPayoutMutation();
  const gameya = plan.gameya;
  if (!gameya) return null;
  const corrected = egpTextToPiasters(expected);
  const canComplete = gameya.grossReceived > 0 && !gameya.received;
  const short = gameya.expectedGross !== null && gameya.expectedGross > gameya.grossReceived;

  return (
    <article className="space-y-3 border-b border-rule py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-hand text-2xl">{plan.name}</h3>
        <span>{gameya.frequency === "weekly" ? t.gameyaWeekly : t.gameyaMonthly}</span>
        {gameya.received && !plan.nextDue && <span className="stamp">{t.gameyaFinished}</span>}
      </div>
      <p>{t.gameyaLeft} · {plan.remainingCount} / {plan.totalCount} · <Money value={plan.remainingAmount} lang={lang} /></p>
      {plan.nextDue && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p>
            <Money value={plan.nextDue.amount} lang={lang} /> · <bdi>{namedDate(plan.nextDue.dueDate, lang)}</bdi>{" "}
            {plan.overdue && <span className="stamp">{t.daftarOverdue}</span>}
          </p>
          <Button className="h-11" onClick={() => onPay(plan.nextDue!.rowId)}>{t.gameyaPay}</Button>
        </div>
      )}
      <div className="space-y-1 border-t border-dashed border-rule pt-3 text-sm">
        <p>{t.gameyaExpectedLabel} · {gameya.expectedGross === null ? t.gameyaUnknown : <Money value={gameya.expectedGross} lang={lang} />}</p>
        {gameya.turnDate && <p>{t.gameyaTurnLabel} · <bdi>{namedDate(gameya.turnDate, lang)}</bdi></p>}
        <p className="font-medium text-green">{t.gameyaGross} · <Money value={gameya.grossReceived} lang={lang} /></p>
        {gameya.payouts.map((payout) => (
          <p key={payout.id}>
            <bdi>{namedDate(payout.date, lang)}</bdi> · {t.gameyaCash} <Money value={payout.amount} lang={lang} />
            {payout.withheldAmount > 0 && <> · {t.gameyaWithheld} <Money value={payout.withheldAmount} lang={lang} /></>}
          </p>
        ))}
      </div>
      {gameya.received && <span className="stamp inline-block">{t.gameyaReceived}</span>}
      {open && !gameya.received ? (
        <PayoutForm plan={plan} today={today} lang={lang} t={t} close={() => setOpen(false)} />
      ) : (
        <div className="flex flex-wrap gap-2">
          {!gameya.received && (
            <Button variant="outline" className="h-11" onClick={() => setOpen(true)}>{t.gameyaPayout}</Button>
          )}
          {canComplete && (short || gameya.expectedGross === null) && (
            <Button
              variant="ghost"
              className="h-11"
              disabled={result.isLoading}
              onClick={() => complete({ id: plan.id, action: short ? "accept" : "complete" })}
            >
              {short ? t.gameyaShort : t.gameyaComplete}
            </Button>
          )}
          <Button variant="ghost" className="h-11" onClick={() => setCorrecting(!correcting)}>{t.gameyaCorrect}</Button>
          {correcting && (
            <form className="w-full space-y-2" onSubmit={async (event) => {
              event.preventDefault();
              if (!corrected || corrected < gameya.grossReceived || result.isLoading) return;
              const response = await complete({ id: plan.id, action: "correct", expectedGross: piastersToEgpText(corrected) });
              if (response.data) setCorrecting(false);
            }}>
              <label>{t.gameyaExpectedLabel}<Input inputMode="decimal" value={expected} onChange={(event) => setExpected(event.target.value)} required /></label>
              <Button type="submit" className="h-11" disabled={!corrected || corrected < gameya.grossReceived || result.isLoading}>{t.save}</Button>
            </form>
          )}
          {result.isError && <p role="alert" className="text-margin">{t.gameyaError}</p>}
        </div>
      )}
    </article>
  );
}

export function GameyaSection({ plans, today, t, lang, onPay }: Copy & {
  plans: InstallmentPlanDto[];
  today: string;
  onPay: (planId: number, rowId: number) => void;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <section className="mt-6" aria-labelledby="gameya-title">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule">
        <h2 className="font-hand text-xl" id="gameya-title">{t.gameyaTitle}</h2>
        <button className="min-h-11 font-hand text-lg text-blue" onClick={() => setAdding(!adding)}>{t.gameyaNew}</button>
      </div>
      <p className="mt-2 text-sm text-ink-2">{t.gameyaIntro}</p>
      {adding && <NewGameya t={t} today={today} close={() => setAdding(false)} />}
      {plans.map((plan) => (
        <GameyaCard key={plan.id} plan={plan} today={today} t={t} lang={lang} onPay={(rowId) => onPay(plan.id, rowId)} />
      ))}
    </section>
  );
}
