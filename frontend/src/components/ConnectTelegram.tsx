"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, ExternalLink, RefreshCw, Unlink } from "lucide-react";
import { TelegramLogo } from "@/components/marketing/BrandIcons";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api";

type LinkResponse = { url: string; expiresAt: number; botUsername?: string };

type TelegramStatus = {
  configured: boolean;
  botUsername: string | null;
  botUrl: string | null;
  linked: boolean;
  linkedAt: number | null;
};

const POLL_INTERVAL_MS = 4000;

export function ConnectTelegram({ lang }: { lang: "ar" | "en" }) {
  const ar = lang === "ar";
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);

  const loadStatus = useCallback(async (showSpinner = false) => {
    if (showSpinner) setChecking(true);
    try {
      const response = await apiFetch("/api/telegram/status");
      if (!response.ok) return;
      const next = (await response.json()) as TelegramStatus;
      setStatus(next);
      if (next.linked) setLinkUrl(null);
    } catch {
      // Ignore silent status polling errors so the settings page stays usable offline.
    } finally {
      if (showSpinner) setChecking(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const response = await apiFetch("/api/telegram/status");
        if (!response.ok || cancelled) return;
        const next = (await response.json()) as TelegramStatus;
        if (cancelled) return;
        setStatus(next);
        if (next.linked) setLinkUrl(null);
      } catch {
        // Ignore silent status fetch errors so the settings page stays usable offline.
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!linkUrl || status?.linked) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") void loadStatus();
    };
    const timer = window.setInterval(() => void loadStatus(), POLL_INTERVAL_MS);
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [linkUrl, status?.linked, loadStatus]);

  async function connectTelegram() {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const response = await apiFetch("/api/telegram/link-token", { method: "POST" });
      if (!response.ok) throw new Error(String(response.status));
      const link = (await response.json()) as LinkResponse;
      setLinkUrl(link.url);
      window.open(link.url, "_blank", "noopener,noreferrer");
    } catch {
      setError(ar ? "تعذر إنشاء رابط الربط. تأكد من تشغيل الباك إند." : "Could not create a linking link.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnectTelegram() {
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch("/api/telegram/link", { method: "DELETE" });
      if (!response.ok) throw new Error(String(response.status));
      setLinkUrl(null);
      setStatus((prev) => (prev ? { ...prev, linked: false, linkedAt: null } : prev));
    } catch {
      setError(ar ? "تعذر فصل ربط تيليجرام." : "Could not disconnect Telegram.");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!linkUrl) return;
    try {
      await navigator.clipboard.writeText(linkUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const botHandle = status?.botUsername ? `@${status.botUsername}` : null;
  const linkedDate =
    status?.linkedAt && Number.isFinite(status.linkedAt)
      ? new Intl.DateTimeFormat(ar ? "ar-EG" : "en-EG", { dateStyle: "medium", timeStyle: "short" }).format(
          new Date(status.linkedAt * 1000),
        )
      : null;

  return (
    <section className="sheet space-y-4 border border-rule p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-rule pb-3">
        <div className="flex items-center gap-2.5">
          <TelegramLogo className="size-5 shrink-0 text-[#0e7bb5] dark:text-[#5cc2f0]" />
          <div>
            <h2 className="font-display text-lg font-bold text-ink">
              {ar ? "ربط تيليجرام" : "Connect Telegram"}
            </h2>
            {botHandle && (
              <p dir="ltr" className="text-xs font-medium text-ink-2">
                {botHandle}
              </p>
            )}
          </div>
        </div>

        {status?.configured && (
          <span
            className={
              status.linked
                ? "inline-flex items-center gap-1.5 rounded-full bg-green-soft px-3 py-1 text-xs font-bold text-green"
                : "inline-flex items-center rounded-full border border-rule px-3 py-1 text-xs font-medium text-ink-2"
            }
          >
            {status.linked && <Check className="size-3.5" aria-hidden="true" />}
            {status.linked ? (ar ? "متصل" : "Connected") : ar ? "غير مرتبط" : "Not linked"}
          </span>
        )}
      </div>

      {status && !status.configured ? (
        <p className="text-sm text-ink-2">
          {ar
            ? "بوت تيليجرام غير مفعّل حاليًا على السيرفر. أضف متغيرات البوت في الباك إند."
            : "Telegram bot environment variables are not configured on the backend yet."}
        </p>
      ) : status?.linked ? (
        <div className="space-y-4">
          <p className="text-sm text-ink-2">
            {ar
              ? "حسابك مربوط بنجاح. ابعت رسالة نصية أو فويس أو صورة فاتورة للبوت وهتظهر هنا في دفترك للمراجعة قبل الحفظ."
              : "Your private Telegram chat is linked. Send text, voice notes, or receipt photos and confirm before saving."}
            {linkedDate ? (ar ? ` (تم الربط: ${linkedDate})` : ` (Linked ${linkedDate})`) : ""}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            {status.botUrl && (
              <a
                href={status.botUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-green px-5 text-sm font-bold text-paper transition-colors hover:opacity-95"
              >
                <ExternalLink className="size-4" aria-hidden="true" />
                {ar ? "افتح البوت في تيليجرام" : "Open bot in Telegram"}
              </a>
            )}
            <Button type="button" variant="outline" className="min-h-11 gap-2" onClick={() => void disconnectTelegram()} disabled={busy}>
              <Unlink className="size-4" aria-hidden="true" />
              {busy ? (ar ? "جارٍ الفصل…" : "Disconnecting…") : ar ? "فصل الربط" : "Disconnect"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-ink-2">
            {ar
              ? "اربط محادثة تيليجرام الخاصة بك بحساب مصروف. الكود يعمل مرة واحدة وينتهي خلال عشر دقائق."
              : "Link your private Telegram chat to this Masroof account. The code is single-use and expires in ten minutes."}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" className="min-h-11" onClick={() => void connectTelegram()} disabled={busy}>
              {busy
                ? ar
                  ? "جارٍ التحضير…"
                  : "Preparing…"
                : linkUrl
                  ? ar
                    ? "إنشاء رابط جديد"
                    : "New link"
                  : ar
                    ? "ربط تيليجرام"
                    : "Connect Telegram"}
            </Button>

            {linkUrl && (
              <Button type="button" variant="outline" className="min-h-11 gap-1.5" onClick={() => void loadStatus(true)} disabled={checking}>
                <RefreshCw className={`size-4 ${checking ? "animate-spin" : ""}`} aria-hidden="true" />
                {ar ? "تحديث الحالة" : "Check status"}
              </Button>
            )}
          </div>

          {linkUrl && (
            <div className="space-y-2 rounded-sm border border-dashed border-rule bg-paper-2 p-3.5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <a className="inline-flex min-h-11 items-center gap-1.5 font-bold text-green underline" href={linkUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
                  {ar
                    ? `افتح ${botHandle ?? "البوت"} في تيليجرام واضغط Start`
                    : `Open ${botHandle ?? "bot"} in Telegram & tap Start`}
                </a>
                <Button type="button" variant="ghost" size="sm" className="min-h-11 gap-1.5" onClick={() => void copyLink()}>
                  {copied ? <Check className="size-4 text-green" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                  {copied ? (ar ? "تم النسخ" : "Copied") : ar ? "نسخ الرابط" : "Copy link"}
                </Button>
              </div>
              <p className="text-xs text-ink-2">
                {ar ? "بعد الضغط على Start في تيليجرام هتتحدّث الحالة هنا تلقائيًا." : "Status updates automatically once you tap Start in Telegram."}
              </p>
            </div>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-stamp">
          {error}
        </p>
      )}
    </section>
  );
}
