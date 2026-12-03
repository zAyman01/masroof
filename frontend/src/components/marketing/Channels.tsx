import { formatMoney } from "@masroof/domain/money";
import { Check, Smartphone } from "lucide-react";
import type { CSSProperties } from "react";
import type { Lang } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";
import { cn } from "@/lib/utils";
import { TelegramLogo, WhatsAppLogo } from "./BrandIcons";
import { Words } from "./Words";

/**
 * Messaging channels section: a double-ruled ledger index of available surfaces (web app,
 * Telegram bot, upcoming WhatsApp bot) paired with a physical desk composition showing a taped
 * chat dispatch flowing into a torn, stamped ledger entry slip.
 */
export function Channels({ c, lang }: { c: MarketingCopy; lang: Lang }) {
  const messages = c.channelsChat.split(";").map((row) => row.split("|"));
  const channels = [
    {
      key: "web",
      label: c.channelsWeb,
      icon: <Smartphone className="size-4 shrink-0 text-green" aria-hidden="true" />,
      soon: false,
    },
    {
      key: "telegram",
      label: c.channelsTelegram,
      icon: <TelegramLogo className="size-4 shrink-0 text-[#0e7bb5] dark:text-[#5cc2f0]" />,
      soon: false,
    },
    {
      key: "whatsapp",
      label: c.channelsWhatsapp,
      icon: <WhatsAppLogo className="size-4 shrink-0 text-[#15803d] dark:text-[#4ade80]" />,
      soon: true,
    },
  ];

  return (
    <section id="channels" aria-labelledby="channels-title" className="screen scroll-mt-16 border-t border-rule">
      <div className="wrap grid items-center gap-12 lg:grid-cols-[1.05fr_.95fr] lg:gap-16">
        <div className="grid min-w-0 gap-5">
          <h2 id="channels-title" className="headline">
            <Words text={c.channelsTitle} />
          </h2>
          <p className="prose-serif">{c.channelsBody}</p>

          <ul className="mt-2 border-t-[3px] border-double border-ink">
            {channels.map((ch) => (
              <li key={ch.key} className="flex flex-wrap items-center gap-3 border-b border-rule py-4 sm:flex-nowrap">
                {ch.icon}
                <span className="font-display text-lg font-bold text-ink">{ch.label}</span>
                <span aria-hidden="true" className="leader hidden sm:block" />
                {ch.soon ? (
                  <span className="ms-auto shrink-0 rounded-[3px] border border-dashed border-ink-2/50 px-2.5 py-0.5 text-xs font-bold text-ink-2 sm:ms-0">
                    {c.soonLabel}
                  </span>
                ) : (
                  <span className="ms-auto inline-flex shrink-0 items-center gap-1.5 text-sm font-bold text-green sm:ms-0">
                    <Check className="size-4" aria-hidden="true" />
                    {c.availableLabel}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>

        <figure aria-label={c.exampleLabel} className="relative mx-auto w-full min-w-0 max-w-md px-1 sm:px-0">
          {/* Upper dispatch: taped chat note */}
          <div className="relative">
            <span aria-hidden="true" className="tape -top-3 end-8 rotate-[2.5deg]" />
            <div className="sheet border border-rule p-4 sm:p-5">
              <div className="flex items-center gap-2.5 border-b border-dashed border-rule pb-3">
                <TelegramLogo className="size-5 text-[#0e7bb5] dark:text-[#5cc2f0]" />
                <span className="font-display text-lg font-bold text-ink">{c.channelsBotName}</span>
                <span className="ms-auto font-hand text-xs text-ink-2">{c.exampleLabel}</span>
              </div>
              <div className="mt-4 flex flex-col gap-2.5">
                {messages.map(([who, text], i) => {
                  const isMe = who === "me";
                  return (
                    <p
                      key={i}
                      className={cn(
                        "max-w-[85%] rounded-[4px] px-3.5 py-2 text-sm leading-relaxed",
                        isMe
                          ? "self-end border-e-[3px] border-e-green bg-green-soft font-medium text-ink"
                          : "self-start border border-rule bg-paper-2 text-ink-2",
                      )}
                    >
                      {text}
                    </p>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Hand-drawn connector arrow from chat confirmation into the ledger slip */}
          <div aria-hidden="true" className="draw-on-scroll relative z-[1] flex justify-center py-1">
            <svg viewBox="0 0 60 36" className="h-9 w-14 text-margin rtl:-scale-x-100" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path className="d" pathLength={1} d="M24 2 C25 14 29 22 33 31" style={{ "--from": "entry 35%", "--to": "cover 40%" } as CSSProperties} />
              <path className="d" pathLength={1} d="M25 26 L33 32 L38 23" style={{ "--from": "cover 36%", "--to": "cover 45%" } as CSSProperties} />
            </svg>
          </div>

          {/* Lower overlapping piece: torn, stamped ledger slip (stamp sits outside `.torn`'s clip-path) */}
          <div className="relative z-[2] -mt-2 ms-3 sm:ms-10 sm:-rotate-[1deg]">
            <span aria-hidden="true" className="stamp absolute -top-3 end-4 z-[3] rotate-[-9deg] bg-paper/90 px-2.5 py-0.5 text-sm">
              {c.receiptSaved}
            </span>
            <div className="torn paper-stock border border-rule/80 px-5 pt-4 pb-7 shadow-[var(--shadow-2)]">
              <p className="text-xs font-bold text-margin">{c.receiptTitle}</p>
              <div className="mt-1.5 flex items-baseline justify-between gap-4 border-b border-dashed border-rule pb-2">
                <span className="font-hand text-xl text-blue">{lang === "ar" ? "سوبرماركت" : "Groceries"}</span>
                <span className="num font-display text-xl font-bold text-green">{formatMoney(12_000, lang)}</span>
              </div>
            </div>
          </div>
        </figure>
      </div>
    </section>
  );
}
