import type { CSSProperties } from "react";
import type { MarketingCopy } from "@/lib/marketing-copy";
import { Words } from "./Words";

/*
 * Drawn in a 600×340 box, time running left to right; the SVG mirrors in RTL and the labels are
 * HTML placed by percentage so they never mirror. Income sits at y=80, today at x=330, and the
 * projection meets income at x=520 (day 28 of 30).
 */
const AXES = "M40 22 C39 120 41 220 40 318 C200 319 400 317 580 318";
const INCOME = "M40 80 C180 78 360 82 580 79";
const SPEND = "M40 316 C70 300 92 296 118 284 C140 262 150 268 176 252 C200 236 214 240 240 222 C262 206 276 210 300 190 C312 182 322 176 330 170";
const PROJECTION = "M330 170 C390 140 450 112 520 80 C540 71 556 64 574 56";
const CIRCLE = "M536 76 C538 60 522 52 508 58 C494 64 496 92 514 96 C530 99 540 86 534 72";
const TODAY = "M330 300 C331 250 329 210 330 176";
const SPENT_AREA = `${SPEND} L330 318 L40 318 Z`;

/** A stroke's place in the drawing order, as a range of the figure's scroll timeline. */
const at = (from: number, to: number) => ({ "--from": `cover ${from}%`, "--to": `cover ${to}%` }) as CSSProperties;

const pct = (x: number, y: number) => ({ insetInlineStart: `${(x / 600) * 100}%`, top: `${(y / 340) * 100}%` });

/**
 * The month as a ballpoint drawing on graph paper, drawn stroke by stroke as it scrolls: the axes, income
 * as a ruled line, what has been spent in green with the area under it hatched, the same pace dashed on,
 * and the run-out day circled in red with a note. A worked example, not live data.
 */
export function MonthSketch({ c }: { c: MarketingCopy }) {
  const key: [string, string, string?][] = [
    [c.sketchSpend, "text-green"],
    [c.sketchIncome, "text-ink"],
    [c.sketchPace, "text-amber", "6 5"],
  ];
  return (
    <section aria-labelledby="sketch-title" className="screen border-t border-rule">
      <div className="wrap grid items-center gap-12 lg:grid-cols-[.8fr_1.2fr] lg:gap-16">
        <div className="grid gap-6">
          <h2 id="sketch-title" className="headline">
            <Words text={c.sketchTitle} />
          </h2>
          <p className="prose-serif">{c.sketchBody}</p>
          <ul className="grid gap-2.5 text-sm">
            {key.map(([label, color, dash]) => (
              <li key={label} className="flex items-center gap-3">
                <svg aria-hidden viewBox="0 0 40 8" className={`ballpoint h-2 w-10 ${color}`} fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray={dash} strokeLinecap="round">
                  <path d="M2 5 C14 3 26 6 38 3" />
                </svg>
                {label}
              </li>
            ))}
          </ul>
        </div>
        <figure className="solid-on-hover relative rotate-[0.6deg] rounded-[3px] paper-stock p-3 shadow-[var(--shadow-2)] sm:p-5" aria-label={`${c.sketchTitle} ${c.exampleLabel}`}>
          <span aria-hidden className="tape -top-3 start-10 -rotate-3" />
          <div className="draw-on-scroll graph-paper relative aspect-[600/340] w-full rounded-lg">
            <svg viewBox="0 0 600 340" className="ballpoint absolute inset-0 size-full overflow-visible rtl:-scale-x-100" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <defs>
                <pattern id="sketch-hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(-50)">
                  <line x1="0" y1="0" x2="0" y2="9" stroke="var(--blue)" strokeWidth="1.3" />
                </pattern>
                <mask id="sketch-proj">
                  <path className="d" pathLength={1} d={PROJECTION} stroke="#fff" strokeWidth="8" style={at(30, 40)} />
                </mask>
              </defs>
              <path className="d" pathLength={1} d={AXES} stroke="var(--ink-2)" strokeWidth="2" style={at(4, 16)} />
              <path className="d" pathLength={1} d={INCOME} stroke="var(--ink)" strokeWidth="2.2" style={at(12, 20)} />
              <path className="ink-in" d={SPENT_AREA} fill="url(#sketch-hatch)" opacity="0.45" stroke="none" style={at(26, 34)} />
              <path className="d" pathLength={1} d={SPEND} stroke="var(--green)" strokeWidth="4" style={at(16, 28)} />
              <path d={PROJECTION} stroke="var(--amber)" strokeWidth="3" strokeDasharray="9 8" mask="url(#sketch-proj)" />
              <path className="d" pathLength={1} d={TODAY} stroke="var(--ink-2)" strokeWidth="1.6" style={at(28, 32)} />
              <path className="d" pathLength={1} d={CIRCLE} stroke="var(--margin)" strokeWidth="3" style={at(40, 47)} />
            </svg>
            <span className="absolute -translate-y-full pb-1 text-sm font-bold text-ink" style={pct(48, 80)}>
              {c.sketchIncome}
            </span>
            <span className="absolute -translate-x-1/2 pt-1 text-xs font-bold text-ink-2 rtl:translate-x-1/2" style={pct(330, 318)}>
              {c.sketchToday}
            </span>
            <span className="ink-in absolute -translate-x-1/2 -translate-y-full -rotate-3 pb-1 font-serif text-base leading-none font-bold whitespace-nowrap text-margin rtl:translate-x-1/2 sm:text-lg" style={{ ...pct(520, 54), ...at(45, 50) }}>
              {c.sketchRunOut}
            </span>
          </div>
          <figcaption className="sr-only">{c.exampleLabel}</figcaption>
        </figure>
      </div>
    </section>
  );
}
