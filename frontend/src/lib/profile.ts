import { cache } from "react";
import { getProfile } from "./backend";

export type User = {
  id: number;
  name: string;
  language: "ar" | "en";
  salary: number;
  payDay: number;
};

/** The current user, or null before setup. One backend call per request however many layouts ask. */
export const loadProfile = cache(async (): Promise<User | null> => getProfile());
