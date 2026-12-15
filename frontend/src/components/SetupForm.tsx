"use client";

import { useId, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { useRouter } from "next/navigation";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { FieldError } from "@/components/FieldError";
import { IncomeSplitEditor, type IncomeSplitDestination, type IncomeSplitMode } from "@/components/IncomeSplitEditor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { catName, type CategoryOption } from "@/lib/category-options";
import { egpTextToPiasters } from "@/lib/drafts";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { foldText, normalizeDigits } from "@masroof/domain/text";

const CHANNEL_KIND_PRESETS = ["Payroll card", "Cash", "Spending", "Savings"] as const;
/** Every user has a source: the card/cash their salary lands on. New setups start here. */
const DEFAULT_SOURCE_KIND = "Payroll card";

function setLangCookie(l: Lang) {
  document.cookie = `masroof-lang=${l}; path=/; max-age=31536000; samesite=lax`;
}

type ItemRow = { rowId: number; name: string; categoryKey: string; expected: string; saved: boolean };

export type SetupInitial = {
  name: string;
  language: Lang;
  salary: string;
  payDay: string;
  fixedItems: { name: string; categoryKey: string; expected: string }[];
  spendingChannels?: { kindName: string }[];
  incomeSourceKey?: string;
  incomeSplit?: SetupIncomeSplit;
};

type Errors = Partial<Record<"name" | "salary" | "payDay" | "items" | "form", string>>;

export type SetupIncomeSplit = {
  sourceKey: string;
  mode: IncomeSplitMode;
  destinations: IncomeSplitDestination[];
};

export function SetupForm({
  t,
  lang,
  initial,
  fixedCategories,
}: {
  t: Dict;
  lang: Lang;
  initial: SetupInitial | null;
  fixedCategories: CategoryOption[];
}) {
  const router = useRouter();
  const ids = useId();
  const firstKey = fixedCategories[0]?.key ?? "rent";
  const [name, setName] = useState(initial?.name ?? "");
  const [language, setLanguage] = useState<Lang>(initial?.language ?? lang);
  const [salary, setSalary] = useState(initial?.salary ?? "");
  const [payDay, setPayDay] = useState(initial?.payDay ?? "");
  const [channelKinds, setChannelKinds] = useState<string[]>(() => {
    const saved = initial?.spendingChannels?.map((channel) => channel.kindName) ?? [];
    return saved.length > 0 ? saved : [DEFAULT_SOURCE_KIND];
  });
  const [customKind, setCustomKind] = useState("");
  const [otherOpen, setOtherOpen] = useState(false);
  const [incomeSplitEnabled, setIncomeSplitEnabled] = useState(Boolean(initial?.incomeSplit));
  const [incomeSourceKey, setIncomeSourceKey] = useState(initial?.incomeSplit?.sourceKey ?? initial?.incomeSourceKey ?? "");
  const [incomeSplitMode, setIncomeSplitMode] = useState<IncomeSplitMode>(initial?.incomeSplit?.mode ?? "percentage");
  const [incomeSplitDestinations, setIncomeSplitDestinations] = useState<IncomeSplitDestination[]>(initial?.incomeSplit?.destinations ?? []);
  // Row ids are deterministic for the first render (server and client must match).
  const [items, setItems] = useState<ItemRow[]>(() =>
    initial && initial.fixedItems.length > 0
      ? initial.fixedItems.map((i, n) => ({ ...i, rowId: n, saved: true }))
      : [{ rowId: 0, name: "", categoryKey: firstKey, expected: "", saved: false }],
  );
  const nextRowId = useRef(Math.max(1, initial?.fixedItems.length ?? 0));
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  const update = (rowId: number, patch: Partial<ItemRow>) =>
    setItems((xs) => xs.map((x) => (x.rowId === rowId ? { ...x, ...patch } : x)));

  const incomeSourceOptions = channelKinds.map((kindName) => ({ key: foldText(kindName), kindName }));
  const effectiveIncomeSourceKey =
    incomeSourceOptions.find((channel) => channel.key === incomeSourceKey)?.key ?? incomeSourceOptions[0]?.key ?? "";

  function kindNameForKey(key: string): string {
    return incomeSourceOptions.find((channel) => channel.key === key)?.kindName ?? key;
  }

  function buildIncomeSplit() {
    if (!incomeSplitEnabled || channelKinds.length < 2) return null;
    const output: { kindName: string; shareBasisPoints?: number; flatAmount?: number }[] = [];
    const availableKeys = new Set(incomeSourceOptions.map((channel) => channel.key).filter((key) => key !== effectiveIncomeSourceKey));
    for (const destination of incomeSplitDestinations) {
      if (!availableKeys.has(destination.key) || !destination.value.trim()) continue;
      if (incomeSplitMode === "percentage") {
        const percentage = Number(destination.value.replace(",", "."));
        if (!Number.isFinite(percentage) || percentage <= 0) throw new Error("invalid split");
        output.push({ kindName: kindNameForKey(destination.key), shareBasisPoints: Math.round(percentage * 100) });
      } else {
        const flatAmount = egpTextToPiasters(destination.value);
        if (flatAmount === null) throw new Error("invalid split");
        output.push({ kindName: kindNameForKey(destination.key), flatAmount });
      }
    }
    if (output.length === 0) throw new Error("invalid split");
    return { mode: incomeSplitMode, destinations: output };
  }

  function toggleChannelKind(kindName: string) {
    const normalized = foldText(kindName);
    const removing = channelKinds.some((kind) => foldText(kind) === normalized);
    // One channel is the minimum: it is where the salary lands.
    if (removing && channelKinds.length <= 1) return;
    setChannelKinds((kinds) => (kinds.some((kind) => foldText(kind) === normalized) ? kinds.filter((kind) => foldText(kind) !== normalized) : [...kinds, kindName]));
    if (removing) setIncomeSplitDestinations((rows) => rows.filter((row) => row.key !== normalized));
  }

  function addCustomKind() {
    const kindName = customKind.trim();
    if (!kindName) return;
    const normalized = foldText(kindName);
    setChannelKinds((kinds) => (kinds.some((kind) => foldText(kind) === normalized) ? kinds : [...kinds, kindName]));
    setCustomKind("");
    setOtherOpen(false);
  }

  async function onLanguageSelect(l: Lang) {
    if (busy || l === language) return;
    setLanguage(l);
    setErrors((e) => ({ ...e, form: undefined }));
    if (!initial) {
      setLangCookie(l);
      router.refresh();
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch("/api/settings/language", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ language: l }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setLangCookie(l);
      window.location.assign("/setup");
    } catch {
      setLanguage(lang);
      setErrors((e) => ({ ...e, form: t.errSaveFailed }));
      setBusy(false);
    }
  }

  function validate(): Errors {
    const e: Errors = {};
    if (!name.trim()) e.name = t.errName;
    if (egpTextToPiasters(salary) === null) e.salary = t.errSalary;
    const day = Number(normalizeDigits(payDay.trim()));
    if (!Number.isInteger(day) || day < 1 || day > 31) e.payDay = t.errPayDay;
    const filled = items.filter((i) => i.name.trim() || i.expected.trim());
    if (filled.some((i) => !i.name.trim() || egpTextToPiasters(i.expected) === null)) e.items = t.errFixedItem;
    return e;
  }

  async function onSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    const firstInvalid = (["name", "salary", "payDay"] as const).find((k) => e[k]);
    if (firstInvalid) document.getElementById(fieldId(firstInvalid))?.focus();
    else if (e.items) document.getElementById(errId("items"))?.scrollIntoView({ block: "center", behavior: "smooth" });
    if (Object.keys(e).length > 0) return;
    let incomeSplit;
    try {
      incomeSplit = buildIncomeSplit();
    } catch {
      setErrors({ ...e, form: t.invalidSplit });
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch("/api/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          language,
          salary: salary.replace(/\s+/g, ""),
          payDay: Number(normalizeDigits(payDay.trim())),
          fixedItems: items
            .filter((i) => i.name.trim())
            .map((i) => ({ name: i.name.trim(), categoryKey: i.categoryKey, expected: i.expected.replace(/\s+/g, "") })),
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const incomeReceivingChannelKindName = kindNameForKey(effectiveIncomeSourceKey) || DEFAULT_SOURCE_KIND;
      const channelsRes = await apiFetch("/api/spending-channels/setup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kindNames: channelKinds, incomeReceivingChannelKindName, incomeSplit }),
      });
      if (!channelsRes.ok) throw new Error(String(channelsRes.status));
      setLangCookie(language);
      toast.success(t.setupSaved);
      const destination = incomeSplit ? "/channels" : "/dashboard";
      if (language !== lang) {
        // Full navigation so <html lang dir>, RootLayout, MotionRoot and AppShell reload in the new language.
        window.location.assign(destination);
        return;
      }
      router.push(destination);
      router.refresh();
    } catch {
      setErrors({ form: t.errSaveFailed });
      setBusy(false);
    }
  }

  const fieldId = (k: string) => `${ids}-${k}`;
  const errId = (k: string) => `${ids}-${k}-err`;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-8">
      <header className="page-head">
        <h1 className="page-title">{initial ? t.setupEditTitle : t.setupTitle}</h1>
        <p className="page-subtitle">{t.setupIntro}</p>
      </header>

      <section className="sheet ruled pad-margin grid gap-5 py-6 pe-5 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor={fieldId("name")}>{t.name}</Label>
          <Input
            id={fieldId("name")}
            className="h-11"
            placeholder={t.placeholderName}
            value={name}
            maxLength={60}
            autoComplete="given-name"
            onChange={(e) => setName(e.target.value)}
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? errId("name") : undefined}
          />
          <FieldError id={errId("name")} text={errors.name} />
        </div>

        <div className="space-y-2">
          <Label htmlFor={fieldId("salary")}>{t.salary}</Label>
          <Input
            id={fieldId("salary")}
            className="num h-11"
            inputMode="decimal"
            placeholder={t.placeholderSalary}
            value={salary}
            onChange={(e) => setSalary(e.target.value)}
            aria-invalid={!!errors.salary}
            aria-describedby={errors.salary ? errId("salary") : undefined}
          />
          <FieldError id={errId("salary")} text={errors.salary} />
        </div>

        <div className="space-y-2">
          <Label htmlFor={fieldId("payDay")}>{t.payDay}</Label>
          <Input
            id={fieldId("payDay")}
            className="num h-11"
            inputMode="numeric"
            placeholder={t.placeholderPayDay}
            value={payDay}
            onChange={(e) => setPayDay(e.target.value)}
            aria-invalid={!!errors.payDay}
            aria-describedby={`${fieldId("payDay")}-hint${errors.payDay ? ` ${errId("payDay")}` : ""}`}
          />
          <p id={`${fieldId("payDay")}-hint`} className="text-xs text-ink-2">
            {t.payDayHint}
          </p>
          <FieldError id={errId("payDay")} text={errors.payDay} />
        </div>

        <fieldset className="space-y-2 sm:col-span-2">
          <legend className="mb-2 text-sm font-medium">{t.language}</legend>
          <div className="grid grid-cols-2 gap-2">
            {(["ar", "en"] as const).map((l) => (
              <label
                key={l}
                className="flex h-11 cursor-pointer items-center justify-center rounded-sm border border-rule text-sm font-medium transition-colors has-checked:border-green has-checked:bg-green-soft has-checked:text-green has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
              >
                <input
                  type="radio"
                  name="language"
                  value={l}
                  checked={language === l}
                  disabled={busy}
                  onChange={() => void onLanguageSelect(l)}
                  className="sr-only"
                />
                {l === "ar" ? t.languageAr : t.languageEn}
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      <section className="space-y-4" aria-labelledby={fieldId("spending-channels")}>
        <div className="space-y-1">
          <h2 id={fieldId("spending-channels")} className="font-display text-2xl font-bold">
            {t.spendingChannels}
          </h2>
          <p className="text-sm text-ink-2">{t.spendingChannelsHint}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {CHANNEL_KIND_PRESETS.map((kindName) => {
            const selected = channelKinds.some((kind) => foldText(kind) === foldText(kindName));
            return (
              <button
                key={kindName}
                type="button"
                className="h-11 rounded-full border border-rule px-4 text-sm font-medium aria-pressed:border-green aria-pressed:bg-green-soft aria-pressed:text-green"
                aria-pressed={selected}
                onClick={() => toggleChannelKind(kindName)}
              >
                {kindName}
              </button>
            );
          })}
          <button
            type="button"
            className="h-11 rounded-full border border-rule px-4 text-sm font-medium aria-pressed:border-green aria-pressed:bg-green-soft aria-pressed:text-green"
            aria-pressed={otherOpen}
            onClick={() => setOtherOpen((open) => !open)}
          >
            {t.otherKind}
          </button>
        </div>

        {otherOpen && (
          <div className="flex max-w-md gap-2">
            <Input
              value={customKind}
              maxLength={60}
              placeholder={t.customKindPlaceholder}
              onChange={(e) => setCustomKind(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCustomKind();
                }
              }}
            />
            <Button type="button" variant="outline" className="h-11" onClick={addCustomKind}>
              <PlusIcon className="size-4" aria-hidden />
              {t.addKind}
            </Button>
          </div>
        )}

        {channelKinds.some((kind) => !CHANNEL_KIND_PRESETS.some((preset) => foldText(preset) === foldText(kind))) && (
          <ul className="flex flex-wrap gap-2">
            {channelKinds
              .filter((kind) => !CHANNEL_KIND_PRESETS.some((preset) => foldText(preset) === foldText(kind)))
              .map((kind) => (
                <li key={foldText(kind)} className="flex items-center gap-2 rounded-full border border-rule px-3 py-1 text-sm">
                  {kind}
                  <button type="button" onClick={() => toggleChannelKind(kind)} aria-label={`${t.removeItem} ${kind}`}>
                    <Trash2Icon className="size-3" aria-hidden />
                  </button>
                </li>
              ))}
          </ul>
        )}

        <div className="space-y-4 border-t border-dashed border-rule pt-4">
          <div className="max-w-md space-y-2">
            <Label htmlFor={fieldId("income-receiving-channel")}>{t.incomeReceivingChannel}</Label>
            <NativeSelect
              id={fieldId("income-receiving-channel")}
              value={effectiveIncomeSourceKey}
              onChange={(e) => {
                setIncomeSourceKey(e.target.value);
                setIncomeSplitDestinations([]);
              }}
            >
              {incomeSourceOptions.map((channel) => <option key={channel.key} value={channel.key}>{channel.kindName}</option>)}
            </NativeSelect>
            <p className="text-xs text-ink-2">{t.incomeReceivingChannelHint}</p>
          </div>

          {channelKinds.length >= 2 && (
            <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
              <input type="checkbox" checked={incomeSplitEnabled} onChange={(e) => setIncomeSplitEnabled(e.target.checked)} />
              {t.incomeSplit}
            </label>
          )}
          {channelKinds.length >= 2 && <p className="text-xs text-ink-2">{t.incomeSplitHint}</p>}

          {incomeSplitEnabled && channelKinds.length >= 2 && (
            <IncomeSplitEditor
              t={t}
              channels={incomeSourceOptions}
              sourceKey={effectiveIncomeSourceKey}
              mode={incomeSplitMode}
              destinations={incomeSplitDestinations}
              onSourceChange={(key) => { setIncomeSourceKey(key); setIncomeSplitDestinations([]); }}
              onModeChange={setIncomeSplitMode}
              onDestinationChange={(key, value) =>
                setIncomeSplitDestinations((rows) => {
                  const existing = rows.find((row) => row.key === key);
                  return existing ? rows.map((row) => (row.key === key ? { ...row, value } : row)) : [...rows, { key, value }];
                })
              }
              showActions={false}
            />
          )}
        </div>
      </section>

      <section className="space-y-4" aria-labelledby={fieldId("fixed")}>
        <div className="space-y-1">
          <h2 id={fieldId("fixed")} className="font-display text-2xl font-bold">
            {t.fixedItems}
          </h2>
          <p className="text-sm text-ink-2">{t.fixedItemsHint}</p>
        </div>

        <ul className="space-y-3">
          {items.map((item, i) => (
            <li
              key={item.rowId}
              className="grid grid-cols-2 gap-3 border-b border-dashed border-rule pb-4 sm:grid-cols-[1.3fr_1.2fr_1fr_auto] sm:items-end"
            >
              <div className="col-span-2 space-y-2 sm:col-span-1">
                <Label htmlFor={fieldId(`in-${item.rowId}`)}>
                  {t.fixedName} {localDigits(i + 1, lang)}
                </Label>
                <Input
                  id={fieldId(`in-${item.rowId}`)}
                  className="h-11"
                  placeholder={t.placeholderFixedName}
                  value={item.name}
                  maxLength={60}
                  readOnly={item.saved}
                  onChange={(e) => update(item.rowId, { name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={fieldId(`ic-${item.rowId}`)}>{t.fixedCategory}</Label>
                <NativeSelect
                  id={fieldId(`ic-${item.rowId}`)}
                  value={item.categoryKey}
                  disabled={item.saved}
                  onChange={(e) => update(item.rowId, { categoryKey: e.target.value })}
                >
                  {fixedCategories.map((c) => (
                    <option key={c.key} value={c.key}>
                      {catName(c, lang)}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-2">
                <Label htmlFor={fieldId(`ie-${item.rowId}`)}>{t.fixedExpected}</Label>
                <Input
                  id={fieldId(`ie-${item.rowId}`)}
                  className="num h-11"
                  inputMode="decimal"
                  placeholder={t.placeholderFixedExpected}
                  value={item.expected}
                  onChange={(e) => update(item.rowId, { expected: e.target.value })}
                />
              </div>
              <div className="col-span-2 flex justify-end sm:col-span-1">
                {item.saved ? (
                  <span className="pb-3 text-xs text-ink-2">{t.savedItemNote}</span>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-11 text-ink-2"
                    onClick={() => setItems((xs) => xs.filter((x) => x.rowId !== item.rowId))}
                  >
                    <Trash2Icon aria-hidden />
                    <span>{t.removeItem}</span>
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
        <FieldError id={errId("items")} text={errors.items} />
        <Button
          type="button"
          variant="outline"
          className="h-11 w-full border-dashed sm:w-auto"
          onClick={() =>
            setItems((xs) => [...xs, { rowId: nextRowId.current++, name: "", categoryKey: firstKey, expected: "", saved: false }])
          }
        >
          <PlusIcon aria-hidden />
          {t.addFixedItem}
        </Button>
      </section>

      <div className="space-y-3">
        <FieldError id={errId("form")} text={errors.form} />
        <Button type="submit" disabled={busy} className="h-12 w-full text-base">
          {busy ? t.saving : t.saveSetup}
        </Button>
      </div>
    </form>
  );
}
