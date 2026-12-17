import type { Metadata, Viewport } from "next";
import { Alexandria } from "next/font/google";
import { RootChrome } from "@/components/RootChrome";
import { Providers } from "@/store/providers";
import { INTRO_INIT_SCRIPT } from "@/lib/intro";
import { AUTH_LINK_INIT_SCRIPT } from "@/lib/auth-link-params";
import { LANG_INIT_SCRIPT } from "@/lib/lang-client";
import { marketingCopy } from "@/lib/marketing-copy";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import "./globals.css";

/**
 * Two families. Alexandria (an Egyptian geometric sans, variable 100-900) sets body text, UI and small
 * numbers. Headings, amounts and pen notes are handwritten in Playpen Sans Arabic (self-hosted in
 * public/fonts/), a handwriting face drawn for legibility, with matching Latin, variable 100-800.
 */
const alexandria = Alexandria({
  variable: "--font-alexandria",
  subsets: ["arabic", "latin"],
  display: "swap",
});

/** Without JavaScript, motion entrances never run: show every element in its final state. */
const NO_MOTION_CSS =
  "[data-m]{opacity:1!important;clip-path:none!important;transform:none!important;stroke-dasharray:none!important;stroke-dashoffset:0!important}[data-m=cover]{display:none!important}";

export function generateMetadata(): Metadata {
  // The static export bakes one language into the HTML, so the metadata is the Arabic one. Arabic
  // is the default interface language.
  const c = marketingCopy("ar");
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  return {
    metadataBase: new URL(appUrl),
    title: { default: "Masroof — مصروف", template: "%s" },
    description: c.metaDescription,
    openGraph: { images: ["/og.png"] },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f1f0eb" },
    { media: "(prefers-color-scheme: dark)", color: "#23221f" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  // Arabic is the baked-in default; LANG_INIT_SCRIPT corrects it before the first paint.
  return (
    <html lang="ar" dir="rtl" className={`${alexandria.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <link
          rel="preload"
          href="/fonts/playpen-sans-arabic-arabic.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <script dangerouslySetInnerHTML={{ __html: LANG_INIT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: INTRO_INIT_SCRIPT }} />
        {/* Takes the confirmation token out of the address bar before the first paint. */}
        <script dangerouslySetInnerHTML={{ __html: AUTH_LINK_INIT_SCRIPT }} />
        <noscript>
          <style>{NO_MOTION_CSS}</style>
        </noscript>
      </head>
      <body className="flex min-h-dvh flex-col bg-desk text-foreground" suppressHydrationWarning>
        <Providers>
          <RootChrome>{children}</RootChrome>
        </Providers>
      </body>
    </html>
  );
}
