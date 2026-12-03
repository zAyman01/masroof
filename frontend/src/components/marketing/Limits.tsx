import type { CSSProperties } from "react";
import type { MarketingCopy } from "@/lib/marketing-copy";
import { Words } from "./Words";

/** What Masroof refuses to do, on the green cloth band: three refusals a reader can check, each crossed out in red ballpoint, stroke by stroke, as it scrolls in. */
export function Limits({ c }: { c: MarketingCopy }) {
  const items = c.limits.split(";").map((r) => r.split("|"));
  return (
    <section aria-labelledby="limits-title" className="screen cloth text-cover-fg">
      <div className="wrap grid gap-14">
        <h2 id="limits-title" className="headline max-w-[18ch] text-paper dark:text-ink">
          <Words text={c.limitsTitle} />
        </h2>
        <ul className="grid gap-10 md:grid-cols-3 md:gap-8">
          {items.map(([title, body], i) => (
            <li key={title} className="solid-on-hover grid content-start gap-3 border-t border-cover-fg/25 pt-6">
              <svg aria-hidden viewBox="0 0 40 40" className="draw-on-scroll ballpoint size-9 text-[#e39a8c]" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round">
                <path className="d" pathLength={1} d="M8 9c8 7 16 15 24 23" style={{ "--from": `cover ${12 + i * 6}%`, "--to": `cover ${20 + i * 6}%` } as CSSProperties} />
                <path className="d" pathLength={1} d="M31 8c-7 8-15 16-23 24" style={{ "--from": `cover ${20 + i * 6}%`, "--to": `cover ${28 + i * 6}%` } as CSSProperties} />
              </svg>
              <b className="font-display text-2xl leading-snug text-paper dark:text-ink">{title}</b>
              <p className="font-serif text-lg leading-relaxed">{body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
