import sharp, { type Metadata } from "sharp";

/** `SUPABASE_URL` or `SUPABASE_SERVICE_ROLE_KEY` is missing. API routes map this to HTTP 503. */
export class MissingStorageKeyError extends Error {
  constructor() {
    super("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
    this.name = "MissingStorageKeyError";
  }
}

/** The upload is not a supported image, or it could not be converted (HEIC/HEIF -> JPEG). */
export class UnsupportedImageError extends Error {
  constructor() {
    super("unsupported image");
    this.name = "UnsupportedImageError";
  }
}

const ALLOWED: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};

/** Short-lived signed URL lifetime for evidence thumbnails (10 minutes). */
export const SIGNED_URL_SECONDS = 600;

/**
 * Largest image the decoder will accept, in pixels.
 *
 * The byte cap is 10 MB, but a small PNG can expand into an enormous bitmap, so the pixel count
 * is the real bound on decoder memory. Sharp's own default is 268 Mpx, which is far more than a
 * receipt photo needs; 40 Mpx accepts any normal camera output while cutting the worst-case
 * decode by more than half.
 */
export const MAX_INPUT_PIXELS = 40_000_000;

export type NormalizedImage = { data: Buffer; mimeType: string; extension: string };

/**
 * Validates that the bytes are an image we accept and converts HEIC/HEIF to JPEG, because browsers
 * cannot display HEIC. PDFs are not accepted: evidence is a photo, never a document.
 */
export async function normalizeEvidenceImage(input: { data: Buffer; mimeType: string }): Promise<NormalizedImage> {
  const extension = ALLOWED[input.mimeType];
  if (!extension) throw new UnsupportedImageError();
  let metadata: Metadata;
  try {
    metadata = await sharp(input.data, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  } catch {
    throw new UnsupportedImageError();
  }
  if (!metadata.width || !metadata.height) throw new UnsupportedImageError();
  if (input.mimeType === "image/heic" || input.mimeType === "image/heif") {
    try {
      const data = await sharp(input.data, { limitInputPixels: MAX_INPUT_PIXELS }).rotate().jpeg({ quality: 90 }).toBuffer();
      return { data, mimeType: "image/jpeg", extension: "jpg" };
    } catch {
      throw new UnsupportedImageError();
    }
  }
  return { data: input.data, mimeType: input.mimeType, extension };
}

/** The storage operations the evidence route needs; tests replace this seam. */
export interface EvidenceStorage {
  upload(path: string, data: Buffer, contentType: string): Promise<void>;
  signedUrl(path: string): Promise<string>;
  remove(path: string): Promise<void>;
}

type StorageEnv = {
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_STORAGE_BUCKET?: string;
};

function storageConfig(env: StorageEnv) {
  const url = env.SUPABASE_URL?.trim().replace(/\/$/, "");
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new MissingStorageKeyError();
  const bucket = env.SUPABASE_STORAGE_BUCKET?.trim() || "bill-evidence";
  return { url, key, bucket };
}

/** The private bucket at `${SUPABASE_URL}/storage/v1`, authenticated with the service role key. */
export class SupabaseEvidenceStorage implements EvidenceStorage {
  constructor(private readonly env: StorageEnv = process.env) {}

  async upload(path: string, data: Buffer, contentType: string): Promise<void> {
    const { url, key, bucket } = storageConfig(this.env);
    const res = await fetch(`${url}/storage/v1/object/${bucket}/${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        apikey: key,
        "content-type": contentType,
        "x-upsert": "false",
      },
      body: new Uint8Array(data),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`storage upload failed (${res.status})`);
  }

  async signedUrl(path: string): Promise<string> {
    const { url, key, bucket } = storageConfig(this.env);
    const res = await fetch(`${url}/storage/v1/object/sign/${bucket}/${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, apikey: key, "content-type": "application/json" },
      body: JSON.stringify({ expiresIn: SIGNED_URL_SECONDS }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`storage sign failed (${res.status})`);
    const body = (await res.json()) as { signedURL?: unknown };
    if (typeof body.signedURL !== "string") throw new Error("storage sign returned no URL");
    return body.signedURL.startsWith("http") ? body.signedURL : `${url}/storage/v1${body.signedURL}`;
  }

  async remove(path: string): Promise<void> {
    const { url, key, bucket } = storageConfig(this.env);
    const res = await fetch(`${url}/storage/v1/object/${bucket}/${path}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${key}`, apikey: key },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok && res.status !== 404) throw new Error(`storage delete failed (${res.status})`);
  }
}

/** Storage for the configured Supabase project. Throws `MissingStorageKeyError` when unconfigured. */
export function evidenceStorage(env: NodeJS.ProcessEnv = process.env): EvidenceStorage {
  storageConfig(env);
  return new SupabaseEvidenceStorage(env);
}
