import { memo, type ReactNode } from "react";
import Link from "next/link";
import { MessageSquareTextIcon } from "lucide-react";
import { formatMoney } from "@masroof/domain/money";
import { NativeSelect } from "@/components/ui/native-select";
import type { SpendingChannelOption } from "@/components/SpendingChannelPicker";
import { catName } from "@/lib/category-options";
import { channelKindName } from "@/lib/channel-kind";
import type { LedgerRow } from "@/lib/dashboard";
import { localDigits, shortDate, type Dict, type Lang } from "@/lib/i18n";
import { pageTotal } from "@/lib/ledger-page";
import { safeUrl } from "@/lib/safe-url";
import { cn } from "@/lib/utils";

export type EvidenceThumb = { id: number; url: string; mimeType: string };

/**
 * Records as a page of the account book: red header rule, red column rules, the item ("البيان")
 * handwritten, the amount in tabular Plex, and an optional double-ruled page total of the expenses.
 * Each row is anchored as `#txn-<id>`; the `highlight` one is marked.
 */
export const LedgerTable = memo(function LedgerTable({
  rows,
  t,
  lang,
  caption,
  highlight,
  total = false,
  action,
  spendingChannels = [],
  onSpendingChannelChange,
  evidenceByTxn,
  chatByTxn,
}: {
  rows: LedgerRow[];
  t: Dict;
  lang: Lang;
  caption: string;
  highlight?: string;
  total?: boolean;
  action?: (row: LedgerRow) => ReactNode;
  spendingChannels?: SpendingChannelOption[];
  onSpendingChannelChange?: (id: number, spendingChannelId: number | null) => void;
  evidenceByTxn?: Record<number, EvidenceThumb[]>;
  chatByTxn?: Record<number, string>;
}) {
  const rule = "border-margin/55";
  const hasSpendingChannels = Boolean(onSpendingChannelChange && spendingChannels.some((channel) => !channel.archived));
  return (
    <div data-lenis-prevent tabIndex={0} role="region" aria-label={caption} className="overflow-x-auto rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      <table className="w-full border-collapse text-[15px]">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b-2 border-margin text-xs font-bold text-margin">
            <th scope="col" className={cn("border-e px-1.5 py-1.5 text-start sm:px-2", rule)}>
              {t.tblDate}
            </th>
            <th scope="col" className="px-1.5 py-1.5 text-start sm:px-2">
              {t.tblItem}
            </th>
            {hasSpendingChannels && (
              <th scope="col" className="px-1.5 py-1.5 text-start sm:px-2">
                {t.spendingChannel}
              </th>
            )}
            <th scope="col" className={cn("border-s px-1.5 py-1.5 text-end sm:px-2", rule)}>
              {t.tblAmount}
            </th>
            {action && (
              <th scope="col" className="w-11 px-0">
                <span className="sr-only">{t.tblActions}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const income = r.type === "income";
            const tag = income ? t.tagIncome : r.nature === "fixed" ? t.tagFixed : t.tagVariable;
            const extra = r.note || r.merchantNorm;
            return (
              // `txn-<id>` anchors: evidence chips (chat, insights) link straight to a record.
              <tr
                key={r.id}
                id={`txn-${r.id}`}
                className={cn(
                  "scroll-mt-20 border-b border-rule align-middle",
                  highlight === `#txn-${r.id}` && "bg-paper-2 shadow-[inset_3px_0_0_var(--amber)] rtl:shadow-[inset_-3px_0_0_var(--amber)]",
                )}
              >
                <td className={cn("num border-e px-1.5 py-1.5 text-xs whitespace-nowrap text-ink-2 sm:px-2 sm:text-sm", rule)}>
                  {shortDate(r.date, lang)}
                  <span dir="ltr" className="block text-[11px]">
                    {localDigits(`#${r.id}`, lang)}
                  </span>
                </td>
                <td className="min-w-0 px-1.5 py-1.5 sm:px-2">
                  <span className="font-hand text-base leading-tight sm:text-lg">{catName(r, lang)}</span>
                  <span className="block line-clamp-2 text-xs whitespace-normal break-words text-ink-2">
                    {tag}
                    {extra ? (
                      <>
                        {" · "}
                        <bdi>{extra}</bdi>
                      </>
                    ) : null}
                  </span>
                  {(evidenceByTxn?.[r.id]?.length ?? 0) > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {evidenceByTxn![r.id].map((e) => (
                        <a
                          key={e.id}
                          href={safeUrl(e.url)}
                          target="_blank"
                          rel="noreferrer"
                          data-cursor="zoom"
                          className="relative block size-8 overflow-hidden rounded-sm border border-rule bg-paper-2 outline-none after:absolute after:-inset-1.5 focus-visible:ring-2 focus-visible:ring-ring/50"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={safeUrl(e.url, { image: true })} alt={t.receiptPhoto} className="size-full object-cover" loading="lazy" />
                        </a>
                      ))}
                    </div>
                  )}
                  {chatByTxn?.[r.id] && (
                    <div className="mt-1.5">
                      <Link
                        href={`/ask?chat=${encodeURIComponent(chatByTxn[r.id])}`}
                        className="relative inline-flex min-h-8 items-center gap-1 rounded-full border border-green/35 bg-green-soft/60 px-2.5 py-1 text-[11px] font-bold text-green outline-none after:absolute after:-inset-1.5 transition-colors hover:border-green hover:bg-green-soft focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        <MessageSquareTextIcon className="size-3" aria-hidden />
                        {t.ledgerOpenChat}
                      </Link>
                    </div>
                  )}
                </td>
                {hasSpendingChannels && (
                  <td className="px-1.5 py-1.5 sm:px-2">
                    <NativeSelect
                      aria-label={`${t.spendingChannel} ${localDigits(`#${r.id}`, lang)}`}
                      value={r.spendingChannelId === null || r.spendingChannelId === undefined ? "" : String(r.spendingChannelId)}
                      onChange={(e) => onSpendingChannelChange?.(r.id, e.target.value === "" ? null : Number(e.target.value))}
                    >
                      <option value="">{t.unassigned}</option>
                      {spendingChannels
                        .filter((channel) => !channel.archived || channel.id === r.spendingChannelId)
                        .map((channel) => (
                          <option key={channel.id} value={channel.id}>
                            {channelKindName(channel.kindName, lang)}
                          </option>
                        ))}
                    </NativeSelect>
                  </td>
                )}
                <td className={cn("num border-s px-2 py-1.5 text-end font-semibold whitespace-nowrap", rule, income && "text-green")}>
                  {income ? "+" : ""}
                  {formatMoney(r.amount, lang)}
                </td>
                {action && <td className="px-0 py-1">{action(r)}</td>}
              </tr>
            );
          })}
        </tbody>
        {total && rows.length > 0 && (
          <tfoot>
            <tr className="border-b-[3px] border-double border-ink font-display text-lg font-bold">
              <td className={cn("border-e", rule)} />
              <td className="px-2 py-2">{t.pageTotal}</td>
              {hasSpendingChannels && <td />}
              <td className={cn("num border-s px-2 py-2 text-end font-sans whitespace-nowrap", rule)}>{formatMoney(pageTotal(rows), lang)}</td>
              {action && <td />}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
});
