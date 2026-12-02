import { Footer } from "@/components/marketing/Footer";
import { Header } from "@/components/marketing/Header";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";
import { marketingCopy } from "@/lib/marketing-copy";

export default async function MarketingLayout({ children }: LayoutProps<"/">) {
  const lang = await resolveLang();
  return (
    <>
      <Header t={dict(lang)} c={marketingCopy(lang)} />
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6">
        {children}
      </main>
      <Footer c={marketingCopy(lang)} />
    </>
  );
}
