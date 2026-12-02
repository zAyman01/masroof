import type { DictKey } from "@/lib/i18n";
import { apiFetch } from "@/lib/api";

export type PendingReceipt = { id: number; url: string; mimeType: string };

export const MAX_RECEIPTS_PER_MESSAGE = 3;
export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

const IMAGE_TYPE_RE = /^image\/(jpeg|png|webp|heic|heif)$/;
export const RECEIPT_ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif";

/** Client-side pre-check shared by chat and manual add; server re-validates. */
export function receiptValidationError(file: File): DictKey | null {
  if (!IMAGE_TYPE_RE.test(file.type.split(";")[0].trim().toLowerCase())) return "askPhotoUnsupported";
  if (file.size > MAX_RECEIPT_BYTES) return "askPhotoTooLarge";
  return null;
}

export class ReceiptUploadError extends Error {
  constructor(readonly key: DictKey) {
    super(key);
    this.name = "ReceiptUploadError";
  }
}

/** Uploads one receipt image to /api/evidence and returns its pending evidence record. */
export async function uploadReceiptImage(file: File): Promise<PendingReceipt> {
  const invalid = receiptValidationError(file);
  if (invalid) throw new ReceiptUploadError(invalid);

  const form = new FormData();
  form.append("image", file, file.name || "receipt.jpg");
  const res = await apiFetch("/api/evidence", { method: "POST", body: form });
  if (!res.ok) throw new ReceiptUploadError(receiptUploadErrorKey(res.status));
  const body = (await res.json()) as { evidence: { id: number; url: string; mimeType: string } };
  return body.evidence;
}

/** Maps /api/evidence HTTP status to a user-facing dictionary key. */
export function receiptUploadErrorKey(status: number): DictKey {
  if (status === 413) return "askPhotoTooLarge";
  if (status === 415) return "askPhotoUnsupported";
  if (status === 429) return "errRateLimited";
  return "errNetwork";
}
