import type { Category } from "@masroof/domain/types";
import type { Db } from "./types";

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

const categoryCache = new WeakMap<Db, Promise<Category[]>>();

/** Insert any missing seed categories. Safe to call repeatedly. */
export async function seedCategories(db: Db): Promise<void> {
  await db.seedCategories();
  categoryCache.delete(db);
}

/** All categories ordered by id. Cached per Db instance so hot endpoints avoid repeated static reads. */
export async function getCategories(db: Db): Promise<Category[]> {
  const cached = categoryCache.get(db);
  if (cached) return cached;
  const load = db.listCategories().then(
    (rows) => {
      if (rows.length === 0) categoryCache.delete(db);
      return rows;
    },
    (err) => {
      categoryCache.delete(db);
      throw err;
    },
  );
  categoryCache.set(db, load);
  return load;
}
