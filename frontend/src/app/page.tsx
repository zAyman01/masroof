import { redirect } from "next/navigation";
import { loadProfile } from "@/lib/profile";

export const dynamic = "force-dynamic";

export default async function Home() {
  redirect((await loadProfile()) ? "/dashboard" : "/setup");
}
