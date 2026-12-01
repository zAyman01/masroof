import type { Category } from "@masroof/domain/types";
import type { Lang } from "./i18n";

/** What client components need to know about a category. */
export type CategoryOption = Pick<Category, "key" | "nameAr" | "nameEn" | "kind" | "nature">;

export function toOptions(categories: Category[]): CategoryOption[] {
  return categories.map(({ key, nameAr, nameEn, kind, nature }) => ({ key, nameAr, nameEn, kind, nature }));
}

export function catName(c: Pick<Category, "nameAr" | "nameEn">, lang: Lang): string {
  return lang === "ar" ? c.nameAr : c.nameEn;
}
