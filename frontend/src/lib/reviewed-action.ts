import { apiFetch } from "./api";
import type { AgentAction } from "./actions";

/** Keep the same request key for retries and restored proposals. */
export function reviewedActionKey(proposalId?: string, namespace = "financial"): string {
  const storageKey = proposalId ? `masroof:${namespace}-confirmation:${proposalId}` : null;
  let saved: string | null = null;
  try { saved = storageKey ? localStorage.getItem(storageKey) : null; } catch { /* Storage may be unavailable. */ }
  const key = saved && /^[0-9a-f-]{36}$/i.test(saved) ? saved : crypto.randomUUID();
  try { if (storageKey) localStorage.setItem(storageKey, key); } catch { /* Keep the key in the caller. */ }
  return key;
}

/** Shared confirmation endpoint for actions requiring a server-reviewed payload. */
export async function confirmReviewedAction(action: AgentAction, key: string): Promise<"saved" | "stale"> {
  const response = await apiFetch("/api/assistant-actions/confirm", {
    method: "POST",
    headers: { "content-type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify(action),
  });
  if (response.status === 409) return "stale";
  if (!response.ok || !(await response.json() as { ok?: boolean }).ok) throw new Error("Confirmation failed");
  return "saved";
}
