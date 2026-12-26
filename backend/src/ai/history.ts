import type { HistoryMessage } from "./agent";

// Historical answers can contain financial facts that have since changed or become
// inaccessible. Only fixed clarification prompts may be carried forward verbatim.
const CLARIFICATIONS = [
  "Which one do you mean?",
  "Which period do you mean?",
  "Which date do you mean?",
  "What amount do you mean?",
  "What is the item name?",
  "Which category do you mean?",
  "Which goal do you mean?",
  "Which record do you mean?",
  "Would you like me to remember that?",
  "Would you like me to save that memory?",
  "تقصد أنهي واحد؟",
  "تقصد أنهي فترة؟",
  "تقصد أنهي تاريخ؟",
  "المبلغ كام؟",
  "تقصد أنهي تصنيف؟",
  "تحب أفتكر ده؟",
] as const;

/**
 * Keep user intent and a limited set of clarification prompts. Never replay free
 * text from an earlier model answer as evidence for a new turn.
 */
export function sanitizeHistory(history: HistoryMessage[]): HistoryMessage[] {
  return history.map((message) => {
    if (message.role === "user") return { ...message };
    const clarification = CLARIFICATIONS.find((prompt) => message.text.trim().endsWith(prompt));
    return {
      role: "model",
      text: clarification ?? "[Previous assistant answer omitted. Read current authorized records for financial facts.]",
    };
  });
}
