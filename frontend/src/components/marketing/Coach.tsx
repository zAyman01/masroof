import type { CSSProperties } from "react";
import { localDigits, type Lang } from "@/lib/i18n";
import type { MarketingCopy } from "@/lib/marketing-copy";
import { Words } from "./Words";

/** Six example cycles in hundreds of pounds: fixed then variable. */
/** A stroke's place in the drawing order, as a range of the chart's scroll timeline. */
const at = (from: number, to: number) => ({ "--from": `cover ${from}%`, "--to": `cover ${to}%` }) as CSSProperties;

const CYCLES: [number, number][] = [
  [61, 52],
  [61, 58],
  [63, 49],
  [63, 61],
  [63, 55],
  [63, 44],
];

/**
 * Pattern Coach: a margin note in red pen with the records it came from, and the last six cycles as
 * ballpoint bars drawn one after another as the chart scrolls in, fixed hatched and variable in solid ink,
 * so the two never rely on colour alone.
 */
export function Coach({ c, lang }: { c: MarketingCopy; lang: Lang }) {
  const max = 130;
  return (
    <section aria-labelledby="coach-title" className="screen border-t border-rule paper-stock-2">
      <div className="wrap grid items-center gap-14 lg:grid-cols-2 lg:gap-20">
        <div className="grid gap-6">
          <h2 id="coach-title" className="headline">
            <Words text={c.coachTitle} />
          </h2>
          <p className="prose-serif">{c.coachBody}</p>
          <aside aria-label={c.exampleLabel} className="relative mt-2 max-w-md border-s-[3px] border-margin paper-stock py-4 ps-5 pe-4 shadow-[var(--shadow-1)]">
            <p className="font-display font-bold">{c.coachNoteTitle}</p>
            <p className="mt-1 text-ink-2">{c.coachNoteBody}</p>
            <p className="mt-3 text-sm font-bold text-green underline decoration-green/40 underline-offset-[6px]">{c.coachNoteRecords}</p>
          </aside>
        </div>

        <figure aria-labelledby="cycles-title" className="solid-on-hover grid gap-5">
          <figcaption>
            <b id="cycles-title" className="block font-display text-2xl">
              {c.cyclesTitle}
            </b>
            <span className="text-ink-2">{c.cyclesBody}</span>
          </figcaption>
          <svg viewBox="0 0 600 300" className="draw-on-scroll w-full overflow-visible" role="img" aria-label={`${c.cyclesTitle}. ${c.exampleLabel}`}>
            <defs>
              <pattern id="cycles-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="7" stroke="var(--chart-2)" strokeWidth="2" />
              </pattern>
            </defs>
            <path className="d ballpoint" pathLength={1} d="M10 262 C200 263 400 261 590 262" stroke="var(--ink-2)" strokeWidth="2" fill="none" style={at(6, 16)} />
            {CYCLES.map(([fixed, variable], i) => {
              const x = 30 + (lang === "ar" ? CYCLES.length - 1 - i : i) * 95;
              const hf = (fixed / max) * 240;
              const hv = (variable / max) * 240;
              return (
                <g key={i} className="ballpoint">
                  <rect className="ink-in" x={x} y={262 - hf} width="30" height={hf} fill="url(#cycles-hatch)" rx="2" style={at(16 + i * 4, 22 + i * 4)} />
                  <rect className="d" pathLength={1} x={x} y={262 - hf} width="30" height={hf} fill="none" stroke="var(--chart-2)" strokeWidth="2" rx="2" style={at(12 + i * 4, 18 + i * 4)} />
                  <rect className="ink-in" x={x + 34} y={262 - hv} width="30" height={hv} fill="var(--chart-1)" rx="2" style={at(18 + i * 4, 24 + i * 4)} />
                  <rect className="d" pathLength={1} x={x + 34} y={262 - hv} width="30" height={hv} fill="none" stroke="var(--chart-1)" strokeWidth="2" rx="2" style={at(14 + i * 4, 20 + i * 4)} />
                  <text x={x + 32} y="290" textAnchor="middle" className="fill-ink-2 text-[15px]">
                    {localDigits(i + 1, lang)}
                  </text>
                </g>
              );
            })}
          </svg>
          <ul className="flex gap-6 text-sm">
            <li className="flex items-center gap-2">
              <span aria-hidden className="hatch inline-block size-4 rounded-sm border-2 border-chart-2 text-chart-2" />
              {c.cyclesFixed}
            </li>
            <li className="flex items-center gap-2">
              <span aria-hidden className="inline-block size-4 rounded-sm bg-chart-1" />
              {c.cyclesVariable}
            </li>
          </ul>
        </figure>
      </div>
    </section>
  );
}
