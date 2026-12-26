import { createHash } from "node:crypto";

export function planActionToken(userId: number, action: object): string {
  return createHash("sha256").update(JSON.stringify(["plan_action", userId, action], (_key, value) => value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value)).digest("hex");
}
