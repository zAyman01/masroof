"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, ExternalLink, RefreshCw, Unlink } from "lucide-react";
import { TelegramLogo } from "@/components/marketing/BrandIcons";
import { Button, buttonVariants } from "@/components/ui/button";
import { apiFetch } from "@/lib/api";
import { safeUrl, safeWindowUrl } from "@/lib/safe-url";
import { cn } from "@/lib/utils";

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
      const url = safeWindowUrl(link.url);
      if (!url) throw new Error("unsafe link url");
      setLinkUrl(url);
      window.open(url, "_blank", "noopener,noreferrer");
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
    <section className="sheet paper-stock space-y-4 border border-rule p-5 shadow-[var(--shadow-1)] sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-rule pb-3.5">
        <div className="flex items-center gap-3">
          <div className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-rule bg-paper-2">
            <TelegramLogo className="size-5 text-[#0e7bb5] dark:text-[#5cc2f0]" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-ink">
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
            className={cn(
              "inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-semibold",
              status.linked
                ? "border-green/30 bg-green-soft text-green"
                : "border-rule bg-paper-2 text-ink-2",
            )}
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
          <p className="text-sm leading-relaxed text-ink-2">
            {ar
              ? "حسابك مربوط بنجاح. ابعت رسالة نصية أو فويس أو صورة فاتورة للبوت، أو عدّل أهدافك والتزاماتك وبنودك وهيطلب تأكيدك قبل الحفظ."
              : "Your private Telegram chat is linked. Send text, voice notes, or receipt photos, or manage goals, bills, and targets — nothing is saved until you confirm."}
            {linkedDate ? (ar ? ` (تم الربط: ${linkedDate})` : ` (Linked ${linkedDate})`) : ""}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            {status.botUrl && (
              <a
                href={safeUrl(status.botUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants({ variant: "default" }), "h-11 gap-2 px-4")}
              >
                <TelegramLogo className="size-4 shrink-0" aria-hidden="true" />
                <span>{ar ? "افتح البوت في تيليجرام" : "Open bot in Telegram"}</span>
                <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
              </a>
            )}
            <Button
              type="button"
              variant="destructive"
              className="h-11 gap-2 px-4"
              onClick={() => void disconnectTelegram()}
              disabled={busy}
            >
              <Unlink className="size-4 shrink-0" aria-hidden="true" />
              <span>{busy ? (ar ? "جارٍ الفصل…" : "Disconnecting…") : ar ? "فصل الربط" : "Disconnect"}</span>
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-ink-2">
            {ar
              ? "اربط محادثة تيليجرام الخاصة بك بحساب مصروف. الكود يعمل مرة واحدة وينتهي خلال عشر دقائق."
              : "Link your private Telegram chat to this Masroof account. The code is single-use and expires in ten minutes."}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              className="h-11 gap-2 px-4"
              onClick={() => void connectTelegram()}
              disabled={busy}
            >
              <TelegramLogo className="size-4 shrink-0" aria-hidden="true" />
              <span>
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
              </span>
            </Button>

            {linkUrl && (
              <Button
                type="button"
                variant="outline"
                className="h-11 gap-2 border-dashed px-4"
                onClick={() => void loadStatus(true)}
                disabled={checking}
              >
                <RefreshCw className={cn("size-4 shrink-0", checking && "animate-spin")} aria-hidden="true" />
                <span>{ar ? "تحديث الحالة" : "Check status"}</span>
              </Button>
            )}
          </div>

          {linkUrl && (
            <div className="space-y-3 rounded-sm border border-dashed border-rule bg-paper-2/70 p-3.5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <a
                  href={safeUrl(linkUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(buttonVariants({ variant: "default" }), "h-11 gap-2 px-4")}
                >
                  <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
                  <span>
                    {ar
                      ? `افتح ${botHandle ?? "البوت"} في تيليجرام واضغط Start`
                      : `Open ${botHandle ?? "bot"} in Telegram & tap Start`}
                  </span>
                </a>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 gap-2 border-dashed px-3.5"
                  onClick={() => void copyLink()}
                >
                  {copied ? (
                    <Check className="size-4 shrink-0 text-green" aria-hidden="true" />
                  ) : (
                    <Copy className="size-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{copied ? (ar ? "تم النسخ" : "Copied") : ar ? "نسخ الرابط" : "Copy link"}</span>
                </Button>
              </div>
              <p className="text-xs text-ink-2">
                {ar
                  ? "بعد الضغط على Start في تيليجرام هتتحدّث الحالة هنا تلقائيًا."
                  : "Status updates automatically once you tap Start in Telegram."}
              </p>
            </div>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm font-medium text-stamp">
          {error}
        </p>
      )}
    </section>
  );
}
