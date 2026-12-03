import type { Metadata, Viewport } from "next";
import { Alexandria } from "next/font/google";
import { InkCursor } from "@/components/InkCursor";
import { MotionRoot } from "@/components/motion/MotionRoot";
import { Toaster } from "@/components/ui/sonner";
import { dict, dirOf } from "@/lib/i18n";
import { INTRO_INIT_SCRIPT } from "@/lib/intro";
import { resolveLang } from "@/lib/lang";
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

export async function generateMetadata(): Promise<Metadata> {
  const lang = await resolveLang();
  const c = marketingCopy(lang);
  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "http://localhost:3000");
  return {
    metadataBase: new URL(appUrl),
    title: { default: "Masroof — مصروف", template: "%s" },
    description: c.metaDescription,
    openGraph: { images: ["/og.png"] },
    icons: { apple: "/icons/apple-touch-icon.png" },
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

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Language comes from the profile (signed in) or a cookie (signed out), so nothing is prerendered.
  const lang = await resolveLang();
  const t = dict(lang);
  const dir = dirOf(lang);
  return (
    <html lang={lang} dir={dir} className={`${alexandria.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <link
          rel="preload"
          href={lang === "ar" ? "/fonts/playpen-sans-arabic-arabic.woff2" : "/fonts/playpen-sans-arabic-latin.woff2"}
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: INTRO_INIT_SCRIPT }} />
        <noscript>
          <style>{NO_MOTION_CSS}</style>
        </noscript>
      </head>
      <body className="flex min-h-dvh flex-col bg-desk text-foreground" suppressHydrationWarning>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:ring-2 focus:ring-ring"
        >
          {t.skipToContent}
        </a>
        <InkCursor />
        <MotionRoot dir={dir}>{children}</MotionRoot>
        <Toaster dir={dir} position="bottom-center" mobileOffset={{ bottom: 84 }} />
      </body>
    </html>
  );
}
