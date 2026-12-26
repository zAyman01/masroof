import { PrismaPg } from "@prisma/adapter-pg";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { PrismaClient } from "../../../generated/prisma/client";
import type { AppEnv } from "../../auth/middleware";
import { createPrismaDb } from "../../db/prisma";
import { memorySettingsRoute } from "./memory-route";

// This suite requires a migrated, disposable PostgreSQL database. Never use DATABASE_URL.
const url = process.env.MASROOF_TEST_DATABASE_URL;

describe.skipIf(!url)("Settings personal memory PostgreSQL persistence", () => {
  it("persists CRUD, independent corrections, source removal and clearing across connections", async () => {
    const fixture = new PrismaClient({ adapter: new PrismaPg({ connectionString: url! }) });
    const users: number[] = [];
    let db = createPrismaDb(url!);
    try {
      const createUser = async () => {
        const user = await fixture.user.create({ data: { name: "Memory test", language: "en", salary: 0, payDay: 1 } });
        users.push(user.id);
        return user.id;
      };
      const owner = await createUser();
      const other = await createUser();
      const conversation = await fixture.conversation.create({ data: { userId: owner, channel: "web" } });
      const source = String(conversation.id);
      const app = new Hono<AppEnv>();
      app.use("*", async (c, next) => {
        c.set("db", db);
        c.set("userId", c.req.header("x-profile") === "other" ? other : owner);
        await next();
      });
      app.route("/memory", memorySettingsRoute);
      const request = (method: string, path = "", body?: unknown, profile = "owner") => app.request(`/memory${path}`, {
        method, headers: { "content-type": "application/json", "x-profile": profile },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const reload = async () => {
        await db.close();
        db = createPrismaDb(url!);
      };
      const create = async (text: string, profile = "owner") => {
        const response = await request("POST", "", { text }, profile);
        expect(response.status).toBe(200);
        return (await response.json() as { memory: { id: string } }).memory.id;
      };
      const read = async (profile = "owner") => {
        const response = await request("GET", "", undefined, profile);
        expect(response.status).toBe(200);
        return response.json();
      };

      const independent = await db.transaction((tx) => tx.personalMemoryStore.create(owner, {
        text: "Original", source: "explicit", conversationIds: [source],
      }));
      const dependent = await db.transaction((tx) => tx.personalMemoryStore.create(owner, {
        text: "Source only", source: "inferred", conversationIds: [source],
      }));
      const ownId = await create("Settings entry");
      const otherId = await create("Other profile", "other");
      await reload();
      expect(await read()).toMatchObject({ enabled: true, memories: expect.arrayContaining([
        expect.objectContaining({ id: independent.id, sources: [{ conversationId: source }] }),
        expect.objectContaining({ id: dependent.id, sources: [{ conversationId: source }] }),
        expect.objectContaining({ id: ownId, text: "Settings entry", source: "settings" }),
      ]) });
      expect((await request("PATCH", `/${independent.id}`, { text: "Forged" }, "other")).status).toBe(404);
      expect((await request("DELETE", `/${independent.id}`, undefined, "other")).status).toBe(404);
      expect((await request("PATCH", `/${independent.id}`, { text: "Corrected" })).status).toBe(200);
      expect((await request("DELETE", `/${ownId}`)).status).toBe(204);
      expect((await request("PATCH", "", { enabled: false })).status).toBe(200);
      await reload();
      const paused = await read() as { enabled: boolean; memories: { id: string }[] };
      expect(paused.memories.map((memory) => memory.id).sort()).toEqual([independent.id, dependent.id].sort());
      expect(paused).toMatchObject({ enabled: false, memories: expect.arrayContaining([
        expect.objectContaining({ id: independent.id, text: "Corrected", source: "settings", sources: [] }),
        expect.objectContaining({ id: dependent.id }),
      ]) });
      expect((await request("POST", "", { text: "Paused" })).status).toBe(409);
      await db.transaction(async (tx) => {
        await tx.personalMemoryStore.removeConversationSources(owner, source);
      });
      await reload();
      expect(await read()).toMatchObject({ enabled: false, memories: [
        expect.objectContaining({ id: independent.id, text: "Corrected", sources: [] }),
      ] });
      expect((await request("DELETE", "")).status).toBe(204);
      await reload();
      expect(await read()).toEqual({ enabled: false, memories: [] });
      expect(await read("other")).toMatchObject({ enabled: true, memories: [
        expect.objectContaining({ id: otherId, text: "Other profile" }),
      ] });
    } finally {
      await db.close();
      try {
        if (users.length) await fixture.user.deleteMany({ where: { id: { in: users } } });
      } finally {
        await fixture.$disconnect();
      }
    }
  }, 60_000);
});
