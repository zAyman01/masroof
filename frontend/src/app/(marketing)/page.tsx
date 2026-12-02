import type { Metadata } from "next";
import { FeatureSheets } from "@/components/marketing/FeatureSheets";
import { HowReceipt } from "@/components/marketing/HowReceipt";
import { LastPage } from "@/components/marketing/LastPage";
import { ProblemWords } from "@/components/marketing/ProblemWords";
import { SpreadHero } from "@/components/marketing/SpreadHero";
import { TrustFootnotes } from "@/components/marketing/TrustFootnotes";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";
import { marketingCopy } from "@/lib/marketing-copy";

export async function generateMetadata(): Promise<Metadata> {
  const c = marketingCopy(await resolveLang());
  return { title: c.metaTitle, description: c.metaDescription, openGraph: { title: c.metaTitle, description: c.metaDescription, images: ["/og.png"] } };
}

const section = "border-t border-rule py-20 sm:py-28";

export default async function Landing() {
  const lang = await resolveLang();
  const c = marketingCopy(lang);
  return (
    <>
      <SpreadHero c={c} lang={lang} />
      <section aria-label={c.problemKicker} className={section}>
        <p className="kicker">{c.problemKicker}</p>
        <ProblemWords sentence={c.problem} keys={c.problemKeys.split("|")} />
      </section>
      <section id="how" aria-label={c.howTitle} className={`${section} scroll-mt-20`}>
        <HowReceipt c={c} lang={lang} />
      </section>
      <section aria-label={c.featuresTitle} className={section}>
        <FeatureSheets c={c} lang={lang} />
      </section>
      <section aria-label={c.trustKicker} className={section}>
        <TrustFootnotes c={c} lang={lang} />
      </section>
      <section aria-label={c.lastTitle} className={`${section} overflow-hidden`}>
        <LastPage c={c} brand={dict("ar").appName} />
      </section>
    </>
  );
}
