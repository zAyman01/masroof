"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { CategoryPicker } from "@/components/CategoryPicker";
import { FieldError } from "@/components/FieldError";
import { IncomeSplitEditor, type IncomeSplitDestination, type IncomeSplitMode } from "@/components/IncomeSplitEditor";
import { LanguageField } from "@/components/LanguageField";
import { NumInput } from "@/components/NumInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { activeCategories, type CategoryOption } from "@/lib/category-options";
import { channelKindName } from "@/lib/channel-kind";
import { egpTextToPiasters } from "@/lib/drafts";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { applyLang, writeLangCookie } from "@/lib/lang-client";
import { foldText, normalizeDigits } from "@masroof/domain/text";
import { useAppDispatch, setLang } from "@/store";
import { useCreateSpendingChannelsMutation, useSaveSettingsMutation } from "@/store/api";

const CHANNEL_KIND_PRESETS = ["Payroll card", "Cash", "Spending", "Savings"] as const;
/** Every user has a source: the card/cash their salary lands on. New setups start here. */
const DEFAULT_SOURCE_KIND = "Payroll card";

type ItemRow = { rowId: number; name: string; categoryKey: string; expected: string };
type Errors = Partial<Record<"name" | "salary" | "payDay" | "items" | "form", string>>;
type Step = 0 | 1 | 2;

/**
 * First-run onboarding in three short steps: the required profile, then the
 * optional channel split and fixed costs. Nothing is written until the final
 * step, and the page it lives on never mounts it over a saved profile.
 */
export function SetupForm({ t, lang, categories }: { t: Dict; lang: Lang; categories: CategoryOption[] }) {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const ids = useId();
  const firstKey = activeCategories(categories, "expense")[0]?.key ?? "other";
  const [step, setStep] = useState<Step>(0);
  const [name, setName] = useState("");
  const [language, setLanguage] = useState<Lang>(lang);
  const [salary, setSalary] = useState("");
  const [payDay, setPayDay] = useState("");
  // Categories typed on this screen before a profile exists: they are created by the first save.
  const [stagedCategories, setStagedCategories] = useState<
    { key: string; name: string; kind: "expense" | "income"; nature: "fixed" | "variable" }[]
  >([]);
  const nextStagedKey = useRef(0);
  const [channelKinds, setChannelKinds] = useState<string[]>([DEFAULT_SOURCE_KIND]);
  const [customKind, setCustomKind] = useState("");
  const [otherOpen, setOtherOpen] = useState(false);
  const [channelsSkipped, setChannelsSkipped] = useState(false);
  const [incomeSplitEnabled, setIncomeSplitEnabled] = useState(false);
  const [incomeSourceKey, setIncomeSourceKey] = useState("");
  const [incomeSplitMode, setIncomeSplitMode] = useState<IncomeSplitMode>("percentage");
  const [incomeSplitDestinations, setIncomeSplitDestinations] = useState<IncomeSplitDestination[]>([]);
  const [items, setItems] = useState<ItemRow[]>([{ rowId: 0, name: "", categoryKey: firstKey, expected: "" }]);
  const nextRowId = useRef(1);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  /** True once the profile POST succeeded: a retry must not create staged categories twice. */
  const [settingsDone, setSettingsDone] = useState(false);
  const [saveSettings] = useSaveSettingsMutation();
  const [createSpendingChannels] = useCreateSpendingChannelsMutation();

  const update = (rowId: number, patch: Partial<ItemRow>) =>
    setItems((xs) => xs.map((x) => (x.rowId === rowId ? { ...x, ...patch } : x)));

  const stagedOptions: CategoryOption[] = stagedCategories.map((c, i) => ({
    id: -1 - i,
    key: c.key,
    nameAr: c.name,
    nameEn: c.name,
    kind: c.kind,
    nature: c.nature,
    archived: false,
    custom: true,
  }));

  /** Keeps a new category in the form until the first save creates the profile and the row. */
  function stageCategory(input: { name: string; kind: "expense" | "income"; nature: "fixed" | "variable" }): CategoryOption {
    const key = `new:${nextStagedKey.current++}`;
    setStagedCategories((xs) => [...xs, { ...input, key }]);
    return { id: -1, key, nameAr: input.name, nameEn: input.name, kind: input.kind, nature: input.nature, archived: false, custom: true };
  }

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
    setChannelsSkipped(false);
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
    setChannelsSkipped(false);
    const normalized = foldText(kindName);
    setChannelKinds((kinds) => (kinds.some((kind) => foldText(kind) === normalized) ? kinds : [...kinds, kindName]));
    setCustomKind("");
    setOtherOpen(false);
  }

  function onLanguageSelect(l: Lang) {
    if (l === language) return;
    setLanguage(l);
    // The dictionaries are already in the bundle: switch now, no request, no reload.
    writeLangCookie(l);
    dispatch(setLang(l));
    applyLang(l);
  }

  function profileErrors(): Errors {
    const e: Errors = {};
    if (!name.trim()) e.name = t.errName;
    if (egpTextToPiasters(salary) === null) e.salary = t.errSalary;
    const day = Number(normalizeDigits(payDay.trim()));
    if (!Number.isInteger(day) || day < 1 || day > 31) e.payDay = t.errPayDay;
    return e;
  }

  function itemErrors(): Errors {
    const e: Errors = {};
    const filled = items.filter((i) => i.name.trim() || i.expected.trim());
    if (filled.some((i) => !i.name.trim() || egpTextToPiasters(i.expected) === null)) e.items = t.errFixedItem;
    return e;
  }

  function goNext() {
    if (step === 0) {
      const e = profileErrors();
      setErrors(e);
      if (Object.keys(e).length > 0) return;
      setStep(1);
      return;
    }
    if (step === 1) {
      try {
        buildIncomeSplit();
      } catch {
        setErrors({ form: t.invalidSplit });
        return;
      }
      // Moving forward from this step again means "save them", even after an earlier skip.
      setChannelsSkipped(false);
      setErrors({});
      setStep(2);
    }
  }

  function goBack() {
    setErrors({});
    setStep((current) => (current === 2 ? 1 : 0));
  }

  async function onSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    if (step !== 2) {
      goNext();
      return;
    }
    // Re-check every step: the user may have jumped back and left something invalid.
    const e = { ...profileErrors(), ...itemErrors() };
    let incomeSplit;
    try {
      incomeSplit = buildIncomeSplit();
    } catch {
      e.form = t.invalidSplit;
    }
    setErrors(e);
    if (Object.keys(e).length > 0) {
      if (e.name || e.salary || e.payDay) setStep(0);
      else if (e.items) setStep(2);
      return;
    }

    setBusy(true);
    let settingsSaved = settingsDone;
    try {
      if (!settingsSaved) {
        // The mutation invalidates the Settings, Profile, Dashboard, Ledger and Goals tags, so the
        // saved setup shows up everywhere. A router.refresh() would not: in a static export it
        // re-reads a build-time payload that holds no user data.
        await saveSettings({
          name: name.trim(),
          language,
          salary: salary.replace(/\s+/g, ""),
          payDay: Number(normalizeDigits(payDay.trim())),
          ...(stagedCategories.length > 0 ? { newCategories: stagedCategories } : {}),
          fixedItems: items
            .filter((i) => i.name.trim())
            .map((i) => ({ name: i.name.trim(), categoryKey: i.categoryKey, expected: i.expected.replace(/\s+/g, "") })),
        }).unwrap();
        settingsSaved = true;
        setSettingsDone(true);
      }
      if (!channelsSkipped) {
        const incomeReceivingChannelKindName = kindNameForKey(effectiveIncomeSourceKey) || DEFAULT_SOURCE_KIND;
        await createSpendingChannels({ kindNames: channelKinds, incomeReceivingChannelKindName, incomeSplit }).unwrap();
      }
      writeLangCookie(language);
      toast.success(t.setupSaved);
      router.push("/dashboard");
    } catch {
      setErrors({ form: settingsSaved ? t.channelsSaveFailed : t.errSaveFailed });
      setBusy(false);
    }
  }

  const fieldId = (k: string) => `${ids}-${k}`;
  const errId = (k: string) => `${ids}-${k}-err`;
  const steps = [t.setupStepProfile, t.setupStepChannels, t.setupStepFixed];

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      <header className="page-head">
        <h1 className="page-title">{t.setupTitle}</h1>
        <p className="page-subtitle">{t.setupIntro}</p>
      </header>

      <nav aria-label={t.setupProgress}>
        <ol className="flex items-center gap-2 sm:gap-3">
          {steps.map((label, index) => {
            const current = step === index;
            const done = step > index;
            return (
              <li
                key={label}
                aria-current={current ? "step" : undefined}
                className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center sm:flex-row sm:text-start"
              >
                <span
                  className={
                    "num grid size-8 shrink-0 place-items-center rounded-full border text-sm font-bold " +
                    (current || done ? "border-green bg-green-soft text-green" : "border-rule text-ink-2")
                  }
                >
                  {done ? "✓" : localDigits(index + 1, lang)}
                </span>
                <span className={"truncate text-[0.6875rem] font-medium sm:text-sm " + (current ? "text-ink" : "text-ink-2")}>{label}</span>
              </li>
            );
          })}
        </ol>
      </nav>

      {step === 0 && (
        <section className="sheet ruled pad-margin grid gap-5 py-6 pe-5 sm:grid-cols-2" aria-labelledby={fieldId("profile-title")}>
          <div className="space-y-1 sm:col-span-2">
            <h2 id={fieldId("profile-title")} className="font-display text-2xl font-bold">
              {t.setupStepProfile}
            </h2>
            <p className="text-sm text-ink-2">{t.setupStepProfileHint}</p>
          </div>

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
            <NumInput
              id={fieldId("salary")}
              lang={lang}
              className="num h-11"
              inputMode="decimal"
              placeholder={t.placeholderSalary}
              value={salary}
              onChange={setSalary}
              aria-invalid={!!errors.salary}
              aria-describedby={[fieldId("salary-hint"), errors.salary && errId("salary")].filter(Boolean).join(" ")}
            />
            <p id={fieldId("salary-hint")} className="text-xs text-ink-2">{t.incomeEstimateHint}</p>
            <FieldError id={errId("salary")} text={errors.salary} />
          </div>

          <div className="space-y-2">
            <Label htmlFor={fieldId("payDay")}>{t.payDay}</Label>
            <NumInput
              id={fieldId("payDay")}
              lang={lang}
              className="num h-11"
              inputMode="numeric"
              placeholder={t.placeholderPayDay}
              value={payDay}
              onChange={setPayDay}
              aria-invalid={!!errors.payDay}
              aria-describedby={`${fieldId("payDay")}-hint${errors.payDay ? ` ${errId("payDay")}` : ""}`}
            />
            <p id={`${fieldId("payDay")}-hint`} className="text-xs text-ink-2">
              {t.payDayHint}
            </p>
            <FieldError id={errId("payDay")} text={errors.payDay} />
          </div>

          <div className="sm:col-span-2">
            <LanguageField t={t} value={language} disabled={busy} onChange={onLanguageSelect} />
          </div>
        </section>
      )}

      {step === 1 && (
        <section className="space-y-4" aria-labelledby={fieldId("channels-title")}>
          <div className="space-y-1">
            <h2 id={fieldId("channels-title")} className="font-display text-2xl font-bold">
              {t.setupStepChannels}
            </h2>
            <p className="text-sm text-ink-2">{t.spendingChannelsHint}</p>
            <p className="font-hand text-lg text-ink-2">{t.setupOptional}</p>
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
                  {channelKindName(kindName, lang)}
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
              <Button type="button" variant="outline" className="h-11 shrink-0" onClick={addCustomKind}>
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
                    <button type="button" className="-me-1 grid size-8 place-items-center" onClick={() => toggleChannelKind(kind)} aria-label={`${t.removeItem} ${kind}`}>
                      <Trash2Icon className="size-3.5" aria-hidden />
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
                  setChannelsSkipped(false);
                  setIncomeSourceKey(e.target.value);
                  setIncomeSplitDestinations([]);
                }}
              >
                {incomeSourceOptions.map((channel) => <option key={channel.key} value={channel.key}>{channelKindName(channel.kindName, lang)}</option>)}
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
                lang={lang}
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
      )}

      {step === 2 && (
        <section className="space-y-4" aria-labelledby={fieldId("fixed-title")}>
          <div className="space-y-1">
            <h2 id={fieldId("fixed-title")} className="font-display text-2xl font-bold">
              {t.setupStepFixed}
            </h2>
            <p className="text-sm text-ink-2">{t.fixedItemsHint}</p>
            <p className="font-hand text-lg text-ink-2">{t.setupOptional}</p>
          </div>

          <ul className="space-y-3">
            {items.map((item, i) => (
              <li key={item.rowId} className="grid grid-cols-1 gap-3 border-b border-dashed border-rule pb-4 sm:grid-cols-[1.3fr_1.2fr_1fr_auto] sm:items-end">
                <div className="space-y-2">
                  <Label htmlFor={fieldId(`in-${item.rowId}`)}>
                    {t.fixedName} {localDigits(i + 1, lang)}
                  </Label>
                  <Input
                    id={fieldId(`in-${item.rowId}`)}
                    className="h-11"
                    placeholder={t.placeholderFixedName}
                    value={item.name}
                    maxLength={60}
                    onChange={(e) => update(item.rowId, { name: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={fieldId(`ic-${item.rowId}`)}>{t.fixedCategory}</Label>
                  <CategoryPicker
                    id={fieldId(`ic-${item.rowId}`)}
                    t={t}
                    lang={lang}
                    categories={categories}
                    extraOptions={stagedOptions}
                    onCreate={stageCategory}
                    value={item.categoryKey}
                    onChange={(key) => update(item.rowId, { categoryKey: key })}
                    kind="expense"
                    nature="fixed"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={fieldId(`ie-${item.rowId}`)}>{t.fixedExpected}</Label>
                  <NumInput
                    id={fieldId(`ie-${item.rowId}`)}
                    lang={lang}
                    className="num h-11"
                    inputMode="decimal"
                    placeholder={t.placeholderFixedExpected}
                    value={item.expected}
                    onChange={(expected) => update(item.rowId, { expected })}
                  />
                </div>
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-11 text-ink-2"
                    disabled={items.length === 1}
                    onClick={() => setItems((xs) => xs.filter((x) => x.rowId !== item.rowId))}
                  >
                    <Trash2Icon aria-hidden />
                    <span>{t.removeItem}</span>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <FieldError id={errId("items")} text={errors.items} />
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full border-dashed sm:w-auto"
            onClick={() => setItems((xs) => [...xs, { rowId: nextRowId.current++, name: "", categoryKey: firstKey, expected: "" }])}
          >
            <PlusIcon aria-hidden />
            {t.addFixedItem}
          </Button>
        </section>
      )}

      <div className="space-y-3">
        <FieldError id={errId("form")} text={errors.form} />
        <div className="flex flex-col gap-2 sm:flex-row-reverse sm:justify-end">
          {step < 2 ? (
            <Button type="button" className="h-12 w-full text-base sm:w-auto sm:px-8" onClick={goNext}>
              {t.nextStep}
            </Button>
          ) : (
            <Button type="submit" disabled={busy} aria-busy={busy} className="h-12 w-full text-base sm:w-auto sm:px-8">
              {busy ? t.saving : t.finishSetup}
            </Button>
          )}
          {step > 0 && (
            <Button type="button" variant="outline" className="h-12 w-full sm:w-auto" disabled={busy} onClick={goBack}>
              {t.back}
            </Button>
          )}
          {step === 1 && (
            <Button
              type="button"
              variant="ghost"
              className="h-12 w-full text-ink-2 sm:w-auto"
              disabled={busy}
              onClick={() => { setChannelsSkipped(true); setStep(2); }}
            >
              {t.skipStep}
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}
