export type MemorySource = "settings" | "explicit" | "inferred" | "legacy";

export type PersonalMemory = {
  id: string;
  text: string;
  source: MemorySource;
  sources: { conversationId: string }[];
  createdAt: number;
  updatedAt: number;
};

export type NewPersonalMemory = {
  text: string;
  source: MemorySource;
  conversationIds?: string[];
};

export class MemoryPausedError extends Error {
  constructor() { super("Personal memory is paused"); }
}

/** Every operation is scoped to the authenticated profile. Use a Db transaction for multi-step changes. */
export interface PersonalMemoryStore {
  list(userId: number): Promise<{ enabled: boolean; memories: PersonalMemory[] }>;
  setEnabled(userId: number, enabled: boolean): Promise<void>;
  create(userId: number, input: NewPersonalMemory): Promise<PersonalMemory>;
  /** A Settings correction becomes independently owned and loses its source dependencies. */
  update(userId: number, id: string, text: string, independent?: boolean): Promise<PersonalMemory | null>;
  delete(userId: number, id: string): Promise<boolean>;
  clear(userId: number): Promise<void>;
  /** Memories exclusively supported by this conversation, for deletion preview. */
  exclusiveToConversation(userId: number, conversationId: string): Promise<PersonalMemory[]>;
  /** Call before deleting the conversation, inside the same transaction. */
  removeConversationSources(userId: number, conversationId: string): Promise<void>;
}
