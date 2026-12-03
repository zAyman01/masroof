import { formatMoney } from "@masroof/domain/money";
import { CalendarCheck, Lightbulb, MessagesSquare, Mic, Receipt, Target } from "lucide-react";
import type { ComponentType } from "react";
import type { Lang } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";
import { cn } from "@/lib/utils";
import { TelegramLogo, WhatsAppLogo } from "./BrandIcons";
import { Words } from "./Words";

const ICONS: Record<string, ComponentType<{ className?: string }>> = {
  voice: Mic,
  talk: MessagesSquare,
  daily: CalendarCheck,
  coach: Lightbulb,
  goals: Target,
  receipts: Receipt,
  telegram: TelegramLogo,
  whatsapp: WhatsAppLogo,
};

function iconColor(id: string) {
  if (id === "telegram") return "text-[#0e7bb5] dark:text-[#5cc2f0]";
  if (id === "whatsapp") return "text-[#15803d] dark:text-[#4ade80]";
  return "text-green";
}

/**
 * Inside the notebook: a sticky editorial column with one taped Q&A ledger slip beside a calm,
 * unified 2x4 double-ruled ledger grid listing all eight capabilities.
 */
export function Features({ c, lang }: { c: MarketingCopy; lang: Lang }) {
  const rows = c.features.split(";").map((row) => row.split("|"));

  return (
    <section id="features" aria-labelledby="features-title" className="screen scroll-mt-16 border-t border-rule paper-stock-2">
      <div className="wrap grid items-start gap-12 lg:grid-cols-[.82fr_1.18fr] lg:gap-16">
        <div className="grid min-w-0 gap-5 lg:sticky lg:top-28">
          <p className="kicker">{c.featuresEyebrow}</p>
          <h2 id="features-title" className="headline">
            <Words text={c.featuresTitle} />
          </h2>
          <p className="prose-serif">{c.featuresBody}</p>

          <aside aria-label={c.exampleLabel} className="relative mt-3 max-w-sm">
            <span aria-hidden="true" className="tape -top-3 end-8 rotate-[2deg]" />
            <div className="sheet ruled pad-margin border border-rule/80 py-5 pe-5">
              <p className="font-hand text-xl leading-8 text-blue">
                {lang === "ar" ? "أقدر أشتري موبايل بـ ٣٠٠٠؟" : "Can I afford a 3,000 phone?"}
              </p>
              <p className="mt-2 text-sm leading-7 text-ink">
                {lang === "ar"
                  ? "باقي ١٬١٤٥ بعد الفواتير — هدفك يتأخر شهرين."
                  : "1,145 EGP left after bills — goal slips 2 months."}
              </p>
              <div className="mt-3 flex items-baseline justify-between border-t border-dashed border-rule pt-2.5 text-xs">
                <span className="text-ink-2">{c.mathPerDay}</span>
                <span className="num font-hand text-lg font-bold text-green">{formatMoney(30_000, lang)}</span>
              </div>
            </div>
          </aside>
        </div>

        <ul className="grid min-w-0 gap-x-10 border-t-2 border-ink sm:grid-cols-2">
          {rows.map(([id, title, body]) => {
            const Icon = ICONS[id] ?? Mic;
            return (
              <li key={id} className="grid content-start gap-2 border-b border-rule py-5">
                <div className="flex items-center gap-2.5">
                  <Icon className={cn("size-[18px] shrink-0", iconColor(id))} aria-hidden="true" />
                  <h3 className="font-display text-xl font-bold text-ink">{title}</h3>
                  {id === "whatsapp" && (
                    <span className="ms-auto shrink-0 rounded-[3px] border border-dashed border-ink-2/45 px-2 py-0.5 text-xs font-medium text-ink-2">
                      {c.soonLabel}
                    </span>
                  )}
                </div>
                <p className="text-[0.9375rem] leading-relaxed text-ink-2">{body}</p>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
