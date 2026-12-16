import type { Metadata } from "next";
import { marketingCopy } from "@/lib/marketing-copy";
import { LandingClient } from "./landing-client";

export function generateMetadata(): Metadata {
  // The static export bakes one language into the HTML, so the metadata is the Arabic one.
  const c = marketingCopy("ar");
  return {
    title: c.metaTitle,
    description: c.metaDescription,
    openGraph: { title: c.metaTitle, description: c.metaDescription, images: ["/og.png"] },
  };
}

export default function Landing() {
  return <LandingClient />;
}
