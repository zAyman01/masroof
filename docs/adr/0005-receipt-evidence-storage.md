# 0005. Receipt Evidence Storage

Status: accepted

## Context

Users need to attach a bill/receipt photo to a logged purchase. The photo is evidence only; it must never be read by OCR or sent to any AI model. The app already uses Supabase, and the `bill-evidence` bucket exists.

## Decision

- Store receipt photos in the private Supabase Storage bucket `bill-evidence` using the service role key.
- Accept image uploads only (`image/jpeg`, `image/png`, `image/webp`, `image/heic`, `image/heif`), max 10 MB, max 3 photos per message. Reject PDF.
- Convert HEIC/HEIF to JPEG on the server for browser display.
- Create `transaction_evidence` rows as pending uploads (`transactionId = null`) on upload. On Confirm, attach every pending photo to every transaction in the saved batch, then delete the pending rows. `transaction_evidence` is the single source of truth; `transactions.evidence_path` is removed.
- Ledger/UI thumbnails use short-lived signed URLs from the backend; the bucket remains private.
- The agent receives only `receiptAttached: boolean` context. Image bytes and storage paths are never sent to any model.

## Consequences

- Storage requires `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; missing config returns 503.
- Signed URLs expire; the UI refetches them when needed.
- Upload-before-confirm means pending evidence rows can exist briefly; confirm/attach is idempotent through the batch flow.
- Evidence is visual proof, not a parsed source of transaction data.
