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
import { statementTotals, type Statement, type StatementList } from "@/services/statements";
import {
  useSaveStatementMutation,
  usePayStatementMutation,
  useRemoveStatementMutation,
  useUndoStatementMutation,
  useSpendingChannelsQuery,
} from "@/store/api";

type Context = {
  lang: Lang;
  t: Dict;
  plans: InstallmentPlanDto[];
  today: string;
  data: StatementList;
};

function newRequest() {
  return crypto.randomUUID?.() ?? `statement-${Date.now()}`;
}

function AmountField({ label, value, onChange, required }: {
  label: React.ReactNode;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  return (
    <label className="block">
      {label}
      <Input className="num h-11" inputMode="decimal" placeholder="0" required={required} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function optionalAmount(text: string) {
  return !text.trim() || /^0+([.٫]0{1,2})?$/.test(text.trim()) ? 0 : egpTextToPiasters(text);
}

function amountText(amount?: number) {
  return amount ? piastersToEgpText(amount) : "";
}

function StatementEditor({ t, lang, plans, bill, close }: Context & { bill?: Statement; close: () => void }) {
  const [save, result] = useSaveStatementMutation();
  const [requestId] = useState(newRequest);
  const [amount, setAmount] = useState(amountText(bill?.amount));
  const [dueDate, setDueDate] = useState(bill?.dueDate ?? "");
  const [recorded, setRecorded] = useState(amountText(bill?.recorded));
  const [debited, setDebited] = useState(amountText(bill?.debited));
  const [fresh, setFresh] = useState(amountText(bill?.fresh));
  const [entries, setEntries] = useState<Record<number, string>>(() =>
    Object.fromEntries((bill?.matches ?? []).map((item) => [item.rowId, amountText(item.amount)])),
  );
  const rows = plans.flatMap((plan) => plan.cancelled || plan.gameya ? [] : plan.rows.flatMap((row) => {
    const own = bill?.matches.find((item) => item.rowId === row.id)?.amount ?? 0;
    const available = row.plannedAmount - row.paidAmount - (row.matchedAmount ?? 0) + own;
    return row.voided || available <= 0 ? [] : [{ row, name: plan.name, available }];
  }));
  const matches = Object.entries(entries).map(([id, value]) => ({
    rowId: Number(id),
    amount: optionalAmount(value) ?? -1,
  })).filter((match) => match.amount !== 0);
  const fields = {
    amount: egpTextToPiasters(amount) ?? 0,
    recorded: optionalAmount(recorded) ?? -1,
    debited: optionalAmount(debited) ?? -1,
    fresh: optionalAmount(fresh) ?? -1,
    matches,
  };
  const totals = statementTotals(fields);
  const valid = totals.valid && fields.recorded >= 0 && fields.debited >= 0 && fields.fresh >= 0 &&
    matches.every((match) => match.amount > 0 && rows.some(({ row, available }) => row.id === match.rowId && match.amount <= available));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!valid || !dueDate || result.isLoading) return;
    const response = await save({ ...fields, id: bill?.id, dueDate, requestId });
    if (response.data) close();
  }

  return (
    <form onSubmit={submit} className="space-y-3 border-b border-rule py-4 text-sm">
      <AmountField label={t.statementBilled} value={amount} onChange={setAmount} required />
      <label className="block">{t.statementDue}<Input className="h-11" type="date" required value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label>
      {rows.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="font-medium">{t.statementMatch}</legend>
          <p className="text-ink-2">{t.statementMatchHelp}</p>
          <div className="max-h-[40dvh] space-y-2 overflow-y-auto">
            {rows.map(({ row, name, available }) => (
              <AmountField
                key={row.id}
                label={<>{name} · <bdi>{namedDate(row.dueDate, lang)}</bdi> · <Money value={available} lang={lang} /></>}
                value={entries[row.id] ?? ""}
                onChange={(text) => setEntries({ ...entries, [row.id]: text })}
              />
            ))}
          </div>
        </fieldset>
      )}
      <AmountField label={t.statementRecorded} value={recorded} onChange={setRecorded} />
      <AmountField label={t.statementDebited} value={debited} onChange={setDebited} />
      <AmountField label={t.statementFresh} value={fresh} onChange={setFresh} />
      {valid && <p>{t.statementMatched} · <Money value={totals.matched} lang={lang} /></p>}
      {valid && totals.unknown > 0 && <p className="text-margin"><Money value={totals.unknown} lang={lang} /> · {t.statementUnknown}</p>}
      {amount && !valid && <p role="alert" className="text-margin">{t.statementExceeded}</p>}
      {result.isError && <p role="alert" className="text-margin">{t.statementFailed}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button className="h-11" variant="ghost" type="button" onClick={close}>{t.cancel}</Button>
        <Button className="h-11" type="submit" disabled={!valid || result.isLoading}>{t.save}</Button>
      </div>
    </form>
  );
}

function StatementPaymentForm({ bill, data, t, lang, today, close }: Context & { bill: Statement; close: () => void }) {
  const { data: channels } = useSpendingChannelsQuery({});
  const [pay, result] = usePayStatementMutation();
  const [requestId] = useState(newRequest);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState("");
  const [channel, setChannel] = useState<number | null>(null);
  const [link, setLink] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const eligible = data.eligible.filter((item) => item.amount === bill.amount);
  const chosen = eligible.find((item) => item.id === selected);
  const totals = statementTotals(bill);
  const validChannel = totals.debit === 0 || !channels?.spendingChannels.some((item) => !item.archived) ||
    channels.spendingChannels.some((item) => !item.archived && item.id === channel);
  const canSave = totals.unknown === 0 && channels && !result.isLoading &&
    (link ? !!chosen : egpTextToPiasters(amount) === bill.amount && date && date <= today && validChannel);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    const response = await pay({
      id: bill.id,
      amount: bill.amount,
      date: link && chosen ? chosen.date : date,
      channelId: link && chosen ? chosen.spendingChannelId : totals.debit ? channel : null,
      transactionId: link ? chosen?.id : undefined,
      requestId,
    });
    if (response.data) close();
  }

  return (
    <form className="space-y-3 border-s-2 border-blue ps-3 text-sm" onSubmit={submit}>
      <NativeSelect aria-label={t.statementPay} value={link ? "link" : "new"} onChange={(event) => setLink(event.target.value === "link")}>
        <option value="new">{t.statementPay}</option>
        <option value="link">{t.statementLink}</option>
      </NativeSelect>
      {link ? (
        <fieldset className="max-h-[40dvh] overflow-y-auto">
          <legend>{t.statementExisting}</legend>
          {!eligible.length && <p>{t.statementEmpty}</p>}
          {eligible.map((item) => (
            <label className="flex min-h-11 items-center gap-2 border-b border-rule py-2" key={item.id}>
              <input type="radio" name="transaction" checked={chosen?.id === item.id} onChange={() => setSelected(item.id)} />
              <span>
                <Money value={item.amount} lang={lang} /> · <bdi>{namedDate(item.date, lang)}</bdi> ·{" "}
                {channels?.spendingChannels.find((entry) => entry.id === item.spendingChannelId)?.kindName ?? t.unassigned}
                <bdi className="block">{item.merchantNorm} {item.note}</bdi>
              </span>
            </label>
          ))}
        </fieldset>
      ) : (
        <>
          <AmountField label={t.daftarPayAmount} value={amount} onChange={setAmount} required />
          {amount && egpTextToPiasters(amount) !== bill.amount && <p role="alert">{t.statementPay} · <Money value={bill.amount} lang={lang} /></p>}
          <label className="block">{t.daftarPayDate}<Input type="date" required value={date} max={today} onChange={(e) => setDate(e.target.value)} /></label>
          {totals.debit > 0 && (
            <SpendingChannelPicker
              id={`statement-channel-${bill.id}`}
              label={t.daftarPayChannel}
              unassignedLabel={channels?.spendingChannels.some((entry) => !entry.archived) ? t.daftarPayChannel : t.unassigned}
              value={channel}
              channels={channels?.spendingChannels ?? []}
              onChange={setChannel}
            />
          )}
          <p>{t.statementCash} · <Money value={totals.debit} lang={lang} /></p>
          <p>{t.statementOut} · <Money value={totals.spending} lang={lang} /></p>
        </>
      )}
      {result.isError && <p role="alert" className="text-margin">{t.statementFailed}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button className="h-11" variant="ghost" type="button" onClick={close}>{t.cancel}</Button>
        <Button className="h-11" type="submit" disabled={!canSave}>{link ? t.statementLink : t.statementPay}</Button>
      </div>
    </form>
  );
}

function StatementCard({ bill, context }: { bill: Statement; context: Context }) {
  const { t, lang, plans } = context;
  const [mode, setMode] = useState<"edit" | "pay" | "undo" | "remove" | null>(null);
  const [undoKey, setUndoKey] = useState<string | null>(null);
  const [remove, removing] = useRemoveStatementMutation();
  const [undo, undoing] = useUndoStatementMutation();
  const close = () => setMode(null);
  const totals = statementTotals(bill);

  return (
    <article className="space-y-2 border-b border-rule py-4 text-sm">
      <h3 className="text-lg">
        <Money value={bill.amount} lang={lang} /> · {t.statementDue} <bdi>{namedDate(bill.dueDate, lang)}</bdi>
      </h3>
      {bill.matches.map((match) => {
        const plan = plans.find((item) => item.rows.some((row) => row.id === match.rowId));
        const row = plan?.rows.find((item) => item.id === match.rowId);
        return (
          <p key={match.rowId}>
            {t.statementMatched} · {plan?.name} · <Money value={match.amount} lang={lang} />
            {row && <> · <bdi>{namedDate(row.dueDate, lang)}</bdi></>}
          </p>
        );
      })}
      <p>{t.statementRecorded} · <Money value={bill.recorded} lang={lang} /></p>
      {bill.debited > 0 && <p>{t.statementDebited} · <Money value={bill.debited} lang={lang} /></p>}
      <p>{t.statementFresh} · <Money value={bill.fresh} lang={lang} /></p>
      {totals.unknown > 0 && <p role="status" className="text-margin"><Money value={totals.unknown} lang={lang} /> · {t.statementUnknown}</p>}
      {bill.payment && (
        <>
          <p className="text-green">{t.statementPaid} · <bdi>{namedDate(bill.payment.date, lang)}</bdi>{bill.payment.linked && <> · {t.statementLink}</>}</p>
          <p>{t.statementUndoFirst}</p>
        </>
      )}
      {mode === "edit" && !bill.payment ? (
        <StatementEditor {...context} bill={bill} close={close} />
      ) : mode === "pay" && !bill.payment ? (
        <StatementPaymentForm {...context} bill={bill} close={close} />
      ) : mode === "remove" || mode === "undo" ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" className="h-11" onClick={close}>{t.cancel}</Button>
          <Button
            className="h-11"
            disabled={undoing.isLoading || removing.isLoading || (mode === "undo" ? undoKey !== bill.payment?.requestId : !!bill.payment)}
            onClick={async () => {
              if (mode === "undo" && undoKey && undoKey === bill.payment?.requestId) {
                if ((await undo({ id: bill.id, requestId: undoKey })).data) close();
                return;
              }
              if (mode !== "remove" || bill.payment) return;
              const response = await remove(bill.id);
              if (response.data) close();
            }}
          >
            {mode === "remove" ? t.statementDelete : t.statementUndo} · {t.confirm}
          </Button>
          {(undoing.isError || removing.isError) && <p role="alert" className="text-margin">{t.statementFailed}</p>}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {bill.payment ? (
            <Button className="h-11" variant="outline" onClick={() => { setUndoKey(bill.payment?.requestId ?? null); setMode("undo"); }}>{t.statementUndo}</Button>
          ) : (
            <>
              {totals.unknown === 0 && <Button className="h-11" onClick={() => setMode("pay")}>{t.statementPay}</Button>}
              <Button className="h-11" variant="outline" onClick={() => setMode("edit")}>{t.statementEdit}</Button>
              <Button className="h-11" variant="ghost" onClick={() => setMode("remove")}>{t.statementDelete}</Button>
            </>
          )}
        </div>
      )}
    </article>
  );
}

export function StatementSection(context: Context) {
  const [adding, setAdding] = useState(false);
  const { data, t } = context;
  return (
    <section id="statements" aria-labelledby="statement-title" className="mt-6 scroll-mt-16">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule">
        <h2 className="font-hand text-xl" id="statement-title">{t.statementTitle}</h2>
        <button className="min-h-11 font-hand text-lg text-blue" onClick={() => setAdding(!adding)}>{t.statementNew}</button>
      </div>
      {adding && <StatementEditor {...context} close={() => setAdding(false)} />}
      {data.statements.map((bill) => <StatementCard key={bill.id} bill={bill} context={context} />)}
    </section>
  );
}
