import type { Metadata } from "next";
import { DashboardShot } from "@/components/marketing/DashboardShot";
import { Hero } from "@/components/marketing/Hero";
import { HowItWorks } from "@/components/marketing/HowItWorks";
import { PatternCoachBlock } from "@/components/marketing/PatternCoachBlock";
import { TrustBlock } from "@/components/marketing/TrustBlock";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";
import { marketingCopy } from "@/lib/marketing-copy";

export async function generateMetadata(): Promise<Metadata> {
  const c = marketingCopy(await resolveLang());
  return { title: c.metaTitle, description: c.metaDescription, openGraph: { title: c.metaTitle, description: c.metaDescription, images: ["/og.png"] } };
}

export default async function Landing() {
  const lang = await resolveLang();
  const t = dict(lang);
  const c = marketingCopy(lang);
  return (
    <>
      <Hero c={c} />
      <HowItWorks c={c} />
      <DashboardShot t={t} c={c} lang={lang} />
      <PatternCoachBlock c={c} />
      <TrustBlock c={c} />
    </>
  );
}
