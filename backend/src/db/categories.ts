import { asc } from "drizzle-orm";
import type { Category } from "../domain/types";
import type { Db } from "./client";
import { categories } from "./schema";

type SeedCategory = Omit<Category, "id">;

/** Seed categories from SPEC §5. Keys are stable identifiers; ids are assigned by the database. */
export const SEED_CATEGORIES: readonly SeedCategory[] = [
  { key: "rent", nameAr: "الإيجار", nameEn: "Rent", kind: "expense", nature: "fixed", essential: true },
  { key: "electricity", nameAr: "الكهرباء", nameEn: "Electricity", kind: "expense", nature: "fixed", essential: true },
  { key: "water", nameAr: "المياه", nameEn: "Water", kind: "expense", nature: "fixed", essential: true },
  { key: "gas", nameAr: "الغاز", nameEn: "Gas", kind: "expense", nature: "fixed", essential: true },
  { key: "education", nameAr: "التعليم", nameEn: "Education", kind: "expense", nature: "fixed", essential: true },
  { key: "internet_mobile", nameAr: "الإنترنت والموبايل", nameEn: "Internet & Mobile", kind: "expense", nature: "fixed", essential: false },
  { key: "subscriptions", nameAr: "الاشتراكات", nameEn: "Subscriptions", kind: "expense", nature: "fixed", essential: false },
  { key: "groceries", nameAr: "البقالة", nameEn: "Groceries", kind: "expense", nature: "variable", essential: true },
  { key: "health", nameAr: "الصحة", nameEn: "Health", kind: "expense", nature: "variable", essential: true },
  { key: "transport_fuel", nameAr: "المواصلات والوقود", nameEn: "Transport & Fuel", kind: "expense", nature: "variable", essential: false },
  { key: "eating_out", nameAr: "الأكل بره", nameEn: "Eating Out", kind: "expense", nature: "variable", essential: false },
  { key: "coffee_snacks", nameAr: "قهوة وسناكس", nameEn: "Coffee & Snacks", kind: "expense", nature: "variable", essential: false },
  { key: "shopping", nameAr: "التسوق", nameEn: "Shopping", kind: "expense", nature: "variable", essential: false },
  { key: "other", nameAr: "أخرى", nameEn: "Other", kind: "expense", nature: "variable", essential: false },
  { key: "salary", nameAr: "المرتب", nameEn: "Salary", kind: "income", nature: "fixed", essential: false },
  { key: "other_income", nameAr: "دخل آخر", nameEn: "Other Income", kind: "income", nature: "variable", essential: false },
];

/** Insert any missing seed categories. Safe to call repeatedly. */
export function seedCategories(db: Db): void {
  db.insert(categories).values([...SEED_CATEGORIES]).onConflictDoNothing({ target: categories.key }).run();
}

/** All categories ordered by id. Callers build key -> id maps from this. */
export function getCategories(db: Db): Category[] {
  return db.select().from(categories).orderBy(asc(categories.id)).all();
}
