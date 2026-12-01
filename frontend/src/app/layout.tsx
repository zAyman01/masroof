import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Arabic } from "next/font/google";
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

export const metadata: Metadata = {
  title: { default: "Masroof — مصروف", template: "%s" },
  description: "مصروف: سجّل مصاريفك بصوتك واعرف تقدر تصرف كام النهارده.",
  openGraph: { images: ["/og.png"] },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0f6b5c",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Language comes from the profile (signed in) or a cookie (signed out), so nothing is prerendered.
  const lang = await resolveLang();
  const t = dict(lang);
  const dir = dirOf(lang);
  return (
    <html lang={lang} dir={dir} className={`${plexArabic.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col bg-background text-foreground">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:ring-2 focus:ring-ring"
        >
          {t.skipToContent}
        </a>
        {children}
        <Toaster dir={dir} position="bottom-center" mobileOffset={{ bottom: 84 }} />
      </body>
    </html>
  );
}
