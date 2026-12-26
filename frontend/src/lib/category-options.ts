import type { Category } from "@masroof/domain/types";
import type { Lang } from "./i18n";

/** What client components need to know about a category. Custom ones carry `archived`. */
export type CategoryOption = Pick<Category, "key" | "nameAr" | "nameEn" | "kind" | "nature"> & {
  id: number;
  archived: boolean;
  /** True when this row belongs to the profile rather than the seeded list. */
  custom: boolean;
};

export function catName(c: Pick<Category, "nameAr" | "nameEn">, lang: Lang): string {
  return lang === "ar" ? c.nameAr : c.nameEn;
}

/** Active options for a picker: archived categories stay out of new records. */
export function activeCategories(categories: CategoryOption[], kind: "expense" | "income"): CategoryOption[] {
  return categories.filter((c) => c.kind === kind && !c.archived);
}

/** Keep a compatible selection, or choose an active category for the new type. */
export function categoryForType(categories: CategoryOption[], kind: "expense" | "income", current?: string): string {
  const selected = categories.find((c) => c.key === current && c.kind === kind);
  if (selected) return selected.key;
  const active = activeCategories(categories, kind);
  const preferred = kind === "income" ? "salary" : "other";
  return active.find((c) => c.key === preferred)?.key ?? active[0]?.key ?? "";
}
