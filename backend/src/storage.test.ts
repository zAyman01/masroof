import { describe, expect, it, vi, afterEach } from "vitest";
import sharp from "sharp";
import {
  evidenceStorage,
  MissingStorageKeyError,
  normalizeEvidenceImage,
  SupabaseEvidenceStorage,
  UnsupportedImageError,
  type EvidenceStorage,
} from "./storage";

async function png(): Promise<Buffer> {
  return sharp({ create: { width: 2, height: 2, channels: 3, background: { r: 200, g: 10, b: 10 } } })
    .png()
    .toBuffer();
}

describe("normalizeEvidenceImage", () => {
  it("accepts a real PNG and keeps its type", async () => {
    const out = await normalizeEvidenceImage({ data: await png(), mimeType: "image/png" });
    expect(out.mimeType).toBe("image/png");
    expect(out.extension).toBe("png");
  });

  it("rejects PDF and other non-image types", async () => {
    await expect(normalizeEvidenceImage({ data: Buffer.from("%PDF-1.7"), mimeType: "application/pdf" })).rejects.toBeInstanceOf(
      UnsupportedImageError,
    );
  });

  it("rejects bytes that are not an image even with an image type", async () => {
    await expect(normalizeEvidenceImage({ data: Buffer.from("not an image"), mimeType: "image/jpeg" })).rejects.toBeInstanceOf(
      UnsupportedImageError,
    );
  });
});

describe("SupabaseEvidenceStorage", () => {
  afterEach(() => vi.unstubAllGlobals());

  const env = { SUPABASE_URL: "https://p.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "secret", SUPABASE_STORAGE_BUCKET: "bill-evidence" };

  it("requires the URL and service key", () => {
    expect(() => evidenceStorage({})).toThrow(MissingStorageKeyError);
    expect(() => evidenceStorage({ SUPABASE_URL: "https://p.supabase.co" })).toThrow(MissingStorageKeyError);
  });

  it("uploads to the private bucket with the service key", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response("{}", { status: 200 });
    });
    const storage: EvidenceStorage = new SupabaseEvidenceStorage(env);
    await storage.upload("7/a.jpg", Buffer.from("x"), "image/jpeg");
    expect(calls[0].url).toBe("https://p.supabase.co/storage/v1/object/bill-evidence/7/a.jpg");
    expect(new Headers(calls[0].init?.headers).get("authorization")).toBe("Bearer secret");
    expect(new Headers(calls[0].init?.headers).get("x-upsert")).toBe("false");
  });

  it("turns the relative signed URL into an absolute one", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ signedURL: "/object/sign/bill-evidence/7/a.jpg?token=t" }));
    const storage = new SupabaseEvidenceStorage(env);
    await expect(storage.signedUrl("7/a.jpg")).resolves.toBe(
      "https://p.supabase.co/storage/v1/object/sign/bill-evidence/7/a.jpg?token=t",
    );
  });

  it("surfaces a failed upload", async () => {
    vi.stubGlobal("fetch", async () => new Response("nope", { status: 403 }));
    const storage = new SupabaseEvidenceStorage(env);
    await expect(storage.upload("7/a.jpg", Buffer.from("x"), "image/jpeg")).rejects.toThrow(/403/);
  });
});
