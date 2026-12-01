import type { Draft } from "@/ai/postprocess";

/** Mirrors /api/agent limits. */
export const MAX_HISTORY = 20;
export const MAX_TEXT = 2000;

export type ChatMessage = {
  id: string;
  role: "user" | "model";
  text: string;
  evidenceIds: number[];
  drafts?: Draft[];
  /** An assistant bubble that shows an error, not a model answer: never sent back. */
  failed?: boolean;
};

export type HistoryMessage = { role: "user" | "model"; text: string };

/**
 * The `history` body for /api/agent: failed and blank turns dropped, text clipped to MAX_TEXT,
 * the last MAX_HISTORY messages, starting with a user message (the API requires it).
 * Adjacent user turns left by a failed answer are merged by the server.
 */
export function buildHistory(messages: ChatMessage[]): HistoryMessage[] {
  const kept = messages
    .filter((m) => !m.failed && m.text.trim() !== "")
    .map((m) => ({ role: m.role, text: m.text.trim().slice(0, MAX_TEXT) }));
  let out = kept.slice(-MAX_HISTORY);
  while (out.length > 0 && out[0].role !== "user") out = out.slice(1);
  return out;
}
