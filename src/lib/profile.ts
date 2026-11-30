import { getDb } from "@/db/client";
import { getUser, type User } from "@/db/repo";
import { currentUserId, NoProfileError } from "./session";

/** The current user, or null before setup. Other errors propagate. */
export function loadProfile(): User | null {
  try {
    const db = getDb();
    return getUser(db, currentUserId(db));
  } catch (e) {
    if (e instanceof NoProfileError) return null;
    throw e;
  }
}
