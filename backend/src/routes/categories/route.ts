import { Hono } from "hono";
import { getCategories } from "../../db/categories";
import { getDb } from "../../db/client";

export const categoriesRoute = new Hono();

categoriesRoute.get("/", async (c) => {
  const db = await getDb();
  const categories = await getCategories(db);
  return c.json({
    categories: categories.map(({ key, nameAr, nameEn, kind, nature }) => ({ key, nameAr, nameEn, kind, nature })),
  });
});
