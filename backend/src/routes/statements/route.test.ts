import { Hono } from "hono";
import { expect, it } from "vitest";
import type { AppEnv } from "../../auth/middleware";
import { getDb, migrate } from "../../db/client";
import { createUser } from "../../db/repo";
import { statementsRoute } from "./route";

it("scopes statements to the active profile and validates the actual payment body", async () => {
  const db = await getDb(":memory:");
  await migrate(db);
  const first = await createUser(db, { name: "Mona", language: "ar", salary: 0, payDay: 25 });
  const second = await createUser(db, { name: "Adam", language: "en", salary: 0, payDay: 25 });
  let userId: number | null = null;
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("db", db);
    c.set("userId", userId);
    await next();
  });
  app.route("/api/statements", statementsRoute);
  const url = "/api/statements";
  expect((await app.request(url)).status).toBe(409);
  userId = first;
  const data = { amount: 500_000, dueDate: "2027-01-25", matches: [], fresh: 0, recorded: 0, debited: 0, requestId: "create" };
  const post = (path: string, body: unknown) => app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  expect((await post(url, { ...data, dueDate: "2026-02-30" })).status).toBe(400);
  expect((await post(url, data)).status).toBe(200);
  const response = await app.request(url);
  const { statements } = await response.json() as { statements: { id: number }[] };
  expect(statements).toHaveLength(1);
  const path = url + "/" + statements[0]?.id;
  expect((await post(path + "/pay", { amount: 500_000 })).status).toBe(400);
  userId = second;
  expect(await (await app.request(url)).json()).toEqual({ statements: [], eligible: [] });
  expect((await post(path + "/undo", {})).status).toBe(404);
  expect(await db.listStatements(first)).toHaveLength(1);
});
