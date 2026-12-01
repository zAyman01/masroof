import { asc } from "drizzle-orm";
import type { Db } from "../db/client";
import { users } from "../db/schema";

/** No user profile exists yet (onboarding not done). API routes map this to HTTP 409. */
export class NoProfileError extends Error {
  constructor() {
    super("No user profile");
    this.name = "NoProfileError";
  }
}

/**
 * The current user's id. Single-user MVP: the first user (lowest id).
 * Throws `NoProfileError` when there is none.
 */
export function currentUserId(db: Db): number {
  const row = db.select({ id: users.id }).from(users).orderBy(asc(users.id)).limit(1).get();
  if (!row) throw new NoProfileError();
  return row.id;
}
