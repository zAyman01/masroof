"use client";

import { Footer } from "@/components/marketing/Footer";
import { Header } from "@/components/marketing/Header";
import { useDict, useMarketingCopy } from "@/lib/use-dict";

export default function MarketingLayout({ children }: LayoutProps<"/">) {
  const t = useDict();
  const c = useMarketingCopy();
  return (
    <div className="flex min-h-full flex-1 flex-col paper-stock">
      <Header t={t} c={c} />
      <main id="main" className="flex-1 overflow-x-clip">
        {children}
      </main>
      <Footer c={c} t={t} />
    </div>
  );
}
