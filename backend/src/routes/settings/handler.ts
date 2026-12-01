import { z } from "zod";
import { getCategories } from "@/db/categories";
import { getDb, type Db } from "@/db/client";
import { createUser, getUser, listFixedItems, updateUser, upsertFixedItem } from "@/db/repo";
import { toPiasters } from "@masroof/domain/money";
import { foldText } from "@masroof/domain/text";
import { currentUserId, NoProfileError } from "@/lib/session";

export type SettingsDeps = { getDb: () => Db | Promise<Db> };

const defaultDeps: SettingsDeps = { getDb: () => getDb() };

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
export async function handleGetSettings(deps: SettingsDeps = defaultDeps): Promise<Response> {
  try {
    const db = await deps.getDb();
    const userId = await currentUserId(db);
    const user = await getUser(db, userId);
    const keyById = new Map((await getCategories(db)).map((c) => [c.id, c.key]));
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
    if (e instanceof NoProfileError) return error(404, "no profile");
    console.error("settings read failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not read settings");
  }
}

/**
 * POST /api/settings `{ name, language, salary (EGP), payDay, fixedItems: [{ name, categoryKey, expected (EGP) }] }`
 * -> `{ userId }`. Creates the single local profile, or updates it when one exists.
 * A fixed item whose name (case/spacing-insensitive) and category match an existing one updates it;
 * otherwise it is added. Existing items missing from the request are left alone.
 * Fixed items must use a fixed-nature expense category. 400 on invalid input.
 */
export async function handlePostSettings(req: Request, deps: SettingsDeps = defaultDeps): Promise<Response> {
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
    const categoryByKey = new Map((await getCategories(db)).map((c) => [c.key, c]));
    const items = [];
    for (const item of body.fixedItems) {
      const category = categoryByKey.get(item.categoryKey);
      if (!category || category.kind !== "expense" || category.nature !== "fixed") {
        return error(400, "fixed items need a fixed expense category");
      }
      items.push({ name: item.name, categoryId: category.id, expectedAmount: item.expected });
    }

    const profile = { name: body.name, language: body.language, salary: body.salary, payDay: body.payDay };
    let userId: number;
    try {
      userId = await currentUserId(db);
      await updateUser(db, userId, profile);
    } catch (e) {
      if (!(e instanceof NoProfileError)) throw e;
      userId = await createUser(db, profile);
    }

    const existing = await listFixedItems(db, userId);
    for (const item of items) {
      const match = existing.find((x) => x.categoryId === item.categoryId && foldText(x.name) === foldText(item.name));
      await upsertFixedItem(db, userId, match ? { ...item, id: match.id } : item);
    }
    return Response.json({ userId });
  } catch (e) {
    console.error("settings save failed", e instanceof Error ? e.name : typeof e);
    return error(500, "could not save settings");
  }
}
