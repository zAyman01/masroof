import { Footer } from "@/components/marketing/Footer";
import { Header } from "@/components/marketing/Header";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";
import { marketingCopy } from "@/lib/marketing-copy";

export default async function MarketingLayout({ children }: LayoutProps<"/">) {
  const lang = await resolveLang();
  const c = marketingCopy(lang);
  return (
    <div className="flex min-h-full flex-1 flex-col bg-paper">
      <Header t={dict(lang)} c={c} />
      <main id="main" className="flex-1 overflow-x-clip">
        {children}
      </main>
      <Footer c={c} t={dict(lang)} />
      <div aria-hidden className="paper-fibre" />
    </div>
  );
}
