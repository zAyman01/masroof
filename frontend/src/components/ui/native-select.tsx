import * as React from "react";
import { cn } from "@/lib/utils";

/** A native <select> written on the ruled line, with a pen-drawn caret: accessible and touch-friendly on phones. */
function NativeSelect({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <div className="relative w-full">
      <select data-slot="native-select" className={cn("field cursor-pointer appearance-none pe-8 [&>option]:bg-paper [&>option]:text-ink", className)} {...props}>
        {children}
      </select>
      <svg aria-hidden viewBox="0 0 16 10" className="drawn pointer-events-none absolute end-1.5 top-1/2 h-2.5 w-4 -translate-y-1/2 text-ink-2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M1.5 1.8c2.2 1.6 4.3 3.7 6.4 6.4 2-2.8 4.1-4.9 6.6-6.6" />
      </svg>
    </div>
  );
}

export { NativeSelect };
