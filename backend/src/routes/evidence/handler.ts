import { getDb, type Db } from "@/db/client";
import { insertEvidence, listEvidenceForTxns } from "@/db/repo";
import { CONFIG } from "@masroof/domain/config";
import { enforceRateLimit, rateLimitResponse } from "@/rate-limit";
import {
  evidenceStorage,
  MissingStorageKeyError,
  normalizeEvidenceImage,
  UnsupportedImageError,
  type EvidenceStorage,
  type NormalizedImage,
} from "@/storage";

export type EvidenceDeps = {
  getDb: () => Db | Promise<Db>;
  now: () => Date;
  storage: () => EvidenceStorage;
  normalize: (input: { data: Buffer; mimeType: string }) => Promise<NormalizedImage>;
};

export const defaultDeps: EvidenceDeps = {
  getDb: () => getDb(),
  now: () => new Date(),
  storage: () => evidenceStorage(),
  normalize: normalizeEvidenceImage,
};

const { maxImageBytes, maxEvidenceBytesPerUser } = CONFIG.capture;
/** Multipart framing on top of the image bytes. */
const MULTIPART_SLACK = 64 * 1024;
const MAX_LOOKUP_IDS = 100;

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

async function readImage(req: Request): Promise<{ data: Buffer; mimeType: string } | Response> {
  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.startsWith("multipart/form-data")) return error(415, "use multipart/form-data");
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxImageBytes + MULTIPART_SLACK) return error(413, "image too large");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return error(400, "invalid multipart body");
  }
  const image = form.get("image");
  if (!(image instanceof Blob)) return error(400, "missing image field");
  if (image.size > maxImageBytes) return error(413, "image too large");
  if (image.size === 0) return error(400, "empty image");
  const mimeType = image.type.split(";")[0].trim().toLowerCase();
  return { data: Buffer.from(await image.arrayBuffer()), mimeType };
}

/**
 * POST /api/evidence (multipart `image`) -> `{ evidence: { id, mimeType, sizeBytes, url } }`.
 * The photo is stored privately and recorded as pending; Confirm attaches it to the batch's
 * records. Images are never read, OCR'd or sent to a model. HEIC/HEIF is converted to JPEG.
 * Errors: 400 bad input, 409 no profile, 413 too large, 415 unsupported type, 429 rate limited,
 * 503 storage not configured.
 */
export async function handleEvidenceUpload(
  req: Request,
  userId: number | null,
  deps: EvidenceDeps = defaultDeps,
): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  const db = await deps.getDb();
  const decision = await enforceRateLimit(db, `user:${userId}`, "evidence", deps.now());
  if (!decision.allowed) return rateLimitResponse(decision);

  const input = await readImage(req);
  if (input instanceof Response) return input;

  let image: NormalizedImage;
  try {
    image = await deps.normalize(input);
  } catch (e) {
    if (e instanceof UnsupportedImageError) return error(415, "image/jpeg, image/png, image/webp, image/heic or image/heif required");
    throw e;
  }

  let storage: EvidenceStorage;
  try {
    storage = deps.storage();
  } catch (e) {
    if (e instanceof MissingStorageKeyError) return error(503, "storage not configured");
    throw e;
  }

  const path = `${userId}/${crypto.randomUUID()}.${image.extension}`;
  // The per-user quota is checked before the upload, so a user who is already at the limit never
  // pushes bytes to storage.
  try {
    const held = await db.sumEvidenceBytes(userId);
    if (held + image.data.length > maxEvidenceBytesPerUser) {
      return error(413, "evidence storage limit reached");
    }
  } catch (e) {
    console.error("evidence quota check failed", e instanceof Error ? e.name : typeof e);
    return error(503, "could not check storage limit");
  }
  try {
    await storage.upload(path, image.data, image.mimeType);
  } catch (e) {
    console.error("evidence upload failed", e instanceof Error ? e.name : typeof e);
    return error(502, "storage unavailable");
  }
  let evidence;
  try {
    [evidence] = await insertEvidence(db, userId, [
      { storagePath: path, mimeType: image.mimeType, sizeBytes: image.data.length },
    ]);
  } catch (e) {
    await storage.remove(path).catch(() => undefined);
    throw e;
  }
  if (!evidence) return error(500, "could not record the image");
  const url = await storage.signedUrl(path);
  return Response.json({
    evidence: { id: evidence.id, mimeType: evidence.mimeType, sizeBytes: evidence.sizeBytes, url },
  });
}

/**
 * GET /api/evidence?transactionIds=1,2 -> `{ evidence: [{ id, transactionId, url, mimeType }] }`.
 * Short-lived signed URLs for ledger thumbnails; the bucket stays private.
 */
export async function handleEvidenceList(
  req: Request,
  userId: number | null,
  deps: EvidenceDeps = defaultDeps,
): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  const raw = new URL(req.url).searchParams.get("transactionIds") ?? "";
  const ids = [...new Set(raw.split(",").map((s) => Number(s.trim())).filter((n) => Number.isSafeInteger(n) && n > 0))];
  if (ids.length > MAX_LOOKUP_IDS) return error(400, `at most ${MAX_LOOKUP_IDS} transaction ids`);
  if (ids.length === 0) return Response.json({ evidence: [] });

  const db = await deps.getDb();
  const rows = await listEvidenceForTxns(db, userId, ids);
  if (rows.length === 0) return Response.json({ evidence: [] });

  let storage: EvidenceStorage;
  try {
    storage = deps.storage();
  } catch (e) {
    if (e instanceof MissingStorageKeyError) return error(503, "storage not configured");
    throw e;
  }
  const evidence = await Promise.all(
    rows.map(async (row) => {
      try {
        return { id: row.id, transactionId: row.transactionId, mimeType: row.mimeType, url: await storage.signedUrl(row.storagePath) };
      } catch (e) {
        console.error("evidence sign failed", e instanceof Error ? e.name : typeof e);
        return null;
      }
    }),
  );
  return Response.json({ evidence: evidence.filter((e) => e !== null) });
}
