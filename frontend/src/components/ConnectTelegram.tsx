"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/api";
import { Button } from "@/components/ui/button";

type LinkResponse = { url: string; expiresAt: number };

export function ConnectTelegram({ lang }: { lang: "ar" | "en" }) {
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function connectTelegram() {
    setBusy(true);
    setError(false);
    try {
      const response = await apiFetch("/api/telegram/link-token", { method: "POST" });
      if (!response.ok) throw new Error(String(response.status));
      const link = (await response.json()) as LinkResponse;
      setLinkUrl(link.url);
      window.open(link.url, "_blank", "noopener,noreferrer");
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-sm border border-rule p-4">
      <h2 className="font-bold">{lang === "ar" ? "ربط تيليجرام" : "Connect Telegram"}</h2>
      <p className="text-sm text-ink-2">
        {lang === "ar"
          ? "اربط محادثة تيليجرام الخاصة بك بحساب مصروف. الكود يعمل مرة واحدة وينتهي خلال عشر دقائق."
          : "Link your private Telegram chat to this Masroof account. The code is single-use and expires in ten minutes."}
      </p>
      <Button type="button" onClick={() => void connectTelegram()} disabled={busy}>
        {busy ? (lang === "ar" ? "جارٍ التحضير…" : "Preparing…") : lang === "ar" ? "ربط تيليجرام" : "Connect Telegram"}
      </Button>
      {linkUrl && (
        <a className="block text-sm underline" href={linkUrl} target="_blank" rel="noopener noreferrer">
          {lang === "ar" ? "افتح محادثة البوت في تيليجرام" : "Open your bot in Telegram"}
        </a>
      )}
      {error && <p role="alert" className="text-sm text-stamp">{lang === "ar" ? "تعذر إنشاء رابط الربط." : "Could not create a linking code."}</p>}
    </section>
  );
}
