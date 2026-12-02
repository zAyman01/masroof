import type { Metadata } from "next";
import { Close } from "@/components/marketing/Close";
import { Coach } from "@/components/marketing/Coach";
import { Hero } from "@/components/marketing/Hero";
import { Limits } from "@/components/marketing/Limits";
import { MonthSketch } from "@/components/marketing/MonthSketch";
import { Questions } from "@/components/marketing/Questions";
import { Story } from "@/components/marketing/Story";
import { Voice } from "@/components/marketing/Voice";
import { resolveLang } from "@/lib/lang";
import { marketingCopy } from "@/lib/marketing-copy";

export async function generateMetadata(): Promise<Metadata> {
  const c = marketingCopy(await resolveLang());
  return { title: c.metaTitle, description: c.metaDescription, openGraph: { title: c.metaTitle, description: c.metaDescription, images: ["/og.png"] } };
}

/**
 * The landing reads as one feature about the salary envelopes: what Masroof does, the habit it
 * automates, how an expense is logged, what the month looks like, the coach's notes, what it refuses
 * to do, questions, and the way in. Every figure is one worked example.
 */
export default async function Landing() {
  const lang = await resolveLang();
  const c = marketingCopy(lang);
  return (
    <>
      <Hero c={c} lang={lang} />
      <Story c={c} lang={lang} />
      <Voice c={c} lang={lang} />
      <MonthSketch c={c} />
      <Coach c={c} lang={lang} />
      <Limits c={c} />
      <Questions c={c} />
      <Close c={c} />
    </>
  );
}
