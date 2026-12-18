"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { CategoryPicker } from "@/components/CategoryPicker";
import { FieldError } from "@/components/FieldError";
import { IncomeSplitEditor, type IncomeSplitDestination, type IncomeSplitMode } from "@/components/IncomeSplitEditor";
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
import { useCreateSpendingChannelsMutation, useSaveSettingsMutation, useUpdateProfileLanguageMutation } from "@/store/api";

const CHANNEL_KIND_PRESETS = ["Payroll card", "Cash", "Spending", "Savings"] as const;
/** Every user has a source: the card/cash their salary lands on. New setups start here. */
const DEFAULT_SOURCE_KIND = "Payroll card";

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
  categories,
}: {
  t: Dict;
  lang: Lang;
  initial: SetupInitial | null;
  categories: CategoryOption[];
}) {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const ids = useId();
  const firstKey = activeCategories(categories, "expense")[0]?.key ?? "other";
  const [name, setName] = useState(initial?.name ?? "");
  const [language, setLanguage] = useState<Lang>(initial?.language ?? lang);
  const [salary, setSalary] = useState(initial?.salary ?? "");
  const [payDay, setPayDay] = useState(initial?.payDay ?? "");
  // Categories typed on this screen before a profile exists: they are created by the first save.
  const [stagedCategories, setStagedCategories] = useState<
    { key: string; name: string; kind: "expense" | "income"; nature: "fixed" | "variable" }[]
  >([]);
  const nextStagedKey = useRef(0);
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
  const [saveSettings] = useSaveSettingsMutation();
  const [updateProfileLanguage] = useUpdateProfileLanguageMutation();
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

  function onLanguageSelect(l: Lang) {
    if (l === language) return;
    setLanguage(l);
    setErrors((e) => ({ ...e, form: undefined }));
    // The dictionaries are already in the bundle: switch now, no request, no reload.
    writeLangCookie(l);
    dispatch(setLang(l));
    applyLang(l);
    // A saved profile also remembers the choice, for emails and other devices. The cookie
    // already drives this screen, so a failure is not worth blocking the switch.
    if (initial) void updateProfileLanguage({ language: l }).unwrap().catch(() => undefined);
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
      const incomeReceivingChannelKindName = kindNameForKey(effectiveIncomeSourceKey) || DEFAULT_SOURCE_KIND;
      await createSpendingChannels({ kindNames: channelKinds, incomeReceivingChannelKindName, incomeSplit }).unwrap();
      writeLangCookie(language);
      toast.success(t.setupSaved);
      const destination = incomeSplit ? "/channels" : "/dashboard";
      router.push(destination);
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
          <NumInput
            id={fieldId("salary")}
            lang={lang}
            className="num h-11"
            inputMode="decimal"
            placeholder={t.placeholderSalary}
            value={salary}
            onChange={setSalary}
            aria-invalid={!!errors.salary}
            aria-describedby={errors.salary ? errId("salary") : undefined}
          />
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
                <CategoryPicker
                  id={fieldId(`ic-${item.rowId}`)}
                  t={t}
                  lang={lang}
                  categories={categories}
                  extraOptions={stagedOptions}
                  onCreate={initial ? undefined : stageCategory}
                  value={item.categoryKey}
                  onChange={(key) => update(item.rowId, { categoryKey: key })}
                  kind="expense"
                  nature="fixed"
                  disabled={item.saved}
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
