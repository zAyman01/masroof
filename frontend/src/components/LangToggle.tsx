"use client";

import type { ReactNode } from "react";
import { useAppDispatch, setLang } from "@/store";
import { applyLang, writeLangCookie, type Lang } from "@/lib/lang-client";

/**
 * Switches the interface language. The choice is stored in a readable cookie so the next page
 * load paints in that language before hydration.
 */
export function LangToggle({ to, className, children }: { to: Lang; className?: string; children: ReactNode }) {
  const dispatch = useAppDispatch();
  return (
    <button
      type="button"
      lang={to}
      onClick={() => {
        writeLangCookie(to);
        dispatch(setLang(to));
        applyLang(to);
      }}
      className={className}
    >
      {children}
    </button>
  );
}
