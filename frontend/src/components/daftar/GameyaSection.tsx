"use client";

import { useState } from "react";
import { Money } from "@/components/Money";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import type { Dict, Lang } from "@/lib/i18n";
import { namedDate } from "@/lib/installments";
import type { InstallmentPlanDto } from "@/services/installments";
import {
  useCreateGameyaMutation,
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

function GameyaCard({ plan, t, lang, onPay }: PlanProps & { onPay: (rowId: number) => void }) {
  const gameya = plan.gameya;
  if (!gameya) return null;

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
      </div>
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
