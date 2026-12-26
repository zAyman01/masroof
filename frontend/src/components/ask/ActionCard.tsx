"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckIcon, Trash2Icon } from "lucide-react";
import { Stamp } from "@/components/motion/Stamp";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { AgentAction } from "@/lib/actions";
import type { PlanAction } from "@/lib/plan-action";
import type { GameyaAction } from "@/lib/gameya-action";
import { memoryConfirmation } from "@/lib/memory-action";
import { apiFetch } from "@/lib/api";
import type { CategoryOption } from "@/lib/category-options";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import type { Dict, Lang } from "@/lib/i18n";
import { applyLang, writeLangCookie } from "@/lib/lang-client";
import { normalizeDigits } from "@masroof/domain/text";
import { useAppDispatch, setLang } from "@/store";
import { apiSlice } from "@/store/api";
import { FinancialActionCard } from "./FinancialActionCard";
import { InstallmentActionCard } from "./InstallmentActionCard";
import { InstallmentPaymentCard } from "./InstallmentPaymentCard";
import { InstallmentLifecycleCard } from "./InstallmentLifecycleCard";
import { GameyaActionCard } from "./GameyaActionCard";
import { ChannelChangeCard } from "./ChannelChangeCard";
import { LedgerActionCard } from "./LedgerActionCard";
import { PlanActionCard } from "./PlanActionCard";

type ActionCardProps = {
  action: AgentAction;
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
  today: string;
  proposalId?: string;
  initialStatus?: "done" | "cancelled" | "undone";
  onStatusChange?: (status: "done" | "cancelled" | "undone") => void;
  registerConfirm?: (confirm: (() => void) | null) => void;
};

export function ActionCard(props: ActionCardProps) {
  const { action } = props;
  switch (action.kind) {
    case "edit_entry":
    case "delete_entry": return <LedgerActionCard {...props} action={action} />;
    case "change_spending_channels": return <ChannelChangeCard {...props} action={action} />;
    case "create_gameya":
    case "record_gameya_payout":
    case "complete_gameya_payout": return <GameyaActionCard {...props} action={action} />;
    case "settle_installment_plan":
    case "cancel_installment_plan":
    case "restore_installment_plan": return <InstallmentLifecycleCard {...props} action={action} />;
    case "pay_installment":
    case "link_installment_expense": return <InstallmentPaymentCard {...props} action={action} />;
    case "create_installment_plan":
    case "update_installment_plan": return <InstallmentActionCard {...props} action={action} />;
    case "create_debt":
    case "pay_debt": return <FinancialActionCard {...props} action={action} />;
    case "create_goal":
    case "update_goal":
    case "delete_goal":
    case "upsert_fixed_item":
    case "delete_fixed_item":
    case "create_target":
    case "delete_target":
    case "finding_action": return <PlanActionCard {...props} action={action} />;
    default: return <StandardActionCard {...props} action={action} />;
  }
}

type StandardAction = Exclude<AgentAction, PlanAction | GameyaAction | { kind: "edit_entry" | "delete_entry" | "change_spending_channels" | "create_debt" | "pay_debt" | "create_installment_plan" | "update_installment_plan" | "pay_installment" | "link_installment_expense" | "settle_installment_plan" | "cancel_installment_plan" | "restore_installment_plan" }>;
const isZero = (s: string) => /^[0٠]*([.٫][0٠]*)?$/.test(s.trim());

function StandardActionCard({ action, t, lang, initialStatus, onStatusChange, registerConfirm }: ActionCardProps & { action: StandardAction }) {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const ids = useId();
  const [status, setStatus] = useState<"open" | "saving" | "done" | "cancelled" | "undone">(initialStatus ?? "open");
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const [memoryText, setMemoryText] = useState(action.kind === "memory_save" || action.kind === "memory_update" ? action.text : "");
  const [name, setName] = useState(action.kind === "update_profile" ? action.name ?? "" : "");
  const [salary, setSalary] = useState(action.kind === "update_profile" && action.salary !== undefined ? piastersToEgpText(action.salary) || "0" : "");
  const [payDay, setPayDay] = useState(action.kind === "update_profile" && action.payDay !== undefined ? String(action.payDay) : "");
  const [language, setLanguage] = useState<Lang>(action.kind === "update_profile" ? action.language ?? lang : lang);

  async function confirm() {
    if (busy.current || status !== "open") return;
    setError(null);
    let url: string;
    let method: "POST" | "PATCH";
    let body: Record<string, unknown>;
    if (action.kind === "update_profile") {
      body = {};
      if (action.name !== undefined) {
        if (!name.trim()) return setError(t.errName);
        body.name = name.trim();
      }
      if (action.salary !== undefined) {
        const amount = isZero(salary) ? 0 : egpTextToPiasters(salary);
        if (amount === null) return setError(t.errSalary);
        body.salary = piastersToEgpText(amount) || "0";
      }
      if (action.payDay !== undefined) {
        const day = Number(normalizeDigits(payDay.trim()));
        if (!Number.isInteger(day) || day < 1 || day > 31) return setError(t.errPayDay);
        body.payDay = day;
      }
      if (action.language !== undefined) body.language = language;
      url = "/api/settings/profile";
      method = "PATCH";
    } else {
      const confirmation = memoryConfirmation(action, memoryText);
      if (!confirmation) return setError(t.errSaveFailed);
      body = confirmation;
      url = "/api/settings/memory/confirm";
      method = "POST";
    }
    busy.current = true;
    setStatus("saving");
    try {
      const res = await apiFetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (res.status === 409 && action.kind === "update_profile") {
        router.push("/setup");
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      if (action.kind === "update_profile" && action.language !== undefined && language !== lang) {
        writeLangCookie(language);
        dispatch(setLang(language));
        applyLang(language);
      }
      dispatch(apiSlice.util.invalidateTags(["Profile", "Settings", "Dashboard", "Insights", "PersonalMemory"]));
      setStatus("done");
      onStatusChange?.("done");
    } catch {
      setError(t.actFailed);
      setStatus("open");
    } finally { busy.current = false; }
  }

  useEffect(() => {
    registerConfirm?.(status === "open" ? () => void confirm() : null);
    return () => registerConfirm?.(null);
  });

  if (status === "cancelled" || status === "undone") return <p role="status">{status === "cancelled" ? t.actionCancelled : t.actionRestored}</p>;
  if (status === "done") return <div role="status" className="flex flex-wrap items-center gap-3 text-sm">
    <Stamp rotate={-8} className="text-lg">{t.actionAppliedStamp}</Stamp>
    <span className="font-medium text-green">{action.kind === "update_profile" ? t.actionDoneProfile : t.memoryActionDone}</span>
    <Link href="/settings" className="font-bold text-blue underline">{action.kind === "update_profile" ? t.actionViewSetup : t.memoryTitle}</Link>
  </div>;
  const titles = { memory_save: t.memoryAdd, memory_update: t.memoryEdit, memory_delete: t.delete, memory_clear: t.memoryClear, update_profile: t.actionProfileTitle };
  const saving = status === "saving";
  const destructive = action.kind === "memory_delete" || action.kind === "memory_clear";
  return <div className="torn paper-stock max-w-xl px-4 pt-4 pb-7 shadow-[var(--shadow-2)] sm:px-5">
    <section className="space-y-4" aria-labelledby={ids}>
      <h2 id={ids} className="kicker">{titles[action.kind]}</h2>
      {(action.kind === "memory_save" || action.kind === "memory_update") && <div className="space-y-2">
        {action.kind === "memory_update" && <p dir="auto" className="text-sm text-ink-2">{action.oldText}</p>}
        <Label htmlFor={ids + "-memory"}>{t.memoryLabel}</Label>
        <textarea id={ids + "-memory"} dir="auto" maxLength={500} value={memoryText} disabled={saving}
          className="block min-h-20 w-full rounded-lg border border-rule bg-background p-3 text-sm"
          onChange={(event) => setMemoryText(event.target.value)} />
      </div>}
      {action.kind === "memory_delete" && <p dir="auto" className="text-sm">{action.text}</p>}
      {action.kind === "memory_clear" && <p className="text-sm">{t.memoryConfirmClear} ({action.count})</p>}
      {action.kind === "update_profile" && <div className="grid gap-3 sm:grid-cols-2">
        {action.name !== undefined && <div><Label htmlFor={ids + "-name"}>{t.name}</Label><Input id={ids + "-name"} maxLength={60} value={name} disabled={saving} onChange={e => setName(e.target.value)} /></div>}
        {action.salary !== undefined && <div><Label htmlFor={ids + "-salary"}>{t.salary}</Label><Input id={ids + "-salary"} inputMode="decimal" value={salary} disabled={saving} onChange={e => setSalary(e.target.value)} /></div>}
        {action.payDay !== undefined && <div><Label htmlFor={ids + "-day"}>{t.payDay}</Label><Input id={ids + "-day"} inputMode="numeric" value={payDay} disabled={saving} onChange={e => setPayDay(e.target.value)} /></div>}
        {action.language !== undefined && <div><Label htmlFor={ids + "-lang"}>{t.language}</Label><NativeSelect id={ids + "-lang"} value={language} disabled={saving} onChange={e => setLanguage(e.target.value as Lang)}>
          <option value="ar">{t.languageAr}</option><option value="en">{t.languageEn}</option>
        </NativeSelect></div>}
      </div>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-col-reverse gap-3 sm:flex-row">
        <Button type="button" variant="outline" disabled={saving} onClick={() => { setStatus("cancelled"); onStatusChange?.("cancelled"); }}>{t.cancel}</Button>
        <Button type="button" variant={destructive ? "destructive" : "default"} disabled={saving} onClick={() => void confirm()}>
          {destructive ? <Trash2Icon aria-hidden /> : <CheckIcon aria-hidden />}{saving ? t.actionApplying : t.actionConfirmApply}
        </Button>
      </div>
    </section>
  </div>;
}
