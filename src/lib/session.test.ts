import { describe, expect, it } from "vitest";
import { getDb, migrate } from "../db/client";
import { createUser } from "../db/repo";
import { currentUserId, NoProfileError } from "./session";

describe("currentUserId", () => {
  it("throws NoProfileError when there is no user", () => {
    const db = getDb(":memory:");
    migrate(db);
    expect(() => currentUserId(db)).toThrow(NoProfileError);
  });
  it("returns the lowest user id", () => {
    const db = getDb(":memory:");
    migrate(db);
    const first = createUser(db, { name: "A", language: "ar", salary: 100, payDay: 1 });
    createUser(db, { name: "B", language: "ar", salary: 100, payDay: 1 });
    expect(currentUserId(db)).toBe(first);
  });
});
