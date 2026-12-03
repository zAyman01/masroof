import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { getCategories } from "../../db/categories";

export const categoriesRoute = new Hono<AppEnv>();

categoriesRoute.get("/", async (c) => {
  const categories = await getCategories(c.var.db);
  c.header("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
  return c.json({
    categories: categories.map(({ key, nameAr, nameEn, kind, nature }) => ({ key, nameAr, nameEn, kind, nature })),
  });
});
