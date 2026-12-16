"use client";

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
import { useLang, useMarketingCopy } from "@/lib/use-dict";

/**
 * The landing walks through Masroof in ten sections: the hero promise and leaf calculation, the
 * features grid, voice logging, Telegram & WhatsApp channels, the month pace sketch, pattern coach
 * notes, plans and limits, what Masroof refuses to do, questions, and the closing call to start.
 * Every figure is one worked example.
 */
export function LandingClient() {
  const lang = useLang();
  const c = useMarketingCopy();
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
