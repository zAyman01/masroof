import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../auth/middleware";
import { createCategory, getCategories, updateCategory } from "../../db/categories";
import type { CategoryRow } from "../../db/types";

export const categoriesRoute = new Hono<AppEnv>();

/** What the interface needs: ownership is implied by the request, so only the flags are exposed. */
function categoryDto(c: CategoryRow) {
  return {
    id: c.id,
    key: c.key,
    nameAr: c.nameAr,
    nameEn: c.nameEn,
    kind: c.kind,
    nature: c.nature,
    archived: c.archived,
    custom: c.userId !== null,
  };
}

categoriesRoute.get("/", async (c) => {
  const categories = await getCategories(c.var.db, c.var.userId);
  return c.json({ categories: categories.map(categoryDto) });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(["expense", "income"]),
  nature: z.enum(["fixed", "variable"]).optional(),
});

/** POST /api/categories `{ name, kind, nature? }` -> 201 `{ category }` (or the existing match). */
categoriesRoute.post("/", async (c) => {
  const userId = c.var.userId;
  if (userId === null) return c.json({ error: "no profile" }, 409);
  let json: unknown;
  try {
    json = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON" }, 400);
  }
  const parsed = createSchema.safeParse(json);
  if (!parsed.success) return c.json({ error: "invalid category" }, 400);
  const { name, kind, nature } = parsed.data;
  try {
    const category = await createCategory(c.var.db, userId, { name, kind, nature: nature ?? "variable" });
    return c.json({ category: categoryDto(category) }, 201);
  } catch (e) {
    console.error("category create failed", e instanceof Error ? e.name : typeof e);
    return c.json({ error: "could not create category" }, 500);
  }
});

const patchSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    nature: z.enum(["fixed", "variable"]).optional(),
    archived: z.boolean().optional(),
  })
  .refine((p) => p.name !== undefined || p.nature !== undefined || p.archived !== undefined, "empty patch");

/**
 * PATCH /api/categories/:id `{ name?, nature?, archived? }` -> `{ category }`.
 * Only the profile's own categories can change; the seeded list is immutable.
 */
categoriesRoute.patch("/:id", async (c) => {
  const userId = c.var.userId;
  if (userId === null) return c.json({ error: "no profile" }, 409);
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: "invalid id" }, 400);
  let json: unknown;
  try {
    json = await c.req.json();
  } catch {
    return c.json({ error: "invalid JSON" }, 400);
  }
  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) return c.json({ error: "invalid category patch" }, 400);
  const { name, nature, archived } = parsed.data;
  try {
    const existing = await c.var.db.getCategory(id);
    if (!existing || existing.userId !== userId) return c.json({ error: "category not found" }, 404);
    // Records keep the nature they were reported with; the new one applies from now on.
    if (nature !== undefined && nature !== existing.nature) await c.var.db.pinCategoryNature(userId, id, existing.nature);
    const category = await updateCategory(c.var.db, userId, id, {
      ...(name !== undefined ? { nameAr: name, nameEn: name } : {}),
      ...(nature !== undefined ? { nature } : {}),
      ...(archived !== undefined ? { archived } : {}),
    });
    if (!category) return c.json({ error: "category not found" }, 404);
    return c.json({ category: categoryDto(category) });
  } catch (e) {
    console.error("category update failed", e instanceof Error ? e.name : typeof e);
    return c.json({ error: "could not update category" }, 500);
  }
});
