"use client";

import { useId, useState } from "react";
import { PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { activeCategories, catName, type CategoryOption } from "@/lib/category-options";
import type { Dict, Lang } from "@/lib/i18n";
import { useCreateCategoryMutation } from "@/store/api";

const NEW = "__new";
const NAME_MAX = 60;

/**
 * A category select with an inline "new category" flow. Creating one goes through `onCreate`
 * when a screen has to stage it (setup before the profile exists), otherwise through the API.
 * Archived categories are never offered, but the current value stays visible when it is one.
 */
export function CategoryPicker({
  id,
  t,
  lang,
  categories,
  value,
  onChange,
  kind,
  nature,
  disabled = false,
  extraOptions = [],
  onCreate,
}: {
  id?: string;
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
  value: string;
  onChange: (key: string) => void;
  kind: "expense" | "income";
  nature: "fixed" | "variable";
  disabled?: boolean;
  /** Options that exist only on this screen (staged categories before the first save). */
  extraOptions?: CategoryOption[];
  /** Stages the category instead of calling the API; returns the option the picker selects. */
  onCreate?: (input: { name: string; kind: "expense" | "income"; nature: "fixed" | "variable" }) => CategoryOption;
}) {
  const ids = useId();
  const [createCategory] = useCreateCategoryMutation();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options: CategoryOption[] = [];
  const seen = new Set<string>();
  for (const c of [...activeCategories(categories, kind), ...extraOptions.filter((x) => x.kind === kind && !x.archived)]) {
    if (seen.has(c.key)) continue;
    seen.add(c.key);
    options.push(c);
  }
  // Editing an old record whose category was archived: keep it selectable rather than blank.
  const current = !seen.has(value) ? categories.find((c) => c.key === value) : undefined;
  if (current) options.unshift(current);

  async function add() {
    const trimmed = name.trim().replace(/\s+/g, " ");
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (onCreate) {
        const option = onCreate({ name: trimmed, kind, nature });
        onChange(option.key);
      } else {
        const res = await createCategory({ name: trimmed, kind, nature }).unwrap();
        onChange(res.category.key);
      }
      setName("");
      setCreating(false);
    } catch {
      setError(t.categoryCreateFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <NativeSelect
        id={id}
        value={creating ? NEW : value}
        disabled={disabled || busy}
        onChange={(e) => {
          if (e.target.value === NEW) {
            setCreating(true);
            setError(null);
            return;
          }
          setCreating(false);
          onChange(e.target.value);
        }}
      >
        {options.map((c) => (
          <option key={c.key} value={c.key}>
            {catName(c, lang)}
            {c.archived ? ` (${t.categoryArchivedTag})` : ""}
          </option>
        ))}
        {!disabled && <option value={NEW}>{`＋ ${t.newCategory}`}</option>}
      </NativeSelect>

      {creating && (
        <div className="flex gap-2">
          <Input
            id={`${ids}-name`}
            value={name}
            maxLength={NAME_MAX}
            placeholder={t.categoryNamePlaceholder}
            aria-label={t.categoryNamePlaceholder}
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void add();
              }
            }}
          />
          <Button type="button" variant="outline" className="h-11 shrink-0" disabled={busy || !name.trim()} onClick={() => void add()}>
            <PlusIcon className="size-4" aria-hidden />
            {t.addCategory}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
