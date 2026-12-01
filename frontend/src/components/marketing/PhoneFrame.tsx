import { CheckIcon, MicIcon, SendIcon } from "lucide-react";
import type { MarketingCopy } from "@/lib/marketing-copy";

/** A static mock of the Ask page, labelled as an example. Not interactive, not real data. */
export function PhoneFrame({ c }: { c: MarketingCopy }) {
  return (
    <figure className="mx-auto w-full max-w-[19rem]">
      <div className="rounded-[2.5rem] bg-foreground/90 p-2.5 shadow-[var(--shadow-2)]">
        <div aria-hidden className="space-y-3 rounded-[2rem] bg-background p-4">
          <div className="flex justify-end">
            <p dir="auto" className="max-w-[85%] rounded-2xl rounded-ee-md bg-primary px-3 py-2 text-sm text-primary-foreground">
              {c.mockUser}
            </p>
          </div>
          <p className="max-w-[90%] rounded-2xl rounded-ss-md bg-card px-3 py-2 text-sm ring-1 ring-border">{c.mockReply}</p>
          <div className="space-y-2 rounded-2xl bg-card p-3 ring-1 ring-border">
            {[
              [c.mockRow1, "250"],
              [c.mockRow2, "120"],
            ].map(([n, v]) => (
              <div key={n} className="flex items-center justify-between rounded-xl bg-secondary px-3 py-2 text-sm">
                <span>{n}</span>
                <span className="num font-semibold">{v}</span>
              </div>
            ))}
            <div className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-primary text-sm font-semibold text-primary-foreground">
              <CheckIcon className="size-4" />
              {c.mockSave}
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-2xl bg-card p-2 ring-1 ring-border">
            <MicIcon className="size-5 text-muted-foreground" />
            <span className="flex-1" />
            <SendIcon className="size-5 text-primary rtl:-scale-x-100" />
          </div>
        </div>
      </div>
      <figcaption className="mt-3 text-center text-xs text-muted-foreground">{c.exampleLabel}</figcaption>
    </figure>
  );
}
