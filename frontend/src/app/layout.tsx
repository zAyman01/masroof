import type { Metadata, Viewport } from "next";
import { Amiri, Aref_Ruqaa, IBM_Plex_Sans_Arabic } from "next/font/google";
import { MotionRoot } from "@/components/motion/MotionRoot";
import { Toaster } from "@/components/ui/sonner";
import { dict, dirOf } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import "./globals.css";

const plexArabic = IBM_Plex_Sans_Arabic({
  variable: "--font-plex-arabic",
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

/** Display headings and big numbers. Covers Latin too, so English display uses it as well. */
const amiri = Amiri({
  variable: "--font-amiri",
  subsets: ["arabic", "latin"],
  weight: ["400", "700"],
  display: "swap",
});

/** Short handwritten accents only, never body text, labels, inputs or money. Not preloaded. */
const ruqaa = Aref_Ruqaa({
  variable: "--font-ruqaa",
  subsets: ["arabic"],
  weight: ["400", "700"],
  display: "swap",
  preload: false,
});

/** Without JavaScript, motion entrances never run: show every element in its final state. */
const NO_MOTION_CSS =
  "[data-m]{opacity:1!important;clip-path:none!important;transform:none!important;stroke-dasharray:none!important;stroke-dashoffset:0!important}[data-m=cover]{display:none!important}";

export const metadata: Metadata = {
  title: { default: "Masroof — مصروف", template: "%s" },
  description: "مصروف: سجّل مصاريفك بصوتك واعرف تقدر تصرف كام النهارده.",
  openGraph: { images: ["/og.png"] },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4e9c8" },
    { media: "(prefers-color-scheme: dark)", color: "#1d1910" },
  ],
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Language comes from the profile (signed in) or a cookie (signed out), so nothing is prerendered.
  const lang = await resolveLang();
  const t = dict(lang);
  const dir = dirOf(lang);
  return (
    <html lang={lang} dir={dir} className={`${plexArabic.variable} ${amiri.variable} ${ruqaa.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <noscript>
          <style>{NO_MOTION_CSS}</style>
        </noscript>
      </head>
      <body className="flex min-h-full flex-col bg-desk text-foreground">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:ring-2 focus:ring-ring"
        >
          {t.skipToContent}
        </a>
        <MotionRoot dir={dir}>{children}</MotionRoot>
        <Toaster dir={dir} position="bottom-center" mobileOffset={{ bottom: 84 }} />
      </body>
    </html>
  );
}
