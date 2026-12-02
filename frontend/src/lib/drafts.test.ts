import { describe, expect, it } from "vitest";
import type { Draft } from "@/lib/drafts";
import {
  buildEntriesPayload,
  computeCorrected,
  dateInRange,
  liveFlags,
  egpTextToPiasters,
  flagField,
  flagReasonKey,
  formToDraft,
  parseErrorAction,
  piastersToEgpText,
} from "./drafts";
import { DICTS } from "./i18n";

const draft = (over: Partial<Draft>): Draft => ({
  draftId: "d0",
  amount: 25_000,
  type: "expense",
  categoryKey: "transport_fuel",
  merchantNorm: "بنزين",
  note: "",
  date: "2026-11-30",
  confidence: 0.9,
  flags: [],
  ...over,
});

describe("egpTextToPiasters", () => {
  it("accepts Latin and Arabic-Indic digits with separators", () => {
    expect(egpTextToPiasters("250")).toBe(25_000);
    expect(egpTextToPiasters("١٬٢٥٠")).toBe(125_000);
    expect(egpTextToPiasters("1,250")).toBe(125_000);
    expect(egpTextToPiasters("99.5")).toBe(9_950);
    expect(egpTextToPiasters("٩٩٫٥")).toBe(9_950);
  });
  it("rejects empty, zero, negative and junk", () => {
    for (const bad of ["", "0", "-5", "abc", "1.234"]) expect(egpTextToPiasters(bad)).toBeNull();
  });
});

describe("piastersToEgpText", () => {
  it("round-trips whole and fractional pounds", () => {
    expect(piastersToEgpText(25_000)).toBe("250");
    expect(piastersToEgpText(9_950)).toBe("99.50");
    expect(piastersToEgpText(5)).toBe("0.05");
    expect(piastersToEgpText(0)).toBe("");
  });
});

describe("flags", () => {
  it("maps every flag to a reason that exists in both languages", () => {
    for (const f of ["amount_invalid", "date_out_of_range", "possible_duplicate", "low_confidence"] as const) {
      const key = flagReasonKey(f);
      expect(DICTS.ar[key]).toBeTruthy();
      expect(DICTS.en[key]).toBeTruthy();
    }
  });
  it("outlines the field the flag is about", () => {
    expect(flagField("amount_invalid")).toBe("amount");
    expect(flagField("date_out_of_range")).toBe("date");
    expect(flagField("low_confidence")).toBe("entry");
    expect(flagField("possible_duplicate")).toBe("entry");
  });
});

describe("parseErrorAction", () => {
  it("maps statuses to friendly outcomes", () => {
    expect(parseErrorAction(409)).toEqual({ kind: "setup" });
    expect(parseErrorAction(429)).toEqual({ kind: "message", key: "errRateLimited" });
    expect(parseErrorAction(503)).toEqual({ kind: "message", key: "errAiNotConfigured" });
    expect(parseErrorAction(422)).toEqual({ kind: "message", key: "errUnderstand" });
    expect(parseErrorAction(502)).toEqual({ kind: "message", key: "errAiUnavailable" });
    expect(parseErrorAction(413)).toEqual({ kind: "message", key: "audioTooLarge" });
    expect(parseErrorAction(415)).toEqual({ kind: "message", key: "errUnsupportedAudio" });
    expect(parseErrorAction(400)).toEqual({ kind: "message", key: "errBadInput" });
  });
});

describe("computeCorrected", () => {
  it("returns only drafts whose category changed and that have a merchant", () => {
    const original = [
      draft({ draftId: "a", merchantNorm: "بنزين", categoryKey: "transport_fuel" }),
      draft({ draftId: "b", merchantNorm: "سوبرماركت", categoryKey: "groceries" }),
      draft({ draftId: "c", merchantNorm: "", categoryKey: "other" }),
    ];
    const edited = [
      original[0],
      { ...original[1], categoryKey: "shopping" },
      { ...original[2], categoryKey: "health" },
    ];
    expect(computeCorrected(original, edited)).toEqual([{ merchantNorm: "سوبرماركت", categoryKey: "shopping" }]);
  });
  it("ignores removed drafts and edits to other fields", () => {
    const original = [draft({ draftId: "a" }), draft({ draftId: "b" })];
    expect(computeCorrected(original, [{ ...original[1], amount: 1, note: "x" }])).toEqual([]);
  });
  it("keeps one correction per merchant, last wins", () => {
    const original = [draft({ draftId: "a", categoryKey: "other" }), draft({ draftId: "b", categoryKey: "other" })];
    const edited = [
      { ...original[0], categoryKey: "groceries" },
      { ...original[1], categoryKey: "transport_fuel" },
    ];
    expect(computeCorrected(original, edited)).toEqual([{ merchantNorm: "بنزين", categoryKey: "transport_fuel" }]);
  });
});

describe("buildEntriesPayload", () => {
  it("sends the edited drafts with the batch id, source and corrections", () => {
    const original = [draft({ draftId: "a", categoryKey: "other" })];
    const edited = [{ ...original[0], categoryKey: "transport_fuel", amount: 30_000 }];
    expect(buildEntriesPayload("batch-1", "voice", original, edited)).toEqual({
      batchId: "batch-1",
      source: "voice",
      entries: edited,
      corrected: [{ merchantNorm: "بنزين", categoryKey: "transport_fuel" }],
    });
    expect(buildEntriesPayload("batch-1", "text", original, edited, [7, 8])).toEqual({
      batchId: "batch-1",
      source: "text",
      entries: edited,
      corrected: [{ merchantNorm: "بنزين", categoryKey: "transport_fuel" }],
      evidenceIds: [7, 8],
    });
  });
});

describe("formToDraft", () => {
  it("builds a flag-free draft from form fields", () => {
    expect(
      formToDraft({ amount: "١٢٠", type: "expense", categoryKey: "groceries", date: "2026-11-30", note: "  خضار " }),
    ).toEqual({
      draftId: "form-0",
      amount: 12_000,
      type: "expense",
      categoryKey: "groceries",
      merchantNorm: "",
      note: "خضار",
      date: "2026-11-30",
      confidence: 1,
      flags: [],
    });
  });
  it("returns null for an invalid amount", () => {
    expect(formToDraft({ amount: "", type: "expense", categoryKey: "other", date: "2026-11-30", note: "" })).toBeNull();
  });
});

describe("dateInRange", () => {
  it("accepts today back to 60 days, rejects future, older and invalid dates", () => {
    expect(dateInRange("2026-11-30", "2026-11-30")).toBe(true);
    expect(dateInRange("2026-10-01", "2026-11-30")).toBe(true);
    expect(dateInRange("2026-09-30", "2026-11-30")).toBe(false);
    expect(dateInRange("2026-12-01", "2026-11-30")).toBe(false);
    expect(dateInRange("2026-02-30", "2026-03-01")).toBe(false);
    expect(dateInRange("", "2026-11-30")).toBe(false);
  });
});

describe("liveFlags", () => {
  const today = "2026-11-30";
  it("recomputes field flags from current values and keeps entry flags", () => {
    const d = draft({ flags: ["amount_invalid", "date_out_of_range", "low_confidence"], date: "2026-11-29" });
    expect(liveFlags(d, true, today)).toEqual(["low_confidence"]);
    expect(liveFlags({ ...d, date: "2027-01-01" }, false, today)).toEqual([
      "amount_invalid",
      "date_out_of_range",
      "low_confidence",
    ]);
  });
  it("flags a date edited out of range even if the parser did not", () => {
    expect(liveFlags(draft({ date: "2026-01-01" }), true, today)).toEqual(["date_out_of_range"]);
  });
});
