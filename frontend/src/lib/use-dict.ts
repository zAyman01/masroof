"use client";

import { useAppSelector } from "@/store";
import { DICTS, type Dict, type Lang } from "./i18n";
import { marketingCopy, type MarketingCopy } from "./marketing-copy";

/** The dictionary for the active language. */
export function useDict(): Dict {
  const lang = useAppSelector((state) => state.lang.lang);
  return DICTS[lang];
}

/** The active language. */
export function useLang(): Lang {
  return useAppSelector((state) => state.lang.lang);
}

/** The marketing copy for the active language. */
export function useMarketingCopy(): MarketingCopy {
  return marketingCopy(useLang());
}
