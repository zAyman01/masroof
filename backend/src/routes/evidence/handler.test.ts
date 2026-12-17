import { beforeEach, describe, expect, it } from "vitest";
import { getCategories } from "@/db/categories";
import { getDb, migrate, type Db } from "@/db/client";
import { attachEvidence, createUser, insertEvidence, insertTxns } from "@/db/repo";
import { RATE_LIMITS } from "@/rate-limit";
import { MissingStorageKeyError, UnsupportedImageError, type EvidenceStorage } from "@/storage";
import { CONFIG } from "@masroof/domain/config";
import { handleEvidenceList, handleEvidenceUpload, type EvidenceDeps } from "./handler";

const URL_ = "http://localhost/api/evidence";
const NOW = new Date(Date.UTC(2026, 2, 15, 12));

let db: Db;
let userId: number;
let stored: { path: string; data: Buffer; type: string }[];
let removed: string[];
let storage: EvidenceStorage;

function deps(over: Partial<EvidenceDeps> = {}): EvidenceDeps {
  return {
    getDb: () => db,
    now: () => NOW,
    storage: () => storage,
    normalize: async (input) => {
      if (!input.mimeType.startsWith("image/")) throw new UnsupportedImageError();
      return { data: input.data, mimeType: "image/jpeg", extension: "jpg" };
    },
    ...over,
  };
}

function imageReq(bytes = 1000, type = "image/jpeg"): Request {
  const form = new FormData();
  form.append("image", new Blob([new Uint8Array(bytes)], { type }), "receipt.jpg");
  return new Request(URL_, { method: "POST", body: form });
}

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  userId = await createUser(db, { name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
  stored = [];
  removed = [];
  storage = {
    async upload(path, data, type) {
      stored.push({ path, data, type });
    },
    async signedUrl(path) {
      return `https://signed.test/${path}`;
    },
    async remove(path) {
      removed.push(path);
    },
  };
});

describe("POST /api/evidence", () => {
  it("stores a private image and returns a pending record with a signed URL", async () => {
    const res = await handleEvidenceUpload(imageReq(), userId, deps());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.evidence).toMatchObject({ mimeType: "image/jpeg", sizeBytes: 1000 });
    expect(body.evidence.url).toMatch(/^https:\/\/signed\.test\//);
    expect(stored).toHaveLength(1);
    expect(stored[0].path.startsWith(`${userId}/`)).toBe(true);
    expect(stored[0].path.endsWith(".jpg")).toBe(true);
    expect(body.evidence.url).toContain(stored[0].path);
  });

  it("refuses an upload that would take the user past their storage quota", async () => {
    // The request rate limit bounds how often a user can upload, not how much they can keep.
    await insertEvidence(db, userId, [
      { storagePath: `${userId}/already-held.jpg`, mimeType: "image/jpeg", sizeBytes: CONFIG.capture.maxEvidenceBytesPerUser },
    ]);
    const res = await handleEvidenceUpload(imageReq(), userId, deps());
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "evidence storage limit reached" });
    // Nothing reached storage.
    expect(stored).toHaveLength(0);
  });

  it("uses the normalized type and extension (HEIC -> JPEG)", async () => {
    const res = await handleEvidenceUpload(
      imageReq(500, "image/heic"),
      userId,
      deps({ normalize: async (input) => ({ data: input.data, mimeType: "image/jpeg", extension: "jpg" }) }),
    );
    expect(res.status).toBe(200);
    expect(stored[0].path.endsWith(".jpg")).toBe(true);
    expect(stored[0].type).toBe("image/jpeg");
  });

  it("does not record a row when storage upload fails", async () => {
    const res = await handleEvidenceUpload(
      imageReq(),
      userId,
      deps({
        storage: () => ({
          ...({} as EvidenceStorage),
          async upload() {
            throw new Error("network");
          },
          async signedUrl() {
            return "";
          },
          async remove() {},
        }),
      }),
    );
    expect(res.status).toBe(502);
    expect(await db.countRows("transactionEvidence")).toBe(0);
  });

  it("503 when storage is not configured", async () => {
    const res = await handleEvidenceUpload(
      imageReq(),
      userId,
      deps({
        storage: () => {
          throw new MissingStorageKeyError();
        },
      }),
    );
    expect(res.status).toBe(503);
  });

  it("413 on an oversized image", async () => {
    const res = await handleEvidenceUpload(imageReq(10 * 1024 * 1024 + 1), userId, deps());
    expect(res.status).toBe(413);
    expect(stored).toHaveLength(0);
  });

  it("415 on a non-image or unsupported type", async () => {
    const res = await handleEvidenceUpload(imageReq(10, "application/pdf"), userId, deps());
    expect(res.status).toBe(415);
    const plain = new Request(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect((await handleEvidenceUpload(plain, userId, deps())).status).toBe(415);
  });

  it("400 on multipart without an image field", async () => {
    const form = new FormData();
    form.append("text", "hi");
    expect((await handleEvidenceUpload(new Request(URL_, { method: "POST", body: form }), userId, deps())).status).toBe(400);
  });

  it("409 with no profile", async () => {
    expect((await handleEvidenceUpload(imageReq(), null, deps())).status).toBe(409);
  });

  it("429 with Retry-After after the per-minute upload limit", async () => {
    for (let i = 0; i < RATE_LIMITS.evidence.minute; i++) {
      expect((await handleEvidenceUpload(imageReq(10), userId, deps())).status).toBe(200);
    }
    const res = await handleEvidenceUpload(imageReq(10), userId, deps());
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
  });
});

describe("GET /api/evidence", () => {
  it("signs attached photos for the requested transactions", async () => {
    const { evidence } = await (await handleEvidenceUpload(imageReq(), userId, deps())).json();
    const cats = Object.fromEntries((await getCategories(db)).map((c) => [c.key, c.id]));
    const [txnId] = await insertTxns(db, userId, "b1", [
      { date: "2026-03-15", amount: 25000, type: "expense", categoryId: cats.groceries, merchantNorm: "", note: "", source: "text" },
    ]);
    await attachEvidence(db, userId, [txnId], [evidence.id]);

    const res = await handleEvidenceList(new Request(`${URL_}?transactionIds=${txnId}`), userId, deps());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.evidence).toHaveLength(1);
    expect(body.evidence[0]).toMatchObject({ transactionId: txnId, mimeType: "image/jpeg" });
    expect(body.evidence[0].url).toMatch(/^https:\/\/signed\.test\//);
  });

  it("returns an empty list without ids or with no matches", async () => {
    expect(await (await handleEvidenceList(new Request(URL_), userId, deps())).json()).toEqual({ evidence: [] });
    expect(await (await handleEvidenceList(new Request(`${URL_}?transactionIds=42`), userId, deps())).json()).toEqual({
      evidence: [],
    });
  });
});
