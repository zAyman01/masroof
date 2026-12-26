import { z } from "zod";
import { normalizeConfirmation } from "./confirm";
import { memoryText, saveAssistantMemory } from "../personal-memory/service";
import type { AgentTool, ToolContext } from "./tools";

export type MemoryAction =
  | { kind: "memory_save"; text: string; conversationId?: string }
  | { kind: "memory_update"; memoryId: string; oldText: string; text: string }
  | { kind: "memory_delete"; memoryId: string; text: string }
  | { kind: "memory_clear"; count: number; memoryIds: string[] };

const textSchema = z.object({ text: z.string().trim().min(1).max(500) });
const textParams = { type: "object", properties: { text: { type: "string" } }, required: ["text"] };
const idSchema = z.object({ id: z.string().uuid() });
const idParams = { type: "object", properties: { id: { type: "string" } }, required: ["id"] };

function tool(name: string, description: string, schema: z.ZodType, parameters: Record<string, unknown>,
  run: (ctx: ToolContext, args: any) => Promise<Record<string, unknown>>): AgentTool {
  return { name, description, schema, parameters, async run(ctx, args) {
    const parsed = schema.safeParse(args);
    if (!parsed.success) return { error: "Invalid memory request", evidenceIds: [] };
    return { evidenceIds: [], ...await run(ctx, parsed.data) };
  } };
}

/** Immediate saves require a direct request in the latest user message and the requested text. */
export function explicitlyRequestedMemory(message: string | undefined, text: string): boolean {
  if (!message) return false;
  const normalized = normalizeConfirmation(message);
  const value = normalizeConfirmation(text);
  const command = /^(?:please\s+)?(?:remember|save (?:this|that|my preference)|keep in mind|افتكر|احفظ|خلي في بالك)(?:\s+|$)/u.exec(normalized);
  if (!command || !value) return false;
  const requested = normalized.slice(command[0].length).replace(/^that\s+/, "");
  return requested === value;
}

export const memoryTools: readonly AgentTool[] = [
  tool("list_personal_memories", "Review the user's approved personal preferences. Never use memories as financial facts. If paused, explain recall is paused; Settings remains available.", z.object({}), { type: "object", properties: {} },
    async (ctx) => {
      const { enabled, memories } = await ctx.db.personalMemoryStore.list(ctx.userId);
      // Paused memories are available only for an explicit management request.
      const management = /(?:\b(?:review|list|show|forget|delete|correct|edit|clear|remove)\b.*\b(?:memor(?:y|ies)|remember|preference)|\b(?:memor(?:y|ies)|preferences)\b.*\b(?:review|list|show|forget|delete|correct|edit|clear|remove)\b|الذاكره|الذاكرة|ذكريات|افتكر|انسي|انسى|تفضيلات)/iu.test(normalizeConfirmation(ctx.latestUserMessage ?? ""));
      if (!enabled && !management) return { paused: true, memories: [] };
      return { paused: !enabled, memories: memories.map(({ id, text, source }) => ({ id, text, source })) };
    }),
  tool("save_personal_memory", "Save a preference immediately only when the user explicitly asks to remember that exact preference in their latest message. Otherwise use propose_personal_memory.", textSchema, textParams,
    async (ctx, { text }) => {
      const restored = ctx.restore?.(text) ?? text;
      if (!explicitlyRequestedMemory(ctx.latestUserMessage, restored)) return { error: "Explicit request required. Ask for approval with propose_personal_memory." };
      const memory = await saveAssistantMemory(ctx.db, ctx.userId, { text: restored, source: "explicit", conversationIds: ctx.conversationId ? [ctx.conversationId] : [] });
      return memory ? { saved: true } : { error: "Personal memory is paused" };
    }),
  tool("propose_personal_memory", "Suggest a personal preference for user approval. Never save inferred preferences without confirmation. Do not propose financial facts.", textSchema, textParams,
    async (ctx, { text }) => {
      if (!(await ctx.db.personalMemoryStore.list(ctx.userId)).enabled) return { error: "Personal memory is paused" };
      if (!ctx.onAction) return { error: "Confirmation is unavailable" };
      ctx.onAction({ kind: "memory_save", text: memoryText(ctx.restore?.(text) ?? text), ...(ctx.conversationId ? { conversationId: ctx.conversationId } : {}) });
      return { proposed: true };
    }),
  tool("propose_memory_edit", "Propose correcting an existing personal memory. First list memories to find its id.", z.object({ id: z.string().uuid(), text: z.string().trim().min(1).max(500) }),
    { type: "object", properties: { ...idParams.properties, ...textParams.properties }, required: ["id", "text"] },
    async (ctx, { id, text }) => {
      const memory = (await ctx.db.personalMemoryStore.list(ctx.userId)).memories.find((m) => m.id === id);
      if (!memory || !ctx.onAction) return { error: "Memory or confirmation unavailable" };
      ctx.onAction({ kind: "memory_update", memoryId: id, oldText: memory.text, text });
      return { proposed: true };
    }),
  tool("propose_memory_forget", "Propose forgetting one memory. List memories first to identify it.", idSchema, idParams,
    async (ctx, { id }) => {
      const memory = (await ctx.db.personalMemoryStore.list(ctx.userId)).memories.find((m) => m.id === id);
      if (!memory || !ctx.onAction) return { error: "Memory or confirmation unavailable" };
      ctx.onAction({ kind: "memory_delete", memoryId: id, text: memory.text });
      return { proposed: true };
    }),
  tool("propose_memory_clear", "Propose clearing all personal memories after the user asks to forget all.", z.object({}), { type: "object", properties: {} },
    async (ctx) => {
      const { memories } = await ctx.db.personalMemoryStore.list(ctx.userId);
      if (!ctx.onAction) return { error: "Confirmation unavailable" };
      ctx.onAction({ kind: "memory_clear", count: memories.length, memoryIds: memories.map((m) => m.id) });
      return { proposed: true };
    }),
];
