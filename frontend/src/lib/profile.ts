import { getProfile } from "./backend";

export type User = {
  id: number;
  name: string;
  language: "ar" | "en";
  salary: number;
  payDay: number;
};

/** The current user, or null before setup. */
export async function loadProfile(): Promise<User | null> {
  return getProfile();
}
