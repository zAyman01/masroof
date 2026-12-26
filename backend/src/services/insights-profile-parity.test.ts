import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import { getDb, migrate } from "../db/client";
import { generateKarim, loadLedger } from "../db/seed-data";
import { safeToSpend } from "@masroof/domain/formulas";
import { detectRecurring } from "@masroof/domain/recurring";
import { buildSnapshot } from "./ledger";
import { getFindings } from "./coach";
import { TOOLS } from "../ai/tools";
import { executeAgentAction } from "./actions";

const TODAY = new Date().toISOString().slice(0, 10);

describe("Insights and profile coverage (#74)", () => {
  it("insights figures match manual summaries", async () => {
    const db = await getDb(":memory:");
    await migrate(db);
    const userId = await loadLedger(db, generateKarim(TODAY), "owner");
    const app = createApp({ getDb: async () => db, verify: async () => ({ authAccountId: "owner" }) });
    const res = await app.request("/api/insights", { headers: { authorization: "Bearer owner" } });
    expect(res.status).toBe(200);
    const body = await res.json();
    const snapshot = await buildSnapshot(db, userId, body.today);
    const coach = await getFindings(db, userId, body.today);
    expect(body.suppressed).toBe(coach.suppressed);
    expect(body.findings.map((f: { key: string }) => f.key)).toEqual(coach.findings.map((f) => f.key));
    expect(body.targets).toEqual(coach.targets);
    expect(body.safePerDay).toBe(safeToSpend(snapshot).safePerDay);
    expect(body.recurring).toEqual(detectRecurring(snapshot));
    expect(body.categories).toHaveLength(Object.values(snapshot.categories).length);
  });

  it("confirmed language changes persist across entry points", async () => {
    const db = await getDb(":memory:");
    await migrate(db);
    const userId = await loadLedger(db, generateKarim(TODAY), "owner");
    const app = createApp({ getDb: async () => db, verify: async () => ({ authAccountId: "owner" }) });

    const patchRes = await app.request("/api/settings/language", {
      method: "PATCH",
      headers: { authorization: "Bearer owner", "content-type": "application/json" },
      body: JSON.stringify({ language: "en" }),
    });
    expect(patchRes.status).toBe(200);
    expect((await db.getUser(userId))?.language).toBe("en");

    await executeAgentAction(db, userId, { kind: "update_profile", language: "ar" } as any, new Date());
    expect((await db.getUser(userId))?.language).toBe("ar");
  });

  it("keeps password, Telegram and account deletion out of assistant tools", () => {
    const names = TOOLS.map((t) => t.name);
    expect(names).not.toContain("change_password");
    expect(names).not.toContain("link_telegram");
    expect(names).not.toContain("delete_account");
    expect(names).not.toContain("delete_profile");
  });

  it("keeps inaccessible profile data private", async () => {
    const db = await getDb(":memory:");
    await migrate(db);
    await loadLedger(db, generateKarim(TODAY), "owner");
    const app = createApp({ getDb: async () => db, verify: async (token) => ({ authAccountId: token }) });
    const res = await app.request("/api/insights", { headers: { authorization: "Bearer other" } });
    expect([401, 404, 409]).toContain(res.status);
    const profileRes = await app.request("/api/settings", { headers: { authorization: "Bearer other" } });
    expect([401, 404, 409]).toContain(profileRes.status);
  });
});
