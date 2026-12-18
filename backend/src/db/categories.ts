import { randomUUID } from "node:crypto";
import type { Category, Nature } from "@masroof/domain/types";
import { foldText } from "@masroof/domain/text";
import type { CategoryPatch, CategoryRow, Db, NewCategory } from "./types";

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

/**
 * Per-Db cache, one entry per owner. The seeded list ("seed") is shared; a profile's list is
 * cached under its id so one user's private categories can never be served to another.
 */
const categoryCache = new WeakMap<Db, Map<string, Promise<CategoryRow[]>>>();

const cacheKey = (userId?: number | null) => (userId === null || userId === undefined ? "seed" : `u${userId}`);

/** Insert any missing seed categories. Safe to call repeatedly. */
export async function seedCategories(db: Db): Promise<void> {
  await db.seedCategories();
  categoryCache.delete(db);
}

/** Drops cached lists after a write; the whole Db when no owner is named. */
export function invalidateCategories(db: Db, userId?: number | null): void {
  const cache = categoryCache.get(db);
  if (!cache) return;
  if (userId === null || userId === undefined) categoryCache.delete(db);
  else cache.delete(cacheKey(userId));
}

/**
 * Seeded categories plus the owner's own, archived included. Cached per Db and owner so hot
 * endpoints avoid repeated reads without ever mixing two profiles' category lists.
 */
export async function getCategories(db: Db, userId?: number | null): Promise<CategoryRow[]> {
  let cache = categoryCache.get(db);
  if (!cache) {
    cache = new Map();
    categoryCache.set(db, cache);
  }
  const key = cacheKey(userId);
  const cached = cache.get(key);
  if (cached) return cached;
  const load = db.listCategories(userId ?? undefined).then(
    (rows) => {
      if (rows.length === 0) cache.delete(key);
      return rows;
    },
    (err) => {
      cache.delete(key);
      throw err;
    },
  );
  cache.set(key, load);
  return load;
}

/** An opaque, globally unique key for a user-made category; never derived from its name. */
export function customCategoryKey(): string {
  return `custom_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
}

/**
 * Creates a category for one profile, or returns the existing one with the same kind and
 * folded name and restores it if it was archived. Names are the user's text in both
 * languages: they are never translated.
 */
export async function createCategory(
  db: Db,
  userId: number,
  input: { name: string; kind: "expense" | "income"; nature: Nature },
): Promise<CategoryRow> {
  const name = input.name.trim().replace(/\s+/g, " ");
  const match = (await getCategories(db, userId)).find(
    (c) => c.kind === input.kind && foldText(c.nameAr) === foldText(name),
  );
  if (match) {
    if (!match.archived) return match;
    const restored = await db.updateCategory(userId, match.id, { archived: false });
    invalidateCategories(db, userId);
    return restored ?? match;
  }
  const row = await db.createCategory({
    userId,
    key: customCategoryKey(),
    nameAr: name,
    nameEn: name,
    kind: input.kind,
    nature: input.nature,
  } satisfies NewCategory);
  invalidateCategories(db, userId);
  return row;
}

/** Renames, re-natures or archives one of the owner's own categories; seeded rows are refused. */
export async function updateCategory(
  db: Db,
  userId: number,
  id: number,
  patch: CategoryPatch,
): Promise<CategoryRow | null> {
  const row = await db.updateCategory(userId, id, patch);
  if (row) invalidateCategories(db, userId);
  return row;
}
