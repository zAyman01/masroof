import type { AgentAction } from "@/lib/actions";
import type { Draft } from "@/lib/drafts";

/** Mirrors /api/agent limits. */
export const MAX_HISTORY = 20;
export const MAX_TEXT = 2000;

export type ChatMessage = {
  id: string;
  role: "user" | "model";
  text: string;
  evidenceIds: number[];
  drafts?: Draft[];
  actions?: AgentAction[];
  /** Transaction ids saved by this turn's SaveCard (persisted in local chat history). */
  savedIds?: number[];
  /** Whether a saved batch on this turn was undone. */
  savedUndone?: boolean;
  /** Persisted confirmation status per action card index. */
  actionStates?: Record<number, "done" | "cancelled" | "undone">;
  /** An assistant bubble that shows an error, not a model answer: never sent back. */
  failed?: boolean;
  /** A guard refusal: shown to the user, but never sent back into model history. */
  blocked?: boolean;
  /** Pending receipt evidence ids attached to this turn's drafts. */
  receiptIds?: number[];
};

export type HistoryMessage = { role: "user" | "model"; text: string };

/**
 * The `history` body for /api/agent: failed, blocked and blank turns dropped, text clipped to
 * MAX_TEXT, the last MAX_HISTORY messages, starting with a user message (the API requires it).
 * Adjacent user turns left by a dropped answer are merged by the server.
 */
export function buildHistory(messages: ChatMessage[]): HistoryMessage[] {
  const kept = messages
    .filter((m) => !m.failed && !m.blocked && m.text.trim() !== "")
    .map((m) => ({ role: m.role, text: m.text.trim().slice(0, MAX_TEXT) }));
  let out = kept.slice(-MAX_HISTORY);
  while (out.length > 0 && out[0].role !== "user") out = out.slice(1);
  return out;
}

/** Longest user message still written by hand (the handwriting face) in the thread; longer ones are typed. */
export const HAND_MAX = 80;

/** Short, single-line user messages read as handwriting; anything longer stays in the body face. */
export function isHandwritten(text: string): boolean {
  const s = text.trim();
  return s.length <= HAND_MAX && !s.includes("\n");
}

export { textDir } from "./bidi";
