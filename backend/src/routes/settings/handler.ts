import { z } from "zod";
import { createCategory, getCategories, invalidateCategories } from "@/db/categories";
import { getDb, type Db } from "@/db/client";
import { createUserForAuthAccount, deleteFixedItem, getUser, listFixedItems, updateUser, upsertFixedItem } from "@/db/repo";
import { toPiasters } from "@masroof/domain/money";
import { foldText } from "@masroof/domain/text";

export type SettingsDeps = { getDb: () => Db | Promise<Db> };

export const defaultDeps: SettingsDeps = { getDb: () => getDb() };

const MAX_FIXED_ITEMS = 50;

/** EGP as a number or string ("12,500.50", "١٢٥٠٠") -> piasters. */
const egp = z.union([z.number(), z.string()]).transform((v, ctx) => {
  try {
    return toPiasters(v);
  } catch {
    ctx.addIssue({ code: "custom", message: "invalid EGP amount" });
    return z.NEVER;
  }
});

const bodySchema = z.object({
  name: z.string().trim().min(1).max(60),
  language: z.enum(["ar", "en"]),
  salary: egp,
  payDay: z.number().int().min(1).max(31),
  /** Categories made on the setup screen before a profile exists; fixedItems may use their `key`. */
  newCategories: z
    .array(
      z.object({
        key: z.string().min(1).max(60),
        name: z.string().trim().min(1).max(60),
        kind: z.enum(["expense", "income"]),
        nature: z.enum(["fixed", "variable"]),
      }),
    )
    .max(MAX_FIXED_ITEMS)
    .default([]),
  fixedItems: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(60),
        categoryKey: z.string().min(1).max(60),
        expected: egp.refine((p) => p > 0, "expected must be positive"),
      }),
    )
    .max(MAX_FIXED_ITEMS)
    .default([]),
});

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/**
 * GET /api/settings -> `{ name, language, salary, payDay, fixedItems: [{ id, name, categoryKey, expected }] }`
 * with money in piasters. 404 when no profile exists yet.
 */
export async function handleGetSettings(userId: number | null, deps: SettingsDeps = defaultDeps): Promise<Response> {
  if (userId === null) return error(404, "no profile");
  try {
    const db = await deps.getDb();
    const user = await getUser(db, userId);
    const keyById = new Map((await getCategories(db, userId)).map((c) => [c.id, c.key]));
    const fixedItems = (await listFixedItems(db, userId)).map((i) => ({
      id: i.id,
      name: i.name,
      categoryKey: keyById.get(i.categoryId) ?? "",
      expected: i.expectedAmount,
    }));
    return Response.json({
      name: user.name,
      language: user.language,
      salary: user.salary,
      payDay: user.payDay,
      fixedItems,
    });
  } catch (e) {
    console.error("settings read failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not read settings");
  }
}

/**
 * POST /api/settings `{ name, language, salary (EGP), payDay, fixedItems: [{ name, categoryKey, expected (EGP) }] }`
 * -> `{ userId }`. Creates the profile for this login (`viewer.authAccountId`) when it has none, else updates it.
 * Idempotent per login: a double submit never creates a second user.
 * A fixed item whose name (case/spacing-insensitive) and category match an existing one updates it;
 * otherwise it is added. Existing items missing from the request are left alone.
 * Fixed items must use a fixed-nature expense category. 400 on invalid input.
 */
/**
 * Saves for one login run one at a time, so a double submit cannot insert the same fixed item twice
 * (both would read the item list before either writes). In-process: the backend runs as one process.
 */
const saving = new Map<string, Promise<unknown>>();
function oneAtATime<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (saving.get(key) ?? Promise.resolve()).then(fn, fn);
  const settled = run.catch(() => {});
  saving.set(key, settled);
  void settled.then(() => {
    if (saving.get(key) === settled) saving.delete(key);
  });
  return run;
}

const languageSchema = z.object({
  language: z.enum(["ar", "en"]),
});

/**
 * PATCH /api/settings/language `{ language: "ar" | "en" }` -> `{ language }`.
 * Updates only the profile's language preference without requiring the rest of the settings form.
 * 404 when no profile exists yet; 400 on invalid input.
 */
export async function handlePatchLanguage(
  req: Request,
  viewer: { authAccountId: string; userId: number | null },
  deps: SettingsDeps = defaultDeps,
): Promise<Response> {
  if (viewer.userId === null) return error(404, "no profile");
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = languageSchema.safeParse(json);
  if (!parsed.success) return error(400, "invalid language");
  const { language } = parsed.data;
  const userId = viewer.userId;

  try {
    const db = await deps.getDb();
    await oneAtATime(viewer.authAccountId, async () => {
      const user = await getUser(db, userId);
      if (!user) throw new Error("missing user");
      await updateUser(db, userId, {
        name: user.name,
        language,
        salary: user.salary,
        payDay: user.payDay,
      });
    });
    return Response.json({ language });
  } catch (e) {
    console.error("language update failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not update language");
  }
}

export async function handlePostSettings(
  req: Request,
  viewer: { authAccountId: string; userId: number | null },
  deps: SettingsDeps = defaultDeps): Promise<Response> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return error(400, "invalid settings body");
  const body = parsed.data;

  try {
    const db = await deps.getDb();
    const knownCategories = new Map((await getCategories(db, viewer.userId)).map((c) => [c.key, c]));
    const stagedCategories = new Map(body.newCategories.map((c) => [c.key, c]));
    for (const item of body.fixedItems) {
      const known = knownCategories.get(item.categoryKey);
      const staged = stagedCategories.get(item.categoryKey);
      if ((known && known.kind !== "expense") || (!known && (!staged || staged.kind !== "expense"))) {
        return error(400, "fixed items need an expense category");
      }
    }

    const profile = { name: body.name, language: body.language, salary: body.salary, payDay: body.payDay };
    const userId = await oneAtATime(viewer.authAccountId, () =>
      db.transaction(async (tx) => {
        const id = viewer.userId ?? (await createUserForAuthAccount(tx, viewer.authAccountId, profile));
        await updateUser(tx, id, profile);
        // Staged categories become the new profile's own rows; their temporary keys map to ids.
        const stagedIds = new Map<string, number>();
        for (const staged of body.newCategories) {
          const created = await createCategory(tx, id, { name: staged.name, kind: staged.kind, nature: staged.nature });
          stagedIds.set(staged.key, created.id);
        }
        const existing = await listFixedItems(tx, id);
        for (const item of body.fixedItems) {
          const categoryId = stagedIds.get(item.categoryKey) ?? knownCategories.get(item.categoryKey)?.id;
          if (categoryId === undefined) throw new Error("unresolved fixed category");
          const row = { name: item.name, categoryId, expectedAmount: item.expected };
          const match = existing.find((x) => x.categoryId === categoryId && foldText(x.name) === foldText(item.name));
          await upsertFixedItem(tx, id, match ? { ...row, id: match.id } : row);
        }
        return id;
      }),
    );
    // The transaction wrote through its own handle; drop this Db's cached lists.
    invalidateCategories(db, userId);
    return Response.json({ userId });
  } catch (e) {
    console.error("settings save failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not save settings");
  }
}

const fixedItemSchema = z.strictObject({
  id: z.number().int().positive().optional(),
  name: z.string().trim().min(1).max(60),
  categoryKey: z.string().min(1).max(60),
  expected: egp.refine((p) => p > 0, "expected must be positive"),
});

/**
 * POST /api/settings/fixed-items `{ id?, name, categoryKey, expected (EGP) }` -> `{ id, fixedItem }`.
 * Upserts a single monthly fixed cost item for the current user.
 */
export async function handlePostFixedItem(
  req: Request,
  viewer: { authAccountId: string; userId: number | null },
  deps: SettingsDeps = defaultDeps,
): Promise<Response> {
  if (viewer.userId === null) return error(409, "no profile");
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = fixedItemSchema.safeParse(json);
  if (!parsed.success) return error(400, "invalid fixed item body");
  const item = parsed.data;
  const userId = viewer.userId;

  try {
    const db = await deps.getDb();
    const category = (await getCategories(db, userId)).find((c) => c.key === item.categoryKey);
    if (!category || category.kind !== "expense") {
      return error(400, "fixed items need an expense category");
    }
    const id = await oneAtATime(viewer.authAccountId, async () => {
      const existing = await listFixedItems(db, userId);
      if (item.id !== undefined) {
        if (!existing.some((x) => x.id === item.id)) return null;
        return upsertFixedItem(db, userId, { id: item.id, name: item.name, categoryId: category.id, expectedAmount: item.expected });
      }
      const match = existing.find((x) => x.categoryId === category.id && foldText(x.name) === foldText(item.name));
      return upsertFixedItem(
        db,
        userId,
        match
          ? { id: match.id, name: item.name, categoryId: category.id, expectedAmount: item.expected }
          : { name: item.name, categoryId: category.id, expectedAmount: item.expected },
      );
    });
    if (id === null) return error(404, "not found");
    return Response.json({ id, fixedItem: { id, name: item.name, categoryKey: category.key, expected: item.expected } });
  } catch (e) {
    console.error("fixed item save failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not save fixed item");
  }
}

/** DELETE /api/settings/fixed-items/:id -> `{ id }`. */
export async function handleDeleteFixedItem(
  rawId: string,
  viewer: { authAccountId: string; userId: number | null },
  deps: SettingsDeps = defaultDeps,
): Promise<Response> {
  if (!/^\d{1,15}$/.test(rawId)) return error(404, "not found");
  const id = Number(rawId);
  if (viewer.userId === null) return error(409, "no profile");
  const userId = viewer.userId;

  try {
    const db = await deps.getDb();
    const ok = await oneAtATime(viewer.authAccountId, () => deleteFixedItem(db, userId, id));
    if (!ok) return error(404, "not found");
    return Response.json({ id });
  } catch (e) {
    console.error("fixed item delete failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not delete fixed item");
  }
}

const profilePatchSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(60).optional(),
    salary: egp.optional(),
    payDay: z.number().int().min(1).max(31).optional(),
    language: z.enum(["ar", "en"]).optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), "at least one field required");

/**
 * PATCH /api/settings/profile `{ name?, salary?, payDay?, language? }` -> `{ name, language, salary, payDay }`.
 */
export async function handlePatchProfile(
  req: Request,
  viewer: { authAccountId: string; userId: number | null },
  deps: SettingsDeps = defaultDeps,
): Promise<Response> {
  if (viewer.userId === null) return error(409, "no profile");
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error(400, "invalid JSON");
  }
  const parsed = profilePatchSchema.safeParse(json);
  if (!parsed.success) return error(400, "invalid profile patch");
  const patch = parsed.data;
  const userId = viewer.userId;

  try {
    const db = await deps.getDb();
    const updated = await oneAtATime(viewer.authAccountId, async () => {
      const user = await getUser(db, userId);
      const next = {
        name: patch.name ?? user.name,
        language: patch.language ?? user.language,
        salary: patch.salary ?? user.salary,
        payDay: patch.payDay ?? user.payDay,
      };
      await updateUser(db, userId, next);
      return next;
    });
    return Response.json(updated);
  } catch (e) {
    console.error("profile update failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not update profile");
  }
}
