import type { Metadata } from "next";
import { Channels } from "@/components/marketing/Channels";
import { Close } from "@/components/marketing/Close";
import { Coach } from "@/components/marketing/Coach";
import { DaftarIntro } from "@/components/marketing/DaftarIntro";
import { Features } from "@/components/marketing/Features";
import { Hero } from "@/components/marketing/Hero";
import { Limits } from "@/components/marketing/Limits";
import { MonthSketch } from "@/components/marketing/MonthSketch";
import { Pricing } from "@/components/marketing/Pricing";
import { Questions } from "@/components/marketing/Questions";
import { Voice } from "@/components/marketing/Voice";
import { resolveLang } from "@/lib/lang";
import { marketingCopy } from "@/lib/marketing-copy";

export async function generateMetadata(): Promise<Metadata> {
  const c = marketingCopy(await resolveLang());
  return { title: c.metaTitle, description: c.metaDescription, openGraph: { title: c.metaTitle, description: c.metaDescription, images: ["/og.png"] } };
}

/**
 * The landing walks through Masroof in ten sections: the hero promise and leaf calculation, the
 * features grid, voice logging, Telegram & WhatsApp channels, the month pace sketch, pattern coach
 * notes, plans and limits, what Masroof refuses to do, questions, and the closing call to start.
 * Every figure is one worked example.
 */
export default async function Landing() {
  const lang = await resolveLang();
  const c = marketingCopy(lang);
  return (
    <>
      <DaftarIntro lang={lang} />
      <Hero c={c} lang={lang} />
      <Features c={c} lang={lang} />
      <Voice c={c} lang={lang} />
      <Channels c={c} lang={lang} />
      <MonthSketch c={c} />
      <Coach c={c} lang={lang} />
      <Pricing c={c} />
      <Limits c={c} />
      <Questions c={c} />
      <Close c={c} />
    </>
  );
}
