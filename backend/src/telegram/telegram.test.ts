import { describe, expect, it } from "vitest";
import type { Draft } from "../ai/postprocess";
import { splitTelegramText } from "./api";
import { applyDraftEdit, computeCorrected, recomputeDraftFlags } from "./drafts";
import { extractAudio, extractImage } from "./media";
import { MemoryTelegramStore } from "./memory-store";

const draft: Draft = {
  draftId: "d0",
  amount: 25000,
  type: "expense",
  categoryKey: "groceries",
  merchantNorm: "Carrefour",
  note: "groceries",
  date: "2026-12-02",
  confidence: 1,
  flags: [],
};

describe("Telegram drafts", () => {
  it("edits amounts without saving and recomputes validity", () => {
    const edited = applyDraftEdit([draft], 0, "amount", "125.50", "2026-12-02");
    expect(edited?.[0].amount).toBe(12550);
    expect(recomputeDraftFlags({ ...draft, amount: 0 }, "2026-12-02")).toContain("amount_invalid");
  });

  it("removes one draft and preserves category corrections", () => {
    expect(applyDraftEdit([draft], 0, "remove", "")).toEqual([]);
    const corrected = computeCorrected([draft], [{ ...draft, categoryKey: "other" }]);
    expect(corrected).toEqual([{ merchantNorm: "Carrefour", categoryKey: "other" }]);
  });
});

describe("Telegram media", () => {
  it("extracts native voice and the largest photo without reading content", () => {
    const audio = extractAudio({
      message_id: 1,
      chat: { id: "1", type: "private" },
      voice: { file_id: "voice", duration: 4, mime_type: "audio/ogg", file_size: 100 },
    });
    expect(audio).toMatchObject({ fileId: "voice", mimeType: "audio/ogg" });

    const image = extractImage({
      message_id: 2,
      chat: { id: "1", type: "private" },
      photo: [
        { file_id: "small", width: 100, height: 100 },
        { file_id: "large", width: 1000, height: 1000 },
      ],
    });
    expect(image?.fileId).toBe("large");
  });
});

describe("Telegram formatting and persistence", () => {
  it("splits on Unicode code points", () => {
    const text = `${"a".repeat(4096)}😀`;
    const chunks = splitTelegramText(text);
    expect(chunks.join("")).toBe(text);
    expect(Array.from(chunks[0]).length).toBe(4096);
    expect(chunks[1]).toBe("😀");
  });

  it("deduplicates update ids and consumes link tokens once", async () => {
    const store = new MemoryTelegramStore();
    expect(await store.claimTelegramUpdate(7, 1)).toBe(true);
    expect(await store.claimTelegramUpdate(7, 1)).toBe(false);

    await store.createTelegramLinkToken(3, "hash", 100, 1);
    expect(await store.consumeTelegramLinkToken("hash", 2)).toBe(3);
    expect(await store.consumeTelegramLinkToken("hash", 2)).toBeNull();
  });
});
