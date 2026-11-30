import { redirect } from "next/navigation";
import { loadProfile } from "@/lib/profile";

export const dynamic = "force-dynamic";

export default function Home() {
  redirect(loadProfile() ? "/dashboard" : "/setup");
}
