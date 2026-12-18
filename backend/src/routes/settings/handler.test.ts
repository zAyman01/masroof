import { beforeEach, describe, expect, it } from "vitest";
import { getDb, migrate, type Db } from "@/db/client";
import { countRows, getUser, listFixedItems } from "@/db/repo";
import {
  handleDeleteFixedItem,
  handleGetSettings,
  handlePatchLanguage,
  handlePatchProfile,
  handlePostFixedItem,
  handlePostSettings,
  type SettingsDeps,
} from "./handler";

let db: Db;
const deps = (): SettingsDeps => ({ getDb: () => db });
const newLogin = { authAccountId: "auth-a", userId: null };

function post(body: unknown): Request {
  return new Request("http://localhost/api/settings", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const profile = {
  name: "Mona",
  language: "ar",
  salary: "12,500.50",
  payDay: 25,
  fixedItems: [
    { name: "Rent", categoryKey: "rent", expected: 4000 },
    { name: "Internet", categoryKey: "internet_mobile", expected: "250" },
  ],
};

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
});

describe("/api/settings", async () => {
  it("GET is 404 with no profile", async () => {
    expect((await handleGetSettings(null, deps())).status).toBe(404);
  });

  it("POST creates the profile and GET returns it in piasters", async () => {
    const res = await handlePostSettings(post(profile), newLogin, deps());
    expect(res.status).toBe(200);
    const { userId } = await res.json();
    expect(await getUser(db, userId)).toMatchObject({ name: "Mona", salary: 1_250_050, payDay: 25 });

    const got = await handleGetSettings(userId, deps());
    expect(got.status).toBe(200);
    const body = await got.json();
    expect(body).toMatchObject({ name: "Mona", language: "ar", salary: 1_250_050, payDay: 25 });
    expect(body.fixedItems).toMatchObject([
      { name: "Rent", categoryKey: "rent", expected: 400_000 },
      { name: "Internet", categoryKey: "internet_mobile", expected: 25_000 },
    ]);
  });

  it("POST again updates the same profile without duplicating fixed items", async () => {
    const { userId } = await (await handlePostSettings(post(profile), newLogin, deps())).json();
    const res = await handlePostSettings(
      post({ ...profile, name: "Mona K", salary: 13000, payDay: 28, fixedItems: [{ name: "rent", categoryKey: "rent", expected: 4500 }] }),
      { authAccountId: "auth-a", userId },
      deps(),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).userId).toBe(userId);
    expect(await getUser(db, userId)).toMatchObject({ name: "Mona K", salary: 1_300_000, payDay: 28 });
    const items = await listFixedItems(db, userId);
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.name === "Rent" || i.name === "rent")?.expectedAmount).toBe(450_000);
  });

  it.each([
    ["payDay 0", { payDay: 0 }],
    ["payDay 32", { payDay: 32 }],
    ["payDay 1.5", { payDay: 1.5 }],
    ["bad language", { language: "fr" }],
    ["empty name", { name: "  " }],
    ["negative salary", { salary: -1 }],
    ["salary not a number", { salary: "abc" }],
    ["unknown fixed category", { fixedItems: [{ name: "x", categoryKey: "nope", expected: 1 }] }],
    ["income category as fixed item", { fixedItems: [{ name: "x", categoryKey: "salary", expected: 1 }] }],
    ["zero expected", { fixedItems: [{ name: "x", categoryKey: "rent", expected: 0 }] }],
  ])("POST rejects %s with 400", async (_name, over) => {
    const res = await handlePostSettings(post({ ...profile, ...over }), newLogin, deps());
    expect(res.status).toBe(400);
    expect(await countRows(db, "users")).toBe(0);
  });

  it("POST rejects invalid JSON with 400", async () => {
    const req = new Request("http://localhost/api/settings", { method: "POST", body: "{" });
    expect((await handlePostSettings(req, newLogin, deps())).status).toBe(400);
  });

  it("first POST for a new login creates one user; second updates it", async () => {
    const r1 = await handlePostSettings(post(profile), newLogin, deps());
    const { userId } = await r1.json();
    const r2 = await handlePostSettings(post({ ...profile, name: "Mona 2" }), { authAccountId: "auth-a", userId }, deps());
    expect(r2.status).toBe(200);
    expect(await countRows(db, "users")).toBe(1);
    expect((await getUser(db, userId)).name).toBe("Mona 2");
  });

  it("two parallel first POSTs leave one user", async () => {
    await Promise.all([
      handlePostSettings(post(profile), newLogin, deps()),
      handlePostSettings(post(profile), newLogin, deps()),
    ]);
    expect(await countRows(db, "users")).toBe(1);
    expect(await countRows(db, "fixedItems")).toBe(profile.fixedItems.length);
  });

  it("PATCH /language updates only language for an existing profile", async () => {
    const { userId } = await (await handlePostSettings(post(profile), newLogin, deps())).json();
    const res = await handlePatchLanguage(
      new Request("http://localhost/api/settings/language", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ language: "en" }),
      }),
      { authAccountId: "auth-a", userId },
      deps(),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ language: "en" });
    expect(await getUser(db, userId)).toMatchObject({ name: "Mona", language: "en", salary: 1_250_050, payDay: 25 });
  });

  it("PATCH /language returns 404 before setup and 400 on invalid language", async () => {
    const r404 = await handlePatchLanguage(
      new Request("http://localhost/api/settings/language", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ language: "en" }),
      }),
      newLogin,
      deps(),
    );
    expect(r404.status).toBe(404);

    const { userId } = await (await handlePostSettings(post(profile), newLogin, deps())).json();
    const r400 = await handlePatchLanguage(
      new Request("http://localhost/api/settings/language", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ language: "fr" }),
      }),
      { authAccountId: "auth-a", userId },
      deps(),
    );
    expect(r400.status).toBe(400);
  });

  it("POST /fixed-items upserts a single fixed item; any expense category is allowed", async () => {
    const { userId } = await (await handlePostSettings(post(profile), newLogin, deps())).json();
    const ok = await handlePostFixedItem(
      new Request("http://localhost/api/settings/fixed-items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Rent", categoryKey: "rent", expected: 4800 }),
      }),
      { authAccountId: "auth-a", userId },
      deps(),
    );
    expect(ok.status).toBe(200);
    expect((await listFixedItems(db, userId)).find((x) => x.name === "Rent")?.expectedAmount).toBe(480_000);

    // A commitment is fixed because it is a fixed item, not because its category was seeded fixed.
    const variable = await handlePostFixedItem(
      new Request("http://localhost/api/settings/fixed-items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Food plan", categoryKey: "groceries", expected: 500 }),
      }),
      { authAccountId: "auth-a", userId },
      deps(),
    );
    expect(variable.status).toBe(200);

    const bad = await handlePostFixedItem(
      new Request("http://localhost/api/settings/fixed-items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Salary", categoryKey: "salary", expected: 500 }),
      }),
      { authAccountId: "auth-a", userId },
      deps(),
    );
    expect(bad.status).toBe(400);
  });

  it("PATCH /profile updates salary, payDay, name, or language", async () => {
    const { userId } = await (await handlePostSettings(post(profile), newLogin, deps())).json();
    const res = await handlePatchProfile(
      new Request("http://localhost/api/settings/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ salary: "15,000", payDay: 1, language: "en" }),
      }),
      { authAccountId: "auth-a", userId },
      deps(),
    );
    expect(res.status).toBe(200);
    expect(await getUser(db, userId)).toMatchObject({ name: "Mona", salary: 1_500_000, payDay: 1, language: "en" });
  });

  it("POST /fixed-items updates by id and DELETE /fixed-items/:id removes owned item", async () => {
    const { userId } = await (await handlePostSettings(post(profile), newLogin, deps())).json();
    const rent = (await listFixedItems(db, userId)).find((x) => x.name === "Rent")!;
    const renamed = await handlePostFixedItem(
      new Request("http://localhost/api/settings/fixed-items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: rent.id, name: "Home Rent", categoryKey: "rent", expected: 4500 }),
      }),
      { authAccountId: "auth-a", userId },
      deps(),
    );
    expect(renamed.status).toBe(200);
    expect((await listFixedItems(db, userId)).find((x) => x.id === rent.id)).toMatchObject({
      name: "Home Rent",
      expectedAmount: 450_000,
    });

    const del = await handleDeleteFixedItem(String(rent.id), { authAccountId: "auth-a", userId }, deps());
    expect(del.status).toBe(200);
    expect((await listFixedItems(db, userId)).some((x) => x.id === rent.id)).toBe(false);
    expect((await handleDeleteFixedItem(String(rent.id), { authAccountId: "auth-a", userId }, deps())).status).toBe(404);
  });
});
