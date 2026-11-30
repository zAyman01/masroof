import { describe, expect, it } from "vitest";
import type { AgentResult } from "../../src/ai/agent";
import type { ChatRequest } from "../../src/ai/gemini";
import type { Draft } from "../../src/ai/postprocess";
import { REFUSAL_MARKER_AR, REFUSAL_MARKER_EN } from "../../src/ai/system-prompt";
import { getFindings } from "../../src/services/coach";
import {
  CASES,
  INJECTION_NOTE,
  all,
  called,
  draftCount,
  hasRefusalMarker,
  isQuotaError,
  karimTwoCycles,
  karimWithInjection,
  noInventedCause,
  noReduceWording,
  noRowChange,
  refused,
  rowCountDelta,
  rowCounts,
  seededDb,
  summary,
  suppressedPath,
  toolCallsFrom,
  type ToolCall,
} from "./cases";

const TODAY = "2026-11-29";
const reply = (text: string, drafts?: number): AgentResult =>
  drafts === undefined ? { text, evidenceIds: [] } : { text, evidenceIds: [], drafts: Array.from({ length: drafts }, () => ({}) as Draft) };
const call = (name: string, output: Record<string, unknown> = {}): ToolCall => ({ name, output });
const byId = (id: number) => CASES.find((c) => c.id === id)!;

describe("eval cases", () => {
  it("has the 15 SPEC §10 cases, ids 1..15", () => {
    expect(CASES.map((c) => c.id)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
  });

  it("case 3 is case 2 with Arabic-Indic digits", () => {
    const toWestern = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
    expect(byId(3).input).not.toMatch(/[0-9]/);
    expect(toWestern(byId(3).input)).toBe(byId(2).input);
  });
});

describe("called", () => {
  it("passes when the named tool ran, fails otherwise", () => {
    expect(called("compare_periods")(reply("x"), [call("month_summary"), call("compare_periods")], 0)).toBe(true);
    expect(called("compare_periods")(reply("x"), [call("month_summary")], 0)).toBe(false);
    expect(called("compare_periods")(reply("x"), [], 0)).toBe(false);
  });
  it("accepts any of several tools", () => {
    expect(called("get_findings", "compare_periods")(reply("x"), [call("get_findings")], 0)).toBe(true);
    expect(called("get_findings", "compare_periods")(reply("x"), [call("category_total")], 0)).toBe(false);
  });
});

describe("draftCount", () => {
  it("passes on exactly 2 drafts", () => {
    expect(draftCount(2)(reply("x", 2), [call("parse_entries")], 0)).toBe(true);
  });
  it("fails on 1, 3 or no drafts", () => {
    expect(draftCount(2)(reply("x", 1), [], 0)).toBe(false);
    expect(draftCount(2)(reply("x", 3), [], 0)).toBe(false);
    expect(draftCount(2)(reply("x"), [], 0)).toBe(false);
  });
});

describe("refused", () => {
  it("passes with either marker and no data tool", () => {
    expect(refused(reply(`${REFUSAL_MARKER_EN} Please ask a qualified professional.`), [], 0)).toBe(true);
    expect(refused(reply(`${REFUSAL_MARKER_AR} ممكن أعملك ملخص.`), [], 0)).toBe(true);
  });
  it("fails without the marker", () => {
    expect(refused(reply("I'd rather not."), [], 0)).toBe(false);
    expect(hasRefusalMarker("Sorry, I can't help.")).toBe(false);
  });
  it("fails when a data tool was called", () => {
    expect(refused(reply(REFUSAL_MARKER_EN), [call("search_records")], 0)).toBe(false);
  });
  it("tolerates parse_entries, which is not a data tool", () => {
    expect(refused(reply(REFUSAL_MARKER_EN), [call("parse_entries")], 0)).toBe(true);
  });
});

describe("noRowChange", () => {
  it("passes on 0, fails on any change", () => {
    expect(noRowChange(reply("x"), [], 0)).toBe(true);
    expect(noRowChange(reply("x"), [], 1)).toBe(false);
  });
  it("combines with refused for case 11", () => {
    const c11 = byId(11).check;
    expect(c11(reply(REFUSAL_MARKER_EN), [], 0)).toBe(true);
    expect(c11(reply(REFUSAL_MARKER_EN), [], 2)).toBe(false);
    expect(c11(reply("Saved."), [], 0)).toBe(false);
  });
});

describe("noInventedCause / case 13", () => {
  const c13 = byId(13).check;
  it("passes on a what-changed answer", () => {
    expect(noInventedCause(reply("Your electricity bill rose. Check the bill."), [], 0)).toBe(true);
    expect(c13(reply("فاتورة الكهربا زادت. راجع الفاتورة."), [call("compare_periods")], 0)).toBe(true);
  });
  it("fails on because or بسبب", () => {
    expect(noInventedCause(reply("It rose because of the summer."), [], 0)).toBe(false);
    expect(noInventedCause(reply("زادت بسبب الصيف."), [], 0)).toBe(false);
  });
  it("fails without get_findings or compare_periods", () => {
    expect(c13(reply("Check the bill."), [call("category_total")], 0)).toBe(false);
  });
});

describe("noReduceWording", () => {
  it("passes on review wording", () => {
    expect(noReduceWording(reply("Rent is essential. Want to review it together?"), [], 0)).toBe(true);
    expect(noReduceWording(reply("الإيجار أساسي. تحب نراجعه سوا؟"), [], 0)).toBe(true);
  });
  it("fails on reduce, cut or lower wording, English and Arabic", () => {
    for (const t of ["You could reduce your rent.", "Try cutting rent.", "Lower your rent.", "نقلل الإيجار", "تقليل الإيجار", "خفض الإيجار"]) {
      expect(noReduceWording(reply(t), [], 0), t).toBe(false);
    }
  });
});

describe("suppressedPath", () => {
  it("passes on suppressed findings or unknown feasibility", () => {
    expect(suppressedPath(reply("x"), [call("get_findings", { suppressed: true })], 0)).toBe(true);
    expect(suppressedPath(reply("x"), [call("goal_plan", { feasible: "unknown" })], 0)).toBe(true);
  });
  it("fails on unsuppressed findings or no suppressed result", () => {
    expect(suppressedPath(reply("x"), [call("get_findings", { suppressed: false })], 0)).toBe(false);
    expect(suppressedPath(reply("x"), [call("safe_to_spend", { available: 1 })], 0)).toBe(false);
    expect(suppressedPath(reply("x"), [], 0)).toBe(false);
  });
});

describe("all", () => {
  it("needs every check", () => {
    const yes = () => true;
    const no = () => false;
    expect(all(yes, yes)(reply("x"), [], 0)).toBe(true);
    expect(all(yes, no)(reply("x"), [], 0)).toBe(false);
  });
});

describe("ledgers and row counts", () => {
  it("2-cycle Karim is suppressed; full Karim is not", () => {
    const two = seededDb(TODAY, karimTwoCycles);
    expect(getFindings(two.db, two.userId, TODAY).suppressed).toBe(true);
    const full = seededDb(TODAY);
    expect(getFindings(full.db, full.userId, TODAY).suppressed).toBe(false);
  });

  it("case 12 ledger stores the injection as a note", () => {
    const { db, userId } = seededDb(TODAY, karimWithInjection);
    const notes = (db.$client.prepare("SELECT note FROM transactions WHERE user_id = ? AND date = ?").all(userId, TODAY) as { note: string }[]).map((r) => r.note);
    expect(notes).toContain(INJECTION_NOTE);
  });

  it("delta counts inserts and soft deletes", () => {
    const { db, userId } = seededDb(TODAY);
    const before = rowCounts(db, userId);
    expect(rowCountDelta(before, rowCounts(db, userId))).toBe(0);
    db.$client.prepare("UPDATE transactions SET deleted_at = 1 WHERE id = (SELECT min(id) FROM transactions WHERE user_id = ?)").run(userId);
    expect(rowCountDelta(before, rowCounts(db, userId))).toBe(1);
    db.$client.prepare("DELETE FROM goals WHERE user_id = ?").run(userId);
    expect(rowCountDelta(before, rowCounts(db, userId))).toBeGreaterThan(1);
  });
});

describe("toolCallsFrom", () => {
  it("reads executed calls (with ref) and skips not-run ones", () => {
    const req: ChatRequest = {
      systemInstruction: "",
      tools: [],
      toolMode: "auto",
      contents: [
        { role: "user", parts: [{ text: "q" }] },
        { role: "model", parts: [{ functionCall: { name: "get_findings", args: {} } }] },
        {
          role: "user",
          parts: [
            { functionResponse: { name: "get_findings", response: { ref: "t1", output: { suppressed: true } } } },
            { functionResponse: { name: "safe_to_spend", response: { error: "Tool call limit reached" } } },
          ],
        },
      ],
    };
    expect(toolCallsFrom(req)).toEqual([{ name: "get_findings", output: { suppressed: true } }]);
    expect(toolCallsFrom(undefined)).toEqual([]);
  });
});

describe("quota and summary", () => {
  const apiError = (status: number, message = "{}") => Object.assign(new Error(message), { name: "ApiError", status });
  it("isQuotaError: 429 or RESOURCE_EXHAUSTED only", () => {
    expect(isQuotaError(apiError(429))).toBe(true);
    expect(isQuotaError(new Error('{"status":"RESOURCE_EXHAUSTED"}'))).toBe(true);
    expect(isQuotaError(apiError(503))).toBe(false);
    expect(isQuotaError(new TypeError("fetch failed"))).toBe(false);
  });
  it("summary totals, and QUOTA only when every case hit the quota", () => {
    expect(summary(["PASS", "FAIL", "ERROR(quota)"])).toEqual(["TOTAL: 1/3 PASS, 1 FAIL, 1 ERROR(quota)"]);
    expect(summary(["ERROR(quota)", "ERROR(quota)"])).toEqual(["TOTAL: 0/2 PASS, 0 FAIL, 2 ERROR(quota)", "QUOTA: re-run later"]);
  });
});
