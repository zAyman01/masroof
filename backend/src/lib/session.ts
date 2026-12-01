import type { Db } from "../db/client";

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
export async function currentUserId(db: Db): Promise<number> {
  const id = await db.firstUserId();
  if (id === null) throw new NoProfileError();
  return id;
}
