import { redirect } from "next/navigation";
import { ConnectTelegram } from "@/components/ConnectTelegram";

import { resolveLang } from "@/lib/lang";
import { loadProfile } from "@/lib/profile";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const profile = await loadProfile();
  if (!profile) redirect("/setup");
  const lang = await resolveLang();

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="font-display text-3xl font-bold">{lang === "ar" ? "الإعدادات" : "Settings"}</h1>
        <p className="text-ink-2">{lang === "ar" ? `مرحبًا، ${profile.name}` : `Welcome, ${profile.name}`}</p>
      </header>
      <ConnectTelegram lang={lang} />
      <a className="inline-flex min-h-11 items-center text-sm underline" href="/setup">
        {lang === "ar" ? "تعديل الملف" : "Edit profile"}
      </a>
    </div>
  );
}

