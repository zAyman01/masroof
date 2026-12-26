"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { FieldError } from "@/components/FieldError";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { SpendingChannelOption } from "@/components/SpendingChannelPicker";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import type { Dict, DictKey } from "@/lib/i18n";
import { useCreateGoalMutation } from "@/store/api";

type Fields = { name: string; target: string; saved: string; deadline: string; monthly: string; savingsChannel: string };
type Errors = Partial<Record<keyof Fields, DictKey>>;

/** Blank or a zero amount ("0", "٠", "0.00"), which egpTextToPiasters rejects as not positive. */
const isZero = (s: string) => /^[0٠]*([.٫][0٠]*)?$/.test(s.trim());

const EMPTY: Fields = { name: "", target: "", saved: "", deadline: "", monthly: "", savingsChannel: "" };

/** Normalized EGP text ("1250.5") for the API, or 0. Call only after validate() passed. */
const egpOut = (s: string): string | number => (isZero(s) ? 0 : piastersToEgpText(egpTextToPiasters(s) ?? 0));

/** The day after `date` (YYYY-MM-DD): the earliest deadline the API accepts. */
function nextDay(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/** Client-side checks mirroring /api/goals, so errors show inline before a round trip. */
function validate(f: Fields, today: string, channelCount: number): Errors {
  const e: Errors = {};
  if (!f.name.trim()) e.name = "goalErrName";
  const target = egpTextToPiasters(f.target);
  if (target === null) e.target = "goalErrTarget";
  if (!isZero(f.saved)) {
    const saved = egpTextToPiasters(f.saved);
    if (saved === null || (target !== null && saved > target)) e.saved = "goalErrSaved";
  }
  if (!f.deadline || f.deadline <= today) e.deadline = "goalErrDeadline";
  if (!isZero(f.monthly) && egpTextToPiasters(f.monthly) === null) e.monthly = "errAmount";
  // One channel is picked for the user; several means the user must choose where this goal saves.
  if (channelCount > 1 && !f.savingsChannel) e.savingsChannel = "goalChooseChannel";
  return e;
}

/** Create-goal form. POSTs EGP text to /api/goals (the server converts to piasters), then refreshes the list. */
export function GoalForm({ t, today, savingsChannels = [] }: { t: Dict; today: string; savingsChannels?: SpendingChannelOption[] }) {
  const router = useRouter();
  const ids = useId();
  const [f, setF] = useState<Fields>(() => ({
    ...EMPTY,
    savingsChannel: savingsChannels.length === 1 ? String(savingsChannels[0]!.id) : "",
  }));
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const requestKey = useRef<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [createGoal] = useCreateGoalMutation();

  const set = (k: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const fid = (k: string) => `${ids}-${k}`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    const found = validate(f, today, savingsChannels.length);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      formRef.current?.querySelector<HTMLInputElement>(`#${CSS.escape(fid(first))}`)?.focus();
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    try {
      // The mutation invalidates the Goals, Dashboard and Channels tags, so the new goal shows up
      // in the list. A router.refresh() would not: in a static export it re-reads a build-time
      // payload that holds no user data.
      await createGoal({
        requestKey: requestKey.current ?? (requestKey.current = crypto.randomUUID()),
        name: f.name.trim(),
        // egpOut() answers 0 for a zero amount; the API reads EGP text and 0 the same way.
        target: egpOut(f.target) as string,
        saved: egpOut(f.saved) as string,
        deadline: f.deadline,
        monthlyContribution: egpOut(f.monthly) as string,
        ...(f.savingsChannel ? { savingsChannelId: Number(f.savingsChannel) } : {}),
      }).unwrap();
      requestKey.current = null;
      toast.success(t.goalCreated);
      setF({ ...EMPTY, savingsChannel: savingsChannels.length === 1 ? String(savingsChannels[0]!.id) : "" });
    } catch (e) {
      // No profile yet: the goal needs the setup first.
      if ((e as { status?: number }).status === 409) {
        router.push("/setup");
        return;
      }
      setError(t.goalErrFailed);
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  const field = (k: keyof Fields, label: string, props: React.ComponentProps<typeof Input>, hint?: string) => (
    <div className="space-y-2">
      <Label htmlFor={fid(k)}>{label}</Label>
      <Input
        id={fid(k)}
        className="h-11"
        value={f[k]}
        onChange={set(k)}
        disabled={submitting}
        aria-invalid={errors[k] ? true : undefined}
        aria-describedby={errors[k] ? `${fid(k)}-err` : hint ? `${fid(k)}-hint` : undefined}
        {...props}
      />
      {hint && !errors[k] && (
        <p id={`${fid(k)}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      <FieldError id={`${fid(k)}-err`} text={errors[k] ? t[errors[k]] : undefined} />
    </div>
  );

  return (
    <section aria-labelledby={`${ids}-title`} className="paper-stock-2 relative mt-10 space-y-5 px-5 pt-8 pb-6 shadow-[var(--shadow-1)] sm:-rotate-[0.4deg] sm:px-7">
      <span aria-hidden className="tape -top-3 start-1/2 -translate-x-1/2 -rotate-2 rtl:translate-x-1/2" />
      <h2 id={`${ids}-title`} className="kicker">
        {t.goalNew}
      </h2>
      <form ref={formRef} noValidate onSubmit={submit} className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
        <div className="sm:col-span-2">{field("name", t.goalName, { maxLength: 60, placeholder: t.goalNamePlaceholder })}</div>
        {field("target", t.goalTarget, { inputMode: "decimal", placeholder: t.placeholderGoalTarget, className: "num h-11" })}
        {field("deadline", t.goalDeadline, { type: "date", min: nextDay(today), className: "num h-11" })}
        {field("saved", t.goalSaved, { inputMode: "decimal", placeholder: t.placeholderZero, className: "num h-11" })}
        {field("monthly", t.goalMonthly, { inputMode: "decimal", placeholder: t.placeholderGoalMonthly, className: "num h-11" }, t.goalMonthlyHint)}
        {savingsChannels.length > 0 && (
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor={fid("savingsChannel")}>{t.goalFundingChannel}</Label>
            <NativeSelect
              id={fid("savingsChannel")}
              className="h-11"
              value={f.savingsChannel}
              onChange={(e) => setF((x) => ({ ...x, savingsChannel: e.target.value }))}
              disabled={submitting}
              aria-invalid={errors.savingsChannel ? true : undefined}
              aria-describedby={errors.savingsChannel ? `${fid("savingsChannel")}-err` : `${fid("savingsChannel")}-hint`}
            >
              {savingsChannels.length > 1 && <option value="">{t.goalChooseChannel}</option>}
              {savingsChannels.map((channel) => (
                <option key={channel.id} value={channel.id}>
                  {channel.kindName}
                </option>
              ))}
            </NativeSelect>
            <p id={`${fid("savingsChannel")}-hint`} className="text-xs text-ink-2">
              {t.goalFundingChannelHint}
            </p>
            <FieldError id={`${fid("savingsChannel")}-err`} text={errors.savingsChannel ? t[errors.savingsChannel] : undefined} />
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive sm:col-span-2">
            {error}
          </p>
        )}
        <Button type="submit" className="h-12 text-base sm:col-span-2" disabled={submitting} aria-busy={submitting}>
          <PlusIcon aria-hidden />
          {submitting ? t.goalCreating : t.goalCreate}
        </Button>
      </form>
    </section>
  );
}
