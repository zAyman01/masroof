"use client";

import { useState } from "react";
import { ArchiveIcon, ArchiveRestoreIcon, CheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { CategoryOption } from "@/lib/category-options";
import type { Dict } from "@/lib/i18n";
import { useUpdateCategoryMutation } from "@/store/api";

/**
 * The profile's own categories: rename, change nature, archive or restore. Seeded categories
 * are not listed because they cannot change. Archiving keeps history and the ledger filter.
 */
export function CategoryManager({ t, categories }: { t: Dict; categories: CategoryOption[] }) {
  const [updateCategory] = useUpdateCategoryMutation();
  const custom = categories.filter((c) => c.custom);
  if (custom.length === 0) return null;

  return (
    <section className="space-y-4" aria-labelledby="category-manager-title">
      <div className="space-y-1">
        <h2 id="category-manager-title" className="font-display text-2xl font-bold">
          {t.manageCategories}
        </h2>
      </div>
      <ul className="space-y-3">
        {custom.map((c) => (
          <CategoryRow key={c.id} category={c} t={t} onSave={(patch) => void updateCategory({ id: c.id, ...patch })} />
        ))}
      </ul>
    </section>
  );
}

function CategoryRow({
  category,
  t,
  onSave,
}: {
  category: CategoryOption;
  t: Dict;
  onSave: (patch: { name?: string; nature?: "fixed" | "variable"; archived?: boolean }) => void;
}) {
  const [name, setName] = useState(category.nameAr);
  const [nature, setNature] = useState(category.nature);
  const dirty = name.trim() !== category.nameAr || nature !== category.nature;

  return (
    <li className="grid gap-3 border-b border-dashed border-rule pb-4 sm:grid-cols-[1.4fr_1fr_auto] sm:items-end">
      <div className="space-y-2">
        <Input
          aria-label={`${t.fixedCategory} ${category.nameAr}`}
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <NativeSelect
        aria-label={`${t.filterNature} ${category.nameAr}`}
        value={nature}
        onChange={(e) => setNature(e.target.value as "fixed" | "variable")}
      >
        <option value="fixed">{t.tagFixed}</option>
        <option value="variable">{t.tagVariable}</option>
      </NativeSelect>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-11"
          disabled={!dirty || !name.trim()}
          onClick={() => onSave({ name: name.trim(), nature })}
        >
          <CheckIcon className="size-4" aria-hidden />
          {t.categorySave}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-11"
          onClick={() => onSave({ archived: !category.archived })}
        >
          {category.archived ? <ArchiveRestoreIcon className="size-4" aria-hidden /> : <ArchiveIcon className="size-4" aria-hidden />}
          {category.archived ? `${t.categoryRestore} (${t.categoryArchivedTag})` : t.categoryArchive}
        </Button>
      </div>
    </li>
  );
}
