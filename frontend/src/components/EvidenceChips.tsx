import Link from "next/link";
import { fill } from "@/lib/insights";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";

const MAX_SHOWN = 8;

/**
 * The record ids an answer or insight was computed from, as `#id` chips that open the record
 * in the full ledger (`/ledger#txn-<id>`). Shows the first MAX_SHOWN and counts the rest.
 */
export function EvidenceChips({ ids, t, lang }: { ids: number[]; t: Dict; lang: Lang }) {
  if (ids.length === 0) return null;
  const shown = ids.slice(0, MAX_SHOWN);
  const rest = ids.length - shown.length;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="sr-only">{t.evidenceLabel}</span>
      <ul className="contents">
        {shown.map((id) => (
          <li key={id}>
            <Link
              href={`/ledger#txn-${id}`}
              dir="ltr"
              className="num relative inline-flex h-7 items-center rounded-sm border border-dashed border-green/45 px-2 text-xs font-medium text-green outline-none transition-colors after:absolute after:-inset-2 hover:border-green hover:bg-green-soft focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {localDigits(`#${id}`, lang)}
            </Link>
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <span className="text-xs text-ink-2">{fill(t.evidenceMore, { n: localDigits(rest, lang) })}</span>
      )}
    </div>
  );
}
