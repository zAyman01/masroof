"use client";

import { useState } from "react";
import { ArrowLeftRightIcon, CheckIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { CategoryPicker } from "@/components/CategoryPicker";
import { LoadCard, LoadErrorCard } from "@/components/LoadCard";
import { MoveToInstallmentsSheet, type MovableFixedItem } from "@/components/channels/MoveToInstallmentsSheet";
import { NumInput } from "@/components/NumInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { activeCategories, type CategoryOption } from "@/lib/category-options";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import type { Dict, Lang } from "@/lib/i18n";
import { todayCairo } from "@/lib/today";
import { formatMoney } from "@masroof/domain/money";
import {
  apiErrorMessage,
  type SettingsDto,
  useCategoriesQuery,
  useDeleteFixedItemMutation,
  useSaveFixedItemMutation,
  useSettingsQuery,
} from "@/store/api";

type FixedItem = SettingsDto["fixedItems"][number];

/**
 * The monthly commitments: edit or remove an existing one, or add a new one.
 * Each row saves on its own, so a change here can never overwrite the profile
 * or the channels.
 */
export function FixedCostsPanel({ t, lang }: { t: Dict; lang: Lang }) {
  const { data: settingsData, isError, isFetching, refetch } = useSettingsQuery();
  const { data: categoriesData, isError: categoriesError, isFetching: categoriesFetching, refetch: refetchCategories } = useCategoriesQuery();
  const [moving, setMoving] = useState<MovableFixedItem | null>(null);

  if (!settingsData || !categoriesData) {
    if (!settingsData && isError && !isFetching) {
      return <LoadErrorCard message={t.loadFailed} retryLabel={t.retry} onRetry={() => void refetch()} />;
    }
    if (!categoriesData && categoriesError && !categoriesFetching) {
      return <LoadErrorCard message={t.loadFailed} retryLabel={t.retry} onRetry={() => void refetchCategories()} />;
    }
    return <LoadCard label={t.loadingFixedCosts} />;
  }

  const items = settingsData.fixedItems;
  const total = items.reduce((sum, item) => sum + item.expected, 0);
  return (
    <section className="space-y-4" aria-labelledby="fixed-costs-title">
      <div className="space-y-1">
        <h2 id="fixed-costs-title" className="font-display text-2xl font-bold">
          {t.fixedItems}
        </h2>
        <p className="text-sm text-ink-2">{t.fixedItemsManageHint}</p>
      </div>

      {items.length === 0 ? (
        <p className="border-y border-dashed border-rule py-4 font-hand text-xl text-ink-2">{t.noFixedCosts}</p>
      ) : (
        <>
          <ul className="space-y-3">
            {items.map((item) => (
              <FixedItemRow
                key={item.id}
                t={t}
                lang={lang}
                item={item}
                categories={categoriesData.categories}
                onMove={() => setMoving(item)}
              />
            ))}
          </ul>
          <p className="num text-sm text-ink-2">
            {t.fixedReservedTotal} <span className="font-semibold text-ink">{formatMoney(total, lang)}</span>
          </p>
        </>
      )}

      <NewFixedItem t={t} lang={lang} categories={categoriesData.categories} />

      {moving && (
        <MoveToInstallmentsSheet
          t={t}
          lang={lang}
          today={todayCairo()}
          cost={moving}
          categories={categoriesData.categories}
          onClose={() => setMoving(null)}
        />
      )}
    </section>
  );
}

function FixedItemRow({
  t,
  lang,
  item,
  categories,
  onMove,
}: {
  t: Dict;
  lang: Lang;
  item: FixedItem;
  categories: CategoryOption[];
  /** Opens the move of this one cost into an installment plan. */
  onMove: () => void;
}) {
  const [name, setName] = useState(item.name);
  const [categoryKey, setCategoryKey] = useState(item.categoryKey || activeCategories(categories, "expense")[0]?.key || "other");
  const [expected, setExpected] = useState(piastersToEgpText(item.expected));
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveFixedItem] = useSaveFixedItemMutation();
  const [deleteFixedItem] = useDeleteFixedItemMutation();
  const dirty = name.trim() !== item.name || categoryKey !== item.categoryKey || expected !== piastersToEgpText(item.expected);

  async function save() {
    if (!name.trim() || egpTextToPiasters(expected) === null) {
      setError(t.errFixedItem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await saveFixedItem({ id: item.id, name: name.trim(), categoryKey, expected: expected.replace(/\s+/g, "") }).unwrap();
      toast.success(t.fixedItemSaved);
    } catch (e) {
      setError(apiErrorMessage(e, t.saveFailed));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await deleteFixedItem(item.id).unwrap();
      toast.success(t.fixedItemDeleted);
    } catch (e) {
      setError(apiErrorMessage(e, t.saveFailed));
      setBusy(false);
    }
  }

  return (
    <li className="grid grid-cols-1 gap-3 border-b border-dashed border-rule pb-4 sm:grid-cols-[1.3fr_1.2fr_1fr_auto] sm:items-end">
      <div className="space-y-2">
        <Label htmlFor={`fixed-name-${item.id}`}>{t.fixedName}</Label>
        <Input id={`fixed-name-${item.id}`} className="h-11" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`fixed-cat-${item.id}`}>{t.fixedCategory}</Label>
        <CategoryPicker
          id={`fixed-cat-${item.id}`}
          t={t}
          lang={lang}
          categories={categories}
          value={categoryKey}
          onChange={setCategoryKey}
          kind="expense"
          nature="fixed"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`fixed-amount-${item.id}`}>{t.fixedExpected}</Label>
        <NumInput
          id={`fixed-amount-${item.id}`}
          lang={lang}
          className="num h-11"
          inputMode="decimal"
          value={expected}
          onChange={setExpected}
        />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" className="h-11" onClick={onMove}>
          <ArrowLeftRightIcon className="size-4" aria-hidden />
          {t.moveAction}
        </Button>
        <Button type="button" variant="outline" className="h-11" disabled={busy || !dirty} onClick={() => void save()}>
          <CheckIcon className="size-4" aria-hidden />
          {t.save}
        </Button>
        {confirming ? (
          <Button type="button" variant="destructive" className="h-11" disabled={busy} onClick={() => void remove()}>
            <Trash2Icon className="size-4" aria-hidden />
            {t.confirmDelete}
          </Button>
        ) : (
          <Button type="button" variant="ghost" className="h-11 text-ink-2" disabled={busy} onClick={() => setConfirming(true)}>
            <Trash2Icon className="size-4" aria-hidden />
            {t.removeItem}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive sm:col-span-4">
          {error}
        </p>
      )}
    </li>
  );
}

function NewFixedItem({
  t,
  lang,
  categories,
}: {
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
}) {
  const firstKey = activeCategories(categories, "expense")[0]?.key ?? "other";
  const [name, setName] = useState("");
  const [categoryKey, setCategoryKey] = useState(firstKey);
  const [expected, setExpected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveFixedItem] = useSaveFixedItemMutation();

  async function add() {
    if (!name.trim() || egpTextToPiasters(expected) === null) {
      setError(t.errFixedItem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await saveFixedItem({ name: name.trim(), categoryKey, expected: expected.replace(/\s+/g, "") }).unwrap();
      toast.success(t.fixedItemSaved);
      setName("");
      setExpected("");
    } catch (e) {
      setError(apiErrorMessage(e, t.saveFailed));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 border-t border-dashed border-rule pt-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.3fr_1.2fr_1fr_auto] sm:items-end">
        <div className="space-y-2">
          <Label htmlFor="new-fixed-name">{t.fixedName}</Label>
          <Input
            id="new-fixed-name"
            className="h-11"
            maxLength={60}
            placeholder={t.placeholderFixedName}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="new-fixed-cat">{t.fixedCategory}</Label>
          <CategoryPicker id="new-fixed-cat" t={t} lang={lang} categories={categories} value={categoryKey} onChange={setCategoryKey} kind="expense" nature="fixed" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="new-fixed-amount">{t.fixedExpected}</Label>
          <NumInput
            id="new-fixed-amount"
            lang={lang}
            className="num h-11"
            inputMode="decimal"
            placeholder={t.placeholderFixedExpected}
            value={expected}
            onChange={setExpected}
          />
        </div>
        <Button type="button" className="h-11" disabled={busy || !name.trim()} onClick={() => void add()}>
          <PlusIcon className="size-4" aria-hidden />
          {t.addFixedItem}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
